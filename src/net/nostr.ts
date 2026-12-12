// Serverless transport: public Nostr relays carry short-lived ("ephemeral") encrypted events between
// the phones in a game. Relays never store ephemeral events; they only pass them to whoever is
// subscribed right now. Every phone in a game connects to the same few relays (picked from the
// game's topic), publishes to all of them and de-duplicates what comes back.
import { schnorr } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';

/** Well-known public relays that accept ephemeral events from anyone. */
export const PRIMARY_RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://relay.nostr.net', 'wss://relay.snort.social'];
export const SECONDARY_RELAYS = [
  'wss://nostr.mom',
  'wss://relay.nostrhub.fr',
  'wss://nostr-pub.wellorder.net',
  'wss://relay.ditto.pub',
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
}

interface Conn extends RelayInfo {
  ws?: WebSocket;
  backoff: number;
  timer?: ReturnType<typeof setTimeout>;
  subId: string;
  cooldownUntil?: number;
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

  constructor(opts: PoolOptions) {
    this.opts = opts;
    this.topic = opts.topic;
    this.kind = topicKind(opts.topic);
    this.WS = opts.WebSocketImpl ?? (globalThis as any).WebSocket;
    const subId = 'tq' + Math.random().toString(36).slice(2, 10);
    this.conns = opts.urls.map((url) => ({ url, state: 'connecting' as RelayState, sent: 0, received: 0, backoff: 1000, subId }));
    for (const c of this.conns) this.connect(c);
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
      const filter = { kinds: [this.kind], '#x': [this.topic], since: Math.floor(Date.now() / 1000) - 30 };
      ws.send(JSON.stringify(['REQ', c.subId, filter]));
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
      if (!ev || typeof ev.content !== 'string' || ev.kind !== this.kind) return;
      if (!ev.tags?.some((t) => t[0] === 'x' && t[1] === this.topic)) return;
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
          if (c.state === 'open' && c.ws) c.ws.send(JSON.stringify(['REQ', c.subId, { kinds: [this.kind], '#x': [this.topic], since: Math.floor(Date.now() / 1000) - 30 }]));
        }, 5000);
      this.status();
      return;
    }
    if (type === 'NOTICE') {
      c.lastError = String(a ?? '');
      this.log(`${c.url} notice: ${a}`);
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
  publish(content: string): string {
    const ev = this.signer.sign({ kind: this.kind, created_at: Math.floor(Date.now() / 1000), tags: [['x', this.topic]], content });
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
    for (const c of this.conns) {
      clearTimeout(c.timer);
      try {
        if (c.ws && c.ws.readyState === 1) c.ws.send(JSON.stringify(['CLOSE', c.subId]));
        c.ws?.close();
      } catch {}
      c.state = 'closed';
    }
  }
}
