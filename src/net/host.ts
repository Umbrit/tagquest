// HostSession: this phone is the referee. It runs the GameRoom, plays as the host's player, and
// (in online games) serves every other phone over encrypted relay messages.
import { GameRoom } from '../engine/room';
import type { Command, CommandResult, Fix, PlayerView, Profile, RoomState, Settings } from '../engine/types';
import { SessionBase, defaultStore, type KeyStore } from './session';
import { RelayPool, pickRelays } from './nostr';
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
import { MAX_EVENT_BYTES, parseWire, type AudKey, type CmdBody, type FramePayload, type HelloBody, type SignalBody, type VoiceBody, type WelcomeBody, type Wire } from './protocol';

export const HOST_SAVE_KEY = 'tq.host';
const FRAME_MIN_GAP = 1200;
const FRAME_NORMAL_EVERY = 6000;
const FRAME_HEARTBEAT = 20000;
const PEER_TIMEOUT = 60000;
const POS_EVERY = 5000;

export interface SavedHost {
  v: 1;
  code: string;
  pid: string;
  online: boolean;
  room: RoomState;
  key: { pub: string; jwk: JsonWebKey } | null;
  peers: Record<string, { pub: string; resume: string }>;
  aud: Record<string, { ep: number; k: string; members: string[] }>;
  relays?: string[];
  savedAt: number;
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
}

interface Peer {
  pub: string;
  key: CryptoKey;
  resume: string;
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

  private constructor(opts: HostOptions, room: GameRoom) {
    super(opts.code, opts.pid);
    this.opts = opts;
    this.online = opts.online;
    this.store = opts.store ?? defaultStore();
    this.room = room;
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
    if (this.online) {
      this.keyPair = saved?.key ? await importKeyPair(saved.key.pub, saved.key.jwk) : await newKeyPair();
      this.rk = await roomKey(this.code);
      if (saved) {
        for (const [pid, p] of Object.entries(saved.peers)) {
          const key = await pairKey(this.keyPair, p.pub, `${this.code}|${pid}`);
          this.peers.set(pid, this.newPeer(p.pub, key, p.resume, 0));
        }
        for (const [a, x] of Object.entries(saved.aud)) this.aud.set(a, { ep: x.ep, k: x.k, key: importAesKey(x.k), members: new Set(x.members) });
      }
      const topic = await roomTopic(this.code);
      this.relayUrls = this.opts.relays?.length ? this.opts.relays : saved?.relays?.length ? saved.relays : pickRelays(topic);
      this.pool = new RelayPool({
        urls: this.relayUrls,
        topic,
        WebSocketImpl: this.opts.WebSocketImpl,
        log: this.opts.log,
        onContent: (c) => void this.onWire(c),
        onStatus: (n, list) => this.setStatus({ state: n > 0 ? 'online' : 'connecting', relays: n, relaysTotal: list.filter((r) => r.state !== 'retired').length }),
      });
      this.status = { state: 'connecting', relays: 0, relaysTotal: this.relayUrls.length };
    } else this.status = { state: 'online' };
    this.refresh(Date.now());
    if (this.opts.autoTick !== false) this.timer = setInterval(() => this.tick(Date.now()), this.opts.tickMs ?? 1000);
  }

  private newPeer(pub: string, key: CryptoKey, resume: string, now: number): Peer {
    return { pub, key, resume, lastMsgAt: now, lastFrameAt: 0, lastHash: '', lastFeedId: 0, lastPhase: '', needFrame: true, acks: [], done: new Map() };
  }

  /** Recompute the host's own view. */
  private refresh(now: number) {
    const v = this.room.viewFor(this.pid, now);
    if (v.phase === 'over') {
      if (this.replay?.round !== v.round) this.replay = this.room.replay();
    } else if (this.replay && v.phase !== 'lobby') this.replay = null;
    this.acceptView(v);
  }

  tick(now = Date.now()) {
    if (this.closed) return;
    // After this phone slept, nobody could reach it: give players a moment before calling them gone.
    const timeout = this.opts.peerTimeoutMs ?? PEER_TIMEOUT;
    if (this.lastTickAt && now - this.lastTickAt > 15_000) for (const peer of this.peers.values()) peer.lastMsgAt = Math.max(peer.lastMsgAt, now - timeout / 2);
    this.lastTickAt = now;
    this.room.tick(now);
    for (const [pid, peer] of this.peers) {
      const p = this.room.player(pid);
      if (p && p.connected && now - peer.lastMsgAt > timeout) this.room.setConnected(pid, false, now);
    }
    this.refresh(now);
    if (this.online) {
      this.syncAudiences();
      void this.flush(now);
    }
    this.persist(now);
  }

  override wake() {
    if (this.closed) return;
    this.pool?.nudge();
    this.tick(Date.now());
    for (const peer of this.peers.values()) peer.needFrame = true;
    if (this.online) this.flushSoon();
  }

  // ---------- local player ----------
  async send(cmd: Command): Promise<CommandResult> {
    const now = Date.now();
    const res = this.room.apply(this.pid, cmd, now);
    this.room.tick(now);
    this.refresh(now);
    if (this.online) {
      this.syncAudiences();
      this.flushSoon();
    }
    this.persist(now, true);
    return res;
  }

  sendFix(fix: Fix) {
    const now = Date.now();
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
    const now = Date.now();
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
        this.room.setConnected(w.pid, true, now);
        let res = peer.done.get(body.id);
        if (!res) {
          res = this.room.player(w.pid) ? this.room.apply(w.pid, body.cmd, now) : { ok: false, error: 'not-in-game' };
          peer.done.set(body.id, res);
          if (peer.done.size > 60) peer.done.delete(peer.done.keys().next().value!);
        }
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
    const res = this.room.join(w.pid, body.profile, now, { seasonPts: body.seasonPts, watch: body.watch === true, fpub: body.fpub });
    const welcome: WelcomeBody = res.ok ? { ok: true, resume: peer.resume } : { ok: false, error: res.error, msg: res.msg };
    const reply: Wire = { v: 1, k: 'w', to: w.pid, hpub: this.keyPair.pub, d: await seal(peer.key, welcome) };
    this.pool.publish(JSON.stringify(reply));
    if (res.ok) {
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
    const wait = Math.max(150, FRAME_MIN_GAP - (Date.now() - this.lastFlush));
    setTimeout(() => {
      this.flushQueued = false;
      void this.flush(Date.now(), true);
    }, wait);
  }

  private async flush(now: number, urgentOnly = false) {
    if (!this.pool || this.closed) return;
    if (now - this.lastFlush < FRAME_MIN_GAP) {
      if (!this.flushQueued) this.flushSoon();
      return;
    }
    const due: { pid: string; peer: Peer; payload: FramePayload }[] = [];
    for (const [pid, peer] of this.peers) {
      const p = this.room.player(pid);
      const banned = this.room.s.banned.includes(pid);
      if (!p || banned) {
        if (banned && peer.bye !== 'sent') {
          due.push({ pid, peer, payload: { bye: this.room.s.denied?.includes(pid) ? 'denied' : 'removed' } });
          peer.bye = 'sent';
        }
        continue;
      }
      const view = this.room.viewFor(pid, now);
      const keys = this.keysFor(pid);
      const hash = viewHash(view) + JSON.stringify(keys);
      const lastFeed = view.feed.length ? view.feed[view.feed.length - 1].id : 0;
      const changed = hash !== peer.lastHash;
      const urgent = peer.needFrame || peer.acks.length > 0 || (changed && (lastFeed > peer.lastFeedId || view.phase !== peer.lastPhase));
      const since = now - peer.lastFrameAt;
      const sendIt = urgent || (!urgentOnly && ((changed && since >= FRAME_NORMAL_EVERY) || since >= FRAME_HEARTBEAT));
      if (!sendIt) continue;
      const payload: FramePayload = { view, keys, acks: peer.acks.length ? peer.acks.splice(0) : undefined };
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
    if (!due.length) return;
    this.lastFlush = now;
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
      peers: Object.fromEntries([...this.peers].map(([pid, p]) => [pid, { pub: p.pub, resume: p.resume }])),
      aud: Object.fromEntries([...this.aud].map(([a, x]) => [a, { ep: x.ep, k: x.k, members: [...x.members] }])),
      relays: this.relayUrls,
      savedAt: now,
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

  /** Save the game right now (before the page unloads). */
  saveNow() {
    if (!this.closed) this.persist(Date.now(), true);
  }

  /** Stop hosting. Tells every phone the game is over and forgets the saved game. */
  close(reason = 'closed') {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    if (this.pool && this.rk) {
      const pool = this.pool;
      void seal(this.rk, { reason }).then((d) => {
        pool.publish(JSON.stringify({ v: 1, k: 'b', d } satisfies Wire));
        setTimeout(() => pool.close(), 1500);
      });
    }
    try {
      this.store.removeItem(HOST_SAVE_KEY);
    } catch {}
    this.setStatus({ state: 'closed' });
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
