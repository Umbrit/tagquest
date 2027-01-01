// Cuts the finished video together: chapters + soundtrack, in two sizes, with the picture the app shows before it plays
// and the list of chapters for the app's player.
//
//   node edit.mjs --sound mix.wav --poster poster.jpg --master how-to-play.mp4
//
// Writes public/video/how-to-play.mp4 and .jpg (the ones the site serves) and src/client/howtoVideo.ts. --master is the
// full-size copy, for sharing; it stays out of the repo. Folders come from the environment: VOICE_DIR, OUT_DIR.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const FPS = 30;
const VOICE = process.env.VOICE_DIR ?? '/tmp/tq-howto/voice';
const FILM = process.env.OUT_DIR ?? '/tmp/tq-howto/film';
const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const sound = arg('sound');
const poster = arg('poster');
const master = arg('master');
if (!sound || !poster) throw new Error('needs --sound and --poster');
const ffmpeg = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { stdio: 'inherit' });
const probe = (file, what) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', what, '-of', 'default=nw=1:nk=1', file]).toString().trim().split('\n')[0]);

const { chapters } = JSON.parse(readFileSync(join(VOICE, 'timing.json'), 'utf8'));
let frames = 0;
const list = chapters.map((c) => {
  const file = join(FILM, `${c.id}.mp4`);
  const n = Math.round(c.dur * FPS);
  const got = JSON.parse(readFileSync(join(FILM, `${c.id}.json`), 'utf8')).frames;
  if (got !== n) throw new Error(`${c.id} was filmed with ${got} frames, but its voice needs ${n}: film it again`);
  const at = frames / FPS;
  frames += n;
  return { file, at, title: c.title };
});
const seconds = frames / FPS;

const work = mkdtempSync(join(tmpdir(), 'tq-edit-'));
const parts = join(work, 'parts.txt');
writeFileSync(parts, list.map((x) => `file '${x.file}'\n`).join(''));
const inputs = ['-f', 'concat', '-safe', '0', '-i', parts, '-i', sound, '-map', '0:v', '-map', '1:a'];
// A clean cut to every chapter, so the player can jump there at once.
const keys = ['-force_key_frames', list.map((x) => x.at.toFixed(3)).join(','), '-g', '150'];
const colour = ['-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart'];

const out = join(ROOT, 'public/video');
mkdirSync(out, { recursive: true });
const web = join(out, 'how-to-play.mp4');
// As good as it gets in the room there is on the site: two passes, so that running and leaves get the bits that still
// screens don't need.
const SOUND = 96_000;
const rate = Math.floor((Number(arg('mb', '36')) * 8e6) / seconds - SOUND - 4_000);
const small = ['-vf', 'scale=720:1280:flags=lanczos', '-c:v', 'libx264', '-preset', 'veryslow', '-b:v', String(rate), '-maxrate', '3000k', '-bufsize', '6000k', '-profile:v', 'high', '-x264-params', 'aq-mode=3:psy-rd=0.7,0', ...keys, ...colour, '-passlogfile', join(work, 'pass')];
ffmpeg(...inputs.slice(0, 6), '-map', '0:v', ...small, '-pass', '1', '-an', '-f', 'null', '-');
ffmpeg(...inputs, ...small, '-pass', '2', '-c:a', 'aac', '-b:a', String(SOUND), '-ac', '2', '-t', String(seconds), web);
ffmpeg('-i', poster, '-vf', 'scale=720:1280:flags=lanczos', '-q:v', '4', join(out, 'how-to-play.jpg'));

const quoted = (t) => `'${t.replace(/'/g, '’')}'`;
const v = createHash('sha256').update(readFileSync(web)).digest('hex').slice(0, 8);
writeFileSync(
  join(ROOT, 'src/client/howtoVideo.ts'),
  `// Written by tools/howto-video/edit.mjs whenever the how-to-play video is remade. Don't edit it by hand.
export const HOWTO_VIDEO = {
  file: 'video/how-to-play.mp4',
  poster: 'video/how-to-play.jpg',
  /** Changes with the video, so a phone never plays an old copy. */
  v: '${v}',
  /** The day it was made. */
  day: '${new Date().toISOString().slice(0, 10)}',
  seconds: ${seconds.toFixed(2)},
  /** Where each chapter starts, in seconds. */
  chapters: [
${list.map((x) => `    [${+x.at.toFixed(2)}, ${quoted(x.title)}],`).join('\n')}
  ] as [number, string][],
};
`,
);
if (master) ffmpeg(...inputs, '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-profile:v', 'high', ...keys, ...colour, '-c:a', 'aac', '-b:a', '192k', '-t', String(seconds), resolve(master));
for (const f of [web, master].filter(Boolean)) console.log(`${f}: ${(statSync(f).size / 1e6).toFixed(1)} MB, ${probe(f, 'format=duration').toFixed(2)} s`);
