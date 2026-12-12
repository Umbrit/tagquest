// A tiny map-free drawing of a route (for history and round cards).
import type { LatLng } from '../../engine/types';

export function trailPath(pts: LatLng[], w: number, h: number, pad = 6): string {
  if (pts.length < 2) return '';
  const lat0 = pts[0].lat;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const xs = pts.map((p) => p.lng * k);
  const ys = pts.map((p) => p.lat);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY, 1e-6);
  const sx = (w - pad * 2) / span;
  const ox = pad + (w - pad * 2 - (maxX - minX) * sx) / 2;
  const oy = pad + (h - pad * 2 - (maxY - minY) * sx) / 2;
  return pts.map((p, i) => `${i ? 'L' : 'M'}${(ox + (p.lng * k - minX) * sx).toFixed(1)} ${(h - oy - (p.lat - minY) * sx).toFixed(1)}`).join('');
}

export function TrailSketch({ pts, color = '#5CC8FF', w = 64, h = 64 }: { pts: LatLng[]; color?: string; w?: number; h?: number }) {
  const d = trailPath(pts, w, h);
  return (
    <svg class="trail-sketch" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <rect width={w} height={h} rx="12" fill="rgba(92,200,255,0.08)" />
      {d ? <path d={d} fill="none" stroke={color} stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" /> : <circle cx={w / 2} cy={h / 2} r="3" fill={color} />}
    </svg>
  );
}
