// Static server for the built app (dist/) plus synthetic map tiles, for browser tests.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { makeTileServer } from './fake-tiles.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
  '.ics': 'text/calendar',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

export async function startServer({ root, port = 4173, centre }) {
  const tiles = makeTileServer(centre);
  const stats = { tiles: 0 };
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://localhost:${port}`);
      if (url.pathname === '/test-tiles/tiles.json') {
        res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
        res.end(JSON.stringify(tiles.tileJSON(`http://localhost:${port}/test-tiles`)));
        return;
      }
      const m = url.pathname.match(/^\/test-tiles\/(\d+)\/(\d+)\/(\d+)\.pbf$/);
      if (m) {
        stats.tiles++;
        const buf = tiles.tile(+m[1], +m[2], +m[3]);
        res.writeHead(200, { 'content-type': 'application/x-protobuf', 'access-control-allow-origin': '*' });
        res.end(buf);
        return;
      }
      let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
      if (p.endsWith('/')) p += 'index.html';
      let file = join(root, p);
      try {
        const st = await stat(file);
        if (st.isDirectory()) file = join(file, 'index.html');
      } catch {
        file = join(root, 'index.html');
      }
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });
  await new Promise((r) => server.listen(port, r));
  return { server, stats, url: `http://localhost:${port}`, close: () => new Promise((r) => server.close(r)) };
}
