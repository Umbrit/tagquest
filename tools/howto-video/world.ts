// The bird's-eye view: the park as a little game board, with the players drawn on top. The map is the app's own
// (same tiles, same engine) in brighter colours, tilted, with trees and houses standing up.
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { LatLng, ZoneShape } from '../../src/engine/types';
import { circleRing } from '../../src/engine/geo';
import { buildStyle, GAME_SOURCES } from '../../src/client/map/style';
import { setupUkTiles } from '../../src/client/map/ukTiles';
import { AVATAR_URL } from '../../src/client/brand/avatars';
import { at, xy } from './sim';
import { clamp, hash, lerp, loadImage, rr } from './lib';
import trees from './trees.json';

export const W = 1080;
export const H = 1920;
export const RUNNER = '#19D3FF';
export const TAGGER = '#FF4F7B';

export interface Cam {
  [k: string]: number;
  /** What the camera looks at, in metres east and north. */
  x: number;
  y: number;
  /** Metres across the picture at that point. */
  span: number;
  pitch: number;
  bearing: number;
  /** Where on the picture that point sits (0 to 1). */
  px: number;
  py: number;
}

export interface Token {
  id: string;
  name: string;
  avatar: string;
  color: string;
  team: 'runner' | 'tagger' | null;
  x: number;
  y: number;
  /** Metres covered so far: drives the running bob. */
  run: number;
  speed: number;
  alpha?: number;
  scale?: number;
  out?: boolean;
  /** A short line in a bubble over their head. */
  say?: string;
  sayAlpha?: number;
  halo?: string;
  noName?: boolean;
}

export interface Trail {
  color: string;
  pts: [number, number][];
}

export interface Fx {
  kind: 'ping' | 'tag' | 'power' | 'ghost' | 'text';
  x: number;
  y: number;
  /** 0 to 1 through its life. */
  k: number;
  color: string;
  text?: string;
  avatar?: string;
  fill?: string;
}

export interface WorldState {
  cam: Cam;
  tokens: Token[];
  trails: Trail[];
  fx: Fx[];
  zone: ZoneShape | null;
  next?: ZoneShape | null;
  nextAlpha?: number;
  nogo?: ZoneShape[];
  safe?: ZoneShape[];
  drops?: { at: LatLng; alpha: number }[];
  /** How dark it is outside the zone (0 to 1). */
  shade?: number;
  zoneFlash?: number;
}

const KY = 111_195;
const REF = at(0, 0);
const MPP0 = 78_271.516964 * Math.cos((REF.lat * Math.PI) / 180);

const GRASS = '#9BDB8E';
const PAL: Record<string, Record<string, unknown>> = {
  land: { 'background-color': '#DCE3EE' },
  wood: { 'fill-color': '#86CC83' },
  green: { 'fill-color': GRASS },
  'green-landuse': { 'fill-color': GRASS },
  park: { 'fill-color': GRASS, 'fill-opacity': 0.75 },
  water: { 'fill-color': '#5DB8F7' },
  waterway: { 'line-color': '#4AA8EC' },
  path: { 'line-color': '#F7E9C4', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 0.9, 16, 3.4, 18, 13.6, 20, 54], 'line-dasharray': null, 'line-opacity': 1 },
  rail: { 'line-color': '#B9C4D6' },
  'road-minor': { 'line-color': '#FFFFFF' },
  'road-minor-casing': { 'line-color': '#C3CEDF' },
};

function boardStyle() {
  const s = buildStyle('day') as any;
  s.layers = s.layers.filter((l: any) => !l.id.startsWith('tq-') && l.type !== 'symbol' && l.id !== 'building' && l.id !== 'building-line' && l.id !== 'rail');
  for (const l of s.layers) {
    for (const [k, v] of Object.entries(PAL[l.id] ?? {})) {
      if (v === null) delete l.paint[k];
      else l.paint[k] = v;
    }
    if (l.id === 'path') l.layout = { 'line-cap': 'round', 'line-join': 'round' };
  }
  // A darker edge round the water, like a drawn shoreline.
  const water = s.layers.findIndex((l: any) => l.id === 'water');
  s.layers.splice(water + 1, 0, { id: 'shore', type: 'line', source: 'omt', 'source-layer': 'water', paint: { 'line-color': '#3F9DE6', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 0.6, 18, 7] } });
  for (const id of GAME_SOURCES) delete s.sources[id];
  s.sources.trees = { type: 'geojson', data: treeFC() };
  s.layers.push(
    { id: 'houses', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 13, paint: { 'fill-extrusion-color': '#F3EFE6', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 7], 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true } },
    { id: 'trees', type: 'fill-extrusion', source: 'trees', paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true } },
  );
  s.light = { anchor: 'viewport', color: '#FFFFFF', intensity: 0.32, position: [1.2, 210, 38] };
  return s;
}

/** Trees: a trunk and three stacked tiers each, low-poly. */
function treeFC() {
  const GREENS = [
    ['#4FAE63', '#5CBC6C', '#74CC7C'],
    ['#3F9F63', '#4CAD6B', '#62BE78'],
    ['#66B954', '#75C660', '#8CD472'],
  ];
  const ring = (x: number, y: number, r: number, n: number, turn: number) => {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const a = turn + (i / n) * Math.PI * 2;
      const p = at(x + Math.cos(a) * r, y + Math.sin(a) * r);
      pts.push([p.lng, p.lat]);
    }
    return pts;
  };
  const features: any[] = [];
  const add = (coords: any, c: string, b: number, h: number) => features.push({ type: 'Feature', properties: { c, b, h }, geometry: { type: 'Polygon', coordinates: [coords] } });
  (trees as [number, number, number, number][]).forEach(([x, y, r, k], i) => {
    const turn = hash(i) * 3;
    const tall = 1.05 + hash(i + 0.5) * 0.5;
    const g = GREENS[k];
    add(ring(x, y, 0.7, 6, turn), '#8A6B4A', 0, r * 0.6);
    add(ring(x, y, r, 8, turn), g[0], r * 0.45, r * 1.15 * tall);
    add(ring(x, y, r * 0.74, 8, turn + 0.4), g[1], r * 1.15 * tall, r * 1.75 * tall);
    add(ring(x, y, r * 0.42, 7, turn + 0.8), g[2], r * 1.75 * tall, r * 2.2 * tall);
  });
  return { type: 'FeatureCollection', features };
}

const art = new Map<string, HTMLImageElement>();
const badges = new Map<string, HTMLCanvasElement>();

/** A player's badge, drawn like the pins on the app's map, large enough for the big screen. */
export function badge(avatar: string, color: string, ring: string, D = 132): HTMLCanvasElement {
  const key = `${avatar}|${color}|${ring}|${D}`;
  let c = badges.get(key);
  if (c) return c;
  const pad = 10;
  const point = D * 0.24;
  c = document.createElement('canvas');
  c.width = D + pad * 2;
  c.height = D + point + pad * 2;
  const g = c.getContext('2d')!;
  const cx = c.width / 2;
  const cy = pad + D / 2;
  const R = D / 2;
  const phi = Math.acos(R / (R + point));
  const body = new Path2D();
  body.moveTo(cx, cy + R + point);
  body.arc(cx, cy, R, Math.PI / 2 + phi, Math.PI / 2 - phi);
  body.closePath();
  g.fillStyle = ring;
  g.fill(body);
  g.lineWidth = D * 0.03;
  g.strokeStyle = 'rgba(7,18,51,.92)';
  g.lineJoin = 'round';
  g.stroke(body);
  const r = R * 0.83;
  const disc = new Path2D();
  disc.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill(disc);
  const gloss = g.createRadialGradient(cx - r * 0.32, cy - r * 0.48, 0, cx - r * 0.32, cy - r * 0.48, r * 1.16);
  gloss.addColorStop(0, 'rgba(255,255,255,.42)');
  gloss.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gloss;
  g.fill(disc);
  const img = art.get(avatar);
  if (img) {
    g.save();
    g.clip(disc);
    g.drawImage(img, cx - r, cy - r, r * 2, r * 2);
    g.restore();
  }
  g.lineWidth = D * 0.034;
  g.strokeStyle = 'rgba(7,18,51,.92)';
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.stroke();
  badges.set(key, c);
  return c;
}

export class World {
  map!: maplibregl.Map;
  private ctx!: CanvasRenderingContext2D;

  async init(el: HTMLElement, canvas: HTMLCanvasElement) {
    canvas.width = W;
    canvas.height = H;
    this.ctx = canvas.getContext('2d')!;
    await Promise.all(Object.entries(AVATAR_URL).map(async ([id, url]) => art.set(id, await loadImage(url))));
    setupUkTiles();
    this.map = new maplibregl.Map({ container: el, style: boardStyle(), center: [REF.lng, REF.lat], zoom: 15, attributionControl: false, interactive: false, fadeDuration: 0, maxPitch: 75, pixelRatio: 1, canvasContextAttributes: { antialias: true, preserveDrawingBuffer: true } });
    this.map.on('error', (e) => console.warn('world map', e.error?.message));
    await new Promise<void>((ok) => this.map.once('load', () => ok()));
  }

  private cam!: Cam;
  look(c: Cam) {
    this.cam = c;
    const zoom = Math.log2((MPP0 * W) / c.span);
    const p = at(c.x, c.y);
    // Padding moves the point the camera looks at away from the middle of the picture.
    const dx = (c.px - 0.5) * W * 2;
    const dy = (c.py - 0.5) * H * 2;
    this.map.jumpTo({ center: [p.lng, p.lat], zoom, pitch: c.pitch, bearing: c.bearing, padding: { left: Math.max(0, dx), right: Math.max(0, -dx), top: Math.max(0, dy), bottom: Math.max(0, -dy) } });
  }

  ready(): boolean {
    return this.map.loaded() && this.map.areTilesLoaded();
  }

  /** How far in front of the camera a spot is: 1 where it looks, 0 level with it, less behind it. */
  private ahead(x: number, y: number): number {
    const c = this.cam;
    const b = (c.bearing * Math.PI) / 180;
    const far = 1.5 * H * (c.span / W); // the camera's distance from the spot it looks at, in metres
    return 1 + (((x - c.x) * Math.sin(b) + (y - c.y) * Math.cos(b)) * Math.sin((c.pitch * Math.PI) / 180)) / far;
  }

  xy(x: number, y: number): { x: number; y: number } {
    const p = at(x, y);
    return this.map.project([p.lng, p.lat]);
  }

  private ringPath(z: ZoneShape): Path2D | null {
    const ll = z.kind === 'circle' ? circleRing(z.c, z.r, 160) : z.kind === 'poly' ? z.pts.map((p) => [p.lng, p.lat]) : null;
    if (!ll) return null;
    // What lies behind the camera can't be put on the picture, so the shape is cut off just in front of it.
    const pts = ll.map(([lng, lat]) => xy({ lat, lng }));
    const ahead = ([x, y]: [number, number]) => this.ahead(x, y) - 0.12;
    const kept: [number, number][] = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const [a, b] = [ahead(p), ahead(q)];
      if (a >= 0) kept.push(p);
      if (a >= 0 !== b >= 0) kept.push([lerp(p[0], q[0], a / (a - b)), lerp(p[1], q[1], a / (a - b))]);
    });
    if (kept.length < 3) return null;
    const path = new Path2D();
    kept.forEach(([x, y], i) => {
      const p = this.xy(x, y);
      if (i) path.lineTo(p.x, p.y);
      else path.moveTo(p.x, p.y);
    });
    path.closePath();
    return path;
  }

  /** Draws everything that moves. The map itself has already been drawn by look() and redraw(). */
  draw(s: WorldState, t: number) {
    const g = this.ctx;
    g.clearRect(0, 0, W, H);
    // ---------- zone ----------
    const zone = s.zone && s.zone.kind !== 'none' ? this.ringPath(s.zone) : null;
    if (zone) {
      const mask = new Path2D();
      mask.rect(-50, -50, W + 100, H + 100);
      mask.addPath(zone);
      g.fillStyle = `rgba(6,16,52,${0.58 * (s.shade ?? 1)})`;
      g.fill(mask, 'evenodd');
      g.lineJoin = 'round';
      for (const [w, a] of [
        [26, 0.16],
        [15, 0.28],
      ] as const) {
        g.lineWidth = w;
        g.strokeStyle = `rgba(47,107,255,${a})`;
        g.stroke(zone);
      }
      g.lineWidth = 7;
      g.strokeStyle = '#FFFFFF';
      g.stroke(zone);
      g.lineWidth = 4.5;
      g.strokeStyle = '#2F6BFF';
      g.stroke(zone);
      if (s.zoneFlash) {
        g.lineWidth = 7 + 26 * s.zoneFlash;
        g.strokeStyle = `rgba(255,176,32,${0.75 * s.zoneFlash})`;
        g.stroke(zone);
      }
    }
    if (s.next && (s.nextAlpha ?? 1) > 0) {
      const p = this.ringPath(s.next);
      if (p) {
        g.save();
        g.globalAlpha = s.nextAlpha ?? 1;
        g.setLineDash([24, 17]);
        g.lineDashOffset = -t * 26;
        g.lineWidth = 9;
        g.strokeStyle = 'rgba(7,18,51,.55)';
        g.stroke(p);
        g.lineWidth = 5.5;
        g.strokeStyle = '#FFB020';
        g.stroke(p);
        g.restore();
      }
    }
    for (const z of s.nogo ?? []) this.area(z, '#FF5468', 'NO-GO', true);
    for (const z of s.safe ?? []) this.area(z, '#12B981', 'SAFE', false);
    for (const d of s.drops ?? []) {
      const p = this.map.project([d.at.lng, d.at.lat]);
      this.star(p.x, p.y, t, d.alpha);
    }
    // ---------- trails ----------
    for (const tr of s.trails) {
      const n = tr.pts.length;
      if (n < 2) continue;
      const pts = tr.pts.map(([x, y]) => this.xy(x, y));
      g.lineCap = 'round';
      for (let i = 1; i < n; i++) {
        const a = i / n;
        g.globalAlpha = a * 0.85;
        g.lineWidth = 3 + 7 * a;
        g.strokeStyle = tr.color;
        g.beginPath();
        g.moveTo(pts[i - 1].x, pts[i - 1].y);
        g.lineTo(pts[i].x, pts[i].y);
        g.stroke();
      }
      g.globalAlpha = 1;
    }
    for (const f of s.fx) if (f.kind === 'ping' || f.kind === 'ghost') this.effect(f);
    // ---------- players, back to front ----------
    const toks = s.tokens.filter((k) => this.ahead(k.x, k.y) > 0.3).map((k) => ({ k, p: this.xy(k.x, k.y) })).sort((a, b) => a.p.y - b.p.y);
    for (const { k, p } of toks) this.token(k, p.x, p.y, t);
    this.names(toks);
    for (const { k, p } of toks) if (k.say && (k.sayAlpha ?? 1) > 0) this.bubble(k, p.x, p.y);
    for (const f of s.fx) if (f.kind !== 'ping' && f.kind !== 'ghost') this.effect(f);
  }

  private depth(y: number) {
    // Close-ups get bigger badges.
    return lerp(0.82, 1.14, clamp((y - 250) / 1300)) * (1 + 0.45 * clamp((72 - this.cam.span) / 22, 0, 1.6));
  }

  private area(z: ZoneShape, color: string, label: string, dashed: boolean) {
    const g = this.ctx;
    const p = this.ringPath(z);
    if (!p || z.kind !== 'circle') return;
    const named = this.ahead(...xy(z.c)) > 0.3;
    g.save();
    g.globalAlpha = 0.34;
    g.fillStyle = color;
    g.fill(p);
    g.globalAlpha = 1;
    if (dashed) g.setLineDash([20, 12]);
    g.lineWidth = 6;
    g.strokeStyle = color;
    g.stroke(p);
    g.restore();
    if (!named) return;
    const c = this.map.project([z.c.lng, z.c.lat]);
    g.font = '800 25px "Inter Variable", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 7;
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(255,255,255,.92)';
    g.strokeText(label, c.x, c.y);
    g.fillStyle = color === '#12B981' ? '#067A54' : '#D61F3C';
    g.fillText(label, c.x, c.y);
  }

  private star(x: number, y: number, t: number, alpha: number) {
    const g = this.ctx;
    const s = this.depth(y);
    const bob = Math.sin(t * 3.4) * 5;
    g.save();
    g.globalAlpha = alpha;
    g.translate(x, y);
    const pulse = (t * 0.7) % 1;
    g.strokeStyle = `rgba(255,176,32,${1 - pulse})`;
    g.lineWidth = 5;
    g.beginPath();
    g.ellipse(0, 0, (26 + 46 * pulse) * s, (26 + 46 * pulse) * s * 0.62, 0, 0, 7);
    g.stroke();
    g.fillStyle = 'rgba(7,18,51,.28)';
    g.beginPath();
    g.ellipse(0, 3, 26 * s, 11 * s, 0, 0, 7);
    g.fill();
    g.translate(0, -44 * s + bob);
    g.rotate(Math.sin(t * 1.8) * 0.12);
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = (i % 2 ? 16 : 36) * s;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.lineJoin = 'round';
    g.lineWidth = 11 * s;
    g.strokeStyle = '#FFFFFF';
    g.stroke();
    g.lineWidth = 5 * s;
    g.strokeStyle = '#E08600';
    g.stroke();
    g.fillStyle = '#FFB020';
    g.fill();
    g.restore();
  }

  private token(k: Token, x: number, y: number, t: number) {
    const g = this.ctx;
    const s = this.depth(y) * (k.scale ?? 1);
    const alpha = k.alpha ?? 1;
    if (alpha <= 0 || s <= 0) return;
    const moving = clamp(k.speed / 1.4);
    const step = Math.abs(Math.sin((k.run / 1.5) * Math.PI));
    const lift = step * 11 * moving;
    const lean = Math.sin((k.run / 1.5) * Math.PI) * 0.07 * moving + Math.sin(t * 2 + k.x) * 0.012 * (1 - moving);
    const ring = k.out ? '#9AA8BF' : k.team === 'tagger' ? TAGGER : k.team === 'runner' ? RUNNER : '#FFFFFF';
    g.save();
    g.globalAlpha = alpha * (k.out ? 0.62 : 1);
    g.translate(x, y);
    if (k.halo) {
      const p = (t * 1.1) % 1;
      g.strokeStyle = k.halo;
      g.globalAlpha = alpha * (1 - p) * 0.9;
      g.lineWidth = 7;
      g.beginPath();
      g.ellipse(0, 0, (24 + 60 * p) * s, (24 + 60 * p) * s * 0.62, 0, 0, 7);
      g.stroke();
      g.globalAlpha = alpha;
    }
    g.fillStyle = 'rgba(7,18,51,.34)';
    g.beginPath();
    g.ellipse(0, 2, (25 - lift * 0.5) * s, (11 - lift * 0.2) * s, 0, 0, 7);
    g.fill();
    g.translate(0, -lift * s);
    g.rotate(lean);
    const b = badge(k.avatar, k.color, ring);
    const w = 122 * s;
    const h = (w * b.height) / b.width;
    if (k.out) g.filter = 'grayscale(0.85)';
    g.drawImage(b, -w / 2, -h + (10 / b.height) * h, w, h);
    g.filter = 'none';
    g.restore();
  }

  /** Names under the badges, the nearest player first; one that would cover another name slides down a little. */
  private names(toks: { k: Token; p: { x: number; y: number } }[]) {
    const g = this.ctx;
    const taken: [number, number, number, number][] = [];
    for (const { k, p } of [...toks].reverse()) {
      const s = this.depth(p.y) * (k.scale ?? 1);
      const alpha = k.alpha ?? 1;
      if (k.noName || alpha <= 0 || s < 0.5) continue;
      g.save();
      g.font = `800 ${Math.round(28 * s)}px "Inter Variable", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const w = g.measureText(k.name).width + 24 * s;
      const h = 37 * s;
      const hits = (y: number) => taken.some(([ax, ay, aw, ah]) => Math.abs(ax - p.x) < (aw + w) / 2 && Math.abs(ay - y) < (ah + h) / 2);
      let y = p.y + 28 * s;
      if (hits(y)) y += h * 0.98;
      if (hits(y)) {
        g.restore();
        continue;
      }
      taken.push([p.x, y, w, h]);
      g.globalAlpha = alpha * (k.out ? 0.75 : 1);
      rr(g, p.x - w / 2, y - h / 2, w, h, h / 2);
      g.fillStyle = k.out ? 'rgba(60,72,104,.92)' : 'rgba(7,18,51,.9)';
      g.fill();
      g.fillStyle = k.out ? '#C6D0E6' : k.team === 'tagger' ? '#FF9DB6' : k.team === 'runner' ? '#A4EEFF' : '#FFFFFF';
      g.fillText(k.name, p.x, y + 1.5 * s);
      g.restore();
    }
  }

  private bubble(k: Token, x: number, y: number) {
    const g = this.ctx;
    const s = this.depth(y);
    const a = clamp(k.sayAlpha ?? 1);
    g.save();
    g.translate(x, y - 164 * s);
    g.scale(lerp(0.7, 1, a), lerp(0.7, 1, a));
    g.globalAlpha = a;
    g.font = '800 34px "Inter Variable", sans-serif';
    const w = g.measureText(k.say!).width + 48;
    rr(g, -w / 2, -68, w, 64, 30);
    g.fillStyle = '#FFFFFF';
    g.fill();
    g.beginPath();
    g.moveTo(-13, -6);
    g.lineTo(13, -6);
    g.lineTo(0, 14);
    g.closePath();
    g.fill();
    g.fillStyle = '#0B1F5C';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(k.say!, 0, -35);
    g.restore();
  }

  private effect(f: Fx) {
    const g = this.ctx;
    const p = this.xy(f.x, f.y);
    const s = this.depth(p.y);
    g.save();
    if (f.kind === 'ping') {
      for (const [lag, w] of [
        [0, 9],
        [0.16, 6],
        [0.32, 4],
      ] as const) {
        const k = clamp((f.k - lag) / (1 - lag));
        if (k <= 0 || k >= 1) continue;
        g.globalAlpha = 1 - k;
        g.strokeStyle = f.color;
        g.lineWidth = w;
        g.beginPath();
        g.ellipse(p.x, p.y, (20 + 170 * k) * s, (20 + 170 * k) * s * 0.66, 0, 0, 7);
        g.stroke();
      }
    } else if (f.kind === 'ghost') {
      // Where a runner was when the ping landed: a ring that stays behind.
      g.globalAlpha = clamp(f.k);
      g.setLineDash([13, 9]);
      g.lineWidth = 5;
      g.strokeStyle = f.color;
      g.fillStyle = 'rgba(25,211,255,.22)';
      g.beginPath();
      g.ellipse(p.x, p.y, 74 * s, 50 * s, 0, 0, 7);
      g.fill();
      g.stroke();
      if (f.avatar) {
        g.globalAlpha = clamp(f.k) * 0.72;
        const img = art.get(f.avatar)!;
        g.drawImage(img, p.x - 36 * s, p.y - 40 * s, 72 * s, 72 * s);
      }
      if (f.text) {
        g.globalAlpha = clamp(f.k);
        g.setLineDash([]);
        g.font = '800 25px "Inter Variable", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 7;
        g.lineJoin = 'round';
        g.strokeStyle = 'rgba(7,18,51,.85)';
        g.strokeText(f.text, p.x, p.y + 74 * s);
        g.fillStyle = '#BDEFFF';
        g.fillText(f.text, p.x, p.y + 74 * s);
      }
    } else if (f.kind === 'tag' || f.kind === 'power') {
      const k = f.k;
      g.translate(p.x, p.y - 60 * s);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + 0.2;
        const r0 = lerp(30, 120, Math.pow(k, 0.5));
        const r1 = lerp(60, 175, Math.pow(k, 0.5));
        g.globalAlpha = 1 - k;
        g.strokeStyle = i % 2 ? '#FFFFFF' : f.color;
        g.lineCap = 'round';
        g.lineWidth = 11 * (1 - k) + 2;
        g.beginPath();
        g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        g.stroke();
      }
      if (f.text) {
        g.globalAlpha = k > 0.75 ? (1 - k) * 4 : 1;
        const z = k < 0.12 ? lerp(0.4, 1.15, k / 0.12) : k < 0.2 ? lerp(1.15, 1, (k - 0.12) / 0.08) : 1;
        g.translate(0, -105 * s - 30 * k);
        g.scale(z, z);
        g.rotate(-0.06);
        g.font = '900 62px "Unbounded Variable", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        g.lineWidth = 18;
        g.strokeStyle = '#071233';
        g.strokeText(f.text, 0, 0);
        g.fillStyle = f.color;
        g.fillText(f.text, 0, 0);
      }
    }
    g.restore();
  }
}

export const distanceM = (a: LatLng, b: LatLng) => Math.hypot((a.lat - b.lat) * KY, (a.lng - b.lng) * 69_330);
