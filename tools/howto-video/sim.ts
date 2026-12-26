// The example game in the how-to-play video: six players in Battersea Park, refereed by the app's own engine.
// Nothing here is faked: every ping, tag, shrink and point comes from GameRoom. This file only says who is where,
// and when they press things.
import { GameRoom } from '../../src/engine/room';
import type { Command, Fix, LatLng, PlayerView, RoomState, Settings, ZoneShape } from '../../src/engine/types';
import routes from './routes.json';

export type Pid = 'maya' | 'leo' | 'zara' | 'sam' | 'kai' | 'ava';
export const CAST: { id: Pid; name: string; emoji: string; color: string; tagger?: boolean }[] = [
  { id: 'maya', name: 'Maya', emoji: 'fox', color: '#FF8A00' },
  { id: 'leo', name: 'Leo', emoji: 'astro', color: '#3D7BFF' },
  { id: 'zara', name: 'Zara', emoji: 'cat', color: '#B45CFF' },
  { id: 'sam', name: 'Sam', emoji: 'bunny', color: '#16C47F' },
  { id: 'kai', name: 'Kai', emoji: 'ninja', color: '#FF4D8D', tagger: true },
  { id: 'ava', name: 'Ava', emoji: 'shark', color: '#00B8D9', tagger: true },
];
export const CODE = 'K7Q2MX';

// ---------- the ground ----------
const REF: LatLng = { lat: 51.4794, lng: -0.1565 };
const KY = 111_195;
const KX = 111_320 * Math.cos((REF.lat * Math.PI) / 180);
/** Metres east and north of the middle of the park, as a map position. */
export const at = (x: number, y: number): LatLng => ({ lat: REF.lat + y / KY, lng: REF.lng + x / KX });
export const xy = (p: LatLng): [number, number] => [(p.lng - REF.lng) * KX, (p.lat - REF.lat) * KY];

export const SPOT = { start: [-107, -42], centre: [-60, 0], lake: [36, -216], safe: [-198, 91], drop: [0, 27], bandstand: [-114, -10] } as const;
export const ZONE: ZoneShape = { kind: 'circle', c: at(...SPOT.centre), r: 300 };
export const NOGO: ZoneShape = { kind: 'circle', c: at(...SPOT.lake), r: 80 };
export const SAFE: ZoneShape = { kind: 'circle', c: at(...SPOT.safe), r: 20 };

// ---------- who is where ----------
export type Leg = [number, number, number];
const R = routes as unknown as Record<Pid, Leg[]>;
export const mmss = (s: string) => {
  const [m, x] = s.split(':').map(Number);
  return m * 60 + x;
};
/** Walks a list of [seconds, metres east, metres north] points; where someone is at time t. */
export function along(p: Leg[], t: number): [number, number] {
  if (t <= p[0][0]) return [p[0][1], p[0][2]];
  let lo = 0;
  let hi = p.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (p[mid][0] <= t) lo = mid;
    else hi = mid - 1;
  }
  const a = p[lo];
  const b = p[lo + 1];
  if (!b) return [a[1], a[2]];
  const k = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]);
  return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
export const posOf = (pid: Pid, t: number) => along(R[pid], t);
/** A game where everyone follows these points instead (the clips of the other modes). */
export const follow = (routes: Record<Pid, Leg[]>) => (pid: Pid, t: number) => along(routes[pid], t);

// ---------- the game ----------
export interface Beat {
  id: string;
  g: number;
  run: (s: Sim) => void;
}

export interface SimOptions {
  settings?: Partial<Settings>;
  seed: number;
  beats?: Beat[];
  /** Beats a scene plays out on screen itself, so the clock doesn't. */
  skip?: string[];
  /** Positions other than the main story's (the clips of the other modes). */
  pos?: (pid: Pid, t: number) => [number, number];
}

/** 14:00 on a Saturday in May. */
export const START_WALL = Date.UTC(2027, 4, 15, 13, 0, 0);

export class Sim {
  room: GameRoom;
  /** Wall clock (ms) of the example game. */
  now = START_WALL - 180_000;
  beats: Beat[];
  done = new Set<string>();
  private pos: (pid: Pid, t: number) => [number, number];
  private lastFixAt = -1e9;

  constructor(o: SimOptions) {
    const host = CAST[0];
    this.pos = o.pos ?? posOf;
    this.room = new GameRoom({ code: CODE, hostId: host.id, host: { name: host.name, emoji: host.emoji, color: host.color }, now: this.now, seed: o.seed, settings: o.settings });
    this.beats = (o.beats ?? []).filter((b) => !o.skip?.includes(b.id)).sort((a, b) => a.g - b.g);
  }

  join(...ids: Pid[]) {
    for (const id of ids) {
      const c = CAST.find((x) => x.id === id)!;
      this.room.join(id, { name: c.name, emoji: c.emoji, color: c.color }, this.now);
      this.room.apply(id, { t: 'gps', q: 'ok' }, this.now);
    }
    this.fixes(true);
  }

  joinAll() {
    this.join('leo', 'zara', 'sam', 'kai', 'ava');
  }

  /** Game time in seconds: 0 when the host presses Start, negative before that. */
  get g(): number {
    return this.room.s.startedAt != null ? this.room.gameNow(this.now) / 1000 : -1;
  }

  /** Where a player is at a game time, in metres. */
  whereAt(pid: Pid, g: number): [number, number] {
    return this.pos(pid, g);
  }
  where(pid: Pid): [number, number] {
    return this.pos(pid, Math.max(0, this.g));
  }
  xyOf(p: LatLng): [number, number] {
    return xy(p);
  }
  speed(pid: Pid): number {
    const a = this.pos(pid, this.g - 0.5);
    const b = this.pos(pid, this.g + 0.5);
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  }

  /** What a phone's GPS would report at a game time. */
  fixAt(pid: Pid, g: number): Fix {
    const [x, y] = this.pos(pid, g);
    const p = at(x, y);
    const a = this.pos(pid, g - 0.6);
    const b = this.pos(pid, g + 0.6);
    const spd = Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.2;
    return { lat: p.lat, lng: p.lng, acc: 5, t: this.now, spd, ...(spd > 0.4 ? { hdg: ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360 } : {}) };
  }
  fixOf(pid: Pid): Fix {
    return this.fixAt(pid, Math.max(0, this.g));
  }

  private fixes(force = false) {
    if (!force && this.now - this.lastFixAt < 200) return;
    this.lastFixAt = this.now;
    for (const p of this.room.players()) this.room.updateFix(p.id, this.fixOf(p.id as Pid), this.now);
  }

  send(pid: Pid, cmd: Command) {
    return this.room.apply(pid, cmd, this.now);
  }

  start() {
    const r = this.send('maya', { t: 'start' });
    if (!r.ok) throw new Error(`the example game did not start: ${r.msg ?? r.error}`);
    this.fixes(true);
  }

  /** Move the clock on, a second at a time at most, so pings and the zone happen exactly when they should. */
  advance(ms: number) {
    const end = this.now + ms;
    while (this.now < end) {
      this.now = Math.min(end, this.now + 1000 - (this.now % 1000) || end);
      this.fixes();
      this.room.tick(this.now);
      for (const b of this.beats) {
        if (this.done.has(b.id) || this.g < b.g) continue;
        this.done.add(b.id);
        b.run(this);
      }
    }
  }

  advanceTo(g: number) {
    if (g > this.g + 0.0005) this.advance(Math.round((g - this.g) * 1000));
  }

  view(pid: Pid): PlayerView {
    return this.room.viewFor(pid, this.now);
  }

  /** The next round's taggers are drawn at random: move the dice on until this player is one of them. */
  drawTagger(pid: Pid) {
    const r = this.room as unknown as { s: RoomState; rng: { next(): number; state: number } };
    for (let i = 0; i < 60; i++) {
      const trial = GameRoom.restore(structuredClone(this.room.toJSON()));
      trial.apply('maya', { t: 'rematch' }, this.now);
      if (trial.activeTaggers().some((p) => p.id === pid)) return;
      r.rng.next();
      r.s.rng = r.rng.state;
    }
  }

  code(pid: Pid): string {
    return this.room.player(pid)!.tagCode;
  }
}

/** Only one quest drop in the story, where Leo can get it, so the map stays easy to read. */
const DROP_G = mmss('7:00');

/** What the players press during the example round, by game time. */
export const STORY: Beat[] = [
  { id: 'no-drops', g: 0.1, run: (s) => void (s.room.s.nextDropG = 1e12) },
  { id: 'drop', g: DROP_G - 1, run: (s) => void (s.room.s.nextDropG = DROP_G * 1000) },
  {
    id: 'drop-here',
    g: DROP_G,
    run: (s) => {
      const d = s.room.s.drops[s.room.s.drops.length - 1];
      if (d) Object.assign(d, { at: at(...SPOT.drop), for: 'runner', power: 'ghost' });
      s.room.s.nextDropG = 1e12;
      const line = s.room.s.feed.findLast((f) => f.kind === 'drop');
      if (line) line.text = line.text.replace(/First of the \w+/, 'First of the runners');
    },
  },
  { id: 'sam-tag', g: mmss('4:13'), run: (s) => void s.send('sam', { t: 'scanTag', code: s.code('kai'), qr: true }) },
  { id: 'ghost', g: mmss('9:41'), run: (s) => void s.send('leo', { t: 'power', power: 'ghost' }) },
  { id: 'zara-tag', g: mmss('13:21'), run: (s) => void s.send('zara', { t: 'scanTag', code: s.code('ava'), qr: true }) },
  { id: 'leo-tag', g: mmss('30:21'), run: (s) => void s.send('leo', { t: 'scanTag', code: s.code('kai'), qr: true }) },
];

export const RULES_FOR_STORY: Partial<Settings> = { mode: 'classic', zone: ZONE, nogo: [NOGO], safe: [SAFE], drops: true, roundMin: 30, headStartMin: 2, pingMin: 4 };
