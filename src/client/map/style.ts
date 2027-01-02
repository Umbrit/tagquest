// Tag Quest's own minimal map. OpenStreetMap data (OpenMapTiles schema via OpenFreeMap), drawn
// with only what a chase needs: streets and paths, parks and woods, water, building outlines,
// railways (hazards), street names and town names. No shops, icons, house numbers or clutter.
import type { StyleSpecification, LayerSpecification } from 'maplibre-gl';

export type MapTheme = 'day' | 'night';

/** OpenFreeMap: the backup for our own UK tiles (ukTiles.ts), and the map outside the British Isles. */
export const TILE_SOURCE_URL = 'https://tiles.openfreemap.org/planet';
export const GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
/** URL schemes answered by ukTiles.ts. */
export const TILE_PROTOCOL = 'tq';
export const FONT_PROTOCOL = 'tq-font';
export const ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>';

/** Launch region: the UK (with a margin so coastal zones are comfortable). */
export const UK_MAX_BOUNDS: [[number, number], [number, number]] = [
  [-11.5, 49.0],
  [4.0, 61.6],
];

interface Palette {
  land: string;
  wood: string;
  green: string;
  water: string;
  waterway: string;
  building: string;
  buildingLine: string;
  casing: string;
  road: string;
  major: string;
  majorCasing: string;
  motorway: string;
  motorwayCasing: string;
  path: string;
  rail: string;
  label: string;
  halo: string;
  place: string;
  // game layers
  zone: string;
  zoneFill: string;
  mask: string;
  next: string;
}

export const PALETTES: Record<MapTheme, Palette> = {
  day: {
    land: '#EEF3FA',
    wood: '#CDE7D4',
    green: '#DCF0E0',
    water: '#9DCBFF',
    waterway: '#86BDF8',
    building: '#DDE4EF',
    buildingLine: '#C2CCDA',
    casing: '#C7D1E0',
    road: '#FFFFFF',
    major: '#FFFFFF',
    majorCasing: '#AFC0D8',
    motorway: '#DCE8FB',
    motorwayCasing: '#8FA6CC',
    path: '#7F8FAA',
    rail: '#9AA8BF',
    label: '#3F4F6E',
    halo: '#F4F7FC',
    place: '#1D2C4D',
    zone: '#2F6BFF',
    zoneFill: 'rgba(47,107,255,0.06)',
    mask: 'rgba(11,31,92,0.22)',
    next: '#FF9F1C',
  },
  night: {
    land: '#0A1430',
    wood: '#0E2F30',
    green: '#103235',
    water: '#123265',
    waterway: '#1A3F78',
    building: '#18274F',
    buildingLine: '#22335F',
    casing: '#0A1430',
    road: '#2B4272',
    major: '#38568F',
    majorCasing: '#0A1430',
    motorway: '#4566A8',
    motorwayCasing: '#0A1430',
    path: '#5D78B2',
    rail: '#3A4D7E',
    label: '#AFC2E6',
    halo: '#0A1430',
    place: '#D7E3FF',
    zone: '#5CC8FF',
    zoneFill: 'rgba(92,200,255,0.06)',
    mask: 'rgba(0,4,16,0.38)',
    next: '#FFB547',
  },
};

const FONT_REG = ['Noto Sans Regular'];
const FONT_BOLD = ['Noto Sans Bold'];

/** Player pins (drawn by avatarIcons.ts), in CSS pixels: badge size, length of the point, room for the shadow. */
export const PIN = { size: 38, point: 9, pad: 4, pingSize: 32 } as const;
const PIN_PAD = PIN.pad;
/** How far above the player's position the middle of their pin's badge sits. */
const PIN_BADGE_LIFT = PIN.point + PIN.size / 2;

const minorRoads = ['minor', 'service', 'track', 'busway'];
const majorRoads = ['primary', 'secondary', 'tertiary', 'trunk'];

function roadWidth(base: number): any {
  return ['interpolate', ['exponential', 1.6], ['zoom'], 12, base * 0.5, 15, base * 2, 17, base * 5, 19, base * 12];
}

function baseLayers(p: Palette): LayerSpecification[] {
  const src = 'omt';
  return [
    { id: 'land', type: 'background', paint: { 'background-color': p.land } },
    {
      id: 'wood',
      type: 'fill',
      source: src,
      'source-layer': 'landcover',
      filter: ['==', ['get', 'class'], 'wood'],
      paint: { 'fill-color': p.wood, 'fill-antialias': false },
    },
    {
      id: 'green',
      type: 'fill',
      source: src,
      'source-layer': 'landcover',
      filter: ['==', ['get', 'class'], 'grass'],
      paint: { 'fill-color': p.green, 'fill-antialias': false },
    },
    {
      id: 'green-landuse',
      type: 'fill',
      source: src,
      'source-layer': 'landuse',
      filter: ['in', ['get', 'class'], ['literal', ['pitch', 'playground', 'cemetery', 'grass', 'park', 'garden', 'recreation_ground']]],
      paint: { 'fill-color': p.green, 'fill-antialias': false },
    },
    {
      id: 'park',
      type: 'fill',
      source: src,
      'source-layer': 'park',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': p.green, 'fill-opacity': 0.6, 'fill-antialias': false },
    },
    { id: 'water', type: 'fill', source: src, 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': p.water } },
    {
      id: 'waterway',
      type: 'line',
      source: src,
      'source-layer': 'waterway',
      filter: ['!=', ['get', 'brunnel'], 'tunnel'],
      paint: {
        'line-color': p.waterway,
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 14, ['match', ['get', 'class'], ['river', 'canal'], 3, 1.2], 18, ['match', ['get', 'class'], ['river', 'canal'], 10, 3]],
      },
    },
    {
      id: 'building',
      type: 'fill',
      source: src,
      'source-layer': 'building',
      minzoom: 14,
      paint: { 'fill-color': p.building, 'fill-outline-color': p.buildingLine, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.4, 15.5, 1] },
    },
    {
      id: 'building-line',
      type: 'line',
      source: src,
      'source-layer': 'building',
      minzoom: 15.5,
      paint: { 'line-color': p.buildingLine, 'line-width': 0.8 },
    },
    // paths and footways: the runner's best friends
    {
      id: 'path',
      type: 'line',
      source: src,
      'source-layer': 'transportation',
      minzoom: 13.5,
      filter: ['all', ['in', ['get', 'class'], ['literal', ['path', 'pedestrian']]], ['!=', ['get', 'brunnel'], 'tunnel']],
      layout: { 'line-cap': 'round' },
      paint: { 'line-color': p.path, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.8, 18, 2.4], 'line-dasharray': [2, 1.6], 'line-opacity': 0.9 },
    },
    {
      id: 'rail',
      type: 'line',
      source: src,
      'source-layer': 'transportation',
      minzoom: 12,
      filter: ['all', ['in', ['get', 'class'], ['literal', ['rail', 'transit']]], ['!=', ['get', 'brunnel'], 'tunnel']],
      paint: { 'line-color': p.rail, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.8, 18, 3], 'line-dasharray': [3, 2] },
    },
    // road casings
    {
      id: 'road-minor-casing',
      type: 'line',
      source: src,
      'source-layer': 'transportation',
      minzoom: 13,
      filter: ['all', ['in', ['get', 'class'], ['literal', minorRoads]], ['!=', ['get', 'brunnel'], 'tunnel']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': p.casing, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 13, 1, 15, 4, 17, 10, 19, 24] },
    },
    {
      id: 'road-major-casing',
      type: 'line',
      source: src,
      'source-layer': 'transportation',
      minzoom: 8,
      filter: ['all', ['in', ['get', 'class'], ['literal', majorRoads]], ['!=', ['get', 'brunnel'], 'tunnel']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': p.majorCasing, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 8, 1, 12, 2.4, 15, 7, 17, 15, 19, 34] },
    },
    {
      id: 'road-motorway-casing',
      type: 'line',
      source: src,
      'source-layer': 'transportation',
      minzoom: 6,
      filter: ['all', ['==', ['get', 'class'], 'motorway'], ['!=', ['get', 'brunnel'], 'tunnel']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': p.motorwayCasing, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 6, 1, 12, 3, 15, 8, 17, 17, 19, 38] },
    },
    // road fills
    {
      id: 'road-minor',
      type: 'line',
      source: src,
      'source-layer': 'transportation',
      minzoom: 13,
      filter: ['all', ['in', ['get', 'class'], ['literal', minorRoads]], ['!=', ['get', 'brunnel'], 'tunnel']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': p.road, 'line-width': roadWidth(1.4) },
    },
    {
      id: 'road-major',
      type: 'line',
      source: src,
      'source-layer': 'transportation',
      minzoom: 8,
      filter: ['all', ['in', ['get', 'class'], ['literal', majorRoads]], ['!=', ['get', 'brunnel'], 'tunnel']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': p.major, 'line-width': roadWidth(2.4) },
    },
    {
      id: 'road-motorway',
      type: 'line',
      source: src,
      'source-layer': 'transportation',
      minzoom: 6,
      filter: ['all', ['==', ['get', 'class'], 'motorway'], ['!=', ['get', 'brunnel'], 'tunnel']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': p.motorway, 'line-width': roadWidth(3) },
    },
    // names
    {
      id: 'street-names',
      type: 'symbol',
      source: src,
      'source-layer': 'transportation_name',
      minzoom: 15,
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'tertiary', 'secondary', 'primary', 'trunk', 'pedestrian', 'service']]],
      layout: {
        'symbol-placement': 'line',
        'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
        'text-font': FONT_REG,
        'text-size': ['interpolate', ['linear'], ['zoom'], 15, 10, 18, 13],
        'text-max-angle': 30,
        'symbol-spacing': 320,
      },
      paint: { 'text-color': p.label, 'text-halo-color': p.halo, 'text-halo-width': 1.6 },
    },
    {
      id: 'water-names',
      type: 'symbol',
      source: src,
      'source-layer': 'water_name',
      minzoom: 13,
      layout: { 'text-field': ['get', 'name'], 'text-font': FONT_REG, 'text-size': 11, 'symbol-placement': 'point' },
      paint: { 'text-color': p.waterway, 'text-halo-color': p.halo, 'text-halo-width': 1.2 },
    },
    {
      id: 'places-small',
      type: 'symbol',
      source: src,
      'source-layer': 'place',
      minzoom: 11,
      maxzoom: 16,
      filter: ['in', ['get', 'class'], ['literal', ['suburb', 'neighbourhood', 'quarter', 'village', 'hamlet']]],
      layout: { 'text-field': ['get', 'name'], 'text-font': FONT_BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 15, 13], 'text-transform': 'uppercase', 'text-letter-spacing': 0.08 },
      paint: { 'text-color': p.label, 'text-halo-color': p.halo, 'text-halo-width': 1.6, 'text-opacity': 0.85 },
    },
    {
      id: 'places-big',
      type: 'symbol',
      source: src,
      'source-layer': 'place',
      minzoom: 5,
      maxzoom: 14,
      filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]],
      layout: { 'text-field': ['get', 'name'], 'text-font': FONT_BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 5, 11, 12, 17] },
      paint: { 'text-color': p.place, 'text-halo-color': p.halo, 'text-halo-width': 2 },
    },
  ] as LayerSpecification[];
}

const EMPTY = { type: 'FeatureCollection', features: [] } as const;

/** Game overlay layers (zone, players, pings, drops...) on top of the base map. */
function gameLayers(p: Palette, theme: MapTheme): LayerSpecification[] {
  const runner = theme === 'day' ? '#00A6E0' : '#19D3FF';
  const tagger = '#FF4F7B';
  return [
    { id: 'tq-mask', type: 'fill', source: 'tq-mask', paint: { 'fill-color': p.mask } },
    { id: 'tq-zone-fill', type: 'fill', source: 'tq-zone', paint: { 'fill-color': p.zoneFill } },
    { id: 'tq-zone-glow', type: 'line', source: 'tq-zone', paint: { 'line-color': p.zone, 'line-width': 10, 'line-opacity': 0.18, 'line-blur': 4 } },
    { id: 'tq-zone-line', type: 'line', source: 'tq-zone', paint: { 'line-color': p.zone, 'line-width': 3 } },
    { id: 'tq-nogo-fill', type: 'fill', source: 'tq-nogo', paint: { 'fill-color': '#FF5468', 'fill-opacity': 0.24 } },
    { id: 'tq-nogo-line', type: 'line', source: 'tq-nogo', paint: { 'line-color': '#FF5468', 'line-width': 2.5, 'line-dasharray': [2, 1] } },
    {
      id: 'tq-nogo-label',
      type: 'symbol',
      source: 'tq-nogo',
      minzoom: 14,
      layout: { 'text-field': 'NO-GO', 'text-font': FONT_BOLD, 'text-size': 11, 'text-allow-overlap': false },
      paint: { 'text-color': '#FF5468', 'text-halo-color': p.halo, 'text-halo-width': 1.6 },
    },
    { id: 'tq-safe-fill', type: 'fill', source: 'tq-safe', paint: { 'fill-color': '#22D69A', 'fill-opacity': 0.22 } },
    { id: 'tq-safe-line', type: 'line', source: 'tq-safe', paint: { 'line-color': '#22D69A', 'line-width': 2.5 } },
    {
      id: 'tq-safe-label',
      type: 'symbol',
      source: 'tq-safe',
      minzoom: 14,
      layout: { 'text-field': 'SAFE', 'text-font': FONT_BOLD, 'text-size': 11, 'text-allow-overlap': false },
      paint: { 'text-color': theme === 'day' ? '#0E9F6E' : '#22D69A', 'text-halo-color': p.halo, 'text-halo-width': 1.6 },
    },
    { id: 'tq-next-line', type: 'line', source: 'tq-next', paint: { 'line-color': p.next, 'line-width': 3, 'line-dasharray': [2, 1.5] } },
    { id: 'tq-trail', type: 'line', source: 'tq-trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 3.5, 'line-opacity': 0.85 } },
    { id: 'tq-marks-dot', type: 'circle', source: 'tq-marks', paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2.5, 'circle-stroke-color': '#FFFFFF' } },
    {
      id: 'tq-marks-label',
      type: 'symbol',
      source: 'tq-marks',
      layout: { 'text-field': ['get', 'label'], 'text-font': FONT_BOLD, 'text-size': 11, 'text-offset': [0, 1.6], 'text-allow-overlap': true },
      paint: { 'text-color': p.place, 'text-halo-color': p.halo, 'text-halo-width': 1.6 },
    },
    { id: 'tq-quest-ring', type: 'circle', source: 'tq-quests', paint: { 'circle-radius': 16, 'circle-color': ['case', ['get', 'done'], '#22C55E', '#FFB020'], 'circle-opacity': 0.22, 'circle-stroke-width': 2, 'circle-stroke-color': ['case', ['get', 'done'], '#22C55E', '#FFB020'] } },
    { id: 'tq-quest-label', type: 'symbol', source: 'tq-quests', layout: { 'text-field': ['get', 'label'], 'text-font': FONT_BOLD, 'text-size': 11, 'text-variable-anchor-offset': ['literal', ['top', [0, 1.9], 'bottom', [0, -1.9], 'left', [1.9, 0], 'right', [-1.9, 0]]], 'text-allow-overlap': false }, paint: { 'text-color': p.place, 'text-halo-color': p.halo, 'text-halo-width': 1.6 } },
    { id: 'tq-drop-ring', type: 'circle', source: 'tq-drops', paint: { 'circle-radius': 18, 'circle-color': '#FFB020', 'circle-opacity': 0.25, 'circle-stroke-width': 2.5, 'circle-stroke-color': '#FFB020' } },
    { id: 'tq-drop-core', type: 'circle', source: 'tq-drops', paint: { 'circle-radius': 6, 'circle-color': '#FFB020', 'circle-stroke-width': 2, 'circle-stroke-color': '#FFFFFF' } },
    { id: 'tq-drop-label', type: 'symbol', source: 'tq-drops', layout: { 'text-field': ['get', 'label'], 'text-font': FONT_BOLD, 'text-size': 11, 'text-variable-anchor-offset': ['literal', ['top', [0, 2.1], 'bottom', [0, -2.1], 'left', [2.1, 0], 'right', [-2.1, 0]]], 'text-allow-overlap': false }, paint: { 'text-color': p.place, 'text-halo-color': p.halo, 'text-halo-width': 1.6 } },
    {
      id: 'tq-ping-acc',
      type: 'circle',
      source: 'tq-pings',
      filter: ['==', ['get', 'latest'], true],
      paint: { 'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 12, ['/', ['get', 'acc'], 8], 18, ['*', ['get', 'acc'], 8]], 'circle-color': runner, 'circle-opacity': 0.08 },
    },
    {
      id: 'tq-ping',
      type: 'circle',
      source: 'tq-pings',
      // A ping is a snapshot, not a live dot: a ring with a see-through middle, label above.
      paint: {
        'circle-radius': ['case', ['get', 'latest'], 21, 5],
        'circle-color': runner,
        'circle-stroke-color': runner,
        'circle-stroke-width': ['case', ['get', 'latest'], 3, 2],
        'circle-opacity': ['*', ['get', 'fade'], ['case', ['get', 'latest'], 0.3, 0]],
        'circle-stroke-opacity': ['get', 'fade'],
      },
    },
    {
      // Who the ping was: the runner's badge, round (no point) because it's where they were, not where they are.
      id: 'tq-ping-avatar',
      type: 'symbol',
      source: 'tq-pings',
      filter: ['==', ['get', 'latest'], true],
      layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': true },
      paint: { 'icon-opacity': ['max', 0.55, ['get', 'fade']] },
    },
    {
      id: 'tq-ping-label',
      type: 'symbol',
      source: 'tq-pings',
      filter: ['==', ['get', 'latest'], true],
      // Labels slide to another side of the badge rather than pile on top of each other.
      layout: {
        'text-field': ['get', 'label'],
        'text-font': FONT_BOLD,
        'text-size': 12,
        'text-variable-anchor-offset': ['literal', ['bottom', [0, -2.05], 'top', [0, 2.05], 'left', [1.8, 0], 'right', [-1.8, 0]]],
        'text-allow-overlap': false,
        'text-padding': 1,
      },
      paint: { 'text-color': theme === 'day' ? '#005A80' : '#BDEFFF', 'text-halo-color': p.halo, 'text-halo-width': 2 },
    },
    {
      // A player who pressed for help: a red glow behind their pin.
      id: 'tq-player-help',
      type: 'circle',
      source: 'tq-players',
      filter: ['==', ['get', 'help'], true],
      paint: { 'circle-radius': 30, 'circle-color': '#FF2D2D', 'circle-opacity': 0.28, 'circle-blur': 0.4, 'circle-translate': [0, -PIN_BADGE_LIFT], 'circle-translate-anchor': 'viewport' },
    },
    {
      // The exact spot, under the pin's point.
      id: 'tq-player',
      type: 'circle',
      source: 'tq-players',
      paint: {
        'circle-radius': 3.5,
        'circle-color': ['match', ['get', 'team'], 'tagger', tagger, 'runner', runner, '#9AA8BF'],
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#FFFFFF',
        'circle-opacity': ['case', ['get', 'stale'], 0.55, 1],
        'circle-stroke-opacity': ['case', ['get', 'stale'], 0.55, 1],
      },
    },
    {
      // Each player's character in a pin ringed with their team's colour (red when they need help, grey when stale).
      id: 'tq-player-pin',
      type: 'symbol',
      source: 'tq-players',
      layout: { 'icon-image': ['get', 'icon'], 'icon-anchor': 'bottom', 'icon-offset': [0, PIN_PAD], 'icon-allow-overlap': true, 'icon-ignore-placement': true },
      paint: { 'icon-opacity': ['case', ['get', 'stale'], 0.6, 1] },
    },
    {
      id: 'tq-player-label',
      type: 'symbol',
      source: 'tq-players',
      // Players standing close together: each name moves beside, under or over its pin instead of covering
      // another one. Someone who needs help is placed first, stale positions last.
      layout: {
        'text-field': ['get', 'label'],
        'text-font': FONT_BOLD,
        'text-size': 12,
        'text-variable-anchor-offset': ['literal', ['top', [0, 0.55], 'left', [1.9, -2.3], 'right', [-1.9, -2.3], 'bottom', [0, -4.1]]],
        'text-allow-overlap': false,
        'text-padding': 1,
        'symbol-sort-key': ['get', 'prio'],
      },
      paint: { 'text-color': p.place, 'text-halo-color': p.halo, 'text-halo-width': 2 },
    },
    { id: 'tq-edit-fill', type: 'fill', source: 'tq-edit', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': p.zone, 'fill-opacity': 0.12 } },
    { id: 'tq-edit-line', type: 'line', source: 'tq-edit', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': p.zone, 'line-width': 3, 'line-dasharray': [1.5, 1] } },
    { id: 'tq-edit-pts', type: 'circle', source: 'tq-edit', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': ['case', ['get', 'first'], 9, 7], 'circle-color': '#FFFFFF', 'circle-stroke-color': p.zone, 'circle-stroke-width': 3 } },
  ] as LayerSpecification[];
}

export const GAME_SOURCES = ['tq-mask', 'tq-zone', 'tq-nogo', 'tq-safe', 'tq-next', 'tq-trail', 'tq-marks', 'tq-quests', 'tq-drops', 'tq-pings', 'tq-players', 'tq-edit'] as const;
export type GameSource = (typeof GAME_SOURCES)[number];

/** The map style. Tiles come from our own UK archive with OpenFreeMap as backup (ukTiles.ts), unless a tile URL is given (tests). */
export function buildStyle(theme: MapTheme, tileUrl?: string): StyleSpecification {
  const p = PALETTES[theme];
  const sources: StyleSpecification['sources'] = {
    omt: tileUrl
      ? { type: 'vector', url: tileUrl, attribution: ATTRIBUTION }
      : { type: 'vector', tiles: [`${TILE_PROTOCOL}://{z}/{x}/{y}`], minzoom: 0, maxzoom: 14, attribution: ATTRIBUTION },
  };
  for (const id of GAME_SOURCES) sources[id] = { type: 'geojson', data: EMPTY as any };
  return {
    version: 8,
    name: `Tag Quest ${theme}`,
    glyphs: `${FONT_PROTOCOL}://{fontstack}/{range}`,
    sources,
    layers: [...baseLayers(p), ...gameLayers(p, theme)],
  };
}
