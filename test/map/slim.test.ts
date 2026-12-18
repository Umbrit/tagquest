import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
// @ts-ignore plain JS tool
import { slimTile } from '../../tools/tiles/slim.mjs';
// @ts-ignore test helper in plain JS
import { makeTileServer } from '../../e2e/fake-tiles.mjs';

const req = createRequire(createRequire(import.meta.url).resolve('vt-pbf'));
const lib = { VectorTile: req('@mapbox/vector-tile').VectorTile, Pbf: req('pbf'), toPbf: req('vt-pbf') };

function tileXY(lat: number, lng: number, z: number) {
  const n = 2 ** z;
  return {
    x: Math.floor(((lng + 180) / 360) * n),
    y: Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * n),
  };
}

describe('slimming the UK tiles to what the style draws', () => {
  const c = { lat: 51.5073, lng: -0.1657 };
  const town = makeTileServer(c);
  it('keeps streets, buildings and names at z14 with only the used attributes', () => {
    const { x, y } = tileXY(c.lat, c.lng, 14);
    const out = slimTile(town.tile(14, x, y), 14, lib);
    const t = new lib.VectorTile(new lib.Pbf(out));
    expect(Object.keys(t.layers)).toEqual(expect.arrayContaining(['transportation', 'building', 'transportation_name']));
    const road = t.layers.transportation.feature(0);
    expect(Object.keys(road.properties)).toEqual(['class']);
    const before = new lib.VectorTile(new lib.Pbf(town.tile(14, x, y)));
    expect(JSON.stringify(road.loadGeometry())).toBe(JSON.stringify(before.layers.transportation.feature(0).loadGeometry()));
  });
  it('drops buildings, minor streets and street names at z12', () => {
    const { x, y } = tileXY(c.lat, c.lng, 12);
    const out = slimTile(town.tile(12, x, y), 12, lib);
    const t = new lib.VectorTile(new lib.Pbf(out));
    expect(t.layers.building).toBeUndefined();
    expect(t.layers.transportation_name).toBeUndefined();
    const classes = new Set<string>();
    for (let i = 0; i < (t.layers.transportation?.length ?? 0); i++) classes.add(t.layers.transportation.feature(i).properties.class);
    expect(classes.has('minor')).toBe(false);
  });
});
