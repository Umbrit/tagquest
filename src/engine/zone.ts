// Play zone: containment checks and the deterministic zone schedule (shrinks and surges).
import type { LatLng, Settings, ZoneShape, ZoneStageState } from './types';
import { Rng } from './rng';
import {
  distToPolygonEdge,
  formatDistance,
  fromLocal,
  haversine,
  offset,
  pointInPolygon,
  polygonAreaM2,
  polygonCentroid,
  toLocal,
} from './geo';

export const MIN_ZONE_RADIUS = 60;

/** Signed distance: negative inside (distance to edge), positive outside (distance to edge). */
export function signedDistance(shape: ZoneShape, p: LatLng): number {
  if (shape.kind === 'none') return -Infinity;
  if (shape.kind === 'circle') return haversine(shape.c, p) - shape.r;
  const d = distToPolygonEdge(p, shape.pts);
  return pointInPolygon(p, shape.pts) ? -d : d;
}

/**
 * Whether a fix counts as inside. GPS drift near the edge is forgiven up to the fix's accuracy
 * (capped at 25 m), so a runner standing on the line is never punished for a wobbly signal.
 */
export function isInside(shape: ZoneShape, p: LatLng, acc = 0): boolean {
  if (shape.kind === 'none') return true;
  const tolerance = Math.min(25, Math.max(0, acc));
  return signedDistance(shape, p) <= tolerance;
}

export function zoneCentre(shape: ZoneShape): LatLng | null {
  if (shape.kind === 'circle') return shape.c;
  if (shape.kind === 'poly') return polygonCentroid(shape.pts);
  return null;
}

/** Equivalent radius (m) used for labels and scaling: circle radius or sqrt(area/π). */
export function zoneRadius(shape: ZoneShape): number {
  if (shape.kind === 'circle') return shape.r;
  if (shape.kind === 'poly') return Math.sqrt(polygonAreaM2(shape.pts) / Math.PI);
  return Infinity;
}

export function zoneLabel(shape: ZoneShape, units: 'metric' | 'imperial' = 'metric'): string {
  if (shape.kind === 'none') return 'No zone';
  if (shape.kind === 'circle') return `${formatDistance(shape.r, units)} radius`;
  return `${formatDistance(zoneRadius(shape) * 2, units)} across`;
}

/** Scale a shape about a fixed point. factor 1 = unchanged. */
export function scaleShape(shape: ZoneShape, about: LatLng, factor: number): ZoneShape {
  if (shape.kind === 'none') return shape;
  if (shape.kind === 'circle') {
    const v = toLocal(about, shape.c);
    return { kind: 'circle', c: fromLocal(about, { x: v.x * factor, y: v.y * factor }), r: Math.max(MIN_ZONE_RADIUS * 0.5, shape.r * factor) };
  }
  return {
    kind: 'poly',
    pts: shape.pts.map((p) => {
      const v = toLocal(about, p);
      return fromLocal(about, { x: v.x * factor, y: v.y * factor });
    }),
  };
}

/** A random point inside the shape, at least `margin` metres from the edge when possible. */
export function randomPointInside(shape: ZoneShape, rng: Rng, margin = 0): LatLng | null {
  if (shape.kind === 'none') return null;
  if (shape.kind === 'circle') {
    const maxR = Math.max(0, shape.r - margin);
    const d = Math.sqrt(rng.next()) * maxR;
    return offset(shape.c, d, rng.range(0, 360));
  }
  const pts = shape.pts;
  const lats = pts.map((p) => p.lat);
  const lngs = pts.map((p) => p.lng);
  const box = { s: Math.min(...lats), n: Math.max(...lats), w: Math.min(...lngs), e: Math.max(...lngs) };
  let fallback: LatLng | null = null;
  for (let i = 0; i < 400; i++) {
    const p = { lat: rng.range(box.s, box.n), lng: rng.range(box.w, box.e) };
    if (!pointInPolygon(p, pts)) continue;
    if (!fallback) fallback = p;
    if (distToPolygonEdge(p, pts) >= margin) return p;
  }
  return fallback ?? polygonCentroid(pts);
}

/** Best interior point of a polygon for a circle (approximate pole of inaccessibility). */
function bestInteriorCircle(pts: LatLng[], rng: Rng): { c: LatLng; r: number } {
  let best = { c: polygonCentroid(pts), r: pointInPolygon(polygonCentroid(pts), pts) ? distToPolygonEdge(polygonCentroid(pts), pts) : 0 };
  const shape: ZoneShape = { kind: 'poly', pts };
  for (let i = 0; i < 120; i++) {
    const p = randomPointInside(shape, rng, 0);
    if (!p) break;
    const d = distToPolygonEdge(p, pts);
    if (d > best.r) best = { c: p, r: d };
  }
  return best;
}

export interface ScheduleInput {
  settings: Settings;
  headMs: number;
  roundMs: number;
  seed: number;
}

/**
 * Build the whole zone schedule when the round starts. Every phone gets the same list,
 * so the next edge can be previewed exactly and nobody depends on a live message to see it.
 */
export function buildZoneSchedule(input: ScheduleInput): ZoneStageState[] {
  const { settings: s, headMs, roundMs } = input;
  const rng = new Rng(input.seed);
  const start: ZoneStageState = { at: 0, warnAt: 0, shape: s.zone, kind: 'start', warned: true, applied: true };
  const stages: ZoneStageState[] = [start];
  if (s.zone.kind === 'none') return stages;
  const huntStart = headMs;
  const end = headMs + roundMs;
  const min = 60_000;

  if (s.mode === 'surge') {
    const every = Math.max(1, s.surge.everyMin) * min;
    const keep = s.surge.keepPct / 100;
    let cur: { c: LatLng; r: number };
    if (s.zone.kind === 'circle') cur = { c: s.zone.c, r: s.zone.r };
    else {
      // Turn a drawn zone into the largest circle that fits inside it, then surge from there.
      const bic = bestInteriorCircle(s.zone.pts, rng);
      cur = { c: bic.c, r: Math.max(MIN_ZONE_RADIUS, bic.r / keep) };
    }
    let t = huntStart + every;
    let first = true;
    while (t < end - 30_000) {
      const r2 = Math.max(MIN_ZONE_RADIUS, cur.r * keep);
      let c2: LatLng;
      if (first && s.zone.kind === 'poly') {
        const bic = bestInteriorCircle(s.zone.pts, rng);
        c2 = bic.c;
      } else {
        const slack = Math.max(0, cur.r - r2);
        c2 = offset(cur.c, Math.sqrt(rng.next()) * slack, rng.range(0, 360));
      }
      const warn = Math.min(60_000, every / 2);
      stages.push({ at: t, warnAt: t - warn, shape: { kind: 'circle', c: c2, r: r2 }, kind: 'surge' });
      cur = { c: c2, r: r2 };
      first = false;
      if (r2 <= MIN_ZONE_RADIUS) break;
      t += every;
    }
    return stages;
  }

  if (s.zoneBehaviour === 'shrink') {
    const every = Math.max(1, s.shrink.everyMin) * min;
    const first = huntStart + Math.max(0, s.shrink.startMin) * min;
    const lastAllowed = end - 60_000;
    if (first > lastAllowed) return stages;
    const n = Math.max(1, Math.floor((lastAllowed - first) / every) + 1);
    const finalF = Math.max(0.1, Math.min(0.9, s.shrink.finalPct / 100));
    let about: LatLng;
    if (s.shrink.endSpot === 'placed' && s.shrink.placed && isInside(s.zone, s.shrink.placed)) about = s.shrink.placed;
    else if (s.shrink.endSpot === 'random') {
      const margin = zoneRadius(s.zone) * finalF;
      about = randomPointInside(s.zone, rng, margin * 0.9) ?? zoneCentre(s.zone)!;
    } else about = zoneCentre(s.zone)!;
    // Make sure the final zone keeps at least the minimum radius.
    const r0 = zoneRadius(s.zone);
    const minF = Math.min(1, MIN_ZONE_RADIUS / r0);
    for (let k = 1; k <= n; k++) {
      const f = Math.max(minF, 1 - (1 - finalF) * (k / n));
      const at = first + (k - 1) * every;
      const warn = Math.min(60_000, every / 2);
      stages.push({ at, warnAt: at - warn, shape: scaleShape(s.zone, about, f), kind: 'shrink' });
    }
  }
  return stages;
}

/** Active stage index at a game time. */
export function activeStageIndex(stages: ZoneStageState[], g: number): number {
  let idx = 0;
  for (let i = 0; i < stages.length; i++) if (stages[i].at <= g) idx = i;
  return idx;
}

export function zoneAt(stages: ZoneStageState[], g: number): { cur: ZoneShape; idx: number; next?: ZoneStageState } {
  const idx = g < 0 ? 0 : activeStageIndex(stages, g);
  const next = stages[idx + 1];
  return { cur: stages[idx].shape, idx, next };
}
