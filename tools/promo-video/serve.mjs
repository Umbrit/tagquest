// A small web server for the recorder: the built rig, and the map's tiles. Tiles that aren't in the folder yet are taken
// from the live site's branch (origin/gh-pages) the first time they're needed.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../..', import.meta.url));

export async function serve(BUILD, TILES) {
  function tile(path) {
    const f = join(TILES, path);
    if (!existsSync(f)) {
      mkdirSync(dirname(f), { recursive: true });
      try {
        writeFileSync(f, execFileSync('git', ['-C', REPO, 'show', `origin/gh-pages:tiles/${path}`], { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }));
        console.log(`  fetched tiles/${path}`);
      } catch {
        return f;
      }
    }
    return f;
  }
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
  const server = createServer((q, s) => {
    const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname));
    const k = p.indexOf('/tiles/');
    const f = k >= 0 ? tile(p.slice(k + 7)) : p.endsWith('/phone-clock.js') ? join(BUILD, 'phone-clock.js') : join(BUILD, p);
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
  return { port: server.address().port, close: () => server.close() };
}
