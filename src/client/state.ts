// App-wide state: profile, preferences, round history and the current game session.
import { useEffect, useReducer } from 'preact/hooks';
import type { LatLng, PlayerView, Settings, Team } from '../engine/types';
import { loadSavedHost, type SavedHost } from '../net/host';
import { JOIN_SAVE_KEY, type SavedJoin } from '../net/client';
import { GameSession } from '../net/game';
import { inAndroidApp } from './device/native';
import { makeCode, AVATARS, PLAYER_COLOURS, avatarId } from '../engine/words';
import { signedDistance } from '../engine/zone';
import { randomId } from '../net/crypto';
import { relayOverride } from './config';
import { locator } from './device/locator';
import { setFeedbackPrefs } from './device/feedback';
import { wonRound } from '../engine/room';
import { defaultSettings, simplifySettings } from '../engine/settings';
import { HOWTO_ID } from './video';

export interface Profile {
  name: string;
  /** Avatar character id (see AVATARS). The field kept its old name: avatars used to be emoji. */
  emoji: string;
  color: string;
}

export interface Prefs {
  units: 'metric' | 'imperial';
  mapTheme: 'auto' | 'day' | 'night';
  sound: boolean;
  vibrate: boolean;
  keepAwake: boolean;
  onboarded: boolean;
  ageOk: boolean;
  ranksOn: boolean;
  lastSettings?: Partial<Settings>;
  presets: { name: string; settings: Partial<Settings> }[];
}

export interface RoundRecord {
  id: string;
  code: string;
  round: number;
  endedAt: number;
  mode: Settings['mode'];
  team: Team;
  startTeam: Team;
  won: boolean | null;
  winner: string;
  reason: string;
  points: number;
  counted: boolean;
  tags: number;
  survivedMs: number;
  distanceM: number;
  topSpeed: number;
  players: number;
  place: number;
  agent?: boolean;
  trail: LatLng[];
  playedWith: { name: string; emoji: string; color: string; seasonPts?: number }[];
}

export interface Toast {
  id: number;
  text: string;
  tone?: 'good' | 'bad' | 'info' | 'urgent';
  /** A button in the pop-up. */
  action?: { label: string; run: () => void };
}

export const LS = {
  get<T>(k: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(k);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};

function defaultPrefs(): Prefs {
  return { units: 'metric', mapTheme: 'auto', sound: true, vibrate: true, keepAwake: true, onboarded: false, ageOk: false, ranksOn: true, presets: [] };
}

export function seasonKey(t = Date.now()): string {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function seasonEnds(t = Date.now()): number {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
}

/** Profiles saved by older versions hold an emoji: swap it for the matching character. */
function loadProfile(): Profile | null {
  const p = LS.get<Profile | null>('tq.profile', null);
  if (!p) return null;
  const emoji = avatarId(p.emoji ?? '');
  if (emoji !== p.emoji) LS.set('tq.profile', { ...p, emoji });
  return { ...p, emoji };
}

class AppStore {
  profile: Profile | null = loadProfile();
  prefs: Prefs = { ...defaultPrefs(), ...LS.get<Partial<Prefs>>('tq.prefs', {}) };
  // Practice rounds (a removed feature) are dropped from older histories.
  history: RoundRecord[] = LS.get<(RoundRecord & { practice?: boolean })[]>('tq.history', []).filter((r) => !r.practice);
  session: GameSession | null = null;
  toasts: Toast[] = [];
  /** Code from an invite link waiting to be joined. */
  pendingJoin: string | null = null;
  /** The waiting invite is a watch link. */
  pendingWatch = false;
  /** The waiting invite first offers the Android app (AppOffer in ui/AndroidApp.tsx). */
  offerApp = false;
  /** The video that's open (how-to-play or a promo, see video.ts), on top of whatever screen is showing. */
  videoOpen: string | null = null;
  /** This phone's friend key, once the friends list has started. */
  fpub: string | undefined;
  /** Called when something worth backing up to the account changes (profile, settings, history). */
  onDataChange?: () => void;
  private listeners = new Set<() => void>();
  private unsubSession: (() => void) | null = null;
  /** The host ended a game for everyone (friends we invited hear it's over). */
  onHostEnded?: (code: string) => void;
  private recorded = new Set<string>();
  private toastSeq = 0;

  constructor() {
    setFeedbackPrefs(this.prefs.sound, this.prefs.vibrate);
  }

  openVideo(id = HOWTO_ID) {
    this.videoOpen = id;
    this.emit();
  }
  closeVideo() {
    this.videoOpen = null;
    this.emit();
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    for (const fn of this.listeners) fn();
  }

  setProfile(p: Profile) {
    this.profile = p;
    LS.set('tq.profile', p);
    this.emit();
    this.onDataChange?.();
    const s = this.session;
    if (s && s.view?.phase === 'lobby') void s.send({ t: 'profile', ...p });
  }

  setPrefs(patch: Partial<Prefs>) {
    this.prefs = { ...this.prefs, ...patch };
    LS.set('tq.prefs', this.prefs);
    setFeedbackPrefs(this.prefs.sound, this.prefs.vibrate);
    this.emit();
    this.onDataChange?.();
  }

  toast(text: string, tone: Toast['tone'] = 'info', ms = 4200, action?: Toast['action']) {
    const id = ++this.toastSeq;
    // The same words twice (two scans, an echoed event) show once, freshly timed; at most three at a time.
    this.toasts = [...this.toasts.filter((t) => t.text !== text).slice(-2), { id, text, tone, action }];
    this.emit();
    setTimeout(() => {
      this.toasts = this.toasts.filter((t) => t.id !== id);
      this.emit();
    }, ms);
  }

  dismissToast(id: number) {
    this.toasts = this.toasts.filter((t) => t.id !== id);
    this.emit();
  }

  // ---------- season ----------
  seasonRounds(key = seasonKey()) {
    return this.history.filter((r) => r.counted && seasonKey(r.endedAt) === key);
  }
  seasonPoints(key = seasonKey()) {
    return this.seasonRounds(key).reduce((s, r) => s + r.points, 0);
  }

  // ---------- sessions ----------
  private attach(s: GameSession) {
    this.unsubSession?.();
    this.session = s;
    try {
      sessionStorage.setItem('tq.active', s.code);
    } catch {}
    this.unsubSession = s.subscribe(() => {
      this.maybeRecord(s);
      this.emit();
    });
    this.emit();
  }

  private profileOrDefault(): Profile {
    return this.profile ?? { name: 'Player', emoji: AVATARS[0], color: PLAYER_COLOURS[0] };
  }

  async host(settings?: Partial<Settings>): Promise<GameSession> {
    this.endSession(false);
    const fix = locator.fix;
    // Last game's rules come along, minus anything the host can no longer see or change.
    const base = simplifySettings({ ...defaultSettings(), ...(this.prefs.lastSettings || {}), ...(settings || {}) } as Settings);
    // Last game's zone comes along only if it's near where the host is now; otherwise a circle around them.
    if (fix && base.zone.kind !== 'none') {
      const here = { lat: fix.lat, lng: fix.lng };
      const sd = signedDistance(base.zone, here);
      if (base.zone.kind === 'circle' && sd > 0) base.zone = { ...base.zone, c: here };
      else if (base.zone.kind === 'poly' && sd > 2000) base.zone = { kind: 'circle', c: here, r: 400 };
    }
    base.units = this.prefs.units;
    // Taggers start out random in every new game; the host can switch to picking them.
    base.pickTaggers = false;
    const code = makeCode(() => {
      const a = new Uint32Array(1);
      crypto.getRandomValues(a);
      return a[0] / 2 ** 32;
    });
    const s = await GameSession.host({
      code,
      // A fresh id per game, so relays can't link one game to the next.
      pid: 'h' + randomId(9),
      profile: this.profileOrDefault(),
      settings: base,
      online: true,
      relays: relayOverride(),
      seasonPts: this.prefs.ranksOn ? this.seasonPoints() : undefined,
      fpub: this.fpub,
      native: inAndroidApp(),
    });
    this.attach(s);
    return s;
  }

  async resumeHost(saved: SavedHost): Promise<GameSession> {
    this.endSession(false);
    const s = await GameSession.host({ code: saved.code, pid: saved.pid, profile: this.profileOrDefault(), online: saved.online, saved, relays: relayOverride(), fpub: this.fpub, native: inAndroidApp() });
    this.attach(s);
    return s;
  }

  async join(code: string, opts: { watch?: boolean } = {}): Promise<GameSession> {
    this.endSession(false);
    const s = await GameSession.join({
      code,
      profile: this.profileOrDefault(),
      seasonPts: this.prefs.ranksOn ? this.seasonPoints() : undefined,
      relays: relayOverride(),
      watch: opts.watch,
      fpub: this.fpub,
      native: inAndroidApp(),
    });
    this.attach(s);
    return s;
  }

  savedHost(): SavedHost | null {
    const s = loadSavedHost();
    if (!s || s.room.phase === 'over' || (this.session && this.session.code === s.code)) return null;
    return s;
  }

  savedJoin(): SavedJoin | null {
    const s = LS.get<SavedJoin | null>(JOIN_SAVE_KEY, null);
    if (!s || s.removed || Date.now() - s.savedAt > 6 * 3600_000) return null;
    if (this.session && this.session.code === s.code) return null;
    return s;
  }

  forgetSaved() {
    try {
      localStorage.removeItem('tq.host');
      localStorage.removeItem(JOIN_SAVE_KEY);
    } catch {}
    this.emit();
  }

  /** Leave the current game. Hosts end it for everyone. */
  endSession(tellOthers = true) {
    const s = this.session;
    if (!s) return;
    this.unsubSession?.();
    this.unsubSession = null;
    this.session = null;
    try {
      sessionStorage.removeItem('tq.active');
    } catch {}
    if (tellOthers) {
      if (s.isHost) this.onHostEnded?.(s.code);
      s.leave();
    } else s.close();
    this.emit();
  }

  // ---------- history ----------
  private maybeRecord(s: GameSession) {
    const v = s.view;
    if (!v || v.phase !== 'over' || !v.result) return;
    const key = `${v.code}:${v.round}:${v.result.endedAt}`;
    // If the host's phone died right at the end, the backup may end the same round again a moment later.
    const again = (h: RoundRecord) => h.id === key || (h.code === v.code && h.round === v.round && Math.abs(h.endedAt - v.result!.endedAt) < 180_000);
    if (this.recorded.has(key) || this.history.some(again)) return;
    this.recorded.add(key);
    const me = v.result.standings.find((x) => x.pid === v.me);
    if (!me) return;
    const won = winnerIsMine(v, me.team, me.startTeam, me.undercover);
    const trailSrc = s.room?.player(v.me)?.trail ?? [];
    const step = Math.max(1, Math.ceil(trailSrc.length / 200));
    const rec: RoundRecord = {
      id: key,
      code: v.code,
      round: v.round,
      endedAt: v.result.endedAt,
      mode: v.settings.mode,
      team: me.team,
      startTeam: me.startTeam,
      won,
      winner: v.result.winner,
      reason: v.result.reason,
      points: me.points,
      counted: v.result.counted,
      tags: me.tags,
      survivedMs: me.survivedMs,
      distanceM: me.distanceM,
      topSpeed: me.topSpeed,
      players: v.result.standings.length,
      place: v.result.standings.findIndex((x) => x.pid === v.me) + 1,
      agent: me.undercover,
      trail: trailSrc.filter((_, i) => i % step === 0).map((p) => ({ lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) })),
      playedWith: v.players.filter((p) => p.id !== v.me).map((p) => ({ name: p.name, emoji: p.emoji, color: p.color, seasonPts: p.seasonPts })),
    };
    this.history = [rec, ...this.history].slice(0, 200);
    LS.set('tq.history', this.history);
    this.onDataChange?.();
  }

  /** Rounds from an account backup join this phone's history (no duplicates, newest first). */
  mergeHistory(recs: RoundRecord[]) {
    if (!Array.isArray(recs) || !recs.length) return;
    const have = new Set(this.history.map((h) => h.id));
    const add = recs.filter((r) => r && typeof r.id === 'string' && !have.has(r.id) && typeof r.endedAt === 'number');
    if (!add.length) return;
    this.history = [...this.history, ...add].sort((a, b) => b.endedAt - a.endedAt).slice(0, 200);
    LS.set('tq.history', this.history);
    this.emit();
  }

  /** Profile and settings from the account (signing in on this phone). */
  restoreFromAccount(profile: Profile | null | undefined, prefs: Partial<Prefs> | null | undefined) {
    if (profile?.name) {
      this.profile = { name: String(profile.name).slice(0, 24), emoji: avatarId(profile.emoji ?? ''), color: /^#[0-9a-fA-F]{6}$/.test(profile.color) ? profile.color : PLAYER_COLOURS[0] };
      LS.set('tq.profile', this.profile);
    }
    if (prefs && typeof prefs === 'object') {
      const keep: (keyof Prefs)[] = ['units', 'mapTheme', 'sound', 'vibrate', 'keepAwake', 'ranksOn', 'presets', 'lastSettings'];
      const patch: Partial<Prefs> = {};
      for (const k of keep) if (k in prefs) (patch as any)[k] = (prefs as any)[k];
      this.prefs = { ...this.prefs, ...patch };
      LS.set('tq.prefs', this.prefs);
      setFeedbackPrefs(this.prefs.sound, this.prefs.vibrate);
    }
    this.emit();
  }

  /** Attach a trail recorded on this phone to the latest round (players record their own). */
  attachTrail(id: string, trail: LatLng[]) {
    const r = this.history.find((h) => h.id === id);
    if (!r || r.trail.length) return;
    r.trail = trail;
    LS.set('tq.history', this.history);
    this.onDataChange?.();
  }
}

export function winnerIsMine(v: PlayerView, team: Team, startTeam: Team, agent?: boolean): boolean | null {
  return v.result ? wonRound(v.settings.mode, v.result.winner, { team, startTeam, undercover: agent }) : null;
}

export const app = new AppStore();

/** Re-render when the app store (or the current session) changes. */
export function useApp(): AppStore {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => app.subscribe(() => force(0)), []);
  return app;
}
