// RelayClientSession: a phone that joined someone else's game by code, over encrypted relay messages.
import type { Command, CommandResult, Fix, Profile } from '../engine/types';
import type { HostOptions, SavedHost } from './host';
import { SessionBase, defaultStore, type KeyStore, type VoiceClip } from './session';
import { RelayPool, pickRelays, type RelayInfo } from './nostr';
import { importAesKey, importKeyPair, newKeyPair, pairKey, randomId, roomKey, roomTopic, seal, tryOpen, type KeyPair } from './crypto';
import { outranks, parseWire, type AudKey, type BackupCopy, type BackupTrails, type CmdBody, type FramePayload, type HelloBody, type SignalBody, type Term, type VoiceBody, type WelcomeBody, type Wire } from './protocol';

export const JOIN_SAVE_KEY = 'tq.join';
const HELLO_EVERY = 2500;
const FIND_TIMEOUT = 25_000;
/** Waiting to be let in: how often to ask, and how long the host can stay silent before the game counts as lost. */
const WAIT_HELLO_EVERY = 4000;
const WAIT_QUIET_MS = 45_000;
const HOST_QUIET_MS = 45_000;
const CMD_RESEND = 8000;
const CMD_FAIL = 22_000;
const POS_EVERY = 6000;
const POS_FAST = 2000;
/** The host counts a phone as gone after a minute of silence; a quiet lobby sends nothing else, so say hello. */
const KEEPALIVE_MS = 20_000;
/** A backup says so more often, so the host always knows it has one. */
const BACKUP_KEEPALIVE_MS = 8000;
/** The first backup takes over after this much silence from the referee's phone; the second waits twice as long. */
const TAKEOVER_ROUND_MS = 15_000;
const TAKEOVER_LOBBY_MS = 25_000;

/** A place in a running game, for a phone that was refereeing it until another took over. */
export interface ClientSeat {
  pid: string;
  kp: KeyPair;
  resume: string;
  hostPub: string;
  from: Term;
  pool: RelayPool;
  relays: string[];
}

/** What a backup phone needs to start refereeing. */
export interface Takeover {
  saved: SavedHost;
  from: string;
  pool: RelayPool;
  /** Commands still waiting for an answer: [id, command, resolve]. */
  pending: { cmd: Command; resolve: (r: CommandResult) => void }[];
}

export interface SavedJoin {
  v: 1;
  code: string;
  pid: string;
  key: { pub: string; jwk: JsonWebKey };
  resume?: string;
  savedAt: number;
  /** The host removed this phone: rejoining with the same code is refused, and Home doesn't offer it. */
  removed?: boolean;
}

export interface ClientOptions {
  code: string;
  profile: Profile;
  seasonPts?: number;
  store?: KeyStore;
  relays?: string[];
  WebSocketImpl?: typeof WebSocket;
  log?: (m: string) => void;
  pid?: string;
  /** Join only to watch. */
  watch?: boolean;
  /** This phone's friend key. */
  fpub?: string;
  /** How often a quiet phone tells the host it's still here (tests shorten it). */
  keepaliveMs?: number;
  /** Running in the Android app. */
  native?: boolean;
  /** Carry on as a player from this seat (this phone was the referee). */
  seat?: ClientSeat;
  /** Silence before a backup takes over, and the timings it referees with (tests shorten them). */
  takeoverMs?: number;
  referee?: Pick<HostOptions, 'tickMs' | 'sleptMs' | 'hostAwayMs' | 'peerTimeoutMs'>;
}

interface Pending {
  id: number;
  cmd: Command;
  sentAt: number;
  firstAt: number;
  resolve: (r: CommandResult) => void;
}

export class RelayClientSession extends SessionBase {
  readonly kind = 'relay' as const;
  relayUrls: string[] = [];
  welcomed = false;
  private opts: ClientOptions;
  private store: KeyStore;
  private pool?: RelayPool;
  private kp!: KeyPair;
  private rk!: CryptoKey;
  private pk?: CryptoKey;
  private hostPub?: string;
  private resume?: string;
  private removed?: boolean;
  /** Last time the host said this phone has to wait to be let in. */
  private waitAt = 0;
  private keys: { pub: AudKey | null; read: AudKey[] } = { pub: null, read: [] };
  private audKeys = new Map<string, Promise<CryptoKey>>();
  private pending = new Map<number, Pending>();
  /** Starts at the time, so a phone that reloads never reuses an id the host has already answered. */
  private nextId = Date.now();
  private startedAt = Date.now();
  private lastFrameAt = 0;
  private lastHelloAt = 0;
  /** Last time this phone sent the host anything (hello, command or position). */
  private lastSentAt = 0;
  /** The host said goodbye to this phone (removed it, or ended the game). */
  private byeMsg?: string;
  private lastPosAt = 0;
  private lastPosFix?: Fix;
  private timer?: ReturnType<typeof setInterval>;
  private closed = false;
  private hostGone = false;
  private failMsg?: string;
  /** This phone keeps a copy of the game and takes over if the referee's phone drops out. */
  onTakeover?: (t: Takeover) => void;
  private term: Term = { term: -1, ref: '' };
  /** Place in the line of backups. */
  private rank?: number;
  private copy?: BackupCopy;
  private trails?: BackupTrails;
  private lastLoopAt = Date.now();
  /** This phone has been awake and connected since then (its own silence isn't the referee's). */
  private awakeSince = Date.now();
  private askedAt = 0;

  /** Joined only to watch. */
  get watching(): boolean {
    return !!this.opts.watch;
  }

  /** The host has to let this phone in first (somebody was removed from this game). */
  get waiting(): boolean {
    return !this.welcomed && !this.failMsg && !this.hostGone && Date.now() - this.waitAt < WAIT_QUIET_MS;
  }
  /** The host won't have this phone in the game. */
  get refused(): boolean {
    return !!this.removed;
  }

  private constructor(opts: ClientOptions, pid: string) {
    super(opts.code, pid);
    this.opts = opts;
    this.store = opts.store ?? defaultStore();
  }

  static async join(opts: ClientOptions): Promise<RelayClientSession> {
    const store = opts.store ?? defaultStore();
    const seat = opts.seat;
    let saved: SavedJoin | null = null;
    if (!seat) try {
      const raw = store.getItem(JOIN_SAVE_KEY);
      if (raw) {
        const s = JSON.parse(raw) as SavedJoin;
        if (s.v === 1 && s.code === opts.code && Date.now() - s.savedAt < 12 * 3600_000) saved = s;
      }
    } catch {}
    const pid = seat?.pid ?? saved?.pid ?? opts.pid ?? 'p' + randomId(8);
    const c = new RelayClientSession({ ...opts, store }, pid);
    c.kp = seat ? seat.kp : saved ? await importKeyPair(saved.key.pub, saved.key.jwk) : await newKeyPair();
    c.resume = seat?.resume ?? saved?.resume;
    c.removed = saved?.removed;
    c.rk = await roomKey(opts.code);
    c.save();
    const topic = await roomTopic(opts.code);
    c.relayUrls = seat ? seat.relays : opts.relays?.length ? opts.relays : pickRelays(topic);
    const handlers = {
      onContent: (content: string) => void c.onWire(content),
      onStatus: (n: number, list: RelayInfo[]) => {
        c.setStatus({ relays: n, relaysTotal: list.filter((r) => r.state !== 'retired').length });
        if (n > 0 && !c.welcomed) void c.sendHello();
        c.updateState();
      },
    };
    c.status = { state: 'connecting', relays: 0, relaysTotal: c.relayUrls.length, detail: 'Finding the game…' };
    if (seat) {
      c.hostPub = seat.hostPub;
      c.pk = await pairKey(c.kp, seat.hostPub, `${c.code}|${pid}`);
      c.term = seat.from;
      c.welcomed = true;
      c.lastFrameAt = Date.now();
      c.pool = seat.pool;
      c.pool.rebind(handlers);
      void c.sendHello();
    } else c.pool = new RelayPool({ urls: c.relayUrls, topic, WebSocketImpl: opts.WebSocketImpl, log: opts.log, ...handlers });
    c.timer = setInterval(() => c.loop(), 1000);
    return c;
  }

  private save() {
    const s: SavedJoin = { v: 1, code: this.code, pid: this.pid, key: { pub: this.kp.pub, jwk: this.kp.jwk! }, resume: this.resume, savedAt: Date.now(), ...(this.removed ? { removed: true } : {}) };
    try {
      this.store.setItem(JOIN_SAVE_KEY, JSON.stringify(s));
    } catch {}
  }

  forget() {
    try {
      const raw = this.store.getItem(JOIN_SAVE_KEY);
      if (raw && JSON.parse(raw).code === this.code) this.store.removeItem(JOIN_SAVE_KEY);
    } catch {}
  }

  override wake() {
    if (this.closed) return;
    this.pool?.nudge();
    const stale = () => this.welcomed && !this.hostGone && Date.now() - this.lastFrameAt > 8000;
    // Ask the host for a fresh view now, and again shortly in case a socket was dead.
    if (stale() && Date.now() - this.lastHelloAt > 2000) void this.sendHello();
    setTimeout(() => {
      if (!this.closed && stale() && Date.now() - this.lastHelloAt > 4000) void this.sendHello();
    }, 6000);
  }

  private async sendHello() {
    if (!this.pool || this.closed) return;
    this.lastHelloAt = this.lastSentAt = Date.now();
    const body: HelloBody = { profile: this.opts.profile, seasonPts: this.opts.seasonPts, resume: this.resume, app: 'tq-web-1', can: this.opts.native ? 2 : 1, ...(this.opts.watch ? { watch: true } : {}), ...(this.opts.fpub ? { fpub: this.opts.fpub } : {}) };
    const w: Wire = { v: 1, k: 'h', pid: this.pid, pub: this.kp.pub, d: await seal(this.rk, body) };
    this.pool.publish(JSON.stringify(w));
  }

  private updateState() {
    if (this.closed) return;
    const now = Date.now();
    const relays = this.status.relays ?? 0;
    let state = this.status.state;
    let detail: string | undefined;
    if (this.byeMsg) {
      state = 'closed';
      detail = this.byeMsg;
    } else if (this.failMsg) {
      state = 'error';
      detail = this.failMsg;
    } else if (this.hostGone) {
      state = 'closed';
      detail = 'The host ended this game.';
    } else if (!this.welcomed) {
      if (relays === 0) {
        state = 'connecting';
        detail = 'Connecting…';
      } else if (this.waiting) {
        state = 'connecting';
        detail = 'The host has to let you in.';
      } else if (now - this.startedAt > FIND_TIMEOUT) {
        state = 'error';
        detail = "Can't find that game. Check the code, and ask the host to keep Tag Quest open.";
      } else {
        state = 'connecting';
        detail = 'Finding the game…';
      }
    } else if (relays === 0) {
      state = 'offline';
      detail = 'No connection. Retrying…';
    } else if (now - this.lastFrameAt > HOST_QUIET_MS) {
      state = 'waiting-host';
      detail = "The host's phone has gone quiet. Ask them to keep Tag Quest open.";
    } else state = 'online';
    if (state !== this.status.state || detail !== this.status.detail) this.setStatus({ state, detail, lastFrameAt: this.lastFrameAt });
  }

  private loop() {
    if (this.closed) return;
    const now = Date.now();
    if (now - this.lastLoopAt > 5000 || !this.status.relays) this.awakeSince = now;
    this.lastLoopAt = now;
    if (this.shouldTakeOver(now)) return this.takeOver();
    if (!this.welcomed && !this.failMsg && !this.hostGone) {
      const every = this.waiting ? WAIT_HELLO_EVERY : now - this.startedAt > FIND_TIMEOUT ? 10_000 : HELLO_EVERY;
      if (now - this.lastHelloAt >= every) void this.sendHello();
    }
    if (this.welcomed && now - this.lastFrameAt > 30_000 && now - this.lastHelloAt > 15_000) {
      // Nudge the host for a fresh frame (it also re-welcomes us if it restarted).
      void this.sendHello();
    } else if (this.welcomed && !this.byeMsg && !this.hostGone && now - this.lastSentAt > Math.min(this.opts.keepaliveMs ?? KEEPALIVE_MS, this.rank != null ? BACKUP_KEEPALIVE_MS : Infinity)) void this.send({ t: 'here' });
    for (const p of this.pending.values()) {
      if (now - p.firstAt > CMD_FAIL) {
        this.pending.delete(p.id);
        p.resolve({ ok: false, error: 'timeout', msg: "The host didn't answer. Check your connection." });
      } else if (now - p.sentAt > CMD_RESEND) {
        p.sentAt = now;
        void this.publishCmd(p.id, p.cmd);
      }
    }
    // Send a fresh fix just before a ping.
    const v = this.view;
    if (v && v.timers.nextPingG != null && this.lastPosFix) {
      const until = v.timers.nextPingG - this.gameNow();
      if (until > 0 && until < 10_000 && now - this.lastPosAt > 3000) void this.publishPos(this.lastPosFix);
    }
    this.updateState();
  }

  // ---------- backup host ----------
  private shouldTakeOver(now: number): boolean {
    if (!this.copy || this.rank == null || !this.view || this.byeMsg || this.hostGone || this.failMsg) return false;
    const playing = this.view.phase !== 'lobby' && this.view.phase !== 'over';
    const limit = (this.opts.takeoverMs ?? (playing ? TAKEOVER_ROUND_MS : TAKEOVER_LOBBY_MS)) * (this.rank + 1);
    const heard = Math.max(this.lastFrameAt, this.awakeSince);
    const quiet = now - heard;
    if (quiet < limit / 2) return false;
    // Halfway there: ask the host for an answer, and the relays for proof that it isn't this phone that's cut off.
    if (this.askedAt < heard || (quiet > limit && now - this.askedAt > 5000)) {
      this.askedAt = now;
      this.pool?.check();
      void this.sendHello();
      return false;
    }
    return quiet >= limit && !!this.pool?.heardSince(this.askedAt);
  }

  private takeOver() {
    const { room, key, peers, aud } = this.copy!;
    const from = this.term.ref;
    // Put the routes back: the thinned ones from earlier, then the last point from the copy.
    if (this.trails?.round === room.round && room.startedAt != null)
      for (const [pid, pts] of Object.entries(this.trails.pts)) {
        const p = room.players[pid];
        if (!p) continue;
        const last = p.trail[0]?.t ?? Infinity;
        p.trail = [...pts.filter(([t]) => t < last).map(([t, lat, lng]) => ({ lat, lng, acc: 10, t })), ...p.trail];
      }
    const { [this.pid]: me, ...others } = peers;
    const done = new Map(me?.done ?? []);
    const pending: Takeover['pending'] = [];
    for (const p of this.pending.values()) {
      const res = done.get(p.id);
      if (res) p.resolve(res);
      else pending.push(p);
    }
    this.pending.clear();
    const saved: SavedHost = {
      v: 1,
      code: this.code,
      pid: this.pid,
      online: true,
      room,
      key,
      peers: others,
      aud,
      relays: this.relayUrls,
      savedAt: Date.now(),
      term: this.term.term + this.rank! + 1,
      clock: Math.round(this.offset),
      seat: { pub: this.kp.pub, jwk: this.kp.jwk!, resume: this.resume ?? '' },
    };
    this.closed = true;
    clearInterval(this.timer);
    this.forget();
    this.onTakeover?.({ saved, from, pool: this.pool!, pending });
  }

  private async onWire(content: string) {
    const w = parseWire(content);
    if (!w || this.closed) return;
    switch (w.k) {
      case 'w': {
        if (w.to !== this.pid) return;
        if (!this.pk || this.hostPub !== w.hpub) {
          this.hostPub = w.hpub;
          this.pk = await pairKey(this.kp, w.hpub, `${this.code}|${this.pid}`);
        }
        const body = await tryOpen<WelcomeBody>(this.pk, w.d);
        if (!body) return;
        if (!body.ok && body.error === 'wait') {
          this.waitAt = Date.now();
          this.updateState();
          return;
        }
        if (!body.ok) {
          this.failMsg = body.msg || "Couldn't join this game.";
          if (body.error === 'removed' && !this.removed) {
            this.removed = true;
            this.save();
          }
          this.updateState();
          return;
        }
        if (body.resume && body.resume !== this.resume) {
          this.resume = body.resume;
          this.save();
        }
        if (!this.welcomed) {
          this.welcomed = true;
          this.lastFrameAt = Date.now();
        }
        this.updateState();
        return;
      }
      case 'f': {
        const mine = w.to?.[this.pid];
        if (!mine || !this.pk) return;
        const payload = await tryOpen<FramePayload>(this.pk, mine);
        if (!payload || this.closed) return;
        const from: Term = { term: payload.term ?? 0, ref: payload.ref ?? '' };
        if (outranks(this.term, from)) return; // the old referee, before it notices it was replaced
        this.term = from;
        if (payload.bye === 'denied') {
          // Never got in: the host answered no at the door.
          this.failMsg = "The host didn't let you in.";
          this.removed = true;
          this.save();
          this.updateState();
          return;
        }
        this.lastFrameAt = Date.now();
        this.welcomed = true;
        this.rank = payload.bk;
        if (payload.bk == null) this.copy = this.trails = undefined;
        if (payload.trails) this.trails = payload.trails;
        if (payload.copy) this.copy = payload.copy;
        if (payload.take && this.copy && this.onTakeover) return this.takeOver();
        if (payload.bye) {
          this.byeMsg = payload.bye === 'removed' ? 'The host removed you from this game.' : 'This game has ended.';
          // Keep this phone's seat id after a removal, so typing the code again doesn't sneak back in.
          if (payload.bye === 'removed') {
            this.removed = true;
            this.save();
          } else this.forget();
        }
        if (payload.keys) this.setKeys(payload.keys);
        if (payload.acks)
          for (const a of payload.acks) {
            const p = this.pending.get(a.id);
            if (p) {
              this.pending.delete(a.id);
              p.resolve(a.res);
            }
          }
        if (payload.replay && Array.isArray(payload.replay.players)) this.replay = payload.replay;
        if (payload.view) this.acceptView(payload.view);
        this.updateState();
        return;
      }
      case 'p': {
        if (w.pid === this.pid || !w.aud || !w.a || w.ep == null) return;
        const key = this.audKeys.get(`${w.aud}:${w.ep}`);
        if (!key) return;
        const fix = await tryOpen<Fix>(await key, w.a);
        if (!fix) return;
        const prev = this.direct.get(w.pid);
        if (!prev || fix.t > prev.t) {
          this.direct.set(w.pid, { pid: w.pid, lat: fix.lat, lng: fix.lng, acc: fix.acc, t: fix.t, hdg: fix.hdg, why: 'team' });
          this.emit();
        }
        return;
      }
      case 'v': {
        // Only the host broadcasts voice, to everyone.
        if (w.pid === this.pid || w.aud !== 'E' || !this.view || w.pid !== this.view.hostId) return;
        const key = this.audKeys.get(`${w.aud}:${w.ep}`);
        if (!key) return;
        const body = await tryOpen<VoiceBody>(await key, w.a);
        if (body) this.onVoice?.({ from: w.pid, mime: body.mime, data: body.data, dur: body.dur, at: Date.now() });
        return;
      }
      case 's': {
        // Voice chat signalling, only from this phone's own team.
        if (w.pid === this.pid || !this.keys.pub || w.aud !== this.keys.pub.aud) return;
        const key = this.audKeys.get(`${w.aud}:${w.ep}`);
        if (!key) return;
        const body = await tryOpen<SignalBody>(await key, w.a);
        if (body && typeof body.t === 'string' && typeof body.n === 'string') this.onSignal?.(w.pid, body);
        return;
      }
      case 'b': {
        const body = await tryOpen<{ reason: string } & Partial<Term>>(this.rk, w.d);
        if (!body || (body.term != null && outranks(this.term, { term: body.term, ref: body.ref ?? '' }))) return;
        this.hostGone = true;
        this.forget();
        this.updateState();
        return;
      }
      default:
        return;
    }
  }

  private setKeys(keys: { pub: AudKey | null; read: AudKey[] }) {
    this.keys = keys;
    const all = [...keys.read, ...(keys.pub ? [keys.pub] : [])];
    for (const k of all) {
      const id = `${k.aud}:${k.ep}`;
      if (!this.audKeys.has(id)) this.audKeys.set(id, importAesKey(k.k));
    }
    // keep the map small: drop keys for epochs older than current-1
    const latest = new Map<string, number>();
    for (const k of all) latest.set(k.aud, Math.max(latest.get(k.aud) ?? 0, k.ep));
    for (const id of [...this.audKeys.keys()]) {
      const [aud, ep] = id.split(':');
      const l = latest.get(aud);
      if (l == null || +ep < l - 1) this.audKeys.delete(id);
    }
  }

  private async publishCmd(id: number, cmd: Command) {
    if (!this.pool || !this.pk) return;
    this.lastSentAt = Date.now();
    const body: CmdBody = { id, cmd };
    const w: Wire = { v: 1, k: 'c', pid: this.pid, d: await seal(this.pk, body) };
    this.pool.publish(JSON.stringify(w));
  }

  send(cmd: Command): Promise<CommandResult> {
    if (this.closed) return Promise.resolve({ ok: false, error: 'closed' });
    if (!this.pk || !this.welcomed) return Promise.resolve({ ok: false, error: 'not-connected', msg: 'Still connecting to the game…' });
    const id = this.nextId++;
    return new Promise((resolve) => {
      const now = Date.now();
      this.pending.set(id, { id, cmd, sentAt: now, firstAt: now, resolve });
      void this.publishCmd(id, cmd);
    });
  }

  sendFix(fix: Fix) {
    const t = Math.round(fix.t + this.offset);
    const f: Fix = { ...fix, t };
    this.lastPosFix = f;
    const now = Date.now();
    const since = now - this.lastPosAt;
    const moved = this.lastSentFix ? distanceRough(this.lastSentFix, f) : Infinity;
    if (since >= POS_EVERY || (since >= POS_FAST && moved > 25)) void this.publishPos(f);
  }

  private lastSentFix?: Fix;

  private async publishPos(fix: Fix) {
    if (!this.pool || !this.pk || this.closed) return;
    this.lastPosAt = this.lastSentAt = Date.now();
    this.lastSentFix = fix;
    const w: Wire = { v: 1, k: 'p', pid: this.pid, r: await seal(this.pk, fix) };
    const pub = this.keys.pub;
    if (pub) {
      const key = this.audKeys.get(`${pub.aud}:${pub.ep}`);
      if (key) {
        w.aud = pub.aud;
        w.ep = pub.ep;
        w.a = await seal(await key, fix);
      }
    }
    this.pool.publish(JSON.stringify(w));
  }

  /** The host's voice broadcast, when another phone is refereeing the host's game. */
  override sendVoice(clip: Omit<VoiceClip, 'from' | 'at'>) {
    void (async () => {
      const e = this.keys.read.find((k) => k.aud === 'E');
      const key = e && this.audKeys.get(`E:${e.ep}`);
      if (!this.pool || !e || !key || this.closed || !this.isHost) return;
      const body: VoiceBody = { mime: clip.mime, data: clip.data, dur: clip.dur };
      this.pool.publish(JSON.stringify({ v: 1, k: 'v', pid: this.pid, aud: 'E', ep: e.ep, a: await seal(await key, body) } satisfies Wire));
    })();
  }

  override voiceRoom(): string | null {
    return this.keys.pub?.aud ?? null;
  }

  override sendSignal(body: SignalBody) {
    void (async () => {
      const pub = this.keys.pub;
      if (!this.pool || !pub || this.closed) return;
      const key = this.audKeys.get(`${pub.aud}:${pub.ep}`);
      if (!key) return;
      const w: Wire = { v: 1, k: 's', pid: this.pid, aud: pub.aud, ep: pub.ep, a: await seal(await key, body) };
      this.pool.publish(JSON.stringify(w));
    })();
  }

  relayInfo() {
    return this.pool?.relays() ?? [];
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    for (const p of this.pending.values()) p.resolve({ ok: false, error: 'closed' });
    this.pending.clear();
    this.pool?.close();
    this.setStatus({ state: 'closed' });
  }

  /** The host ends the game for everyone while another phone referees it. */
  async endGame() {
    this.forget();
    // The referee says goodbye to every phone, this one too.
    if (this.welcomed && !this.closed) {
      void this.send({ t: 'close' });
      for (let i = 0; i < 25 && !this.hostGone; i++) await new Promise((r) => setTimeout(r, 100));
    }
    this.close();
  }

  /** Leave for good: tell the host, then disconnect and forget this game. */
  async leave() {
    // Forget the seat first, so Home doesn't offer to rejoin a game you just left.
    this.forget();
    if (this.welcomed && !this.closed) {
      await Promise.race([this.send({ t: 'leave' }), new Promise((r) => setTimeout(r, 2500))]);
    }
    this.close();
  }
}

function distanceRough(a: Fix, b: Fix): number {
  const dy = (b.lat - a.lat) * 111_320;
  const dx = (b.lng - a.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dx, dy);
}
