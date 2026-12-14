// Browser tests for the Dec 14 features: friends (add by link, accept, invite into a game with no code),
// watch links, battery warnings to the host, no-go areas, saved presets, rematch, the map replay and the
// install button.  npm run build && node e2e/features.mjs   (screenshots in e2e/out/f-*.png)
import { join } from 'node:path';
import { startServer } from './server.mjs';
import { startRelay } from '../tools/nostr-relay.mjs';
import { chromium, ROOT, CENTRE, offset, phone, phones, onboard, sleep, waitFor, assert } from './lib.mjs';

const SCALE = Number(process.env.SHOT_SCALE || 1);
const srv = await startServer({ root: join(ROOT, 'dist'), port: 4174, centre: CENTRE });
const relay = startRelay({ port: 7781, capture: true, latencyMs: 20 });
await relay.ready;
const browser = await chromium.launch();
const errors = [];
const q = `?relays=ws://localhost:7781&tiles=${encodeURIComponent(srv.url + '/test-tiles/tiles.json')}`;
let passed = 0;

async function step(name, fn) {
  const t0 = Date.now();
  process.stdout.write(`• ${name} … `);
  try {
    await fn();
  } catch (e) {
    let i = 0;
    for (const p of phones) await p.page.screenshot({ path: join(ROOT, 'e2e', 'out', `f-fail-${++i}-${p.name}.png`) }).catch(() => {});
    console.log('FAILED');
    console.error(e);
    console.error(errors.join('\n'));
    await browser.close();
    await relay.close();
    srv.close?.();
    process.exit(1);
  }
  passed++;
  console.log(`ok (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

const lowBattery = `navigator.getBattery = () => Promise.resolve(Object.assign(new EventTarget(), { level: 0.12, charging: false }));`;

const A = await phone(browser, { name: 'Amy', pos: CENTRE, base: srv.url, query: q, errors, scale: SCALE });
const B = await phone(browser, { name: 'Ben', pos: offset(CENTRE, 30, 30), base: srv.url, query: q, errors, scale: SCALE, initScript: lowBattery });
let C;
let code = '';

await step('Amy and Ben add each other as friends from a friend link', async () => {
  await onboard(A, { name: 'Amy', avatar: 0 });
  await onboard(B, { name: 'Ben', avatar: 3 });
  await A.page.getByRole('button', { name: 'Friends' }).click();
  await A.page.getByRole('button', { name: 'My friend code' }).click();
  await A.page.locator('.qr').waitFor();
  await sleep(400);
  await A.shot('f-01-friend-code.png');
  await A.page.getByRole('button', { name: 'Close', exact: true }).click();
  const pub = await waitFor(() => A.page.evaluate(() => window.__tq.friends()?.pub), { msg: "Amy's friend key" });
  const link = `${srv.url}/${q}#/friend/${pub.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}/Amy`;
  await B.page.goto(link);
  await B.page.getByText('Add a friend').waitFor({ timeout: 15000 });
  await B.shot('f-02-add-friend.png');
  await B.page.getByRole('button', { name: 'Add friend' }).click();
  await A.page.getByText('Friend requests').waitFor({ timeout: 15000 });
  assert((await A.page.locator('.tab-badge').innerText()) === '1', 'Friends tab shows 1 waiting');
  await A.shot('f-03-request.png');
  await A.page.getByRole('button', { name: 'Accept' }).click();
  await waitFor(() => B.page.evaluate(() => window.__tq.friends().friends().some((f) => f.status === 'friend' && f.name === 'Amy')), { msg: 'Ben sees Amy as a friend' });
});

await step('Amy hosts and invites Ben from the lobby; Ben joins with one tap', async () => {
  await A.page.getByRole('button', { name: 'Play' }).click();
  await A.page.getByRole('button', { name: 'Host a game' }).click();
  await A.page.locator('.lobby-code b').waitFor();
  code = (await A.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
  await A.page.locator('.invite-row').getByRole('button', { name: 'Friends' }).click();
  await A.page.getByRole('dialog').getByRole('button', { name: 'Invite', exact: true }).click();
  await sleep(300);
  await A.shot('f-04-invite-friends.png');
  await B.page.getByText('Game invite').waitFor({ timeout: 15000 });
  await B.shot('f-05-invite-popup.png');
  await B.page.getByRole('dialog').getByRole('button', { name: 'Join', exact: true }).click();
  await B.page.locator('.lobby-code b').waitFor({ timeout: 30000 });
  await waitFor(async () => (await A.view())?.players.length === 2, { msg: 'Ben is in the lobby' });
  await A.page.getByRole('button', { name: 'Close', exact: true }).click();
  await A.page.locator('.invite-row').getByRole('button', { name: 'Friends' }).click();
  await A.page.getByText('Opened your invite').waitFor({ timeout: 15000 });
  await A.page.getByRole('button', { name: 'Close', exact: true }).click();
});

await step('Cat opens a watch link and joins as a watcher', async () => {
  C = await phone(browser, { name: 'Cat', pos: offset(CENTRE, -40, 0), base: srv.url, query: `${q}#/watch/${code}`, errors, scale: SCALE });
  await onboard(C, { name: 'Cat', avatar: 5 }).catch(() => {});
  await C.page.locator('.lobby-code b').waitFor({ timeout: 30000 });
  await waitFor(async () => (await A.view())?.players.find((p) => p.name === 'Cat')?.spectator === true, { msg: 'Cat shows as watching' });
  await A.page.locator('.pill', { hasText: 'Watching' }).waitFor();
  await C.page.getByRole('radio', { name: 'Just watching' }).waitFor();
});

await step("Ben's low battery shows on the host's phone", async () => {
  await waitFor(async () => (await A.view())?.players.find((p) => p.name === 'Ben')?.battery === 12, { msg: "host sees Ben's battery" });
  await A.page.locator('.pill-battery').waitFor();
  assert((await A.view()).feed.some((f) => /Ben's battery is at 12%/.test(f.text)), 'host got the warning');
  assert(!(await C.view()).feed.some((f) => /battery/.test(f.text)), 'others do not');
  await sleep(500);
  await A.shot('f-06-lobby.png');
});

await step('the host marks a no-go area and saves the rules as a preset', async () => {
  await A.page.locator('.nogo-meta').getByRole('button', { name: 'Add' }).click();
  await A.page.locator('.nogo-editor').waitFor();
  await sleep(1500);
  const box = await A.page.locator('.nogo-editor .map').boundingBox();
  await A.page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.42);
  await sleep(500);
  await A.shot('f-07-nogo-editor.png');
  await A.page.getByRole('button', { name: 'Save no-go areas' }).click();
  await waitFor(async () => (await B.view()).settings.nogo.length === 1, { msg: 'no-go area reaches Ben' });
  await A.page.locator('.card-btn', { hasText: 'Rules' }).click();
  await A.page.getByRole('button', { name: 'Save these rules' }).click();
  await A.page.getByPlaceholder('e.g. Sunday park game').fill('Hyde Park');
  await A.page.getByRole('button', { name: 'Save', exact: true }).click();
  await A.page.locator('.chip-saved', { hasText: 'Hyde Park' }).waitFor();
  await A.shot('f-08-presets.png');
  const saved = await A.page.evaluate(() => window.__tq.app.prefs.presets);
  assert(saved.length === 1 && saved[0].settings.nogo.length === 1, 'preset keeps the no-go area');
  await A.page.getByRole('button', { name: 'Close', exact: true }).click();
});

await step('in the round, walking into the no-go area warns the player', async () => {
  const z = (await A.view()).settings.nogo[0];
  const r = await A.send({ t: 'settings', patch: { roundMin: 2, pingMin: 0, headStartMin: 0, zone: { kind: 'circle', c: CENTRE, r: 400 }, zoneBehaviour: 'fixed' } });
  assert(r.ok, 'settings');
  await A.page.getByRole('button', { name: /Start Classic/ }).click();
  for (const p of [A, B]) {
    const rv = p.page.locator('.reveal');
    await rv.waitFor({ timeout: 20000 });
    await rv.click().catch(() => {});
  }
  assert((await C.view()).you.team === null, 'Cat only watches');
  await B.move(z.c);
  await B.page.locator('.banner', { hasText: 'NO-GO AREA' }).waitFor({ timeout: 20000 });
  await sleep(600);
  await B.shot('f-09-nogo-warning.png');
  // Move about a bit so the routes have something in them.
  for (let i = 1; i <= 6; i++) {
    await A.move(offset(CENTRE, i * 15, i * 5));
    await B.move(offset(z.c, -i * 12, i * 10));
    await sleep(900);
  }
});

await step('the round ends; everyone can watch the replay; the host starts a rematch', async () => {
  await A.send({ t: 'end' });
  await B.page.getByRole('button', { name: 'Watch the replay' }).waitFor({ timeout: 20000 });
  await C.page.getByRole('button', { name: 'Watch the replay' }).waitFor({ timeout: 20000 });
  await A.shot('f-10-over-host.png');
  await B.page.getByRole('button', { name: 'Watch the replay' }).click();
  await B.page.locator('.replay').waitFor();
  await sleep(2500);
  const rp = await B.page.evaluate(() => window.__tq.app.session.replay);
  assert(rp.players.length === 2 && rp.players.every((p) => p.pts.length >= 2), 'replay has both routes');
  await B.shot('f-11-replay.png');
  await B.page.getByRole('button', { name: 'Close replay' }).click();
  await A.page.getByRole('button', { name: 'Rematch now' }).click();
  await waitFor(async () => (await B.view())?.round === 2 && (await B.view()).phase !== 'over', { msg: 'round 2 under way on Ben' });
});

await step('the install button shows when the browser offers it', async () => {
  const D = await phone(browser, { name: 'Dee', pos: CENTRE, base: srv.url, query: q, errors, scale: SCALE });
  await onboard(D, { name: 'Dee', avatar: 1 });
  await D.page.evaluate(() => {
    const e = new Event('beforeinstallprompt');
    e.prompt = () => Promise.resolve();
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
  });
  await D.page.getByRole('button', { name: /Install app/ }).waitFor();
  await D.shot('f-12-install.png');
  await D.page.getByRole('button', { name: 'Friends' }).click();
  await sleep(300);
  await D.shot('f-13-friends-empty.png');
});

const bad = errors.filter((e) => !/WebSocket|ERR_CONNECTION|net::|navigator.vibrate/.test(e));
assert(bad.length === 0, 'no page errors:\n' + bad.join('\n'));
// Friend messages and game traffic carry only routing fields and ciphertext; names never show.
const OPAQUE = /^[A-Za-z0-9+/=]+$/;
for (const raw of relay.captured) {
  const w = JSON.parse(JSON.parse(raw).content);
  for (const [k, val] of Object.entries(w)) {
    assert(['v', 'k', 'pid', 'pub', 'hpub', 'to', 's', 'aud', 'ep', 'd', 'a', 'r', 'from'].includes(k), `unexpected field "${k}" on the wire`);
    if (['d', 'a', 'r', 'from'].includes(k)) assert(typeof val === 'string' && OPAQUE.test(val), `${k} is opaque`);
  }
}
const all = relay.captured.join('\n');
for (const word of ['"Amy"', '"Ben"', '"Cat"', 'Hyde Park']) assert(!all.includes(word), `${word} is not visible on the relay`);
console.log(`\n${passed} steps passed.`);
await browser.close();
await relay.close();
srv.close?.();
process.exit(0);
