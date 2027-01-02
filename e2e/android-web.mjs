// The website's side of the Android app, in headless Chromium (no emulator needed):
//  • Android browsers get the "Get the Android app" card; other browsers don't.
//  • Players who come straight from an invite link in an Android browser get a pop-up first: download the APK, open the
//    game in the app or join in the browser. Nobody joins until they choose, and it then stays away for a week.
//  • Inside the app (a stand-in for the app's native plugin, window.Capacitor.Plugins.TagQuest) the site takes its
//    GPS from the app, keeps the "game on" service running from lobby to the end, keeps the screen on through the
//    app and vibrates through it, shows the app's status card and, for an out-of-date app, an update banner.
//  • The 30-second videos go to the phone's gallery and share sheet through the app.
//  • An app player hosts and a browser player joins the same game; the app's GPS reaches the browser in pings.
// The real app on a real Android system is tested by e2e/android-emulator.mjs (CI).
//   npm run build && node e2e/android-web.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './server.mjs';
import { startRelay } from '../tools/nostr-relay.mjs';
import { chromium, ROOT, OUT, CENTRE, offset, phone, onboard, sleep, waitFor, assert } from './lib.mjs';

const PORT = 4175;
const RELAY_PORT = 7781;
const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const RELEASE_API = 'https://api.github.com/repos/Umbrit/tagquest/releases/latest';
const APK = 'https://github.com/Umbrit/tagquest/releases/latest/download/TagQuest.apk';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
// The app's WebView: Android WebView's own user agent plus the marker the app appends.
const APP_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 TagQuestApp';

/** A stand-in for the app's native plugin: records calls, answers like the app, and reports a GPS position. */
function fakeApp({ versionCode, lat, lng }) {
  return `(() => {
    const calls = (window.__nativeCalls = []);
    const listeners = {};
    window.__nativePos = { lat: ${lat}, lng: ${lng} };
    const answers = {
      info: () => ({ versionName: '1.0.0', versionCode: ${versionCode}, sdk: 34, manufacturer: 'Google', model: 'Pixel 8', gameRunning: false,
        locationEnabled: true, location: !!window.__granted, preciseLocation: !!window.__granted, notifications: true, batteryUnrestricted: false, visible: true }),
      requestLocation: () => ((window.__granted = true), { granted: true, precise: true, state: 'granted', locationEnabled: true }),
      startLocation: () => ({ started: true, locationEnabled: true }),
      startGame: () => ({ started: true }),
      requestNotifications: () => ({ granted: true }),
      saveVideo: () => ({ saved: true }),
      shareFile: () => ({ shared: true }),
    };
    const TagQuest = new Proxy({}, {
      get(_, name) {
        if (name === 'then') return undefined;
        if (name === 'addListener') return (ev, fn) => ((listeners[ev] = listeners[ev] || []).push(fn), { remove() {} });
        return async (o) => { calls.push([name, o === undefined ? null : JSON.parse(JSON.stringify(o))]); const a = answers[name]; return a ? a(o) : undefined; };
      },
    });
    window.Capacitor = { Plugins: { TagQuest } };
    // The app's GPS reports every second while it runs.
    setInterval(() => {
      if (!calls.some(([n]) => n === 'startLocation')) return;
      const p = window.__nativePos;
      for (const fn of listeners.location || []) fn({ lat: p.lat, lng: p.lng, acc: 5, t: Date.now(), provider: 'fused' });
    }, 1000);
  })();`;
}

const srv = await startServer({ root: join(ROOT, 'dist'), port: PORT, centre: CENTRE });
const relay = startRelay({ port: RELAY_PORT, latencyMs: 20 });
await relay.ready;
const browser = await chromium.launch();
const errors = [];
const q = `?relays=ws://localhost:${RELAY_PORT}&tiles=${encodeURIComponent(srv.url + '/test-tiles/tiles.json')}`;
let failed = false;

async function step(name, fn) {
  const t0 = Date.now();
  process.stdout.write(`• ${name} … `);
  await fn();
  console.log(`ok (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

const calls = (p, name) => p.page.evaluate((n) => window.__nativeCalls.filter(([c]) => c === n).map(([, o]) => o), name);

try {
  await step('no download card until a release with the APK is out', async () => {
    const early = await phone(browser, { name: 'Early', pos: CENTRE, base: srv.url, query: q, errors, userAgent: ANDROID_CHROME });
    await early.context.route(RELEASE_API, (r) => r.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"Not Found"}' }));
    await onboard(early, { name: 'Eve' });
    await sleep(1500);
    assert((await early.page.getByTestId('get-android-app').count()) === 0, 'no card while there is no release');
    await early.context.close();
  });

  await step('an Android browser offers the app; an iPhone and the app itself do not', async () => {
    const droid = await phone(browser, { name: 'Droid', pos: CENTRE, base: srv.url, query: q, errors, userAgent: ANDROID_CHROME });
    await droid.context.route(RELEASE_API, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ tag_name: 'android-v1.0.0', assets: [{ name: 'TagQuest.apk' }] }) }));
    await onboard(droid, { name: 'Dee' });
    const card = droid.page.getByTestId('get-android-app');
    await card.waitFor();
    const href = await card.getByRole('link', { name: 'Download APK' }).getAttribute('href');
    assert(href === APK, 'download link points at the latest release APK: ' + href);
    await droid.page.screenshot({ path: join(OUT, 'android-1-get-app.png') });
    await card.getByRole('button', { name: 'Not now' }).click();
    await droid.page.reload();
    await droid.page.getByRole('button', { name: 'Host a game' }).waitFor();
    assert((await droid.page.getByTestId('get-android-app').count()) === 0, '"Not now" hides the card for good');
    await droid.context.close();

    const ios = await phone(browser, { name: 'Ios', pos: CENTRE, base: srv.url, query: q, errors, userAgent: IPHONE });
    await onboard(ios, { name: 'Ira' });
    assert((await ios.page.getByTestId('get-android-app').count()) === 0, 'no Android card on an iPhone');
    await ios.context.close();
  });

  const H = await phone(browser, { name: 'Host', pos: CENTRE, base: srv.url, query: q, errors });
  const host = async () => {
    await H.page.evaluate(() => window.__tq.app.endSession(true));
    await H.page.getByRole('button', { name: 'Host a game' }).click();
    await H.page.locator('.lobby-code b').waitFor();
    return (await H.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
  };
  const players = async () => (await H.view()).players.map((p) => p.name).join(', ');
  const offer = (p) => p.page.locator('.app-offer');
  /** Open an invite link in a phone that's already on the site, as a fresh page load. */
  const open = async (p, hash) => {
    await p.page.goto('about:blank');
    await p.page.goto(`${srv.url}/${q}${hash}`);
  };
  let N;

  await step('an invite link on Android offers the app first: download, install, then open the game in it', async () => {
    await onboard(H, { name: 'Hal' });
    const code = await host();
    N = await phone(browser, { name: 'Nia', pos: CENTRE, base: srv.url, query: `${q}#/join/${code}`, errors, userAgent: ANDROID_CHROME });
    // GitHub not answering (its hourly limit is shared by everyone on a mobile network) doesn't hide the offer.
    await N.context.route(RELEASE_API, (r) => r.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"API rate limit exceeded"}' }));
    await N.context.route(APK, (r) => r.fulfill({ status: 200, headers: { 'content-type': 'application/vnd.android.package-archive', 'content-disposition': 'attachment; filename=TagQuest.apk' }, body: 'apk' }));
    const pop = offer(N);
    await pop.getByText('Get the Android app').waitFor();
    await N.page.screenshot({ path: join(OUT, 'android-5-invite-offer.png') });
    assert((await pop.getByRole('link', { name: 'I already have the app' }).getAttribute('href')) === `tagquest://join/${code}`, 'players who have the app can open the game in it');
    const [file] = await Promise.all([N.page.waitForEvent('download'), pop.getByRole('link', { name: 'Download APK' }).click()]);
    assert(file.url() === APK && file.suggestedFilename() === 'TagQuest.apk', 'the APK downloads: ' + file.url());
    await pop.getByText('Install the app').waitFor();
    assert((await pop.innerText()).includes(`${code.slice(0, 3)} ${code.slice(3)}`), 'the code to type in the app is shown');
    await N.page.screenshot({ path: join(OUT, 'android-6-invite-install.png') });
    // Android may throw the page away while the player is in the installer: the invite and the step are still there.
    await N.page.reload();
    const openIt = pop.getByRole('link', { name: 'Open in the app' });
    assert((await openIt.getAttribute('href')) === `tagquest://join/${code}`, 'opens this game in the app');
    // Nothing on this machine opens tagquest:// links, as on a phone without the app.
    await openIt.click();
    await N.page.getByText("The app isn't on this phone yet").waitFor();
    // On a phone with the app, it covers the page.
    await openIt.click();
    await N.page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await pop.getByText('Join in the app').waitFor();
    assert((await players()) === 'Hal', 'nobody joined from the browser meanwhile: ' + (await players()));
  });

  await step('"Join in the browser" carries on into the game, and the offer stays away for a week', async () => {
    await offer(N).getByRole('button', { name: 'Join in the browser' }).click();
    // Setting up ends in the lobby, so onboard()'s wait for Home may see it only for a moment, or never.
    await Promise.race([onboard(N, { name: 'Nia', avatar: 2 }).catch(() => {}), N.page.locator('.lobby-code b').waitFor()]);
    await N.page.locator('.lobby-code b').waitFor();
    await waitFor(async () => (await players()) === 'Hal, Nia', { msg: 'the host sees Nia' });
    assert(!/join/.test(await N.page.evaluate(() => location.hash)), 'the link has done its job');
    await N.page.reload();
    await N.page.locator('.lobby-code b').waitFor();

    const next = await host();
    await open(N, `#/join/${next}`);
    await N.page.locator('.lobby-code b').waitFor();
    assert((await offer(N).count()) === 0, 'no offer on the next invite');
    // Eight days on, the next invite offers it again.
    const later = await host();
    await N.page.evaluate(() => localStorage.setItem('tq.appOfferNo', String(Date.now() - 8 * 86_400_000)));
    await open(N, `#/join/${later}`);
    await offer(N).waitFor();
    await sleep(1000);
    assert((await players()) === 'Hal', 'a player with a profile also waits for the choice: ' + (await players()));
    await offer(N).getByRole('button', { name: 'Close' }).click();
    await waitFor(async () => (await players()) === 'Hal, Nia', { msg: 'closing the offer joins in the browser' });
    await N.context.close();
  });

  await step('no offer on an iPhone, in the app, for a watch link, or while no release has the APK', async () => {
    const code = await host();
    const none = async (name, opts, hash = `#/join/${code}`) => {
      const p = await phone(browser, { name, pos: CENTRE, base: srv.url, query: q + hash, errors, ...opts });
      await p.page.getByRole('button', { name: 'Play without an account' }).waitFor();
      await sleep(800);
      assert((await offer(p).count()) === 0, 'no offer: ' + name);
      await p.context.close();
    };
    await Promise.all([
      none('Iphone', { userAgent: IPHONE }),
      none('Inapp', { userAgent: APP_UA, noGeo: true, initScript: fakeApp({ versionCode: 10300, ...CENTRE }) }),
      none('Watcher', { userAgent: ANDROID_CHROME }, `#/watch/${code}`),
      none('Norelease', { userAgent: ANDROID_CHROME, initScript: "sessionStorage.setItem('tq.apkReleased', '0')" }),
    ]);
    await H.context.close();
  });

  const here = offset(CENTRE, 120, 60);
  const A = await phone(browser, { name: 'App', pos: CENTRE, base: srv.url, query: q, errors, userAgent: APP_UA, noGeo: true, initScript: fakeApp({ versionCode: 10000, lat: here.lat, lng: here.lng }) });
  const B = await phone(browser, { name: 'Web', pos: CENTRE, base: srv.url, query: q, errors });
  let code = '';

  await step('in the app, "Allow location" asks the app, and GPS comes from the app', async () => {
    await onboard(A, { name: 'Ada', avatar: 1 });
    assert((await calls(A, 'requestLocation')).length >= 1, 'asked the app for location permission');
    assert((await calls(A, 'startLocation')).length >= 1, "started the app's GPS");
    const fix = await waitFor(() => A.page.evaluate(() => window.__tq.locator.fix), { msg: 'a fix from the app' });
    assert(Math.abs(fix.lat - here.lat) < 1e-6 && Math.abs(fix.lng - here.lng) < 1e-6, 'the fix is the app position');
    assert((await A.page.getByTestId('get-android-app').count()) === 0, 'no download card inside the app');
    assert((await A.page.getByTestId('app-update').count()) === 0, 'no update banner for an up-to-date app');
  });

  await step('a player who skipped location and opens a game gets one prompt at a time, none dropped', async () => {
    // Android drops a permission prompt asked for while another is up: here each takes a moment to answer.
    const slow = `;(() => {
      const t = window.Capacitor.Plugins.TagQuest;
      const up = (window.__prompts = { now: 0, max: 0, seen: [] });
      const prompt = (name, result) => async () => {
        up.max = Math.max(up.max, ++up.now);
        up.seen.push(name);
        await new Promise((r) => setTimeout(r, 1500));
        up.now--;
        if (name === 'location') await t.requestLocation();
        return result;
      };
      const mine = {
        requestLocation: prompt('location', { granted: true, precise: true, state: 'granted', locationEnabled: true }),
        requestNotifications: prompt('notifications', { granted: true }),
      };
      window.Capacitor.Plugins.TagQuest = new Proxy(t, { get: (o, k) => mine[k] ?? o[k] });
    })()`;
    const N = await phone(browser, { name: 'New', pos: CENTRE, base: srv.url, query: q, errors, userAgent: APP_UA, noGeo: true, initScript: fakeApp({ versionCode: 10400, ...CENTRE }) + slow });
    const { page } = N;
    await page.getByRole('button', { name: /^(Let's play|Play without an account)$/ }).click();
    await page.getByPlaceholder('What friends call you').fill('Nia');
    await page.locator('.avatar-option').first().click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByText("I'll follow these rules").click();
    await page.getByText("I'm 13 or older").click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Not now' }).click();
    await page.getByRole('button', { name: 'Host a game' }).click();
    await waitFor(async () => (await calls(N, 'startGame')).length > 0, { msg: 'the game service starts' });
    const up = await page.evaluate(() => window.__prompts);
    assert(up.max === 1, 'never two prompts at once: ' + JSON.stringify(up));
    assert(up.seen.includes('location') && up.seen.includes('notifications'), 'both were asked: ' + JSON.stringify(up));
    await N.context.close();
  });

  await step("the You tab shows the app's status card", async () => {
    await A.page.getByRole('button', { name: 'You', exact: true }).click();
    const card = A.page.getByTestId('android-settings');
    await card.waitFor();
    await card.scrollIntoViewIfNeeded();
    await A.page.screenshot({ path: join(OUT, 'android-2-app-settings.png') });
    await card.getByRole('button', { name: 'Allow' }).click();
    assert((await calls(A, 'openSettings')).some((o) => o.what === 'battery'), 'battery shortcut opens Android settings');
    await A.page.getByRole('button', { name: 'Play' }).click();
  });

  await step('the app player hosts: the "game on" service starts and the app keeps the screen on', async () => {
    await A.page.getByRole('button', { name: 'Host a game' }).click();
    await A.page.locator('.lobby-code b').waitFor();
    code = (await A.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
    await waitFor(async () => (await calls(A, 'startGame')).length === 1, { msg: 'startGame' });
    const [g] = await calls(A, 'startGame');
    assert(/lobby/i.test(g.title), 'notification says lobby: ' + g.title);
    assert((await calls(A, 'requestNotifications')).length === 1, 'asked for the notification permission once');
    assert((await calls(A, 'keepAwake')).some((o) => o.on === true), 'screen kept on by the app');
  });

  await step('a browser player joins the app player’s game', async () => {
    await onboard(B, { name: 'Bob', avatar: 4 });
    await B.page.getByLabel('Game code').fill(code);
    await B.page.getByRole('button', { name: 'Join' }).click();
    await B.page.locator('.lobby-code b').waitFor({ timeout: 30000 });
    for (const p of [A, B]) await waitFor(async () => (await p.view())?.players.length === 2, { msg: `${p.name} sees 2 players` });
  });

  await step("a round starts: the notification shows the role, cues vibrate through the app, and the app's GPS reaches the browser in pings", async () => {
    const ids = (await A.view()).players;
    const ada = ids.find((p) => p.name === 'Ada');
    const bob = ids.find((p) => p.name === 'Bob');
    assert((await A.send({ t: 'settings', patch: { roundMin: 10, pingMin: 0.25, headStartMin: 0.1, zone: { kind: 'circle', c: CENTRE, r: 400 }, zoneBehaviour: 'fixed', pickTaggers: true } })).ok, 'settings');
    assert((await A.send({ t: 'assign', pid: bob.id, team: 'tagger' })).ok, 'Bob tagger');
    assert((await A.send({ t: 'assign', pid: ada.id, team: 'runner' })).ok, 'Ada runner');
    await A.page.getByRole('button', { name: /Start Classic/ }).click();
    for (const p of [A, B]) {
      const rv = p.page.locator('.reveal');
      await rv.waitFor({ timeout: 20000 });
      await rv.click().catch(() => {});
    }
    await waitFor(async () => (await calls(A, 'updateGame')).some((o) => /Runner/.test(o.title)), { msg: 'notification shows the Runner role' });
    await waitFor(async () => (await calls(A, 'vibrate')).length > 0, { msg: 'a cue vibrates through the app' });
    // Ada moves (in the app's GPS only); the browser tagger's next ping shows her new spot.
    const moved = offset(CENTRE, -90, 140);
    await A.page.evaluate((p) => (window.__nativePos = p), moved);
    const ping = await waitFor(
      async () => {
        const v = await B.view();
        const mine = (v?.pings || []).filter((x) => x.pid === ada.id);
        const last = mine[mine.length - 1];
        return last && Math.abs(last.at.lat - moved.lat) < 1e-5 && Math.abs(last.at.lng - moved.lng) < 1e-5 ? last : null;
      },
      { timeout: 45000, msg: "a ping at the app player's new position" },
    );
    console.log(`\n  ping #${ping.n} at ${ping.at.lat.toFixed(5)}, ${ping.at.lng.toFixed(5)}`);
    await A.page.screenshot({ path: join(OUT, 'android-3-app-round.png') });
  });

  await step('app 1.0 asks for an update before voice chat; game alerts go to the app as notifications', async () => {
    await A.page.getByRole('button', { name: 'Radio' }).click();
    await A.page.getByRole('tab', { name: /Runners/ }).click();
    await A.page.locator('.call-panel').getByRole('button', { name: 'Join' }).click();
    await waitFor(async () => /Update the Tag Quest app to use voice chat/.test(await A.text()), { msg: 'update needed for voice chat' });
    assert(!(await A.page.evaluate(() => window.__tq.call.joined)), 'not in the call');
    await A.page.getByRole('button', { name: 'Close', exact: true }).click();
    await waitFor(async () => (await calls(A, 'alert')).some((o) => /Ping/.test(o.text) && o.kind === 'ping'), { timeout: 30000, msg: 'a ping reaches the app as a "ping" notification' });
    await B.send({ t: 'radio', text: 'Everyone back to the gate', ch: 'all' });
    await waitFor(async () => (await calls(A, 'alert')).some((o) => /Bob: Everyone back to the gate/.test(o.text) && o.kind === 'msg'), { msg: 'a message to everyone reaches the app as a "msg" notification' });
    // The "game on" notification counts down to the end of the round (lock screen clock).
    const v = await A.view();
    const notes = [...(await calls(A, 'startGame')), ...(await calls(A, 'updateGame'))].filter((o) => o?.endsAt);
    const last = notes.at(-1);
    assert(last, 'the game notification gets a countdown: ' + JSON.stringify(notes));
    const expect = Date.now() + (v.timers.roundEndG - (v.game + (Date.now() - v.now)));
    assert(Math.abs(last.endsAt - expect) < 15000, `countdown ends with the round (${last.endsAt} vs ${expect})`);
    console.log(`\n  game notification: ${last.title} / ${last.text} (ends in ${Math.round((last.endsAt - Date.now()) / 1000)} s)`);
  });

  await step('the round ending reaches the app as a "round" notification', async () => {
    assert((await A.send({ t: 'end' })).ok, 'the host (app) ends the round');
    await waitFor(async () => (await calls(A, 'alert')).some((o) => o.kind === 'round' && /round over/i.test(o.title)), { timeout: 20000, msg: 'round over alert' });
    const o = (await calls(A, 'alert')).find((o) => o.kind === 'round' && /round over/i.test(o.title));
    console.log(`\n  ${o.title}: ${o.text}`);
  });

  await step('leaving the game stops the service and lets the screen sleep', async () => {
    await A.page.evaluate(() => window.__tq.app.endSession(true));
    await waitFor(async () => (await calls(A, 'stopGame')).length >= 1, { msg: 'stopGame' });
    assert((await calls(A, 'keepAwake')).at(-1).on === false, 'screen allowed to sleep again');
    await waitFor(async () => /host ended/i.test(await B.text()), { timeout: 20000, msg: 'the browser player is told' });
  });

  await step('a video saves to the gallery and goes to the share sheet through the app; its link opens in the app too', async () => {
    const v = await phone(browser, { name: 'Viv', pos: CENTRE, base: srv.url, query: `night-chase${q}`, errors, userAgent: APP_UA, noGeo: true, initScript: fakeApp({ versionCode: 10300, lat: CENTRE.lat, lng: CENTRE.lng }) });
    await v.page.locator('.vp video[src*="night-chase.mp4"]').waitFor();
    const mp4 = readFileSync(join(ROOT, 'public', 'video', 'night-chase.mp4'));
    const whole = (f) => f.name === 'tag-quest-night-chase.mp4' && f.mime === 'video/mp4' && Buffer.from(f.data, 'base64').equals(mp4);
    await v.page.getByRole('button', { name: 'Save the video' }).click();
    await v.page.getByText('Saved to your gallery').waitFor();
    const [saved] = await calls(v, 'saveVideo');
    assert(whole(saved), 'the whole video reaches the gallery');
    await v.page.getByRole('button', { name: 'Share the video' }).click();
    const [sent] = await waitFor(async () => { const c = await calls(v, 'shareFile'); return c.length && c; }, { msg: 'the share sheet' });
    assert(whole(sent) && sent.text.endsWith('/night-chase'), `the share sheet gets the video and its link (${sent.text})`);
    await v.context.close();
    // Apps before 1.2 have neither.
    const old = await phone(browser, { name: 'Ona', pos: CENTRE, base: srv.url, query: `${q}#/video/night-chase`, errors, userAgent: APP_UA, noGeo: true, initScript: fakeApp({ versionCode: 10100, lat: CENTRE.lat, lng: CENTRE.lng }) });
    await old.page.getByRole('button', { name: 'Save the video' }).click();
    await old.page.getByText('Update the Tag Quest app to save videos.').waitFor();
    await old.context.close();
  });

  await step('an app older than the site needs shows an update banner', async () => {
    const old = await phone(browser, { name: 'Old', pos: CENTRE, base: srv.url, query: q, errors, userAgent: APP_UA, noGeo: true, initScript: fakeApp({ versionCode: 1, lat: CENTRE.lat, lng: CENTRE.lng }) });
    await onboard(old, { name: 'Ola' });
    await old.page.getByTestId('app-update').waitFor();
    await old.page.screenshot({ path: join(OUT, 'android-4-update-banner.png') });
  });
} catch (e) {
  failed = true;
  console.log('FAILED');
  console.error(e);
  let i = 0;
  for (const c of browser.contexts()) for (const pg of c.pages()) await pg.screenshot({ path: join(OUT, `android-fail-${++i}.png`) }).catch(() => {});
}

const pageErrors = errors.filter((e) => !/tiles|Failed to load resource|geolocation|does not have a registered handler/i.test(e));
if (pageErrors.length) {
  console.log('Page errors:');
  for (const e of pageErrors) console.log('  ' + e);
}
await browser.close();
relay.close();
await srv.close();
await sleep(50);
process.exit(failed || pageErrors.length ? 1 : 0);
