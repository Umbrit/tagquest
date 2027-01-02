// The real Android app on an Android emulator, playing with a browser player (CI runs this; it needs an emulator
// with adb, and the app's debug APK built to load the site from http://localhost:4176/, which adb forwards to this
// machine; localhost keeps the page a secure context, which the game's encryption needs).
//
//  1. The app opens the site (served from dist/) with the native bridge, and onboards.
//  2. The app player hosts; Android shows the "game on" service. A browser player joins by code.
//  3. Round 1, the app hosts as a runner. The app goes to the home screen, the screen turns off and the phone is
//     forced into Doze. The app's GPS moves, and the browser tagger keeps getting pings at the new spots: the host
//     phone keeps refereeing and reporting with the screen off.
//     First, joining voice chat brings up Android's microphone prompt (refused, then allowed); nothing is allowed
//     when the app is installed, so the test answers the location, notification and camera prompts too.
//  4. The browser player hosts; the app joins from a tagquest:// invite link, and the phone is locked with the game
//     open. Both rounds check the lock-screen alerts (pings on their own channel, public on the lock screen) and the
//     round countdown on the "game on" notification.
//  5. Leaving the game stops the service.
//  6. With the app closed, the invite link opens it straight into the game (the website's "Open in the app").
//
//   APK=…/app-debug.apk node e2e/android-emulator.mjs     (PRINT_SHOTS=1 prints screenshots to the log)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { startServer } from './server.mjs';
import { chromium, ROOT, OUT, CENTRE, offset, phone, onboard, sleep, waitFor, assert } from './lib.mjs';

const { _android } = createRequire(import.meta.url)('playwright');
const PKG = process.env.APP_PKG || 'com.umbrit.tagquest.debug';
const PORT = 4176;
const APK = process.env.APK;
const shots = [];
const notes = [];
let failed = false;

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', timeout: 60_000 }).trim();
const sh = (cmd) => adb('shell', cmd);

function note(m) {
  notes.push(m);
  console.log('  ' + m);
}

async function step(name, fn) {
  const t0 = Date.now();
  console.log(`• ${name} …`);
  await fn();
  console.log(`  ok (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

/** Move the emulator's GPS. */
function gps(p) {
  adb('emu', 'geo', 'fix', String(p.lng), String(p.lat));
}

/** The notifications this app has posted, from dumpsys, one block each. */
function notificationBlocks() {
  const out = sh('dumpsys notification --noredact');
  return out.split(/\n(?=\s*NotificationRecord\()/).filter((b) => b.includes(`pkg=${PKG}`));
}

/** The app's game alert notifications (not the "game on" one): channel and lock-screen visibility. */
function alertRecords() {
  return notificationBlocks()
    .map((b) => ({ channel: /channel=(\S+)/.exec(b)?.[1] ?? '?', vis: /vis=(\w+)/.exec(b)?.[1] ?? '?' }))
    .filter((a) => a.channel !== 'game' && a.channel !== '?');
}

/** The "game on" notification's dump. */
function gameRecord() {
  // dumpsys lists a record more than once (one-line summaries too): take the full one, with its extras.
  return notificationBlocks()
    .filter((b) => /channel=game\b/.test(b))
    .sort((a, b) => b.length - a.length)[0] ?? '';
}

let shrinker;
/** A screenshot of the whole emulator screen (notification shade, home screen and all), as a small JPEG. */
async function deviceShot(file) {
  const png = execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20, timeout: 30_000 });
  writeFileSync(join(OUT, file), png);
  shrinker ??= await (await browser.newContext({ viewport: { width: 360, height: 800 } })).newPage();
  await shrinker.setContent(`<body style="margin:0"><img id="i" style="width:360px;display:block" src="data:image/png;base64,${png.toString('base64')}"></body>`);
  await shrinker.waitForFunction(() => document.getElementById('i').complete);
  const path = join(OUT, file.replace(/\.png$/, '.jpg'));
  await shrinker.locator('#i').screenshot({ path, type: 'jpeg', quality: 70 });
  shots.push(path);
}

function serviceState() {
  const out = sh(`dumpsys activity services ${PKG}`);
  return { running: /GameService/.test(out), foreground: /isForeground=true/.test(out) };
}

/** The game service's foreground types (location = 0x8, microphone = 0x80), from dumpsys. */
function serviceTypes() {
  const out = sh(`dumpsys activity services ${PKG}`);
  return [...out.matchAll(/(?:foregroundServiceType|types|fgsType|ServiceType)=(?:0x)?([0-9a-fA-F]+)\b/gi)].map((m) => parseInt(m[1], 16));
}
function micService() {
  if (serviceTypes().some((t) => (t & 0x80) !== 0)) return true;
  // Android 14 prints "types=00000088" (no 0x); others may spell the types out.
  return /(?:types|ServiceType)[=:][^\n]*microphone/i.test(sh(`dumpsys activity services ${PKG}`));
}

/** What Android has in front: the app, Settings, its permission dialog… */
const inFront = () => sh("dumpsys activity activities | grep -E 'ResumedActivity' || true");
/** Android's permission dialog is on screen. */
const asking = () => /GrantPermissionsActivity/.test(inFront());

/** Everything on the phone's screen: each bit of text and each button, whichever app it's from. */
const onScreen = () => sh('rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml 2>/dev/null || true').match(/<node [^>]*>/g) ?? [];

/** Bring the app back on screen and see that it stays there: Android only lets an app on screen ask for a permission. */
const backToApp = () =>
  waitFor(
    async () => {
      if (!inFront().includes(`${PKG}/`)) sh(`am start -n ${PKG}/com.umbrit.tagquest.MainActivity`);
      await sleep(2000);
      return inFront().includes(`${PKG}/`);
    },
    { timeout: 30_000, msg: 'the app back on screen' },
  );

/** Tap a button of Android's permission dialog ("While using the app" / "Allow", or "Don't allow"). */
async function answerPrompt(allow = true) {
  let onTop = false;
  const want = allow ? /permission_allow(_foreground_only)?_button"/ : /permission_deny(_and_dont_ask_again)?_button"/;
  const at = await waitFor(
    () => {
      const nodes = onScreen();
      // A slow emulator's own "Quickstep isn't responding" can sit on top: tap Wait first.
      const node = nodes.find((n) => /:id\/aerr_wait"/.test(n)) ?? nodes.find((n) => want.test(n));
      onTop = /aerr_wait/.test(node ?? '');
      const b = node && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
      return b ? [(+b[1] + +b[3]) >> 1, (+b[2] + +b[4]) >> 1] : null;
    },
    { timeout: 30_000, every: 500, msg: "a button on Android's permission dialog" },
  );
  sh(`input tap ${at[0]} ${at[1]}`);
  await sleep(700);
  if (onTop) return answerPrompt(allow);
}

const srv = await startServer({ root: join(ROOT, 'dist'), port: PORT, centre: CENTRE });
const browser = await chromium.launch();
const errors = [];
let device;

try {
  const [d] = await _android.devices({ omitDriverInstall: true });
  assert(d, 'an Android device is connected');
  device = d;
  note(`device ${device.model()} (${device.serial()}), Android ${sh('getprop ro.build.version.release')}, WebView ${sh("dumpsys package com.google.android.webview | grep -m1 versionName || echo '?'")}`);

  const home = offset(CENTRE, 140, 80);
  let app; // the app's page (its WebView), wrapped like a browser phone
  let code = '';
  const info = () => app.page.evaluate(() => window.Capacitor.Plugins.TagQuest.info());

  await step('install and open the app; the live-site page gets the native bridge', async () => {
    adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`);
    sh('settings put global hide_error_dialogs 1'); // the emulator's launcher can hang on a slow machine
    if (APK) adb('install', '-r', APK); // nothing allowed yet, like a player's phone: the test answers Android's prompts
    // While it opens on a slow machine, the app can take more than five seconds to answer, and Android then closes it.
    // Android leaves an app that's being debugged alone.
    sh(`am set-debug-app --persistent ${PKG}`);
    gps(home);
    const open = () => sh(`am start -W -n ${PKG}/com.umbrit.tagquest.MainActivity`);
    // Just after boot Android is still sorting out its display settings, and restarts whatever is open once or twice.
    // That would close the page under the test, so let it pass with the app open, then open it afresh.
    open();
    const restarts = () => Number(sh(`logcat -d | grep -c '${PKG}/.* is relaunching' || true`));
    for (let seen = restarts(), quiet = 0, t = 0; quiet < 10 && t < 60; t++) {
      await sleep(1000);
      const n = restarts();
      quiet = n === seen ? quiet + 1 : 0;
      seen = n;
    }
    note(`Android restarted the app ${restarts()} times after boot`);
    sh(`am force-stop ${PKG}`);
    await sleep(2000);
    open();
    const wv = await device.webView({ pkg: PKG }, { timeout: 60_000 });
    const page = await wv.page();
    // If the first load fails (the emulator's network still waking up), the app's offline page retries by itself.
    await waitFor(() => page.evaluate(() => !!window.__tq), { timeout: 120_000, every: 1000, msg: `the site loads in the app (at ${page.url()})` });
    page.on('pageerror', (e) => errors.push(`[app] pageerror: ${e.message}`));
    app = {
      name: 'App',
      page,
      view: () => page.evaluate(() => (window.__tq?.app?.session?.view ? JSON.parse(JSON.stringify(window.__tq.app.session.view)) : null)),
      send: (cmd) => page.evaluate((c) => window.__tq.app.session.send(c), cmd),
      text: () => page.evaluate(() => document.body.innerText),
    };
    const env = await page.evaluate(() => ({ ua: navigator.userAgent, plugin: !!window.Capacitor?.Plugins?.TagQuest, url: location.href }));
    note(`app page ${env.url}`);
    assert(env.plugin, 'the TagQuest plugin is available to the site');
    assert(/TagQuestApp/.test(env.ua), 'user agent marks the app');
    const info = await page.evaluate(() => window.Capacitor.Plugins.TagQuest.info());
    note(`app ${info.versionName} (${info.versionCode}), SDK ${info.sdk}, location ${info.location}, notifications ${info.notifications}`);
    const pending = onboard(app, { name: 'Ada', avatar: 2 });
    pending.catch(() => {});
    await answerPrompt(true); // location
    await pending;
    const fix = await waitFor(() => page.evaluate(() => window.__tq.locator.fix), { timeout: 60_000, msg: "a fix from the app's GPS" });
    assert(Math.abs(fix.lat - home.lat) < 1e-4 && Math.abs(fix.lng - home.lng) < 1e-4, `fix matches the emulator GPS: ${JSON.stringify(fix)}`);
    await deviceShot('emu-1-home.png');
  });

  await step("the You tab asks for the camera with Android's own prompt", async () => {
    await app.page.getByRole('button', { name: 'You', exact: true }).click();
    await app.page.getByRole('button', { name: 'Allow camera' }).click();
    await answerPrompt(true);
    await app.page.getByRole('button', { name: 'Allow camera' }).waitFor({ state: 'detached', timeout: 20_000 });
    assert((await info()).camera, 'camera allowed');
    await app.page.getByRole('button', { name: 'Play' }).click();
  });

  const web = await phone(browser, { name: 'Web', pos: CENTRE, base: srv.url, query: '', errors, realTiles: true });

  await step('the app player hosts: Android runs the "game on" service; a browser player joins by code', async () => {
    await app.page.getByRole('button', { name: 'Host a game' }).click();
    await answerPrompt(true); // notifications
    await app.page.locator('.lobby-code b').waitFor({ timeout: 30_000 });
    code = (await app.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
    await waitFor(() => serviceState().foreground, { timeout: 20_000, msg: 'GameService in the foreground' });
    const notif = sh('dumpsys notification --noredact');
    assert(notif.includes(PKG), 'the game notification is posted');
    await onboard(web, { name: 'Bob', avatar: 4 });
    await web.page.getByLabel('Game code').fill(code);
    await web.page.getByRole('button', { name: 'Join' }).click();
    await web.page.locator('.lobby-code b').waitFor({ timeout: 60_000 });
    for (const p of [app, web]) await waitFor(async () => (await p.view())?.players.length === 2, { timeout: 60_000, msg: `${p.name} sees 2 players` });
    note(`game ${code}: app hosting, browser joined`);
    await deviceShot('emu-2-lobby.png');
  });

  /** Joining voice chat from the radio: Android asks; a "no" says so; two leave "Open settings" as the way back. */
  async function micPrompts() {
    await app.page.getByRole('button', { name: 'Radio' }).click();
    await app.page.getByRole('tab', { name: /Runners/ }).click();
    const join = app.page.locator('.call-panel').getByRole('button', { name: 'Join' });
    await join.click();
    await waitFor(asking, { timeout: 15_000, msg: 'Android asks for the microphone' });
    await deviceShot('emu-mic-prompt.png');
    await answerPrompt(false);
    await waitFor(async () => /needs the microphone/.test(await app.text()), { msg: 'the first no: try again' });
    await join.click();
    await answerPrompt(false);
    const settings = app.page.getByRole('button', { name: 'Open settings' });
    await settings.waitFor({ timeout: 15_000 });
    await deviceShot('emu-mic-blocked.png');
    // The message closes itself after 7 seconds, which a slow machine can spend on the picture and on drawing the two still
    // frames that a tap waits for. So let it close, ask again for a fresh one, and press its button straight away.
    await settings.waitFor({ state: 'detached', timeout: 20_000 });
    await join.click();
    await settings.evaluate((b) => b.click(), null, { timeout: 30_000 });
    // Not before its page is there: while Settings is still opening, it can put itself back on top of the app.
    await waitFor(() => onScreen().some((n) => /text="Tag Quest/.test(n) && /package="com\.android\.settings"/.test(n)), { timeout: 30_000, msg: "the app's Android settings open" });
    sh(`pm clear-permission-flags ${PKG} android.permission.RECORD_AUDIO user-set user-fixed`);
    await backToApp();
    await join.click();
    await answerPrompt(true);
    await waitFor(() => app.page.evaluate(() => window.__tq.call.joined), { timeout: 20_000, msg: 'in voice chat once allowed' });
    note('microphone: asked, refused twice, settings opened, allowed, in the call');
    await app.page.evaluate(() => window.__tq.call.leave());
    await app.page.getByRole('button', { name: 'Close', exact: true }).click();
  }

  /** The app plays a round as a runner with the screen off; the browser tagger must keep getting pings that follow the app's GPS. */
  async function backgroundRound(label, { lockOnly = false } = {}) {
    const host = (await app.view()).hostId === (await app.view()).me ? app : web;
    const ids = (await host.view()).players;
    const ada = ids.find((p) => p.name === 'Ada');
    const bob = ids.find((p) => p.name === 'Bob');
    const r = await host.send({ t: 'settings', patch: { roundMin: 15, pingMin: 0.25, headStartMin: 0.1, zone: { kind: 'circle', c: CENTRE, r: 600 }, zoneBehaviour: 'fixed', pickTaggers: true } });
    assert(r.ok, 'settings: ' + JSON.stringify(r));
    assert((await host.send({ t: 'assign', pid: bob.id, team: 'tagger' })).ok, 'Bob tagger');
    assert((await host.send({ t: 'assign', pid: ada.id, team: 'runner' })).ok, 'Ada runner');
    await host.page.getByRole('button', { name: /Start Classic/ }).click();
    for (const p of [app, web]) {
      const rv = p.page.locator('.reveal');
      await rv.waitFor({ timeout: 30_000 }).catch(() => {});
      await rv.click().catch(() => {});
    }
    await waitFor(async () => (await web.view())?.phase === 'hunt', { timeout: 60_000, msg: 'hunt starts' });
    await sleep(1500);
    await deviceShot(`emu-${label}-round.png`);

    if (label === 'r1') await micPrompts();

    // Team voice chat in the app: the mic works, and the game service also becomes a microphone service so the
    // call carries on with the screen off.
    const joined = await app.page.evaluate(() => window.__tq.call.join());
    assert(joined === 'ok', 'the app joins its team voice chat: ' + joined);
    try {
      await waitFor(() => micService(), { timeout: 15_000, msg: 'GameService counts as a microphone service during the call' });
    } catch (e) {
      console.log('--- service dump ---\n' + sh(`dumpsys activity services ${PKG}`).split('\n').filter((l) => /oreground|type|GameService/i.test(l)).join('\n'));
      throw e;
    }
    note(`${label}: in voice chat, service types ${serviceTypes().map((t) => '0x' + t.toString(16)).join(', ')}`);

    // Off screen: home button (or, lockOnly, straight to the lock screen with the game open), screen off, then Doze.
    if (!lockOnly) {
      sh('input keyevent KEYCODE_HOME');
      await sleep(1000);
      sh('cmd statusbar expand-notifications');
      await sleep(1200);
      await deviceShot(`emu-${label}-notification-shade.png`);
      sh('cmd statusbar collapse');
    }
    const alertsBefore = alertRecords().length;
    sh('input keyevent KEYCODE_SLEEP');
    await sleep(1000);
    sh('dumpsys battery unplug');
    sh('dumpsys deviceidle enable');
    const idle = sh('dumpsys deviceidle force-idle');
    note(`${label}: app in the background, screen off, ${idle.split('\n')[0]}`);

    const t0 = Date.now();
    const spots = [offset(CENTRE, -120, 160), offset(CENTRE, 60, -220), offset(CENTRE, -40, -60)];
    for (const [i, spot] of spots.entries()) {
      gps(spot);
      const ping = await waitFor(
        async () => {
          const v = await web.view();
          const mine = (v?.pings || []).filter((x) => x.pid === ada.id);
          const last = mine[mine.length - 1];
          return last && Math.abs(last.at.lat - spot.lat) < 2e-4 && Math.abs(last.at.lng - spot.lng) < 2e-4 ? last : null;
        },
        { timeout: 90_000, every: 1000, msg: `${label}: a ping at spot ${i + 1} while the app is in the background` },
      );
      note(`${label}: ping #${ping.n} at spot ${i + 1} after ${((Date.now() - t0) / 1000).toFixed(0)} s off screen`);
    }
    // Lock-screen alerts (app 1.2.0+): the runner's own pings arrived as notifications on the "pings" channel,
    // shown in full on the lock screen, and the "game on" notification counts down to the end of the round.
    const alerts = alertRecords();
    note(`${label}: alert notifications while locked: ${alerts.map((a) => `${a.channel}/${a.vis}`).join(', ') || 'none'}`);
    assert(alerts.length > alertsBefore || alerts.some((a) => a.channel === 'pings'), `${label}: a ping alert notification posted while the screen was off`);
    assert(alerts.some((a) => a.channel === 'pings' && a.vis === 'PUBLIC'), `${label}: ping alert on the "pings" channel, public on the lock screen`);
    const game = gameRecord();
    assert(/showChronometer=[^\n]*true/.test(game) && /chronometerCountDown=[^\n]*true/.test(game), `${label}: the game notification counts down: ${game.split('\n').filter((l) => /channel=|chronometer|when|android\.(title|text)/i.test(l)).join(' | ').slice(0, 1500)}`);
    note(`${label}: lock-screen countdown on the game notification`);
    const page = await app.page.evaluate(async () => {
      let n = 0;
      const id = setInterval(() => n++, 100);
      await new Promise((r) => setTimeout(r, 3000));
      clearInterval(id);
      return { visibility: document.visibilityState, ticks: n };
    });
    note(`${label}: page while off screen: visibility ${page.visibility}, ${page.ticks} timer ticks in 3 s (30 at full speed)`);
    assert(page.visibility === 'visible' && page.ticks >= 20, 'the page keeps running at full speed off screen');
    assert(serviceState().foreground, 'GameService still in the foreground');
    const mic = await app.page.evaluate(() => window.__tq.call.joined);
    assert(mic, 'still in voice chat off screen');
    await app.page.evaluate(() => window.__tq.call.leave());

    sh('dumpsys deviceidle unforce');
    sh('dumpsys battery reset');
    sh('input keyevent KEYCODE_WAKEUP');
    sh('wm dismiss-keyguard');
    sh(`am start -n ${PKG}/com.umbrit.tagquest.MainActivity`);
    await sleep(2000);
    await deviceShot(`emu-${label}-back.png`);
    return { ada, bob };
  }

  await step('round 1 (app hosts): the app plays on with the screen off and in Doze', async () => {
    await backgroundRound('r1');
  });

  await step('the app host ends the game: the service stops and the browser player is told', async () => {
    await app.page.evaluate(() => window.__tq.app.endSession(true));
    await waitFor(() => !serviceState().running, { timeout: 20_000, msg: 'GameService stopped' });
    await waitFor(async () => /host ended/i.test(await web.text()), { timeout: 30_000, msg: 'Bob told the game ended' });
    await web.page.getByRole('button', { name: /home|ok|done/i }).first().click().catch(() => {});
  });

  await step('the browser player hosts; the app joins from a tagquest:// invite link', async () => {
    await web.page.goto(srv.url + '/');
    await web.page.getByRole('button', { name: 'Host a game' }).click();
    await web.page.locator('.lobby-code b').waitFor({ timeout: 30_000 });
    code = (await web.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
    sh(`am start -a android.intent.action.VIEW -d tagquest://join/${code} ${PKG}`);
    for (const p of [app, web]) await waitFor(async () => (await p.view())?.players.length === 2, { timeout: 60_000, msg: `${p.name} sees 2 players` });
    await waitFor(() => serviceState().foreground, { timeout: 20_000, msg: 'GameService in the foreground for the joined game' });
    note(`game ${code}: browser hosting, app joined from the invite link`);
  });

  await step('round 2 (browser hosts): the app, locked with the game open, keeps reporting and alerting in Doze', async () => {
    await backgroundRound('r2', { lockOnly: true });
  });

  await step('the app leaves: the service stops', async () => {
    await app.page.evaluate(() => window.__tq.app.endSession(true));
    await waitFor(() => !serviceState().running, { timeout: 20_000, msg: 'GameService stopped' });
  });

  await step('the app, closed, opens straight into a game from its invite link, as a browser would open it', async () => {
    await web.page.evaluate(() => window.__tq.app.endSession(true));
    await web.page.getByRole('button', { name: 'Host a game' }).click();
    await web.page.locator('.lobby-code b').waitFor({ timeout: 30_000 });
    code = (await web.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
    sh(`am force-stop ${PKG}`);
    sh(`am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d tagquest://join/${code}`);
    await waitFor(async () => (await web.view())?.players.some((p) => p.name === 'Ada' && p.connected), { timeout: 120_000, msg: 'Ada in the lobby' });
    await sleep(1500);
    await deviceShot('emu-3-from-link.png');
    note(`game ${code}: the closed app opened and joined from the invite link`);
  });
} catch (e) {
  failed = true;
  console.log('FAILED');
  console.error(e);
  try {
    await deviceShot('emu-fail.png');
    let i = 0;
    for (const c of browser.contexts()) for (const pg of c.pages()) {
      const path = join(OUT, `emu-fail-web-${++i}.jpg`);
      await pg.screenshot({ path, type: 'jpeg', quality: 60 }).catch(() => {});
      shots.push(path);
    }
  } catch {}
  try {
    console.log('--- crash log ---\n' + execFileSync('adb', ['logcat', '-d', '-b', 'crash'], { encoding: 'utf8', maxBuffer: 64 << 20 }));
    const all = execFileSync('adb', ['logcat', '-d'], { encoding: 'utf8', maxBuffer: 256 << 20 }).split('\n');
    console.log('--- app log ---\n' + all.filter((l) => /tagquest|AndroidRuntime|FATAL|Capacitor|chromium|ForegroundService/i.test(l)).slice(-250).join('\n'));
  } catch {}
}

console.log('\nNotes:');
for (const n of notes) console.log('  ' + n);
// A public relay being down (e.g. a 502 on its WebSocket handshake) is expected now and then: the game uses its other relays.
const pageErrors = errors.filter((e) => !/tiles\.openfreemap|Failed to load resource|WebSocket connection to 'wss:/i.test(e));
if (pageErrors.length) {
  console.log('Page errors:');
  for (const e of pageErrors) console.log('  ' + e);
}
if (process.env.PRINT_SHOTS === '1') {
  for (const path of shots) {
    let data;
    try {
      data = readFileSync(path).toString('base64');
    } catch {
      continue;
    }
    const name = path.split('/').pop();
    const size = 4000;
    const n = Math.ceil(data.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${name} ${i + 1}/${n} ${data.slice(i * size, (i + 1) * size)}`);
  }
}
await browser.close();
await device?.close().catch(() => {});
await srv.close();
process.exit(failed || pageErrors.length ? 1 : 0);
