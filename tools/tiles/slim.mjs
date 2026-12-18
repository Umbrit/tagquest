// Make the Planetiler UK map smaller by keeping only what Tag Quest's map style (src/client/map/style.ts)
// actually draws: the layers, feature classes, zoom levels and attributes it uses. Everything else in the
// OpenMapTiles schema is dropped. If the style starts using more (a new layer, class or attribute),
// add it to KEEP below and rebuild the tiles.
//   node tools/tiles/slim.mjs in.mbtiles out.mbtiles
import { DatabaseSync } from 'node:sqlite';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { gunzipSync, gzipSync } from 'node:zlib';
import { cpus } from 'node:os';
import { rmSync, statSync } from 'node:fs';

const MINOR = ['minor', 'service', 'track', 'busway'];
const MAJOR = ['primary', 'secondary', 'tertiary', 'trunk'];
/** layer -> rule: lowest zoom kept, allowed classes per zoom, attributes kept. */
export const KEEP = {
  landcover: { attrs: ['class'], classes: () => ['wood', 'grass'] },
  landuse: { attrs: ['class'], classes: () => ['pitch', 'playground', 'cemetery', 'grass', 'park', 'garden', 'recreation_ground'] },
  park: { attrs: [], polygonsOnly: true },
  water: { attrs: [], noTunnels: true },
  waterway: { attrs: ['class'], noTunnels: true },
  building: { minzoom: 14, attrs: [] },
  transportation: {
    attrs: ['class'],
    noTunnels: true,
    classes: (z) => [
      ...(z >= 6 ? ['motorway'] : []),
      ...(z >= 8 ? MAJOR : []),
      ...(z >= 12 ? ['rail', 'transit'] : []),
      ...(z >= 13 ? [...MINOR, 'path', 'pedestrian'] : []),
    ],
  },
  transportation_name: { minzoom: 14, attrs: ['class', 'name', 'name:en'], classes: () => ['minor', 'tertiary', 'secondary', 'primary', 'trunk', 'pedestrian', 'service'] },
  water_name: { minzoom: 13, attrs: ['name'] },
  place: {
    minzoom: 5,
    attrs: ['class', 'name'],
    classes: (z) => [...(z >= 5 ? ['city', 'town'] : []), ...(z >= 11 ? ['suburb', 'neighbourhood', 'quarter', 'village', 'hamlet'] : [])],
  },
};

export function slimTile(buf, z, lib, sizes) {
  const { VectorTile, Pbf, toPbf } = lib;
  const tile = new VectorTile(new Pbf(buf));
  const layers = {};
  for (const [name, layer] of Object.entries(tile.layers)) {
    const rule = KEEP[name];
    if (!rule || z < (rule.minzoom ?? 0)) continue;
    const classes = rule.classes ? new Set(rule.classes(z)) : null;
    const feats = [];
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      const p = f.properties;
      if (classes && !classes.has(p.class)) continue;
      if (rule.noTunnels && p.brunnel === 'tunnel') continue;
      if (rule.polygonsOnly && f.type !== 3) continue;
      const props = {};
      for (const k of rule.attrs) if (p[k] !== undefined) props[k] = p[k];
      feats.push({ type: f.type, properties: props, loadGeometry: () => f.loadGeometry() });
    }
    if (!feats.length) continue;
    layers[name] = { name, version: 2, extent: layer.extent, length: feats.length, feature: (i) => feats[i] };
  }
  if (!Object.keys(layers).length) return null;
  if (sizes) {
    const band = z >= 14 ? 'z14' : z === 13 ? 'z13' : 'z0-12';
    for (const [name, l] of Object.entries(layers)) {
      const k = `${band} ${name}`;
      sizes[k] = (sizes[k] ?? 0) + toPbf({ layers: { [name]: l } }).length;
    }
  }
  return Buffer.from(toPbf({ layers }));
}

function loadLib() {
  const req = createRequire(createRequire(import.meta.url).resolve('vt-pbf'));
  return { VectorTile: req('@mapbox/vector-tile').VectorTile, Pbf: req('pbf'), toPbf: req('vt-pbf') };
}

if (isMainThread && process.argv[1]?.endsWith('slim.mjs')) {
  const [src, dst] = process.argv.slice(2);
  const n = Math.max(1, cpus().length);
  const t0 = Date.now();
  const parts = await Promise.all(
    Array.from({ length: n }, (_, k) => new Promise((ok, bad) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { src, out: `${dst}.part${k}`, k, n } });
      w.on('message', ok);
      w.on('error', bad);
    })),
  );
  rmSync(dst, { force: true });
  const db = new DatabaseSync(dst);
  db.exec('CREATE TABLE metadata (name text, value text); CREATE TABLE tiles (zoom_level integer, tile_column integer, tile_row integer, tile_data blob); CREATE UNIQUE INDEX tile_index on tiles (zoom_level, tile_column, tile_row);');
  const meta = new DatabaseSync(src, { readOnly: true }).prepare('SELECT name, value FROM metadata').all();
  const ins = db.prepare('INSERT INTO metadata VALUES (?, ?)');
  for (const m of meta) ins.run(m.name, m.value);
  for (let k = 0; k < n; k++) {
    db.exec(`ATTACH '${dst}.part${k}' AS p; INSERT INTO tiles SELECT * FROM p.tiles; DETACH p;`);
    rmSync(`${dst}.part${k}`);
  }
  db.close();
  const tot = parts.reduce((a, p) => ({ tiles: a.tiles + p.tiles, before: a.before + p.before, after: a.after + p.after }), { tiles: 0, before: 0, after: 0 });
  const mb = (b) => (b / 1e6).toFixed(0) + ' MB';
  const sizes = {};
  for (const p of parts) for (const [k, v] of Object.entries(p.sizes)) sizes[k] = (sizes[k] ?? 0) + v;
  const total = Object.values(sizes).reduce((a, b) => a + b, 0);
  for (const [k, v] of Object.entries(sizes).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(28)} ${mb(v).padStart(8)} ${((v / total) * 100).toFixed(1)}%`);
  console.log(`slimmed ${tot.tiles} tiles: ${mb(tot.before)} -> ${mb(tot.after)} (file ${mb(statSync(dst).size)}) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
} else if (!isMainThread) {
  const { src, out, k, n } = workerData;
  const lib = loadLib();
  const inDb = new DatabaseSync(src, { readOnly: true });
  rmSync(out, { force: true });
  const outDb = new DatabaseSync(out);
  outDb.exec('PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; CREATE TABLE tiles (zoom_level integer, tile_column integer, tile_row integer, tile_data blob);');
  const ins = outDb.prepare('INSERT INTO tiles VALUES (?, ?, ?, ?)');
  const stat = { tiles: 0, before: 0, after: 0, sizes: {} };
  const measure = !!process.env.LAYER_STATS;
  outDb.exec('BEGIN');
  for (const r of inDb.prepare(`SELECT zoom_level z, tile_column x, tile_row y, tile_data d FROM tiles WHERE (tile_column + tile_row) % ${n} = ${k}`).iterate()) {
    const raw = r.d[0] === 0x1f && r.d[1] === 0x8b ? gunzipSync(r.d) : Buffer.from(r.d);
    const slim = slimTile(raw, r.z, lib, measure ? stat.sizes : null);
    stat.before += r.d.length;
    // A tile left empty is kept (as an empty tile), so the app knows it's empty land, not missing.
    const gz = gzipSync(slim ?? Buffer.alloc(0), { level: 6 });
    ins.run(r.z, r.x, r.y, gz);
    stat.tiles++;
    stat.after += gz.length;
    if (k === 0 && stat.tiles % 50000 === 0) console.log(`  worker 0: ${stat.tiles} tiles, ${(stat.before / 1e6).toFixed(0)} -> ${(stat.after / 1e6).toFixed(0)} MB`);
  }
  outDb.exec('COMMIT');
  outDb.close();
  parentPort.postMessage(stat);
}
