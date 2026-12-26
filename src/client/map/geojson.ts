// Turn game state into GeoJSON for the map layers.
import type { Feature, FeatureCollection, Polygon } from 'geojson';
import type { Drop, LatLng, LivePos, PingMark, PublicPlayer, QuestSpot, ZoneShape } from '../../engine/types';
import { circleRing } from '../../engine/geo';
import { POWER_INFO } from '../../engine/room';
import { PIN_RING, pinIcon, pingIcon } from './avatarIcons';

export const EMPTY_FC: FeatureCollection = { type: 'FeatureCollection', features: [] };

export function ringOf(shape: ZoneShape): [number, number][] | null {
  if (shape.kind === 'circle') return circleRing(shape.c, shape.r, 128);
  if (shape.kind === 'poly' && shape.pts.length >= 3) {
    const r = shape.pts.map((p) => [p.lng, p.lat] as [number, number]);
    r.push(r[0]);
    return r;
  }
  return null;
}

export function zoneFC(shape: ZoneShape | undefined | null): FeatureCollection {
  if (!shape) return EMPTY_FC;
  const ring = ringOf(shape);
  if (!ring) return EMPTY_FC;
  return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }] };
}

/** Everything outside the zone, slightly darkened, so the play area pops. */
export function maskFC(shape: ZoneShape | undefined | null): FeatureCollection {
  if (!shape) return EMPTY_FC;
  const ring = ringOf(shape);
  if (!ring) return EMPTY_FC;
  const world: [number, number][] = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ];
  const f: Feature<Polygon> = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [world, [...ring].reverse()] } };
  return { type: 'FeatureCollection', features: [f] };
}

/** No-go areas (red, dashed). */
export function nogoFC(list: ZoneShape[] | undefined): FeatureCollection {
  const features: Feature[] = [];
  for (const z of list ?? []) {
    const ring = ringOf(z);
    if (ring) features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } });
  }
  return { type: 'FeatureCollection', features };
}

/** Safe zones (green): the host's placed ones plus live dropped spots. */
export function safeFC(list: ZoneShape[] | undefined, drops: { at: LatLng; r: number }[] = []): FeatureCollection {
  const features: Feature[] = [];
  for (const z of [...(list ?? []), ...drops.map((d): ZoneShape => ({ kind: 'circle', c: d.at, r: d.r }))]) {
    const ring = ringOf(z);
    if (ring) features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } });
  }
  return { type: 'FeatureCollection', features };
}

/** Labelled dots (replay tags). */
export function marksFC(marks: { at: LatLng; color: string; label: string }[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: marks.map((m) => ({ type: 'Feature', properties: { color: m.color, label: m.label }, geometry: { type: 'Point', coordinates: [m.at.lng, m.at.lat] } })),
  };
}

export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function playersFC(live: LivePos[], players: PublicPlayer[], me: string, now: number): FeatureCollection {
  const byId = new Map(players.map((p) => [p.id, p]));
  return {
    type: 'FeatureCollection',
    features: live
      .filter((l) => l.pid !== me)
      .map((l) => {
        const p = byId.get(l.pid);
        const age = now - l.t;
        const stale = age > 60_000;
        const label = `${p?.name ?? '?'}${stale ? ` · ${ago(age)} ago` : ''}${p?.help ? ' · NEEDS HELP' : ''}`;
        const ring = p?.help ? PIN_RING.help : stale ? PIN_RING.stale : PIN_RING[p?.team ?? 'none'];
        return {
          type: 'Feature',
          properties: { team: p?.team ?? 'none', label, help: !!p?.help, stale, prio: p?.help ? 0 : stale ? 2 : 1, why: l.why, icon: pinIcon(p?.emoji ?? '', p?.color ?? '#3D7BFF', ring) },
          geometry: { type: 'Point', coordinates: [l.lng, l.lat] },
        };
      }),
  };
}

export function pingsFC(pings: PingMark[], players: PublicPlayer[], now: number): FeatureCollection {
  const byId = new Map(players.map((p) => [p.id, p]));
  const latestN: Record<string, number> = {};
  for (const m of pings) latestN[m.pid] = Math.max(latestN[m.pid] ?? 0, m.n);
  return {
    type: 'FeatureCollection',
    features: pings.map((m) => {
      const latest = latestN[m.pid] === m.n;
      const older = Object.values(pings).filter((x) => x.pid === m.pid && x.n > m.n).length;
      const p = byId.get(m.pid);
      return {
        type: 'Feature',
        properties: {
          latest,
          // Only a runner's latest ping shows who it was.
          icon: latest ? pingIcon(p?.emoji ?? '', p?.color ?? '#3D7BFF') : '',
          fade: latest ? 1 : Math.max(0.25, 0.6 - older * 0.15),
          acc: Math.min(60, m.acc),
          label: `${p?.name ?? 'Runner'} · ${ago(now - m.fixT)} ago`,
        },
        geometry: { type: 'Point', coordinates: [m.at.lng, m.at.lat] },
      };
    }),
  };
}

export function dropsFC(drops: Drop[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: drops.map((d) => ({
      type: 'Feature',
      properties: { label: d.for === 'any' ? 'Quest drop' : d.for === 'runner' ? `Runner drop · ${POWER_INFO[d.power].name}` : `Tagger drop · ${POWER_INFO[d.power].name}` },
      geometry: { type: 'Point', coordinates: [d.at.lng, d.at.lat] },
    })),
  };
}

export function questsFC(quests: QuestSpot[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: quests.map((q) => ({ type: 'Feature', properties: { done: q.done, label: q.done ? `✓ ${q.name}` : q.name }, geometry: { type: 'Point', coordinates: [q.at.lng, q.at.lat] } })),
  };
}

export function trailFC(trails: { pts: LatLng[]; color: string }[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: trails
      .filter((t) => t.pts.length > 1)
      .map((t) => ({ type: 'Feature', properties: { color: t.color }, geometry: { type: 'LineString', coordinates: t.pts.map((p) => [p.lng, p.lat]) } })),
  };
}

export function editFC(points: LatLng[], closed: boolean): FeatureCollection {
  const coords = points.map((p) => [p.lng, p.lat]);
  const features: Feature[] = points.map((p, i) => ({ type: 'Feature', properties: { first: i === 0 }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } }));
  if (points.length >= 2) {
    if (closed && points.length >= 3) features.unshift({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...coords, coords[0]]] } });
    else features.unshift({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
  }
  return { type: 'FeatureCollection', features };
}

/** A small marker for a single point (zone centre while editing). */
export function pointFC(p: LatLng | null): FeatureCollection {
  if (!p) return EMPTY_FC;
  return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { first: true }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } }] };
}

export function boundsOf(shape: ZoneShape): [[number, number], [number, number]] | null {
  const ring = ringOf(shape);
  if (!ring) return null;
  let w = 180,
    s = 90,
    e = -180,
    n = -90;
  for (const [x, y] of ring) {
    w = Math.min(w, x);
    e = Math.max(e, x);
    s = Math.min(s, y);
    n = Math.max(n, y);
  }
  return [
    [w, s],
    [e, n],
  ];
}
