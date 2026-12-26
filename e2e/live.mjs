// Live browser check, for a machine with internet (CI runs it): the built app with the REAL map tiles
// and the REAL public relays. Two phones in Hyde Park host and join a game, play the start of a
// round, and the real UK map is checked and photographed.
//   npm run build && node e2e/live.mjs
// Screenshots go to e2e/out/live-*.jpg. With PRINT_SHOTS=1 they are also printed to the log as
// base64 chunks ("SHOT <file> <i>/<n> <data>"), so they can be read back from CI logs.
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { startServer } from './server.mjs';
import { chromium, ROOT, OUT, CENTRE, offset, phone, onboard, sleep, waitFor, assert } from './lib.mjs';

const PORT = 4174;
// For a dry run without internet: LIVE_QUERY='?relays=ws://localhost:7780&tiles=http://localhost:4174/test-tiles/tiles.json'
const QUERY = process.env.LIVE_QUERY || '';
// LIVE_URL=https://umbrit.github.io/tagquest tests the deployed site instead of the local build.
const srv = process.env.LIVE_URL ? { url: process.env.LIVE_URL.replace(/\/$/, ''), close() {} } : await startServer({ root: join(ROOT, 'dist'), port: PORT, centre: CENTRE });
console.log(`Testing ${srv.url}`);
const browser = await chromium.launch();
const errors = [];
const notes = [];
const shots = [];
let failed = false;

function note(m) {
  notes.push(m);
  console.log('  ' + m);
}

async function step(name, fn) {
  const t0 = Date.now();
  process.stdout.write(`• ${name} … `);
  await fn();
  console.log(`ok (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

async function shot(p, file) {
  const path = join(OUT, file);
  await p.page.screenshot({ path, type: 'jpeg', quality: 72 });
  shots.push(path);
}

/** Wait until a phone's maps have drawn real map features; returns a summary. */
async function mapReport(p, minFeatures = 30) {
  return waitFor(
    () =>
      p.page.evaluate((min) => {
        const maps = [...(window.__tqMaps || [])];
        if (!maps.length) return null;
        const m = maps[maps.length - 1];
        if (!m.isStyleLoaded() || !m.areTilesLoaded()) return null;
        const feats = m.queryRenderedFeatures();
        const layers = {};
        for (const f of feats) if (f.sourceLayer) layers[f.sourceLayer] = (layers[f.sourceLayer] || 0) + 1;
        if (feats.length < min) return null;
        return { zoom: Math.round(m.getZoom() * 10) / 10, features: feats.length, layers };
      }, minFeatures),
    { timeout: 45000, every: 500, msg: `${p.name}'s map draws real tiles` },
  );
}

/** Whether at least 2 of the game's relays (or all, if fewer) are connected. */
async function relaysOpen(p) {
  return p.page.evaluate(() => {
    const st = window.__tq?.app?.session?.status;
    return !!st && (st.relays ?? 0) >= Math.min(2, st.relaysTotal ?? 2);
  });
}

try {
  const A = await phone(browser, { name: 'Amy', pos: offset(CENTRE, 120, 40), base: srv.url, query: QUERY, errors, realTiles: !QUERY });
  const B = await phone(browser, { name: 'Ben', pos: CENTRE, base: srv.url, query: QUERY, errors, realTiles: !QUERY });
  for (const p of [A, B])
    p.page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') notes.push(`[${p.name}] ${m.type()}: ${m.text().slice(0, 200)}`);
    });
  let code = '';

  await step('the how-to-play video plays from its link, and jumps to a chapter', async () => {
    const N = await phone(browser, { name: 'New', pos: CENTRE, base: srv.url, query: `${QUERY}#/how-to-play`, errors, realTiles: !QUERY });
    const video = N.page.locator('.vp video');
    await video.waitFor({ timeout: 30000 });
    // Opened from a link, the browser may want a tap before it plays sound.
    const playsFrom = (from) =>
      waitFor(
        async () => {
          const play = N.page.getByRole('button', { name: 'Play', exact: true });
          if (await play.count()) await play.click();
          return video.evaluate((el, t) => el.currentTime > t + 1 && !el.paused && { seconds: Math.round(el.duration), width: el.videoWidth }, from);
        },
        { timeout: 45000, every: 250, msg: `the video to play from ${from} s` },
      );
    const t0 = Date.now();
    const v = await playsFrom(0);
    const t1 = Date.now();
    await video.click(); // brings the buttons back if they've slipped away
    await N.page.getByRole('button', { name: 'Chapters' }).click();
    const chapter = N.page.locator('.vp-list button', { hasText: 'Safe zones' });
    const [min, sec] = (await chapter.locator('small').innerText()).split(':').map(Number);
    await chapter.click();
    await playsFrom(min * 60 + sec + 1);
    note(`video: ${v.seconds} s long, ${v.width} px wide, playing after ${((t1 - t0) / 1000).toFixed(1)} s, chapter after ${((Date.now() - t1) / 1000).toFixed(1)} s`);
    await shot(N, 'live-0-video.jpg');
    await N.context.close();
  });

  await step('both phones onboard; Amy hosts a game over the public relays', async () => {
    await onboard(A, { name: 'Amy', avatar: 0 });
    await onboard(B, { name: 'Ben', avatar: 3 });
    await A.page.getByRole('button', { name: 'Host a game' }).click();
    await A.page.locator('.lobby-code b').waitFor();
    code = (await A.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
    await waitFor(() => relaysOpen(A), { timeout: 30000, msg: 'host connected to relays' });
    const relays = await A.page.evaluate(() => window.__tq.app.session.relayInfo().map((r) => `${r.url.replace('wss://', '')} ${r.state}`));
    note(`game ${code} relays: ${relays.join(', ')}`);
  });

  await step('Ben joins by code through the real relays', async () => {
    const t0 = Date.now();
    await B.page.getByLabel('Game code').fill(code);
    await B.page.getByRole('button', { name: 'Join' }).click();
    await B.page.locator('.lobby-code b').waitFor({ timeout: 45000 });
    for (const p of [A, B]) await waitFor(async () => (await p.view())?.players.length === 2, { timeout: 45000, msg: `${p.name} sees 2 players` });
    note(`joined in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  });

  await step('the lobby mini map draws real UK streets', async () => {
    const r = await mapReport(A, 10);
    note(`lobby map z${r.zoom}: ${r.features} features ${JSON.stringify(r.layers)}`);
    // On the deployed site the UK tiles come from our own archive (tiles/uk.json), not OpenFreeMap.
    const tiles = await A.page.evaluate(() => ({ ...window.__tqTileStats }));
    note(`tiles: ${JSON.stringify(tiles)}`);
    if (process.env.LIVE_URL) assert(tiles.own + tiles.cached > 0, 'map tiles come from our own UK archive');
    await sleep(800);
    await shot(A, 'live-1-lobby.jpg');
  });

  await step('Amy starts a short round; the first ping reaches Ben', async () => {
    const r = await A.send({ t: 'settings', patch: { roundMin: 10, pingMin: 0.5, headStartMin: 0.25, zone: { kind: 'circle', c: CENTRE, r: 350 }, zoneBehaviour: 'fixed', pickTaggers: true } });
    assert(r.ok, 'settings accepted: ' + JSON.stringify(r));
    const ids = (await A.view()).players;
    const amy = ids.find((p) => p.name === 'Amy');
    const ben = ids.find((p) => p.name === 'Ben');
    assert((await A.send({ t: 'assign', pid: ben.id, team: 'tagger' })).ok, 'Ben tagger');
    assert((await A.send({ t: 'assign', pid: amy.id, team: 'runner' })).ok, 'Amy runner');
    await A.page.getByRole('button', { name: /Start Classic/ }).click();
    for (const p of [A, B]) {
      const rv = p.page.locator('.reveal');
      await rv.waitFor({ timeout: 30000 });
      await rv.click().catch(() => {});
    }
    await waitFor(async () => (await B.view())?.phase === 'hunt', { timeout: 45000, msg: 'hunt starts' });
    await waitFor(async () => (await B.view())?.pings.length >= 1, { timeout: 30000, msg: 'Ben sees a ping' });
    const vb = await B.view();
    assert(vb.live.every((l) => l.pid !== amy.id), 'tagger never sees the runner live');
  });

  await step('the round map draws the real map; screenshots by day and night', async () => {
    const ra = await mapReport(A);
    note(`round map z${ra.zoom}: ${ra.features} features ${JSON.stringify(ra.layers)}`);
    for (const layer of ['transportation', 'building']) assert(ra.layers[layer] > 0, `map shows ${layer}`);
    assert((ra.layers.park || 0) + (ra.layers.landcover || 0) > 0, 'map shows green space');
    await sleep(800);
    await shot(A, 'live-2-round-runner-day.jpg');
    await mapReport(B);
    await sleep(500);
    await shot(B, 'live-3-round-tagger-day.jpg');
    await A.page.evaluate(() => window.__tq.app.setPrefs({ mapTheme: 'night' }));
    await sleep(2500);
    await mapReport(A);
    await shot(A, 'live-4-round-runner-night.jpg');
  });

  await step('the style holds up zoomed in, zoomed out and across the UK', async () => {
    await A.page.evaluate(() => window.__tq.app.setPrefs({ mapTheme: 'day' }));
    const views = [
      ['live-5-street-z17.jpg', [-0.1657, 51.5073], 17],
      ['live-6-city-z13.jpg', [-0.1276, 51.5072], 13],
      ['live-7-town-z15-york.jpg', [-1.0815, 53.959], 15],
      ['live-8-uk-z5.jpg', [-2.5, 54.5], 5],
    ];
    for (const [file, center, zoom] of views) {
      await A.page.evaluate(
        ([c, z]) => {
          const maps = [...window.__tqMaps];
          const m = maps[maps.length - 1];
          m.setBearing(0);
          m.jumpTo({ center: c, zoom: z });
        },
        [center, zoom],
      );
      await sleep(1500);
      const r = await mapReport(A, 5).catch(() => null);
      note(`${file}: ${r ? `${r.features} features ${JSON.stringify(r.layers)}` : 'no features'}`);
      await shot(A, file);
    }
  });

  await step('the host ends the game and Ben is told', async () => {
    await A.page.evaluate(() => window.__tq.app.endSession(true));
    await waitFor(async () => /host ended/i.test(await B.text()), { timeout: 30000, msg: 'Ben told the game ended' });
  });
} catch (e) {
  failed = true;
  console.log('FAILED');
  console.error(e);
  for (const [i, p] of [...(await browser.contexts())].entries()) {
    const pg = p.pages()[0];
    if (pg) await pg.screenshot({ path: join(OUT, `live-fail-${i + 1}.jpg`), type: 'jpeg', quality: 70 }).catch(() => {});
    shots.push(join(OUT, `live-fail-${i + 1}.jpg`));
  }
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
srv.close?.();
process.exit(failed || pageErrors.length ? 1 : 0);
