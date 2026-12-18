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

const MAJOR = ['primary', 'secondary', 'tertiary', 'trunk'];
/** layer -> rule: lowest zoom kept, allowed classes per zoom, attributes kept. */
export const KEEP = {
  landcover: { minzoom: 8, attrs: ['class'], classes: () => ['wood', 'grass'] },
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
      ...(z >= 13 ? ['minor', 'path', 'pedestrian'] : []),
      // service roads and tracks only from z14: there are lots, and at z13 they're hairlines
      ...(z >= 14 ? ['service', 'track', 'busway'] : []),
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

/**
 * Coarser coordinate grids (tile extent) for big fills and lines, which shrinks every coordinate.
 * At z14 a 1024 grid is ~1.4 m across a UK tile, 2048 ~0.7 m.
 */
export function extentFor(name, z) {
  if (['water', 'landcover', 'landuse', 'park', 'water_name', 'place', 'transportation_name'].includes(name)) return 1024;
  if (['transportation', 'waterway'].includes(name)) return z >= 14 ? 2048 : 1024;
  return 2048; // building (~0.7 m at z14)
}

/** Scale geometry to a smaller extent, dropping repeated points and rings or lines that collapse. */
export function quantize(rings, type, factor) {
  if (factor <= 1) return rings;
  const out = [];
  for (const ring of rings) {
    const r = [];
    for (const p of ring) {
      const x = Math.round(p.x / factor),
        y = Math.round(p.y / factor);
      const last = r[r.length - 1];
      if (type !== 1 && last && last.x === x && last.y === y) continue;
      r.push({ x, y });
    }
    if (type === 2 && r.length < 2) continue;
    if (type === 3) {
      if (r.length < 4) continue;
      let a = 0;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j].x - r[i].x) * (r[j].y + r[i].y);
      if (a === 0) continue;
      // A tiny hole or island whose winding flipped when snapped would turn into the wrong kind: drop it.
      const orig = ring;
      let b = 0;
      for (let i = 0, j = orig.length - 1; i < orig.length; j = i++) b += (orig[j].x - orig[i].x) * (orig[j].y + orig[i].y);
      if (Math.sign(a) !== Math.sign(b)) continue;
    }
    out.push(r);
  }
  // A polygon must start with an outer ring: if its outer ring vanished, so does the polygon (and its holes).
  if (type === 3 && out.length && rings.length) {
    const outerSign = (ring) => {
      let a = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j].x - ring[i].x) * (ring[j].y + ring[i].y);
      return Math.sign(a);
    };
    const outer = outerSign(rings[0]);
    const kept = [];
    let open = false;
    for (const ring of out) {
      const isOuter = outerSign(ring) === outer;
      if (isOuter) open = true;
      if (open) kept.push(ring);
    }
    return kept;
  }
  return out;
}

export function slimTile(buf, z, lib, sizes) {
  const { VectorTile, Pbf, toPbf } = lib;
  const tile = new VectorTile(new Pbf(buf));
  const layers = {};
  for (const [name, layer] of Object.entries(tile.layers)) {
    const rule = KEEP[name];
    if (!rule || z < (rule.minzoom ?? 0)) continue;
    const classes = rule.classes ? new Set(rule.classes(z)) : null;
    const extent = Math.min(layer.extent, extentFor(name, z));
    const factor = layer.extent / extent;
    const feats = [];
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      const p = f.properties;
      if (classes && !classes.has(p.class)) continue;
      if (rule.noTunnels && p.brunnel === 'tunnel') continue;
      if (rule.polygonsOnly && f.type !== 3) continue;
      const props = {};
      for (const k of rule.attrs) if (p[k] !== undefined) props[k] = p[k];
      if (props['name:en'] === props.name) delete props['name:en']; // the style falls back to name
      const geom = quantize(f.loadGeometry(), f.type, factor);
      if (!geom.length) continue;
      feats.push({ type: f.type, properties: props, loadGeometry: () => geom });
    }
    if (!feats.length) continue;
    layers[name] = { name, version: 2, extent, length: feats.length, feature: (i) => feats[i] };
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
