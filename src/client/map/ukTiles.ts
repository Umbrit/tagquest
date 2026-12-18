// Tag Quest's own UK map tiles, served from the app's own site (GitHub Pages) instead of a third party.
//
// tools/tiles builds one PMTiles archive of Britain and Ireland (OpenMapTiles schema, the same as
// OpenFreeMap, so the style works with both) and splits it into chunks under GitHub's 100 MB file
// limit; tiles/uk.json says where they are. The map asks for tiles as tq://{z}/{x}/{y} and this
// file answers:
//   - over the British Isles: from our archive (same connection as the app, no extra handshakes),
//   - anywhere else, or if our tiles are missing or fail: from OpenFreeMap, as before,
//   - and if OpenFreeMap fails too: from our archive if it has the tile.
// Tiles are kept in the browser's Cache Storage, so a second game in the same area draws at once.
// Fonts work the same way (tq-font://).
import maplibregl from 'maplibre-gl';
import { PMTiles, FetchSource, type Source, type RangeResponse } from 'pmtiles';
import { tileUrlOverride } from '../config';

import { TILE_SOURCE_URL as OFM_TILEJSON, GLYPHS_URL as OFM_GLYPHS, TILE_PROTOCOL, FONT_PROTOCOL } from './style';

export interface Manifest {
  version: string;
  size: number;
  chunk: number;
  count: number;
  /** Folder of the chunk files, relative to uk.json. */
  path: string;
  /** Folder of the font files (fontstack/range.pbf), relative to uk.json. */
  fonts?: string;
}

/** The British Isles, minus the Channel coast of France, Belgium and the Netherlands (lng, lat). */
export const ISLES: [number, number][] = [
  [-11.5, 61.6],
  [4.0, 61.6],
  [4.0, 52.9],
  [2.6, 51.4],
  [1.6, 51.0],
  [-1.0, 50.2],
  [-5.5, 49.6],
  [-11.5, 49.0],
];

export function inPolygon(lng: number, lat: number, poly: [number, number][] = ISLES): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function tileLng(x: number, z: number) {
  return (x / 2 ** z) * 360 - 180;
}
function tileLat(y: number, z: number) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
}

/** True when the whole tile is over the British Isles (so our archive covers it). */
export function tileInIsles(z: number, x: number, y: number): boolean {
  if (z < 6) return false;
  const w = tileLng(x, z),
    e = tileLng(x + 1, z),
    n = tileLat(y, z),
    s = tileLat(y + 1, z);
  return inPolygon(w, n) && inPolygon(e, n) && inPolygon(w, s) && inPolygon(e, s) && inPolygon((w + e) / 2, (n + s) / 2);
}

/** Which chunk files, and which bytes of each, hold [offset, offset + length). */
export function chunkRanges(offset: number, length: number, chunk: number, size: number) {
  const end = Math.min(offset + length, size);
  const out: { index: number; start: number; end: number }[] = [];
  for (let pos = offset; pos < end; ) {
    const index = Math.floor(pos / chunk);
    const stop = Math.min(end, (index + 1) * chunk);
    out.push({ index, start: pos - index * chunk, end: stop - index * chunk - 1 });
    pos = stop;
  }
  return out;
}

/** A PMTiles source that reads one archive spread over several chunk files with HTTP range requests. */
export class ChunkedSource implements Source {
  constructor(
    private base: string,
    private m: Manifest,
    private fetcher: typeof fetch = (...a) => fetch(...a),
  ) {}
  getKey() {
    return this.base + this.m.version;
  }
  chunkUrl(i: number) {
    return new URL(`${this.m.path}${String(i).padStart(3, '0')}.bin`, this.base).href;
  }
  async getBytes(offset: number, length: number, signal?: AbortSignal): Promise<RangeResponse> {
    const parts = chunkRanges(offset, length, this.m.chunk, this.m.size);
    const bufs = await Promise.all(
      parts.map(async (p) => {
        const res = await this.fetcher(this.chunkUrl(p.index), { headers: { range: `bytes=${p.start}-${p.end}` }, signal });
        if (!res.ok) throw new Error(`tiles HTTP ${res.status}`);
        const buf = new Uint8Array(await res.arrayBuffer());
        const want = p.end - p.start + 1;
        // A server that ignores Range sends the whole chunk: take our slice of it.
        if (res.status === 200 && buf.byteLength > want) return buf.subarray(p.start, p.end + 1);
        return buf;
      }),
    );
    if (bufs.length === 1) return { data: bufs[0].slice().buffer };
    const all = new Uint8Array(bufs.reduce((n, b) => n + b.byteLength, 0));
    let at = 0;
    for (const b of bufs) {
      all.set(b, at);
      at += b.byteLength;
    }
    return { data: all.buffer };
  }
}

// ---- state ----
let base = '';
let archive: Promise<{ pm: PMTiles; m: Manifest } | null> | null = null;
let ofm: Promise<string | null> | null = null;
let world: Promise<PMTiles | null> | null = null;
let cacheName = '';
const stats = { own: 0, world: 0, ofm: 0, cached: 0, failed: 0 };
(globalThis as any).__tqTileStats = stats;

function loadArchive() {
  archive ??= (async () => {
    try {
      const url = new URL('tiles/uk.json', base).href;
      let res: Response;
      try {
        res = await fetch(url, { cache: 'no-cache' });
      } catch {
        archive = null; // no signal yet: try again on the next tile
        return null;
      }
      if (!res.ok) return null;
      const m = (await res.json().catch(() => null)) as Manifest | null;
      if (!m?.version || !m.count) return null;
      const pm = new PMTiles(new ChunkedSource(url, m));
      await pm.getHeader(); // header + root directory, one small request
      cacheName = `tq-tiles-${m.version}`;
      dropOldCaches(cacheName);
      return { pm, m };
    } catch {
      archive = null; // the header didn't arrive: try again next time
      return null;
    }
  })();
  return archive;
}

/** Our world map (tiles/world.json points at the planet archive behind our Cloudflare Worker), if there is one. */
function loadWorld() {
  world ??= (async () => {
    let res: Response;
    try {
      res = await fetch(new URL('tiles/world.json', base).href, { cache: 'no-cache' });
    } catch {
      world = null;
      return null;
    }
    if (!res.ok) return null;
    const w = (await res.json().catch(() => null)) as { url?: string } | null;
    if (!w?.url) return null;
    try {
      const pm = new PMTiles(new FetchSource(w.url));
      await pm.getHeader();
      return pm;
    } catch {
      world = null;
      return null;
    }
  })();
  return world;
}

async function worldTile(z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer | null> {
  const pm = await loadWorld();
  if (!pm) return null;
  const r = await pm.getZxy(z, x, y, signal);
  return r?.data ?? null;
}

function loadOfm() {
  ofm ??= (async () => {
    try {
      const tj = await (await fetch(OFM_TILEJSON)).json();
      return (tj?.tiles?.[0] as string) ?? null;
    } catch {
      ofm = null;
      return null;
    }
  })();
  return ofm;
}

function dropOldCaches(keep: string) {
  try {
    caches
      .keys()
      .then((keys) => keys.filter((k) => k.startsWith('tq-tiles-') && k !== keep).forEach((k) => caches.delete(k)))
      .catch(() => {});
  } catch {}
}

const MAX_CACHED = 4000;
let puts = 0;
async function fromCache(key: string): Promise<ArrayBuffer | null> {
  if (!cacheName || typeof caches === 'undefined') return null;
  try {
    const hit = await (await caches.open(cacheName)).match(key);
    return hit ? await hit.arrayBuffer() : null;
  } catch {
    return null;
  }
}
function toCache(key: string, data: ArrayBuffer) {
  if (!cacheName || typeof caches === 'undefined') return;
  // Copy now: MapLibre hands the original to its worker, which empties it.
  const copy = data.slice(0);
  caches
    .open(cacheName)
    .then(async (c) => {
      await c.put(key, new Response(copy));
      if (++puts % 200 === 0) {
        const keys = await c.keys();
        for (const k of keys.slice(0, Math.max(0, keys.length - MAX_CACHED))) await c.delete(k);
      }
    })
    .catch(() => {});
}

async function ownTile(z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer | null> {
  const a = await loadArchive();
  if (!a) return null;
  const r = await a.pm.getZxy(z, x, y, signal);
  return r?.data ?? null;
}

async function ofmTile(z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer | null> {
  const tpl = await loadOfm();
  if (!tpl) return null;
  const res = await fetch(tpl.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)), { signal });
  if (!res.ok) return null;
  return res.arrayBuffer();
}

async function tile(z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer> {
  const ours = tileInIsles(z, x, y);
  await (ours ? loadArchive() : null);
  const key = new URL(`tiles/cache/${z}/${x}/${y}`, base).href;
  const hit = await fromCache(key);
  if (hit) {
    stats.cached++;
    return hit;
  }
  // Over the British Isles: our slim UK archive. Elsewhere: our world archive. OpenFreeMap is the backup.
  const order = ours ? [ownTile, worldTile, ofmTile] : [worldTile, ofmTile, ownTile];
  for (const get of order) {
    try {
      const data = await get(z, x, y, signal);
      // Our archives keep empty tiles (open fields), so an empty tile from them is an answer, not a miss.
      if (data && (data.byteLength || get !== ofmTile)) {
        if (get === ownTile) stats.own++;
        else if (get === worldTile) stats.world++;
        else stats.ofm++;
        toCache(key, data);
        return data;
      }
    } catch (e) {
      if (signal.aborted) throw e;
    }
  }
  stats.failed++;
  return new ArrayBuffer(0);
}

async function font(stack: string, range: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const a = await loadArchive();
  const urls: string[] = [];
  if (a?.m.fonts) urls.push(new URL(`tiles/${a.m.fonts}${encodeURIComponent(stack)}/${range}.pbf`, base).href);
  urls.push(OFM_GLYPHS.replace('{fontstack}', encodeURIComponent(stack)).replace('{range}', range));
  for (const u of urls) {
    try {
      const res = await fetch(u, { signal });
      if (res.ok) return await res.arrayBuffer();
    } catch (e) {
      if (signal.aborted) throw e;
    }
  }
  throw new Error('font unavailable');
}

function tileX(lng: number, z: number) {
  return Math.floor(((lng + 180) / 360) * 2 ** z);
}
function tileY(lat: number, z: number) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}

/** The z/x/y tiles covering a box [[w, s], [e, n]], most detailed last, at most `max` of them. */
export function tilesFor(box: [[number, number], [number, number]], zooms = [12, 13, 14], max = 160) {
  const out: [number, number, number][] = [];
  for (const z of zooms) {
    const x0 = tileX(box[0][0], z),
      x1 = tileX(box[1][0], z),
      y0 = tileY(box[1][1], z),
      y1 = tileY(box[0][1], z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (out.length < max) out.push([z, x, y]);
  }
  return out;
}

let prefetched = '';
/**
 * Save the map of the game area on this phone before the round (into Cache Storage), so the round's
 * map draws at once and keeps working on patchy signal. The box gets a margin of about `marginM` metres.
 */
export async function prefetchArea(box: [[number, number], [number, number]] | null, marginM = 400) {
  if (!box || !registered || tileUrlOverride()) return 0;
  const dLat = marginM / 111_320;
  const dLng = dLat / Math.cos((((box[0][1] + box[1][1]) / 2) * Math.PI) / 180);
  const b: [[number, number], [number, number]] = [
    [box[0][0] - dLng, box[0][1] - dLat],
    [box[1][0] + dLng, box[1][1] + dLat],
  ];
  const key = b.flat().map((v) => v.toFixed(4)).join(',');
  if (key === prefetched) return 0;
  prefetched = key;
  const list = tilesFor(b);
  const ctl = new AbortController();
  let i = 0,
    done = 0;
  const worker = async () => {
    while (i < list.length && key === prefetched) {
      const [z, x, y] = list[i++];
      try {
        await tile(z, x, y, ctl.signal);
        done++;
      } catch {}
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return done;
}

let registered = false;
/** Register tq:// and tq-font:// with MapLibre and start fetching the archive's header straight away. */
export function setupUkTiles(siteBase: string = document.baseURI) {
  base = siteBase;
  if (registered) return;
  registered = true;
  maplibregl.addProtocol(TILE_PROTOCOL, async (params, abort) => {
    const m = params.url.match(/^tq:\/\/(\d+)\/(\d+)\/(\d+)/);
    if (!m) throw new Error('bad tile url');
    return { data: await tile(+m[1], +m[2], +m[3], abort.signal) };
  });
  maplibregl.addProtocol(FONT_PROTOCOL, async (params, abort) => {
    const m = params.url.match(/^tq-font:\/\/([^/]+)\/([0-9]+-[0-9]+)/);
    if (!m) throw new Error('bad font url');
    return { data: await font(decodeURIComponent(m[1]), m[2], abort.signal) };
  });
  // Warm up: the manifests and the archives' headers are ready before the first map asks.
  void loadArchive();
  void loadWorld();
}

/** For tests: forget everything loaded. */
export function resetUkTiles() {
  archive = null;
  ofm = null;
  world = null;
  cacheName = '';
}
