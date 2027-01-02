// Films the chapters: opens the stage in a headless browser, photographs every frame and hands them to ffmpeg.
//
//   node film.mjs                          every chapter, a few browsers at once
//   node film.mjs --only pings,tag         just these
//   node film.mjs --part "tag:5-7,22-28"   just these seconds again, put into the chapter as it was filmed
//   node film.mjs --stills pings:3,5.5     single frames as JPEGs, to check a chapter quickly
//   node film.mjs --stills poster:1        the picture the app shows before the video plays
//   … --draft                              plain green pictures where live.py hasn't made the footage yet
//
// Folders come from the environment (see README.md): BUILD_DIR (the built stage), VOICE_DIR, LIVE_DIR (the real-life
// shots), TILES_DIR (map tiles: the ones that aren't there yet are taken from the site's branch, origin/gh-pages), OUT_DIR.
import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const need = (k, d) => process.env[k] ?? d;
const BUILD = need('BUILD_DIR', '/tmp/tq-howto/stage');
const VOICE = need('VOICE_DIR', '/tmp/tq-howto/voice');
const TILES = need('TILES_DIR', '/tmp/tq-howto/tiles');
const LIVE = need('LIVE_DIR', '/tmp/tq-howto/live');
const OUT = need('OUT_DIR', '/tmp/tq-howto/film');
const { chromium } = createRequire(need('PLAYWRIGHT_FROM', import.meta.url))('playwright');
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const FPS = 30;
mkdirSync(OUT, { recursive: true });

// ---------- the stage's own web server (the map asks for byte ranges) ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.wav': 'audio/wav' };
const REPO = fileURLToPath(new URL('../..', import.meta.url));
function tile(path) {
  const f = join(TILES, path);
  if (!existsSync(f)) {
    mkdirSync(dirname(f), { recursive: true });
    try {
      writeFileSync(f, execFileSync('git', ['-C', REPO, 'show', `origin/gh-pages:tiles/${path}`], { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }));
      console.log(`  fetched tiles/${path}`);
    } catch {}
  }
  return f;
}
const server = createServer((q, s) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname));
  const f = p.startsWith('/tiles/') ? tile(p.slice(7)) : p.startsWith('/voice/') ? join(VOICE, p.slice(7)) : p.startsWith('/live/') ? join(LIVE, p.slice(6)) : p.startsWith('/video/') ? join(REPO, 'public', p) : join(BUILD, p);
  let size;
  try {
    const st = statSync(f);
    if (!st.isFile()) throw 0;
    size = st.size;
  } catch {
    s.writeHead(404);
    return s.end();
  }
  const h = { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'max-age=600' };
  const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
  if (m) {
    const a = Number(m[1]);
    const b = Math.min(m[2] ? Number(m[2]) : size - 1, size - 1);
    s.writeHead(206, { ...h, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1 });
    return createReadStream(f, { start: a, end: b }).pipe(s);
  }
  s.writeHead(200, { ...h, 'content-length': size });
  createReadStream(f).pipe(s);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const URL_ = `http://127.0.0.1:${server.address().port}/stage.html`;

async function studio() {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--font-render-hinting=none', '--disable-lcd-text'] });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  page.on('console', (m) => ['warning', 'error'].includes(m.type()) && !/GPU stall|GL Driver|404/.test(m.text()) && console.log(`  [page] ${m.text().slice(0, 300)}`));
  page.on('pageerror', (e) => console.log(`  [page error] ${e.message.slice(0, 400)}`));
  if (process.argv.includes('--draft')) await page.addInitScript(() => (window.__draft = true));
  await page.goto(URL_);
  await page.waitForFunction(() => window.stageReady);
  await page.evaluate(() => window.stageReady);
  const cdp = await page.context().newCDPSession(page);
  const photo = async (quality) => Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality, optimizeForSpeed: true })).data, 'base64');
  return { page, photo, close: () => browser.close() };
}

const COLOUR = 'scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p';
const PACK = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '13', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-threads', '1'];
function ffmpeg(args) {
  const run = spawn('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['pipe', 'inherit', 'inherit'] });
  return { run, done: new Promise((ok, bad) => run.on('close', (c) => (c ? bad(new Error(`ffmpeg stopped (${c})`)) : ok()))) };
}

async function film(st, id) {
  const t0 = Date.now();
  const { frames } = await st.page.evaluate((x) => window.__stage.load(x), id);
  const { run: enc, done } = ffmpeg(['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-vf', COLOUR, ...PACK, join(OUT, `${id}.mp4`)]);
  for (let i = 0; i < frames; i++) {
    await st.page.evaluate((n) => window.__stage.frame(n), i);
    if (!enc.stdin.write(await st.photo(93))) await new Promise((ok) => enc.stdin.once('drain', ok));
  }
  enc.stdin.end();
  await done;
  writeFileSync(join(OUT, `${id}.json`), JSON.stringify({ frames, sounds: await st.page.evaluate(() => window.__stage.sounds), live: await st.page.evaluate(() => window.__stage.lives()) }, null, 1));
  console.log(`${id}: ${frames} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s (${((Date.now() - t0) / frames).toFixed(0)} ms each)`);
}

/** Some seconds of a chapter again, where nothing else in it has changed. What was filmed before stays around them. */
async function part(st, id, spans) {
  const was = JSON.parse(readFileSync(join(OUT, `${id}.json`), 'utf8'));
  const { frames } = await st.page.evaluate((x) => window.__stage.load(x), id);
  if (frames !== was.frames) throw new Error(`${id} has ${frames} frames now, not ${was.frames}: film all of it`);
  const dir = join(OUT, `${id}-part`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  const has = (i, before = 0) => spans.some(([a, b]) => i >= a - before && i < b);
  for (let i = 0; i < Math.min(frames, Math.max(...spans.map((s) => s[1]))); i++) {
    // Ten frames a second will do on the way there, and all of them from a second before.
    if (i % 3 && !has(i, FPS)) continue;
    await st.page.evaluate((n) => window.__stage.frame(n), i);
    if (has(i)) writeFileSync(join(dir, `${String(i).padStart(5, '0')}.jpg`), await st.photo(93));
  }
  const over = spans.map(([a], k) => `[${k + 1}:v]${COLOUR},setpts=PTS+${a}/${FPS}/TB[new${k}];[${k ? `mix${k - 1}` : '0:v'}][new${k}]overlay=eof_action=pass[mix${k}]`);
  await ffmpeg(['-i', join(OUT, `${id}.mp4`), ...spans.flatMap(([a]) => ['-framerate', String(FPS), '-start_number', String(a), '-i', join(dir, '%05d.jpg')]), '-filter_complex', over.join(';'), '-map', `[mix${spans.length - 1}]`, ...PACK, join(OUT, `${id}-new.mp4`)]).done;
  renameSync(join(OUT, `${id}-new.mp4`), join(OUT, `${id}.mp4`));
  rmSync(dir, { recursive: true });
  const sounds = await st.page.evaluate(() => window.__stage.sounds);
  const live = await st.page.evaluate(() => window.__stage.lives());
  writeFileSync(join(OUT, `${id}.json`), JSON.stringify({ frames, sounds: [...was.sounds.filter((x) => !has(x.t * FPS)), ...sounds.filter((x) => has(x.t * FPS))], live }, null, 1));
  console.log(`${id}: ${spans.map(([a, b]) => `${a / FPS} to ${b / FPS} s`).join(' and ')} filmed again`);
}

const stills = arg('stills');
const parts = arg('part');
if (parts) {
  await Promise.all(
    parts.split(';').map(async (j) => {
      const [id, spans] = j.split(':');
      const st = await studio();
      await part(st, id, spans.split(',').map((x) => x.split('-').map((t) => Math.round(Number(t) * FPS))));
      await st.close();
    }),
  );
} else if (stills) {
  // Stills play the chapter at a few frames a second up to each moment, so everything has happened that should have.
  const jobs = stills.split(';').map((j) => {
    const [id, ts] = j.split(':');
    return { id, times: ts.split(',').map(Number) };
  });
  const each = Number(arg('rate') ?? 10);
  await Promise.all(
    jobs.map(async ({ id, times }) => {
      const st = await studio();
      await st.page.evaluate((x) => window.__stage.load(x), id);
      let k = 0;
      for (const t of times) {
        const t0 = Date.now();
        for (; k / each < t; k++) await st.page.evaluate((n) => window.__stage.frame(n), (k * FPS) / each);
        await st.page.evaluate((n) => window.__stage.frame(n), t * FPS);
        writeFileSync(join(OUT, `${id}-${String(t).padStart(5, '0')}.jpg`), await st.photo(88));
        console.log(`${id} ${t} s (${Date.now() - t0} ms)`);
      }
      await st.close();
    }),
  );
} else {
  const st0 = await studio();
  const list = await st0.page.evaluate(() => window.__stage.list());
  const only = arg('only')?.split(',');
  const todo = list.filter((c) => !only || only.includes(c.id)).sort((a, b) => b.frames - a.frames);
  const workers = Math.min(todo.length, Number(arg('jobs') ?? Math.max(1, availableParallelism() - 1)));
  await Promise.all(
    Array.from({ length: workers }, async (_, n) => {
      const st = n ? await studio() : st0;
      for (let c = todo.shift(); c; c = todo.shift()) await film(st, c.id);
      await st.close();
    }),
  );
}
server.close();
