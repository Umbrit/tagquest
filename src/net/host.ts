// HostSession: this phone is the referee. It runs the GameRoom, plays as the host's player, and
// (in online games) serves every other phone over encrypted relay messages.
import { GameRoom, REPLAY_POINTS } from '../engine/room';
import type { Command, CommandResult, Fix, PlayerView, Profile, RoomState, Settings } from '../engine/types';
import { SessionBase, defaultStore, type KeyStore } from './session';
import { RelayPool, pickRelays, type RelayInfo } from './nostr';
import {
  importAesKey,
  importKeyPair,
  newAesKeyRaw,
  newKeyPair,
  pairKey,
  randomId,
  roomKey,
  roomTopic,
  seal,
  tryOpen,
  type KeyPair,
} from './crypto';
import {
  MAX_EVENT_BYTES,
  outranks,
  parseWire,
  type AudKey,
  type BackupCopy,
  type BackupTrails,
  type CmdBody,
  type FramePayload,
  type HelloBody,
  type PeerSeat,
  type SignalBody,
  type Term,
  type VoiceBody,
  type WelcomeBody,
  type Wire,
} from './protocol';
import { JOIN_SAVE_KEY, type ClientSeat, type SavedJoin } from './client';

export const HOST_SAVE_KEY = 'tq.host';
const FRAME_MIN_GAP = 1200;
const FRAME_NORMAL_EVERY = 6000;
const FRAME_HEARTBEAT = 20000;
const PEER_TIMEOUT = 60000;
const POS_EVERY = 5000;
/** Backups: how many phones keep a copy, and how often each one hears from us and gets a fresh copy. */
const BACKUPS = 2;
const BACKUP_FRAME_EVERY = 5000;
const COPY_EVERY = 20_000;
const TRAILS_EVERY = 45_000;
const COPY_FEED = 80;
/** A phone this quiet can't be the backup. */
const BACKUP_FRESH = 30_000;
const BACKUP_QUIET = 20_000;
/** After sleeping this long, check whether another phone took over before refereeing again. */
const SLEPT_MS = 14_000;
const CHECK_MS = 3000;
const CHECK_MAX_MS = 20_000;
/** A host away this long hands the controls to whoever is refereeing, until they're back. */
const HOST_AWAY_MS = 60_000;
/** Commands that change nothing a backup needs to hear about straight away. */
const MINOR = new Set<Command['t']>(['here', 'battery', 'gps', 'seasonPts']);

export interface SavedHost {
  v: 1;
  code: string;
  pid: string;
  online: boolean;
  room: RoomState;
  key: { pub: string; jwk: JsonWebKey } | null;
  peers: Record<string, PeerSeat>;
  aud: Record<string, { ep: number; k: string; members: string[] }>;
  relays?: string[];
  savedAt: number;
  /** Goes up by at least one with every takeover. */
  term?: number;
  /** Referee clock minus this phone's clock (a phone that took over keeps the first host's clock). */
  clock?: number;
  /** This phone's own seat as a player, for when another phone referees. */
  seat?: { pub: string; jwk: JsonWebKey; resume: string };
}

export interface HostOptions {
  code: string;
  pid: string;
  profile: Profile;
  settings?: Partial<Settings>;
  seasonPts?: number;
  online: boolean;
  relays?: string[];
  store?: KeyStore;
  saved?: SavedHost;
  WebSocketImpl?: typeof WebSocket;
  tickMs?: number;
  autoTick?: boolean;
  seed?: number;
  log?: (m: string) => void;
  /** The host's friend key. */
  fpub?: string;
  /** How long a phone can stay silent before it counts as gone (tests shorten it). */
  peerTimeoutMs?: number;
  /** Running in the Android app. */
  native?: boolean;
  /** Taking over from this player's phone (with `saved` made from the backup copy, and the phone's open relays). */
  takeFrom?: string;
  pool?: RelayPool;
  /** Tests shorten these. */
  hostAwayMs?: number;
  sleptMs?: number;
}

interface Peer {
  pub: string;
  key: CryptoKey;
  resume: string;
  /** Can take over as referee (see HelloBody.can). */
  can: number;
  /** What this phone's backup copy holds (while it's a backup). */
  copy?: { key: string; rev: number; at: number; trails: string; trailsAt: number };
  lastMsgAt: number;
  lastFrameAt: number;
  lastHash: string;
  lastFeedId: number;
  lastPhase: string;
  needFrame: boolean;
  /** Round whose replay this phone already has. */
  replayRound?: number;
  acks: { id: number; res: CommandResult }[];
  done: Map<number, CommandResult>;
  bye?: string;
}

interface Aud {
  ep: number;
  k: string;
  key: Promise<CryptoKey>;
  members: Set<string>;
  /** Older key kept briefly so in-flight messages still open. */
  prev?: { ep: number; key: Promise<CryptoKey> };
}

function viewHash(v: PlayerView): string {
  return JSON.stringify(v, (k, val) => (k === 'now' || k === 'game' || k === 'rev' ? undefined : val));
}

export class HostSession extends SessionBase {
  readonly kind = 'host' as const;
  room: GameRoom;
  readonly online: boolean;
  relayUrls: string[] = [];
  private opts: HostOptions;
  private store: KeyStore;
  private keyPair?: KeyPair;
  private pool?: RelayPool;
  private rk?: CryptoKey;
  private peers = new Map<string, Peer>();
  private aud = new Map<string, Aud>();
  private frameSeq = 0;
  private lastFlush = 0;
  private flushQueued = false;
  private timer?: ReturnType<typeof setInterval>;
  private lastTickAt = 0;
  private lastSavedRev = -1;
  private lastSaveAt = 0;
  private lastPosAt = 0;
  private closed = false;
  term: number;
  /** Phones that keep a copy of the game, first in line first. */
  backups: string[] = [];
  /** Another phone took over: this one carries on as a player from this seat. */
  onDemote?: (seat: ClientSeat) => void;
  private clock: number;
  private seat?: { kp: KeyPair; resume: string; key: CryptoKey };
  /** Bumped by every command a backup should know about at once. */
  private changes = 0;
  /** Checking whether another phone took over while this one slept. */
  private checking?: { since: number; heardAt?: number };
  private settledWaiters: (() => void)[] = [];
  private hostAwaySince?: number;

  private constructor(opts: HostOptions, room: GameRoom) {
    super(opts.code, opts.pid);
    this.opts = opts;
    this.online = opts.online;
    this.store = opts.store ?? defaultStore();
    this.room = room;
    this.term = opts.saved?.term ?? 1;
    this.clock = opts.saved?.clock ?? 0;
  }

  /** The referee clock. */
  private now(): number {
    return Date.now() + this.clock;
  }

  static async create(opts: HostOptions): Promise<HostSession> {
    const now = Date.now();
    let room: GameRoom;
    if (opts.saved) room = GameRoom.restore(opts.saved.room);
    else {
      room = new GameRoom({ code: opts.code, hostId: opts.pid, host: opts.profile, now, settings: opts.settings, seed: opts.seed, hostFpub: opts.fpub });
      if (opts.seasonPts != null) room.apply(opts.pid, { t: 'seasonPts', pts: opts.seasonPts }, now);
    }
    const h = new HostSession(opts, room);
    await h.init();
    return h;
  }

  private async init() {
    const saved = this.opts.saved;
    const now = this.now();
    if (this.online) {
      this.keyPair = saved?.key ? await importKeyPair(saved.key.pub, saved.key.jwk) : await newKeyPair();
      this.rk = await roomKey(this.code);
      if (saved) {
        for (const [pid, p] of Object.entries(saved.peers)) {
          const key = await pairKey(this.keyPair, p.pub, `${this.code}|${pid}`);
          this.peers.set(pid, this.newPeer(p.pub, key, p.resume, now, p.can, p.done));
        }
        for (const [a, x] of Object.entries(saved.aud)) this.aud.set(a, { ep: x.ep, k: x.k, key: importAesKey(x.k), members: new Set(x.members) });
      }
      const kp = saved?.seat ? await importKeyPair(saved.seat.pub, saved.seat.jwk) : await newKeyPair();
      this.seat = { kp, resume: saved?.seat?.resume ?? randomId(12), key: await pairKey(this.keyPair, kp.pub, `${this.code}|${this.pid}`) };
      const topic = await roomTopic(this.code);
      this.relayUrls = this.opts.relays?.length ? this.opts.relays : saved?.relays?.length ? saved.relays : pickRelays(topic);
      const handlers = {
        onContent: (c: string) => void this.onWire(c),
        onStatus: (n: number, list: RelayInfo[]) => this.setStatus({ state: n > 0 && !this.checking ? 'online' : 'connecting', relays: n, relaysTotal: list.filter((r) => r.state !== 'retired').length }),
      };
      this.status = { state: 'connecting', relays: 0, relaysTotal: this.relayUrls.length };
      if (this.opts.takeFrom) this.room.takeOver(this.pid, this.opts.takeFrom, now);
      // Reopened after a while: another phone may be running this game by now.
      else if (saved?.seat && Date.now() - saved.savedAt > (this.opts.sleptMs ?? SLEPT_MS) - 4000) this.checking = { since: Date.now() };
      if (this.opts.pool) {
        this.pool = this.opts.pool;
        this.pool.rebind(handlers);
      } else this.pool = new RelayPool({ urls: this.relayUrls, topic, WebSocketImpl: this.opts.WebSocketImpl, log: this.opts.log, ...handlers });
    } else this.status = { state: 'online' };
    this.refresh(now);
    if (this.opts.autoTick !== false) this.timer = setInterval(() => this.tick(), this.opts.tickMs ?? 1000);
    if (this.opts.takeFrom) this.tick();
  }

  private newPeer(pub: string, key: CryptoKey, resume: string, now: number, can = 0, done: [number, CommandResult][] = []): Peer {
    return { pub, key, resume, can, lastMsgAt: now, lastFrameAt: 0, lastHash: '', lastFeedId: 0, lastPhase: '', needFrame: true, acks: [], done: new Map(done) };
  }

  private viewOf(pid: string, now: number): PlayerView {
    return { ...this.room.viewFor(pid, now), ref: this.pid, backup: this.backups[0] };
  }

  /** Recompute the host's own view. */
  private refresh(now: number) {
    const v = this.viewOf(this.pid, now);
    if (v.phase === 'over') {
      if (this.replay?.round !== v.round) this.replay = this.room.replay();
    } else if (this.replay && v.phase !== 'lobby') this.replay = null;
    this.acceptView(v);
  }

  tick(now = this.now()) {
    if (this.closed) return;
    // After this phone slept, nobody could reach it: give players a moment before calling them gone.
    const timeout = this.opts.peerTimeoutMs ?? PEER_TIMEOUT;
    if (!this.checking && this.backups.length && this.lastTickAt && now - this.lastTickAt > (this.opts.sleptMs ?? SLEPT_MS)) {
      this.checking = { since: Date.now() };
      this.setStatus({ state: 'connecting' });
      this.pool?.check();
    }
    if (this.checking && !this.checkDone()) return;
    if (this.lastTickAt && now - this.lastTickAt > 15_000) for (const peer of this.peers.values()) peer.lastMsgAt = Math.max(peer.lastMsgAt, now - timeout / 2);
    this.lastTickAt = now;
    this.room.tick(now);
    for (const [pid, peer] of this.peers) {
      const p = this.room.player(pid);
      if (p && p.connected && now - peer.lastMsgAt > timeout) this.room.setConnected(pid, false, now);
    }
    this.checkHost(now);
    if (this.online) this.electBackups(now);
    this.refresh(now);
    if (this.online) {
      this.syncAudiences();
      void this.flush(now);
    }
    this.persist(now);
  }

  // ---------- backup hosts ----------
  /**
   * This phone slept, or reopened a saved game. Before refereeing again, call out on the relays: a phone that took over
   * answers with a frame from a higher term (see onWire) and this one steps down. Silence means nobody did.
   */
  private checkDone(): boolean {
    const c = this.checking!;
    const t = Date.now();
    if (!c.heardAt && this.pool?.heardSince(c.since)) c.heardAt = t;
    if ((c.heardAt && t - c.heardAt > CHECK_MS) || t - c.since > CHECK_MAX_MS) {
      this.settle();
      for (const peer of this.peers.values()) peer.needFrame = true;
      this.setStatus({ state: this.pool?.connected() ? 'online' : 'connecting' });
      return true;
    }
    this.pool?.publish(JSON.stringify({ v: 1, k: 'f', s: ++this.frameSeq, to: {} } satisfies Wire));
    return false;
  }

  private settle() {
    this.checking = undefined;
    for (const fn of this.settledWaiters.splice(0)) fn();
  }

  /** Resolves once this phone knows whether it's still the referee. */
  settled(): Promise<void> | null {
    return this.checking ? new Promise((r) => this.settledWaiters.push(r)) : null;
  }

  /** The host's controls follow the host: away for a while, the referee's phone stands in; back again, they return. */
  private checkHost(now: number) {
    const { hostId, homeHost } = this.room.s;
    const here = (pid: string) => {
      const p = this.room.player(pid);
      return !!p && p.connected && (p.status !== 'left' || !!p.watching);
    };
    if (homeHost && here(homeHost)) this.room.setHost(homeHost, now);
    else if (hostId !== this.pid && !here(hostId)) {
      this.hostAwaySince ??= now;
      if (now - this.hostAwaySince >= (this.opts.hostAwayMs ?? HOST_AWAY_MS)) this.room.setHost(this.pid, now);
      else return;
    }
    this.hostAwaySince = undefined;
  }

  /** Pick the phones that keep a copy: reachable ones, the Android app first (it survives a locked screen), then by battery. */
  private electBackups(now: number, anyone = false) {
    const list: { pid: string; score: number }[] = [];
    for (const [pid, peer] of this.peers) {
      const p = this.room.player(pid);
      if (!peer.can || pid === this.pid || this.room.s.banned.includes(pid) || !p || !p.connected || (p.status === 'left' && !p.watching)) continue;
      const already = this.backups.includes(pid);
      if (!anyone && now - peer.lastMsgAt > (already ? BACKUP_QUIET : BACKUP_FRESH)) continue;
      const power = p.battery == null || p.charging || p.battery > 20 ? 20 : p.battery > 10 ? 5 : 0;
      list.push({ pid, score: (peer.can > 1 ? 40 : 0) + power + (already ? 10 : 0) });
    }
    list.sort((a, b) => b.score - a.score);
    const next = list.slice(0, BACKUPS).map((x) => x.pid);
    if (next.join() === this.backups.join()) return;
    for (const pid of this.backups) {
      // A removed player's phone may already be gone from the list.
      const peer = this.peers.get(pid);
      if (peer && !next.includes(pid)) peer.copy = undefined;
    }
    this.backups = next;
    for (const pid of next) this.peers.get(pid)!.needFrame = true;
  }

  private makeCopy(): BackupCopy {
    const s = this.room.toJSON();
    const seats: Record<string, PeerSeat> = {};
    for (const [pid, p] of this.peers) seats[pid] = { pub: p.pub, resume: p.resume, can: p.can, done: [...p.done].slice(-5) };
    seats[this.pid] = { pub: this.seat!.kp.pub, resume: this.seat!.resume, can: this.opts.native ? 2 : 1 };
    return {
      room: { ...s, feed: s.feed.slice(-COPY_FEED), players: Object.fromEntries(Object.entries(s.players).map(([pid, p]) => [pid, { ...p, trail: p.trail.slice(-1) }])) },
      key: { pub: this.keyPair!.pub, jwk: this.keyPair!.jwk! },
      peers: seats,
      aud: this.savedAud(),
    };
  }

  private makeTrails(): BackupTrails {
    const players = this.room.players().filter((p) => p.trail.length > 1);
    const each = Math.max(40, Math.floor(REPLAY_POINTS / Math.max(1, players.length)));
    const pts: BackupTrails['pts'] = {};
    for (const p of players) {
      const step = Math.max(1, Math.ceil(p.trail.length / each));
      pts[p.id] = p.trail.filter((_, i) => i % step === 0).map((f) => [Math.round(f.t), +f.lat.toFixed(5), +f.lng.toFixed(5)]);
    }
    return { round: this.room.s.round, pts };
  }

  /** What each backup needs right now: the game when something happened (or every so often), the routes now and then. */
  private copiesDue(now: number): { peer: Peer; pid: string; payload: FramePayload }[] {
    const s = this.room.s;
    const key = `${this.changes}:${s.feedSeq}:${s.phase}`;
    const trailsKey = `${s.round}:${s.phase === 'over'}`;
    let copy: BackupCopy | undefined;
    let trails: BackupTrails | undefined;
    const out: { peer: Peer; pid: string; payload: FramePayload }[] = [];
    this.backups.forEach((pid, bk) => {
      const peer = this.peers.get(pid);
      if (!peer) return;
      const c = (peer.copy ??= { key: '', rev: -1, at: 0, trails: '', trailsAt: 0 });
      if (c.key !== key || (c.rev !== s.rev && now - c.at >= COPY_EVERY)) {
        out.push({ pid, peer, payload: { term: this.term, ref: this.pid, bk, copy: (copy ??= this.makeCopy()) } });
        c.key = key;
        c.rev = s.rev;
        c.at = now;
      }
      if (s.startedAt != null && (c.trails !== trailsKey || (s.phase !== 'over' && now - c.trailsAt >= TRAILS_EVERY))) {
        out.push({ pid, peer, payload: { term: this.term, ref: this.pid, bk, trails: (trails ??= this.makeTrails()) } });
        c.trails = trailsKey;
        c.trailsAt = now;
      }
    });
    return out;
  }

  /** Stop refereeing but keep the game going on the best other phone. False if there's no phone to take it. */
  private handOff(): boolean {
    this.electBackups(this.now(), true);
    const pid = this.backups[0];
    const peer = pid ? this.peers.get(pid) : undefined;
    const pool = this.pool;
    if (!peer || !pool) return false;
    this.syncAudiences();
    const base = { term: this.term, ref: this.pid, bk: 0 };
    const parts: FramePayload[] = [...(this.room.s.startedAt != null ? [{ ...base, trails: this.makeTrails() }] : []), { ...base, copy: this.makeCopy(), take: true }];
    void (async () => {
      // One at a time: the routes must land before the copy that starts the takeover.
      for (const p of parts) {
        pool.publish(JSON.stringify({ v: 1, k: 'f', s: ++this.frameSeq, to: { [pid]: await seal(peer.key, p) } } satisfies Wire));
        await new Promise((r) => setTimeout(r, 250));
      }
      setTimeout(() => pool.close(), 1500);
    })();
    this.stop();
    return true;
  }

  private stop() {
    this.closed = true;
    clearInterval(this.timer);
    try {
      this.store.removeItem(HOST_SAVE_KEY);
    } catch {}
    this.settle();
  }

  /** The player on this phone leaves a game that someone else hosts: another phone referees from here. */
  leave() {
    if (this.closed) return;
    this.room.apply(this.pid, { t: 'leave' }, this.now());
    if (this.handOff()) this.setStatus({ state: 'closed' });
    else this.close('host left');
  }

  /** The host removed the player whose phone is refereeing. */
  private removed() {
    const seat = this.seat!;
    if (!this.handOff()) return this.close();
    const s: SavedJoin = { v: 1, code: this.code, pid: this.pid, key: { pub: seat.kp.pub, jwk: seat.kp.jwk! }, resume: seat.resume, savedAt: Date.now(), removed: true };
    try {
      this.store.setItem(JOIN_SAVE_KEY, JSON.stringify(s));
    } catch {}
    this.setStatus({ state: 'closed', detail: 'The host removed you from this game.' });
  }

  override wake() {
    if (this.closed) return;
    this.pool?.nudge();
    this.tick(this.now());
    for (const peer of this.peers.values()) peer.needFrame = true;
    if (this.online) this.flushSoon();
  }

  // ---------- local player ----------
  async send(cmd: Command): Promise<CommandResult> {
    const now = this.now();
    if (this.closed) return { ok: false, error: 'closed' };
    if (cmd.t === 'close') return this.endFor(this.pid);
    const res = this.room.apply(this.pid, cmd, now);
    if (res.ok && !MINOR.has(cmd.t)) this.changes++;
    this.room.tick(now);
    this.refresh(now);
    if (this.online) {
      this.syncAudiences();
      this.flushSoon();
    }
    this.persist(now, true);
    return res;
  }

  /** The host ends the game for everyone, from whichever phone they're on. */
  private endFor(pid: string): CommandResult {
    if (!this.room.isHost(pid)) return { ok: false, error: 'host-only', msg: 'Only the host can do that.' };
    this.close('host left', pid === this.pid ? undefined : 'The host ended this game.');
    return { ok: true };
  }

  sendFix(local: Fix) {
    if (this.checking || this.closed) return;
    const now = this.now();
    const fix = this.clock ? { ...local, t: Math.round(local.t + this.clock) } : local;
    this.room.updateFix(this.pid, fix, now);
    if (this.online && now - this.lastPosAt >= POS_EVERY) {
      this.lastPosAt = now;
      void this.publishOwnPos(fix);
    }
  }

  private async publishOwnPos(fix: Fix) {
    if (!this.pool) return;
    const a = this.room.audiences(this.pid);
    if (!a.pub) return;
    const aud = this.aud.get(a.pub);
    if (!aud) return;
    const w: Wire = { v: 1, k: 'p', pid: this.pid, aud: a.pub, ep: aud.ep, a: await seal(await aud.key, fix) };
    this.pool.publish(JSON.stringify(w));
  }

  /** Voice broadcast: one clip, sealed with the everyone key, that every phone in the game plays. */
  override sendVoice(clip: { mime: string; data: string; dur: number }) {
    void (async () => {
      if (!this.pool || this.closed) return;
      this.syncAudiences();
      const aud = this.aud.get('E');
      if (!aud) return;
      const body: VoiceBody = clip;
      const w: Wire = { v: 1, k: 'v', pid: this.pid, aud: 'E', ep: aud.ep, a: await seal(await aud.key, body) };
      this.pool.publish(JSON.stringify(w));
    })();
  }

  override voiceRoom(): string | null {
    return this.room.audiences(this.pid).pub;
  }

  override sendSignal(body: SignalBody) {
    void (async () => {
      if (!this.pool || this.closed) return;
      const pub = this.room.audiences(this.pid).pub;
      const aud = pub ? this.aud.get(pub) : undefined;
      if (!pub || !aud) return;
      const w: Wire = { v: 1, k: 's', pid: this.pid, aud: pub, ep: aud.ep, a: await seal(await aud.key, body) };
      this.pool.publish(JSON.stringify(w));
    })();
  }

  // ---------- relay messages ----------
  private async onWire(content: string) {
    const w = parseWire(content);
    if (!w || this.closed) return;
    if (w.k === 'f') return this.onOtherReferee(w);
    if (this.checking) return;
    const now = this.now();
    switch (w.k) {
      case 'h':
        return this.onHello(w, now);
      case 'c': {
        const peer = this.peers.get(w.pid);
        if (!peer) return;
        const body = await tryOpen<CmdBody>(peer.key, w.d);
        if (!body || typeof body.id !== 'number') return;
        if (this.room.s.banned.includes(w.pid)) return this.byeAgain(peer);
        peer.lastMsgAt = now;
        if (body.cmd?.t === 'close') return void this.endFor(w.pid);
        this.room.setConnected(w.pid, true, now);
        let res = peer.done.get(body.id);
        if (!res) {
          res = this.room.player(w.pid) ? this.room.apply(w.pid, body.cmd, now) : { ok: false, error: 'not-in-game' };
          peer.done.set(body.id, res);
          if (res.ok && !MINOR.has(body.cmd.t)) this.changes++;
          if (peer.done.size > 60) peer.done.delete(peer.done.keys().next().value!);
        }
        if (this.room.s.banned.includes(this.pid)) return this.removed();
        peer.acks.push({ id: body.id, res });
        this.room.tick(now);
        this.refresh(now);
        this.syncAudiences();
        this.flushSoon();
        return;
      }
      case 'p': {
        const peer = this.peers.get(w.pid);
        if (!peer) return;
        let fix = await tryOpen<Fix>(peer.key, w.r);
        if (!fix) return;
        if (this.room.s.banned.includes(w.pid)) return this.byeAgain(peer);
        peer.lastMsgAt = now;
        this.room.setConnected(w.pid, true, now);
        this.room.updateFix(w.pid, fix, now);
        // Show teammates' fresh positions on the host's own map right away.
        const mine = this.room.audiences(this.pid).read;
        if (w.aud && mine.includes(w.aud)) this.direct.set(w.pid, { pid: w.pid, lat: fix.lat, lng: fix.lng, acc: fix.acc, t: fix.t, hdg: fix.hdg, why: 'team' });
        fix = undefined;
        return;
      }
      case 'v': {
        // The host's voice broadcast, when the host is on another phone.
        if (w.pid === this.pid || w.aud !== 'E' || !this.room.isHost(w.pid)) return;
        const aud = this.aud.get('E');
        const body = aud?.ep === w.ep ? await tryOpen<VoiceBody>(await aud.key, w.a) : undefined;
        if (body) this.onVoice?.({ from: w.pid, mime: body.mime, data: body.data, dur: body.dur, at: Date.now() });
        return;
      }
      case 's': {
        // Voice chat signalling from the host's own team.
        if (w.pid === this.pid || w.aud !== this.room.audiences(this.pid).pub || !this.room.player(w.pid) || this.room.s.banned.includes(w.pid)) return;
        const aud = this.aud.get(w.aud);
        if (!aud) return;
        const key = aud.ep === w.ep ? await aud.key : aud.prev?.ep === w.ep ? await aud.prev.key : undefined;
        const body = await tryOpen<SignalBody>(key, w.a);
        if (body && typeof body.t === 'string' && typeof body.n === 'string') this.onSignal?.(w.pid, body);
        return;
      }
      default:
        return;
    }
  }

  /** A frame this phone didn't send: someone else is refereeing this game too. */
  private async onOtherReferee(w: Extract<Wire, { k: 'f' }>) {
    const mine = w.to?.[this.pid];
    if (mine && this.seat) {
      const p = await tryOpen<FramePayload>(this.seat.key, mine);
      if (this.closed || !p) return;
      const from: Term = { term: p.term ?? 0, ref: p.ref ?? '' };
      if (outranks(from, { term: this.term, ref: this.pid })) return this.stepDown(from);
    }
    if (this.checking) return;
    // Tell the other one (it counts as away here) that this phone has the game.
    for (const [pid, peer] of this.peers) if (this.room.player(pid)?.connected === false) peer.needFrame = true;
    this.flushSoon();
  }

  private stepDown(to: Term) {
    const { kp, resume } = this.seat!;
    const pool = this.pool!;
    this.stop();
    this.onDemote?.({ pid: this.pid, kp, resume, hostPub: this.keyPair!.pub, from: to, pool, relays: this.relayUrls });
  }

  /** A removed phone is still talking, so it missed the goodbye: nothing it sends counts, tell it again. */
  private byeAgain(peer: Peer) {
    peer.bye = undefined;
    this.flushSoon();
  }

  private async onHello(w: Extract<Wire, { k: 'h' }>, now: number) {
    if (!this.rk || !this.keyPair || !this.pool) return;
    if (w.pid === this.pid || typeof w.pub !== 'string' || w.pid.length > 40) return;
    const body = await tryOpen<HelloBody>(this.rk, w.d);
    if (!body?.profile) return;
    let peer = this.peers.get(w.pid);
    if (peer && peer.pub !== w.pub) {
      if (!body.resume || body.resume !== peer.resume) return; // someone else using that id
      const key = await pairKey(this.keyPair, w.pub, `${this.code}|${w.pid}`);
      peer = { ...peer, pub: w.pub, key };
      this.peers.set(w.pid, peer);
    }
    if (!peer) {
      const key = await pairKey(this.keyPair, w.pub, `${this.code}|${w.pid}`);
      peer = this.newPeer(w.pub, key, randomId(12), now);
      this.peers.set(w.pid, peer);
    }
    peer.can = Number(body.can) || 0;
    const res = this.room.join(w.pid, body.profile, now, { seasonPts: body.seasonPts, watch: body.watch === true, fpub: body.fpub });
    const welcome: WelcomeBody = res.ok ? { ok: true, resume: peer.resume } : { ok: false, error: res.error, msg: res.msg };
    const reply: Wire = { v: 1, k: 'w', to: w.pid, hpub: this.keyPair.pub, d: await seal(peer.key, welcome) };
    this.pool.publish(JSON.stringify(reply));
    if (res.ok) {
      this.changes++;
      peer.lastMsgAt = now;
      peer.needFrame = true;
      peer.replayRound = undefined;
      peer.bye = undefined;
      this.room.setConnected(w.pid, true, now);
      this.refresh(now);
      this.syncAudiences();
      this.flushSoon();
    } else if (res.error === 'wait') {
      // Waiting for the host's OK. Its key stays tied to its id, so nobody else can take the seat once it's let in.
      this.refresh(now);
    } else if (!this.room.player(w.pid)) this.peers.delete(w.pid);
    this.persist(now, true);
  }

  // ---------- audience keys ----------
  private syncAudiences() {
    const members = new Map<string, Set<string>>();
    for (const p of this.room.players()) {
      const a = this.room.audiences(p.id);
      for (const r of a.read) {
        if (!members.has(r)) members.set(r, new Set());
        members.get(r)!.add(p.id);
      }
    }
    for (const [name, set] of members) {
      const cur = this.aud.get(name);
      if (!cur) {
        const k = newAesKeyRaw();
        this.aud.set(name, { ep: 1, k, key: importAesKey(k), members: set });
        continue;
      }
      const removed = [...cur.members].some((m) => !set.has(m));
      if (removed) {
        const k = newAesKeyRaw();
        cur.prev = { ep: cur.ep, key: cur.key };
        cur.ep++;
        cur.k = k;
        cur.key = importAesKey(k);
      }
      cur.members = set;
    }
  }

  private keysFor(pid: string): { pub: AudKey | null; read: AudKey[] } {
    const a = this.room.audiences(pid);
    const get = (name: string): AudKey | null => {
      const x = this.aud.get(name);
      return x ? { aud: name, ep: x.ep, k: x.k } : null;
    };
    return { pub: a.pub ? get(a.pub) : null, read: a.read.map(get).filter(Boolean) as AudKey[] };
  }

  // ---------- frames ----------
  private flushSoon() {
    if (this.flushQueued) return;
    this.flushQueued = true;
    const wait = Math.max(150, FRAME_MIN_GAP - (this.now() - this.lastFlush));
    setTimeout(() => {
      this.flushQueued = false;
      void this.flush(this.now(), true);
    }, wait);
  }

  private async flush(now: number, urgentOnly = false) {
    if (!this.pool || this.closed || this.checking) return;
    if (now - this.lastFlush < FRAME_MIN_GAP) {
      if (!this.flushQueued) this.flushSoon();
      return;
    }
    // Backups first, so nothing a player has been told is lost if this phone dies right after.
    const copies = this.copiesDue(now);
    const due: { pid: string; peer: Peer; payload: FramePayload }[] = [];
    for (const [pid, peer] of this.peers) {
      const p = this.room.player(pid);
      const banned = this.room.s.banned.includes(pid);
      if (!p || banned) {
        if (banned && peer.bye !== 'sent') {
          due.push({ pid, peer, payload: { bye: this.room.s.denied?.includes(pid) ? 'denied' : 'removed', term: this.term, ref: this.pid } });
          peer.bye = 'sent';
        }
        continue;
      }
      const view = this.viewOf(pid, now);
      const keys = this.keysFor(pid);
      const hash = viewHash(view) + JSON.stringify(keys);
      const lastFeed = view.feed.length ? view.feed[view.feed.length - 1].id : 0;
      const changed = hash !== peer.lastHash;
      const urgent = peer.needFrame || peer.acks.length > 0 || (changed && (lastFeed > peer.lastFeedId || view.phase !== peer.lastPhase));
      const bk = this.backups.indexOf(pid);
      const since = now - peer.lastFrameAt;
      const sendIt = urgent || (!urgentOnly && ((changed && since >= FRAME_NORMAL_EVERY) || since >= (bk < 0 ? FRAME_HEARTBEAT : BACKUP_FRAME_EVERY)));
      if (!sendIt) continue;
      const payload: FramePayload = { view, keys, acks: peer.acks.length ? peer.acks.splice(0) : undefined, term: this.term, ref: this.pid, bk: bk < 0 ? undefined : bk };
      if (view.phase === 'over' && peer.replayRound !== view.round && this.replay?.round === view.round) {
        payload.replay = this.replay;
        peer.replayRound = view.round;
      }
      due.push({ pid, peer, payload });
      peer.lastHash = hash;
      peer.lastFeedId = lastFeed;
      peer.lastPhase = view.phase;
      peer.lastFrameAt = now;
      peer.needFrame = false;
    }
    if (!due.length && !copies.length) return;
    this.lastFlush = now;
    for (const c of copies) {
      const w: Wire = { v: 1, k: 'f', s: ++this.frameSeq, to: { [c.pid]: await seal(c.peer.key, c.payload) } };
      this.pool.publish(JSON.stringify(w));
    }
    const sealed = await Promise.all(due.map(async (d) => [d.pid, await seal(d.peer.key, d.payload)] as const));
    // Pack into as few events as fit.
    let batch: Record<string, string> = {};
    let size = 0;
    const send = () => {
      if (!Object.keys(batch).length) return;
      const w: Wire = { v: 1, k: 'f', s: ++this.frameSeq, to: batch };
      this.pool!.publish(JSON.stringify(w));
      batch = {};
      size = 0;
    };
    for (const [pid, ct] of sealed) {
      if (size + ct.length + pid.length + 8 > MAX_EVENT_BYTES) send();
      batch[pid] = ct;
      size += ct.length + pid.length + 8;
    }
    send();
  }

  // ---------- persistence ----------
  private savedAud(): SavedHost['aud'] {
    return Object.fromEntries([...this.aud].map(([a, x]) => [a, { ep: x.ep, k: x.k, members: [...x.members] }]));
  }

  private persist(now: number, force = false) {
    if (this.closed) return;
    if (!force && (this.room.s.rev === this.lastSavedRev || now - this.lastSaveAt < 4000)) return;
    this.lastSavedRev = this.room.s.rev;
    this.lastSaveAt = now;
    const saved: SavedHost = {
      v: 1,
      code: this.code,
      pid: this.pid,
      online: this.online,
      room: this.room.toJSON(),
      key: this.keyPair?.jwk ? { pub: this.keyPair.pub, jwk: this.keyPair.jwk } : null,
      peers: Object.fromEntries([...this.peers].map(([pid, p]) => [pid, { pub: p.pub, resume: p.resume, can: p.can }])),
      aud: this.savedAud(),
      relays: this.relayUrls,
      savedAt: Date.now(),
      term: this.term,
      clock: this.clock,
      seat: this.seat?.kp.jwk ? { pub: this.seat.kp.pub, jwk: this.seat.kp.jwk, resume: this.seat.resume } : undefined,
    };
    try {
      this.store.setItem(HOST_SAVE_KEY, JSON.stringify(saved));
    } catch {
      // storage full or unavailable; the game still runs
    }
  }

  relayInfo() {
    return this.pool?.relays() ?? [];
  }

  /** Save the game right now (before the page unloads), and freshen the backup copy while there's still a moment. */
  saveNow() {
    if (this.closed || this.checking) return;
    this.persist(this.now(), true);
    this.changes++;
    if (this.online) void this.flush(this.now(), true);
  }

  /** Stop hosting. Tells every phone the game is over and forgets the saved game. */
  close(reason = 'closed', detail?: string) {
    if (this.closed) return;
    this.stop();
    if (this.pool && this.rk) {
      const pool = this.pool;
      void seal(this.rk, { reason, term: this.term, ref: this.pid }).then((d) => {
        pool.publish(JSON.stringify({ v: 1, k: 'b', d } satisfies Wire));
        setTimeout(() => pool.close(), 1500);
      });
    }
    this.setStatus({ state: 'closed', detail });
  }

  /** Stop timers without telling anyone (tests, page unload). The saved game stays. */
  suspend() {
    this.closed = true;
    clearInterval(this.timer);
    this.pool?.close();
  }
}

export function loadSavedHost(store: KeyStore = defaultStore()): SavedHost | null {
  try {
    const raw = store.getItem(HOST_SAVE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as SavedHost;
    // Games saved before practice was removed: offline practice games are dropped.
    if (s.v !== 1 || !s.room || !s.online) {
      store.removeItem(HOST_SAVE_KEY);
      return null;
    }
    // Forget games idle for more than 6 hours.
    if (Date.now() - s.savedAt > 6 * 3600_000) {
      store.removeItem(HOST_SAVE_KEY);
      return null;
    }
    return s;
  } catch {
    return null;
  }
}
