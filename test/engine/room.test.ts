import { describe, expect, it } from 'vitest';
import { GameRoom, MIN } from '../../src/engine/room';
import { offset, haversine } from '../../src/engine/geo';
import type { Settings, Fix, PowerId } from '../../src/engine/types';
import { defaultSettings, simplifySettings, tuneForPlayers, tuningNote } from '../../src/engine/settings';

const C = { lat: 51.5073, lng: -0.1657 }; // Hyde Park
const T0 = Date.UTC(2026, 11, 12, 18, 0, 0);

function fixAt(dist: number, brg: number, t: number, acc = 5): Fix {
  const p = offset(C, dist, brg);
  return { lat: p.lat, lng: p.lng, acc, t };
}

function makeRoom(patch: Partial<Settings> = {}, n = 4, seed = 1234) {
  const room = new GameRoom({
    code: 'TESTQ7',
    hostId: 'host',
    host: { name: 'Host', emoji: '🦊', color: '#3D7BFF' },
    now: T0,
    seed,
    settings: { zone: { kind: 'circle', c: C, r: 400 }, roundMin: 20, pingMin: 4, headStartMin: 2, zoneBehaviour: 'fixed', ...patch },
  });
  const ids = ['host'];
  for (let i = 1; i < n; i++) {
    const id = `p${i}`;
    expect(room.join(id, { name: `Player ${i}`, emoji: '🐸', color: '#16C47F' }, T0).ok).toBe(true);
    ids.push(id);
  }
  for (const id of ids) room.updateFix(id, fixAt(10 * ids.indexOf(id), 90, T0), T0);
  return { room, ids };
}

/** Advance the clock in 1 s steps, keeping everyone's fix fresh at their current spot. */
function run(room: GameRoom, from: number, ms: number, step = 1000, keepFresh = true) {
  let t = from;
  const end = from + ms;
  while (t < end) {
    t = Math.min(end, t + step);
    if (keepFresh)
      for (const p of room.players()) if (p.fix && p.status !== 'left') room.updateFix(p.id, { ...p.fix, t }, t);
    room.tick(t);
  }
  return t;
}

describe('lobby', () => {
  it('lets players join, set prefs and the host change rules', () => {
    const { room } = makeRoom();
    expect(room.players().length).toBe(4);
    expect(room.apply('p1', { t: 'pref', pref: 'tagger' }, T0).ok).toBe(true);
    expect(room.apply('p1', { t: 'settings', patch: { roundMin: 45 } }, T0).ok).toBe(false);
    expect(room.apply('host', { t: 'settings', patch: { roundMin: 45 } }, T0).ok).toBe(true);
    expect(room.settings.roundMin).toBe(45);
    const bad = room.apply('host', { t: 'settings', patch: { zone: { kind: 'poly', pts: [C] } } }, T0);
    expect(bad.ok).toBe(false);
    expect(bad.msg).toMatch(/corners/);
  });
  it('removes and bans kicked players', () => {
    const { room } = makeRoom();
    expect(room.apply('host', { t: 'kick', pid: 'p2' }, T0).ok).toBe(true);
    expect(room.player('p2')).toBeUndefined();
    expect(room.join('p2', { name: 'Back', emoji: '🐸', color: '#000000' }, T0).ok).toBe(false);
    expect(room.apply('host', { t: 'kick', pid: 'host' }, T0).ok).toBe(false);
  });
  it('needs a zone for Surge and Undercover', () => {
    for (const mode of ['surge', 'undercover'] as const) {
      const { room } = makeRoom({ mode, zone: { kind: 'none' } }, 4);
      const r = room.apply('host', { t: 'start' }, T0);
      expect(r.ok).toBe(false);
      expect(r.error).toBe('needs-zone');
    }
    const { room } = makeRoom({ mode: 'classic', zone: { kind: 'none' } }, 4);
    expect(room.apply('host', { t: 'start' }, T0).ok).toBe(true);
  });
  it('needs at least two players to start', () => {
    const room = new GameRoom({ code: 'AAAAAA', hostId: 'h', host: { name: 'H', emoji: 'x', color: '#000000' }, now: T0, settings: { zone: { kind: 'circle', c: C, r: 300 } } });
    const r = room.apply('h', { t: 'start' }, T0);
    expect(r.ok).toBe(false);
    expect(r.msg).toMatch(/at least 2/);
    expect(room.join('p', { name: 'P', emoji: 'x', color: '#000000' }, T0).ok).toBe(true);
    expect(room.apply('h', { t: 'start' }, T0).ok).toBe(true);
  });
  it('rejects too many players and filters names', () => {
    const room = new GameRoom({ code: 'AAAAAA', hostId: 'h', host: { name: 'H', emoji: 'x', color: '#000000' }, now: T0, maxPlayers: 3 });
    expect(room.join('a', { name: 'sh1thead', emoji: 'x', color: '#000000' }, T0).ok).toBe(true);
    expect(room.player('a')!.name).toBe('Player');
    expect(room.join('b', { name: 'B', emoji: 'x', color: '#000000' }, T0).ok).toBe(true);
    expect(room.join('c', { name: 'C', emoji: 'x', color: '#000000' }, T0).ok).toBe(false);
  });
});

describe('teams', () => {
  it('auto-picks a sensible number of taggers and honours host choices', () => {
    for (const [n, expected] of [
      [2, 1],
      [4, 1],
      [6, 2],
      [8, 2],
      [12, 3],
    ] as const) {
      const { room } = makeRoom({}, n, n * 7);
      expect(room.apply('host', { t: 'start' }, T0).ok).toBe(true);
      const taggers = room.players().filter((p) => p.team === 'tagger').length;
      expect(taggers).toBe(expected);
      expect(room.players().filter((p) => p.team === 'runner').length).toBe(n - expected);
    }
    // Random: the host's number counts, and nobody can pick their own side.
    const { room } = makeRoom({ taggers: 2 }, 5);
    room.apply('p3', { t: 'pref', pref: 'tagger' }, T0);
    room.apply('host', { t: 'start' }, T0);
    expect(room.players().filter((p) => p.team === 'tagger').length).toBe(2);
  });
  it('random taggers ignore what players would like', () => {
    let p3Tagger = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { room } = makeRoom({}, 4, seed);
      room.apply('p3', { t: 'pref', pref: 'tagger' }, T0);
      room.apply('host', { t: 'start' }, T0);
      expect(room.players().filter((p) => p.team === 'tagger').length).toBe(1);
      if (room.player('p3')!.team === 'tagger') p3Tagger++;
    }
    // One tagger in four: p3 should get it about a quarter of the time, not every time.
    expect(p3Tagger).toBeGreaterThan(2);
    expect(p3Tagger).toBeLessThan(16);
  });
  it('lets the host pick the taggers', () => {
    const { room } = makeRoom({ pickTaggers: true }, 5);
    let r = room.apply('host', { t: 'start' }, T0);
    expect(r.ok).toBe(false);
    expect(r.error).toBe('no-taggers');
    expect(room.apply('p1', { t: 'assign', pid: 'p3', team: 'tagger' }, T0).ok).toBe(false);
    room.apply('host', { t: 'assign', pid: 'p3', team: 'tagger' }, T0);
    room.apply('host', { t: 'assign', pid: 'p1', team: 'tagger' }, T0);
    room.apply('host', { t: 'assign', pid: 'p1', team: null }, T0);
    r = room.apply('host', { t: 'start' }, T0);
    expect(r.ok).toBe(true);
    expect(room.players().filter((p) => p.team === 'tagger').map((p) => p.id)).toEqual(['p3']);
  });
  it("won't start with everyone picked as a tagger", () => {
    const { room } = makeRoom({ pickTaggers: true }, 2);
    room.apply('host', { t: 'assign', pid: 'host', team: 'tagger' }, T0);
    room.apply('host', { t: 'assign', pid: 'p1', team: 'tagger' }, T0);
    const r = room.apply('host', { t: 'start' }, T0);
    expect(r.ok).toBe(false);
    expect(r.error).toBe('no-runners');
  });
  it('lets a non-playing host referee', () => {
    const { room } = makeRoom({ hostPlays: false }, 4);
    room.apply('host', { t: 'start' }, T0);
    expect(room.player('host')!.team).toBeNull();
    const v = room.viewFor('host', T0 + 1000);
    expect(v.live.filter((l) => l.why === 'spectator').length).toBe(3);
  });
});

describe('a classic round', () => {
  function startClassic(patch: Partial<Settings> = {}) {
    const { room, ids } = makeRoom({ pickTaggers: true, ...patch }, 4);
    room.apply('host', { t: 'assign', pid: 'host', team: 'tagger' }, T0);
    room.apply('host', { t: 'assign', pid: 'p1', team: 'runner' }, T0);
    room.apply('host', { t: 'assign', pid: 'p2', team: 'runner' }, T0);
    room.apply('host', { t: 'assign', pid: 'p3', team: 'runner' }, T0);
    expect(room.apply('host', { t: 'start' }, T0).ok).toBe(true);
    return { room, ids };
  }

  it('runs head start, then the hunt, with pings on schedule', () => {
    const { room } = startClassic();
    expect(room.s.phase).toBe('headstart');
    let t = run(room, T0, 2 * MIN - 1000);
    expect(room.s.phase).toBe('headstart');
    // runners spread out
    room.updateFix('p1', fixAt(150, 0, t), t);
    room.updateFix('p2', fixAt(200, 120, t), t);
    room.updateFix('p3', fixAt(250, 240, t), t);
    t = run(room, t, 1000);
    expect(room.s.phase).toBe('hunt');
    expect(room.s.pingCount).toBe(1);
    const tv = room.viewFor('host', t);
    expect(tv.pings.length).toBe(3);
    expect(tv.live.map((l) => l.pid)).toEqual(['host']); // taggers never see runners live
    const rv = room.viewFor('p1', t);
    expect(rv.pings.length).toBe(0);
    expect(rv.live.map((l) => l.pid).sort()).toEqual(['p1', 'p2', 'p3']); // runners see each other
    expect(rv.feed.some((f) => /Ping 1/.test(f.text))).toBe(true);
    expect(tv.feed.some((f) => /3 runners just lit up/.test(f.text))).toBe(true);
    t = run(room, t, 4 * MIN);
    expect(room.s.pingCount).toBe(2);
    expect(room.viewFor('p1', t).you.lastPing?.n).toBe(2);
  });

  it('sends one ping, not a burst, after the referee sleeps through several', () => {
    const { room } = startClassic({ pingMin: 1, roundMin: 30 });
    let t = run(room, T0, 2 * MIN + 1000);
    expect(room.s.pingCount).toBe(1);
    // the host's phone sleeps for 5 minutes, then wakes up
    t += 5 * MIN;
    room.tick(t);
    expect(room.s.pingCount).toBe(1); // waits a moment for fresh positions
    t = run(room, t, 6000);
    expect(room.s.pingCount).toBe(2); // then one ping, not five
    t = run(room, t, 30_000);
    expect(room.s.pingCount).toBe(2);
    // and pings carry on every minute
    t = run(room, t, 31_000);
    expect(room.s.pingCount).toBe(3);
  });

  it('credits a self-reported tag to the nearest tagger and ends with a sweep', () => {
    const { room } = startClassic();
    let t = run(room, T0, 2 * MIN + 1000);
    room.updateFix('host', fixAt(100, 0, t), t);
    room.updateFix('p1', fixAt(105, 0, t), t);
    expect(room.apply('p1', { t: 'tagged' }, t).ok).toBe(true);
    expect(room.player('p1')!.status).toBe('caught');
    expect(room.player('p1')!.caughtBy).toBe('host');
    expect(room.player('host')!.tags).toBe(1);
    // caught runner spectates everything
    const sv = room.viewFor('p1', t);
    expect(sv.live.length).toBe(4);
    // tag code
    const code = room.player('p2')!.tagCode;
    expect(room.apply('host', { t: 'tagCode', code: '000' }, t).ok).toBe(false);
    expect(room.apply('host', { t: 'tagCode', code }, t).ok).toBe(true);
    expect(room.player('p2')!.caughtHow).toBe('code');
    room.apply('p3', { t: 'tagged' }, t);
    expect(room.s.phase).toBe('over');
    expect(room.s.result!.winner).toBe('tagger');
    expect(room.s.result!.reason).toBe('sweep');
    expect(room.s.result!.standings[0].pid).toBe('host');
    expect(room.s.result!.standings[0].points).toBe(3 * 3 + 8);
  });

  it('locks tag codes after three misses', () => {
    const { room } = startClassic();
    const t = run(room, T0, 2 * MIN + 1000);
    for (let i = 0; i < 3; i++) room.apply('host', { t: 'tagCode', code: '1' }, t);
    const code = room.player('p2')!.tagCode;
    const r = room.apply('host', { t: 'tagCode', code }, t);
    expect(r.ok).toBe(false);
    expect(r.error).toBe('locked');
    expect(room.apply('host', { t: 'tagCode', code }, t + 61_000).ok).toBe(true);
  });

  it('refuses tags during the head start', () => {
    const { room } = startClassic();
    const r = room.apply('p1', { t: 'tagged' }, T0 + 1000);
    expect(r.ok).toBe(false);
  });

  it('runners win when time runs out', () => {
    const { room } = startClassic({ roundMin: 10 });
    const t = run(room, T0, 12 * MIN + 2000);
    expect(room.s.phase).toBe('over');
    expect(room.s.result!.winner).toBe('runner');
    const st = room.s.result!.standings.find((s) => s.pid === 'p1')!;
    expect(st.survivedMs).toBe(10 * MIN);
    expect(st.points).toBe(4 + 8);
    expect(t).toBeGreaterThan(T0);
  });

  it('exposes then catches runners outside the zone', () => {
    const { room } = startClassic({ outExposeSec: 30, outCatchSec: 120 });
    let t = run(room, T0, 2 * MIN + 1000);
    room.updateFix('p1', fixAt(520, 90, t), t);
    t = run(room, t, 1000);
    expect(room.player('p1')!.outSinceG).toBeDefined();
    expect(room.viewFor('p1', t).you.outOfZone).toBeDefined();
    t = run(room, t, 30_000);
    expect(room.player('p1')!.exposed).toBe(true);
    expect(room.viewFor('host', t).live.some((l) => l.pid === 'p1' && l.why === 'exposed')).toBe(true);
    // back in
    room.updateFix('p1', fixAt(100, 90, t), t);
    t = run(room, t, 1000);
    expect(room.player('p1')!.exposed).toBe(false);
    expect(room.player('p1')!.outSinceG).toBeUndefined();
    // out again for 2 minutes = caught
    room.updateFix('p1', fixAt(600, 90, t), t);
    t = run(room, t, 121_000);
    expect(room.player('p1')!.status).toBe('caught');
    expect(room.player('p1')!.caughtHow).toBe('zone');
    // The player hears why they're out (not "tagged"), once; everyone else gets a tidy sentence.
    const mine = room.viewFor('p1', t).feed.filter((f) => f.kind === 'tag').map((f) => f.text);
    expect(mine).toEqual(["You stayed outside the zone too long. You're out: watch the rest of the round live."]);
    expect(room.viewFor('p2', t).feed.some((f) => f.text === 'Player 1 stayed outside the zone too long and is out.')).toBe(true);
    expect(room.viewFor('p1', t).you.caughtHow).toBe('zone');
  });

  it('tells a tagged runner who got them, without a second pop-up', () => {
    const { room } = startClassic();
    const t = run(room, T0, 2 * MIN + 1000);
    expect(room.apply('host', { t: 'tagCode', code: room.player('p2')!.tagCode }, t).ok).toBe(true);
    const mine = room.viewFor('p2', t).feed.filter((f) => f.kind === 'tag').map((f) => f.text);
    expect(mine).toEqual(["Host tagged you. You're out: watch the rest of the round live."]);
    expect(room.viewFor('p1', t).feed.some((f) => f.text === 'Host tagged Player 2!')).toBe(true);
  });

  it('says why a tag code is refused before the hunt or while paused', () => {
    const { room } = startClassic();
    const code = room.player('p1')!.tagCode;
    expect(room.apply('host', { t: 'tagCode', code }, T0 + 1000).msg).toBe('Wait for the head start to end.');
    const t = run(room, T0, 2 * MIN + 1000);
    room.apply('host', { t: 'pause' }, t);
    expect(room.apply('host', { t: 'tagCode', code }, t + 1000).msg).toBe('The round is paused.');
  });

  it('shows when the zone will next shrink from the start, and the new edge from the warning', () => {
    const { room } = startClassic({ zoneBehaviour: 'shrink', shrink: { startMin: 5, everyMin: 4, finalPct: 50, endSpot: 'centre' } });
    const v = room.viewFor('p1', T0 + 1000);
    expect(v.zone.upcoming).toEqual({ atG: 7 * MIN, kind: 'shrink' });
    expect(v.zone.next).toBeUndefined();
    const t = run(room, T0, 6 * MIN + 1000);
    const v2 = room.viewFor('p1', t);
    expect(v2.zone.next?.atG).toBe(7 * MIN);
    expect(v2.feed.some((f) => f.text.startsWith('Zone shrinks in 1 min'))).toBe(true);
  });

  it('lets a player who left come back to watch, and play the next round', () => {
    const { room } = startClassic();
    const t = run(room, T0, 2 * MIN + 1000);
    room.apply('p3', { t: 'leave' }, t);
    expect(room.player('p3')!.status).toBe('left');
    expect(room.join('p3', { name: 'Player 3', emoji: 'owl', color: '#16C47F' }, t + 1000).ok).toBe(true);
    expect(room.player('p3')!.watching).toBe(true);
    expect(room.viewFor('p3', t + 1000).live.length).toBeGreaterThan(1);
    expect(room.participants().some((p) => p.id === 'p3')).toBe(false);
    room.apply('host', { t: 'end' }, t + 2000);
    room.apply('host', { t: 'lobby' }, t + 3000);
    expect(room.player('p3')?.status).toBe('free');
    // someone who left and doesn't come back is gone from the lobby
    const { room: r2 } = startClassic();
    const t2 = run(r2, T0, 2 * MIN + 1000);
    r2.apply('p3', { t: 'leave' }, t2);
    r2.apply('host', { t: 'end' }, t2 + 1000);
    // rejoining on the results screen keeps their seat for the next round
    expect(r2.join('p3', { name: 'Player 3', emoji: 'owl', color: '#16C47F' }, t2 + 2000).ok).toBe(true);
    r2.apply('host', { t: 'lobby' }, t2 + 3000);
    expect(r2.player('p3')?.status).toBe('free');
  });

  it('forgives GPS drift on the edge', () => {
    const { room } = startClassic();
    let t = run(room, T0, 2 * MIN + 1000);
    room.updateFix('p1', { ...fixAt(415, 90, t), acc: 20 }, t);
    t = run(room, t, 5000);
    expect(room.player('p1')!.outSinceG).toBeUndefined();
  });

  it('pauses for help and freezes the clock', () => {
    const { room } = startClassic();
    let t = run(room, T0, 3 * MIN);
    const g0 = room.gameNow(t);
    expect(room.apply('p2', { t: 'help', on: true }, t).ok).toBe(true);
    expect(room.s.paused?.reason).toBe('help');
    expect(room.viewFor('host', t).live.some((l) => l.pid === 'p2' && l.why === 'help')).toBe(true);
    t = run(room, t, 5 * MIN);
    expect(room.gameNow(t)).toBe(g0);
    expect(room.s.pingCount).toBe(1);
    room.apply('p2', { t: 'help', on: false }, t);
    expect(room.s.paused).toBeUndefined();
    t = run(room, t, 10_000);
    expect(room.gameNow(t)).toBe(g0 + 10_000);
  });

  it('lets the host pause, resume, end and go back to the lobby', () => {
    const { room } = startClassic();
    let t = run(room, T0, 60_000);
    expect(room.apply('p1', { t: 'pause' }, t).ok).toBe(false);
    expect(room.apply('host', { t: 'pause' }, t).ok).toBe(true);
    t = run(room, t, 60_000);
    expect(room.gameNow(t)).toBe(60_000);
    room.apply('host', { t: 'resume' }, t);
    t = run(room, t, 1000);
    expect(room.gameNow(t)).toBe(61_000);
    room.apply('host', { t: 'end' }, t);
    expect(room.s.phase).toBe('over');
    expect(room.s.result!.reason).toBe('host');
    expect(room.apply('host', { t: 'lobby' }, t).ok).toBe(true);
    expect(room.s.phase).toBe('lobby');
    expect(room.players().every((p) => p.team === null)).toBe(true);
    expect(room.apply('host', { t: 'start' }, t).ok).toBe(true);
    expect(room.s.round).toBe(2);
  });

  it('hosts can undo a disputed tag', () => {
    const { room } = startClassic();
    const t = run(room, T0, 2 * MIN + 1000);
    room.apply('p1', { t: 'tagged' }, t);
    expect(room.player('host')!.tags).toBe(1);
    expect(room.apply('host', { t: 'undoTag', pid: 'p1' }, t).ok).toBe(true);
    expect(room.player('p1')!.status).toBe('free');
    expect(room.player('host')!.tags).toBe(0);
  });

  it('lets the host settle a dispute by marking a runner as tagged', () => {
    const { room } = startClassic();
    const t = run(room, T0, 2 * MIN + 1000);
    expect(room.apply('p1', { t: 'hostTag', pid: 'p2' }, t).ok).toBe(false); // host only
    const r = room.apply('host', { t: 'hostTag', pid: 'p2' }, t);
    expect(r.ok).toBe(true);
    expect(room.player('p2')!.status).toBe('caught');
    expect(room.player('p2')!.caughtHow).toBe('host');
    expect(room.player('host')!.tags).toBe(0); // no tag credit for a ruling
    expect(room.apply('host', { t: 'hostTag', pid: 'p2' }, t).ok).toBe(false); // already out
    expect(room.apply('host', { t: 'undoTag', pid: 'p2' }, t).ok).toBe(true);
    expect(room.player('p2')!.status).toBe('free');
  });

  it('keeps chat on team channels and filters it', () => {
    const { room } = startClassic();
    const t = run(room, T0, 2 * MIN + 1000);
    room.apply('p1', { t: 'radio', text: 'Cover the canal, shit' }, t);
    const rv = room.viewFor('p2', t);
    const tv = room.viewFor('host', t);
    expect(rv.feed.some((f) => f.kind === 'chat' && f.text === 'Cover the canal, s***')).toBe(true);
    expect(tv.feed.some((f) => f.kind === 'chat')).toBe(false);
  });

  it('sends Everyone radio to every phone as an alert', () => {
    const { room } = startClassic();
    const t = run(room, T0, 2 * MIN + 1000);
    expect(room.apply('p1', { t: 'radio', text: 'Road closed by the gate', ch: 'all' }, t).ok).toBe(true);
    for (const id of ['host', 'p2', 'p3', 'p1']) {
      const f = room.viewFor(id, t).feed.find((x) => x.kind === 'chat' && x.text === 'Road closed by the gate');
      expect(f?.to).toBe('all');
      expect(f?.alert).toBe(true);
    }
    // Team radio stays on the team.
    room.apply('host', { t: 'radio', text: 'Go north', ch: 'team' }, t);
    expect(room.viewFor('p1', t).feed.some((x) => x.text === 'Go north')).toBe(false);
  });

  it('tells every phone when someone is tagged', () => {
    const { room } = startClassic();
    const t = run(room, T0, 2 * MIN + 1000);
    room.apply('p1', { t: 'tagged' }, t);
    for (const id of ['host', 'p2', 'p3']) expect(room.viewFor(id, t).feed.some((f) => f.kind === 'tag' && f.alert && /tagged Player 1/.test(f.text))).toBe(true);
    expect(room.viewFor('p1', t).feed.some((f) => f.kind === 'tag' && f.alert && /tagged you/.test(f.text))).toBe(true);
  });

  it('puts every player in the everyone audience, and each team in its own call', () => {
    const { room } = startClassic();
    expect(room.audiences('host')).toEqual({ pub: 'T', read: ['T', 'E'] });
    expect(room.audiences('p1')).toEqual({ pub: 'R', read: ['R', 'E'] });
    const t = run(room, T0, 2 * MIN + 1000);
    room.apply('p1', { t: 'tagged' }, t);
    // Out players move to the spectators' call.
    expect(room.audiences('p1').pub).toBe('S');
  });

  it('speeds pings up in the endgame', () => {
    const { room } = startClassic({ roundMin: 12, pingMin: 5, endgameRush: true });
    run(room, T0, 14 * MIN);
    // pings at 2:00 (hunt start), 7:00, then every minute in the last 5 min (9..13)
    expect(room.s.pingCount).toBeGreaterThanOrEqual(6);
  });
});

describe('infection', () => {
  it('turns tagged runners into taggers and still lets runners win on time', () => {
    const { room } = makeRoom({ mode: 'infection', roundMin: 10, pickTaggers: true }, 5);
    for (const id of ['p1', 'p2', 'p3', 'p4']) room.apply('host', { t: 'assign', pid: id, team: 'runner' }, T0);
    room.apply('host', { t: 'assign', pid: 'host', team: 'tagger' }, T0);
    room.apply('host', { t: 'start' }, T0);
    let t = run(room, T0, 2 * MIN + 1000);
    room.apply('p1', { t: 'tagged' }, t);
    expect(room.player('p1')!.team).toBe('tagger');
    expect(room.player('p1')!.status).toBe('free');
    expect(room.audiences('p1')).toEqual({ pub: 'T', read: ['T', 'E'] });
    const code = room.player('p2')!.tagCode;
    expect(room.apply('p1', { t: 'tagCode', code }, t).ok).toBe(true);
    expect(room.player('p2')!.team).toBe('tagger');
    // Only players who were turned can have their tag undone.
    const pv = room.viewFor('host', t).players;
    expect(pv.find((p) => p.id === 'p2')!.infected).toBe(true);
    expect(pv.find((p) => p.id === 'host')!.infected).toBeUndefined();
    const p2feed = room.viewFor('p2', t).feed.map((f) => f.text);
    expect(p2feed).toContain("Player 1 infected you! You're a tagger now. Go get them.");
    expect(p2feed.some((x) => x.startsWith('Player 1 infected Player 2'))).toBe(false);
    expect(room.viewFor('p3', t).feed.map((f) => f.text)).toContain('Player 1 infected Player 2. They are tagging now!');
    t = run(room, t, 10 * MIN);
    expect(room.s.result!.winner).toBe('runner');
    const p1 = room.s.result!.standings.find((s) => s.pid === 'p1')!;
    expect(p1.tags).toBe(1);
    expect(p1.startTeam).toBe('runner');
  });
});

describe('undercover', () => {
  function startUC(n = 5, seed = 9) {
    const { room } = makeRoom({ mode: 'undercover', roundMin: 20, headStartMin: 0, undercover: { agents: 1, quests: 3, huddles: 1, tagCooldownSec: 60, tagRangeM: 25, voteSec: 60 } }, n, seed);
    expect(room.apply('host', { t: 'start' }, T0).ok).toBe(true);
    return room;
  }
  it('picks secret agents that only other agents can see', () => {
    const room = startUC(6);
    const agents = room.players().filter((p) => p.agent);
    expect(agents.length).toBe(1);
    const crew = room.players().find((p) => !p.agent)!;
    const v = room.viewFor(crew.id, T0 + 1000);
    expect(v.players.every((p) => p.agent === undefined)).toBe(true);
    expect(v.players.every((p) => p.team === 'runner')).toBe(true);
    expect(v.you.tagCode).toBeUndefined();
    const av = room.viewFor(agents[0].id, T0 + 1000);
    expect(av.players.find((p) => p.id === agents[0].id)!.agent).toBe(true);
    expect(room.s.quests.length).toBe(3);
  });
  it("keeps the agents secret from ghosts, who still walk with the crew", () => {
    const room = startUC(6);
    const agent = room.players().find((p) => p.agent)!;
    const victim = room.players().find((p) => !p.agent)!;
    const t = T0 + 40_000;
    room.updateFix(agent.id, fixAt(0, 0, t), t);
    room.updateFix(victim.id, fixAt(10, 0, t), t);
    expect(room.apply(agent.id, { t: 'utag', target: victim.id }, t).ok).toBe(true);
    const gv = room.viewFor(victim.id, t + 1000);
    expect(gv.you.status).toBe('ghost');
    expect(gv.players.every((p) => p.agent === undefined)).toBe(true);
    expect(gv.players.every((p) => p.tags === 0)).toBe(true);
    expect(gv.counts.runnersFree).toBe(5);
    // the victim gets one message, the agent one, everyone else the news
    expect(gv.feed.filter((f) => f.kind === 'tag').length).toBe(1);
    expect(room.viewFor(agent.id, t + 1000).feed.filter((f) => f.kind === 'tag').map((f) => f.text)).toEqual([`You secretly tagged ${victim.name}.`]);
  });

  it('lets a referee who is not playing see who the agents are', () => {
    const { room } = makeRoom({ mode: 'undercover', headStartMin: 0, hostPlays: false, undercover: { agents: 1, quests: 3, huddles: 1, tagCooldownSec: 60, tagRangeM: 25, voteSec: 60 } }, 5, 9);
    expect(room.apply('host', { t: 'start' }, T0).ok).toBe(true);
    const v = room.viewFor('host', T0 + 1000);
    expect(v.players.filter((p) => p.agent).length).toBe(1);
  });

  it('turns crew outside the zone into ghosts and puts agents out, saying why', () => {
    const { room } = makeRoom({ mode: 'undercover', roundMin: 20, headStartMin: 0, outCatchSec: 30, undercover: { agents: 1, quests: 3, huddles: 1, tagCooldownSec: 60, tagRangeM: 25, voteSec: 60 } }, 6, 9);
    room.apply('host', { t: 'start' }, T0);
    const agent = room.players().find((p) => p.agent)!;
    const crew = room.players().find((p) => !p.agent)!;
    let t = T0 + 10_000;
    room.updateFix(crew.id, fixAt(600, 90, t), t);
    t = run(room, t, 32_000);
    expect(room.player(crew.id)!.status).toBe('ghost');
    expect(room.viewFor(crew.id, t).feed.some((f) => f.text.startsWith('You stayed outside the zone too long.'))).toBe(true);
    expect(room.viewFor(crew.id, t).feed.some((f) => /undercover agent/.test(f.text))).toBe(false);
    room.updateFix(agent.id, fixAt(600, 270, t), t);
    t = run(room, t, 32_000);
    expect(room.player(agent.id)!.status).toBe('caught');
    expect(room.s.result?.winner).toBe('crew');
  });

  it('does not tell undercover players the taggers are coming', () => {
    const { room } = makeRoom({ mode: 'undercover', roundMin: 20, headStartMin: 1, undercover: { agents: 1, quests: 3, huddles: 1, tagCooldownSec: 60, tagRangeM: 25, voteSec: 60 } }, 5, 9);
    room.apply('host', { t: 'start' }, T0);
    const t = run(room, T0, MIN + 2000);
    expect(room.s.phase).toBe('hunt');
    const texts = room.viewFor('p1', t).feed.map((f) => f.text);
    expect(texts.some((x) => /taggers are coming|Go hunt/.test(x))).toBe(false);
    expect(texts.some((x) => x.startsWith('Go! Quests are open'))).toBe(true);
  });

  it('verifies agent tags by distance and cooldown', () => {
    const room = startUC(5);
    const agent = room.players().find((p) => p.agent)!;
    const [v1, v2] = room.players().filter((p) => !p.agent);
    let t = T0 + 40_000;
    room.updateFix(agent.id, fixAt(0, 0, t), t);
    room.updateFix(v1.id, fixAt(100, 0, t), t);
    let r = room.apply(agent.id, { t: 'utag', target: v1.id }, t);
    expect(r.ok).toBe(false);
    expect(r.error).toBe('too-far');
    room.updateFix(v1.id, fixAt(15, 0, t), t);
    r = room.apply(agent.id, { t: 'utag', target: v1.id }, t);
    expect(r.ok).toBe(true);
    expect(room.player(v1.id)!.status).toBe('ghost');
    room.updateFix(v2.id, fixAt(10, 180, t), t);
    r = room.apply(agent.id, { t: 'utag', target: v2.id }, t + 5000);
    expect(r.error).toBe('cooldown');
    // crew cannot tag
    expect(room.apply(v2.id, { t: 'utag', target: agent.id }, t).ok).toBe(false);
    t += 1;
  });
  it('runs a huddle vote that can eject the agent', () => {
    const room = startUC(5, 21);
    const agent = room.players().find((p) => p.agent)!;
    const caller = room.players().find((p) => !p.agent)!;
    const t = T0 + 60_000;
    expect(room.apply(caller.id, { t: 'huddle' }, t).ok).toBe(true);
    expect(room.s.phase).toBe('huddle');
    const g = room.gameNow(t);
    for (const p of room.players()) if (p.status === 'free') room.apply(p.id, { t: 'vote', target: p.id === agent.id ? 'skip' : agent.id }, t + 1000);
    expect(room.s.huddle?.result?.ejected).toBe(agent.id);
    expect(room.s.huddle?.result?.wasAgent).toBe(true);
    // Everyone sees the huddle card say who it was before the results come up.
    expect(room.s.phase).toBe('huddle');
    expect(room.viewFor(caller.id, t + 2000).huddle?.result?.wasAgent).toBe(true);
    expect(room.viewFor(caller.id, t + 2000).huddle?.result?.final).toBe(true);
    room.tick(t + 10_000);
    expect(room.s.phase).toBe('over');
    expect(room.s.result!.winner).toBe('crew');
    expect(room.gameNow(t + 30_000)).toBeGreaterThanOrEqual(g);
  });
  it('finishes when the crew complete every quest', () => {
    const room = startUC(4, 33);
    const crew = room.players().find((p) => !p.agent)!;
    let t = T0 + 1000;
    for (const q of room.s.quests) {
      room.updateFix(crew.id, { lat: q.at.lat, lng: q.at.lng, acc: 5, t }, t);
      t = run(room, t, 11_000);
    }
    expect(room.s.phase).toBe('over');
    expect(room.s.result!.winner).toBe('crew');
    expect(room.s.result!.reason).toBe('quests');
  });
  it('agents win on time if quests are not done', () => {
    const room = startUC(4, 44);
    run(room, T0, 21 * MIN);
    expect(room.s.result!.winner).toBe('agents');
  });
});

describe('surge mode', () => {
  it('moves the zone and warns first', () => {
    const { room } = makeRoom({ mode: 'surge', roundMin: 20, surge: { everyMin: 3, keepPct: 60 } }, 3);
    room.apply('host', { t: 'start' }, T0);
    expect(room.viewFor('p1', T0 + 1000).zone.upcoming).toEqual({ atG: 5 * MIN, kind: 'surge' });
    const t = run(room, T0, 2 * MIN + 3 * MIN - 30_000);
    const v = room.viewFor('p1', t);
    expect(v.zone.next?.kind).toBe('surge');
    expect(v.feed.some((f) => f.text.startsWith('Surge in 1 min!'))).toBe(true);
    const t2 = run(room, t, 31_000);
    const v2 = room.viewFor('p1', t2);
    expect(v2.zone.stage).toBe(1);
    // 3 players: a small group, so each surge keeps 55% instead of the host's 60%.
    expect((v2.zone.cur as any).r).toBeCloseTo(220, 0);
  });
});

describe('quest drops and powers', () => {
  function startDrops() {
    const { room } = makeRoom({ drops: true, roundMin: 30, pingMin: 3, pickTaggers: true }, 3, 77);
    room.apply('host', { t: 'assign', pid: 'host', team: 'tagger' }, T0);
    room.apply('host', { t: 'assign', pid: 'p1', team: 'runner' }, T0);
    room.apply('host', { t: 'assign', pid: 'p2', team: 'runner' }, T0);
    room.apply('host', { t: 'start' }, T0);
    return room;
  }
  it('spawns drops that are claimed by standing on them', () => {
    const room = startDrops();
    let t = run(room, T0, 4 * MIN + 1000);
    expect(room.s.drops.length).toBe(1);
    const d = room.s.drops[0];
    const who = d.for === 'tagger' ? 'host' : 'p1';
    room.updateFix(who, { lat: d.at.lat, lng: d.at.lng, acc: 5, t }, t);
    t = run(room, t, 6000);
    expect(room.player(who)!.powers.length).toBe(1);
    expect(room.s.drops.length).toBe(0);
  });
  it('ghost skips a ping, decoy fakes it, radar reveals taggers', () => {
    const room = startDrops();
    let t = run(room, T0, 2 * MIN + 1000); // ping 1 at hunt start
    const p1 = room.player('p1')!;
    const give = (power: PowerId) => p1.powers.push(power);
    give('ghost');
    expect(room.apply('p1', { t: 'power', power: 'ghost' }, t).ok).toBe(true);
    // 3 players: the host's 3-minute pings are tuned to every 2 minutes.
    t = run(room, t, 2 * MIN);
    const lastP1 = room.s.pings.filter((m) => m.pid === 'p1').pop()!;
    expect(lastP1.n).toBe(1);
    give('decoy');
    room.apply('p1', { t: 'power', power: 'decoy' }, t);
    t = run(room, t, 2 * MIN);
    const dec = room.s.pings.filter((m) => m.pid === 'p1').pop()!;
    expect(dec.n).toBe(3);
    expect(haversine(dec.at, p1.fix!)).toBeGreaterThan(80);
    expect(room.viewFor('host', t).pings.every((m) => !m.decoy)).toBe(true);
    give('radar');
    room.apply('p1', { t: 'power', power: 'radar' }, t);
    expect(room.viewFor('p1', t + 1000).live.some((l) => l.pid === 'host' && l.why === 'radar')).toBe(true);
    expect(room.viewFor('p1', t + 25_000).live.some((l) => l.pid === 'host')).toBe(false);
  });
  it('scan pings now and sonar measures', () => {
    const room = startDrops();
    let t = run(room, T0, 2 * MIN + 1000);
    const host = room.player('host')!;
    host.powers.push('scan', 'sonar');
    const before = room.s.pingCount;
    room.apply('host', { t: 'power', power: 'scan' }, t);
    expect(room.s.pingCount).toBe(before + 1);
    room.apply('host', { t: 'power', power: 'sonar' }, t);
    expect(room.viewFor('host', t + 1000).you.sonarM).toBeDefined();
    t += 1;
  });
});

describe('persistence', () => {
  it('counts players from games saved with bots (a removed feature) as having left', () => {
    const { room } = makeRoom({}, 3);
    room.join('bot-1', { name: 'Pixel', emoji: '🤖', color: '#000000' }, T0);
    const copy = GameRoom.restore(JSON.parse(JSON.stringify(room.toJSON())));
    expect(copy.player('bot-1')!.status).toBe('left');
    expect(copy.participants().some((p) => p.id === 'bot-1')).toBe(false);
    expect(copy.player('p1')!.status).toBe('free');
  });
  it('serialises and restores mid-round, then continues identically', () => {
    const { room } = makeRoom({ drops: true }, 4, 99);
    room.apply('host', { t: 'start' }, T0);
    let t = run(room, T0, 5 * MIN);
    const json = JSON.stringify(room.toJSON());
    const copy = GameRoom.restore(JSON.parse(json));
    const t2 = run(room, t, 3 * MIN);
    run(copy, t, 3 * MIN);
    expect(JSON.stringify(copy.viewFor('p1', t2))).toBe(JSON.stringify(room.viewFor('p1', t2)));
    t = t2;
  });
  it('accepts a quiet "still here" from a phone without changing anything', () => {
    const { room } = makeRoom({}, 3);
    const rev = room.s.rev;
    expect(room.apply('p1', { t: 'here' }, T0 + 1000).ok).toBe(true);
    expect(room.s.rev).toBe(rev);
  });
  it('treats late joiners as spectators', () => {
    const { room } = makeRoom({}, 3);
    room.apply('host', { t: 'start' }, T0);
    room.join('late', { name: 'Late', emoji: 'x', color: '#000000' }, T0 + 1000);
    expect(room.player('late')!.team).toBeNull();
    expect(room.audiences('late').read).toContain('R');
  });
  it('ends the round when the host leaves mid-round', () => {
    const { room } = makeRoom({}, 3);
    room.apply('host', { t: 'start' }, T0);
    room.apply('host', { t: 'leave' }, T0 + 5000);
    expect(room.s.phase).toBe('over');
  });
});

describe('small groups', () => {
  it('tunes pings and the shrinking zone by player count, and leaves bigger games alone', () => {
    const base = { ...defaultSettings(), roundMin: 30, pingMin: 4, zoneBehaviour: 'shrink' as const };
    const s = simplifySettings(base);
    expect(tuneForPlayers(s, 6)).toBe(s);
    expect(tuneForPlayers(s, undefined)).toBe(s);
    const pings = [2, 3, 4, 5].map((n) => tuneForPlayers(s, n).pingMin);
    expect(pings).toEqual([2, 3, 3, 3]);
    expect([2, 3, 4, 5].map((n) => tuneForPlayers(s, n).shrink.finalPct)).toEqual([25, 25, 30, 35]);
    expect(tuneForPlayers(s, 3).shrink.startMin).toBe(8);
    // The host's own settings are never changed.
    expect(s.pingMin).toBe(4);
    expect(s.shrink.finalPct).toBe(40);
    // Pings stay off when the host turned them off, and never drop under a minute.
    expect(tuneForPlayers({ ...s, pingMin: 0 }, 2).pingMin).toBe(0);
    expect(tuneForPlayers({ ...s, pingMin: 1 }, 2).pingMin).toBe(1);
    expect(tuningNote(s, 3)).toBe('Small game: pings every 3 min, zone closes to 25%.');
    expect(tuningNote(s, 8)).toBe('');
  });
  it('plays a 3-player round with the tuned rules and says so', () => {
    const { room } = makeRoom({ roundMin: 30, pingMin: 4, headStartMin: 2, zoneBehaviour: 'shrink' }, 3);
    expect(room.apply('host', { t: 'start' }, T0).ok).toBe(true);
    expect(room.settings.pingMin).toBe(4);
    expect(room.viewFor('host', T0).feed.some((f) => /Small game: pings every 3 min, zone closes to 25%/.test(f.text))).toBe(true);
    const shrinks = room.s.zoneStages.filter((z) => z.kind === 'shrink');
    expect(shrinks[0].at).toBe(2 * MIN + 8 * MIN);
    expect((shrinks[shrinks.length - 1].shape as any).r).toBeCloseTo(100, 0);
    // Pings at hunt start (2:00) then every 3 minutes.
    let t = run(room, T0, 2 * MIN + 1000);
    expect(room.s.pingCount).toBe(1);
    t = run(room, t, 3 * MIN);
    expect(room.s.pingCount).toBe(2);
  });
  it('keeps big games on the host\'s rules', () => {
    const { room } = makeRoom({ roundMin: 30, pingMin: 4, headStartMin: 2, zoneBehaviour: 'shrink' }, 6);
    room.apply('host', { t: 'start' }, T0);
    expect(room.viewFor('host', T0).feed.some((f) => /Small game/.test(f.text))).toBe(false);
    let t = run(room, T0, 2 * MIN + 1000);
    t = run(room, t, 3 * MIN);
    expect(room.s.pingCount).toBe(1);
    const shrinks = room.s.zoneStages.filter((z) => z.kind === 'shrink');
    expect((shrinks[shrinks.length - 1].shape as any).r).toBeCloseTo(160, 0);
  });
  it('Undercover: fewer quests, and a crew down to one against one can still win', () => {
    const { room } = makeRoom({ mode: 'undercover', roundMin: 20, headStartMin: 0, undercover: { agents: 1, quests: 5, huddles: 1, tagCooldownSec: 60, tagRangeM: 25, voteSec: 60 } }, 3, 9);
    expect(room.apply('host', { t: 'start' }, T0).ok).toBe(true);
    expect(room.s.quests.length).toBe(3);
    expect(room.viewFor('host', T0).feed.some((f) => /agents must catch the whole crew/.test(f.text))).toBe(true);
    const agent = room.players().find((p) => p.agent)!;
    const crew = room.players().filter((p) => !p.agent);
    // Tag one crew member: 1 agent vs 1 crew, but the round goes on.
    room.updateFix(crew[0].id, { ...agent.fix!, t: T0 + 1000 }, T0 + 1000);
    room.updateFix(agent.id, { ...agent.fix!, t: T0 + 1000 }, T0 + 1000);
    const r = room.apply(agent.id, { t: 'utag', target: crew[0].id }, T0 + 1000);
    expect(r.ok).toBe(true);
    room.tick(T0 + 2000);
    expect(room.s.phase).toBe('hunt');
  });
});
