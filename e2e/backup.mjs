// Browser check of the backup host: the host's phone dies mid-round, another player's phone takes over, and the host
// comes back.  npm run build && node e2e/backup.mjs   (screenshots in e2e/out/backup-*.png)
import { join } from 'node:path';
import { startServer } from './server.mjs';
import { startRelay } from '../tools/nostr-relay.mjs';
import { chromium, ROOT, CENTRE, offset, phone, phones, onboard, sleep, waitFor, assert } from './lib.mjs';

const srv = await startServer({ root: join(ROOT, 'dist'), port: 4188, centre: CENTRE });
const relay = startRelay({ port: 7795, latencyMs: 20 });
await relay.ready;
const browser = await chromium.launch();
const errors = [];
const query = `?relays=ws://localhost:7795&tiles=${encodeURIComponent(srv.url + '/test-tiles/tiles.json')}`;
const log = (m) => console.log('ok:', m);
const kind = (p) => p.page.evaluate(() => window.__tq.app.session?.kind);
const mk = async (name, i, pos) => {
  const p = await phone(browser, { name, pos, base: srv.url, query, errors });
  await onboard(p, { name, avatar: i });
  return p;
};
let streaming;
try {
  const [amy, ben, cal] = await Promise.all([mk('Amy', 0, CENTRE), mk('Ben', 3, offset(CENTRE, 20, 20)), mk('Cal', 5, offset(CENTRE, 120, -60))]);
  await amy.page.getByRole('button', { name: 'Host a game' }).click();
  await amy.page.locator('.lobby-code b').waitFor();
  const code = (await amy.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
  for (const p of [ben, cal]) await p.page.evaluate((c) => window.__tq.app.join(c), code);
  await waitFor(async () => (await amy.view())?.players.length === 3, { msg: 'three in the lobby' });
  await amy.page.locator('.pill', { hasText: 'Backup' }).waitFor();
  await amy.shot('backup-lobby.png');
  log('the lobby shows who the backup is');

  await amy.send({ t: 'settings', patch: { roundMin: 10, pingMin: 1, headStartMin: 0, pickTaggers: true, zone: { kind: 'circle', c: CENTRE, r: 400 } } });
  await amy.send({ t: 'assign', pid: (await ben.view()).me, team: 'tagger' });
  assert((await amy.send({ t: 'start' })).ok, 'round started');
  for (const p of [amy, ben, cal]) {
    await p.page.locator('.reveal').waitFor();
    await sleep(300);
    await p.page.locator('.reveal').click();
  }
  let n = 0;
  streaming = setInterval(() => {
    n++;
    void ben.move(offset(CENTRE, 20 + (n % 5), 20)).catch(() => {});
    void cal.move(offset(CENTRE, 120 + (n % 5), -60)).catch(() => {});
  }, 2500);
  const backup = (await amy.view()).backup === (await ben.view()).me ? ben : cal;
  const other = backup === ben ? cal : ben;
  await backup.page.evaluate(() => (document.querySelector('.map').dataset.same = 'yes'));
  await sleep(3000);

  // Amy's battery dies.
  const t0 = Date.now();
  await amy.page.close();
  await waitFor(async () => (await kind(backup)) === 'host', { timeout: 30000, msg: 'the backup referees' });
  log(`${backup.name}'s phone took over ${Math.round((Date.now() - t0) / 1000)} s after the host's died`);
  await other.page.getByText(/Amy's phone dropped out/).first().waitFor({ timeout: 5000 });
  await sleep(300);
  await other.shot('backup-takeover.png');
  assert(await backup.page.evaluate(() => document.querySelector('.map').dataset.same === 'yes'), 'the map stayed on screen through the takeover');
  assert((await other.view()).phase === 'hunt', 'still hunting');
  const code3 = (await cal.view()).you.tagCode;
  const tag = await ben.send({ t: 'tagCode', code: code3 });
  assert(tag.ok, 'tags work: ' + JSON.stringify(tag));
  await waitFor(async () => (await cal.view()).you.status !== 'free', { msg: 'Cal is caught' });
  log('tags still work');

  // Amy opens Tag Quest again.
  amy.page = await amy.context.newPage();
  amy.page.on('pageerror', (e) => errors.push('[Amy] ' + e.message));
  await amy.page.goto(`${srv.url}/${query}`);
  await amy.page.getByRole('button', { name: 'Resume' }).click();
  const session = () => amy.page.evaluate(() => ({ kind: window.__tq.app.session?.kind, host: window.__tq.app.session?.isHost, state: window.__tq.app.session?.status.state, phase: window.__tq.app.session?.view?.phase }));
  await waitFor(async () => { const s = await session(); return s.kind === 'relay' && s.host && s.state === 'online'; }, { timeout: 15000, msg: 'Amy is back as the host, on another phone’s game' });
  await sleep(1500);
  await amy.page.screenshot({ path: join(ROOT, 'e2e/out/backup-host-returns.png') });
  log('the host came back to the same game with the controls: ' + JSON.stringify(await session()));

  // Everything on the host's screens still works from her phone, and ending the game ends it everywhere.
  const r = await amy.page.evaluate(async () => (await window.__tq.app.session.send({ t: 'end' })) && window.__tq.app.session.send({ t: 'rematch' }));
  assert(r.ok, 'rematch from the returned host: ' + JSON.stringify(r));
  await waitFor(async () => (await backup.view()).round === 2, { msg: 'round 2' });
  await amy.page.evaluate(() => window.__tq.app.endSession(true));
  for (const p of [ben, cal]) await p.page.getByText('Back to home').waitFor({ timeout: 10000 });
  await backup.shot('backup-ended.png');
  log('the host ended the game for everyone');
  if (errors.length) throw new Error('Browser errors:\n' + errors.join('\n'));
  console.log('Backup host: all good.');
} catch (e) {
  for (const p of phones) await p.shot(`backup-fail-${p.name}.png`).catch(() => {});
  console.error(e, errors);
  process.exitCode = 1;
} finally {
  clearInterval(streaming);
  await browser.close();
  await srv.close?.();
  await relay.close();
}
process.exit(process.exitCode ?? 0);
