// Friends without a server. Every phone has a lasting friend key (ECDH P-256) and an inbox: a topic made from
// that key. Adding a friend means knowing their key (from their QR code or friend link); after that, both phones
// send each other small sealed messages through public Nostr relays: friend requests, answers, and game invites
// that join with one tap. Messages are sealed with a key only the two friends can work out (ECDH), so relays see
// only random-looking topics and ciphertext.
//
// Each message goes out twice: as an ephemeral event (instant, if the friend's phone is open right now) and as a
// stored, expiring app-data event (NIP-78, kind 30078, with a NIP-40 expiration), so a friend who opens the app
// later still gets it.
import { RelayPool, pickRelays, topicKind } from './nostr';
import { b64, hex, importKeyPair, newKeyPair, pairKey, randomId, seal, sha256, tryOpen, type KeyPair } from './crypto';
import { defaultStore, type KeyStore } from './session';

export const FRIEND_STORE = 'tq.friends';
const STORED_KIND = 30078;
const MAX_FRIENDS = 200;
const INVITE_TTL_MS = 2 * 3600_000;
const REQUEST_TTL_MS = 14 * 86_400_000;
const RESEND_REQUEST_MS = 6 * 3600_000;

export interface FriendProfile {
  name: string;
  emoji: string;
  color: string;
}

export interface Friend extends FriendProfile {
  /** Their friend key (base64 P-256 public key). */
  pub: string;
  /** friend: both agreed. out: you asked, waiting for them. in: they asked you. */
  status: 'friend' | 'out' | 'in';
  since: number;
  /** Last time anything arrived from them. */
  lastSeen?: number;
  /** Last time we sent them a request (status out). */
  askedAt?: number;
}

export interface GameInvite {
  id: string;
  from: string;
  name: string;
  emoji: string;
  color: string;
  code: string;
  mode?: string;
  watch?: boolean;
  at: number;
}

/** What friends send each other (sealed). */
export interface FriendMsg {
  id: string;
  t: 'req' | 'ok' | 'no' | 'rm' | 'inv' | 'seen' | 'end';
  at: number;
  p: FriendProfile;
  code?: string;
  mode?: string;
  watch?: boolean;
  /** For 'seen': the invite id. */
  ref?: string;
}

interface Saved {
  v: 1;
  me: { pub: string; jwk: JsonWebKey };
  friends: Friend[];
  invites: GameInvite[];
  /** Message ids already handled (stored events come back on every connect). */
  done: string[];
  /** Invites friends have opened: invite id → time. */
  seen: Record<string, number>;
  /** Who we invited into each game (code → friend keys, time), so they hear when the game ends. */
  sent?: Record<string, { pubs: string[]; at: number }>;
  /** Games friends told us have ended ("friend key|code" → time): a late copy of their invite is ignored. */
  ended?: Record<string, number>;
  syncedAt: number;
}

export interface FriendsOptions {
  store?: KeyStore;
  relays?: string[];
  WebSocketImpl?: typeof WebSocket;
  profile: () => FriendProfile;
  log?: (m: string) => void;
}

/** The inbox topic for a friend key: what relays see instead of the key. */
export async function inboxTopic(pub: string): Promise<string> {
  return 'tqf-' + hex(await sha256('tagquest/inbox/v1/' + pub)).slice(0, 40);
}

export function pubToUrl(pub: string): string {
  return pub.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function pubFromUrl(s: string): string | null {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const pad = t + '==='.slice((t.length + 3) % 4);
  try {
    const raw = atob(pad);
    // An uncompressed P-256 point: 65 bytes starting with 4.
    if (raw.length !== 65 || raw.charCodeAt(0) !== 4) return null;
    return b64(Uint8Array.from(raw, (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** A friend link: opening it on another phone offers to add you. */
export function friendLink(base: string, pub: string, name: string): string {
  return `${base}#/friend/${pubToUrl(pub)}/${encodeURIComponent(name.slice(0, 24))}`;
}

export function readFriendLink(hash: string): { pub: string; name: string } | null {
  const m = hash.match(/#\/friend\/([A-Za-z0-9_-]{80,100})(?:\/([^/?#]*))?/);
  if (!m) return null;
  const pub = pubFromUrl(m[1]);
  if (!pub) return null;
  let name = '';
  try {
    name = decodeURIComponent(m[2] ?? '').slice(0, 24);
  } catch {}
  return { pub, name };
}

const cleanProfile = (p: any, fallback?: FriendProfile): FriendProfile => ({
  name: typeof p?.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 24) : fallback?.name ?? 'Friend',
  emoji: typeof p?.emoji === 'string' && p.emoji ? p.emoji.slice(0, 12) : fallback?.emoji ?? 'fox',
  color: typeof p?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.color) ? p.color : fallback?.color ?? '#2F6BFF',
});

export class FriendsHub {
  me!: KeyPair;
  inbox = '';
  private s!: Saved;
  private store: KeyStore;
  private opts: FriendsOptions;
  private pool?: RelayPool;
  private keys = new Map<string, Promise<CryptoKey>>();
  private topics = new Map<string, Promise<string>>();
  private listeners = new Set<() => void>();
  /** A new invite arrived (for a pop-up). */
  onInvite?: (inv: GameInvite) => void;
  /** An invite was taken back because its game ended. */
  onInviteGone?: (code: string) => void;
  /** Something worth a toast happened (a request, an accept). */
  onNotice?: (text: string) => void;
  private closed = false;

  private constructor(opts: FriendsOptions) {
    this.opts = opts;
    this.store = opts.store ?? defaultStore();
  }

  static async create(opts: FriendsOptions): Promise<FriendsHub> {
    const h = new FriendsHub(opts);
    await h.load();
    return h;
  }

  private async load() {
    let saved: Saved | null = null;
    try {
      const raw = this.store.getItem(FRIEND_STORE);
      if (raw) {
        const s = JSON.parse(raw);
        if (s?.v === 1 && s.me?.pub && s.me?.jwk) saved = s;
      }
    } catch {}
    if (saved) this.me = await importKeyPair(saved.me.pub, saved.me.jwk);
    else this.me = await newKeyPair();
    this.s = saved ?? { v: 1, me: { pub: this.me.pub, jwk: this.me.jwk! }, friends: [], invites: [], done: [], seen: {}, syncedAt: 0 };
    this.s.seen ??= {};
    this.s.sent ??= {};
    this.s.ended ??= {};
    this.inbox = await inboxTopic(this.me.pub);
    this.save();
  }

  /** Connect to the relays and start listening for friend messages. */
  connect() {
    if (this.pool || this.closed) return;
    const urls = this.opts.relays?.length ? this.opts.relays : pickRelays('tq-friends-v1');
    const since = Math.floor(Math.max(this.s.syncedAt - 120_000, Date.now() - REQUEST_TTL_MS) / 1000);
    this.pool = new RelayPool({
      urls,
      topic: this.inbox,
      kinds: [STORED_KIND],
      filters: () => [
        { kinds: [topicKind(this.inbox)], '#x': [this.inbox], since: Math.floor(Date.now() / 1000) - 60 },
        { kinds: [STORED_KIND], '#x': [this.inbox], since },
      ],
      WebSocketImpl: this.opts.WebSocketImpl,
      log: this.opts.log,
      onContent: (c) => void this.onContent(c),
      onStatus: (n) => {
        if (n > 0) {
          this.s.syncedAt = Date.now();
          this.save();
          this.resendRequests();
        }
      },
    });
  }

  close() {
    this.closed = true;
    this.pool?.close();
    this.pool = undefined;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
    }
  }

  private save() {
    // Keep the handled-ids list short; stored events older than the request window never come back.
    if (this.s.done.length > 400) this.s.done = this.s.done.slice(-300);
    const now = Date.now();
    this.s.invites = this.s.invites.filter((i) => now - i.at < INVITE_TTL_MS);
    for (const [k, t] of Object.entries(this.s.seen)) if (now - t > INVITE_TTL_MS) delete this.s.seen[k];
    for (const [k, x] of Object.entries(this.s.sent ?? {})) if (now - x.at > INVITE_TTL_MS) delete this.s.sent![k];
    for (const [k, t] of Object.entries(this.s.ended ?? {})) if (now - t > INVITE_TTL_MS) delete this.s.ended![k];
    try {
      this.store.setItem(FRIEND_STORE, JSON.stringify(this.s));
    } catch {}
  }

  // ---------- reading ----------
  get pub() {
    return this.me.pub;
  }
  friends(): Friend[] {
    return [...this.s.friends];
  }
  friend(pub: string): Friend | undefined {
    return this.s.friends.find((f) => f.pub === pub);
  }
  invites(): GameInvite[] {
    const now = Date.now();
    return this.s.invites.filter((i) => now - i.at < INVITE_TTL_MS);
  }
  /** Whether a friend has opened an invite we sent (by game code). */
  inviteSeen(pub: string, code: string): boolean {
    return !!this.s.seen[`${pub}|${code}`];
  }
  /** Everything to back up to an account (no private key). */
  exportList(): { pub: string; name: string; emoji: string; color: string; status: Friend['status']; since: number }[] {
    return this.s.friends.map(({ pub, name, emoji, color, status, since }) => ({ pub, name, emoji, color, status, since }));
  }
  /** Friends restored from an account backup (kept as they are where we already know them). */
  importList(list: { pub: string; name: string; emoji: string; color: string; status: Friend['status']; since: number }[]) {
    let changed = false;
    for (const f of list) {
      if (!f?.pub || f.pub === this.me.pub || this.friend(f.pub) || this.s.friends.length >= MAX_FRIENDS) continue;
      this.s.friends.push({ ...cleanProfile(f), pub: f.pub, status: f.status === 'in' || f.status === 'out' ? f.status : 'friend', since: f.since || Date.now() });
      changed = true;
    }
    if (changed) {
      this.save();
      this.emit();
    }
  }

  /** The friend key itself, for an account backup (so friends follow you to a new phone). */
  exportIdentity(): { pub: string; jwk: JsonWebKey } {
    return { pub: this.me.pub, jwk: this.me.jwk! };
  }

  /** Switch to the friend key saved in your account (signing in on a new phone). Friends here are kept. */
  async adoptIdentity(id: { pub: string; jwk: JsonWebKey }) {
    if (!id?.pub || !id.jwk || id.pub === this.me.pub) return;
    this.me = await importKeyPair(id.pub, id.jwk);
    this.s.me = { pub: id.pub, jwk: id.jwk };
    this.s.friends = this.s.friends.filter((f) => f.pub !== id.pub);
    this.s.syncedAt = 0;
    this.inbox = await inboxTopic(this.me.pub);
    this.keys.clear();
    const wasOpen = !!this.pool;
    this.pool?.close();
    this.pool = undefined;
    this.save();
    if (wasOpen && !this.closed) this.connect();
    this.emit();
  }

  // ---------- actions ----------
  /** Add someone from their friend link or QR code: sends them a friend request. */
  async add(pub: string, nameHint = ''): Promise<'added' | 'already' | 'self' | 'accepted' | 'full'> {
    if (pub === this.me.pub) return 'self';
    const f = this.friend(pub);
    if (f?.status === 'friend') return 'already';
    if (f?.status === 'in') {
      await this.accept(pub);
      return 'accepted';
    }
    if (!f && this.s.friends.length >= MAX_FRIENDS) return 'full';
    const now = Date.now();
    if (!f) this.s.friends.push({ pub, ...cleanProfile({ name: nameHint }), status: 'out', since: now, askedAt: now });
    else f.askedAt = now;
    this.save();
    this.emit();
    await this.send(pub, 'req');
    return 'added';
  }

  async accept(pub: string) {
    const f = this.friend(pub);
    if (!f) return;
    f.status = 'friend';
    f.since = Date.now();
    this.save();
    this.emit();
    await this.send(pub, 'ok');
  }

  async decline(pub: string) {
    this.s.friends = this.s.friends.filter((f) => f.pub !== pub);
    this.save();
    this.emit();
    await this.send(pub, 'no');
  }

  async remove(pub: string) {
    const f = this.friend(pub);
    this.s.friends = this.s.friends.filter((x) => x.pub !== pub);
    this.save();
    this.emit();
    if (f) await this.send(pub, 'rm');
  }

  /** Invite friends into a game: they get a pop-up with a Join button. */
  async invite(pubs: string[], game: { code: string; mode?: string; watch?: boolean }) {
    for (const pub of pubs) {
      if (this.friend(pub)?.status !== 'friend') continue;
      delete this.s.seen[`${pub}|${game.code}`];
      const sent = (this.s.sent![game.code] ??= { pubs: [], at: 0 });
      sent.at = Date.now();
      if (!sent.pubs.includes(pub)) sent.pubs.push(pub);
      await this.send(pub, 'inv', { code: game.code, mode: game.mode, watch: game.watch || undefined });
    }
    this.save();
    this.emit();
  }

  /** The game ended: friends we invited lose the invite instead of joining a game that's gone. */
  async gameEnded(code: string) {
    const sent = this.s.sent?.[code];
    if (!sent) return;
    delete this.s.sent![code];
    this.save();
    for (const pub of sent.pubs) if (this.friend(pub)?.status === 'friend') await this.send(pub, 'end', { code });
  }

  dismissInvite(id: string) {
    this.s.invites = this.s.invites.filter((i) => i.id !== id);
    this.save();
    this.emit();
  }

  /** Tell the inviter their invite was opened. */
  async markInviteSeen(inv: GameInvite) {
    this.dismissInvite(inv.id);
    if (this.friend(inv.from)?.status === 'friend') await this.send(inv.from, 'seen', { ref: inv.id, code: inv.code });
  }

  /** Requests that may never have arrived go out again now and then while waiting. */
  private resendRequests() {
    const now = Date.now();
    for (const f of this.s.friends) {
      if (f.status === 'out' && now - (f.askedAt ?? 0) > RESEND_REQUEST_MS && now - f.since < REQUEST_TTL_MS) {
        f.askedAt = now;
        void this.send(f.pub, 'req');
      }
    }
    this.save();
  }

  // ---------- wire ----------
  private keyFor(pub: string): Promise<CryptoKey> {
    let k = this.keys.get(pub);
    if (!k) {
      const [a, b] = [this.me.pub, pub].sort();
      k = pairKey(this.me, pub, `tq-friend-v1|${a}|${b}`);
      this.keys.set(pub, k);
    }
    return k;
  }

  private topicFor(pub: string): Promise<string> {
    let t = this.topics.get(pub);
    if (!t) {
      t = inboxTopic(pub);
      this.topics.set(pub, t);
    }
    return t;
  }

  private async send(pub: string, t: FriendMsg['t'], extra: Partial<FriendMsg> = {}) {
    if (!this.pool) this.connect();
    const msg: FriendMsg = { id: randomId(9), t, at: Date.now(), p: cleanProfile(this.opts.profile()), ...extra };
    const d = await seal(await this.keyFor(pub), msg);
    const topic = await this.topicFor(pub);
    const content = JSON.stringify({ v: 1, k: 'F', from: this.me.pub, d });
    const ttl = t === 'inv' || t === 'seen' || t === 'end' ? INVITE_TTL_MS : REQUEST_TTL_MS;
    this.pool?.publish(content, { kind: topicKind(topic), tags: [['x', topic]] });
    this.pool?.publish(content, {
      kind: STORED_KIND,
      tags: [
        ['d', 'tq-' + msg.id],
        ['x', topic],
        ['expiration', String(Math.floor((Date.now() + ttl) / 1000))],
      ],
    });
  }

  private async onContent(content: string) {
    let w: any;
    try {
      w = JSON.parse(content);
    } catch {
      return;
    }
    if (!w || w.v !== 1 || w.k !== 'F' || typeof w.from !== 'string' || typeof w.d !== 'string' || w.from === this.me.pub) return;
    if (w.from.length > 120) return;
    const msg = await tryOpen<FriendMsg>(await this.keyFor(w.from).catch(() => undefined), w.d);
    if (!msg || typeof msg.id !== 'string' || typeof msg.t !== 'string') return;
    if (this.s.done.includes(msg.id)) return;
    this.s.done.push(msg.id);
    this.handle(w.from, msg);
    this.save();
    this.emit();
  }

  private handle(from: string, m: FriendMsg) {
    const now = Date.now();
    const age = now - (m.at || 0);
    let f = this.friend(from);
    const prof = cleanProfile(m.p, f);
    if (f) Object.assign(f, prof, { lastSeen: Math.max(f.lastSeen ?? 0, Math.min(now, m.at || now)) });
    switch (m.t) {
      case 'req': {
        if (age > REQUEST_TTL_MS) return;
        if (!f) {
          if (this.s.friends.length >= MAX_FRIENDS) return;
          f = { pub: from, ...prof, status: 'in', since: now, lastSeen: now };
          this.s.friends.push(f);
          this.onNotice?.(`${prof.name} wants to be friends`);
        } else if (f.status === 'out') {
          // We both asked: that's a yes from both sides.
          f.status = 'friend';
          void this.send(from, 'ok');
          this.onNotice?.(`You and ${prof.name} are now friends`);
        } else if (f.status === 'friend') void this.send(from, 'ok'); // they lost us (new phone?): confirm again
        return;
      }
      case 'ok': {
        if (f && f.status !== 'friend') {
          f.status = 'friend';
          this.onNotice?.(`You and ${prof.name} are now friends`);
        }
        return;
      }
      case 'no':
      case 'rm': {
        if (f && (m.t === 'rm' || f.status === 'out')) this.s.friends = this.s.friends.filter((x) => x.pub !== from);
        return;
      }
      case 'inv': {
        if (!f || f.status !== 'friend' || age > INVITE_TTL_MS || typeof m.code !== 'string' || !/^[A-Z0-9]{6}$/.test(m.code)) return;
        if (this.s.ended![`${from}|${m.code}`] > (m.at || 0)) return; // that game is already over
        this.s.invites = this.s.invites.filter((i) => !(i.from === from && i.code === m.code));
        const inv: GameInvite = { id: m.id, from, ...prof, code: m.code, mode: typeof m.mode === 'string' ? m.mode.slice(0, 20) : undefined, watch: m.watch === true || undefined, at: m.at };
        this.s.invites.push(inv);
        if (age < 10 * 60_000) this.onInvite?.(inv);
        return;
      }
      case 'end': {
        if (typeof m.code === 'string') {
          this.s.ended![`${from}|${m.code}`] = now;
          const gone = this.s.invites.filter((i) => i.from === from && i.code === m.code);
          if (gone.length) {
            this.s.invites = this.s.invites.filter((i) => !gone.includes(i));
            this.onInviteGone?.(m.code);
          }
        }
        return;
      }
      case 'seen': {
        if (f && typeof m.code === 'string') this.s.seen[`${from}|${m.code}`] = now;
        return;
      }
    }
  }
}
