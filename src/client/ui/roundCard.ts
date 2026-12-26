// The shareable round card: a picture of your round (result, route sketch, stats), made on the phone.
import type { LatLng, Mode } from '../../engine/types';
import { formatDistance, formatSpeed } from '../../engine/geo';
import { modeName } from '../../engine/settings';
import { LOGO_SIZE, LOGO_URL, fmtClock } from './kit';
import { AVATAR_URL } from '../brand/avatars';
import { avatarId } from '../../engine/words';

export interface CardData {
  headline: string;
  sub: string;
  mode: Mode;
  team: 'runner' | 'tagger' | 'crew' | 'agent';
  won: boolean | null;
  survivedMs: number;
  tags: number;
  distanceM: number;
  topSpeed: number;
  points: number;
  players: number;
  trail: LatLng[];
  units: 'metric' | 'imperial';
  date: number;
  name: string;
  /** The player's character and colour, drawn next to their name. */
  avatar?: string;
  color?: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function makeRoundCard(d: CardData): Promise<Blob | null> {
  const W = 1080,
    H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  try {
    await Promise.all([document.fonts.load('800 80px "Unbounded Variable"'), document.fonts.load('600 40px "Inter Variable"')]);
  } catch {}
  const display = '"Unbounded Variable", "Arial Black", sans-serif';
  const body = '"Inter Variable", system-ui, sans-serif';

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#071233');
  bg.addColorStop(0.55, '#0B1F5C');
  bg.addColorStop(1, '#1E4FE0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // ping rings
  ctx.strokeStyle = 'rgba(143,227,255,0.10)';
  ctx.lineWidth = 3;
  for (let r = 160; r < 1400; r += 140) {
    ctx.beginPath();
    ctx.arc(W - 120, 140, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // The crest logo, top left (it carries the name on its banner).
  try {
    const logo = await loadImage(LOGO_URL.crest);
    const lw = 236;
    ctx.drawImage(logo, 60, 52, lw, Math.round((lw * LOGO_SIZE.crest.h) / LOGO_SIZE.crest.w));
  } catch {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 44px ${display}`;
    ctx.fillText('TAG QUEST', 72, 140);
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(234,241,255,0.75)';
  ctx.font = `600 32px ${body}`;
  ctx.fillText(`${modeName(d.mode)} · ${d.players} players`, W - 72, 108);
  ctx.fillText(new Date(d.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }), W - 72, 152);
  ctx.textAlign = 'left';

  const accent = d.team === 'tagger' || d.team === 'agent' ? '#FF4F7B' : '#19D3FF';
  ctx.fillStyle = accent;
  ctx.font = `800 40px ${display}`;
  ctx.fillText(d.sub.toUpperCase(), 72, 300);
  ctx.fillStyle = '#FFFFFF';
  let size = 120;
  ctx.font = `800 ${size}px ${display}`;
  while (ctx.measureText(d.headline).width > W - 144 && size > 60) {
    size -= 6;
    ctx.font = `800 ${size}px ${display}`;
  }
  ctx.fillText(d.headline, 72, 300 + size + 10);

  // route
  const bx = 72,
    by = 490,
    bw = W - 144,
    bh = 480;
  roundRect(ctx, bx, by, bw, bh, 40);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(143,227,255,0.25)';
  ctx.lineWidth = 2;
  ctx.stroke();
  if (d.trail.length > 1) {
    const k = Math.cos((d.trail[0].lat * Math.PI) / 180);
    const xs = d.trail.map((p) => p.lng * k),
      ys = d.trail.map((p) => p.lat);
    const minX = Math.min(...xs),
      maxX = Math.max(...xs),
      minY = Math.min(...ys),
      maxY = Math.max(...ys);
    const span = Math.max(maxX - minX, maxY - minY, 1e-6);
    const pad = 60;
    const s = Math.min((bw - pad * 2) / Math.max(maxX - minX, 1e-6), (bh - pad * 2) / Math.max(maxY - minY, 1e-6), (Math.min(bw, bh) - pad * 2) / span * 1.6);
    const ox = bx + (bw - (maxX - minX) * s) / 2;
    const oy = by + (bh - (maxY - minY) * s) / 2;
    const P = (i: number) => [ox + (xs[i] - minX) * s, oy + (maxY - ys[i]) * s] as const;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = accent;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 24;
    ctx.lineWidth = 10;
    ctx.beginPath();
    d.trail.forEach((_, i) => {
      const [x, y] = P(i);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
    ctx.shadowBlur = 0;
    const [sx, sy] = P(0);
    const [ex, ey] = P(d.trail.length - 1);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(sx, sy, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(ex, ey, 18, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(234,241,255,0.5)';
    ctx.font = `600 34px ${body}`;
    ctx.textAlign = 'center';
    ctx.fillText('Route not recorded on this phone', W / 2, by + bh / 2);
    ctx.textAlign = 'left';
  }

  // stats
  const stats: [string, string][] = [
    d.team === 'runner' || d.team === 'crew' ? ['Survived', fmtClock(d.survivedMs)] : ['Tags', String(d.tags)],
    ['Distance', formatDistance(d.distanceM, d.units)],
    ['Top speed', formatSpeed(d.topSpeed, d.units)],
    ['Points', `+${d.points}`],
  ];
  const sw = (W - 144) / 4;
  stats.forEach(([label, val], i) => {
    const x = 72 + i * sw;
    ctx.fillStyle = 'rgba(234,241,255,0.65)';
    ctx.font = `600 28px ${body}`;
    ctx.fillText(label.toUpperCase(), x, 1052);
    ctx.fillStyle = '#FFFFFF';
    // Long values (like "15.1 km/h") shrink to fit their column instead of running into the next one.
    let vs = 46;
    ctx.font = `800 ${vs}px ${display}`;
    while (ctx.measureText(val).width > sw - 22 && vs > 26) {
      vs -= 2;
      ctx.font = `800 ${vs}px ${display}`;
    }
    ctx.fillText(val, x, 1114);
  });

  // The player: their character on their colour, their name, and the tagline.
  let tx = 72;
  if (d.avatar) {
    const r = 52,
      cx = 72 + r,
      cy = H - 72 - 30;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = d.color || '#2F6BFF';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = accent;
    ctx.stroke();
    try {
      const img = await loadImage(AVATAR_URL[avatarId(d.avatar)]);
      ctx.beginPath();
      ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
      ctx.clip();
      const s = r * 2 * 0.92;
      ctx.drawImage(img, cx - s / 2, cy - s / 2 + 4, s, s);
    } catch {}
    ctx.restore();
    tx = 72 + r * 2 + 26;
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 36px ${display}`;
  ctx.fillText(d.name, tx, H - 112);
  ctx.fillStyle = 'rgba(234,241,255,0.55)';
  ctx.font = `600 28px ${body}`;
  ctx.fillText('Real-world tag, refereed by your phone', tx, H - 68);

  return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/png'));
}
