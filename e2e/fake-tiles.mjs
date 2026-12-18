// A small synthetic town in OpenMapTiles format, so browser tests can draw the Tag Quest map
// style without internet access. Streets, a park with a lake and paths, woods, a river, a railway
// and building blocks around a centre point.
import geojsonvt from 'geojson-vt';
import vtpbf from 'vt-pbf';

const M_PER_DEG_LAT = 111_320;

function town(centre) {
  const kx = 1 / (M_PER_DEG_LAT * Math.cos((centre.lat * Math.PI) / 180));
  const ky = 1 / M_PER_DEG_LAT;
  const P = (x, y) => [centre.lng + x * kx, centre.lat + y * ky];
  const rect = (x0, y0, x1, y1) => [[P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1), P(x0, y0)]];
  const layers = { transportation: [], transportation_name: [], building: [], park: [], landcover: [], landuse: [], water: [], waterway: [], place: [], water_name: [] };
  const F = (layer, geometry, properties = {}) => layers[layer].push({ type: 'Feature', geometry, properties });

  const HALF = 1800;
  const STEP = 120;
  const parkBox = [-420, -260, 420, 260];
  // streets
  let n = 0;
  for (let v = -HALF; v <= HALF; v += STEP) {
    n++;
    const cls = n % 6 === 0 ? 'primary' : n % 3 === 0 ? 'secondary' : 'minor';
    const crossesPark = Math.abs(v) < 260 || Math.abs(v) < 420;
    // east-west
    const ew = Math.abs(v) < parkBox[3] ? [[P(-HALF, v), P(parkBox[0], v)], [P(parkBox[2], v), P(HALF, v)]] : [[P(-HALF, v), P(HALF, v)]];
    for (const c of ew) {
      F('transportation', { type: 'LineString', coordinates: c }, { class: cls });
      F('transportation_name', { type: 'LineString', coordinates: c }, { class: cls, name: `${['Elm', 'Oak', 'Ash', 'Birch', 'Rowan', 'Hazel'][n % 6]} Street` });
    }
    // north-south
    const ns = Math.abs(v) < parkBox[2] ? [[P(v, -HALF), P(v, parkBox[1])], [P(v, parkBox[3]), P(v, HALF)]] : [[P(v, -HALF), P(v, HALF)]];
    for (const c of ns) {
      F('transportation', { type: 'LineString', coordinates: c }, { class: cls });
      F('transportation_name', { type: 'LineString', coordinates: c }, { class: cls, name: `${['North', 'Mill', 'Kings', 'Queens', 'Station', 'Church'][n % 6]} Road` });
    }
    void crossesPark;
  }
  // a motorway on the edge
  F('transportation', { type: 'LineString', coordinates: [P(-HALF, 1500), P(HALF, 1650)] }, { class: 'motorway' });
  // railway
  F('transportation', { type: 'LineString', coordinates: [P(-HALF, -1400), P(HALF, -700)] }, { class: 'rail' });
  // park, grass, woods, lake, paths
  F('park', { type: 'Polygon', coordinates: rect(...parkBox) }, { class: 'park', name: 'Testford Park' });
  F('landcover', { type: 'Polygon', coordinates: rect(...parkBox) }, { class: 'grass' });
  F('landcover', { type: 'Polygon', coordinates: rect(150, 40, 400, 240) }, { class: 'wood' });
  const lake = [];
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    lake.push(P(-150 + Math.cos(a) * 160, -60 + Math.sin(a) * 70));
  }
  F('water', { type: 'Polygon', coordinates: [lake] }, { class: 'lake' });
  F('water_name', { type: 'Point', coordinates: P(-150, -60) }, { name: 'The Long Water' });
  const paths = [
    [P(-420, 0), P(-200, 60), P(0, 30), P(200, -40), P(420, 0)],
    [P(0, -260), P(20, -100), P(0, 30), P(-40, 260)],
    [P(-420, -200), P(-300, -150), P(-150, -150), P(60, -200), P(420, -230)],
  ];
  for (const c of paths) F('transportation', { type: 'LineString', coordinates: c }, { class: 'path' });
  F('landuse', { type: 'Polygon', coordinates: rect(600, -500, 840, -300) }, { class: 'pitch' });
  // river
  const river = [];
  for (let x = -HALF; x <= HALF; x += 100) river.push(P(x, -1000 + Math.sin(x / 260) * 120));
  F('waterway', { type: 'LineString', coordinates: river }, { class: 'river' });
  // buildings
  for (let bx = -HALF; bx < HALF; bx += STEP) {
    for (let by = -HALF; by < HALF; by += STEP) {
      const cx = bx + STEP / 2,
        cy = by + STEP / 2;
      if (cx > parkBox[0] - 40 && cx < parkBox[2] + 40 && cy > parkBox[1] - 40 && cy < parkBox[3] + 40) continue;
      if (Math.abs(cx) > 1200 || Math.abs(cy) > 1200) continue;
      const k = Math.abs(Math.sin(bx * 12.9898 + by * 78.233)) * 43758.5453;
      const r = k - Math.floor(k);
      F('building', { type: 'Polygon', coordinates: rect(bx + 14, by + 14, bx + 56 + r * 10, by + 50) }, {});
      F('building', { type: 'Polygon', coordinates: rect(bx + 62, by + 14, bx + 106, by + 46 + r * 20) }, {});
      F('building', { type: 'Polygon', coordinates: rect(bx + 14, by + 62, bx + 106, by + 104) }, {});
    }
  }
  F('place', { type: 'Point', coordinates: P(0, 700) }, { class: 'suburb', name: 'Testford' });
  F('place', { type: 'Point', coordinates: P(-900, -1500) }, { class: 'town', name: 'Riverside' });
  return layers;
}

export function makeTileServer(centre) {
  const layers = town(centre);
  const indexes = Object.fromEntries(
    Object.entries(layers).map(([name, feats]) => [name, geojsonvt({ type: 'FeatureCollection', features: feats }, { maxZoom: 14, indexMaxZoom: 4, indexMaxPoints: 0, buffer: 64, tolerance: 2 })]),
  );
  return {
    tileJSON(base) {
      return {
        tilejson: '3.0.0',
        name: 'Tag Quest test town',
        tiles: [`${base}/{z}/{x}/{y}.pbf`],
        minzoom: 0,
        maxzoom: 14,
        vector_layers: Object.keys(layers).map((id) => ({ id, fields: {} })),
      };
    },
    tile(z, x, y) {
      const out = {};
      for (const [name, idx] of Object.entries(indexes)) {
        const t = idx.getTile(z, x, y);
        if (t && t.features.length) out[name] = t;
      }
      if (!Object.keys(out).length) return Buffer.alloc(0);
      return Buffer.from(vtpbf.fromGeojsonVt(out, { version: 2 }));
    },
  };
}
