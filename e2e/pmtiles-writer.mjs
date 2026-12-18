// A minimal PMTiles v3 writer (no compression, one root directory) for tests: it packs the synthetic
// test town into the same kind of archive tools/tiles builds for the real UK map.
import { zxyToTileId } from 'pmtiles';

function varints(nums) {
  const out = [];
  for (let n of nums) {
    while (n >= 0x80) {
      out.push((n % 0x80) | 0x80);
      n = Math.floor(n / 0x80);
    }
    out.push(n);
  }
  return out;
}

/** tiles: [{ z, x, y, data: Buffer }] (uncompressed MVT). Returns the archive as a Buffer. */
export function writePmtiles(tiles, { minZoom = 0, maxZoom = 14, bounds = [-180, -85, 180, 85] } = {}) {
  const list = tiles.filter((t) => t.data.length).map((t) => ({ ...t, id: zxyToTileId(t.z, t.x, t.y) }));
  list.sort((a, b) => a.id - b.id);
  let off = 0;
  const entries = list.map((t) => {
    const e = { id: t.id, offset: off, length: t.data.length };
    off += t.data.length;
    return e;
  });
  const dir = [entries.length];
  let last = 0;
  for (const e of entries) dir.push(e.id - last), (last = e.id);
  for (const _ of entries) dir.push(1);
  for (const e of entries) dir.push(e.length);
  entries.forEach((e, i) => dir.push(i > 0 && e.offset === entries[i - 1].offset + entries[i - 1].length ? 0 : e.offset + 1));
  const root = Buffer.from(varints(dir));
  const meta = Buffer.from(JSON.stringify({ name: 'test town', vector_layers: [] }));
  const data = Buffer.concat(list.map((t) => t.data));
  const h = Buffer.alloc(127);
  h.write('PMTiles', 0, 'ascii');
  h.writeUInt8(3, 7);
  const rootOff = 127,
    metaOff = rootOff + root.length,
    dataOff = metaOff + meta.length;
  const u64 = [rootOff, root.length, metaOff, meta.length, dataOff, 0, dataOff, data.length, entries.length, entries.length, entries.length];
  u64.forEach((v, i) => h.writeBigUInt64LE(BigInt(v), 8 + i * 8));
  h.writeUInt8(1, 96); // clustered
  h.writeUInt8(1, 97); // internal compression: none
  h.writeUInt8(1, 98); // tile compression: none
  h.writeUInt8(1, 99); // MVT
  h.writeUInt8(minZoom, 100);
  h.writeUInt8(maxZoom, 101);
  [bounds[0], bounds[1], bounds[2], bounds[3]].forEach((v, i) => h.writeInt32LE(Math.round(v * 1e7), 102 + i * 4));
  h.writeUInt8(maxZoom, 118);
  h.writeInt32LE(Math.round(((bounds[0] + bounds[2]) / 2) * 1e7), 119);
  h.writeInt32LE(Math.round(((bounds[1] + bounds[3]) / 2) * 1e7), 123);
  return Buffer.concat([h, root, meta, data]);
}
