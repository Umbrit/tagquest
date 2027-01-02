// Microphone, location and camera prompts on the website: what a player sees after a "no", and that allowing it
// again carries straight on without a reload. (The app's side is in android-emulator.mjs, with Android's own prompts.)
//   npm run build && node e2e/permissions.mjs
import { join } from 'node:path';
import { startServer } from './server.mjs';
import { startRelay } from '../tools/nostr-relay.mjs';
import { chromium, ROOT, OUT, CENTRE, offset, phone, onboard, sleep, waitFor, assert } from './lib.mjs';

const srv = await startServer({ root: join(ROOT, 'dist'), port: 4186, centre: CENTRE });
const relay = startRelay({ port: 7796, latencyMs: 20 });
await relay.ready;
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
// Chromium's fake prompt always says yes. Make a permission that isn't granted a "no", as a player's browser would.
const initScript = `{
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => {
    for (const [k, name] of [['audio', 'microphone'], ['video', 'camera']])
      if (c[k] && (await navigator.permissions.query({ name })).state !== 'granted') throw new DOMException('Permission denied', 'NotAllowedError');
    return real(c);
  };
}`;
const errors = [];
const q = `?relays=ws://localhost:7796&tiles=${encodeURIComponent(srv.url + '/test-tiles/tiles.json')}`;
let failed = false;
async function step(name, fn) {
  const t0 = Date.now();
  process.stdout.write(`• ${name} … `);
  await fn();
  console.log(`ok (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
const sees = (p, re, msg) => waitFor(async () => re.test(await p.text()), { msg });
const close = (p) => p.page.getByRole('button', { name: 'Close', exact: true }).click();

try {
  const A = await phone(browser, { name: 'Amy', pos: CENTRE, base: srv.url, query: q, errors, initScript });
  const B = await phone(browser, { name: 'Ben', pos: offset(CENTRE, 60, 40), base: srv.url, query: q, errors, initScript });
  const allow = (p, ...names) => p.context.grantPermissions(names); // adds to what is already allowed
  // Everything not named is refused.
  const only = async (p, ...names) => {
    await p.context.clearPermissions();
    await allow(p, 'notifications', ...names);
  };

  await step('location refused: the lobby offers Allow, and allowing it works without a reload', async () => {
    await only(A);
    await onboard(A, { name: 'Amy', avatar: 0 });
    await onboard(B, { name: 'Ben', avatar: 1 });
    await A.page.getByRole('button', { name: 'Host a game' }).click();
    const code = (await A.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
    await B.page.getByLabel('Game code').fill(code);
    await B.page.getByRole('button', { name: 'Join' }).click();
    for (const p of [A, B]) await waitFor(async () => (await p.view())?.players.length === 2, { msg: `${p.name} sees 2 players` });
    const btn = A.page.locator('.gps-line .allow-btn').first();
    await btn.waitFor();
    await btn.click();
    await sees(A, /beside the web address/, 'how to allow location');
    await A.shot('perm-1-location.png');
    await allow(A, 'geolocation');
    await sees(A, /GPS ready/, 'GPS ready after allowing');
  });

  await step('the round starts, Ben tagging', async () => {
    const ids = (await A.view()).players;
    const ben = ids.find((p) => p.name === 'Ben').id;
    const amy = ids.find((p) => p.name === 'Amy').id;
    assert((await A.send({ t: 'settings', patch: { headStartMin: 0, pickTaggers: true, zone: { kind: 'circle', c: CENTRE, r: 600 } } })).ok, 'settings');
    await A.send({ t: 'assign', pid: ben, team: 'tagger' });
    await A.send({ t: 'assign', pid: amy, team: 'runner' });
    await A.page.getByRole('button', { name: /Start Classic/ }).click();
    for (const p of [A, B]) {
      await p.page.locator('.reveal').waitFor();
      await p.page.locator('.reveal').click();
    }
    await waitFor(async () => (await A.view()).phase === 'hunt', { msg: 'hunt' });
  });

  await step('microphone refused: voice chat says what to do; once allowed, Join works', async () => {
    await A.page.getByRole('button', { name: 'Radio' }).click();
    await A.page.getByRole('tab', { name: /Runners/ }).click();
    const join = A.page.locator('.call-panel').getByRole('button', { name: 'Join' });
    await join.click();
    await sees(A, /Microphone is blocked|needs the microphone/, 'what to do about the mic');
    await A.shot('perm-2-mic.png');
    await allow(A, 'geolocation', 'microphone');
    await join.click();
    await waitFor(() => A.page.evaluate(() => window.__tq.call.joined), { msg: 'in the call' });
    await A.page.evaluate(() => window.__tq.call.leave());
  });

  await step("the host's first hold-to-talk only asks; the next one sends", async () => {
    // A fresh visit with nothing allowed, so this hold is the one that brings up the prompt.
    await only(A, 'geolocation');
    await A.page.reload();
    await A.page.getByRole('button', { name: 'Radio' }).click({ timeout: 60_000 });
    await A.page.getByRole('tab', { name: /Everyone/ }).click();
    const b = await A.page.locator('.broadcast-btn').boundingBox();
    const holdIt = async (ms) => {
      await A.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await A.page.mouse.down();
      await sleep(ms);
      await A.page.mouse.up();
    };
    await holdIt(600);
    await sees(A, /Microphone is blocked|needs the microphone/, 'what to do about the mic');
    assert(!/Hold the button while you talk/.test(await A.text()), 'not told off for letting go');
    await allow(A, 'geolocation', 'microphone');
    await holdIt(1800);
    await sees(B, /is talking to everyone/, 'Ben hears the host');
    await close(A);
  });

  await step('camera refused: the scanner says so and keeps the PIN; once allowed, it opens', async () => {
    await A.page.getByRole('button', { name: 'Got tagged? Scan' }).click();
    const retry = A.page.getByRole('button', { name: 'Try the camera again' });
    await retry.waitFor();
    assert(/type the PIN/i.test(await A.text()), 'the PIN is still offered');
    await A.shot('perm-3-camera.png');
    await allow(A, 'geolocation', 'microphone', 'camera');
    await retry.click();
    await waitFor(() => A.page.evaluate(() => (document.querySelector('.scan-view video')?.videoWidth ?? 0) > 0), { msg: 'the camera picture shows' });
  });
} catch (e) {
  failed = true;
  console.log('FAILED');
  console.error(e);
  let i = 0;
  for (const c of browser.contexts()) for (const pg of c.pages()) await pg.screenshot({ path: join(OUT, `perm-fail-${++i}.png`) }).catch(() => {});
}
if (errors.length) console.log('Page errors:\n  ' + errors.join('\n  '));
await browser.close();
await relay.close?.();
await srv.close();
process.exit(failed || errors.length ? 1 : 0);
