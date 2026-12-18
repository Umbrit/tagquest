// The recap video: a short vertical clip (1080×1920, for TikTok, Reels and Shorts) of the round played back on the
// map, made on the phone from the replay. Intro card → the chase (routes grow, pins move, tags burst) → the result.
// Encoded to MP4 with WebCodecs (mediabunny, loaded only when a video is made); browsers without it record the
// canvas in real time with MediaRecorder instead.
import type { Replay, ZoneShape } from '../../engine/types';
import { modeName } from '../../engine/settings';
import { avatarId } from '../../engine/words';
import { ringOf } from '../map/geojson';
import { AVATAR_URL } from '../brand/avatars';
import { LOGO_SIZE, LOGO_URL, fmtClock } from './kit';

export const VIDEO_W = 1080;
export const VIDEO_H = 1920;
export const FPS = 30;
export const INTRO_S = 1.6;
export const OUTRO_S = 3.6;

const RUNNER = '#19D3FF';
const TAGGER = '#FF4F7B';
const AMBER = '#FFB020';
const SITE = 'umbrit.github.io/tagquest';

export interface RecapInput {
  replay: Replay;
  /** "Runners win!" and why ("Time's up."). */
  title: string;
  reason: string;
  winTeam: 'runner' | 'tagger' | null;
  /** The top of the standings, best first. */
  top: { name: string; emoji: string; color: string; points: number; team: 'runner' | 'tagger' }[];
  /** Draw the real map under the routes (off: the brand background only, for players who don't want to show where they played). */
  map: boolean;
}

export interface RecapVideo {
  blob: Blob;
  mime: string;
  ext: 'mp4' | 'webm';
}

/** How long the chase part lasts in the video: longer rounds get a little more time, 7–11 s. */
export function chaseSeconds(roundSec: number): number {
  return Math.min(11, Math.max(7, 6 + roundSec / 240));
}

/** The video's timeline: where each part starts, and the round time (seconds) shown at a video time. */
export function timeline(r: Replay) {
  const total = Math.max(1, Math.round((r.end - r.start) / 1000));
  const chase = chaseSeconds(total);
  const length = INTRO_S + chase + OUTRO_S;
  const frames = Math.round(length * FPS);
  /** Round seconds at video second v. */
  const gameAt = (v: number) => Math.min(total, Math.max(0, ((v - INTRO_S) / chase) * total));
  /** Video second when round second g happens. */
  const videoAt = (g: number) => INTRO_S + (Math.min(total, Math.max(0, g)) / total) * chase;
  return { total, chase, length, frames, gameAt, videoAt };
}

type XY = [number, number];
type Project = (lat: number, lng: number) => XY;

/** The part of the frame the routes are fitted into (top: the clock; bottom: tag captions). */
const FIT = { top: 440, bottom: 600, side: 110 };

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function everyPoint(r: Replay): XY[] {
  const out: XY[] = [];
  for (const p of r.players) for (const x of p.pts) out.push([x[2], x[1]]);
  for (const t of r.tags) out.push([t.lng, t.lat]);
  for (const z of r.zones) for (const c of ringOf(z.shape) ?? []) out.push(c);
  return out;
}

function boundsOfPoints(pts: XY[]): [XY, XY] | null {
  if (!pts.length) return null;
  let w = 180,
    s = 90,
    e = -180,
    n = -90;
  for (const [x, y] of pts) {
    w = Math.min(w, x);
    e = Math.max(e, x);
    s = Math.min(s, y);
    n = Math.max(n, y);
  }
  // A tiny area (everyone stood still) still gets ~150 m of map around it.
  const minSpan = 0.0015;
  if (e - w < minSpan) {
    const c = (e + w) / 2;
    w = c - minSpan / 2;
    e = c + minSpan / 2;
  }
  if (n - s < minSpan) {
    const c = (n + s) / 2;
    s = c - minSpan / 2;
    n = c + minSpan / 2;
  }
  return [
    [w, s],
    [e, n],
  ];
}

/** A flat projection that fits the bounds into the frame (used without the map, or when the map can't load). */
export function flatProjection(b: [XY, XY]): Project {
  const k = Math.cos((((b[0][1] + b[1][1]) / 2) * Math.PI) / 180);
  const bw = VIDEO_W - FIT.side * 2,
    bh = VIDEO_H - FIT.top - FIT.bottom;
  const sx = (b[1][0] - b[0][0]) * k,
    sy = b[1][1] - b[0][1];
  const s = Math.min(bw / sx, bh / sy);
  const ox = FIT.side + (bw - sx * s) / 2,
    oy = FIT.top + (bh - sy * s) / 2;
  return (lat, lng) => [ox + (lng - b[0][0]) * k * s, oy + (b[1][1] - lat) * s];
}

/** The real map (night style) as a still picture, plus how to put a place on it. Null if it can't load in time. */
async function mapBackground(b: [XY, XY]): Promise<{ img: CanvasImageSource; project: Project; dispose: () => void } | null> {
  const [{ default: maplibregl }, { buildStyle }, { tileUrlOverride }] = await Promise.all([import('maplibre-gl'), import('../map/style'), import('../config')]);
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:0;top:0;width:${VIDEO_W}px;height:${VIDEO_H}px;opacity:0;pointer-events:none;z-index:-1;`;
  document.body.appendChild(host);
  let map: InstanceType<typeof maplibregl.Map> | null = null;
  const dispose = () => {
    try {
      map?.remove();
    } catch {}
    host.remove();
  };
  try {
    map = new maplibregl.Map({
      container: host,
      style: buildStyle('night', tileUrlOverride() ?? undefined),
      bounds: b as any,
      fitBoundsOptions: { padding: { top: FIT.top, bottom: FIT.bottom, left: FIT.side, right: FIT.side }, maxZoom: 17.5 },
      interactive: false,
      attributionControl: false,
      pixelRatio: 1,
      fadeDuration: 0,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    } as any);
    const m = map;
    const ok = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(m.loaded()), 12000);
      m.once('idle', () => {
        clearTimeout(timer);
        resolve(true);
      });
      m.once('error', () => {});
    });
    if (!ok) {
      dispose();
      return null;
    }
    const still = document.createElement('canvas');
    still.width = VIDEO_W;
    still.height = VIDEO_H;
    const ctx = still.getContext('2d')!;
    ctx.drawImage(m.getCanvas(), 0, 0, VIDEO_W, VIDEO_H);
    // A blank (all transparent) grab means the browser wouldn't hand over the map's pixels.
    const probe = ctx.getImageData(VIDEO_W / 2, VIDEO_H / 2, 1, 1).data;
    if (probe[3] === 0) {
      dispose();
      return null;
    }
    const sx = VIDEO_W / m.getCanvas().clientWidth || 1;
    const project: Project = (lat, lng) => {
      const p = m.project([lng, lat]);
      return [p.x * sx, p.y * sx];
    };
    // The caller projects every point, then calls dispose().
    return { img: still, project, dispose };
  } catch {
    dispose();
    return null;
  }
}

export interface Prepared {
  input: RecapInput;
  tl: ReturnType<typeof timeline>;
  bg: CanvasImageSource | null;
  hasMap: boolean;
  players: { name: string; color: string; team: 'runner' | 'tagger'; pin: HTMLCanvasElement; pts: [number, XY][]; caughtAt: number | null }[];
  tags: { v: number; g: number; at: XY; text: string }[];
  zones: { g: number; ring: XY[] | null }[];
  crest: HTMLImageElement | null;
  avatars: Map<string, HTMLImageElement>;
  date: string;
}

const display = '"Unbounded Variable", "Arial Black", sans-serif';
const body = '"Inter Variable", system-ui, sans-serif';

function teamOf(p: { team: string; agent?: boolean }): 'runner' | 'tagger' {
  return p.team === 'tagger' || p.agent ? 'tagger' : 'runner';
}

function makePin(img: HTMLImageElement | undefined, fill: string, ring: string): HTMLCanvasElement {
  const R = 34,
    size = (R + 10) * 2;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const m = size / 2;
  g.shadowColor = 'rgba(0,0,0,0.55)';
  g.shadowBlur = 10;
  g.beginPath();
  g.arc(m, m, R + 5, 0, Math.PI * 2);
  g.fillStyle = ring;
  g.fill();
  g.shadowBlur = 0;
  g.beginPath();
  g.arc(m, m, R, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
  if (img) {
    g.save();
    g.clip();
    g.drawImage(img, m - R, m - R, R * 2, R * 2);
    g.restore();
  }
  return c;
}

async function prepare(input: RecapInput): Promise<Prepared> {
  const r = input.replay;
  const tl = timeline(r);
  try {
    await Promise.all([document.fonts.load(`800 80px ${display}`), document.fonts.load(`600 40px ${body}`), document.fonts.load(`800 40px ${body}`)]);
  } catch {}
  const urls = new Set([...r.players.map((p) => p.emoji), ...input.top.map((p) => p.emoji)]);
  const avatars = new Map<string, HTMLImageElement>();
  const [crest] = await Promise.all([
    loadImage(LOGO_URL.crest).catch(() => null),
    ...[...urls].map((e) =>
      loadImage(AVATAR_URL[avatarId(e)])
        .then((img) => void avatars.set(e, img))
        .catch(() => {}),
    ),
  ]);

  const b = boundsOfPoints(everyPoint(r)) ?? [
    [-0.13, 51.5],
    [-0.12, 51.51],
  ];
  const fromMap = input.map ? await mapBackground(b).catch(() => null) : null;
  const project = fromMap?.project ?? flatProjection(b);

  const byId = new Map(r.players.map((p) => [p.pid, p]));
  const players = r.players.map((p) => {
    const team = teamOf(p);
    const caught = r.tags.find((x) => x.pid === p.pid);
    return {
      name: p.name,
      color: p.color,
      team,
      pin: makePin(avatars.get(p.emoji), p.color, team === 'tagger' ? TAGGER : RUNNER),
      pts: p.pts.map((x) => [x[0], project(x[1], x[2])] as [number, XY]),
      caughtAt: caught ? caught.t : null,
    };
  });
  const tags = r.tags.map((x) => {
    const who = byId.get(x.pid)?.name ?? 'Someone';
    const by = x.by ? byId.get(x.by)?.name : undefined;
    return { v: tl.videoAt(x.t), g: x.t, at: project(x.lat, x.lng), text: by ? `${by} tagged ${who}` : `${who} is out` };
  });
  const zones = r.zones.map((z) => ({ g: z.t, ring: shapeRing(z.shape, project) }));
  fromMap?.dispose();
  const date = new Date(r.end).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return { input, tl, bg: fromMap?.img ?? null, hasMap: !!fromMap, players, tags, zones, crest, avatars, date };
}

function shapeRing(shape: ZoneShape, project: Project): XY[] | null {
  const ring = ringOf(shape);
  return ring ? ring.map(([lng, lat]) => project(lat, lng)) : null;
}

/** Where a route is at round second g (between its two nearest points), or null before its first point. */
export function routeAt<T extends [number, XY]>(pts: T[], g: number): XY | null {
  if (!pts.length || g < pts[0][0]) return null;
  let i = 0;
  while (i + 1 < pts.length && pts[i + 1][0] <= g) i++;
  const a = pts[i],
    b2 = pts[i + 1];
  if (!b2) return a[1];
  const k = b2[0] === a[0] ? 0 : (g - a[0]) / (b2[0] - a[0]);
  return [a[1][0] + (b2[1][0] - a[1][0]) * k, a[1][1] + (b2[1][1] - a[1][1]) * k];
}

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rr: number) {
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, font: (s: number) => string, size: number, max: number, min = 30) {
  ctx.font = font(size);
  while (ctx.measureText(text).width > max && size > min) {
    size -= 4;
    ctx.font = font(size);
  }
  return size;
}

function drawBackground(ctx: CanvasRenderingContext2D, p: Prepared) {
  if (p.bg) {
    ctx.drawImage(p.bg, 0, 0, VIDEO_W, VIDEO_H);
    return;
  }
  const g = ctx.createLinearGradient(0, 0, VIDEO_W, VIDEO_H);
  g.addColorStop(0, '#071233');
  g.addColorStop(0.6, '#0B1F5C');
  g.addColorStop(1, '#173FB8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VIDEO_W, VIDEO_H);
  ctx.strokeStyle = 'rgba(143,227,255,0.07)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= VIDEO_W; x += 90) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, VIDEO_H);
    ctx.stroke();
  }
  for (let y = 0; y <= VIDEO_H; y += 90) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(VIDEO_W, y);
    ctx.stroke();
  }
}

function drawChase(ctx: CanvasRenderingContext2D, p: Prepared, v: number) {
  const r = p.input.replay;
  const g = p.tl.gameAt(v);
  const out = r.mode === 'classic' || r.mode === 'surge';

  // The zone as it was: dim outside, bright edge.
  const zone = [...p.zones].reverse().find((z) => z.g <= g) ?? p.zones[0];
  if (zone?.ring) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, VIDEO_W, VIDEO_H);
    zone.ring.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = 'rgba(4,9,30,0.45)';
    ctx.fill('evenodd');
    ctx.beginPath();
    zone.ring.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.strokeStyle = 'rgba(120,170,255,0.95)';
    ctx.lineWidth = 6;
    ctx.setLineDash([22, 14]);
    ctx.stroke();
    ctx.restore();
  }

  // Routes so far.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const pl of p.players) {
    const now = routeAt(pl.pts, g);
    if (!now) continue;
    const col = pl.team === 'tagger' ? TAGGER : RUNNER;
    ctx.save();
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.85;
    ctx.shadowColor = col;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 8;
    ctx.beginPath();
    let first = true;
    for (const [t, xy] of pl.pts) {
      if (t > g) break;
      if (first) ctx.moveTo(xy[0], xy[1]);
      else ctx.lineTo(xy[0], xy[1]);
      first = false;
    }
    ctx.lineTo(now[0], now[1]);
    ctx.stroke();
    ctx.restore();
  }

  // Tag marks that stay, and the burst when a tag happens.
  for (const t of p.tags) {
    if (v < t.v) continue;
    const age = v - t.v;
    if (age < 1.3) {
      const k = ease(age / 1.3);
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = AMBER;
      ctx.lineWidth = 10 * (1 - k) + 2;
      ctx.beginPath();
      ctx.arc(t.at[0], t.at[1], 30 + 190 * k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(t.at[0], t.at[1], 20 + 110 * k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.fillStyle = AMBER;
    ctx.strokeStyle = '#071233';
    ctx.lineWidth = 5;
    const s = 16;
    ctx.translate(t.at[0], t.at[1]);
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.rect(-s, -s, s * 2, s * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Everyone's pin, runners on top of taggers so a chase reads clearly.
  const order = [...p.players].sort((a, b) => (a.team === b.team ? 0 : a.team === 'tagger' ? -1 : 1));
  for (const pl of order) {
    const at = routeAt(pl.pts, g);
    if (!at) continue;
    const caught = pl.caughtAt != null && g >= pl.caughtAt;
    if (caught && out) continue;
    const s = pl.pin.width;
    ctx.save();
    if (caught && r.mode === 'infection') {
      ctx.beginPath();
      ctx.arc(at[0], at[1], s / 2 - 3, 0, Math.PI * 2);
      ctx.fillStyle = TAGGER;
      ctx.fill();
    }
    ctx.drawImage(pl.pin, at[0] - s / 2, at[1] - s / 2);
    ctx.restore();
  }
}

function drawHud(ctx: CanvasRenderingContext2D, p: Prepared, v: number) {
  const r = p.input.replay;
  const g = p.tl.gameAt(v);
  // Shade behind the top and bottom text.
  const top = ctx.createLinearGradient(0, 0, 0, 470);
  top.addColorStop(0, 'rgba(7,18,51,0.92)');
  top.addColorStop(1, 'rgba(7,18,51,0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, VIDEO_W, 470);
  const bot = ctx.createLinearGradient(0, VIDEO_H - 520, 0, VIDEO_H);
  bot.addColorStop(0, 'rgba(7,18,51,0)');
  bot.addColorStop(1, 'rgba(7,18,51,0.94)');
  ctx.fillStyle = bot;
  ctx.fillRect(0, VIDEO_H - 520, VIDEO_W, 520);

  if (p.crest) {
    const w = 210;
    ctx.drawImage(p.crest, 60, 64, w, Math.round((w * LOGO_SIZE.crest.h) / LOGO_SIZE.crest.w));
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(234,241,255,0.85)';
  ctx.font = `700 34px ${body}`;
  ctx.fillText(`ROUND ${r.round} · ${modeName(r.mode).toUpperCase()}`, VIDEO_W - 64, 112);
  ctx.fillStyle = 'rgba(234,241,255,0.6)';
  ctx.font = `600 30px ${body}`;
  ctx.fillText(p.date, VIDEO_W - 64, 156);

  // The round clock.
  const head = g < r.headSec;
  ctx.fillStyle = head ? AMBER : '#FFFFFF';
  ctx.font = `800 30px ${body}`;
  ctx.fillText(head ? 'HEAD START' : 'HUNT', VIDEO_W - 64, 250);
  ctx.font = `800 92px ${display}`;
  ctx.fillText(fmtClock((head ? r.headSec - g : g - r.headSec) * 1000), VIDEO_W - 64, 350);
  ctx.textAlign = 'left';

  // Who's still in.
  const out = r.mode === 'classic' || r.mode === 'surge';
  let runners = 0,
    taggers = 0;
  for (const pl of p.players) {
    const caught = pl.caughtAt != null && g >= pl.caughtAt;
    if (pl.team === 'tagger' || (caught && r.mode === 'infection')) taggers++;
    else if (!(caught && out)) runners++;
  }
  const undercover = r.mode === 'undercover';
  chip(ctx, 64, 296, undercover ? `${runners} CREW` : `${runners} RUNNER${runners === 1 ? '' : 'S'}`, RUNNER);
  chip(ctx, 64, 364, undercover ? `${taggers} AGENT${taggers === 1 ? '' : 'S'}` : `${taggers} TAGGER${taggers === 1 ? '' : 'S'}`, TAGGER);

  // The newest tag as a caption.
  const recent = [...p.tags].reverse().find((t) => v >= t.v && v - t.v < 1.8);
  if (recent) {
    const age = v - recent.v;
    const a = Math.min(1, age / 0.15, (1.8 - age) / 0.25);
    ctx.save();
    ctx.globalAlpha = Math.max(0, a);
    const y = VIDEO_H - 420 + (1 - ease(age / 0.3)) * 40;
    ctx.font = `800 54px ${display}`;
    const label = 'TAGGED!';
    const size = fitText(ctx, recent.text, (s) => `800 ${s}px ${body}`, 46, VIDEO_W - 200, 28);
    ctx.font = `800 54px ${display}`;
    const w = Math.max(ctx.measureText(label).width, (() => ((ctx.font = `800 ${size}px ${body}`), ctx.measureText(recent.text).width))()) + 100;
    roundRect(ctx, (VIDEO_W - w) / 2, y - 70, w, 170, 36);
    ctx.fillStyle = 'rgba(7,18,51,0.88)';
    ctx.fill();
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = AMBER;
    ctx.font = `800 54px ${display}`;
    ctx.fillText(label, VIDEO_W / 2, y);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${size}px ${body}`;
    ctx.fillText(recent.text, VIDEO_W / 2, y + 66);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  footer(ctx, p);
}

function chip(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, col: string) {
  ctx.font = `800 30px ${body}`;
  const w = ctx.measureText(text).width + 64;
  roundRect(ctx, x, y - 38, w, 54, 27);
  ctx.fillStyle = 'rgba(7,18,51,0.75)';
  ctx.fill();
  ctx.strokeStyle = col;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + 26, y - 11, 8, 0, Math.PI * 2);
  ctx.fillStyle = col;
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(text, x + 44, y);
}

function footer(ctx: CanvasRenderingContext2D, p: Prepared) {
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(234,241,255,0.9)';
  ctx.font = `800 36px ${body}`;
  ctx.fillText(SITE, VIDEO_W / 2, VIDEO_H - 110);
  if (p.hasMap) {
    ctx.fillStyle = 'rgba(234,241,255,0.45)';
    ctx.font = `600 22px ${body}`;
    ctx.fillText('Map © OpenStreetMap contributors', VIDEO_W / 2, VIDEO_H - 62);
  }
  ctx.textAlign = 'left';
}

function drawIntro(ctx: CanvasRenderingContext2D, p: Prepared, v: number) {
  const r = p.input.replay;
  const fade = v < INTRO_S - 0.45 ? 1 : Math.max(0, (INTRO_S - v) / 0.45);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.fillStyle = 'rgba(7,18,51,0.9)';
  ctx.fillRect(0, 0, VIDEO_W, VIDEO_H);
  const pop = ease(v / 0.5);
  if (p.crest) {
    const w = 560 * (0.85 + 0.15 * pop);
    const h = (w * LOGO_SIZE.crest.h) / LOGO_SIZE.crest.w;
    ctx.drawImage(p.crest, (VIDEO_W - w) / 2, 560 - h / 2, w, h);
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 76px ${display}`;
  ctx.fillText(`ROUND ${r.round} RECAP`, VIDEO_W / 2, 1010);
  ctx.fillStyle = RUNNER;
  ctx.font = `700 40px ${body}`;
  ctx.fillText(`${modeName(r.mode)} · ${r.players.length} players · ${p.date}`, VIDEO_W / 2, 1090);
  ctx.textAlign = 'left';
  ctx.restore();
}

function drawOutro(ctx: CanvasRenderingContext2D, p: Prepared, v: number) {
  const start = INTRO_S + p.tl.chase;
  const k = ease((v - start) / 0.5);
  ctx.save();
  ctx.globalAlpha = k;
  ctx.fillStyle = 'rgba(7,18,51,0.9)';
  ctx.fillRect(0, 0, VIDEO_W, VIDEO_H);
  const { title, reason, winTeam, top } = p.input;
  const col = winTeam === 'tagger' ? TAGGER : winTeam === 'runner' ? RUNNER : '#FFFFFF';
  const lift = (1 - k) * 60;
  ctx.textAlign = 'center';
  ctx.fillStyle = col;
  const size = fitText(ctx, title.toUpperCase(), (s) => `800 ${s}px ${display}`, 104, VIDEO_W - 120, 50);
  ctx.font = `800 ${size}px ${display}`;
  ctx.fillText(title.toUpperCase(), VIDEO_W / 2, 470 + lift);
  ctx.fillStyle = 'rgba(234,241,255,0.8)';
  ctx.font = `600 42px ${body}`;
  ctx.fillText(reason, VIDEO_W / 2, 550 + lift);

  // The podium: the top three, one row each.
  top.slice(0, 3).forEach((pl, i) => {
    const appear = ease((v - start - 0.35 - i * 0.2) / 0.4);
    if (appear <= 0) return;
    ctx.save();
    ctx.globalAlpha = k * appear;
    const y = 700 + i * 170 + (1 - appear) * 30;
    roundRect(ctx, 100, y, VIDEO_W - 200, 140, 36);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.strokeStyle = pl.team === 'tagger' ? TAGGER : RUNNER;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = i === 0 ? AMBER : 'rgba(234,241,255,0.75)';
    ctx.font = `800 52px ${display}`;
    ctx.fillText(String(i + 1), 140, y + 90);
    const R = 46,
      cx = 270,
      cy = y + 70;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = pl.color;
    ctx.fill();
    const img = p.avatars.get(pl.emoji);
    if (img) {
      ctx.save();
      ctx.clip();
      ctx.drawImage(img, cx - R, cy - R, R * 2, R * 2);
      ctx.restore();
    }
    ctx.fillStyle = '#FFFFFF';
    fitText(ctx, pl.name, (s) => `800 ${s}px ${body}`, 46, 470, 28);
    ctx.fillText(pl.name, 340, y + 86);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 44px ${display}`;
    ctx.fillText(`+${pl.points}`, VIDEO_W - 140, y + 88);
    ctx.restore();
  });

  // Call to play.
  const cta = ease((v - start - 1.1) / 0.5);
  ctx.globalAlpha = k * cta;
  if (p.crest) {
    const w = 300;
    const h = (w * LOGO_SIZE.crest.h) / LOGO_SIZE.crest.w;
    ctx.drawImage(p.crest, (VIDEO_W - w) / 2, 1290, w, h);
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 52px ${display}`;
  ctx.fillText('PLAY FREE', VIDEO_W / 2, 1640);
  ctx.fillStyle = RUNNER;
  ctx.font = `800 44px ${body}`;
  ctx.fillText(SITE, VIDEO_W / 2, 1712);
  ctx.textAlign = 'left';
  ctx.restore();
}

/** Draws the frame at video second v. */
export function drawFrame(ctx: CanvasRenderingContext2D, p: Prepared, v: number) {
  ctx.globalAlpha = 1;
  drawBackground(ctx, p);
  drawChase(ctx, p, v);
  drawHud(ctx, p, v);
  if (v < INTRO_S) drawIntro(ctx, p, v);
  if (v >= INTRO_S + p.tl.chase) drawOutro(ctx, p, v);
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function encodeMp4(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, p: Prepared, onProgress: (f: number) => void): Promise<RecapVideo | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  const mb = await import('mediabunny');
  let pick: 'avc' | 'vp9' | 'av1' | null = null;
  for (const c of ['avc', 'vp9', 'av1'] as const) {
    if (await mb.canEncodeVideo(c, { width: VIDEO_W, height: VIDEO_H, bitrate: 5e6 }).catch(() => false)) {
      pick = c;
      break;
    }
  }
  if (!pick) return null;
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
  const source = new mb.CanvasSource(canvas, { codec: pick, bitrate: 5e6, keyFrameInterval: 1 });
  output.addVideoTrack(source, { frameRate: FPS });
  await output.start();
  const n = p.tl.frames;
  for (let f = 0; f < n; f++) {
    drawFrame(ctx, p, f / FPS);
    await source.add(f / FPS, 1 / FPS);
    if (f % 8 === 0) {
      onProgress(f / n);
      await tick();
    }
  }
  await output.finalize();
  const buf = (output.target as InstanceType<typeof mb.BufferTarget>).buffer;
  if (!buf) return null;
  return { blob: new Blob([buf], { type: 'video/mp4' }), mime: 'video/mp4', ext: 'mp4' };
}

async function recordRealtime(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, p: Prepared, onProgress: (f: number) => void): Promise<RecapVideo> {
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) throw new Error('This browser can’t make videos.');
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
  drawFrame(ctx, p, 0);
  const stream = canvas.captureStream(FPS);
  const rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: 5e6 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise<void>((resolve) => (rec.onstop = () => resolve()));
  rec.start(500);
  const t0 = performance.now();
  await new Promise<void>((resolve) => {
    const step = () => {
      const v = (performance.now() - t0) / 1000;
      drawFrame(ctx, p, Math.min(v, p.tl.length));
      onProgress(Math.min(1, v / p.tl.length));
      if (v >= p.tl.length) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  rec.stop();
  await done;
  stream.getTracks().forEach((t) => t.stop());
  const type = rec.mimeType || mime || 'video/webm';
  return { blob: new Blob(chunks, { type }), mime: type, ext: type.includes('mp4') ? 'mp4' : 'webm' };
}

/** Makes the recap video. onProgress gets 0–1 while it renders. */
export async function makeRecapVideo(input: RecapInput, onProgress: (f: number) => void = () => {}): Promise<RecapVideo> {
  const p = await prepare(input);
  const canvas = document.createElement('canvas');
  canvas.width = VIDEO_W;
  canvas.height = VIDEO_H;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  let out: RecapVideo | null = null;
  try {
    out = await encodeMp4(canvas, ctx, p, onProgress);
  } catch (e) {
    console.warn('recap: WebCodecs failed, recording instead', e);
  }
  if (!out) out = await recordRealtime(canvas, ctx, p, onProgress);
  onProgress(1);
  return out;
}

/** A file name like tag-quest-round-2-recap.mp4. */
export function recapFileName(r: Replay, ext: string): string {
  return `tag-quest-round-${r.round}-recap.${ext}`;
}
