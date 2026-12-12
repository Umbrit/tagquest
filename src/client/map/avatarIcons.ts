// Player pins for the map: each player's character on their colour, in a ring of their team's colour, drawn into
// images for MapLibre's symbol layers. A feature names the image it wants (pinIcon / pingIcon) and the map asks for
// it the first time it is needed (`styleimagemissing`), so nothing has to keep a list of players in step.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { AVATARS, avatarId, type AvatarId } from '../../engine/words';
import { AVATAR_URL } from '../brand/avatars';
import { PIN } from './style';

/** Pins are drawn at twice their size so they stay sharp on phone screens. */
const PR = 2;
const NAVY = 'rgba(7, 18, 51, 0.9)';

/** Ring colours: the player's team, or what is going on with them. */
export const PIN_RING = { runner: '#19D3FF', tagger: '#FF4F7B', none: '#9AA8BF', help: '#FF2D2D', stale: '#9AA8BF' } as const;

const drawings = new Map<AvatarId, HTMLImageElement>();
const loading = new Map<AvatarId, Promise<HTMLImageElement>>();

function loadDrawing(id: AvatarId): Promise<HTMLImageElement> {
  let p = loading.get(id);
  if (!p) {
    p = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        drawings.set(id, img);
        resolve(img);
      };
      img.onerror = () => reject(new Error(`avatar ${id} did not load`));
      img.src = AVATAR_URL[id];
    });
    loading.set(id, p);
  }
  return p;
}

/** Decode every character up front, so pins can be drawn the moment a map wants them. */
export function preloadPinDrawings(): void {
  for (const id of AVATARS) loadDrawing(id).catch(() => {});
}

type Kind = 'pin' | 'ping';

/** Image name for a live player's pin: a badge with a point at the bottom that sits on their position. */
export function pinIcon(emoji: string, color: string, ring: string): string {
  return `tq-pin|${avatarId(emoji)}|${color}|${ring}`;
}

/** Image name for a ping: a round badge with no point, because it shows where a runner was, not where they are. */
export function pingIcon(emoji: string, color: string): string {
  return `tq-ping|${avatarId(emoji)}|${color}|${PIN_RING.runner}`;
}

function parse(name: string): { kind: Kind; id: AvatarId; color: string; ring: string } | null {
  const [k, id, color, ring] = name.split('|');
  if ((k !== 'tq-pin' && k !== 'tq-ping') || !id || !color || !ring) return null;
  return { kind: k === 'tq-pin' ? 'pin' : 'ping', id: avatarId(id), color, ring };
}

/** Draws a badge (and, for a pin, its point). Sizes are in CSS pixels. */
function draw(kind: Kind, img: HTMLImageElement | undefined, color: string, ring: string): ImageData {
  const D = kind === 'pin' ? PIN.size : PIN.pingSize;
  const tail = kind === 'pin' ? PIN.point : 0;
  const pad = PIN.pad;
  const w = D + pad * 2;
  const h = D + tail + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = w * PR;
  canvas.height = h * PR;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(PR, PR);
  const cx = w / 2;
  const cy = pad + D / 2;
  const R = D / 2;

  // The body: the ring and the point, with a soft shadow and a navy edge.
  const body = new Path2D();
  if (tail) {
    const tipY = cy + R + tail;
    const phi = Math.acos(R / (R + tail));
    body.moveTo(cx, tipY);
    body.arc(cx, cy, R, Math.PI / 2 + phi, Math.PI / 2 - phi);
    body.closePath();
  } else body.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.save();
  ctx.shadowColor = 'rgba(2, 8, 30, 0.5)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1.5;
  ctx.fillStyle = ring;
  ctx.fill(body);
  ctx.restore();
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = NAVY;
  ctx.lineJoin = 'round';
  ctx.stroke(body);

  // The player's colour with the same gloss and shading as the badges in the app.
  const r = R - 3.25;
  const disc = new Path2D();
  disc.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill(disc);
  const gloss = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.48, 0, cx - r * 0.32, cy - r * 0.48, r * 1.16);
  gloss.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
  gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gloss;
  ctx.fill(disc);
  const shade = ctx.createRadialGradient(cx, cy + r * 1.4, 0, cx, cy + r * 1.4, r * 1.2);
  shade.addColorStop(0, 'rgba(0, 0, 0, 0.28)');
  shade.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shade;
  ctx.fill(disc);

  // The character, cut to the disc, then the navy inner ring.
  if (img) {
    ctx.save();
    ctx.clip(disc);
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
  }
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = NAVY;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** Answers the map's requests for pin images. Call once per map; it keeps working across style (theme) changes. */
export function servePins(map: MapLibreMap): void {
  map.on('styleimagemissing', (e) => {
    const name = e.id;
    const want = parse(name);
    if (!want || map.hasImage(name)) return;
    const img = drawings.get(want.id);
    // Without the drawing yet, the badge goes up empty and the character is filled in once it has loaded.
    map.addImage(name, draw(want.kind, img, want.color, want.ring), { pixelRatio: PR });
    if (img) return;
    loadDrawing(want.id)
      .then((loaded) => {
        if (!map.hasImage(name)) return; // the style changed meanwhile; the new one asks again
        map.updateImage(name, draw(want.kind, loaded, want.color, want.ring));
      })
      .catch(() => {});
  });
}
