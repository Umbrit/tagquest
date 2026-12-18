// Split one PMTiles archive into fixed-size chunks that fit GitHub's 100 MB file limit,
// plus a manifest the app reads (src/client/map/ukTiles.ts) to turn byte ranges into chunk fetches.
//   node tools/tiles/split.mjs build/uk.pmtiles build/out
import { createHash } from 'node:crypto';
import { mkdirSync, openSync, readSync, closeSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const [src, outDir] = process.argv.slice(2);
if (!src || !outDir) throw new Error('usage: split.mjs <file.pmtiles> <outDir>');
const CHUNK = 48 * 1024 * 1024; // 48 MiB: small enough for any CDN cache, well under 100 MB
const size = statSync(src).size;
// GitHub Pages sites may be at most 1 GB, and the app needs room too.
const MAX = Number(process.env.MAX_MB ?? 900) * 1e6;
if (size > MAX) throw new Error(`map is ${(size / 1e6).toFixed(0)} MB, more than the ${MAX / 1e6} MB that fits on GitHub Pages`);
rmSync(outDir, { recursive: true, force: true });
const hash = createHash('sha256');
const fd = openSync(src, 'r');
const buf = Buffer.alloc(CHUNK);
const parts = [];
for (let off = 0, i = 0; off < size; off += CHUNK, i++) {
  const n = readSync(fd, buf, 0, Math.min(CHUNK, size - off), off);
  hash.update(buf.subarray(0, n));
  parts.push({ i, n, data: Buffer.from(buf.subarray(0, n)) });
  if (parts.length > 40) throw new Error('archive too big for GitHub Pages');
}
closeSync(fd);
const version = new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + hash.digest('hex').slice(0, 8);
const dir = join(outDir, version);
mkdirSync(dir, { recursive: true });
for (const p of parts) writeFileSync(join(dir, `${String(p.i).padStart(3, '0')}.bin`), p.data);
const manifest = { version, size, chunk: CHUNK, count: parts.length, path: `${version}/`, fonts: 'fonts/' };
writeFileSync(join(outDir, 'uk.json'), JSON.stringify(manifest) + '\n');
console.log(manifest);
