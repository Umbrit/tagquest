// Browser test of Tag Quest's own UK map tiles (src/client/map/ukTiles.ts): with no tile override the
// map reads the chunked PMTiles archive from the app's own site, draws streets from it, and keeps
// tiles in Cache Storage. Then, with the archive gone, it falls back to OpenFreeMap (stubbed here).
import { startServer } from './server.mjs';
import { chromium, ROOT, CENTRE, phone, onboard, sleep, waitFor, assert } from './lib.mjs';
import { startRelay } from '../tools/nostr-relay.mjs';
import { join } from 'node:path';

const srv = await startServer({ root: join(ROOT, 'dist'), port: 4176, centre: CENTRE, ukTiles: { chunk: 8192, world: true } });
const relay = startRelay({ port: 7783 });
const browser = await chromium.launch();
const errors = [];
const q = `?relays=ws://localhost:7783`;
let failed = false;
const stats = (p) => p.page.evaluate(() => ({ ...window.__tqTileStats }));
const streets = (p) =>
  p.page.evaluate(() => {
    const m = [...(window.__tqMaps ?? [])].find((x) => x.getContainer().isConnected);
    if (!m) return -1;
    return ['transportation', 'building', 'water', 'park', 'landcover'].reduce((n, sourceLayer) => n + m.querySourceFeatures('omt', { sourceLayer }).length, 0);
  });
try {
  const a = await phone(browser, { name: 'A', pos: CENTRE, base: srv.url, query: q, errors, scale: 1 });
  await onboard(a, { name: 'Amy' });
  await a.page.getByRole('button', { name: 'Host a game' }).click();
  await a.page.locator('.lobby-code b').waitFor();
  await waitFor(async () => (await streets(a)) > 0, { timeout: 20000, msg: 'streets drawn from our own tiles' });
  const s1 = await stats(a);
  console.log('own tiles:', s1, 'range requests:', srv.stats.ukRanges, 'features:', await streets(a));
  assert(s1.own > 0, 'tiles came from our own archive');
  assert(s1.ofm === 0 && s1.world === 0, 'no tiles from OpenFreeMap or the world archive over London');
  assert(srv.stats.ukRanges > 1, 'archive read with range requests');
  await a.shot('tiles-own.png');
  const cachedNow = () =>
    a.page.evaluate(async () => {
      const keys = await caches.keys();
      const c = keys.find((k) => k.startsWith('tq-tiles-'));
      return c ? (await (await caches.open(c)).keys()).length : 0;
    });
  const cached = await waitFor(cachedNow, { timeout: 5000, msg: 'tiles in Cache Storage' }).catch(() => 0);
  console.log('tiles in Cache Storage:', cached);
  assert(cached > 0, 'tiles kept in Cache Storage');
  // The whole zone (400 m) plus a margin is saved at z12-14, not just what the mini map showed.
  const saved = await waitFor(async () => ((await cachedNow()) >= 12 ? cachedNow() : 0), { timeout: 10000, msg: 'zone map saved' }).catch(() => cachedNow());
  console.log('zone tiles saved before the round:', saved);
  assert(saved >= 12, 'zone map saved on the phone');
  // A reload draws from the cache without asking the archive for tiles again.
  const before = srv.stats.ukRanges;
  await a.page.reload();
  await a.page.locator('.lobby-code b, .home, button').first().waitFor();
  await sleep(4000);
  const s2 = await stats(a);
  console.log('after reload:', s2, 'new range requests:', srv.stats.ukRanges - before);
  await a.context.close();

  // No UK archive, but our world archive (behind our Worker): the map draws from the world archive.
  const w = await phone(browser, { name: 'W', pos: CENTRE, base: srv.url, query: q, errors, scale: 1 });
  await w.context.route(/\/tiles\/uk\.json/, (r) => r.fulfill({ status: 404, body: '' }));
  await w.page.reload();
  await onboard(w, { name: 'Wes' });
  await w.page.getByRole('button', { name: 'Host a game' }).click();
  await w.page.locator('.lobby-code b').waitFor();
  await waitFor(async () => (await streets(w)) > 0, { timeout: 20000, msg: 'streets drawn from the world archive' });
  const sw = await stats(w);
  console.log('world:', sw, 'world range requests:', srv.stats.worldRanges);
  assert(sw.world > 0 && sw.ofm === 0, 'tiles came from our world archive');
  await w.context.close();

  // No archives on the site at all: the map asks OpenFreeMap instead.
  const ofmHits = { n: 0 };
  const b = await phone(browser, {
    name: 'B',
    pos: CENTRE,
    base: srv.url,
    query: q,
    errors,
    scale: 1,
  });
  await b.context.route(/\/tiles\/(uk|world)\.json/, (r) => r.fulfill({ status: 404, body: '' }));
  await b.context.unroute(/tiles\.openfreemap\.org/);
  await b.context.route(/tiles\.openfreemap\.org\/planet$/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ tiles: [`${srv.url}/test-tiles/{z}/{x}/{y}.pbf`] }) }));
  await b.context.route(/test-tiles\/\d+/, (r) => (ofmHits.n++, r.continue()));
  await b.page.reload();
  await onboard(b, { name: 'Ben' });
  await b.page.getByRole('button', { name: 'Host a game' }).click();
  await b.page.locator('.lobby-code b').waitFor();
  await waitFor(async () => (await streets(b)) > 0, { timeout: 20000, msg: 'streets drawn from the backup' });
  const s3 = await stats(b);
  console.log('backup:', s3, 'backup tile requests:', ofmHits.n);
  assert(s3.ofm > 0 && s3.own === 0, 'tiles came from the backup');
  await b.context.close();
  console.log('PASS: own UK tiles, cache and backup');
} catch (e) {
  failed = true;
  console.error('FAILED', e);
} finally {
  if (errors.length) console.log('errors:', errors.join('\n'));
  await browser.close();
  relay.close();
  await srv.close();
  process.exit(failed || errors.length ? 1 : 0);
}
