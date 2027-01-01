// Records the app's screens for the promo videos: one video per shot in shots.ts, like a screen recording.
//
//   node film-phone.mjs                     every shot
//   node film-phone.mjs --only ping,win     just these
//   node film-phone.mjs --stills ping:3.5   single pictures, to check a shot quickly
//   --scale 2.5                             picture size: 390 x 844 times this (2 if left out)
//   --look day                              the daylight map, for daylight footage (night if left out)
//
// BUILD_DIR is the built rig, TILES_DIR the map's tiles (see serve.mjs) and OUT_DIR where the videos go
// (in a folder for each look).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { serve } from './serve.mjs';

const need = (k, d) => process.env[k] ?? d;
const BUILD = need('BUILD_DIR', '/tmp/promo/stage');
const TILES = need('TILES_DIR', '/tmp/promo/tiles');
const { chromium } = createRequire(need('PLAYWRIGHT_FROM', import.meta.url))('playwright');
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const FPS = 30;
const SCALE = Number(arg('scale') ?? 2);
const LOOK = arg('look') ?? 'night';
const OUT = join(need('OUT_DIR', '/tmp/promo/phone'), LOOK);
mkdirSync(OUT, { recursive: true });

const site = await serve(BUILD, TILES);

async function open() {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--font-render-hinting=none', '--disable-lcd-text'] });
  const page = await browser.newPage({ viewport: { width: 390 * SCALE, height: 844 * SCALE }, deviceScaleFactor: 1 });
  page.on('console', (m) => ['warning', 'error'].includes(m.type()) && !/GPU stall|GL Driver|404/.test(m.text()) && console.log(`  [page] ${m.text().slice(0, 300)}`));
  page.on('pageerror', (e) => console.log(`  [page error] ${e.message.slice(0, 400)}`));
  await page.goto(`http://127.0.0.1:${site.port}/promo-video/rig.html?scale=${SCALE}&look=${LOOK}`);
  await page.waitForFunction(() => window.stageReady);
  await page.evaluate(() => window.stageReady);
  const cdp = await page.context().newCDPSession(page);
  const photo = async (quality) => Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality, optimizeForSpeed: true })).data, 'base64');
  return { page, photo, close: () => browser.close() };
}

async function film(st, id) {
  const t0 = Date.now();
  const { frames } = await st.page.evaluate((x) => window.__stage.load(x), id);
  const enc = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-vf', 'scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-threads', '1', join(OUT, `${id}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((ok, bad) => enc.on('close', (c) => (c ? bad(new Error(`ffmpeg stopped (${c})`)) : ok())));
  for (let i = 0; i < frames; i++) {
    await st.page.evaluate((t) => window.__stage.frameAt(t), i / FPS);
    if (!enc.stdin.write(await st.photo(94))) await new Promise((ok) => enc.stdin.once('drain', ok));
  }
  enc.stdin.end();
  await done;
  writeFileSync(join(OUT, `${id}.json`), JSON.stringify({ frames, buzzes: await st.page.evaluate(() => window.__stage.sounds) }));
  console.log(`${id}: ${frames} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

const stills = arg('stills');
if (stills) {
  const jobs = stills.split(';').map((j) => ({ id: j.split(':')[0], times: j.split(':')[1].split(',').map(Number) }));
  const run = async (list) => {
    for (const { id, times } of list) {
      const st = await open();
      await st.page.evaluate((x) => window.__stage.load(x), id);
      let now = 0;
      for (const t of times) {
        for (; now < t; now += 0.1) await st.page.evaluate((n) => window.__stage.frameAt(n), now);
        await st.page.evaluate((n) => window.__stage.frameAt(n), t);
        writeFileSync(join(OUT, `${id}-${t}.jpg`), await st.photo(88));
        console.log(`${id} ${t} s`);
      }
      await st.close();
    }
  };
  const lanes = [[], [], []];
  jobs.forEach((j, i) => lanes[i % 3].push(j));
  await Promise.all(lanes.map(run));
} else {
  const st0 = await open();
  const list = await st0.page.evaluate(() => window.__stage.list());
  const only = arg('only')?.split(',');
  const todo = list.filter((c) => !only || only.includes(c.id)).sort((a, b) => b.frames - a.frames);
  await Promise.all(
    Array.from({ length: Math.min(3, todo.length) }, async (_, n) => {
      const st = n ? await open() : st0;
      for (let c = todo.shift(); c; c = todo.shift()) await film(st, c.id);
      await st.close();
    }),
  );
}
site.close();
