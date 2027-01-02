// House rules: defaults, presets, allowed steps and validation.
import type { Mode, Settings, ShrinkRule, SurgeRule, ZoneShape } from './types';
import { polygonSelfIntersects, polygonSpan } from './geo';

export const ROUND_STEPS = [10, 12, 15, 20, 25, 30, 40, 45, 60, 75, 90, 120, 180];
export const PING_STEPS = [0, 1, 2, 3, 4, 5, 7, 10, 15, 20, 30];
export const HEAD_STEPS = [0, 1, 2, 3, 4, 5, 7, 10, 15];
export const RADIUS_STEPS = [100, 150, 200, 250, 300, 400, 500, 650, 800, 1000, 1250, 1500, 2000, 3000];
export const MAX_POLY_SPAN_M = 6000;
export const MAX_POLY_POINTS = 24;
export const MIN_PLAYERS = 2; // two phones make a playable round (1 tagger + 1 runner)
export const MAX_PLAYERS_RELAY = 60;

export const DEFAULT_CENTRE = { lat: 51.5079, lng: -0.1281 }; // Trafalgar Square, London

export function defaultSettings(): Settings {
  return {
    mode: 'classic',
    roundMin: 30,
    pingMin: 4,
    headStartMin: 2,
    zone: { kind: 'circle', c: { ...DEFAULT_CENTRE }, r: 400 },
    zoneBehaviour: 'shrink',
    shrink: { startMin: 10, everyMin: 4, finalPct: 40, endSpot: 'centre' },
    surge: { everyMin: 5, keepPct: 65 },
    taggers: 0,
    pickTaggers: false,
    tagRule: 'both',
    outExposeSec: 30,
    outCatchSec: 120,
    endgameRush: true,
    drops: false,
    voice: 'taggers',
    hostPlays: true,
    undercover: { agents: 0, quests: 5, huddles: 1, tagCooldownSec: 60, tagRangeM: 25, voteSec: 60 },
    units: 'metric',
    nogo: [],
    safe: [],
  };
}

export const MAX_NOGO = 12;
export const NOGO_RADIUS_STEPS = [15, 25, 40, 60, 80, 120, 160, 250];
export const MAX_SAFE = 4;
export const SAFE_RADIUS_STEPS = [10, 15, 20, 30, 40, 60];

export interface Preset {
  id: string;
  name: string;
  blurb: string;
  patch: Partial<Settings> & { radius?: number };
}

export const PRESETS: Preset[] = [
  {
    id: 'quick',
    name: 'Quick test',
    blurb: '10 min · ping every 1 · 150 m',
    patch: { roundMin: 10, pingMin: 1, headStartMin: 1, radius: 150, zoneBehaviour: 'shrink', shrink: { startMin: 4, everyMin: 2, finalPct: 50, endSpot: 'centre' } },
  },
  {
    id: 'standard',
    name: 'Standard',
    blurb: '30 min · ping every 4 · 400 m',
    patch: { roundMin: 30, pingMin: 4, headStartMin: 2, radius: 400, zoneBehaviour: 'shrink', shrink: { startMin: 10, everyMin: 4, finalPct: 40, endSpot: 'centre' } },
  },
  {
    id: 'park',
    name: 'Big park',
    blurb: '60 min · ping every 5 · 800 m',
    patch: { roundMin: 60, pingMin: 5, headStartMin: 3, radius: 800, zoneBehaviour: 'shrink', shrink: { startMin: 20, everyMin: 5, finalPct: 35, endSpot: 'centre' } },
  },
  {
    id: 'citywide',
    name: 'Citywide',
    blurb: '90 min · ping every 7 · 1.5 km',
    patch: { roundMin: 90, pingMin: 7, headStartMin: 5, radius: 1500, zoneBehaviour: 'shrink', shrink: { startMin: 30, everyMin: 7, finalPct: 30, endSpot: 'random' } },
  },
];

/** Shrink timing that suits a round length (the host only chooses whether the zone shrinks). */
export function autoShrink(roundMin: number, cur?: ShrinkRule): ShrinkRule {
  return { endSpot: cur?.endSpot === 'random' ? 'random' : 'centre', startMin: Math.max(1, Math.round(roundMin / 3)), everyMin: Math.max(1, Math.round(roundMin / 8)), finalPct: 40 };
}

/** Surge timing that suits a round length. */
export function autoSurge(roundMin: number): SurgeRule {
  return { everyMin: Math.min(10, Math.max(2, Math.round(roundMin / 6))), keepPct: 65 };
}

/**
 * The house rules the host can change are only the ones that matter (round length, head start, pings, zone shrink,
 * taggers, drops, host plays, units). Everything else is set to sensible values that follow the round length, so a
 * game saved by an older version can't carry a hidden odd rule.
 */
export function simplifySettings(s: Settings): Settings {
  const d = defaultSettings();
  return {
    ...s,
    tagRule: d.tagRule,
    outExposeSec: d.outExposeSec,
    outCatchSec: d.outCatchSec,
    endgameRush: true,
    voice: d.voice,
    shrink: autoShrink(s.roundMin, s.shrink),
    surge: autoSurge(s.roundMin),
    undercover: { ...d.undercover, agents: s.undercover?.agents ?? 0, quests: s.undercover?.quests ?? d.undercover.quests },
  };
}

/**
 * Small groups (2 to 5 players) get rules tuned to their size, with no extra settings: the game counts the players
 * when the round starts. One tagger chasing a few runners across a big zone can drag, so pings come sooner and the
 * zone closes in tighter. In Undercover, a small crew gets fewer quests and the agents must catch every crew member.
 */
export const SMALL_GROUP = {
  maxPlayers: 5,
  /** The host's ping gap is multiplied by this (never below 1 minute). */
  pingFactor: { 2: 0.6, 3: 0.7, 4: 0.75, 5: 0.85 } as Record<number, number>,
  /** A shrinking zone closes to this % of its size (40% for bigger groups), starting a quarter of the way in. */
  shrinkFinalPct: { 2: 25, 3: 25, 4: 30, 5: 35 } as Record<number, number>,
  /** Each surge keeps this % of the zone (65% for bigger groups). */
  surgeKeepPct: { 2: 55, 3: 55, 4: 60, 5: 60 } as Record<number, number>,
} as const;

export function isSmallGroup(players: number): boolean {
  return players >= 2 && players <= SMALL_GROUP.maxPlayers;
}

/** The rules a round actually plays with for this many players (the host's settings, tuned for small groups). */
export function tuneForPlayers(s: Settings, players: number | undefined): Settings {
  if (!players || !isSmallGroup(players)) return s;
  const n = players;
  if (s.mode === 'undercover') {
    return { ...s, undercover: { ...s.undercover, quests: Math.max(1, Math.min(s.undercover.quests, n)) } };
  }
  const out: Settings = { ...s, shrink: { ...s.shrink }, surge: { ...s.surge } };
  if (s.pingMin > 0) out.pingMin = Math.max(Math.min(1, s.pingMin), Math.round(s.pingMin * SMALL_GROUP.pingFactor[n]));
  if (s.mode === 'surge') out.surge.keepPct = Math.min(s.surge.keepPct, SMALL_GROUP.surgeKeepPct[n]);
  else if (s.zoneBehaviour === 'shrink') {
    out.shrink.finalPct = Math.min(s.shrink.finalPct, SMALL_GROUP.shrinkFinalPct[n]);
    out.shrink.startMin = Math.min(s.shrink.startMin, Math.max(1, Math.round(s.roundMin / 4)));
  }
  return out;
}

/** What small-group tuning changed, in words for the round-start message ("" when nothing changed). */
export function tuningNote(s: Settings, players: number): string {
  const t = tuneForPlayers(s, players);
  if (t === s) return '';
  const bits: string[] = [];
  if (t.pingMin !== s.pingMin) bits.push(`pings every ${t.pingMin} min`);
  if (s.zone.kind !== 'none' && s.mode === 'surge' && t.surge.keepPct !== s.surge.keepPct) bits.push('tighter surges');
  if (s.zone.kind !== 'none' && s.mode !== 'surge' && s.zoneBehaviour === 'shrink' && t.shrink.finalPct !== s.shrink.finalPct) bits.push(`zone closes to ${t.shrink.finalPct}%`);
  if (s.mode === 'undercover') {
    if (t.undercover.quests !== s.undercover.quests) bits.push(`${t.undercover.quests} quests`);
    bits.push('agents must catch the whole crew');
  }
  return bits.length ? `Small game: ${bits.join(', ')}.` : '';
}

export function applyPreset(s: Settings, p: Preset): Settings {
  const { radius, ...rest } = p.patch;
  const next: Settings = { ...s, ...rest, shrink: { ...s.shrink, ...(rest.shrink || {}) } } as Settings;
  if (radius && next.zone.kind === 'circle') next.zone = { ...next.zone, r: radius };
  return next;
}

export const MODES: { id: Mode; name: string; tagline: string; rules: string }[] = [
  {
    id: 'classic',
    name: 'Classic',
    tagline: 'Taggers hunt. Runners survive.',
    rules: 'Tagged runners are out and watch the rest live. Taggers win by catching every runner. Runners win if anyone is still free at the end.',
  },
  {
    id: 'infection',
    name: 'Infection',
    tagline: 'Every tag grows the hunt.',
    rules: 'Tagged runners switch sides and start tagging. The last runners standing win when time runs out.',
  },
  {
    id: 'surge',
    name: 'Surge',
    tagline: 'The zone jumps without mercy.',
    rules: 'Every few minutes the zone surges to a smaller spot somewhere inside it. Get there or get exposed.',
  },
  {
    id: 'undercover',
    name: 'Undercover',
    tagline: 'One of you is secretly a tagger.',
    rules: 'Everyone looks like a runner. Agents tag in secret from close range. The crew finish quests at spots on the map, call huddles and vote agents out.',
  },
];

export function modeName(m: Mode): string {
  return MODES.find((x) => x.id === m)?.name ?? m;
}

function clampStep(v: number, steps: number[]): number {
  if (!Number.isFinite(v)) return steps[0];
  let best = steps[0];
  for (const s of steps) if (Math.abs(s - v) < Math.abs(best - v)) best = s;
  return best;
}

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);

export function validZone(z: ZoneShape): string | null {
  if (z.kind === 'none') return null;
  if (z.kind === 'circle') {
    if (!isFinite(z.c.lat) || !isFinite(z.c.lng)) return 'Zone centre is missing';
    if (z.r < 50 || z.r > 5000) return 'Zone radius must be between 50 m and 5 km';
    return null;
  }
  if (z.pts.length < 3) return 'Draw at least 3 corners';
  if (z.pts.length > MAX_POLY_POINTS) return `Use at most ${MAX_POLY_POINTS} corners`;
  if (polygonSpan(z.pts) > MAX_POLY_SPAN_M) return 'Drawn zones can be up to 6 km across';
  if (polygonSelfIntersects(z.pts)) return 'Zone edges cross each other';
  return null;
}

/** Merge a patch into settings, clamping every value to an allowed range. */
export function mergeSettings(cur: Settings, patch: Partial<Settings>): Settings {
  const n: Settings = {
    ...cur,
    ...patch,
    shrink: { ...cur.shrink, ...(patch.shrink || {}) },
    surge: { ...cur.surge, ...(patch.surge || {}) },
    undercover: { ...cur.undercover, ...(patch.undercover || {}) },
  };
  if (!['classic', 'infection', 'surge', 'undercover'].includes(n.mode)) n.mode = 'classic';
  n.roundMin = clamp(n.roundMin, 1, 240);
  n.pingMin = n.pingMin <= 0 ? 0 : clamp(n.pingMin, 0.1, 60);
  n.headStartMin = clamp(n.headStartMin, 0, 30);
  n.taggers = clamp(Math.round(n.taggers), 0, 50);
  n.outExposeSec = clamp(Math.round(n.outExposeSec), 0, 600);
  n.outCatchSec = clamp(Math.round(n.outCatchSec), 0, 1800);
  if (!['confirm', 'code', 'both'].includes(n.tagRule)) n.tagRule = 'both';
  if (!['off', 'taggers', 'all'].includes(n.voice)) n.voice = 'taggers';
  if (!['fixed', 'shrink'].includes(n.zoneBehaviour)) n.zoneBehaviour = 'fixed';
  n.shrink.startMin = clamp(n.shrink.startMin, 0, 240);
  n.shrink.everyMin = clamp(n.shrink.everyMin, 1, 60);
  n.shrink.finalPct = clamp(Math.round(n.shrink.finalPct), 10, 90);
  if (!['centre', 'random', 'placed'].includes(n.shrink.endSpot)) n.shrink.endSpot = 'centre';
  n.surge.everyMin = clamp(n.surge.everyMin, 1, 30);
  n.surge.keepPct = clamp(Math.round(n.surge.keepPct), 40, 85);
  const u = n.undercover;
  u.agents = clamp(Math.round(u.agents), 0, 10);
  u.quests = clamp(Math.round(u.quests), 1, 12);
  u.huddles = clamp(Math.round(u.huddles), 0, 5);
  u.tagCooldownSec = clamp(Math.round(u.tagCooldownSec), 10, 600);
  u.tagRangeM = clamp(Math.round(u.tagRangeM), 5, 60);
  u.voteSec = clamp(Math.round(u.voteSec), 20, 180);
  if (n.zone.kind === 'circle') n.zone = { kind: 'circle', c: { lat: +n.zone.c.lat, lng: +n.zone.c.lng }, r: clamp(n.zone.r, 50, 5000) };
  if (n.zone.kind === 'poly') n.zone = { kind: 'poly', pts: n.zone.pts.slice(0, MAX_POLY_POINTS).map((p) => ({ lat: +p.lat, lng: +p.lng })) };
  n.units = n.units === 'imperial' ? 'imperial' : 'metric';
  n.endgameRush = !!n.endgameRush;
  n.drops = !!n.drops;
  n.hostPlays = n.hostPlays !== false;
  n.pickTaggers = !!n.pickTaggers;
  n.nogo = (Array.isArray(n.nogo) ? n.nogo : [])
    .filter((z) => z && (z.kind === 'circle' || z.kind === 'poly'))
    .slice(0, MAX_NOGO)
    .map((z): ZoneShape =>
      z.kind === 'circle'
        ? { kind: 'circle', c: { lat: +z.c.lat, lng: +z.c.lng }, r: clamp(z.r, 10, 500) }
        : { kind: 'poly', pts: (z as any).pts.slice(0, MAX_POLY_POINTS).map((p: any) => ({ lat: +p.lat, lng: +p.lng })) },
    )
    .filter((z) => (z.kind === 'circle' ? isFinite(z.c.lat) && isFinite(z.c.lng) : z.kind === 'poly' && z.pts.length >= 3 && z.pts.every((p) => isFinite(p.lat) && isFinite(p.lng))));
  n.safe = (Array.isArray(n.safe) ? n.safe : [])
    .filter((z) => z && z.kind === 'circle' && z.c && isFinite(+z.c.lat) && isFinite(+z.c.lng))
    .slice(0, MAX_SAFE)
    .map((z): ZoneShape => ({ kind: 'circle', c: { lat: +(z as any).c.lat, lng: +(z as any).c.lng }, r: clamp(+(z as any).r, 10, 60) }));
  return n;
}

export { clampStep };
