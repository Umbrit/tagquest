// Serverless transport: public Nostr relays carry short-lived ("ephemeral") encrypted events between
// the phones in a game. Relays never store ephemeral events; they only pass them to whoever is
// subscribed right now. Every phone in a game connects to the same few relays (picked from the
// game's topic), publishes to all of them and de-duplicates what comes back.
import { schnorr } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';

/**
 * Well-known public relays that accept ephemeral events from anyone. Checked from GitHub's servers
 * on every CI run (test/live). relay.damus.io is left out because connections to it from GitHub's
 * servers fail every time, so it can't be checked.
 */
export const PRIMARY_RELAYS = ['wss://nos.lol', 'wss://relay.primal.net', 'wss://relay.snort.social', 'wss://nostr.mom', 'wss://relay.ditto.pub'];
export const SECONDARY_RELAYS = [
  'wss://relay.nostr.net',
  'wss://relay.nostrhub.fr',
  'wss://nostr.data.haus',
  'wss://yabu.me',
  'wss://relay.mostro.network',
];

function fnv(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Same relays for every phone in a game: 3 primary + 1 secondary, chosen from the topic. */
export function pickRelays(topic: string, primary = PRIMARY_RELAYS, secondary = SECONDARY_RELAYS, nPrimary = 3, nSecondary = 1): string[] {
  const rank = (list: string[], salt: string) => [...list].sort((a, b) => fnv(salt + topic + a) - fnv(salt + topic + b));
  return [...rank(primary, 'p').slice(0, nPrimary), ...rank(secondary, 's').slice(0, nSecondary)];
}

export function topicKind(topic: string): number {
  return 20000 + (fnv(topic) % 10000);
}

export interface NostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

export interface Signer {
  pubkey: string;
  sign(ev: Omit<NostrEvent, 'id' | 'sig' | 'pubkey'>): NostrEvent;
}

export function newSigner(): Signer {
  const sk = schnorr.utils.randomPrivateKey();
  const pubkey = bytesToHex(schnorr.getPublicKey(sk));
  const te = new TextEncoder();
  return {
    pubkey,
    sign(ev) {
      const body = [0, pubkey, ev.created_at, ev.kind, ev.tags, ev.content];
      const idBytes = sha256(te.encode(JSON.stringify(body)));
      const sig = bytesToHex(schnorr.sign(idBytes, sk));
      return { ...ev, pubkey, id: bytesToHex(idBytes), sig };
    },
  };
}

export type RelayState = 'connecting' | 'open' | 'closed' | 'cooldown' | 'retired';

export interface RelayInfo {
  url: string;
  state: RelayState;
  sent: number;
  received: number;
  lastError?: string;
  lastOkAt?: number;
}

export interface PoolOptions {
  urls: string[];
  topic: string;
  onContent: (content: string, ev: NostrEvent) => void;
  onStatus?: (connected: number, relays: RelayInfo[]) => void;
  WebSocketImpl?: typeof WebSocket;
  log?: (msg: string) => void;
  /** Custom subscription filters (default: this topic's ephemeral kind). Events must carry an x tag in `topics`. */
  filters?: () => object[];
  /** Extra x-tag values to accept (with `filters`). */
  topics?: string[];
  /** Extra event kinds to accept (with `filters`). */
  kinds?: number[];
  /** Dead-socket detection timings (tests shorten them). */
  timing?: { watchEveryMs?: number; quietMs?: number; probeMs?: number };
}

interface Conn extends RelayInfo {
  ws?: WebSocket;
  backoff: number;
  timer?: ReturnType<typeof setTimeout>;
  subId: string;
  cooldownUntil?: number;
  /** Last time anything arrived on this socket. */
  lastRxAt?: number;
  /** When we last asked the relay to prove the socket is alive (any reply clears it). */
  probeAt?: number;
  probeTimer?: ReturnType<typeof setTimeout>;
}

const MAX_QUEUE = 60;
const QUEUE_TTL_MS = 45_000;

export class RelayPool {
  readonly topic: string;
  readonly kind: number;
  private conns: Conn[];
  private signer = newSigner();
  private seen = new Map<string, number>();
  private queue: { ev: NostrEvent; at: number }[] = [];
  private closed = false;
  private opts: PoolOptions;
  private WS: typeof WebSocket;
  private watch?: ReturnType<typeof setInterval>;
  private onWake = () => this.nudge();

  constructor(opts: PoolOptions) {
    this.opts = opts;
    this.topic = opts.topic;
    this.kind = topicKind(opts.topic);
    this.WS = opts.WebSocketImpl ?? (globalThis as any).WebSocket;
    const subId = 'tq' + Math.random().toString(36).slice(2, 10);
    this.conns = opts.urls.map((url) => ({ url, state: 'connecting' as RelayState, sent: 0, received: 0, backoff: 1000, subId }));
    for (const c of this.conns) this.connect(c);
    // Phones lose sockets silently (screen off, wifi to 4G): check quiet ones now and then.
    this.watch = setInterval(() => this.watchdog(), opts.timing?.watchEveryMs ?? 10_000);
    (this.watch as any)?.unref?.();
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('online', this.onWake);
      document.addEventListener('visibilitychange', this.onWake);
    }
  }

  get pubkey() {
    return this.signer.pubkey;
  }

  relays(): RelayInfo[] {
    return this.conns.map(({ url, state, sent, received, lastError, lastOkAt }) => ({ url, state, sent, received, lastError, lastOkAt }));
  }

  connected(): number {
    return this.conns.filter((c) => c.state === 'open').length;
  }

  private status() {
    this.opts.onStatus?.(this.connected(), this.relays());
  }

  private log(m: string) {
    this.opts.log?.(m);
  }

  private connect(c: Conn) {
    if (this.closed || c.state === 'retired') return;
    c.state = 'connecting';
    let ws: WebSocket;
    try {
      ws = new this.WS(c.url);
    } catch (e: any) {
      c.lastError = String(e?.message || e);
      this.scheduleReconnect(c);
      return;
    }
    c.ws = ws;
    ws.onopen = () => {
      if (this.closed) return ws.close();
      c.state = 'open';
      c.backoff = 1000;
      c.lastRxAt = Date.now();
      c.probeAt = undefined;
      this.log(`open ${c.url}`);
      ws.send(JSON.stringify(['REQ', c.subId, ...this.filters()]));
      const now = Date.now();
      this.queue = this.queue.filter((q) => now - q.at < QUEUE_TTL_MS);
      for (const q of this.queue) this.sendTo(c, q.ev);
      this.status();
    };
    ws.onmessage = (m: MessageEvent) => this.onMessage(c, typeof m.data === 'string' ? m.data : String(m.data));
    ws.onerror = () => {
      c.lastError = 'connection error';
    };
    ws.onclose = () => {
      if (c.ws !== ws) return;
      c.ws = undefined;
      if (this.closed || c.state === 'retired') return;
      c.state = 'closed';
      this.status();
      this.scheduleReconnect(c);
    };
  }

  private scheduleReconnect(c: Conn) {
    if (this.closed || c.state === 'retired') return;
    clearTimeout(c.timer);
    const wait = Math.max(c.backoff, c.cooldownUntil ? c.cooldownUntil - Date.now() : 0);
    c.backoff = Math.min(30_000, c.backoff * 2);
    c.timer = setTimeout(() => this.connect(c), wait + Math.random() * 400);
  }

  private onMessage(c: Conn, raw: string) {
    c.lastRxAt = Date.now();
    if (c.probeAt) {
      c.probeAt = undefined;
      clearTimeout(c.probeTimer);
    }
    let msg: any;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!Array.isArray(msg)) return;
    const [type, a, b, reason] = msg;
    if (type === 'EVENT') {
      const ev = b as NostrEvent;
      if (!ev || typeof ev.content !== 'string' || !this.acceptsKind(ev.kind)) return;
      if (!ev.tags?.some((t) => t[0] === 'x' && this.acceptsTopic(t[1]))) return;
      c.received++;
      if (this.seen.has(ev.id)) return;
      this.remember(ev.id);
      if (ev.pubkey === this.signer.pubkey) return;
      try {
        this.opts.onContent(ev.content, ev);
      } catch (e) {
        this.log('handler error ' + String(e));
      }
      return;
    }
    if (type === 'OK') {
      const ok = b === true;
      const why = String(reason ?? '');
      if (ok) {
        c.lastOkAt = Date.now();
        return;
      }
      c.lastError = why || 'rejected';
      if (/^(blocked|restricted|auth-required|pow):/.test(why)) this.retire(c, why);
      else if (/^rate-limited:/.test(why)) this.cooldown(c, 20_000);
      this.status();
      return;
    }
    if (type === 'CLOSED') {
      if (a !== c.subId) return;
      const why = String(b ?? '');
      c.lastError = why;
      if (/^(blocked|restricted|auth-required):/.test(why)) this.retire(c, why);
      else if (/^rate-limited:/.test(why)) this.cooldown(c, 30_000);
      else
        setTimeout(() => {
          if (c.state === 'open' && c.ws) this.req(c);
        }, 5000);
      this.status();
      return;
    }
    if (type === 'NOTICE') {
      c.lastError = String(a ?? '');
      this.log(`${c.url} notice: ${a}`);
    }
  }

  private filters(): object[] {
    return this.opts.filters ? this.opts.filters() : [{ kinds: [this.kind], '#x': [this.topic], since: Math.floor(Date.now() / 1000) - 30 }];
  }

  private acceptsKind(k: number): boolean {
    return k === this.kind || !!this.opts.kinds?.includes(k);
  }

  private acceptsTopic(x: string): boolean {
    return x === this.topic || !!this.opts.topics?.includes(x);
  }

  private req(c: Conn) {
    try {
      c.ws?.send(JSON.stringify(['REQ', c.subId, ...this.filters()]));
    } catch {}
  }

  /** Re-send our subscription: a live relay answers (EOSE) straight away. No answer means a dead socket. */
  private probe(c: Conn, ms: number) {
    if (c.state !== 'open' || !c.ws || c.probeAt) return;
    const at = Date.now();
    c.probeAt = at;
    this.req(c);
    clearTimeout(c.probeTimer);
    c.probeTimer = setTimeout(() => {
      if (c.probeAt === at && c.state === 'open') this.restart(c, 'no answer');
    }, ms);
  }

  /** Drop a socket that has gone quiet and connect again right away. */
  private restart(c: Conn, why: string) {
    if (this.closed || c.state === 'retired') return;
    this.log(`reconnecting ${c.url}: ${why}`);
    const ws = c.ws;
    c.ws = undefined; // its close event is ignored
    try {
      ws?.close();
    } catch {}
    c.state = 'closed';
    c.probeAt = undefined;
    clearTimeout(c.probeTimer);
    clearTimeout(c.timer);
    c.backoff = 1000;
    this.status();
    this.connect(c);
  }

  private watchdog() {
    if (this.closed) return;
    const now = Date.now();
    const quiet = this.opts.timing?.quietMs ?? 45_000;
    for (const c of this.conns) if (c.state === 'open' && !c.probeAt && now - (c.lastRxAt ?? now) > quiet) this.probe(c, this.opts.timing?.probeMs ?? 8000);
  }

  /** Hand this pool (sockets and all) to another session, when a phone changes between player and referee. */
  rebind(h: Pick<PoolOptions, 'onContent' | 'onStatus'>) {
    this.opts = { ...this.opts, ...h };
    this.status();
  }

  /** Ask every open relay for proof of life now (any reply shows up in heardSince). */
  check(ms = 5000) {
    for (const c of this.conns) this.probe(c, ms);
  }

  /** Whether any relay we're connected to has sent us anything since then. */
  heardSince(t: number): boolean {
    return this.conns.some((c) => c.state === 'open' && (c.lastRxAt ?? 0) > t);
  }

  /** The phone woke up or came back online: check open sockets and retry closed ones now, not after backoff. */
  nudge() {
    if (this.closed || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
    const now = Date.now();
    for (const c of this.conns) {
      if (c.state === 'retired') continue;
      if (c.state === 'open') {
        if (now - (c.lastRxAt ?? 0) > 5000) this.probe(c, 5000);
      } else if (!(c.ws && c.ws.readyState === 0)) {
        clearTimeout(c.timer);
        c.backoff = 1000;
        this.connect(c);
      }
    }
  }

  private retire(c: Conn, why: string) {
    c.state = 'retired';
    c.lastError = why;
    clearTimeout(c.timer);
    try {
      c.ws?.close();
    } catch {}
    c.ws = undefined;
    this.log(`retired ${c.url}: ${why}`);
  }

  private cooldown(c: Conn, ms: number) {
    c.cooldownUntil = Date.now() + ms;
  }

  private remember(id: string) {
    this.seen.set(id, Date.now());
    if (this.seen.size > 4000) {
      const cutoff = Date.now() - 10 * 60_000;
      for (const [k, t] of this.seen) if (t < cutoff) this.seen.delete(k);
      if (this.seen.size > 4000) this.seen.clear();
    }
  }

  private sendTo(c: Conn, ev: NostrEvent) {
    if (c.state !== 'open' || !c.ws) return;
    if (c.cooldownUntil && Date.now() < c.cooldownUntil) return;
    try {
      c.ws.send(JSON.stringify(['EVENT', ev]));
      c.sent++;
    } catch (e: any) {
      c.lastError = String(e?.message || e);
    }
  }

  /** Sign and send a message to every connected relay (queued briefly if none are connected yet). */
  publish(content: string, opts?: { kind?: number; tags?: string[][] }): string {
    const ev = this.signer.sign({ kind: opts?.kind ?? this.kind, created_at: Math.floor(Date.now() / 1000), tags: opts?.tags ?? [['x', this.topic]], content });
    this.remember(ev.id);
    const open = this.conns.filter((c) => c.state === 'open');
    if (open.length === 0 || open.length < this.conns.filter((c) => c.state !== 'retired').length) {
      this.queue.push({ ev, at: Date.now() });
      if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE);
    }
    for (const c of open) this.sendTo(c, ev);
    // trim queue of anything all relays have had a chance to see
    const now = Date.now();
    this.queue = this.queue.filter((q) => now - q.at < QUEUE_TTL_MS);
    return ev.id;
  }

  close() {
    this.closed = true;
    clearInterval(this.watch);
    if (typeof window !== 'undefined' && window.removeEventListener) {
      window.removeEventListener('online', this.onWake);
      document.removeEventListener('visibilitychange', this.onWake);
    }
    for (const c of this.conns) {
      clearTimeout(c.timer);
      clearTimeout(c.probeTimer);
      try {
        if (c.ws && c.ws.readyState === 1) c.ws.send(JSON.stringify(['CLOSE', c.subId]));
        c.ws?.close();
      } catch {}
      c.state = 'closed';
    }
  }
}
