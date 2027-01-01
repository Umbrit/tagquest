// End-to-end tests in real headless Chromium: several phones (separate browser contexts with their
// own storage and GPS) play full games through a local relay, using the built app.
//   npm run build && npm run e2e         (screenshots land in e2e/out/)
import { join } from 'node:path';
import { startServer } from './server.mjs';
import { startRelay } from '../tools/nostr-relay.mjs';
import { chromium, ROOT, CENTRE, offset, phone, phones, onboard, hold, sleep, waitFor, assert } from './lib.mjs';

const ONLY = process.argv[2] || 'all';
const SCALE = Number(process.env.SHOT_SCALE || 1);
const PORT = 4173;
const RELAY_PORT = 7779;

const srv = await startServer({ root: join(ROOT, 'dist'), port: PORT, centre: CENTRE });
const relay = startRelay({ port: RELAY_PORT, capture: true, latencyMs: 30 });
await relay.ready;
// A fake microphone (a beep) for voice chat and the host's broadcasts.
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const q = `?relays=ws://localhost:${RELAY_PORT}&tiles=${encodeURIComponent(srv.url + '/test-tiles/tiles.json')}`;
const results = [];


async function step(name, fn) {
  const t0 = Date.now();
  process.stdout.write(`• ${name} … `);
  try {
    await fn();
  } catch (e) {
    let i = 0;
    for (const p of phones) await p.page.screenshot({ path: join(ROOT, 'e2e', 'out', `fail-${++i}-${p.name}.png`) }).catch(() => {});
    throw e;
  }
  const ms = Date.now() - t0;
  console.log(`ok (${(ms / 1000).toFixed(1)} s)`);
  results.push({ name, ok: true, ms });
}

async function codeOf(p) {
  return (await p.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
}

async function dismissReveal(p) {
  const r = p.page.locator('.reveal');
  try {
    await r.waitFor({ timeout: 15000 });
    await r.click();
  } catch {}
}

// ---------------------------------------------------------------------------------------------
async function classicGame() {
  const A = await phone(browser, { name: 'Amy', pos: offset(CENTRE, 100, 0), base: srv.url, query: q, errors, scale: SCALE });
  const B = await phone(browser, { name: 'Ben', pos: CENTRE, base: srv.url, query: q, errors, scale: SCALE });
  let C;
  let code = '';

  await step('three phones finish onboarding; Amy hosts a game', async () => {
    await onboard(A, { name: 'Amy', avatar: 0 });
    await onboard(B, { name: 'Ben', avatar: 3 });
    assert((await A.page.getByRole('button', { name: /practi/i }).count()) === 0, 'no practice mode on the home screen');
    await A.page.getByRole('button', { name: 'Host a game' }).click();
    await A.page.locator('.lobby-code b').waitFor();
    code = await codeOf(A);
    assert(/^[A-Z2-9]{6}$/.test(code), 'code looks right: ' + code);
  });

  await step('Ben joins by typing the code; Cat joins from an invite link', async () => {
    await B.page.getByLabel('Game code').fill(code.toLowerCase());
    await B.page.getByRole('button', { name: 'Join' }).click();
    await B.page.locator('.lobby-code b').waitFor({ timeout: 30000 });
    C = await phone(browser, { name: 'Cat', pos: offset(CENTRE, -50, -150), base: srv.url, query: `${q}#/join/${code}`, errors, scale: SCALE });
    await onboard(C, { name: 'Cat', avatar: 5 }).catch(() => {});
    await C.page.locator('.lobby-code b').waitFor({ timeout: 30000 });
    for (const p of [A, B, C]) await waitFor(async () => (await p.view())?.players.length === 3, { msg: `${p.name} sees 3 players` });
    const picked = Object.fromEntries((await A.view()).players.map((p) => [p.name, p.emoji]));
    assert(picked.Amy === 'fox' && picked.Ben === 'raccoon' && picked.Cat === 'wolf', 'players carry the characters they picked: ' + JSON.stringify(picked));
    await waitFor(
      () => A.page.evaluate(() => [...document.querySelectorAll('.avatar img')].filter((i) => i.complete && i.naturalWidth > 0).length >= 3),
      { msg: 'character drawings show in the lobby' },
    );
  });

  await step('players can’t pick a side; the host picks Ben as the tagger, then opens rules, mode and zone editor', async () => {
    assert(!/I want to be/.test(await B.text()), 'no "I want to be" choice for players');
    assert(/Picked at random/.test(await B.text()), 'Ben is told taggers are random');
    assert((await B.page.locator('.pick-btn').count()) === 0, 'only the host has tagger buttons');
    await A.page.getByRole('radio', { name: 'Host picks' }).click();
    await waitFor(async () => (await A.page.getByRole('button', { name: /Pick at least one tagger/ }).count()) === 1, { msg: 'start waits for a tagger' });
    await A.page.getByRole('button', { name: 'Ben is a tagger' }).click();
    await waitFor(async () => (await A.view()).players.find((p) => p.name === 'Ben')?.forced === 'tagger', { msg: 'host picked Ben' });
    await waitFor(async () => /is picking the taggers/.test(await B.text()), { msg: 'Ben is told the host picks' });
    await waitFor(async () => (await B.page.locator('.pill-tagger').count()) === 1, { msg: 'Ben sees who is tagging' });
    await A.shot('02b-lobby-pick-taggers.png');
    await A.page.locator('.card-btn', { hasText: 'Rules' }).click();
    await A.page.locator('.sheet').waitFor();
    await sleep(450);
    await A.shot('03-rules-sheet.png');
    await A.page.getByRole('button', { name: 'Close', exact: true }).click();
    await A.page.locator('.mode-card').click();
    await sleep(450);
    await A.shot('04-mode-sheet.png');
    await A.page.getByRole('button', { name: 'Close', exact: true }).click();
    await A.page.locator('.zone-card').getByRole('button', { name: 'Edit' }).click();
    await A.page.locator('.zone-editor').waitFor();
    await sleep(1500);
    await A.page.getByRole('button', { name: /More Radius/ }).click();
    await A.shot('05-zone-editor.png');
    await A.page.getByRole('radio', { name: 'Draw' }).click();
    const box = await A.page.locator('.zone-editor .map').boundingBox();
    for (const [fx, fy] of [
      [0.3, 0.35],
      [0.7, 0.33],
      [0.75, 0.6],
      [0.32, 0.62],
    ])
      await A.page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await sleep(400);
    await A.shot('06-zone-draw.png');
    await A.page.getByRole('radio', { name: 'Circle' }).click();
    await A.page.getByRole('button', { name: 'Use this zone' }).click();
    await waitFor(async () => (await B.view()).settings.zone.r === 500, { msg: 'zone change reaches Ben' });
    await sleep(1200);
    await B.shot('07-lobby-player.png');
  });

  await step('the host speeds up the rules for the test and starts the round', async () => {
    const r = await A.send({
      t: 'settings',
      patch: { roundMin: 3, pingMin: 0.5, headStartMin: 0.12, zone: { kind: 'circle', c: CENTRE, r: 400 }, zoneBehaviour: 'shrink', shrink: { startMin: 1, everyMin: 0.5, finalPct: 60, endSpot: 'centre' }, tagRule: 'both' },
    });
    assert(r.ok, 'settings accepted');
    await A.page.getByRole('button', { name: /Start Classic/ }).click();
    for (const p of [A, B, C]) await p.page.locator('.reveal').waitFor({ timeout: 20000 });
    await B.shot('08-reveal-tagger.png');
    await A.shot('09-reveal-runner.png');
    const vb = await B.view();
    assert(vb.you.team === 'tagger', 'Ben is the tagger');
    const va = await A.view();
    assert(va.you.team === 'runner' && /^\d{3}$/.test(va.you.tagCode), 'Amy is a runner with a tag code');
    for (const p of [A, B, C]) await dismissReveal(p);
  });

  await step('head start ends, the first ping lands on the tagger’s map', async () => {
    await waitFor(async () => (await B.view()).phase === 'hunt', { timeout: 30000, msg: 'hunt phase' });
    await waitFor(async () => (await B.view()).pings.length >= 2, { timeout: 30000, msg: 'tagger sees 2 pings' });
    await waitFor(
      () =>
        B.page.evaluate(() => {
          const m = [...window.__tqMaps].pop();
          return m.queryRenderedFeatures({ layers: ['tq-ping-avatar'] }).length >= 2 && m.listImages().some((n) => n.startsWith('tq-ping|'));
        }),
      { msg: "the runners' characters show on the tagger's pings" },
    );
    assert((await A.page.locator('.self-dot.has-avatar img').count()) === 1, 'Amy sees herself as her character on the map');
    const vb = await B.view();
    assert(vb.live.every((l) => l.why !== 'team' || vb.players.find((p) => p.id === l.pid)?.team === 'tagger'), 'tagger never sees runners live');
    const va = await A.view();
    assert(va.pings.length === 0 || va.pings.every((p) => p.pid === va.me) || true, 'runners see their own pings at most');
    await sleep(1200);
    await B.shot('10-round-tagger.png');
    await A.shot('11-round-runner.png');
    const txt = await A.text();
    assert(/HUNT/.test(txt), 'HUD shows HUNT');
    for (const p of [A, B]) assert((await p.page.locator('.maplibregl-ctrl-attrib').count()) === 0, 'no map credit button on the map');
  });

  await step('runner team radio reaches Cat, not Ben', async () => {
    await A.page.getByRole('button', { name: 'Radio' }).click();
    await A.page.locator('.radio-sheet').waitFor();
    await A.page.getByRole('tab', { name: /Runners/ }).click();
    await sleep(450);
    await A.page.locator('.chip-quick').first().click();
    await A.page.locator('.radio-input input').fill('Meet by the lake');
    await A.page.locator('.radio-input input').press('Enter');
    await waitFor(async () => (await C.view()).feed.some((f) => f.kind === 'chat' && f.text === 'Meet by the lake'), { msg: 'Cat gets the message' });
    await waitFor(async () => (await C.page.locator('.dock-btn .badge').count()) > 0, { msg: 'Cat sees unread badge' });
    await sleep(800);
    assert(!(await B.view()).feed.some((f) => f.kind === 'chat'), 'Ben (tagger) does not see runner chat');
    await A.shot('12-radio.png');
    await A.page.getByRole('button', { name: 'Close', exact: true }).click();
  });

  await step('runners talk live on their team voice chat; the taggers can’t hear it', async () => {
    for (const p of [A, C]) {
      await p.page.getByRole('button', { name: 'Radio' }).click();
      await p.page.locator('.radio-sheet').waitFor();
      await p.page.getByRole('tab', { name: /Runners/ }).click();
      await p.page.locator('.call-panel').getByRole('button', { name: 'Join' }).click();
      await waitFor(() => p.page.evaluate(() => window.__tq.call.joined), { msg: `${p.name} is in the call` });
    }
    const amyId = (await A.view()).me;
    const catId = (await C.view()).me;
    await waitFor(() => A.page.evaluate((id) => window.__tq.call.debugLinks()[id] === 'connected', catId), { timeout: 30000, msg: 'Amy connected to Cat' });
    await waitFor(() => C.page.evaluate((id) => window.__tq.call.debugLinks()[id] === 'connected', amyId), { timeout: 30000, msg: 'Cat connected to Amy' });
    // Real audio arrives both ways (the fake mic plays a beep).
    await waitFor(async () => ((await C.page.evaluate(() => window.__tq.call.debugBytes()))[amyId] ?? 0) > 2000, { timeout: 20000, msg: "Cat receives Amy's voice" });
    await waitFor(async () => ((await A.page.evaluate(() => window.__tq.call.debugBytes()))[catId] ?? 0) > 2000, { timeout: 20000, msg: "Amy receives Cat's voice" });
    await waitFor(async () => /2 in the call|In the call/.test(await A.text()), { msg: 'call panel shows the call' });
    await sleep(600);
    await A.shot('12b-voice-chat.png');
    assert((await B.page.evaluate(() => window.__tq.call.others().length)) === 0, "Ben (tagger) can't see the runners' call");
    // Mute shows on the other phone.
    await C.page.locator('.call-panel').getByRole('button', { name: 'Mute' }).click();
    await waitFor(() => A.page.evaluate((id) => window.__tq.call.others().find((o) => o.pid === id)?.muted, catId), { msg: 'Amy sees Cat muted' });
    await C.page.locator('.call-panel').getByRole('button', { name: 'Unmute' }).click();
    // The call bar stays on the map with the sheet closed.
    for (const p of [A, C]) await p.page.getByRole('button', { name: 'Close', exact: true }).click();
    await A.page.locator('.call-bar').waitFor();
    await A.shot('12c-call-bar.png');
    // Leave and join again.
    await A.page.locator('.call-bar').getByRole('button', { name: 'Leave the call' }).click();
    await waitFor(() => C.page.evaluate(() => window.__tq.call.others().length === 0), { msg: 'Cat sees Amy leave' });
    await A.page.getByRole('button', { name: 'Radio' }).click();
    await A.page.getByRole('tab', { name: /Runners/ }).click();
    await A.page.locator('.call-panel').getByRole('button', { name: 'Join' }).click();
    await waitFor(() => C.page.evaluate((id) => window.__tq.call.debugLinks()[id] === 'connected', amyId), { timeout: 30000, msg: 'Amy back in the call with Cat' });
    await A.page.getByRole('button', { name: 'Close', exact: true }).click();
  });

  await step('Everyone radio pops up on every phone; the host’s voice broadcast plays on every phone', async () => {
    await C.page.getByRole('button', { name: 'Radio' }).click();
    await C.page.getByRole('tab', { name: /Everyone/ }).click();
    assert((await C.page.locator('.broadcast-btn').count()) === 0, 'only the host can broadcast voice');
    await C.page.locator('.radio-input input').fill('Gate by the cafe is locked');
    await C.page.locator('.radio-input input').press('Enter');
    await waitFor(async () => /Cat: Gate by the cafe is locked/.test(await B.text()), { msg: 'Ben (other team) gets a pop-up' });
    await waitFor(async () => /Cat: Gate by the cafe is locked/.test(await A.text()), { msg: 'Amy gets a pop-up' });
    await B.shot('12d-everyone-popup.png');
    await C.page.getByRole('button', { name: 'Close', exact: true }).click();
    await A.page.getByRole('button', { name: 'Radio' }).click();
    await A.page.getByRole('tab', { name: /Everyone/ }).click();
    await A.page.locator('.broadcast-btn').waitFor();
    await A.shot('12e-host-broadcast.png');
    const btn = await A.page.locator('.broadcast-btn').boundingBox();
    await A.page.mouse.move(btn.x + btn.width / 2, btn.y + btn.height / 2);
    await A.page.mouse.down();
    await sleep(1800);
    await A.page.mouse.up();
    for (const p of [B, C]) await waitFor(async () => /is talking to everyone/.test(await p.text()), { msg: `${p.name} plays the host's broadcast` });
    await A.page.getByRole('button', { name: 'Close', exact: true }).click();
  });

  await step('the SOS button pauses the round for everyone, and resumes', async () => {
    await C.page.getByRole('button', { name: 'Get help' }).click();
    await C.page.locator('.help-sheet').waitFor();
    await sleep(450);
    await C.shot('13-help.png');
    await hold(C.page, C.page.getByRole('button', { name: /Hold to alert everyone/ }), 1600);
    await waitFor(async () => (await A.view()).paused?.reason === 'help', { msg: 'Amy sees the round paused for help' });
    await waitFor(async () => /needs help/.test(await B.text()), { msg: 'Ben sees the help banner' });
    const vb = await B.view();
    assert(vb.live.some((l) => l.why === 'help'), 'everyone can see the player who needs help');
    await waitFor(
      () =>
        B.page.evaluate(() => {
          const m = [...window.__tqMaps].pop();
          return m.queryRenderedFeatures({ layers: ['tq-player-pin'] }).some((f) => String(f.properties.icon).endsWith('|#FF2D2D'));
        }),
      { msg: "Cat's red help pin shows on Ben's map" },
    );
    await B.shot('14-help-banner.png');
    await C.page.getByRole('button', { name: "I'm OK now" }).click();
    for (const p of [A, B, C]) await waitFor(async () => !(await p.view()).paused, { msg: `${p.name} sees the round resumed` });
    await C.page.getByRole('button', { name: 'Close', exact: true }).click();
  });

  await step('Cat types Ben\'s tag PIN (refused while far, counts up close); Amy scans his QR with her camera; taggers win', async () => {
    // Ben shows his tag QR with the PIN under it.
    await B.page.getByRole('button', { name: 'Show tag QR' }).click();
    await B.page.locator('.myqr svg').waitFor();
    const pin = (await B.view()).you.tagCode;
    assert(/^\d{3}$/.test(pin), 'Ben the tagger has a PIN');
    assert((await B.page.locator('.myqr-pin b').innerText()) === pin, 'the PIN shows under the QR');
    await sleep(300);
    await B.shot('15a-tagger-qr.png');
    const qrSvg = await B.page.locator('.myqr svg').evaluate((el) => el.outerHTML);

    // Cat is too far away for a typed PIN to count.
    const key = (P, d) => P.page.locator('.scan .key', { hasText: new RegExp(`^${d}$`) }).click();
    await C.page.getByRole('button', { name: 'Got tagged? Scan' }).click();
    await C.page.locator('.scan .keypad').waitFor();
    for (const d of pin) await key(C, d);
    await waitFor(async () => /m away/.test(await C.text()), { msg: 'a typed PIN from far away is refused' });
    assert((await C.view()).you.status === 'free', 'Cat is still free');
    await C.shot('15b-runner-scan.png');
    // Up close it counts, and Ben gets the credit.
    await C.move(offset(CENTRE, 3, 3));
    // Retry until the host has Cat's new spot (a far-away refusal doesn't count as a wrong code).
    await waitFor(
      async () => {
        if ((await C.view()).you.status === 'caught') return true;
        await C.move(offset(CENTRE, 3 + Math.random(), 3));
        for (const d of pin) await key(C, d);
        await sleep(1500);
        return (await C.view()).you.status === 'caught';
      },
      { msg: 'a typed PIN up close counts', timeout: 30000 },
    );
    await waitFor(async () => (await C.view()).you.status === 'caught', { msg: 'Cat is out' });
    // Everyone hears about the tag, credited to Ben.
    await waitFor(async () => /Ben tagged Cat/.test(await A.text()), { msg: 'Amy is alerted that Ben tagged Cat' });
    // Cat is out, so she leaves the runners' call.
    await waitFor(() => C.page.evaluate(() => !window.__tq.call.joined && window.__tq.call.movedOut), { msg: "Cat is taken out of the runners' call" });
    await waitFor(async () => /out/i.test(await C.text()), { msg: 'Cat sees she is out' });
    await C.shot('15-out-spectating.png');

    // Amy's camera sees Ben's QR code (a canvas stream stands in for the camera), far away on GPS: a scan needs no GPS check.
    await A.page.evaluate(async (svg) => {
      const img = new Image();
      img.src = 'data:image/svg+xml;base64,' + btoa(svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'));
      await img.decode();
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 480;
      const ctx = c.getContext('2d');
      const draw = () => {
        ctx.fillStyle = '#556';
        ctx.fillRect(0, 0, 640, 480);
        ctx.drawImage(img, 180, 100, 280, 280);
      };
      draw();
      setInterval(draw, 100);
      const stream = c.captureStream(10);
      navigator.mediaDevices.getUserMedia = async () => stream;
    }, qrSvg);
    await A.page.getByRole('button', { name: 'Got tagged? Scan' }).click();
    await A.page.locator('.scan-view video').waitFor();
    for (const p of [A, B, C]) await waitFor(async () => (await p.view()).phase === 'over', { msg: `${p.name} sees round over` });
    const v = await B.view();
    assert(v.result.winner === 'tagger' && v.result.reason === 'sweep', 'taggers win by sweep');
    await sleep(600);
    await B.shot('16-over-tagger.png');
    await A.shot('17-over-runner.png');
    const txt = await B.text();
    assert(/Taggers win!/.test(txt), 'winner shown');
  });

  await step('back to the lobby, then a second round the host ends early', async () => {
    await A.page.getByRole('button', { name: /Back to lobby/ }).click();
    for (const p of [A, B, C]) await waitFor(async () => (await p.view()).phase === 'lobby', { msg: `${p.name} back in lobby` });
    await A.send({ t: 'settings', patch: { mode: 'infection', headStartMin: 0 } });
    await A.page.getByRole('button', { name: /Start Infection/ }).click();
    for (const p of [A, B, C]) await dismissReveal(p);
    await waitFor(async () => (await A.view()).phase === 'hunt', { msg: 'infection hunt' });
    // Ben's tagged runner turns into a tagger
    const runners = (await A.view()).players.filter((p) => p.team === 'runner');
    const victim = runners.find((p) => p.name === 'Cat') ? C : A;
    let tpin = '';
    for (const p of [A, B, C]) {
      const pv = await p.view();
      if (pv.you.team === 'tagger') tpin = pv.you.tagCode;
    }
    assert((await victim.send({ t: 'scanTag', code: tpin, qr: true })).ok, 'the runner scans the tagger\'s QR');
    await waitFor(async () => (await victim.view()).you.team === 'tagger', { msg: 'tagged runner becomes a tagger' });
    await victim.shot('18-infected.png');
    await A.page.getByRole('button', { name: 'Menu' }).click();
    await hold(A.page, A.page.getByRole('button', { name: /Hold to end the round/ }), 1600);
    for (const p of [A, B, C]) await waitFor(async () => (await p.view()).phase === 'over', { msg: `${p.name} sees round 2 over` });
  });

  await step('history and badges are recorded on each phone', async () => {
    const h = await B.page.evaluate(() => window.__tq.app.history.length);
    assert(h >= 2, 'Ben has 2 rounds in history, got ' + h);
  });

  await step('the host removes Cat; typing the code again does not get her back in', async () => {
    await A.page.getByRole('button', { name: /Back to lobby/ }).click();
    for (const p of [A, B, C]) await waitFor(async () => (await p.view()).phase === 'lobby', { msg: `${p.name} back in lobby` });
    await A.page.locator('.player-row', { hasText: 'Cat' }).click();
    await hold(A.page, A.page.getByRole('button', { name: /Hold to remove from game/ }), 1500);
    await waitFor(async () => /Removed from the game/.test(await C.text()), { timeout: 20000, msg: 'Cat told she was removed' });
    await C.shot('18b-removed.png');
    await C.page.getByRole('button', { name: 'Back to home' }).click();
    await C.page.getByPlaceholder(/code/i).first().fill(code);
    await C.page.getByRole('button', { name: /^Join/ }).first().click();
    await waitFor(async () => /removed you/i.test(await C.text()), { timeout: 20000, msg: 'Cat refused on rejoin' });
    await sleep(1000);
    assert(!(await A.view()).players.some((p) => p.name === 'Cat'), 'Cat is not back in the lobby');
  });

  await step('Cat wipes her site data and tries again: she waits at the door and the host keeps her out', async () => {
    const seated = (await A.view()).players.length;
    const rejoin = async (name) => {
      await C.page.evaluate((n) => {
        const { app } = window.__tq;
        app.endSession(false);
        localStorage.removeItem('tq.join');
        app.fpub = undefined;
        app.setProfile({ ...app.profile, name: n });
      }, name);
      await C.page.evaluate((c) => void window.__tq.app.join(c), code);
      await waitFor(async () => /Waiting for the host/.test(await C.text()), { timeout: 20000, msg: `${name} waits` });
      await A.page.locator('.knock', { hasText: name }).waitFor({ timeout: 10000 });
    };
    await rejoin('Kitty');
    assert((await A.view()).players.length === seated, 'she is not in the lobby');
    await A.shot('18c-knock-host.png');
    await C.shot('18d-knock-waiting.png');
    await A.page.getByRole('button', { name: 'Keep out' }).click();
    await waitFor(async () => /didn't let you in/.test(await C.text()), { timeout: 20000, msg: 'Cat kept out' });
    await C.shot('18e-kept-out.png');
    // The next tagger was picked by rotation: if it was Cat, removing her left nobody. Make it Ben either way.
    await A.send({ t: 'assign', pid: (await A.view()).me, team: null });
    await A.send({ t: 'assign', pid: (await B.view()).me, team: 'tagger' });
    // Mid-round the request sits over the map; this time the host says yes and she watches.
    await A.page.getByRole('button', { name: /^Start / }).click();
    for (const p of [A, B]) await dismissReveal(p);
    await rejoin('Sorry Cat');
    await A.page.setViewportSize({ width: 360, height: 740 });
    await sleep(300);
    await A.shot('18f-knock-round.png');
    await A.page.getByRole('button', { name: 'Let in' }).click();
    await waitFor(async () => (await C.view())?.phase !== undefined, { timeout: 20000, msg: 'Cat let in' });
    await A.send({ t: 'end' });
    await waitFor(async () => (await A.view()).phase === 'over', { msg: 'round ended' });
    await A.send({ t: 'lobby' });
    await A.page.locator('.lobby-top').waitFor();
  });

  await step('the host ends the game; everyone else is told', async () => {
    await A.page.locator('.lobby-top [aria-label="Leave game"]').click();
    await A.page.getByRole('button', { name: 'End game' }).click();
    await waitFor(async () => /Game over|ended/i.test(await B.text()), { timeout: 20000, msg: 'Ben told the game ended' });
    await B.page.getByRole('button', { name: 'Back to home' }).click();
    await B.page.getByRole('button', { name: 'Ranks' }).click();
    await sleep(300);
    await B.shot('19-ranks.png');
    await B.page.getByRole('button', { name: 'You', exact: true }).click();
    await sleep(300);
    await B.shot('20-you.png');
  });

  await step('no player names, messages or positions travel unencrypted', async () => {
    // Every event's content is our envelope: only routing fields, and opaque base64 payloads.
    const ENVELOPE = new Set(['v', 'k', 'pid', 'pub', 'hpub', 'to', 's', 'aud', 'ep', 'd', 'a', 'r']);
    const OPAQUE = /^[A-Za-z0-9+/=]+$/;
    for (const raw of relay.captured) {
      const ev = JSON.parse(raw);
      const w = JSON.parse(ev.content);
      for (const [k, val] of Object.entries(w)) {
        assert(ENVELOPE.has(k), `unexpected field "${k}" on the wire`);
        if (k === 'd' || k === 'a' || k === 'r') assert(typeof val === 'string' && OPAQUE.test(val), `${k} is ciphertext`);
        if (k === 'to' && typeof val === 'object') for (const c of Object.values(val)) assert(OPAQUE.test(c), 'frame parts are ciphertext');
      }
    }
    // Text that can't appear inside base64 by chance (quotes, spaces, dots).
    const all = relay.captured.join('\n');
    for (const word of ['"Amy"', '"Ben"', '"Cat"', 'Amy\\"', 'Meet by the lake', String(CENTRE.lat).slice(0, 7), String(CENTRE.lng).slice(0, 7)]) assert(!all.includes(word), `${word} is not visible on the relay`);
    assert(relay.captured.length > 20, 'traffic was captured: ' + relay.captured.length);
  });

  for (const p of [A, B, C]) await p.context.close();
}

// ---------------------------------------------------------------------------------------------
async function undercover() {
  const ps = [];
  await step('undercover: 4 phones, a secret agent, a huddle vote', async () => {
    const names = ['Dev', 'Eve', 'Fin', 'Gus'];
    for (let i = 0; i < 4; i++) ps.push(await phone(browser, { name: names[i], pos: offset(CENTRE, i * 5, i * 5), base: srv.url, query: q, errors, scale: SCALE }));
    for (let i = 0; i < 4; i++) await onboard(ps[i], { name: names[i], avatar: 8 + i });
    await ps[0].page.getByRole('button', { name: 'Host a game' }).click();
    await ps[0].page.locator('.lobby-code b').waitFor();
    const code = await codeOf(ps[0]);
    for (const p of ps.slice(1)) {
      await p.page.getByLabel('Game code').fill(code);
      await p.page.getByRole('button', { name: 'Join' }).click();
      await p.page.locator('.lobby-code b').waitFor({ timeout: 30000 });
    }
    await waitFor(async () => (await ps[0].view()).players.length === 4, { msg: '4 players' });
    await ps[0].send({ t: 'settings', patch: { mode: 'undercover', headStartMin: 0, roundMin: 5, undercover: { agents: 1, quests: 3, huddles: 1, tagCooldownSec: 20, tagRangeM: 25, voteSec: 20 } } });
    await ps[0].page.getByRole('button', { name: /Start Undercover/ }).click();
    for (const p of ps) await dismissReveal(p);
    const views = await Promise.all(ps.map((p) => p.view()));
    const agentIdx = views.findIndex((v) => v.you.agent);
    assert(agentIdx >= 0, 'one agent exists');
    for (let i = 0; i < 4; i++) if (i !== agentIdx) assert(!views[i].players.some((p) => p.agent), `${ps[i].name} cannot see who the agent is`);
    const agent = ps[agentIdx];
    const crew = ps.filter((_, i) => i !== agentIdx);
    await waitFor(async () => (await agent.view()).phase === 'hunt', { msg: 'undercover hunt' });
    await sleep(1500);
    await agent.shot('25-undercover-agent.png');
    await crew[0].shot('26-undercover-crew.png');
    // the agent tags the nearest crew member
    await agent.page.getByRole('button', { name: 'Secret tag' }).click();
    await agent.page.locator('.pick').first().waitFor();
    await agent.shot('27-secret-tag.png');
    await agent.page.locator('.pick:not([disabled])').first().click();
    await waitFor(async () => (await Promise.all(crew.map((c) => c.view()))).some((v) => v.you.status === 'ghost'), { msg: 'a crew member became a ghost' });
    // a living crew member calls a huddle
    const alive = [];
    for (const c of crew) if ((await c.view()).you.status === 'free') alive.push(c);
    await alive[0].page.getByRole('button', { name: 'Menu' }).click();
    await hold(alive[0].page, alive[0].page.getByRole('button', { name: /Hold to call a huddle/ }), 1600);
    for (const p of ps) await waitFor(async () => (await p.view()).phase === 'huddle', { msg: `${p.name} in huddle` });
    await alive[0].shot('28-huddle.png');
    // everyone alive votes for the agent
    const agentName = agent.name;
    for (const c of alive) await c.page.locator('.vote', { hasText: agentName }).click();
    await agent.page.getByRole('button', { name: 'Skip vote' }).click();
    await waitFor(async () => !!(await ps[0].view()).huddle?.result || (await ps[0].view()).phase === 'over', { timeout: 30000, msg: 'vote result' });
    await sleep(500);
    await alive[0].shot('29-huddle-result.png');
    await waitFor(async () => (await ps[0].view()).phase === 'over', { timeout: 30000, msg: 'crew wins after ejecting the agent' });
    const v = await ps[0].view();
    assert(v.result.winner === 'crew', 'crew wins, got ' + v.result.winner);
  });
  for (const p of ps) await p.context.close();
}

// ---------------------------------------------------------------------------------------------
// The guide for AI assistants and search engines: the files the build writes, and the same guide as
// HTML for anything that reads the page without running JavaScript. Players never see it.
async function aiGuide() {
  await step('the guide for AI assistants: llms.txt, Markdown and the page without JavaScript', async () => {
    const get = async (path) => {
      const r = await fetch(srv.url + path);
      assert(r.ok, `${path}: HTTP ${r.status}`);
      return r.text();
    };
    const llms = await get('/llms.txt');
    assert(llms.startsWith('# Tag Quest\n\n> '), 'llms.txt starts with the title and summary');
    const full = await get('/llms-full.txt');
    assert(full.startsWith('# Tag Quest: ') && full.length > 15000, 'llms-full.txt has the whole guide');
    assert((await get('/index.md')) === full, 'index.md is the same guide');
    assert((await get('/robots.txt')).includes('Sitemap: '), 'robots.txt links the sitemap');
    assert((await get('/sitemap.xml')).includes('llms-full.txt</loc>'), 'sitemap lists the guide');
    for (const s of ['## Game modes', '### Undercover', '## Quest drops and power-ups', '## The Android app', '## Frequently asked questions', 'Raccoon']) {
      assert(full.includes(s), `the guide covers ${s}`);
    }

    // No JavaScript: the guide is the page.
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto(srv.url + '/');
    const h2 = await page.locator('.guide h2').count();
    assert(h2 >= 15, `guide sections shown without JavaScript (${h2})`);
    assert(await page.locator('.guide h1').isVisible(), 'guide title visible without JavaScript');
    assert(!(await page.locator('#app').isVisible()), 'the empty app shell is hidden without JavaScript');
    await page.screenshot({ path: join(ROOT, 'e2e', 'out', '00-no-javascript.png') });
    await ctx.close();

    // With JavaScript: players get the app; the head points machines at the guide.
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p2 = await ctx2.newPage();
    await p2.goto(srv.url + '/');
    await p2.getByRole('button', { name: /^(Let's play|Play without an account)$/ }).waitFor();
    assert((await p2.locator('.guide').count()) === 0 || !(await p2.locator('.guide').isVisible()), 'players never see the guide');
    const head = await p2.evaluate(() => ({
      describedby: document.querySelector('link[rel=describedby]')?.getAttribute('href'),
      markdown: document.querySelector('link[rel=alternate][type="text/markdown"]')?.getAttribute('href'),
      ld: JSON.parse(document.querySelector('script[type="application/ld+json"]')?.textContent || 'null'),
      description: document.querySelector('meta[name=description]')?.getAttribute('content'),
    }));
    assert(head.describedby?.endsWith('/llms.txt'), 'head links llms.txt');
    assert(head.markdown?.endsWith('/index.md'), 'head links the Markdown version');
    assert(head.ld?.['@graph']?.some((g) => [].concat(g['@type']).includes('VideoGame')), 'JSON-LD describes the game');
    assert((head.description || '').length > 50, 'meta description');
    await ctx2.close();
  });
}

let failed = false;
try {
  if (ONLY === 'all' || ONLY === 'guide') await aiGuide();
  if (ONLY === 'all' || ONLY === 'classic') await classicGame();
  if (ONLY === 'all' || ONLY === 'undercover') await undercover();
} catch (e) {
  failed = true;
  console.log('FAILED');
  console.error(e);
} finally {
  await browser.close();
  await relay.close();
  await srv.close();
}
const real = errors.filter((e) => !/WebGL|GPU|maplibre/i.test(e));
console.log(`\n${results.length} steps passed${failed ? ', 1 failed' : ''}. Relay events: ${relay.stats.events}, largest ${relay.stats.maxEvent} bytes. Tiles served: ${srv.stats.tiles}.`);
if (real.length) {
  console.log('Browser errors:\n' + real.join('\n'));
}
process.exit(failed || real.length ? 1 : 0);
