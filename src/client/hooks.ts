// Small shared hooks and helpers for the screens.
import { useEffect, useReducer } from 'preact/hooks';
import { locator } from './device/locator';
import type { Fix, PlayerView, PublicPlayer, Team } from '../engine/types';
import type { SessionBase } from '../net/session';
import type { TeamCall } from './device/teamcall';
import { isDark } from './ui/daylight';
import type { MapTheme } from './map/style';
import { app } from './state';

export function useLocator() {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => locator.subscribe(() => force(0)), []);
  return locator;
}

export function useSession(s: SessionBase | null) {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => (s ? s.subscribe(() => force(0)) : undefined), [s]);
  return s;
}

/** Re-render when the team voice call changes. */
export function useTeamCall(call: TeamCall | null) {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => (call ? call.subscribe(() => force(0)) : undefined), [call]);
  return call;
}

export function mapTheme(fix?: Fix | null): MapTheme {
  const pref = app.prefs.mapTheme;
  if (pref === 'day' || pref === 'night') return pref;
  const f = fix ?? locator.fix;
  const lat = f?.lat ?? 52.5;
  const lng = f?.lng ?? -1.5;
  return isDark(lat, lng) ? 'night' : 'day';
}

export const TEAM_LABEL: Record<Team, string> = { runner: 'Runner', tagger: 'Tagger' };
export const TEAM_PLURAL: Record<Team, string> = { runner: 'Runners', tagger: 'Taggers' };

export function teamColour(team: Team | null | undefined, theme: MapTheme = 'night'): string {
  if (team === 'runner') return theme === 'night' ? '#19D3FF' : '#00A6E0';
  if (team === 'tagger') return '#FF4F7B';
  return '#9FB3E0';
}

export function me(v: PlayerView): PublicPlayer | undefined {
  return v.players.find((p) => p.id === v.me);
}

export function playerName(v: PlayerView, pid: string | undefined): string {
  if (!pid) return 'Someone';
  return v.players.find((p) => p.id === pid)?.name ?? 'Someone';
}

/** What this phone is doing in the round, in plain words. */
export function roleOf(v: PlayerView): { key: 'runner' | 'tagger' | 'agent' | 'crew' | 'spectator' | 'out' | 'ghost'; label: string; sub: string } {
  const y = v.you;
  const undercover = v.settings.mode === 'undercover';
  if (!y.team) {
    if (v.players.find((p) => p.id === v.me)?.spectator) return { key: 'spectator', label: 'Watching', sub: "You're watching. Everyone is live on the map." };
    if (v.me === v.hostId && !v.settings.hostPlays) return { key: 'spectator', label: 'Referee', sub: "You're refereeing this round. You can see everyone live." };
    return { key: 'spectator', label: 'Spectating', sub: 'You joined mid-round. You can see everyone live, and you play from the next round.' };
  }
  if (y.status === 'left') return { key: 'spectator', label: 'Spectating', sub: 'You left this round. You can watch until the next one.' };
  if (undercover) {
    if (y.status === 'ghost') return { key: 'ghost', label: 'Ghost', sub: "You're a ghost. Keep doing quests, but keep quiet." };
    if (y.status === 'caught') return { key: 'out', label: y.caughtHow === 'vote' ? 'Voted out' : "You're out", sub: 'You can watch the rest of the round.' };
    if (y.agent) return { key: 'agent', label: 'Undercover agent', sub: 'Tag the crew in secret. Blend in.' };
    return { key: 'crew', label: 'Crew', sub: 'Do quests. Find the agent. Vote them out.' };
  }
  if (y.status === 'caught') return { key: 'out', label: "You're out", sub: 'Watching the rest of the round live.' };
  if (y.team === 'tagger') return { key: 'tagger', label: 'Tagger', sub: v.settings.mode === 'infection' ? 'Tag runners to turn them.' : 'Find the runners and tag them.' };
  return { key: 'runner', label: 'Runner', sub: 'Stay free until the clock runs out.' };
}

export function watchLink(code: string): string {
  return `${location.origin}${location.pathname}#/watch/${code}`;
}

export function inviteLink(code: string): string {
  const base = `${location.origin}${location.pathname}`;
  return `${base}#/join/${code}`;
}
