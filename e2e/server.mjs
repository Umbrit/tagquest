// Static server for the built app (dist/) plus synthetic map tiles, for browser tests.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { makeTileServer } from './fake-tiles.mjs';
import { writePmtiles } from './pmtiles-writer.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
  '.ics': 'text/calendar',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

/** The test town packed like the real UK map: one PMTiles archive split into small chunks (tools/tiles). */
function ukArchive(tiles, centre, chunk) {
  const list = [];
  for (let z = 10; z <= 14; z++) {
    const n = 2 ** z;
    const cx = Math.floor(((centre.lng + 180) / 360) * n);
    const lat = (centre.lat * Math.PI) / 180;
    const cy = Math.floor(((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n);
    const r = z === 14 ? 3 : 1;
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) list.push({ z, x: cx + dx, y: cy + dy, data: tiles.tile(z, cx + dx, cy + dy) });
  }
  const archive = writePmtiles(list, { minZoom: 10, maxZoom: 14 });
  const manifest = { version: 'test-1', size: archive.length, chunk, count: Math.ceil(archive.length / chunk), path: 'test-1/' };
  return { archive, manifest };
}

export async function startServer({ root, port = 4173, centre, ukTiles = null }) {
  const tiles = makeTileServer(centre);
  const stats = { tiles: 0, ukRanges: 0 };
  const uk = ukTiles ? ukArchive(tiles, centre, ukTiles.chunk ?? 8192) : null;
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://localhost:${port}`);
      if (url.pathname.endsWith('/tiles/world.json')) {
        if (!uk || !ukTiles.world) return res.writeHead(404).end();
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ version: 'w1', url: `http://localhost:${port}/world/planet-w1.pmtiles` }));
      }
      if (uk && ukTiles.world && url.pathname === '/world/planet-w1.pmtiles') {
        const r = String(req.headers.range ?? '').match(/bytes=(\d+)-(\d+)/);
        stats.worldRanges = (stats.worldRanges ?? 0) + 1;
        const all = uk.archive;
        if (!r) return res.writeHead(200, { 'content-length': all.length }).end(all);
        const a = Number(r[1]),
          b = Math.min(Number(r[2]), all.length - 1);
        res.writeHead(206, { 'content-range': `bytes ${a}-${b}/${all.length}`, 'content-length': b - a + 1, etag: '"w1"' });
        return res.end(all.subarray(a, b + 1));
      }
      if (url.pathname.endsWith('/tiles/uk.json')) {
        if (!uk) return res.writeHead(404).end();
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify(uk.manifest));
      }
      const c = uk && url.pathname.match(/\/tiles\/test-1\/(\d+)\.bin$/);
      if (c) {
        const i = Number(c[1]);
        const part = uk.archive.subarray(i * uk.manifest.chunk, (i + 1) * uk.manifest.chunk);
        const r = String(req.headers.range ?? '').match(/bytes=(\d+)-(\d+)/);
        stats.ukRanges++;
        if (!r) return res.writeHead(200, { 'content-length': part.length }).end(part);
        const a = Number(r[1]),
          b = Math.min(Number(r[2]), part.length - 1);
        res.writeHead(206, { 'content-range': `bytes ${a}-${b}/${part.length}`, 'content-length': b - a + 1 });
        return res.end(part.subarray(a, b + 1));
      }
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
        // /night-chase is night-chase.html, as on GitHub Pages.
        const page = `${file}.html`;
        file = (await stat(page).catch(() => null)) ? page : join(root, 'index.html');
      }
      const body = await readFile(file);
      const head = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store', 'accept-ranges': 'bytes' };
      // Videos are fetched in pieces, as GitHub Pages serves them.
      const r = String(req.headers.range ?? '').match(/^bytes=(\d+)-(\d*)$/);
      if (r && Number(r[1]) < body.length) {
        const a = Number(r[1]),
          b = Math.min(r[2] ? Number(r[2]) : body.length - 1, body.length - 1);
        res.writeHead(206, { ...head, 'content-range': `bytes ${a}-${b}/${body.length}`, 'content-length': b - a + 1 });
        return res.end(body.subarray(a, b + 1));
      }
      res.writeHead(200, { ...head, 'content-length': body.length });
      res.end(body);
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });
  await new Promise((r) => server.listen(port, r));
  return { server, stats, url: `http://localhost:${port}`, close: () => new Promise((r) => server.close(r)) };
}
