// GameRoom: the referee. One instance per lobby, run by the host phone (relay mode) or the server.
// Every rule lives here: lobby, roles, head start, pings, zone, tags, modes, huddles, drops, help.
// It is deterministic given its inputs (commands, fixes, clock) and fully serialisable.
import type {
  CaughtHow,
  Command,
  CommandResult,
  Drop,
  FeedItem,
  Fix,
  LatLng,
  LivePos,
  Mode,
  PingMark,
  PlayerState,
  PlayerView,
  PowerId,
  Pref,
  Profile,
  PublicPlayer,
  QuestSpot,
  RoomState,
  Replay,
  RoundResult,
  Settings,
  Standing,
  Team,
  ZoneShape,
} from './types';
import { Rng, randomSeed } from './rng';
import { defaultSettings, isSmallGroup, mergeSettings, MAX_PLAYERS_RELAY, tuneForPlayers, tuningNote, validZone } from './settings';
import { buildZoneSchedule, isInside, randomPointInside, zoneAt, zoneLabel, zoneRadius } from './zone';
import { haversine, offset, formatDistance } from './geo';
import { PLAYER_COLOURS, QUEST_NAMES, cleanName, cleanText } from './words';

export const MIN = 60_000;

/** The fixed rules (the host's choices are in settings.ts). The guide for AI assistants (src/ai) quotes these. */
export const RULES = {
  /** Pings kept on the map per runner (the latest shows who it was). */
  pingsShownPerRunner: 3,
  /** Endgame rush: pings come every minute in the last few minutes. */
  rushLastMin: 5,
  /** Quest drops: first one this long into the hunt, then a new one every few minutes, each lasting a few minutes. */
  dropFirstMin: 2,
  dropEveryMin: 3,
  dropLastsMin: 3,
  /** Stand within this distance of a drop for this long to claim it. */
  dropRadiusM: 20,
  dropHoldSec: 5,
  /** Powers a player can hold at once. */
  maxPowers: 2,
  /** Undercover quests: stand at the spot for this long. */
  questRadiusM: 20,
  questHoldSec: 10,
  /** Wrong tag codes in a row before code entry locks, and for how long. */
  codeTries: 3,
  codeLockSec: 60,
  /** A typed tag PIN only counts if the runner and tagger are this close (plus GPS slack). A QR scan needs no check. */
  pinTagRangeM: 30,
  /** A round counts towards the season with at least this many players and this many minutes of hunting. */
  seasonMinPlayers: 2,
  seasonMinHuntMin: 3,
  /** Safe zones: a runner inside can't be tagged for this long per visit, then must leave; after leaving, cover returns after the cooldown. */
  safeStaySec: 60,
  safeCooldownSec: 120,
  /** Safe zones placed in the lobby run out this long into the chase (sooner in short rounds: this share of the round), then they're normal ground. */
  safeLastsMin: 5,
  safeLastsShare: 0.25,
  /** Safe spots the host drops mid-round: this big, lasting this long, this many per round, one at a time. */
  safeDropRadiusM: 30,
  safeDropLastsMin: 3,
  safeDropsPerRound: 3,
} as const;

/** How many minutes of the chase the lobby-placed safe zones last. */
export function safeLastsMin(roundMin: number): number {
  return Math.min(RULES.safeLastsMin, roundMin * RULES.safeLastsShare);
}

/** Points at the end of a round. */
export const POINTS = {
  /** Runners: points for every 5 minutes free, up to a cap. */
  runnerPer5Min: 2,
  runnerTimeCap: 12,
  /** Runners still free when time runs out. */
  runnerSurvived: 8,
  /** Taggers who catch every runner. */
  taggerSweep: 8,
  perTag: 3,
  perDrop: 1,
  /** Undercover. */
  agentPerTag: 4,
  agentsWin: 8,
  crewPerQuest: 2,
  crewWin: 6,
} as const;

/** Whether a player was on the winning side. Null when nobody won. */
export function wonRound(mode: Mode, winner: RoundResult['winner'], p: { team: Team; startTeam: Team; undercover?: boolean }): boolean | null {
  if (winner === 'none') return null;
  if (mode === 'undercover') return winner === (p.undercover ? 'agents' : 'crew');
  if (mode === 'infection') return winner === (p.startTeam === 'runner' && p.team === 'runner' ? 'runner' : 'tagger');
  return winner === p.team;
}

const FEED_KEEP = 300;
const VIEW_FEED = 30;
const PINGS_PER_RUNNER = RULES.pingsShownPerRunner;
const FRESH_FIX_MS = 45_000;
const DROP_RADIUS = RULES.dropRadiusM;
const DROP_HOLD_MS = RULES.dropHoldSec * 1000;
const QUEST_RADIUS = RULES.questRadiusM;
const QUEST_HOLD_MS = RULES.questHoldSec * 1000;
const MAX_POWERS = RULES.maxPowers;
const HUDDLE_RESULT_MS = 8_000;
/** Phones that can wait at the door at once, and how long one stays there after it stops asking. */
const MAX_KNOCKS = 10;
const KNOCK_KEEP_MS = 45_000;
const CODE_LOCK_MS = RULES.codeLockSec * 1000;

export const RUNNER_POWERS: PowerId[] = ['ghost', 'decoy', 'radar'];
export const TAGGER_POWERS: PowerId[] = ['scan', 'sonar'];

export const POWER_INFO: Record<PowerId, { name: string; desc: string; team: Team }> = {
  ghost: { name: 'Ghost', desc: 'Skip your next ping', team: 'runner' },
  decoy: { name: 'Decoy', desc: 'Your next ping shows a fake spot nearby', team: 'runner' },
  radar: { name: 'Radar', desc: 'See the taggers live for 20 seconds', team: 'runner' },
  scan: { name: 'Scan', desc: 'Ping every runner right now', team: 'tagger' },
  sonar: { name: 'Sonar', desc: 'Distance to the nearest runner for 30 seconds', team: 'tagger' },
  freeze: { name: 'Freeze', desc: 'Unused', team: 'tagger' },
};

export interface RoomOptions {
  code: string;
  hostId: string;
  host: Profile;
  now: number;
  seed?: number;
  settings?: Partial<Settings>;
  maxPlayers?: number;
  hostFpub?: string;
}

export interface JoinOptions {
  seasonPts?: number;
  /** Join only to watch (from a watch link). */
  watch?: boolean;
  /** The player's friend key. */
  fpub?: string;
}

const cleanFpub = (k: unknown): string | undefined => (typeof k === 'string' && /^[A-Za-z0-9+/=]{80,100}$/.test(k) ? k : undefined);

/** Most route points a replay carries, shared between all players (keeps the one message small). */
export const REPLAY_POINTS = 1500;

function blankPlayer(id: string, p: Profile, now: number): PlayerState {
  return {
    id,
    name: p.name,
    emoji: p.emoji,
    color: p.color,
    joinedAt: now,
    pref: 'random',
    forced: null,
    team: null,
    startTeam: null,
    status: 'free',
    connected: true,
    lastSeen: now,
    trail: [],
    exposed: false,
    tags: 0,
    tagCode: '',
    distanceM: 0,
    topSpeed: 0,
    survivedMs: 0,
    powers: [],
    effects: {},
    dropsClaimed: 0,
    help: false,
    agent: false,
    questsDone: 0,
    huddlesLeft: 0,
  };
}

export class GameRoom {
  s: RoomState;
  maxPlayers: number;
  private rng: Rng;

  constructor(opts: RoomOptions) {
    const settings = mergeSettings(defaultSettings(), opts.settings || {});
    this.s = {
      v: 1,
      code: opts.code,
      hostId: opts.hostId,
      createdAt: opts.now,
      phase: 'lobby',
      settings,
      players: {},
      order: [],
      banned: [],
      pausedMs: 0,
      round: 0,
      zoneStages: [],
      pings: [],
      pingCount: 0,
      drops: [],
      quests: [],
      feed: [],
      feedSeq: 0,
      rng: opts.seed ?? randomSeed(),
      idSeq: 0,
      rev: 1,
    };
    this.rng = new Rng(this.s.rng);
    this.maxPlayers = opts.maxPlayers ?? MAX_PLAYERS_RELAY;
    this.join(opts.hostId, opts.host, opts.now, { fpub: opts.hostFpub });
  }

  static restore(state: RoomState, maxPlayers = MAX_PLAYERS_RELAY): GameRoom {
    const r = Object.create(GameRoom.prototype) as GameRoom;
    r.s = state;
    r.rng = new Rng(state.rng);
    r.maxPlayers = maxPlayers;
    if (!Array.isArray(state.settings.nogo)) state.settings.nogo = [];
    if (!Array.isArray(state.settings.safe)) state.settings.safe = [];
    // Bots were removed: in a game saved with bots, they count as having left.
    for (const p of Object.values(state.players)) {
      if (p.id.startsWith('bot-') && p.status !== 'left') {
        p.status = 'left';
        p.connected = false;
      }
    }
    return r;
  }

  toJSON(): RoomState {
    this.s.rng = this.rng.state;
    return this.s;
  }

  // ---------- helpers ----------
  private touch() {
    this.s.rev++;
    this.s.rng = this.rng.state;
  }
  private nextId(prefix: string) {
    this.s.idSeq++;
    return `${prefix}${this.s.idSeq.toString(36)}`;
  }
  get settings() {
    return this.s.settings;
  }
  /** The rules this round plays with: the host's settings, tuned for small groups. */
  get roundRules() {
    return tuneForPlayers(this.s.settings, this.s.roundPlayers);
  }
  get headMs() {
    return Math.round(this.s.settings.headStartMin * MIN);
  }
  get roundMs() {
    return Math.round(this.s.settings.roundMin * MIN);
  }
  get endG() {
    return this.headMs + this.roundMs;
  }
  player(id: string): PlayerState | undefined {
    return this.s.players[id];
  }
  players(): PlayerState[] {
    return this.s.order.map((id) => this.s.players[id]).filter(Boolean);
  }
  isHost(id: string) {
    return id === this.s.hostId;
  }
  get undercover() {
    return this.s.settings.mode === 'undercover';
  }
  get playing() {
    return this.s.phase === 'headstart' || this.s.phase === 'hunt' || this.s.phase === 'huddle';
  }

  /** Game clock: ms since the round started, minus pauses. -1 before the round starts. */
  gameNow(now: number): number {
    if (this.s.startedAt == null) return -1;
    const extra = this.s.paused ? now - this.s.paused.sinceWall : 0;
    return Math.max(0, now - this.s.startedAt - this.s.pausedMs - extra);
  }

  /** Free runners (crew in undercover: free non-agents). */
  freeRunners(): PlayerState[] {
    return this.players().filter((p) => p.team === 'runner' && p.status === 'free' && !p.agent);
  }
  activeTaggers(): PlayerState[] {
    return this.players().filter((p) => p.team === 'tagger' && p.status === 'free');
  }
  freeAgents(): PlayerState[] {
    return this.players().filter((p) => p.agent && p.status === 'free');
  }
  isSpectator(p: PlayerState): boolean {
    if (!this.playing && this.s.phase !== 'over') return false;
    return !!p.spectator || p.team === null || p.status === 'caught' || p.status === 'left' || p.status === 'ghost';
  }

  addFeed(item: Omit<FeedItem, 'id' | 't' | 'g'>, now: number) {
    const f: FeedItem = { id: ++this.s.feedSeq, t: now, g: this.s.startedAt != null ? this.gameNow(now) : -1, ...item };
    this.s.feed.push(f);
    if (this.s.feed.length > FEED_KEEP) this.s.feed.splice(0, this.s.feed.length - FEED_KEEP);
    this.touch();
    return f;
  }

  // ---------- membership ----------
  join(id: string, profile: Profile, now: number, opts: JoinOptions = {}): CommandResult {
    if (this.s.banned.includes(id)) return this.refusal(id);
    const existing = this.s.players[id];
    if (existing) {
      if (existing.status === 'left') {
        // Back after leaving: watch the rest of this round, then play the next one.
        if (this.playing) existing.watching = true;
        else existing.status = 'free';
      }
      existing.connected = true;
      existing.lastSeen = now;
      if (profile?.name) {
        existing.name = cleanName(profile.name, existing.name);
        existing.emoji = profile.emoji || existing.emoji;
        existing.color = profile.color || existing.color;
      }
      if (opts.seasonPts != null) existing.seasonPts = opts.seasonPts;
      if (cleanFpub(opts.fpub)) existing.fpub = cleanFpub(opts.fpub);
      this.touch();
      return { ok: true };
    }
    const fpub = cleanFpub(opts.fpub);
    if (fpub && this.s.bannedFpubs?.includes(fpub)) {
      // A removed player's friend key on a new id (site data cleared, then signed back in).
      this.s.banned.push(id);
      this.s.knocks = this.s.knocks?.filter((k) => k.id !== id);
      this.touch();
      return this.refusal(id);
    }
    const count = this.players().filter((p) => p.status !== 'left').length;
    if (count >= this.maxPlayers) return { ok: false, error: 'full', msg: 'This game is full.' };
    // Ids live on the phone, so a removed player can come back with a new one: after a removal the host checks everyone new.
    if (this.s.banned.length && !this.s.admitted?.includes(id)) return this.knock(id, profile, now, !!opts.watch);
    const p = blankPlayer(id, { name: cleanName(profile.name), emoji: profile.emoji || 'fox', color: profile.color || PLAYER_COLOURS[count % PLAYER_COLOURS.length] }, now);
    p.seasonPts = opts.seasonPts;
    if (opts.watch) p.spectator = true;
    p.fpub = fpub;
    if (this.playing) {
      // Late joiners watch until the next round.
      p.team = null;
    }
    this.s.players[id] = p;
    this.s.order.push(id);
    if (id !== this.s.hostId)
      this.addFeed({ kind: 'system', to: 'all', text: `${p.name} joined` + (p.spectator ? ' to watch' : this.playing ? ' (watching until the next round)' : '') }, now);
    this.touch();
    return { ok: true };
  }

  private refusal(id: string): CommandResult {
    return { ok: false, error: 'removed', msg: this.s.denied?.includes(id) ? "The host didn't let you in." : 'The host removed you from this game.' };
  }

  /** A new phone asks to join after a removal: it waits until the host lets it in. */
  private knock(id: string, profile: Profile, now: number, watch: boolean): CommandResult {
    const knocks = (this.s.knocks ??= []);
    let k = knocks.find((x) => x.id === id);
    if (!k) {
      if (knocks.length >= MAX_KNOCKS) return { ok: false, error: 'busy', msg: 'Too many people are waiting to join. Try again in a minute.' };
      k = { id, name: '', emoji: '', color: '', seen: now };
      knocks.push(k);
    }
    k.seen = now;
    const next = { name: cleanName(profile.name), emoji: String(profile.emoji || 'fox').slice(0, 24), color: /^#[0-9a-fA-F]{6}$/.test(profile.color) ? profile.color : PLAYER_COLOURS[0], watch: watch || undefined };
    if (k.name !== next.name || k.emoji !== next.emoji || k.color !== next.color || k.watch !== next.watch) {
      Object.assign(k, next);
      this.touch();
    }
    return { ok: false, error: 'wait', msg: 'The host has to let you in.' };
  }

  /** The host answers a waiting phone. One that is let in takes its seat the next time it asks (every few seconds). */
  private admit(pid: string, ok: boolean): CommandResult {
    const k = this.s.knocks?.find((x) => x.id === pid);
    if (!k) return { ok: false, error: 'no-player', msg: "They're not waiting any more." };
    this.s.knocks = this.s.knocks!.filter((x) => x.id !== pid);
    if (ok) (this.s.admitted ??= []).push(pid);
    else {
      this.s.banned.push(pid);
      (this.s.denied ??= []).push(pid);
    }
    this.touch();
    return { ok: true };
  }

  setConnected(id: string, connected: boolean, now: number) {
    const p = this.s.players[id];
    if (!p || p.connected === connected) return;
    p.connected = connected;
    p.lastSeen = now;
    this.touch();
  }

  private removePlayer(id: string, now: number, kicked: boolean) {
    const p = this.s.players[id];
    if (!p) return;
    if (this.s.phase === 'lobby' || this.s.phase === 'over') {
      delete this.s.players[id];
      this.s.order = this.s.order.filter((x) => x !== id);
    } else {
      p.status = 'left';
      p.watching = undefined;
      p.help = false;
      p.exposed = false;
    }
    if (kicked) {
      this.s.banned.push(id);
      if (p.fpub) (this.s.bannedFpubs ??= []).push(p.fpub);
      this.addFeed({ kind: 'system', to: 'all', text: `${p.name} was removed by the host` }, now);
    } else this.addFeed({ kind: 'system', to: 'all', text: `${p.name} left` }, now);
    if (this.s.paused?.reason === 'help' && this.s.paused.by === id) this.resume(now);
    if (this.playing) this.checkWin(now);
    this.touch();
  }

  // ---------- backup host ----------
  /** Another phone starts refereeing from its copy, because `from`'s phone dropped out (or left). */
  takeOver(by: string, from: string, now: number) {
    const s = this.s;
    // Phones may have seen messages this copy never got: jump ahead so new ones still count as new.
    s.feedSeq += 1000;
    s.rev += 1000;
    // Nobody was refereeing for a moment: that time doesn't count against anyone near an edge.
    const g = s.startedAt != null ? this.gameNow(now) : 0;
    const gap = s.lastTickAt != null && !s.paused && this.playing ? Math.max(0, now - s.lastTickAt) : 0;
    const shift = (t: number | undefined) => (t != null ? Math.min(g, t + gap) : undefined);
    for (const p of this.players()) {
      p.outSinceG = shift(p.outSinceG);
      p.safeSinceG = shift(p.safeSinceG);
    }
    for (const d of s.drops) d.claimSince = shift(d.claimSince);
    for (const q of s.quests) q.workSince = shift(q.workSince);
    const old = s.players[from];
    this.setConnected(by, true, now);
    if (old && old.status !== 'left') {
      this.setConnected(from, false, now);
      const loud = this.playing ? { alert: true, tone: 'info' as const } : {};
      this.addFeed({ kind: 'system', to: 'all', text: `${old.name}'s phone dropped out. ${s.players[by]?.name ?? 'Another player'}'s phone is running the game now.`, ...loud }, now);
    }
    this.touch();
  }

  /** Give the host's controls to someone: a stand-in while the host is away, or the host coming back. */
  setHost(id: string, now: number) {
    const s = this.s;
    const next = s.players[id];
    if (!next || id === s.hostId) return;
    const prev = s.players[s.hostId];
    const home = s.homeHost ?? s.hostId;
    if (id === home) {
      // The host is back.
      if (s.homeRef && !next.team) {
        s.settings = { ...s.settings, hostPlays: false };
        next.spectator = undefined;
      }
      s.homeHost = undefined;
      s.homeRef = undefined;
    } else {
      s.homeHost = s.players[home] ? home : undefined;
      if (!s.settings.hostPlays) {
        // "Host only referees" is about the real host: they keep watching, and the stand-in keeps playing.
        s.settings = { ...s.settings, hostPlays: true };
        if (prev) prev.spectator = true;
        s.homeRef = !!s.homeHost;
      }
    }
    s.hostId = id;
    this.addFeed({ kind: 'system', to: 'all', text: id === home ? `${next.name} is back as the host.` : `${next.name} is the host${s.homeHost ? ` until ${s.players[home].name} is back` : ' now'}.`, alert: true, tone: 'info' }, now);
  }

  // ---------- location ----------
  updateFix(id: string, fix: Fix, now: number) {
    const p = this.s.players[id];
    if (!p || (p.status === 'left' && !p.watching)) return;
    if (!isFinite(fix.lat) || !isFinite(fix.lng) || Math.abs(fix.lat) > 90 || Math.abs(fix.lng) > 180) return;
    const f: Fix = { lat: fix.lat, lng: fix.lng, acc: Math.max(1, Math.min(5000, fix.acc || 50)), t: Math.min(now, fix.t || now) };
    if (fix.spd != null && isFinite(fix.spd)) f.spd = fix.spd;
    if (fix.hdg != null && isFinite(fix.hdg)) f.hdg = fix.hdg;
    const prev = p.fix;
    if (prev && f.t < prev.t) return; // out of order
    p.fix = f;
    p.lastSeen = now;
    if (this.playing) {
      const last = p.trail[p.trail.length - 1];
      if (!last) p.trail.push(f);
      else {
        const d = haversine(last, f);
        const dt = (f.t - last.t) / 1000;
        if ((d >= 8 || dt >= 20) && f.acc <= 50) {
          const v = dt > 0 ? d / dt : 0;
          if (v <= 12) {
            p.distanceM += d;
            const sp = f.spd != null && f.spd <= 12 ? f.spd : dt >= 4 ? v : 0;
            if (sp > p.topSpeed) p.topSpeed = sp;
          }
          p.trail.push(f);
          if (p.trail.length > 3000) p.trail.splice(0, p.trail.length - 3000);
        }
      }
    }
    this.touch();
  }

  // ---------- commands ----------
  apply(id: string, cmd: Command, now: number): CommandResult {
    const p = this.s.players[id];
    if (!p) return { ok: false, error: 'not-in-game' };
    p.lastSeen = now;
    const host = this.isHost(id);
    const needHost = (): CommandResult | null => (host ? null : { ok: false, error: 'host-only', msg: 'Only the host can do that.' });
    const inLobby = (): CommandResult | null => (this.s.phase === 'lobby' ? null : { ok: false, error: 'not-lobby', msg: 'Only in the lobby.' });
    switch (cmd.t) {
      case 'profile': {
        p.name = cleanName(cmd.name, p.name);
        p.emoji = (cmd.emoji || p.emoji).slice(0, 8);
        p.color = /^#[0-9a-fA-F]{6}$/.test(cmd.color) ? cmd.color : p.color;
        this.touch();
        return { ok: true };
      }
      case 'seasonPts': {
        p.seasonPts = Math.max(0, Math.min(100000, Math.round(cmd.pts || 0)));
        this.touch();
        return { ok: true };
      }
      case 'pref': {
        const e = inLobby();
        if (e) return e;
        if (!['tagger', 'runner', 'random'].includes(cmd.pref)) return { ok: false, error: 'bad-pref' };
        p.pref = cmd.pref as Pref;
        this.touch();
        return { ok: true };
      }
      case 'settings': {
        const e = needHost() || inLobby();
        if (e) return e;
        const next = mergeSettings(this.s.settings, cmd.patch || {});
        const zErr = validZone(next.zone);
        if (zErr) return { ok: false, error: 'bad-zone', msg: zErr };
        this.s.settings = next;
        this.touch();
        return { ok: true };
      }
      case 'assign': {
        const e = needHost() || inLobby();
        if (e) return e;
        const t = this.s.players[cmd.pid];
        if (!t) return { ok: false, error: 'no-player' };
        t.forced = cmd.team === 'tagger' || cmd.team === 'runner' ? cmd.team : null;
        this.touch();
        return { ok: true };
      }
      case 'kick': {
        const e = needHost();
        if (e) return e;
        if (cmd.pid === id) return { ok: false, error: 'self', msg: "You can't remove yourself." };
        if (!this.s.players[cmd.pid]) return { ok: false, error: 'no-player' };
        this.removePlayer(cmd.pid, now, true);
        return { ok: true };
      }
      case 'admit':
        return needHost() ?? this.admit(cmd.pid, !!cmd.ok);
      case 'start': {
        const e = needHost() || inLobby();
        if (e) return e;
        return this.start(now);
      }
      case 'end': {
        const e = needHost();
        if (e) return e;
        if (!this.playing) return { ok: false, error: 'not-playing' };
        this.finish(now, 'none', 'host');
        return { ok: true };
      }
      case 'pause': {
        const e = needHost();
        if (e) return e;
        if (!this.playing || this.s.paused) return { ok: false, error: 'cannot-pause' };
        this.s.paused = { reason: 'host', by: id, sinceWall: now };
        this.addFeed({ kind: 'system', to: 'all', text: 'The host paused the round', alert: true, tone: 'info' }, now);
        return { ok: true };
      }
      case 'resume': {
        const e = needHost();
        if (e) return e;
        if (!this.s.paused || this.s.paused.reason === 'huddle') return { ok: false, error: 'not-paused' };
        this.resume(now);
        this.addFeed({ kind: 'system', to: 'all', text: 'Round resumed. Go!', alert: true, tone: 'info' }, now);
        return { ok: true };
      }
      case 'lobby': {
        const e = needHost();
        if (e) return e;
        if (this.s.phase !== 'over') return { ok: false, error: 'not-over' };
        this.backToLobby(now);
        return { ok: true };
      }
      case 'tagged':
        return this.selfReportTag(p, now);
      case 'tagCode':
        return this.codeTag(p, cmd.code, now);
      case 'scanTag':
        return this.scanTag(p, cmd.code, !!cmd.qr, now);
      case 'utag':
        return this.agentTag(p, cmd.target, now);
      case 'undoTag': {
        const e = needHost();
        if (e) return e;
        return this.undoTag(cmd.pid, now);
      }
      case 'hostTag': {
        const e = needHost();
        if (e) return e;
        if (this.undercover) return { ok: false, error: 'mode', msg: 'In Undercover, settle it with a huddle vote.' };
        if (this.s.phase !== 'hunt' && this.s.phase !== 'headstart') return { ok: false, error: 'not-hunt', msg: 'The round is not running.' };
        const r = this.s.players[cmd.pid];
        if (!r || r.status !== 'free' || r.team !== 'runner') return { ok: false, error: 'bad-target', msg: 'Only free runners can be marked as tagged.' };
        this.catch(r, undefined, 'host', now);
        return { ok: true, msg: `${r.name} marked as tagged.` };
      }
      case 'radio':
        return this.radio(p, cmd.text, now, cmd.ch === 'all' ? 'all' : 'team');
      case 'help':
        return this.help(p, !!cmd.on, now);
      case 'huddle':
        return this.callHuddle(p, now);
      case 'vote':
        return this.vote(p, cmd.target, now);
      case 'power':
        return this.usePower(p, cmd.power, now);
      case 'here':
        // A phone saying it is still here (quiet lobbies send nothing else).
        return { ok: true };
      case 'watch': {
        const e = inLobby();
        if (e) return e;
        if (host && cmd.on) return { ok: false, error: 'host', msg: 'To watch as the host, turn off "Host plays" in the rules.' };
        p.spectator = cmd.on ? true : undefined;
        if (cmd.on) p.forced = null;
        this.touch();
        return { ok: true, msg: cmd.on ? "You're watching. You'll follow every round live." : "You're playing the next round." };
      }
      case 'battery':
        return this.battery(p, cmd.pct, !!cmd.charging, now);
      case 'gps':
        if (cmd.q !== 'ok' && cmd.q !== 'weak' && cmd.q !== 'none') return { ok: false, error: 'bad-gps' };
        if (p.gps !== cmd.q) {
          p.gps = cmd.q;
          this.touch();
        }
        return { ok: true };
      case 'safeDrop':
        return needHost() ?? this.safeDrop(cmd.at, now);
      case 'rematch': {
        const e = needHost();
        if (e) return e;
        if (this.s.phase !== 'over') return { ok: false, error: 'not-over' };
        this.backToLobby(now);
        const r = this.start(now);
        if (!r.ok) return { ok: false, error: r.error, msg: `${r.msg ?? "Couldn't start."} You're back in the lobby.` };
        return { ok: true };
      }
      case 'leave': {
        if (host && this.playing) {
          this.finish(now, 'none', 'host');
        }
        this.removePlayer(id, now, false);
        return { ok: true };
      }
      default:
        return { ok: false, error: 'unknown-command' };
    }
  }

  // ---------- round lifecycle ----------
  participants(): PlayerState[] {
    return this.players().filter((p) => p.status !== 'left' && p.connected && !p.spectator && (p.id !== this.s.hostId || this.s.settings.hostPlays));
  }

  start(now: number): CommandResult {
    const s = this.s.settings;
    const zErr = validZone(s.zone);
    if (zErr) return { ok: false, error: 'bad-zone', msg: zErr };
    if (s.zone.kind === 'none' && (s.mode === 'surge' || s.mode === 'undercover'))
      return { ok: false, error: 'needs-zone', msg: `${s.mode === 'surge' ? 'Surge jumps the zone around' : 'Undercover puts its quests inside the zone'}, so it needs one. Pick a circle or draw a zone.` };
    const parts = this.participants();
    const minPlayers = s.mode === 'undercover' ? 3 : 2;
    if (parts.length < minPlayers) return { ok: false, error: 'not-enough', msg: `You need at least ${minPlayers} players.` };
    if (s.mode !== 'undercover' && s.pickTaggers) {
      const picked = parts.filter((p) => p.forced === 'tagger').length;
      if (picked === 0) return { ok: false, error: 'no-taggers', msg: 'Pick at least one tagger, or switch taggers to Random.' };
      if (picked >= parts.length) return { ok: false, error: 'no-runners', msg: 'Leave at least one runner.' };
    }

    this.s.round++;
    this.s.roundPlayers = parts.length;
    const rules = this.roundRules;
    this.s.startedAt = now;
    this.s.pausedMs = 0;
    this.s.paused = undefined;
    this.s.pings = [];
    this.s.pingCount = 0;
    this.s.lastPingG = undefined;
    this.s.drops = [];
    this.s.quests = [];
    this.s.huddle = undefined;
    this.s.result = undefined;
    for (const p of this.players()) {
      p.team = null;
      p.startTeam = null;
      p.status = p.status === 'left' ? 'left' : 'free';
      p.trail = p.fix && now - p.fix.t < 120_000 ? [{ ...p.fix, t: now }] : [];
      p.outSinceG = undefined;
      p.exposed = false;
      p.caughtG = undefined;
      p.caughtAt = undefined;
      p.caughtBy = undefined;
      p.caughtHow = undefined;
      p.tags = 0;
      p.distanceM = 0;
      p.topSpeed = 0;
      p.survivedMs = 0;
      p.powers = [];
      p.effects = {};
      p.dropsClaimed = 0;
      p.help = false;
      p.agent = false;
      p.questsDone = 0;
      p.huddlesLeft = s.undercover.huddles;
      p.lastTagG = undefined;
      p.codeMisses = [];
      this.clearSafe(p);
      p.safeCoolG = undefined;
    }
    this.s.safeDrops = [];
    this.s.safeDropsUsed = 0;
    this.s.safeGone = false;

    if (s.mode === 'undercover') this.assignUndercover(parts);
    else this.assignTeams(parts);

    // Unique 3-digit tag codes for runners.
    const used = new Set<string>();
    for (const p of parts) {
      let code = '';
      do code = String(this.rng.int(100, 999));
      while (used.has(code));
      used.add(code);
      p.tagCode = code;
    }

    this.s.zoneStages = buildZoneSchedule({ settings: rules, headMs: this.headMs, roundMs: this.roundMs, seed: Math.floor(this.rng.next() * 2 ** 31) });
    if (s.mode === 'undercover') this.placeQuests();
    if (s.drops && s.mode !== 'undercover') this.s.nextDropG = this.headMs + RULES.dropFirstMin * MIN;
    else this.s.nextDropG = undefined;
    this.s.nextPingG = s.pingMin > 0 && s.mode !== 'undercover' ? this.firstPingG() : undefined;

    this.s.phase = this.headMs > 0 ? 'headstart' : 'hunt';
    const nT = parts.filter((p) => p.team === 'tagger').length;
    const nR = parts.filter((p) => p.team === 'runner').length;
    const small = tuningNote(s, parts.length);
    if (s.mode === 'undercover') {
      this.addFeed({ kind: 'phase', to: 'all', text: `Round ${this.s.round}: Undercover. ${parts.length} players, ${this.s.quests.length || rules.undercover.quests} quests. Trust nobody.`, alert: true, tone: 'info' }, now);
      if (small) this.addFeed({ kind: 'phase', to: 'all', text: small }, now);
    } else {
      this.addFeed({ kind: 'phase', to: 'all', text: `Round ${this.s.round}: ${nT} tagger${nT === 1 ? '' : 's'} vs ${nR} runner${nR === 1 ? '' : 's'}.${small ? ` ${small}` : ''}` }, now);
      if (this.headMs > 0) {
        this.addFeed({ kind: 'phase', to: 'team:runner', text: `Head start! You have ${minutes(s.headStartMin)} to hide. Go!`, alert: true, tone: 'good' }, now);
        this.addFeed({ kind: 'phase', to: 'team:tagger', text: `Runners have a ${minutes(s.headStartMin)} head start. Wait here, no peeking.`, alert: true, tone: 'info' }, now);
      } else this.addFeed({ kind: 'phase', to: 'all', text: 'No head start. The hunt is on!', alert: true, tone: 'urgent' }, now);
    }
    this.touch();
    return { ok: true };
  }

  private firstPingG(): number {
    const every = this.roundRules.pingMin * MIN;
    return this.headMs > 0 ? this.headMs : every;
  }

  /** Whose turn it is to tag: whoever has waited longest, drawn at random when several have waited the same. */
  private nextTaggers(parts: PlayerState[], n: number): PlayerState[] {
    const last = (p: PlayerState) => this.s.night?.[p.id]?.lastTaggerRound ?? 0;
    return this.rng
      .shuffle([...parts])
      .sort((a, b) => last(a) - last(b))
      .slice(0, Math.max(1, Math.min(n, parts.length - 1)));
  }

  private assignTeams(parts: PlayerState[]) {
    const s = this.s.settings;
    const n = parts.length;
    let taggers: PlayerState[];
    if (s.pickTaggers) {
      // The host picked them in the lobby; everyone else runs.
      taggers = parts.filter((p) => p.forced === 'tagger');
    } else {
      // Random, then in turns: players don't choose a side, and everyone tags before anyone tags again.
      const nT = s.taggers > 0 ? s.taggers : Math.max(1, Math.min(Math.floor(n / 2), Math.round(n / 4)));
      taggers = this.nextTaggers(parts, nT);
    }
    const tSet = new Set(taggers.map((p) => p.id));
    for (const p of parts) {
      p.team = tSet.has(p.id) ? 'tagger' : 'runner';
      p.startTeam = p.team;
    }
  }

  private assignUndercover(parts: PlayerState[]) {
    const u = this.s.settings.undercover;
    const n = parts.length;
    let nA = u.agents > 0 ? u.agents : Math.max(1, Math.floor(n / 5));
    nA = Math.max(1, Math.min(nA, Math.floor((n - 1) / 2)));
    const order = this.rng.shuffle([...parts]);
    order.forEach((p, i) => {
      p.team = 'runner';
      p.startTeam = 'runner';
      p.agent = i < nA;
    });
  }

  private placeQuests() {
    const z = this.s.settings.zone;
    const count = this.roundRules.undercover.quests;
    const names = this.rng.shuffle([...QUEST_NAMES]);
    const spots: QuestSpot[] = [];
    const r = zoneRadius(z);
    const minGap = Math.min(80, (r * 2) / Math.sqrt(count + 1));
    for (let i = 0; i < count; i++) {
      let best: LatLng | null = null;
      for (let tries = 0; tries < 60; tries++) {
        const p = randomPointInside(z, this.rng, Math.min(25, r * 0.15));
        if (!p) break;
        if (spots.every((q) => haversine(q.at, p) >= minGap)) {
          best = p;
          break;
        }
        best = best ?? p;
      }
      if (!best) break;
      spots.push({ id: this.nextId('q'), name: names[i % names.length], at: best, done: false });
    }
    this.s.quests = spots;
  }

  private resume(now: number) {
    if (!this.s.paused) return;
    this.s.pausedMs += now - this.s.paused.sinceWall;
    this.s.paused = undefined;
    this.touch();
  }

  private backToLobby(now: number) {
    // Taggers in the round that just ended (none if it stopped before the chase, so nobody loses their turn).
    const r = this.s.result;
    const hadTaggers = r && r.endedG > this.headMs && !this.undercover ? r.standings.filter((p) => p.startTeam === 'tagger').length : 0;
    for (const id of [...this.s.order]) {
      const p = this.s.players[id];
      if (p.status === 'left' && !p.watching) {
        delete this.s.players[id];
        this.s.order = this.s.order.filter((x) => x !== id);
      }
    }
    for (const p of this.players()) {
      p.watching = undefined;
      p.team = null;
      p.startTeam = null;
      p.status = 'free';
      p.trail = [];
      p.exposed = false;
      p.outSinceG = undefined;
      p.help = false;
      p.agent = false;
      p.powers = [];
      p.effects = {};
      this.clearSafe(p);
      p.safeCoolG = undefined;
    }
    // Host picks: line up the next taggers. The host can still change them in the lobby.
    const parts = this.participants();
    if (this.s.settings.pickTaggers && hadTaggers && parts.length >= 2) {
      const next = new Set(this.nextTaggers(parts, hadTaggers).map((p) => p.id));
      for (const p of this.players()) p.forced = next.has(p.id) ? 'tagger' : null;
    }
    this.s.safeDrops = [];
    this.s.safeDropsUsed = 0;
    this.s.phase = 'lobby';
    this.s.startedAt = undefined;
    this.s.paused = undefined;
    this.s.pausedMs = 0;
    this.s.zoneStages = [];
    this.s.pings = [];
    this.s.drops = [];
    this.s.quests = [];
    this.s.huddle = undefined;
    this.s.result = undefined;
    this.addFeed({ kind: 'system', to: 'all', text: 'Back in the lobby. Same code, new round.' }, now);
  }

  // ---------- tagging ----------
  private nearestTagger(fix: Fix | undefined, now: number): PlayerState | undefined {
    if (!fix) return undefined;
    let best: PlayerState | undefined;
    let bestD = Infinity;
    for (const t of this.activeTaggers()) {
      if (!t.fix) continue;
      const age = now - t.fix.t;
      const d = haversine(t.fix, fix) + (age > 120_000 ? 500 : 0);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  /** Why a tag can't happen right now, in words for the player. */
  private notRunning(): CommandResult {
    if (this.s.phase === 'huddle') return { ok: false, error: 'not-hunt', msg: 'Not during a huddle.' };
    if (this.s.paused) return { ok: false, error: 'not-hunt', msg: 'The round is paused.' };
    if (this.s.phase === 'headstart') return { ok: false, error: 'not-hunt', msg: 'Wait for the head start to end.' };
    return { ok: false, error: 'not-hunt', msg: 'The round is not running.' };
  }

  private selfReportTag(p: PlayerState, now: number): CommandResult {
    if (this.undercover) return { ok: false, error: 'mode', msg: 'In Undercover, agents tag in secret.' };
    if (this.s.phase === 'headstart') return { ok: false, error: 'headstart', msg: "Taggers can't tag during the head start." };
    if (this.s.phase !== 'hunt' || this.s.paused) return this.notRunning();
    if (p.team !== 'runner' || p.status !== 'free') return { ok: false, error: 'not-runner' };
    if (this.isSafe(p, now)) return { ok: false, error: 'safe', msg: "You're in a safe zone, so that tag doesn't count." };
    const by = this.nearestTagger(p.fix, now);
    this.catch(p, by, 'confirm', now);
    return { ok: true };
  }

  private codeTag(p: PlayerState, code: string, now: number): CommandResult {
    if (this.undercover) return { ok: false, error: 'mode' };
    if (this.s.settings.tagRule === 'confirm') return { ok: false, error: 'rule', msg: 'Tag codes are off in this game. The runner confirms the tag.' };
    if (this.s.phase !== 'hunt' || this.s.paused) return this.notRunning();
    if (p.team !== 'tagger' || p.status !== 'free') return { ok: false, error: 'not-tagger' };
    const g = this.gameNow(now);
    p.codeMisses = (p.codeMisses || []).filter((m) => g - m < CODE_LOCK_MS);
    if (p.codeMisses.length >= RULES.codeTries) return { ok: false, error: 'locked', msg: 'Too many wrong codes. Wait a moment.' };
    const clean = String(code || '').replace(/\D/g, '');
    const target = this.freeRunners().find((r) => r.tagCode === clean);
    if (!target) {
      p.codeMisses.push(g);
      this.touch();
      return { ok: false, error: 'bad-code', msg: 'No free runner has that code.' };
    }
    if (this.isSafe(target, now)) return { ok: false, error: 'safe', msg: `${target.name} is in a safe zone. Tag them once they leave.` };
    this.catch(target, p, 'code', now);
    return { ok: true, msg: `You tagged ${target.name}!` };
  }

  /** The runner scans the tagger's QR code, or types the PIN under it. Typed PINs need the two phones to be close. */
  private scanTag(p: PlayerState, code: string, qr: boolean, now: number): CommandResult {
    if (this.undercover) return { ok: false, error: 'mode', msg: 'In Undercover, agents tag in secret.' };
    if (this.s.phase === 'headstart') return { ok: false, error: 'headstart', msg: "Taggers can't tag during the head start." };
    if (this.s.phase !== 'hunt' || this.s.paused) return this.notRunning();
    if (p.team !== 'runner' || p.status !== 'free') return { ok: false, error: 'not-runner' };
    const g = this.gameNow(now);
    p.codeMisses = (p.codeMisses || []).filter((m) => g - m < CODE_LOCK_MS);
    if (p.codeMisses.length >= RULES.codeTries) return { ok: false, error: 'locked', msg: 'Too many wrong codes. Wait a moment.' };
    const clean = String(code || '').replace(/\D/g, '');
    const tagger = /^\d{3}$/.test(clean) ? this.players().find((t) => t.team === 'tagger' && t.status === 'free' && !t.spectator && t.tagCode === clean) : undefined;
    if (!tagger) {
      p.codeMisses.push(g);
      this.touch();
      return { ok: false, error: 'bad-code', msg: qr ? "That QR code isn't from a tagger in this round." : 'No tagger has that PIN.' };
    }
    if (!qr && p.fix && tagger.fix && now - p.fix.t <= FRESH_FIX_MS && now - tagger.fix.t <= FRESH_FIX_MS) {
      const d = haversine(p.fix, tagger.fix);
      const range = RULES.pinTagRangeM + Math.min(30, (p.fix.acc + tagger.fix.acc) / 2);
      if (d > range) return { ok: false, error: 'too-far', msg: `${tagger.name} is ${Math.round(d)} m away. Tags only count up close.` };
    }
    if (this.isSafe(p, now)) return { ok: false, error: 'safe', msg: "You're in a safe zone, so that tag doesn't count." };
    this.catch(p, tagger, 'scan', now);
    return { ok: true, msg: `${tagger.name} tagged you.` };
  }

  private agentTag(p: PlayerState, targetId: string, now: number): CommandResult {
    if (!this.undercover) return { ok: false, error: 'mode' };
    if (this.s.phase !== 'hunt' || this.s.paused) return this.notRunning();
    if (!p.agent || p.status !== 'free') return { ok: false, error: 'not-agent' };
    const g = this.gameNow(now);
    const cd = this.s.settings.undercover.tagCooldownSec * 1000;
    if (p.lastTagG != null && g - p.lastTagG < cd) return { ok: false, error: 'cooldown', msg: `Tag ready in ${Math.ceil((cd - (g - p.lastTagG)) / 1000)} s.` };
    const t = this.s.players[targetId];
    if (!t || t.agent || t.status !== 'free' || t.team === null) return { ok: false, error: 'bad-target', msg: "You can't tag them." };
    if (!p.fix || !t.fix || now - p.fix.t > FRESH_FIX_MS || now - t.fix.t > FRESH_FIX_MS) return { ok: false, error: 'no-fix', msg: 'Waiting for a fresh location fix.' };
    const range = this.s.settings.undercover.tagRangeM + Math.min(20, (p.fix.acc + t.fix.acc) / 2);
    const d = haversine(p.fix, t.fix);
    if (d > range) return { ok: false, error: 'too-far', msg: `Too far away (${Math.round(d)} m). Get within ${this.s.settings.undercover.tagRangeM} m.` };
    if (this.isSafe(t, now)) return { ok: false, error: 'safe', msg: `${t.name} is in a safe zone.` };
    p.lastTagG = g;
    this.catch(t, p, 'agent', now);
    return { ok: true, msg: `You secretly tagged ${t.name}.` };
  }

  /** Apply a catch: Classic/Surge = out, Infection = switch sides, Undercover = ghost. */
  catch(r: PlayerState, by: PlayerState | undefined, how: CaughtHow, now: number) {
    if (r.status !== 'free') return;
    const g = this.gameNow(now);
    r.caughtG = g;
    if (r.fix) r.caughtAt = { lat: r.fix.lat, lng: r.fix.lng, t: now };
    else r.caughtAt = undefined;
    r.caughtBy = by?.id;
    r.caughtHow = how;
    r.survivedMs = Math.max(0, g - this.headMs);
    r.exposed = false;
    r.outSinceG = undefined;
    r.help = false;
    this.clearSafe(r);
    if (by && how !== 'zone' && how !== 'host' && how !== 'vote') by.tags++;
    const byName = by ? by.name : 'a tagger';
    const mode = this.s.settings.mode;
    // Everyone hears about it; the player caught gets their own message instead of both.
    const skip = [r.id];
    if (mode === 'undercover') {
      if (how === 'vote') {
        r.status = 'caught';
      } else if (how === 'zone') {
        // Leaving the zone costs a crew member their life (they haunt on as a ghost) and an agent their cover.
        r.status = r.agent ? 'caught' : 'ghost';
        this.addFeed({ kind: 'tag', to: 'all', skip, text: `${r.name} stayed outside the zone too long and is out.`, alert: true, tone: 'bad' }, now);
        this.addFeed(
          {
            kind: 'tag',
            to: r.id,
            text: r.agent ? "You stayed outside the zone too long. You're out: watch the rest of the round." : "You stayed outside the zone too long. You're a ghost now: keep doing quests, but keep quiet.",
            alert: true,
            tone: 'bad',
          },
          now,
        );
      } else {
        r.status = 'ghost';
        if (by) skip.push(by.id);
        this.addFeed({ kind: 'tag', to: r.id, text: 'You were tagged by an undercover agent. You are a ghost now: stay quiet and keep doing quests.', alert: true, tone: 'bad' }, now);
        this.addFeed({ kind: 'tag', to: 'all', skip, text: `${r.name} has been tagged. Somebody here is not who they seem.`, alert: true, tone: 'bad' }, now);
        if (by) this.addFeed({ kind: 'tag', to: by.id, text: `You secretly tagged ${r.name}.`, alert: true, tone: 'good' }, now);
      }
    } else if (mode === 'infection') {
      r.team = 'tagger';
      r.status = 'free';
      r.powers = [];
      r.effects = {};
      const why = how === 'zone' ? `${r.name} stayed outside the zone and got infected` : how === 'host' ? `The host marked ${r.name} as tagged` : `${byName} infected ${r.name}`;
      const mine = how === 'zone' ? 'You stayed outside the zone too long and got infected!' : how === 'host' ? 'The host marked you as tagged, so you are infected!' : `${byName} infected you!`;
      this.addFeed({ kind: 'tag', to: 'all', skip, text: `${why}. They are tagging now!`, alert: true, tone: 'bad' }, now);
      this.addFeed({ kind: 'tag', to: r.id, text: `${mine} You're a tagger now. Go get them.`, alert: true, tone: 'urgent' }, now);
    } else {
      r.status = 'caught';
      const why = how === 'zone' ? `${r.name} stayed outside the zone too long and is out.` : how === 'host' ? `The host marked ${r.name} as tagged.` : `${byName} tagged ${r.name}!`;
      const mine = how === 'zone' ? 'You stayed outside the zone too long.' : how === 'host' ? 'The host marked you as tagged.' : by ? `${by.name} tagged you.` : "You've been tagged.";
      this.addFeed({ kind: 'tag', to: 'all', skip, text: why, alert: true, tone: 'bad' }, now);
      this.addFeed({ kind: 'tag', to: r.id, text: `${mine} You're out: watch the rest of the round live.`, alert: true, tone: 'bad' }, now);
    }
    this.touch();
    // A vote-out is announced on the huddle card first; the win check runs when the huddle closes.
    if (how !== 'vote') this.checkWin(now);
  }

  private undoTag(pid: string, now: number): CommandResult {
    const r = this.s.players[pid];
    if (!r || !this.playing) return { ok: false, error: 'bad' };
    const wasCaught = r.status === 'caught' || r.status === 'ghost' || (this.s.settings.mode === 'infection' && r.startTeam === 'runner' && r.team === 'tagger');
    if (!wasCaught || r.caughtG == null) return { ok: false, error: 'not-caught', msg: 'They were not tagged.' };
    const by = r.caughtBy ? this.s.players[r.caughtBy] : undefined;
    if (by && by.tags > 0 && r.caughtHow !== 'zone') by.tags--;
    r.status = 'free';
    if (r.startTeam) r.team = r.startTeam;
    r.caughtG = undefined;
    r.caughtBy = undefined;
    r.caughtHow = undefined;
    this.addFeed({ kind: 'tag', to: 'all', text: `The host undid the tag on ${r.name}. They're back in!`, alert: true, tone: 'info' }, now);
    return { ok: true };
  }

  // ---------- radio ----------
  channelFor(p: PlayerState): string {
    if (!this.playing) return 'all';
    if (this.isSpectator(p)) return 'spec';
    if (this.undercover) return 'all';
    return p.team === 'tagger' ? 'team:tagger' : 'team:runner';
  }

  private radio(p: PlayerState, text: string, now: number, ch: 'all' | 'team' = 'team'): CommandResult {
    const clean = cleanText(String(text || '').replace(/[\u0000-\u001f]/g, ' ').trim()).slice(0, 200);
    if (!clean) return { ok: false, error: 'empty' };
    const g = this.gameNow(now);
    const recent = this.s.feed.filter((f) => f.from === p.id && now - f.t < 10_000).length;
    if (recent >= 6) return { ok: false, error: 'slow-down', msg: 'Slow down a little.' };
    // Everyone radio is for things the whole game must hear, so it pops up on every phone during a round.
    const to = ch === 'all' ? 'all' : this.channelFor(p);
    const loud = ch === 'all' && this.playing;
    this.addFeed({ kind: 'chat', to, from: p.id, text: clean, ...(loud ? { alert: true, tone: 'info' as const } : {}) }, now);
    void g;
    return { ok: true };
  }

  // ---------- help / safety ----------
  private help(p: PlayerState, on: boolean, now: number): CommandResult {
    if (on) {
      if (p.help) return { ok: true };
      p.help = true;
      if (this.playing && !this.s.paused) this.s.paused = { reason: 'help', by: p.id, sinceWall: now };
      this.addFeed({ kind: 'help', to: 'all', skip: [p.id], text: `${p.name} needs help. The round is paused and their location is showing for everyone.`, alert: true, tone: 'urgent' }, now);
    } else {
      if (!p.help) return { ok: true };
      p.help = false;
      this.addFeed({ kind: 'help', to: 'all', text: `${p.name} is OK.`, alert: true, tone: 'good' }, now);
      if (this.s.paused?.reason === 'help' && !this.players().some((x) => x.help)) {
        this.resume(now);
        this.addFeed({ kind: 'system', to: 'all', text: 'Round resumed. Go!', alert: true, tone: 'info' }, now);
      }
    }
    this.touch();
    return { ok: true };
  }

  // ---------- undercover huddles ----------
  private callHuddle(p: PlayerState, now: number): CommandResult {
    if (!this.undercover) return { ok: false, error: 'mode' };
    if (this.s.phase !== 'hunt' || this.s.paused) return { ok: false, error: 'not-hunt', msg: 'You can only call a huddle during the round.' };
    if (p.status !== 'free') return { ok: false, error: 'not-alive', msg: 'Ghosts cannot call huddles.' };
    if (p.huddlesLeft <= 0) return { ok: false, error: 'none-left', msg: 'You have no huddles left.' };
    p.huddlesLeft--;
    this.s.phase = 'huddle';
    this.s.paused = { reason: 'huddle', by: p.id, sinceWall: now };
    const voteMs = this.s.settings.undercover.voteSec * 1000;
    this.s.huddle = { calledBy: p.id, reason: 'emergency', startedAt: now, endsAt: now + voteMs, votes: {} };
    this.addFeed({ kind: 'huddle', to: 'all', text: `Huddle! ${p.name} called everyone in. Talk it over and vote.`, alert: true, tone: 'urgent' }, now);
    return { ok: true };
  }

  private vote(p: PlayerState, target: string, now: number): CommandResult {
    const h = this.s.huddle;
    if (this.s.phase !== 'huddle' || !h || h.result) return { ok: false, error: 'no-huddle' };
    if (p.status !== 'free' || p.team === null) return { ok: false, error: 'not-alive', msg: 'Only players still in can vote.' };
    if (target !== 'skip') {
      const t = this.s.players[target];
      if (!t || t.status !== 'free' || t.team === null) return { ok: false, error: 'bad-target' };
    }
    h.votes[p.id] = target;
    this.touch();
    const voters = this.players().filter((x) => x.status === 'free' && x.team !== null && x.connected);
    if (voters.every((v) => h.votes[v.id])) this.closeVote(now);
    return { ok: true };
  }

  private closeVote(now: number) {
    const h = this.s.huddle;
    if (!h || h.result) return;
    const tally: Record<string, number> = {};
    for (const t of Object.values(h.votes)) tally[t] = (tally[t] || 0) + 1;
    let top: string | null = null;
    let topN = 0;
    let tie = false;
    for (const [t, n] of Object.entries(tally)) {
      if (n > topN) {
        top = t;
        topN = n;
        tie = false;
      } else if (n === topN) tie = true;
    }
    let ejected: string | null = null;
    if (top && top !== 'skip' && !tie) ejected = top;
    const ej = ejected ? this.s.players[ejected] : undefined;
    h.result = { ejected, wasAgent: ej ? ej.agent : undefined, tally };
    h.resumeAt = now + HUDDLE_RESULT_MS;
    if (ej) {
      this.addFeed({ kind: 'huddle', to: 'all', text: `${ej.name} was voted out. They ${ej.agent ? 'WERE' : 'were NOT'} undercover.`, alert: true, tone: ej.agent ? 'good' : 'bad' }, now);
      this.catch(ej, undefined, 'vote', now);
      // Say on the card when this vote decides the round (the results follow the card).
      const agents = this.freeAgents().length;
      const crew = this.freeRunners().length;
      if (agents === 0 || crew === 0 || (!isSmallGroup(this.s.roundPlayers ?? 0) && agents >= crew)) h.result.final = true;
    } else this.addFeed({ kind: 'huddle', to: 'all', text: tie ? 'Tied vote. Nobody was voted out.' : 'Skipped. Nobody was voted out.', alert: true, tone: 'info' }, now);
    this.touch();
  }

  // ---------- powers ----------
  private usePower(p: PlayerState, power: PowerId, now: number): CommandResult {
    if (this.s.phase !== 'hunt' || this.s.paused) return { ok: false, error: 'not-hunt', msg: 'Powers work while the round is running.' };
    const idx = p.powers.indexOf(power);
    if (idx < 0) return { ok: false, error: 'no-power', msg: "You don't have that power." };
    if (p.status !== 'free') return { ok: false, error: 'not-free' };
    const g = this.gameNow(now);
    p.powers.splice(idx, 1);
    switch (power) {
      case 'ghost':
        p.effects.ghostNext = true;
        this.addFeed({ kind: 'power', to: p.id, text: 'Ghost ready: your next ping will be skipped.', alert: true, tone: 'good' }, now);
        break;
      case 'decoy':
        p.effects.decoyNext = true;
        this.addFeed({ kind: 'power', to: p.id, text: 'Decoy set: your next ping shows a fake spot.', alert: true, tone: 'good' }, now);
        break;
      case 'radar':
        p.effects.radarUntilG = g + 20_000;
        this.addFeed({ kind: 'power', to: p.id, text: 'Radar on: taggers show on your map for 20 s.', alert: true, tone: 'good' }, now);
        break;
      case 'scan':
        this.doPing(now, true, p);
        break;
      case 'sonar':
        p.effects.sonarUntilG = g + 30_000;
        this.addFeed({ kind: 'power', to: p.id, text: 'Sonar on: distance to the nearest runner for 30 s.', alert: true, tone: 'good' }, now);
        break;
      default:
        return { ok: false, error: 'bad-power' };
    }
    this.touch();
    return { ok: true };
  }

  // ---------- pings ----------
  private doPing(now: number, scan = false, by?: PlayerState) {
    const g = this.gameNow(now);
    this.s.pingCount++;
    const n = this.s.pingCount;
    let lit = 0;
    let hidden = 0;
    for (const r of this.freeRunners()) {
      if (!r.fix) continue;
      if (!scan && r.effects.ghostNext) {
        r.effects.ghostNext = false;
        hidden++;
        continue;
      }
      let at: LatLng = { lat: r.fix.lat, lng: r.fix.lng };
      let decoy = false;
      if (!scan && r.effects.decoyNext) {
        r.effects.decoyNext = false;
        at = offset(at, this.rng.range(90, 160), this.rng.range(0, 360));
        decoy = true;
      }
      this.s.pings.push({ pid: r.id, at, acc: r.fix.acc, fixT: r.fix.t, pingG: g, n, decoy: decoy || undefined });
      lit++;
    }
    // Keep only the last few pings per runner.
    const counts: Record<string, number> = {};
    for (let i = this.s.pings.length - 1; i >= 0; i--) {
      const m = this.s.pings[i];
      counts[m.pid] = (counts[m.pid] || 0) + 1;
      if (counts[m.pid] > PINGS_PER_RUNNER) this.s.pings.splice(i, 1);
    }
    this.s.lastPingG = g;
    const what = scan ? `${by?.name ?? 'A tagger'} used Scan!` : `Ping ${n}!`;
    const tail = hidden ? ` ${hidden} went dark.` : '';
    this.addFeed({ kind: 'ping', to: 'team:tagger', text: `${what} ${lit} runner${lit === 1 ? '' : 's'} just lit up on your map.${tail}`, alert: true, tone: 'info' }, now);
    this.addFeed({ kind: 'ping', to: 'team:runner', text: scan ? 'Scan! The taggers just saw where you are. Move!' : `Ping ${n}! The taggers just saw where you were. Move!`, alert: true, tone: 'urgent' }, now);
    this.addFeed({ kind: 'ping', to: 'spec', text: `${what} ${lit} runner${lit === 1 ? '' : 's'} lit up.` }, now);
  }

  private scheduleNextPing(fromG: number) {
    const s = this.roundRules;
    if (s.pingMin <= 0) {
      this.s.nextPingG = undefined;
      return;
    }
    let every = s.pingMin * MIN;
    let next = fromG + every;
    if (s.endgameRush && this.endG - next < RULES.rushLastMin * MIN) {
      every = Math.min(every, MIN);
      next = Math.max(fromG + every, Math.min(next, this.endG - RULES.rushLastMin * MIN));
      if (next <= fromG) next = fromG + every;
    }
    this.s.nextPingG = next < this.endG - 5_000 ? next : undefined;
  }

  // ---------- the clock ----------
  /** Advance timers. Call about once a second, and whenever something happens. */
  tick(now: number) {
    // A long gap means the referee's phone was asleep (or the page reloaded): positions are stale.
    const gap = this.s.lastTickAt != null ? now - this.s.lastTickAt : 0;
    this.s.lastTickAt = now;
    if (this.s.knocks?.length) {
      // Nobody could be heard while the referee's phone slept: give waiting phones a moment to ask again.
      if (gap > 15_000) for (const k of this.s.knocks) k.seen = now;
      const still = this.s.knocks.filter((k) => now - k.seen <= KNOCK_KEEP_MS);
      if (still.length !== this.s.knocks.length) {
        this.s.knocks = still;
        this.touch();
      }
    }
    if (this.s.phase === 'huddle') {
      const h = this.s.huddle;
      if (h && !h.result && now >= h.endsAt) this.closeVote(now);
      if (h?.result && h.resumeAt && now >= h.resumeAt) {
        this.s.huddle = undefined;
        if (this.s.phase === 'huddle') {
          this.s.phase = 'hunt';
          this.resume(now);
          this.checkWin(now);
          if (this.s.phase === 'hunt') this.addFeed({ kind: 'huddle', to: 'all', text: 'Back to it. Huddle over.', alert: true, tone: 'info' }, now);
        }
      }
      return;
    }
    if (!this.playing || this.s.paused) return;
    const g = this.gameNow(now);

    if (this.s.phase === 'headstart' && g >= this.headMs) {
      this.s.phase = 'hunt';
      if (this.undercover) this.addFeed({ kind: 'phase', to: 'all', text: 'Go! Quests are open, and the agents are out there. Trust nobody.', alert: true, tone: 'urgent' }, now);
      else {
        this.addFeed({ kind: 'phase', to: 'team:tagger', text: 'Head start is over. Go hunt!', alert: true, tone: 'urgent' }, now);
        this.addFeed({ kind: 'phase', to: 'team:runner', text: 'Head start is over. The taggers are coming!', alert: true, tone: 'urgent' }, now);
        this.addFeed({ kind: 'phase', to: 'spec', text: 'Head start over.' }, now);
      }
    }
    if (this.s.phase !== 'hunt' && this.s.phase !== 'headstart') return;

    // Zone stages
    for (const st of this.s.zoneStages) {
      if (!st.warned && g >= st.warnAt) {
        st.warned = true;
        const secs = Math.max(1, Math.ceil((st.at - g) / 1000));
        const when = secs >= 60 ? `${Math.round(secs / 60)} min` : `${secs} s`;
        const label = zoneLabel(st.shape, this.s.settings.units);
        const text = st.kind === 'surge' ? `Surge in ${when}! The zone jumps to a new ${label} spot. It's marked on your map.` : `Zone shrinks in ${when}, down to ${label}. Get inside the new edge.`;
        this.addFeed({ kind: 'zone', to: 'all', text, alert: true, tone: 'urgent' }, now);
      }
      if (!st.applied && g >= st.at) {
        st.applied = true;
        const label = zoneLabel(st.shape, this.s.settings.units);
        this.addFeed({ kind: 'zone', to: 'all', text: st.kind === 'surge' ? `Surge! New zone: ${label}.` : `The zone shrank to ${label}.`, alert: true, tone: 'info' }, now);
        this.touch();
      }
    }

    if (this.s.phase === 'hunt') {
      // Pings
      if (this.s.nextPingG != null && g >= this.s.nextPingG) {
        if (gap > 10_000 && g + 5000 < this.endG) {
          // Just woke up: wait a few seconds for fresh positions, then send one ping (not a burst).
          this.s.nextPingG = g + 5000;
        } else {
          const at = this.s.nextPingG;
          this.doPing(now);
          this.scheduleNextPing(at);
          for (let i = 0; i < 500 && this.s.nextPingG != null && g >= this.s.nextPingG; i++) this.scheduleNextPing(this.s.nextPingG);
        }
      }
      this.checkZone(now, g);
      this.checkSafe(now, g);
      this.checkDrops(now, g);
      this.checkQuests(now, g);
      // Sonar/radar expiry doesn't need events; views compute it.
      if (g >= this.endG) {
        this.timeUp(now);
        return;
      }
    }
  }

  private checkZone(now: number, g: number) {
    const s = this.s.settings;
    if (s.zone.kind === 'none') return;
    const { cur } = zoneAt(this.s.zoneStages, g);
    for (const r of this.players()) {
      if (r.status !== 'free' || r.team !== 'runner' || !r.fix) continue;
      const inside = isInside(cur, r.fix, r.fix.acc);
      if (inside) {
        if (r.outSinceG != null) {
          r.outSinceG = undefined;
          if (r.exposed) this.addFeed({ kind: 'zone', to: 'team:tagger', text: `${r.name} is back inside the zone.` }, now);
          r.exposed = false;
          this.addFeed({ kind: 'zone', to: r.id, text: "You're back inside the zone.", alert: true, tone: 'good' }, now);
        }
        continue;
      }
      if (r.outSinceG == null) {
        r.outSinceG = g;
        const parts: string[] = [];
        if (s.outExposeSec > 0) parts.push(`in ${s.outExposeSec} s taggers see you live`);
        if (s.outCatchSec > 0) parts.push(`after ${Math.round(s.outCatchSec / 60) >= 1 ? Math.round(s.outCatchSec / 60) + ' min' : s.outCatchSec + ' s'} you're ${s.mode === 'infection' ? 'infected' : s.mode === 'undercover' ? 'a ghost' : 'out'}`);
        this.addFeed({ kind: 'warn', to: r.id, text: `You're outside the zone! Get back in${parts.length ? ': ' + parts.join(', ') : ''}.`, alert: true, tone: 'urgent' }, now);
        this.touch();
        continue;
      }
      const outFor = g - r.outSinceG;
      if (!r.exposed && s.outExposeSec > 0 && outFor >= s.outExposeSec * 1000 && !this.undercover) {
        r.exposed = true;
        this.addFeed({ kind: 'zone', to: 'team:tagger', text: `${r.name} is outside the zone: showing live on your map.`, alert: true, tone: 'info' }, now);
        this.addFeed({ kind: 'warn', to: r.id, text: "You're exposed! Taggers can see you live until you're back inside.", alert: true, tone: 'urgent' }, now);
        this.touch();
      }
      if (s.outCatchSec > 0 && outFor >= s.outCatchSec * 1000) {
        this.catch(r, undefined, 'zone', now);
      }
    }
  }

  // ---------- safe zones ----------
  /** Game ms when the lobby-placed safe zones turn back into normal ground. */
  private get safeEndG(): number {
    return this.headMs + safeLastsMin(this.s.settings.roundMin) * MIN;
  }

  /** Every safe area right now, with when it runs out: the host's placed ones and live dropped ones. */
  safeAreas(g: number): { shape: ZoneShape; endsG: number }[] {
    const placed = (this.s.settings.safe ?? []).map((shape) => ({ shape, endsG: this.safeEndG }));
    const dropped = (this.s.safeDrops ?? []).map((d) => ({ shape: { kind: 'circle', c: d.at, r: d.r } as ZoneShape, endsG: d.endsG }));
    return [...placed, ...dropped].filter((a) => a.endsG > g);
  }

  /** When the safe area this player stands in runs out (the latest, if several overlap), or undefined when they're not in one. */
  private safeAreaEndG(p: PlayerState, now: number, g: number): number | undefined {
    if (!p.fix || now - p.fix.t > FRESH_FIX_MS) return undefined;
    const fix = p.fix;
    const ends = this.safeAreas(g)
      .filter((a) => isInside(a.shape, fix, Math.min(10, fix.acc)))
      .map((a) => a.endsG);
    return ends.length ? Math.max(...ends) : undefined;
  }

  private clearSafe(p: PlayerState) {
    p.safeState = undefined;
    p.safeSinceG = undefined;
    p.safeEndsG = undefined;
  }

  /** Update one runner's safe-zone state from their latest position. */
  private updateSafe(r: PlayerState, now: number, g: number) {
    const stayMs = RULES.safeStaySec * 1000;
    if (this.s.phase !== 'hunt' || r.status !== 'free' || r.team !== 'runner' || r.agent) {
      if (r.safeState) {
        this.clearSafe(r);
        this.touch();
      }
      return;
    }
    const endsG = this.safeAreaEndG(r, now, g);
    if (endsG == null) {
      if (r.safeState === 'in' || r.safeState === 'over') {
        const ranOut = r.safeEndsG != null && r.safeEndsG <= g;
        if (r.safeState === 'over' && !ranOut && !this.undercover) this.addFeed({ kind: 'zone', to: 'team:tagger', text: `${r.name} left the safe zone.` }, now);
        r.safeCoolG = g + RULES.safeCooldownSec * 1000;
      }
      if (r.safeState) {
        this.clearSafe(r);
        this.touch();
      }
      return;
    }
    if (r.safeEndsG !== endsG) {
      r.safeEndsG = endsG;
      this.touch();
    }
    if (!r.safeState) {
      if (r.safeCoolG != null && g < r.safeCoolG) {
        r.safeState = 'cool';
        this.addFeed({ kind: 'warn', to: r.id, text: `No cover yet: safe zones protect you again in ${minutes((r.safeCoolG - g) / MIN)}.`, alert: true, tone: 'urgent' }, now);
      } else {
        r.safeState = 'in';
        r.safeSinceG = g;
        this.addFeed({ kind: 'zone', to: r.id, text: `Safe zone: nobody can tag you here for ${minutes(Math.min(stayMs, endsG - g) / MIN)}.`, alert: true, tone: 'good' }, now);
      }
      this.touch();
      return;
    }
    if (r.safeState === 'in' && r.safeSinceG != null && g - r.safeSinceG >= stayMs) {
      r.safeState = 'over';
      this.addFeed(
        { kind: 'warn', to: r.id, text: this.undercover ? "Safe time's up! You can be tagged here now. Move on." : "Safe time's up! Taggers can see you live and tag you until you leave.", alert: true, tone: 'urgent' },
        now,
      );
      if (!this.undercover) this.addFeed({ kind: 'zone', to: 'team:tagger', text: `${r.name} stayed too long in a safe zone: showing live on your map.`, alert: true, tone: 'info' }, now);
      this.touch();
    }
  }

  /** True when a runner can't be tagged right now because they're inside a safe zone (checked fresh). */
  isSafe(r: PlayerState, now: number): boolean {
    const g = this.gameNow(now);
    this.updateSafe(r, now, g);
    return r.safeState === 'in';
  }

  private checkSafe(now: number, g: number) {
    const drops = this.s.safeDrops ?? [];
    const live = drops.filter((d) => d.endsG > g);
    if (live.length !== drops.length) {
      this.s.safeDrops = live;
      this.addFeed({ kind: 'zone', to: 'all', text: 'The safe spot is gone. Runners can be tagged there now.', alert: true, tone: 'info' }, now);
      this.touch();
    }
    if (this.s.settings.safe?.length && !this.s.safeGone && g >= this.safeEndG) {
      this.s.safeGone = true;
      this.addFeed({ kind: 'zone', to: 'all', text: 'Safe zones have run out. Runners can be tagged there now.', alert: true, tone: 'info' }, now);
      this.touch();
    }
    for (const r of this.players()) if (r.safeState || (r.team === 'runner' && r.status === 'free')) this.updateSafe(r, now, g);
  }

  private safeDrop(at: LatLng, now: number): CommandResult {
    if (this.s.phase !== 'hunt') return { ok: false, error: 'not-hunt', msg: 'Safe spots can be dropped during the chase.' };
    if (!at || !isFinite(at.lat) || !isFinite(at.lng)) return { ok: false, error: 'bad' };
    const g = this.gameNow(now);
    const used = this.s.safeDropsUsed ?? 0;
    if (used >= RULES.safeDropsPerRound) return { ok: false, error: 'none-left', msg: `That's all ${RULES.safeDropsPerRound} safe spots for this round.` };
    if ((this.s.safeDrops ?? []).some((d) => d.endsG > g)) return { ok: false, error: 'one-at-a-time', msg: 'One safe spot at a time. Wait for this one to go.' };
    const zone = zoneAt(this.s.zoneStages, g).cur;
    if (zone.kind !== 'none' && !isInside(zone, at)) return { ok: false, error: 'outside', msg: 'Drop it inside the zone.' };
    const spot = { lat: +at.lat, lng: +at.lng };
    this.s.safeDrops = [{ id: this.nextId('s'), at: spot, r: RULES.safeDropRadiusM, endsG: g + RULES.safeDropLastsMin * MIN }];
    this.s.safeDropsUsed = used + 1;
    this.addFeed(
      { kind: 'zone', to: 'all', text: `The host dropped a safe spot for ${minutes(RULES.safeDropLastsMin)}. Runners there can't be tagged for ${minutes(RULES.safeStaySec / 60)}.`, alert: true, tone: 'info' },
      now,
    );
    this.touch();
    return { ok: true };
  }

  private checkDrops(now: number, g: number) {
    const s = this.s.settings;
    if (!s.drops || this.undercover || s.zone.kind === 'none') return;
    // expire
    const before = this.s.drops.length;
    this.s.drops = this.s.drops.filter((d) => d.expiresAt > g);
    if (this.s.drops.length !== before) this.touch();
    // spawn
    if (this.s.nextDropG != null && g >= this.s.nextDropG) {
      const { cur } = zoneAt(this.s.zoneStages, g);
      if (this.s.drops.length < 2) {
        const at = randomPointInside(cur, this.rng, Math.min(30, zoneRadius(cur) * 0.2));
        if (at) {
          const forTeam: Drop['for'] = this.rng.pick(['runner', 'runner', 'tagger', 'any'] as const);
          const pool = forTeam === 'tagger' ? TAGGER_POWERS : forTeam === 'runner' ? RUNNER_POWERS : [...RUNNER_POWERS, ...TAGGER_POWERS];
          const d: Drop = { id: this.nextId('d'), at, for: forTeam, power: this.rng.pick(pool), spawnedAt: g, expiresAt: g + RULES.dropLastsMin * MIN };
          this.s.drops.push(d);
          const who = forTeam === 'any' ? 'anyone' : forTeam === 'runner' ? 'runners' : 'taggers';
          this.addFeed({ kind: 'drop', to: 'all', text: `Quest drop landed! First of the ${who === 'anyone' ? 'players' : who} to stand on it for ${RULES.dropHoldSec} s gets a power.`, alert: true, tone: 'info' }, now);
        }
      }
      this.s.nextDropG = g + RULES.dropEveryMin * MIN;
    }
    // claims
    for (const d of this.s.drops) {
      const eligible = this.players().filter(
        (p) => p.status === 'free' && p.team && (d.for === 'any' || d.for === p.team) && p.fix && now - p.fix.t < FRESH_FIX_MS && p.powers.length < MAX_POWERS,
      );
      const near = eligible
        .map((p) => ({ p, dist: haversine(p.fix!, d.at) }))
        .filter((x) => x.dist <= DROP_RADIUS + Math.min(15, x.p.fix!.acc))
        .sort((a, b) => a.dist - b.dist);
      const holder = d.claimBy ? near.find((x) => x.p.id === d.claimBy) : undefined;
      if (!holder) {
        if (near.length) {
          d.claimBy = near[0].p.id;
          d.claimSince = g;
        } else {
          d.claimBy = undefined;
          d.claimSince = undefined;
        }
        this.touch();
        continue;
      }
      if (d.claimSince != null && g - d.claimSince >= DROP_HOLD_MS) {
        const p = holder.p;
        const power: PowerId = d.for === 'any' ? this.rng.pick(p.team === 'tagger' ? TAGGER_POWERS : RUNNER_POWERS) : d.power;
        p.powers.push(power);
        p.dropsClaimed++;
        d.expiresAt = -1;
        this.addFeed({ kind: 'drop', to: p.id, text: `You got ${POWER_INFO[power].name}! ${POWER_INFO[power].desc}. Tap Use power when you need it.`, alert: true, tone: 'good' }, now);
        this.addFeed({ kind: 'drop', to: 'all', text: `${p.name} grabbed a quest drop.` }, now);
      }
    }
    this.s.drops = this.s.drops.filter((d) => d.expiresAt > g);
  }

  private checkQuests(now: number, g: number) {
    if (!this.undercover) return;
    let changed = false;
    for (const q of this.s.quests) {
      if (q.done) continue;
      const workers = this.players()
        .filter((p) => (p.status === 'free' || p.status === 'ghost') && p.team !== null && !p.agent && p.fix && now - p.fix.t < FRESH_FIX_MS)
        .map((p) => ({ p, dist: haversine(p.fix!, q.at) }))
        .filter((x) => x.dist <= QUEST_RADIUS + Math.min(15, x.p.fix!.acc))
        .sort((a, b) => a.dist - b.dist);
      const cur = q.workBy ? workers.find((w) => w.p.id === q.workBy) : undefined;
      if (!cur) {
        const nextBy = workers[0]?.p.id;
        if (nextBy !== q.workBy) {
          q.workBy = nextBy;
          q.workSince = nextBy ? g : undefined;
          changed = true;
        }
        continue;
      }
      if (q.workSince != null && g - q.workSince >= QUEST_HOLD_MS) {
        q.done = true;
        q.doneBy = cur.p.id;
        q.workBy = undefined;
        cur.p.questsDone++;
        const done = this.s.quests.filter((x) => x.done).length;
        this.addFeed({ kind: 'quest', to: 'all', text: `Quest complete: ${q.name} (${done}/${this.s.quests.length}).`, alert: true, tone: 'good' }, now);
        changed = true;
      }
    }
    if (changed) this.touch();
    if (this.s.quests.length && this.s.quests.every((q) => q.done)) this.finish(now, 'crew', 'quests');
  }

  private checkWin(now: number) {
    if (!this.playing) return;
    if (this.undercover) {
      const agents = this.freeAgents().length;
      const crew = this.freeRunners().length;
      // A small crew can still win on quests when it's down to one against one, so agents must catch everyone.
      const sweepNeeded = isSmallGroup(this.s.roundPlayers ?? 0);
      if (agents === 0) this.finish(now, 'crew', 'votes');
      else if (crew === 0 || (!sweepNeeded && agents >= crew)) this.finish(now, 'agents', 'agents');
      return;
    }
    const runners = this.players().filter((p) => p.team === 'runner' && p.status === 'free');
    const taggers = this.activeTaggers();
    if (runners.length === 0) this.finish(now, 'tagger', 'sweep');
    else if (taggers.length === 0) this.finish(now, 'runner', 'empty');
  }

  private timeUp(now: number) {
    if (this.undercover) {
      this.finish(now, 'agents', 'time');
      return;
    }
    const free = this.freeRunners().length;
    this.finish(now, free > 0 ? 'runner' : 'tagger', free > 0 ? 'time' : 'sweep');
  }

  finish(now: number, winner: RoundResult['winner'], reason: RoundResult['reason']) {
    if (this.s.phase === 'over') return;
    if (this.s.paused) this.resume(now);
    const g = this.gameNow(now);
    const huntMs = Math.max(0, g - this.headMs);
    for (const p of this.players()) {
      if (p.startTeam === 'runner' && p.status === 'free' && !p.agent && p.team === 'runner') p.survivedMs = huntMs;
      p.help = false;
      p.exposed = false;
    }
    const standings = this.computeStandings(winner, reason, huntMs);
    const played = this.players().filter((p) => p.startTeam);
    const counted = played.length >= RULES.seasonMinPlayers && huntMs >= RULES.seasonMinHuntMin * MIN;
    this.s.result = { winner, reason, endedG: g, endedAt: now, standings, counted };
    if (huntMs > 0) this.addToNight(standings, winner);
    this.s.phase = 'over';
    const msg =
      reason === 'host'
        ? 'The host ended the round.'
        : winner === 'runner'
          ? reason === 'empty'
            ? 'All taggers left. Runners win!'
            : "Time! Runners win: somebody's still free."
          : winner === 'tagger'
            ? 'Clean sweep! Taggers caught everyone.'
            : winner === 'crew'
              ? reason === 'quests'
                ? 'All quests done. The crew wins!'
                : 'Every agent was caught. The crew wins!'
              : winner === 'agents'
                ? reason === 'time'
                  ? 'Time! The quests were not finished. Agents win.'
                  : 'The agents took over. Agents win!'
                : 'Round over.';
    this.addFeed({ kind: 'phase', to: 'all', text: msg, alert: true, tone: 'info' }, now);
    this.touch();
  }

  /** Add a finished round to the running score. */
  private addToNight(standings: Standing[], winner: RoundResult['winner']) {
    const night = (this.s.night ??= {});
    this.s.nightRounds = (this.s.nightRounds ?? 0) + 1;
    for (const p of standings) {
      const n = (night[p.pid] ??= { pid: p.pid, name: p.name, emoji: p.emoji, color: p.color, points: 0, rounds: 0, wins: 0, taggerRounds: 0, lastTaggerRound: 0 });
      Object.assign(n, { name: p.name, emoji: p.emoji, color: p.color });
      n.points += p.points;
      n.rounds++;
      if (wonRound(this.s.settings.mode, winner, p)) n.wins++;
      if (!this.undercover && p.startTeam === 'tagger') {
        n.taggerRounds++;
        n.lastTaggerRound = this.s.round;
      }
    }
  }

  private nightView(): PlayerView['night'] {
    if (this.playing || !this.s.nightRounds) return undefined;
    const scores = Object.values(this.s.night ?? {}).sort((a, b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name));
    return { rounds: this.s.nightRounds, scores: scores.slice(0, this.maxPlayers) };
  }

  computeStandings(winner: RoundResult['winner'], reason: RoundResult['reason'], huntMs: number): Standing[] {
    const out: Standing[] = [];
    const hostEnded = reason === 'host';
    for (const p of this.players()) {
      if (!p.startTeam) continue;
      let pts = 0;
      if (this.undercover) {
        if (p.agent) {
          pts += p.tags * POINTS.agentPerTag;
          if (winner === 'agents' && !hostEnded) pts += POINTS.agentsWin;
        } else {
          pts += p.questsDone * POINTS.crewPerQuest;
          if (winner === 'crew' && !hostEnded) pts += POINTS.crewWin;
        }
      } else {
        if (p.startTeam === 'runner') {
          const survived = p.caughtG != null ? Math.max(0, p.caughtG - this.headMs) : huntMs;
          pts += Math.min(POINTS.runnerTimeCap, Math.floor(survived / (5 * MIN)) * POINTS.runnerPer5Min);
          if (p.team === 'runner' && p.status === 'free' && winner === 'runner' && reason === 'time') pts += POINTS.runnerSurvived;
        } else if (winner === 'tagger' && reason === 'sweep' && !hostEnded) pts += POINTS.taggerSweep;
        pts += p.tags * POINTS.perTag;
        pts += p.dropsClaimed * POINTS.perDrop;
      }
      out.push({
        pid: p.id,
        name: p.name,
        emoji: p.emoji,
        color: p.color,
        team: p.team ?? p.startTeam,
        startTeam: p.startTeam,
        status: p.status,
        tags: p.tags,
        survivedMs: p.startTeam === 'runner' ? (p.caughtG != null ? Math.max(0, p.caughtG - this.headMs) : huntMs) : 0,
        distanceM: Math.round(p.distanceM),
        topSpeed: Math.round(p.topSpeed * 10) / 10,
        points: pts,
        caughtBy: p.caughtBy,
        caughtHow: p.caughtHow,
        undercover: this.undercover ? p.agent : undefined,
        questsDone: this.undercover ? p.questsDone : undefined,
      });
    }
    out.sort((a, b) => b.points - a.points || b.tags - a.tags || b.survivedMs - a.survivedMs || a.name.localeCompare(b.name));
    return out;
  }

  // ---------- battery ----------
  /** A phone reports its battery. The host hears once at 15% and once at 5% (again after a recharge). */
  private battery(p: PlayerState, pct: number, charging: boolean, now: number): CommandResult {
    if (!Number.isFinite(pct)) return { ok: false, error: 'bad-battery' };
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    p.battery = pct;
    p.charging = charging;
    if (charging || pct > 25) p.batteryWarned = undefined;
    else {
      const level = pct <= 5 ? 5 : pct <= 15 ? 15 : 0;
      if (level && (p.batteryWarned == null || level < p.batteryWarned)) {
        p.batteryWarned = level;
        if (p.id !== this.s.hostId)
          this.addFeed({ kind: 'warn', to: this.s.hostId, text: `${p.name}'s battery is at ${pct}%.${level === 5 ? ' Their phone may switch off soon.' : ''}`, alert: true, tone: 'info' }, now);
      }
    }
    this.touch();
    return { ok: true };
  }

  // ---------- replay ----------
  /** The finished round, ready to play back on the map. Null until the round is over. */
  replay(): Replay | null {
    const r = this.s.result;
    if (this.s.phase !== 'over' || !r || this.s.startedAt == null) return null;
    const start = this.s.startedAt;
    const sec = (t: number) => Math.max(0, Math.round((t - start) / 1000));
    const played = this.players().filter((p) => p.startTeam);
    const each = Math.max(40, Math.floor(REPLAY_POINTS / Math.max(1, played.length)));
    const players = played.map((p) => {
      const src = p.trail;
      const step = Math.max(1, Math.ceil(src.length / each));
      const pts = src.filter((_, i) => i % step === 0 || i === src.length - 1).map((f) => [sec(f.t), Math.round(f.lat * 1e5) / 1e5, Math.round(f.lng * 1e5) / 1e5] as [number, number, number]);
      return { pid: p.id, name: p.name, emoji: p.emoji, color: p.color, team: p.startTeam!, ...(this.undercover ? { agent: p.agent } : {}), pts };
    });
    const tags = played
      .filter((p) => p.caughtAt)
      .map((p) => ({ t: sec(p.caughtAt!.t), pid: p.id, by: p.caughtBy, how: p.caughtHow, lat: Math.round(p.caughtAt!.lat * 1e5) / 1e5, lng: Math.round(p.caughtAt!.lng * 1e5) / 1e5 }))
      .sort((a, b) => a.t - b.t);
    const zones: Replay['zones'] = this.s.zoneStages.length
      ? this.s.zoneStages.filter((z) => z.at <= r.endedG).map((z) => ({ t: Math.round(z.at / 1000), shape: z.shape }))
      : this.s.settings.zone.kind !== 'none'
        ? [{ t: 0, shape: this.s.settings.zone }]
        : [];
    const nogo = this.s.settings.nogo?.length ? this.s.settings.nogo : undefined;
    return { round: this.s.round, mode: this.s.settings.mode, start, end: r.endedAt, headSec: Math.round(this.headMs / 1000), players, tags, zones, ...(nogo ? { nogo } : {}) };
  }

  // ---------- visibility ----------
  /** Which encrypted channel a player publishes live positions on, and which they can read. */
  /**
   * Which encryption audiences a player belongs to. `pub` is the team they share their position (and voice chat) with;
   * `read` lists the audiences whose messages they may open. 'E' is everyone in the game, for the host's voice
   * broadcasts.
   */
  audiences(id: string): { pub: string | null; read: string[] } {
    const p = this.s.players[id];
    if (!p || p.status === 'left') return { pub: null, read: [] };
    if (!this.playing) return { pub: null, read: ['E'] };
    if (this.undercover) {
      if (p.status === 'free' && p.team) return { pub: 'A', read: ['A', 'E'] };
      return { pub: 'G', read: ['A', 'G', 'E'] };
    }
    if (this.isSpectator(p)) return { pub: 'S', read: ['R', 'T', 'S', 'E'] };
    return p.team === 'tagger' ? { pub: 'T', read: ['T', 'E'] } : { pub: 'R', read: ['R', 'E'] };
  }

  private canSeeFeed(p: PlayerState, f: FeedItem, spectator: boolean): boolean {
    if (f.skip?.includes(p.id)) return false;
    if (f.to === 'all') return true;
    if (f.to === p.id) return true;
    if (f.to.includes(',')) return f.to.split(',').includes(p.id);
    if (f.to === 'spec') return spectator;
    if (f.to === 'agents') return p.agent || (spectator && this.undercover);
    if (spectator) return false;
    if (f.to === 'team:runner') return p.team === 'runner';
    if (f.to === 'team:tagger') return p.team === 'tagger';
    return false;
  }

  viewFor(id: string, now: number): PlayerView {
    const me = this.s.players[id];
    const s = this.s.settings;
    const g = this.s.startedAt != null ? this.gameNow(now) : -1;
    const spectator = !!me && this.isSpectator(me);
    const over = this.s.phase === 'over';
    // Undercover: ghosts and voted-out players are still among the crew in real life, so only people
    // outside the round (a referee host, late joiners) learn who the agents are before the end.
    const knowsAgents = over || (!!me && me.team === null);

    const players: PublicPlayer[] = this.players().map((p) => {
      let team: Team | null = p.team;
      let agent: boolean | undefined;
      if (this.undercover && this.playing) {
        team = p.team ? 'runner' : null;
        if (knowsAgents || (me?.agent && p.agent)) agent = p.agent;
      } else if (this.undercover && over) agent = p.agent;
      return {
        id: p.id,
        name: p.name,
        emoji: p.emoji,
        color: p.color,
        team,
        pref: p.pref,
        forced: p.forced,
        status: p.status,
        isHost: p.id === this.s.hostId,
        connected: p.connected,
        tags: this.undercover && !knowsAgents ? 0 : p.tags,
        help: p.help,
        agent,
        infected: s.mode === 'infection' && p.startTeam === 'runner' && p.team === 'tagger' ? true : undefined,
        seasonPts: p.seasonPts,
        spectator: p.spectator || undefined,
        fpub: p.fpub,
        battery: id === this.s.hostId && p.battery != null && !p.charging ? p.battery : undefined,
        gps: id === this.s.hostId && this.s.phase === 'lobby' ? p.gps : undefined,
      };
    });

    // Live positions
    const live: LivePos[] = [];
    const push = (p: PlayerState, why: LivePos['why']) => {
      if (!p.fix || (p.status === 'left' && !p.watching)) return;
      live.push({ pid: p.id, lat: p.fix.lat, lng: p.fix.lng, acc: p.fix.acc, t: p.fix.t, hdg: p.fix.hdg, why });
    };
    if (me && (this.playing || over)) {
      for (const p of this.players()) {
        if (p.id === id) {
          push(p, 'self');
          continue;
        }
        if (p.help) {
          push(p, 'help');
          continue;
        }
        if (over) continue;
        if (spectator) {
          if (p.status !== 'left') push(p, 'spectator');
          continue;
        }
        if (this.undercover) {
          if (p.status === 'free' && p.team) push(p, 'everyone');
          continue;
        }
        if (p.status !== 'free') continue;
        if (p.team === me.team) push(p, 'team');
        else if (me.team === 'tagger' && p.team === 'runner' && (p.exposed || p.safeState === 'over')) push(p, 'exposed');
        else if (me.team === 'runner' && p.team === 'tagger' && me.effects.radarUntilG != null && g < me.effects.radarUntilG) push(p, 'radar');
      }
    }

    // Pings: taggers and spectators
    let pings: PingMark[] = [];
    if (me && !this.undercover && (me.team === 'tagger' || spectator || over)) {
      const stillRelevant = new Set(this.players().filter((p) => p.team === 'runner' && p.status === 'free').map((p) => p.id));
      pings = this.s.pings.filter((m) => over || spectator || stillRelevant.has(m.pid));
      if (!spectator && !over) pings = pings.map((m) => ({ ...m, decoy: undefined }));
    }

    const zv = this.s.startedAt != null && this.s.zoneStages.length ? zoneAt(this.s.zoneStages, Math.max(0, g)) : { cur: s.zone, idx: 0, next: undefined };
    const nextStage = zv.next && g >= zv.next.warnAt ? zv.next : undefined;
    const upcoming = this.playing && zv.next ? { atG: zv.next.at, kind: zv.next.kind === 'surge' ? ('surge' as const) : ('shrink' as const) } : undefined;

    const feed = me ? this.s.feed.filter((f) => this.canSeeFeed(me, f, spectator)).slice(-VIEW_FEED) : [];

    const runnersTotal = this.players().filter((p) => p.startTeam === 'runner' && !p.agent).length;
    const runnersFree = this.freeRunners().length;

    let lastPing: PingMark | undefined;
    if (me && me.team === 'runner') for (const m of this.s.pings) if (m.pid === id) lastPing = m;

    let sonarM: number | undefined;
    if (me && me.effects.sonarUntilG != null && g < me.effects.sonarUntilG && me.fix) {
      let best = Infinity;
      for (const r of this.freeRunners()) if (r.fix) best = Math.min(best, haversine(me.fix, r.fix));
      if (isFinite(best)) sonarM = Math.round(best / 10) * 10;
    }

    const codeMisses = (me?.codeMisses || []).filter((m) => g - m < CODE_LOCK_MS);
    const huddle = this.s.huddle
      ? {
          calledBy: this.s.huddle.calledBy,
          reason: this.s.huddle.reason,
          endsAt: this.s.huddle.endsAt,
          voted: Object.keys(this.s.huddle.votes),
          myVote: this.s.huddle.votes[id],
          result: this.s.huddle.result,
          resumeAt: this.s.huddle.resumeAt,
        }
      : undefined;

    return {
      v: 1,
      code: this.s.code,
      me: id,
      hostId: this.s.hostId,
      phase: this.s.phase,
      round: this.s.round,
      now,
      game: g,
      paused: this.s.paused,
      settings: s,
      players,
      you: {
        id,
        team: me?.team ?? null,
        status: me?.status ?? 'left',
        pref: me?.pref ?? 'random',
        tagCode: me && me.team && me.status === 'free' && !this.undercover ? me.tagCode : undefined,
        outOfZone:
          me?.outSinceG != null
            ? {
                sinceG: me.outSinceG,
                exposeG: s.outExposeSec > 0 && !this.undercover ? me.outSinceG + s.outExposeSec * 1000 : undefined,
                catchG: s.outCatchSec > 0 ? me.outSinceG + s.outCatchSec * 1000 : undefined,
              }
            : undefined,
        exposed: !!me?.exposed,
        caughtHow: me && me.status !== 'free' ? me.caughtHow : undefined,
        powers: me?.powers ?? [],
        effects: me?.effects ?? {},
        agent: !!me?.agent,
        questsDone: me?.questsDone ?? 0,
        huddlesLeft: me?.huddlesLeft ?? 0,
        canTagG: me?.agent && me.lastTagG != null ? me.lastTagG + s.undercover.tagCooldownSec * 1000 : undefined,
        lastPing,
        help: !!me?.help,
        survivedMs: me?.startTeam === 'runner' ? (me.caughtG != null ? Math.max(0, me.caughtG - this.headMs) : Math.max(0, g - this.headMs)) : 0,
        distanceM: Math.round(me?.distanceM ?? 0),
        tags: me?.tags ?? 0,
        sonarM,
        codeLockG: codeMisses.length >= RULES.codeTries ? codeMisses[0] + CODE_LOCK_MS : undefined,
        safe:
          me?.safeState === 'in' && me.safeSinceG != null
            ? { untilG: Math.min(me.safeSinceG + RULES.safeStaySec * 1000, me.safeEndsG ?? Infinity) }
            : me?.safeState === 'over'
              ? { over: true }
              : me?.safeState === 'cool' && me.safeCoolG != null
                ? { coolG: me.safeCoolG }
                : undefined,
      },
      timers: {
        headEndG: this.s.startedAt != null ? this.headMs : undefined,
        roundEndG: this.s.startedAt != null ? this.endG : undefined,
        nextPingG: this.s.nextPingG,
        lastPingG: this.s.lastPingG,
        pingN: this.s.pingCount,
      },
      zone: { cur: zv.cur, next: nextStage ? { shape: nextStage.shape, atG: nextStage.at, kind: nextStage.kind === 'surge' ? 'surge' : 'shrink' } : undefined, upcoming, stage: zv.idx, stages: this.s.zoneStages.length },
      live,
      pings,
      feed,
      drops: this.playing ? this.s.drops.map((d) => ({ ...d })) : [],
      quests: this.undercover && (this.playing || over) ? this.s.quests.map((q) => ({ ...q })) : [],
      safeEndG: this.s.startedAt != null && s.safe.length ? this.safeEndG : undefined,
      safeDrops: this.playing ? (this.s.safeDrops ?? []).filter((d) => d.endsG > g).map((d) => ({ ...d, at: { ...d.at } })) : [],
      safeDropsLeft: id === this.s.hostId && this.playing ? Math.max(0, RULES.safeDropsPerRound - (this.s.safeDropsUsed ?? 0)) : undefined,
      knocks: id === this.s.hostId && this.s.knocks?.length ? this.s.knocks.map(({ seen: _, ...k }) => k) : undefined,
      huddle,
      result: this.s.result,
      night: this.nightView(),
      counts: {
        runnersFree: this.undercover && !knowsAgents ? this.players().filter((p) => p.status === 'free' && p.team).length : runnersFree,
        runnersTotal: this.undercover && !knowsAgents ? this.players().filter((p) => p.startTeam).length : runnersTotal,
        taggers: this.undercover && !knowsAgents ? 0 : this.activeTaggers().length,
        players: this.players().filter((p) => p.status !== 'left').length,
        questsDone: this.s.quests.filter((q) => q.done).length,
        questsTotal: this.s.quests.length,
      },
      rev: this.s.rev,
    };
  }
}

/** "2 min", "1 min 30 s", "45 s" */
export function minutes(m: number): string {
  const total = Math.round(m * 60);
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  if (!mm) return `${ss} s`;
  return ss ? `${mm} min ${ss} s` : `${mm} min`;
}

export function describeCatch(how: CaughtHow | undefined): string {
  switch (how) {
    case 'confirm':
      return 'tagged';
    case 'code':
      return 'tagged by code';
    case 'scan':
      return 'tagged';
    case 'zone':
      return 'out of zone';
    case 'host':
      return 'marked by host';
    case 'agent':
      return 'tagged by an agent';
    case 'vote':
      return 'voted out';
    default:
      return '';
  }
}

export { formatDistance };
