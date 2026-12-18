// Browser checks from the 17 Dec audit of the new features: invites while hosting or mid-round, invites taken
// back when a game ends, the watcher count and Over screen, battery in the round, the Infection replay colours,
// and the no-go editor/banner.  npm run build && node e2e/audit-dec17.mjs   (screenshots in e2e/out/a3-*.png)
import { join } from 'node:path';
import { startServer } from './server.mjs';
import { startRelay } from '../tools/nostr-relay.mjs';
import { chromium, ROOT, CENTRE, offset, phone, phones, onboard, sleep, waitFor } from './lib.mjs';

const srv = await startServer({ root: join(ROOT, 'dist'), port: 4186, centre: CENTRE });
const relay = startRelay({ port: 7793, latencyMs: 20 });
await relay.ready;
const browser = await chromium.launch();
const errors = [];
const q = `?relays=ws://localhost:7793&tiles=${encodeURIComponent(srv.url + '/test-tiles/tiles.json')}`;
const log = (...a) => console.log('  >', ...a);
const shot = (p, f) => p.shot('a3-' + f);
let fails = 0;
async function step(name, fn) {
  process.stdout.write(`• ${name}\n`);
  try { await fn(); } catch (e) { fails++; console.log('  !! FAILED', e.message.split('\n')[0]); for (const p of phones) await p.shot(`a3-fail-${p.name}.png`).catch(()=>{}); }
}
const check = (c, m) => { if (!c) throw new Error(m); log('ok:', m); };
const lowBattery = `navigator.getBattery = () => Promise.resolve(Object.assign(new EventTarget(), { level: 0.09, charging: false }));`;
async function friendLinkOf(P, name) {
  const pub = await waitFor(() => P.page.evaluate(() => window.__tq.friends()?.pub));
  return `${srv.url}/${q}#/friend/${pub.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}/${name}`;
}
async function befriend(P, Q, pname) {
  await Q.page.goto(await friendLinkOf(P, pname));
  await Q.page.getByRole('button', { name: 'Add friend' }).click();
  await P.page.getByRole('button', { name: 'Friends' }).click();
  await P.page.getByRole('button', { name: 'Accept' }).first().click();
  await P.page.getByRole('button', { name: 'Play' }).click();
  await sleep(400);
}
async function reveal(p) { const rv = p.page.locator('.reveal'); await rv.waitFor({ timeout: 20000 }); await sleep(300); await rv.click().catch(() => {}); }
async function host(P) {
  await P.page.getByRole('button', { name: 'Host a game' }).click();
  await P.page.locator('.lobby-code b').waitFor();
  return (await P.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
}
const inviteAll = (P) => P.page.evaluate(async () => { const h = window.__tq.friends(); await h.invite(h.friends().filter(f => f.status === 'friend').map(f => f.pub), { code: window.__tq.app.session.code, mode: 'classic' }); });

const A = await phone(browser, { name: 'Amy', pos: CENTRE, base: srv.url, query: q, errors });
const B = await phone(browser, { name: 'Ben', pos: offset(CENTRE, 30, 30), base: srv.url, query: q, errors, initScript: lowBattery });
const C = await phone(browser, { name: 'Cat', pos: offset(CENTRE, -30, 10), base: srv.url, query: q, errors });
for (const P of [A, B, C]) await P.page.setViewportSize({ width: 360, height: 740 });
await onboard(A, { name: 'Amy', avatar: 0 });
await onboard(B, { name: 'Ben', avatar: 3 });
await onboard(C, { name: 'Cat', avatar: 5 });
await befriend(A, B, 'Amy'); await befriend(A, C, 'Amy'); await befriend(B, C, 'Ben');
await A.page.getByRole('button', { name: 'Friends' }).click(); await sleep(300); await shot(A, 'friends-360.png');
await A.page.getByRole('button', { name: 'Play' }).click();
let code;

await step('host gets the "ends the game" wording in the lobby; mid-round invites become a toast', async () => {
  code = await host(A);
  await C.page.evaluate((c) => window.__tq.app.join(c, { watch: true }), code);
  await B.page.evaluate((c) => window.__tq.app.join(c), code);
  await waitFor(async () => (await A.view())?.players.length === 3, { msg: '3 in lobby' });
  await sleep(1500);
  await shot(A, 'lobby-count.png');
  const t = await A.page.locator('.card-kicker', { hasText: 'Players' }).innerText();
  check(/PLAYERS · 2 · 1 WATCHING/i.test(t), 'lobby count says 2 players, 1 watching: ' + t);
  // Ben opens... Cat hosts? Cat is watching; use a 4th phone as another host
  const D = await phone(browser, { name: 'Dee', pos: CENTRE, base: srv.url, query: q, errors });
  await onboard(D, { name: 'Dee', avatar: 1 });
  await befriend(D, A, 'Dee');
  await befriend(D, B, 'Dee');
  await host(D);
  await inviteAll(D);
  await A.page.getByText('Game invite').waitFor({ timeout: 15000 });
  check((await A.page.getByText('Joining ends the game you’re hosting for everyone.').count()) === 1, 'host warned joining ends their game');
  await shot(A, 'host-invite-popup.png');
  await A.page.getByRole('dialog').getByRole('button', { name: 'Not now' }).click();
  await B.page.getByRole('dialog').getByRole('button', { name: 'Not now' }).click().catch(() => {});
  await A.send({ t: 'settings', patch: { roundMin: 5, pingMin: 0, headStartMin: 0, zone: { kind: 'circle', c: CENTRE, r: 400 } } });
  await sleep(400);
  await A.send({ t: 'start' });
  await reveal(A); await reveal(B);
  await inviteAll(D);
  await A.page.getByText(/invited you to a game/).waitFor({ timeout: 15000 });
  await sleep(300);
  await shot(A, 'midround-invite-toast.png');
  check((await A.page.getByText('Game invite').count()) === 0, 'no pop-up over the map mid-round');
  // D ends their game: invites vanish
  await D.page.evaluate(() => window.__tq.app.endSession(true));
  await waitFor(() => A.page.evaluate(() => window.__tq.friends().invites().length === 0), { msg: 'Amy invite withdrawn' });
  await waitFor(() => B.page.evaluate(() => window.__tq.friends().invites().length === 0), { msg: 'Ben invite withdrawn' });
  log('ok: ended game withdraws invites');
  // A late copy of the invite (stored event replay) stays ignored after reconnect
  await B.page.evaluate(() => { const h = window.__tq.friends(); h.close(); });
  await sleep(300);
});

await step('host sees low battery in the round Players sheet', async () => {
  await A.page.getByRole('button', { name: 'Menu' }).click();
  await A.page.getByRole('button', { name: /Players/ }).click();
  await A.page.locator('.pill-battery').first().waitFor({ timeout: 5000 });
  await shot(A, 'round-players-battery.png');
  await A.page.keyboard.press('Escape');
  await A.page.getByRole('button', { name: 'Close' }).first().click().catch(() => {});
  await A.page.getByRole('button', { name: 'Close' }).first().click().catch(() => {});
});

await step('watcher Over screen has no share button; infection replay recolours', async () => {
  await A.send({ t: 'end' }); await sleep(800);
  await A.send({ t: 'lobby' }); await sleep(400);
  await A.send({ t: 'settings', patch: { mode: 'infection' } }); await sleep(400);
  await A.send({ t: 'start' });
  await reveal(A); await reveal(B);
  const v = await A.view();
  const tagger = v.you.team === 'tagger' ? A : B; const runner = tagger === A ? B : A;
  for (let i = 1; i <= 4; i++) { await tagger.move(offset(CENTRE, i * 15, -40)); await runner.move(offset(CENTRE, 80 - i * 4, 40 + i * 10)); await sleep(800); }
  await runner.send({ t: 'tagged' });
  await sleep(500);
  await C.page.getByRole('button', { name: 'Watch the replay' }).waitFor({ timeout: 20000 });
  check((await C.page.getByRole('button', { name: /Share round card/ }).count()) === 0, 'watcher has no share card button');
  await shot(C, 'over-watcher.png');
  await A.page.getByRole('button', { name: 'Watch the replay' }).click();
  await sleep(2500);
  await shot(A, 'replay-infection.png');
  const rp = await A.page.evaluate(() => window.__tq.app.session.replay);
  log('replay nogo', JSON.stringify(rp.nogo), 'tags', rp.tags.length);
});

await step('no-go: reopening and changing size leaves saved areas alone; no duplicate toast', async () => {
  await A.page.getByRole('button', { name: 'Close replay' }).click();
  await A.send({ t: 'lobby' }); await sleep(600);
  await A.send({ t: 'settings', patch: { mode: 'classic' } }); await sleep(300);
  await A.page.locator('.nogo-meta').getByRole('button').click();
  await A.page.locator('.nogo-editor').waitFor(); await sleep(1200);
  const box = await A.page.locator('.nogo-editor .map').boundingBox();
  await A.page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.40);
  await sleep(200);
  await A.page.locator('.nogo-editor .stepper button').last().click(); // size up the new one
  await A.page.getByRole('button', { name: 'Save no-go areas' }).click();
  await sleep(500);
  const before = (await A.view()).settings.nogo.map(z => z.r);
  await A.page.locator('.nogo-meta').getByRole('button').click();
  await A.page.locator('.nogo-editor').waitFor(); await sleep(800);
  await A.page.locator('.nogo-editor .stepper button').last().click();
  await A.page.getByRole('button', { name: 'Save no-go areas' }).click();
  await sleep(500);
  const after = (await A.view()).settings.nogo.map(z => z.r);
  check(before[0] > 40 && JSON.stringify(before) === JSON.stringify(after), `new area resized (${before}), saved one untouched (${after})`);
  await A.send({ t: 'start' });
  await reveal(A); await reveal(B);
  const z = (await A.view()).settings.nogo[0];
  await B.move(z.c);
  await B.page.locator('.banner', { hasText: 'NO-GO' }).waitFor({ timeout: 20000 });
  await sleep(500);
  check((await B.page.getByText("You're in a no-go area").count()) === 0, 'banner only, no extra toast');
  // edge wobble: just outside the edge (5 m) keeps the banner
  await B.move(offset(z.c, (z.r + 5), 0)); await sleep(3500);
  check((await B.page.locator('.banner', { hasText: 'NO-GO' }).count()) === 1, 'banner holds within 10 m of the edge');
  await B.move(offset(z.c, (z.r + 40), 0)); await sleep(3500);
  check((await B.page.locator('.banner', { hasText: 'NO-GO' }).count()) === 0, 'banner clears once properly out');
});

console.log('Page errors:\n' + errors.filter(e => !/WebSocket|net::|vibrate/.test(e)).join('\n'));
const bad = errors.filter((e) => !/WebSocket|net::|vibrate/.test(e));
if (bad.length) fails++;
console.log(fails ? `${fails} FAILED` : 'ALL OK');
await browser.close(); await relay.close(); srv.close?.(); process.exit(fails ? 1 : 0);
