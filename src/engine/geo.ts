// Geometry helpers on the WGS84 sphere, good to well under a metre at play-zone scale.
import type { LatLng } from './types';

const R = 6371008.8; // mean Earth radius (m)
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

export function haversine(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Initial bearing from a to b in degrees (0 = north, clockwise). */
export function bearing(a: LatLng, b: LatLng): number {
  const φ1 = toRad(a.lat);
  const φ2 = toRad(b.lat);
  const Δλ = toRad(b.lng - a.lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Point reached from p after travelling dist metres on the given bearing. */
export function offset(p: LatLng, dist: number, brg: number): LatLng {
  const δ = dist / R;
  const θ = toRad(brg);
  const φ1 = toRad(p.lat);
  const λ1 = toRad(p.lng);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { lat: toDeg(φ2), lng: ((toDeg(λ2) + 540) % 360) - 180 };
}

/** Local flat projection (metres) around an origin. Accurate enough within a few km. */
export function toLocal(origin: LatLng, p: LatLng): { x: number; y: number } {
  const x = toRad(p.lng - origin.lng) * Math.cos(toRad(origin.lat)) * R;
  const y = toRad(p.lat - origin.lat) * R;
  return { x, y };
}

export function fromLocal(origin: LatLng, v: { x: number; y: number }): LatLng {
  return {
    lat: origin.lat + toDeg(v.y / R),
    lng: origin.lng + toDeg(v.x / (R * Math.cos(toRad(origin.lat)))),
  };
}

export function lerpLatLng(a: LatLng, b: LatLng, f: number): LatLng {
  return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
}

/** Ray-casting point-in-polygon on lat/lng (fine for small polygons that do not cross the antimeridian). */
export function pointInPolygon(p: LatLng, pts: LatLng[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    const intersect = a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Shortest distance in metres from p to the polygon's boundary. */
export function distToPolygonEdge(p: LatLng, pts: LatLng[]): number {
  let best = Infinity;
  const o = p;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = toLocal(o, pts[j]);
    const b = toLocal(o, pts[i]);
    best = Math.min(best, distPointSegment({ x: 0, y: 0 }, a, b));
  }
  return best;
}

function distPointSegment(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = a.x + t * dx;
  const cy = a.y + t * dy;
  return Math.hypot(p.x - cx, p.y - cy);
}

export function polygonCentroid(pts: LatLng[]): LatLng {
  const o = pts[0];
  let area = 0;
  let cx = 0;
  let cy = 0;
  const loc = pts.map((p) => toLocal(o, p));
  for (let i = 0, j = loc.length - 1; i < loc.length; j = i++) {
    const f = loc[j].x * loc[i].y - loc[i].x * loc[j].y;
    area += f;
    cx += (loc[j].x + loc[i].x) * f;
    cy += (loc[j].y + loc[i].y) * f;
  }
  if (Math.abs(area) < 1e-6) {
    const lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
    const lng = pts.reduce((s, p) => s + p.lng, 0) / pts.length;
    return { lat, lng };
  }
  area /= 2;
  return fromLocal(o, { x: cx / (6 * area), y: cy / (6 * area) });
}

export function polygonAreaM2(pts: LatLng[]): number {
  const o = pts[0];
  const loc = pts.map((p) => toLocal(o, p));
  let a = 0;
  for (let i = 0, j = loc.length - 1; i < loc.length; j = i++) a += loc[j].x * loc[i].y - loc[i].x * loc[j].y;
  return Math.abs(a / 2);
}

/** Largest distance between any two corners (m). */
export function polygonSpan(pts: LatLng[]): number {
  let best = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) best = Math.max(best, haversine(pts[i], pts[j]));
  return best;
}

/** True when the polygon's edges cross each other (a "bow tie"). */
export function polygonSelfIntersects(pts: LatLng[]): boolean {
  const n = pts.length;
  if (n < 4) return false;
  const o = pts[0];
  const l = pts.map((p) => toLocal(o, p));
  const cross = (a: any, b: any, c: any) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const segX = (p1: any, p2: any, p3: any, p4: any) => {
    const d1 = cross(p3, p4, p1);
    const d2 = cross(p3, p4, p2);
    const d3 = cross(p1, p2, p3);
    const d4 = cross(p1, p2, p4);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(i - j) <= 1 || (i === 0 && j === n - 1)) continue;
      if (segX(l[i], l[(i + 1) % n], l[j], l[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** Approximate a circle as a GeoJSON-ready ring. */
export function circleRing(c: LatLng, r: number, steps = 96): [number, number][] {
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const p = offset(c, r, (i / steps) * 360);
    ring.push([p.lng, p.lat]);
  }
  return ring;
}

// ---------- Open Location Code (Plus Codes), an open, free location encoding ----------
const OLC_ALPHABET = '23456789CFGHJMPQRVWX';

/** Encode a location as a 10-digit Plus Code (about 14 m × 14 m), e.g. "9C3XGV2F+2R". */
export function plusCode(lat: number, lng: number): string {
  let la = Math.min(90 - 1e-10, Math.max(-90, lat)) + 90;
  let lo = ((((lng + 180) % 360) + 360) % 360);
  let code = '';
  // Pairs of digits: resolution 20°, 1°, 0.05°, 0.0025°, 0.000125°
  let res = 20;
  for (let i = 0; i < 5; i++) {
    const dLa = Math.floor(la / res);
    const dLo = Math.floor(lo / res);
    la -= dLa * res;
    lo -= dLo * res;
    code += OLC_ALPHABET[dLa] + OLC_ALPHABET[dLo];
    if (i === 3) code += '+';
    res /= 20;
  }
  return code.slice(0, 8) + '+' + code.slice(9);
}

export function formatDistance(m: number, units: 'metric' | 'imperial' = 'metric'): string {
  if (units === 'imperial') {
    const yd = m * 1.09361;
    if (yd < 1000) return `${Math.round(yd / 5) * 5} yd`;
    return `${(m / 1609.344).toFixed(m < 16093 ? 1 : 0)} mi`;
  }
  if (m < 1000) return `${Math.round(m / 5) * 5} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

export function formatSpeed(mps: number, units: 'metric' | 'imperial' = 'metric'): string {
  if (units === 'imperial') return `${(mps * 2.23694).toFixed(1)} mph`;
  return `${(mps * 3.6).toFixed(1)} km/h`;
}

/** UK bounding box used to keep zones in the launch region. */
export const UK_BOUNDS = { west: -8.75, south: 49.8, east: 1.85, north: 60.95 };

export function inUK(p: LatLng): boolean {
  return p.lat >= UK_BOUNDS.south && p.lat <= UK_BOUNDS.north && p.lng >= UK_BOUNDS.west && p.lng <= UK_BOUNDS.east;
}
