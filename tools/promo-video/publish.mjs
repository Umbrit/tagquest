// Gets the finished promos ready for the site: a smaller copy that starts quickly on a phone, its cover, its card in the
// app, and the picture a shared link shows. Also writes src/client/promoVideos.ts, which the app and the videos' own
// pages read.
//   node tools/promo-video/publish.mjs <folder> [--pictures] [hiding ...]
// The folder has hiding.mp4 and so on, and hiding-plain.png, a picture without captions (edit.py --plain). Name some to
// redo only those; --pictures leaves the videos as they are. Needs ffmpeg and Playwright.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'public', 'video');
const DATA = join(ROOT, 'src', 'client', 'promoVideos.ts');

/**
 * id: its address on the site. title: its name in the app. hook: what a shared link says. cover: the second of the
 * video used as its cover. link: the second used for a shared link's wide picture, and how far down (0 to 1) it's cut.
 * card: the second the plain picture is from, and where the app's card is cut from it (left, top and width, of
 * 1080 x 1920).
 */
const VIDEOS = [
  { cut: 'explainer', id: 'your-phones-the-ref', title: 'Your phone’s the ref', hook: 'It’s tag, but it’s the whole park', cover: 0.7, link: [0.7, 0.25], card: [0.7, 400, 390, 500] },
  { cut: 'hiding', id: 'why-are-you-hiding', title: 'Why are you hiding?', hook: 'Why are you hiding behind a wall?', cover: 1.1, link: [20.4, 0.375], card: [1.1, 230, 440, 640] },
  { cut: 'chase', id: 'night-chase', title: 'Night chase', hook: 'POV: your mates are hunting you', cover: 1.1, link: [0.9, 0.323], card: [0.9, 106, 540, 500] },
];

const picturesOnly = process.argv.includes('--pictures');
const [from, ...only] = process.argv.slice(2).filter((a) => a !== '--pictures');
if (!from) throw new Error('Say which folder the finished videos are in.');
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: 'inherit' });
const { chromium } = createRequire(import.meta.url)('playwright');
const tmp = mkdtempSync(join(tmpdir(), 'tq-promo-'));
const b64 = (f) => readFileSync(f).toString('base64');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
const made = [];
for (const v of VIDEOS) {
  const src = join(from, `${v.cut}.mp4`);
  const file = (ext) => join(OUT, `${v.id}${ext}`);
  if ((!only.length || only.includes(v.cut)) && existsSync(src)) {
    // About 3 Mbit/s: clean enough to post again, small enough for mobile data and for the site's 1 GB limit.
    if (!picturesOnly)
      ffmpeg('-i', src, '-map', '0:v', '-map', '0:a', '-map_metadata', '-1', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', '27', '-maxrate', '4M', '-bufsize', '8M', '-pix_fmt', 'yuv420p', '-g', '60', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', file('.mp4'));
    ffmpeg('-ss', String(v.cover), '-i', src, '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '4', file('.jpg'));
    const [, x, y, w] = v.card;
    ffmpeg('-i', join(from, `${v.cut}-plain.png`), '-vf', `crop=${w}:${Math.round((w * 16) / 9)}:${x}:${y},scale=360:640:flags=lanczos`, '-q:v', '5', file('-card.jpg'));
    const still = join(tmp, `${v.id}.png`);
    ffmpeg('-ss', String(v.link[0]), '-i', src, '-frames:v', '1', still);
    await page.setContent(`<style>
      body{margin:0;width:1200px;height:630px;overflow:hidden;position:relative;background:#071233}
      .pic{position:absolute;left:0;top:${-Math.round(v.link[1] * (1200 / 1080) * 1920)}px;width:1200px}
      .shade{position:absolute;inset:0;background:radial-gradient(60% 80% at 50% 50%,rgba(5,13,40,.35),rgba(5,13,40,.05))}
      .play{position:absolute;left:525px;top:240px;width:150px;height:150px;border-radius:50%;background:rgba(255,255,255,.94);box-shadow:0 12px 40px rgba(2,8,30,.5)}
      .play svg{position:absolute;left:36px;top:33px}
      .logo{position:absolute;right:34px;bottom:30px;width:104px;height:104px;border-radius:24px;box-shadow:0 8px 24px rgba(2,8,30,.55)}
    </style><img class="pic" src="data:image/png;base64,${b64(still)}"><div class="shade"></div>
    <div class="play"><svg width="84" height="84" viewBox="0 0 24 24" fill="#1e4fe0"><path d="M8 5v14l11-7z"/></svg></div>
    <img class="logo" src="data:image/svg+xml;base64,${b64(join(ROOT, 'public', 'icons', 'icon.svg'))}">`);
    await page.waitForTimeout(150);
    await page.screenshot({ path: file('-link.jpg'), type: 'jpeg', quality: 82 });
  }
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file('.mp4')]).toString());
  const sha = createHash('sha256');
  for (const ext of ['.mp4', '.jpg', '-card.jpg', '-link.jpg']) sha.update(readFileSync(file(ext)));
  made.push({ ...v, seconds: Math.round(seconds * 100) / 100, v: sha.digest('hex').slice(0, 8), day: new Date().toISOString().slice(0, 10) });
}
await browser.close();
rmSync(tmp, { recursive: true, force: true });

// A video that wasn't redone keeps its day.
const before = existsSync(DATA) ? readFileSync(DATA, 'utf8') : '';
const day = (m) => before.match(new RegExp(`v: '${m.v}',\\s+day: '([0-9-]+)'`))?.[1] ?? m.day;
writeFileSync(
  DATA,
  `// Written by tools/promo-video/publish.mjs whenever a promo is remade. Don't edit it by hand.
export interface PromoVideo {
  /** Its address on the site: <site>/<id>. */
  id: string;
  title: string;
  /** What a shared link says. */
  hook: string;
  file: string;
  cover: string;
  /** Its small upright picture in the app, without captions. */
  card: string;
  /** The wide picture a shared link shows. */
  link: string;
  /** Changes with the video, so a phone never plays an old copy. */
  v: string;
  /** The day it was made. */
  day: string;
  seconds: number;
}

export const PROMO_VIDEOS: PromoVideo[] = [
${made
  .map(
    (m) => `  {
    id: '${m.id}',
    title: '${m.title}',
    hook: '${m.hook}',
    file: 'video/${m.id}.mp4',
    cover: 'video/${m.id}.jpg',
    card: 'video/${m.id}-card.jpg',
    link: 'video/${m.id}-link.jpg',
    v: '${m.v}',
    day: '${day(m)}',
    seconds: ${m.seconds},
  },`,
  )
  .join('\n')}
];
`,
);
console.log(made.map((m) => `${m.id}: ${m.seconds} s, ${(readFileSync(join(OUT, `${m.id}.mp4`)).length / 1e6).toFixed(1)} MB`).join('\n'));
