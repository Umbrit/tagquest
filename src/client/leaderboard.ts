// Leaderboards: weekly (Monday to Sunday, UK time), all-time and friends boards, kept in Supabase.
// Signed-in players send their counted rounds (when they ended and the points, nothing about where) and the name,
// character and colour to show. Boards are read through one database function that returns names and points only.
// See supabase/leaderboards.sql.
import { useEffect, useState } from 'preact/hooks';
import { account, accountsOn, supabase } from './account';
import { app, type RoundRecord } from './state';
import { friendsHub } from './friends';

export type Period = 'week' | 'all';

export interface BoardRow {
  rank: number;
  name: string;
  avatar: string;
  color: string;
  points: number;
  rounds: number;
  wins: number;
  me: boolean;
}

export interface Board {
  rows: BoardRow[];
  at: number;
  /** The leaderboards aren't set up on the server yet, or it couldn't be reached. */
  error?: 'missing' | 'offline';
}

const SENT_KEY = 'tq.lb.sent';
const PROFILE_KEY = 'tq.lb.profile';
const MODES = ['classic', 'infection', 'surge', 'undercover'];
/** The server refuses rounds older than this (before leaderboards existed). */
const FIRST_ROUND = Date.UTC(2026, 11, 1);

const store = {
  get<T>(k: string, fb: T): T {
    try {
      const raw = localStorage.getItem(k);
      return raw ? (JSON.parse(raw) as T) : fb;
    } catch {
      return fb;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
  del(k: string) {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};

/** Rounds that go on the boards: counted, and from when the boards began. */
export function boardRounds(h: RoundRecord[]): RoundRecord[] {
  return h.filter((r) => r.counted && r.endedAt >= FIRST_ROUND && r.endedAt <= Date.now() + 600_000);
}

const missing = (e: any) => /PGRST202|PGRST205|42883|42P01|does not exist|Could not find/i.test(`${e?.code ?? ''} ${e?.message ?? ''}`);

let syncing: Promise<void> | null = null;

/** Send this player's name and any rounds the server hasn't got yet. Called after every save to the account. */
export function syncLeaderboard(): Promise<void> {
  if (!accountsOn || !account.user) return Promise.resolve();
  if (!syncing)
    syncing = doSync().finally(() => {
      syncing = null;
    });
  return syncing;
}

async function doSync() {
  const u = account.user;
  const p = app.profile;
  if (!u || !p) return;
  const c = await supabase();
  const row = { id: u.id, name: p.name.trim().slice(0, 24) || 'Player', avatar: p.emoji, color: p.color, fpub: app.fpub ?? friendsHub()?.pub ?? null, shown: app.prefs.ranksOn };
  const sig = JSON.stringify(row);
  if (store.get<string>(PROFILE_KEY, '') !== sig) {
    const { error } = await c.from('lb_players').upsert({ ...row, updated_at: new Date().toISOString() });
    if (error) return;
    store.set(PROFILE_KEY, sig);
  }
  const sent = new Set(store.get<string[]>(SENT_KEY, []).filter((k) => k.startsWith(u.id + '|')));
  const todo = boardRounds(app.history).filter((r) => !sent.has(`${u.id}|${r.id}`));
  for (let i = 0; i < todo.length; i += 50) {
    const batch = todo.slice(i, i + 50);
    const rows = batch.map((r) => ({
      user_id: u.id,
      round_id: r.id.slice(0, 80),
      ended_at: new Date(r.endedAt).toISOString(),
      points: Math.max(0, Math.min(200, Math.round(r.points))),
      tags: Math.max(0, Math.min(60, r.tags | 0)),
      won: r.won,
      mode: MODES.includes(r.mode) ? r.mode : null,
    }));
    let { error } = await c.from('lb_rounds').upsert(rows, { onConflict: 'user_id,round_id', ignoreDuplicates: true });
    // A batch the server refuses (one bad round, or the daily limit) goes one by one, so the good ones still count.
    if (error && !missing(error)) {
      for (const one of rows) {
        const r = await c.from('lb_rounds').upsert(one, { onConflict: 'user_id,round_id', ignoreDuplicates: true });
        if (!r.error || /22023|23514/.test(`${r.error.code}`)) sent.add(`${u.id}|${one.round_id}`);
      }
      error = null;
    } else if (!error) for (const r of batch) sent.add(`${u.id}|${r.id.slice(0, 80)}`);
    if (error) break;
  }
  store.set(SENT_KEY, [...sent].slice(-1000));
  lastSync = Date.now();
}

let lastSync = 0;

/** Remove this player from the boards (deleting the account's data). */
export async function deleteLeaderboardData(): Promise<void> {
  const u = account.user;
  if (!u) return;
  const c = await supabase();
  await c.from('lb_rounds').delete().eq('user_id', u.id);
  await c.from('lb_players').delete().eq('id', u.id);
  store.del(SENT_KEY);
  store.del(PROFILE_KEY);
}

/** Forget what was sent (signing out), so another account on this phone sends its own rows. */
export function resetLeaderboardSync() {
  store.del(PROFILE_KEY);
}

export async function fetchBoard(period: Period, friends: boolean): Promise<Board> {
  if (!accountsOn) return { rows: [], at: Date.now(), error: 'missing' };
  try {
    await syncing;
    const c = await supabase();
    const pubs = friends ? (friendsHub()?.friends() ?? []).filter((f) => f.status === 'friend').map((f) => f.pub) : null;
    const { data, error } = await c.rpc('leaderboard', { period, friends: pubs, lim: 100 });
    if (error) return { rows: [], at: Date.now(), error: missing(error) ? 'missing' : 'offline' };
    const rows: BoardRow[] = (data ?? []).map((r: any) => ({
      rank: Number(r.rank),
      name: String(r.name),
      avatar: String(r.avatar),
      color: String(r.color),
      points: Number(r.points),
      rounds: Number(r.rounds),
      wins: Number(r.wins),
      me: !!r.me,
    }));
    return { rows, at: Date.now() };
  } catch {
    return { rows: [], at: Date.now(), error: 'offline' };
  }
}

const cache = new Map<string, Board>();

/** A board, from the cache at once and refreshed from the server. */
export function useBoard(period: Period, friends: boolean, signedIn: string | undefined): { board: Board | null; loading: boolean } {
  const key = `${period}|${friends ? 'f' : 'a'}|${signedIn ?? ''}`;
  const [board, setBoard] = useState<Board | null>(cache.get(key) ?? null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let live = true;
    setBoard(cache.get(key) ?? null);
    setLoading(true);
    void fetchBoard(period, friends).then((b) => {
      if (!b.error || !cache.has(key)) cache.set(key, b);
      if (live) {
        setBoard(cache.get(key)!);
        setLoading(false);
      }
    });
    return () => {
      live = false;
    };
  }, [key, lastSync]);
  return { board, loading };
}

/** When this week's board starts over: next Monday 00:00 in the UK. */
export function weekEnds(now = Date.now()): number {
  const parts = (t: number) => {
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    const o: Record<string, string> = {};
    for (const p of f.formatToParts(t)) o[p.type] = p.value;
    return o;
  };
  const o = parts(now);
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(o.weekday);
  const days = 7 - Math.max(0, dow);
  // Midnight UK time on that day: UTC midnight, less one hour when the clocks are forward (BST).
  const utcMidnight = Date.UTC(+o.year, +o.month - 1, +o.day + days);
  const bst = Number(parts(utcMidnight).hour) === 1;
  return utcMidnight - (bst ? 3600_000 : 0);
}

export function resetsIn(now = Date.now()): string {
  const ms = Math.max(0, weekEnds(now) - now);
  const h = Math.floor(ms / 3600_000);
  if (h >= 48) return `${Math.floor(h / 24)} days`;
  if (h >= 1) return `${h} h`;
  return `${Math.max(1, Math.ceil(ms / 60_000))} min`;
}
