// Tag Quest accounts: sign in with email and password, and your profile, settings, round history, badges and
// friends follow you to any phone. Runs on Supabase (sign-in, and one database row per player that only that
// player can read or change). Without an account everything still works and stays on this phone.
//
// What's kept in your account row: profile, settings, round history (with route sketches), the friends list and
// your friend key, so friends still reach you on a new phone. Game traffic never goes through it.
import { useEffect, useReducer } from 'preact/hooks';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './account-config';
import { app, type Prefs, type Profile, type RoundRecord } from './state';
import { friendsHub, startFriends } from './friends';
import { relayOverride } from './config';
import { deleteLeaderboardData, resetLeaderboardSync, syncLeaderboard } from './leaderboard';

export const accountsOn = !!(SUPABASE_URL && SUPABASE_KEY);
const TABLE = 'players';
const DIRTY_KEY = 'tq.account.dirty';
const PUSH_DELAY = 3000;

export interface AccountData {
  v: 1;
  at: number;
  profile?: Profile | null;
  prefs?: Partial<Prefs>;
  history?: RoundRecord[];
  friends?: { pub: string; name: string; emoji: string; color: string; status: 'friend' | 'out' | 'in'; since: number }[];
  fkey?: { pub: string; jwk: JsonWebKey };
}

interface AccountState {
  user: { id: string; email: string } | null;
  ready: boolean;
  syncing: boolean;
  lastSync?: number;
  error?: string;
  /** Opened from a "reset password" email: ask for the new password. */
  recovery?: boolean;
}

export const account: AccountState = { user: null, ready: !accountsOn, syncing: false };
const listeners = new Set<() => void>();
function emit() {
  for (const fn of listeners) fn();
}

let clientP: Promise<SupabaseClient> | null = null;
function sb(): Promise<SupabaseClient> {
  if (!clientP)
    clientP = import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'tq.auth' } }),
    );
  return clientP;
}
export const supabase = sb;

const dirty = {
  get: () => {
    try {
      return localStorage.getItem(DIRTY_KEY) === '1';
    } catch {
      return false;
    }
  },
  set: (on: boolean) => {
    try {
      if (on) localStorage.setItem(DIRTY_KEY, '1');
      else localStorage.removeItem(DIRTY_KEY);
    } catch {}
  },
};

let pushTimer: ReturnType<typeof setTimeout> | undefined;
let started = false;

/** Start accounts (once): pick up a signed-in session and keep the account in step with this phone. */
export function startAccount() {
  if (!accountsOn || started) return;
  started = true;
  app.onDataChange = () => markDirty();
  void (async () => {
    try {
      const c = await sb();
      const { data } = await c.auth.getSession();
      setUser(data.session?.user ?? null);
      c.auth.onAuthStateChange((ev, session) => {
        if (ev === 'PASSWORD_RECOVERY') account.recovery = true;
        const was = account.user?.id;
        setUser(session?.user ?? null);
        if (account.user && account.user.id !== was) void pull();
      });
      if (account.user) await pull();
    } catch (e: any) {
      account.error = "Couldn't reach accounts. Check your connection.";
    }
    account.ready = true;
    emit();
  })();
  // Friends changes (new friends, accepts) are backed up too.
  void startFriends(relayOverride()).then((h) => h.subscribe(() => markDirty()));
}

function setUser(u: { id: string; email?: string } | null) {
  account.user = u ? { id: u.id, email: u.email ?? '' } : null;
  emit();
}

function markDirty() {
  if (!account.user) return;
  dirty.set(true);
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void push(), PUSH_DELAY);
}

function snapshot(): AccountData {
  const hub = friendsHub();
  const { lastSettings, ...prefs } = app.prefs;
  return {
    v: 1,
    at: Date.now(),
    profile: app.profile,
    prefs: { ...prefs, lastSettings },
    history: app.history,
    friends: hub?.exportList(),
    fkey: hub?.exportIdentity(),
  };
}

/** Save this phone's data to the account now. */
export async function push(): Promise<boolean> {
  if (!account.user) return false;
  clearTimeout(pushTimer);
  try {
    const c = await sb();
    const data = snapshot();
    const { error } = await c.from(TABLE).upsert({ id: account.user.id, data, updated_at: new Date(data.at).toISOString() });
    if (error) throw error;
    dirty.set(false);
    account.lastSync = Date.now();
    account.error = undefined;
    void syncLeaderboard();
  } catch (e: any) {
    account.error = "Couldn't save to your account. It'll try again.";
    pushTimer = setTimeout(() => void push(), 30_000);
  }
  emit();
  return !account.error;
}

/** Bring the account's data onto this phone (signing in, or opening the app). */
export async function pull() {
  if (!account.user) return;
  account.syncing = true;
  emit();
  try {
    const c = await sb();
    const { data, error } = await c.from(TABLE).select('data').eq('id', account.user.id).maybeSingle();
    if (error) throw error;
    const remote = (data?.data ?? null) as AccountData | null;
    if (remote?.v === 1) {
      // Changes made on this phone since the last save win; otherwise the account does.
      if (!dirty.get()) app.restoreFromAccount(remote.profile, remote.prefs);
      if (remote.history) app.mergeHistory(remote.history);
      const hub = await startFriends(relayOverride());
      if (remote.fkey) await hub.adoptIdentity(remote.fkey);
      if (remote.friends) hub.importList(remote.friends);
    }
    account.lastSync = Date.now();
    account.error = undefined;
    // Anything this phone has that the account doesn't goes up now.
    await push();
  } catch {
    account.error = "Couldn't load your account. Check your connection.";
  }
  account.syncing = false;
  emit();
}

const niceError = (e: any): string => {
  const m = String(e?.message || e || '');
  if (/invalid login/i.test(m)) return 'Wrong email or password.';
  if (/not confirmed/i.test(m)) return 'Check your email and tap the link to confirm your account first.';
  if (/already registered|already exists/i.test(m)) return 'That email already has an account. Sign in instead.';
  if (/password/i.test(m) && /6|short|weak/i.test(m)) return 'Use a longer password (at least 8 characters).';
  if (/rate|too many/i.test(m)) return 'Too many tries. Wait a minute and try again.';
  if (/fetch|network/i.test(m)) return 'No connection. Try again.';
  return m || 'Something went wrong. Try again.';
};

const site = () => `${location.origin}${location.pathname}`;

/** Sign up. An email that already has an account is spotted (Supabase answers with a user that has no identities,
 * or "already registered"): we try signing in with the password typed; if that fails the caller switches to Sign in. */
export async function signUp(email: string, password: string): Promise<{ ok: boolean; msg: string; exists?: boolean }> {
  let exists = false;
  try {
    const c = await sb();
    const { data, error } = await c.auth.signUp({ email, password, options: { emailRedirectTo: site() } });
    if (error) {
      if (!/already registered|already exists/i.test(String(error.message))) throw error;
      exists = true;
    } else if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) exists = true;
    if (!exists) {
      if (!data.session) return { ok: true, msg: 'Nearly there: check your email and tap the link to confirm your account.' };
      return { ok: true, msg: 'Account made.' };
    }
    const r = await signIn(email, password);
    if (r.ok) return { ok: true, msg: 'You already had an account, so you are signed in.' };
    return { ok: false, exists: true, msg: 'That email already has an account. Sign in with its password, or tap Forgot password.' };
  } catch (e) {
    return { ok: false, msg: niceError(e) };
  }
}

export async function signIn(email: string, password: string): Promise<{ ok: boolean; msg: string }> {
  try {
    const c = await sb();
    const { error } = await c.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return { ok: true, msg: 'Signed in' };
  } catch (e) {
    return { ok: false, msg: niceError(e) };
  }
}

export async function resetPassword(email: string): Promise<{ ok: boolean; msg: string }> {
  try {
    const c = await sb();
    const { error } = await c.auth.resetPasswordForEmail(email, { redirectTo: site() });
    if (error) throw error;
    return { ok: true, msg: 'Check your email for a link to set a new password.' };
  } catch (e) {
    return { ok: false, msg: niceError(e) };
  }
}

export async function setNewPassword(password: string): Promise<{ ok: boolean; msg: string }> {
  try {
    const c = await sb();
    const { error } = await c.auth.updateUser({ password });
    if (error) throw error;
    return { ok: true, msg: 'Password changed' };
  } catch (e) {
    return { ok: false, msg: niceError(e) };
  }
}

export async function signOut() {
  if (account.user && dirty.get()) await push();
  try {
    const c = await sb();
    await c.auth.signOut();
  } catch {}
  resetLeaderboardSync();
  setUser(null);
}

/** Delete everything kept in the account (this phone keeps its own copy). */
export async function deleteAccountData(): Promise<boolean> {
  if (!account.user) return false;
  try {
    const c = await sb();
    await deleteLeaderboardData();
    const { error } = await c.from(TABLE).delete().eq('id', account.user.id);
    if (error) throw error;
    await c.auth.signOut();
    setUser(null);
    return true;
  } catch {
    return false;
  }
}

export function useAccount(): AccountState {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    listeners.add(force as any);
    return () => void listeners.delete(force as any);
  }, []);
  return account;
}
