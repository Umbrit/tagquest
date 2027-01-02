import { describe, expect, it } from 'vitest';
import { PMTiles } from 'pmtiles';
import { ChunkedSource, chunkRanges, inPolygon, tileInIsles, type Manifest } from '../../src/client/map/ukTiles';
// @ts-ignore test helper in plain JS
import { writePmtiles } from '../../e2e/pmtiles-writer.mjs';
// @ts-ignore test helper in plain JS
import { makeTileServer } from '../../e2e/fake-tiles.mjs';

function tileXY(lat: number, lng: number, z: number) {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
  return { x, y };
}

describe('UK tile coverage', () => {
  const at = (name: string, lat: number, lng: number) => ({ name, ...tileXY(lat, lng, 14) });
  it('uses our own tiles across Britain and Ireland', () => {
    for (const p of [
      at('London', 51.5073, -0.1657),
      at('Dover', 51.128, 1.31),
      at('Penzance', 50.118, -5.537),
      at('Isles of Scilly', 49.914, -6.315),
      at('Belfast', 54.597, -5.93),
      at('Dublin', 53.35, -6.26),
      at('Galway', 53.27, -9.05),
      at('Edinburgh', 55.953, -3.188),
      at('Lerwick', 60.155, -1.145),
    ])
      expect([p.name, tileInIsles(14, p.x, p.y)]).toEqual([p.name, true]);
  });
  it('leaves France, Belgium and the Netherlands to OpenFreeMap', () => {
    for (const p of [at('Calais', 50.95, 1.85), at('Dunkirk', 51.03, 2.37), at('Cap de la Hague', 49.72, -1.94), at('Ostend', 51.23, 2.92), at('Vlissingen', 51.44, 3.57), at('Brest', 48.39, -4.49)])
      expect([p.name, tileInIsles(14, p.x, p.y)]).toEqual([p.name, false]);
  });
  it('never uses our tiles for world-sized low-zoom tiles', () => {
    expect(tileInIsles(4, 7, 5)).toBe(false);
    expect(inPolygon(-0.16, 51.5)).toBe(true);
  });
});

describe('chunked archive', () => {
  it('maps byte ranges onto chunk files', () => {
    expect(chunkRanges(0, 10, 100, 1000)).toEqual([{ index: 0, start: 0, end: 9 }]);
    expect(chunkRanges(95, 10, 100, 1000)).toEqual([
      { index: 0, start: 95, end: 99 },
      { index: 1, start: 0, end: 4 },
    ]);
    expect(chunkRanges(990, 16384, 100, 1000)).toEqual([{ index: 9, start: 90, end: 99 }]);
    expect(chunkRanges(50, 250, 100, 1000).map((r) => r.index)).toEqual([0, 1, 2]);
  });

  it('reads tiles from an archive split into small chunks', async () => {
    const centre = { lat: 51.5073, lng: -0.1657 };
    const town = makeTileServer(centre);
    const tiles: { z: number; x: number; y: number; data: Buffer }[] = [];
    for (let z = 12; z <= 14; z++) {
      const c = tileXY(centre.lat, centre.lng, z);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) tiles.push({ z, x: c.x + dx, y: c.y + dy, data: town.tile(z, c.x + dx, c.y + dy) });
    }
    const archive: Buffer = writePmtiles(tiles, { minZoom: 12, maxZoom: 14 });
    const chunk = 4096;
    const m: Manifest = { version: 't1', size: archive.length, chunk, count: Math.ceil(archive.length / chunk), path: 't1/' };
    const asked: string[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      const i = Number(String(url).match(/(\d+)\.bin$/)![1]);
      const [a, b] = String((init.headers as Record<string, string>).range).match(/(\d+)-(\d+)/)!.slice(1).map(Number);
      asked.push(`${i}:${a}-${b}`);
      const part = archive.subarray(i * chunk, (i + 1) * chunk).subarray(a, b + 1);
      return new Response(new Uint8Array(part), { status: 206 });
    }) as unknown as typeof fetch;
    const pm = new PMTiles(new ChunkedSource('https://example.test/tiles/uk.json', m, fetcher));
    const c = tileXY(centre.lat, centre.lng, 14);
    const got = await pm.getZxy(14, c.x, c.y);
    expect(got?.data.byteLength).toBe(town.tile(14, c.x, c.y).length);
    expect(Buffer.from(got!.data).equals(town.tile(14, c.x, c.y))).toBe(true);
    expect(await pm.getZxy(14, c.x + 50, c.y)).toBeUndefined();
    expect(asked.length).toBeGreaterThan(1);
  });
});
