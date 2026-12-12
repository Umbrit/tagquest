// Bot players: practice rounds on your own, or fill out a small group.
// Bots only use what a real player would know: taggers chase pings (and anyone they can "see"
// within ~45 m), runners hide, move after pings and run when a tagger gets close.
import type { GameRoom } from './room';
import type { LatLng, PlayerState, ZoneShape } from './types';
import type { Rng } from './rng';
import { bearing, haversine, offset } from './geo';
import { isInside, randomPointInside, zoneAt, zoneCentre, zoneRadius } from './zone';

const SIGHT_M = 45;
const DANGER_M = 60;

function moveToward(b: PlayerState, target: LatLng, speed: number, dt: number, now: number) {
  if (!b.fix) return;
  const d = haversine(b.fix, target);
  const step = Math.min(d, speed * dt);
  if (step <= 0.01) return;
  const p = offset(b.fix, step, bearing(b.fix, target));
  const prev = b.fix;
  b.fix = { lat: p.lat, lng: p.lng, acc: 5, t: now, spd: speed, hdg: bearing(prev, target) };
  b.distanceM += step;
  if (speed > b.topSpeed) b.topSpeed = speed;
  const last = b.trail[b.trail.length - 1];
  if (!last || haversine(last, b.fix) >= 8 || now - last.t > 20_000) b.trail.push(b.fix);
}

function pickInside(shape: ZoneShape, rng: Rng, from?: LatLng, minDist = 0): LatLng | null {
  if (shape.kind === 'none') return from ? offset(from, rng.range(40, 150), rng.range(0, 360)) : null;
  const margin = Math.min(25, zoneRadius(shape) * 0.15);
  let best: LatLng | null = null;
  for (let i = 0; i < 12; i++) {
    const p = randomPointInside(shape, rng, margin);
    if (!p) return null;
    if (!from || haversine(from, p) >= minDist) return p;
    best = p;
  }
  return best;
}

export function stepBots(room: GameRoom, now: number, g: number, rng: Rng) {
  const s = room.s.settings;
  const stages = room.s.zoneStages;
  const { cur, next } = stages.length ? zoneAt(stages, g) : { cur: s.zone, next: undefined };
  const target: ZoneShape = next && g >= next.warnAt ? next.shape : cur;
  const players = room.players();
  const taggers = players.filter((p) => p.team === 'tagger' && p.status === 'free' && p.fix);
  const runners = players.filter((p) => p.team === 'runner' && p.status === 'free' && !p.agent && p.fix);
  const undercover = s.mode === 'undercover';

  for (const b of players) {
    if (!b.isBot || !b.fix || b.status === 'left') continue;
    const brain = (b.bot ??= { spd: 1.6, nextG: 0, lastWall: now });
    const dt = Math.min(5, Math.max(0, (now - (brain.lastWall ?? now)) / 1000));
    brain.lastWall = now;
    if (dt <= 0) continue;
    if (b.status === 'caught') continue; // out: stand and watch

    // ---------- undercover ----------
    if (undercover) {
      if (room.s.phase !== 'hunt') continue;
      const quests = room.s.quests.filter((q) => !q.done);
      if (b.agent && b.status === 'free') {
        const cd = s.undercover.tagCooldownSec * 1000;
        const ready = b.lastTagG == null || g - b.lastTagG >= cd;
        if (ready && g > 30_000) {
          const crew = runners.filter((r) => haversine(r.fix!, b.fix!) <= s.undercover.tagRangeM);
          if (crew.length) {
            const victim = crew[0];
            const witnesses = runners.filter((r) => r.id !== victim.id && haversine(r.fix!, b.fix!) <= 40).length;
            if (witnesses === 0 || rng.chance(0.15)) {
              room.apply(b.id, { t: 'utag', target: victim.id }, now);
              brain.wp = pickInside(cur, rng, b.fix, 80) ?? undefined;
              continue;
            }
          }
          // stalk the nearest crew member
          let best: PlayerState | undefined;
          let bd = Infinity;
          for (const r of runners) {
            const d = haversine(r.fix!, b.fix);
            if (d < bd) {
              bd = d;
              best = r;
            }
          }
          if (best && bd < 200) {
            moveToward(b, best.fix!, brain.spd + 0.6, dt, now);
            continue;
          }
        }
        // fake doing quests
        const q = quests[0];
        if (q && haversine(b.fix, q.at) > 12) moveToward(b, q.at, brain.spd, dt, now);
        continue;
      }
      // crew (alive or ghost): do the nearest quest
      let best = quests[0];
      let bd = best ? haversine(b.fix, best.at) : Infinity;
      for (const q of quests) {
        const d = haversine(b.fix, q.at);
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
      if (best && bd > 6) moveToward(b, best.at, brain.spd, dt, now);
      continue;
    }

    if (b.status !== 'free') continue;

    // ---------- taggers ----------
    if (b.team === 'tagger') {
      if (room.s.phase === 'headstart') continue; // no peeking
      let chase: PlayerState | undefined;
      let cd = Infinity;
      for (const r of runners) {
        const d = haversine(r.fix!, b.fix);
        if ((d <= SIGHT_M || r.exposed) && d < cd) {
          cd = d;
          chase = r;
        }
      }
      if (chase) {
        moveToward(b, chase.fix!, 3.3, dt, now);
        continue;
      }
      // head for the freshest ping of the nearest runner
      let wp: LatLng | undefined;
      let wd = Infinity;
      const latest: Record<string, LatLng> = {};
      for (const m of room.s.pings) latest[m.pid] = m.at;
      for (const r of runners) {
        const at = latest[r.id];
        if (!at) continue;
        const d = haversine(at, b.fix);
        if (d < wd) {
          wd = d;
          wp = at;
        }
      }
      if (wp && wd > 15) {
        moveToward(b, wp, Math.max(brain.spd, 1.8), dt, now);
        continue;
      }
      if (!brain.wp || haversine(brain.wp, b.fix) < 8 || g >= brain.nextG) {
        brain.wp = pickInside(cur, rng, b.fix, 40) ?? undefined;
        brain.nextG = g + rng.range(20_000, 60_000);
      }
      if (brain.wp) moveToward(b, brain.wp, brain.spd, dt, now);
      continue;
    }

    // ---------- runners ----------
    let danger: PlayerState | undefined;
    let dd = Infinity;
    for (const t of taggers) {
      const d = haversine(t.fix!, b.fix);
      if (d < dd) {
        dd = d;
        danger = t;
      }
    }
    if (room.s.phase === 'hunt' && danger && dd <= DANGER_M) {
      const away = offset(b.fix, 120, (bearing(danger.fix!, b.fix) + rng.range(-30, 30) + 360) % 360);
      const dest = target.kind === 'none' || isInside(target, away) ? away : pickInside(target, rng, danger.fix, 100) ?? away;
      moveToward(b, dest, 3.1, dt, now);
      brain.wp = dest;
      continue;
    }
    // stay inside (next) zone
    if (target.kind !== 'none' && !isInside(target, b.fix)) {
      if (!brain.wp || !isInside(target, brain.wp)) brain.wp = pickInside(target, rng) ?? zoneCentre(target) ?? undefined;
      if (brain.wp) moveToward(b, brain.wp, 2.6, dt, now);
      continue;
    }
    // move after being pinged
    const pinged = room.s.lastPingG != null && room.s.pings.some((m) => m.pid === b.id && m.pingG === room.s.lastPingG);
    if (pinged && brain.nextG < (room.s.lastPingG ?? 0) + 1) {
      brain.wp = pickInside(target, rng, b.fix, 90) ?? undefined;
      brain.nextG = g + rng.range(25_000, 70_000);
    }
    if (!brain.wp || haversine(brain.wp, b.fix) < 6) {
      if (g >= brain.nextG) {
        brain.wp = pickInside(target, rng, b.fix, 50) ?? undefined;
        brain.nextG = g + rng.range(20_000, 80_000); // hide a while after arriving
      } else continue;
    }
    if (brain.wp) moveToward(b, brain.wp, brain.spd, dt, now);
  }
}

/** Bots vote at the start of a huddle: usually skip, sometimes suspect someone. */
export function botVotes(room: GameRoom, now: number, rng: Rng) {
  const alive = room.players().filter((p) => p.status === 'free' && p.team);
  for (const b of alive) {
    if (!b.isBot) continue;
    const options = alive.filter((p) => p.id !== b.id && !(b.agent && p.agent));
    const target = rng.chance(0.55) || !options.length ? 'skip' : rng.pick(options).id;
    room.apply(b.id, { t: 'vote', target }, now);
  }
}
