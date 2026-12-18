// Badges: what they are and how a player earns them from their round history. No UI here, so the guide for AI
// assistants (src/ai) can list them too.
import type { RoundRecord } from './state';

export interface BadgeInfo {
  id: string;
  name: string;
  desc: string;
  icon: string;
  earned: (h: RoundRecord[]) => boolean;
}

export interface Badge {
  id: string;
  name: string;
  desc: string;
  icon: string;
  got: boolean;
}

export const BADGES: BadgeInfo[] = [
  { id: 'first', name: 'First chase', desc: 'Play a round with friends', icon: 'flag', earned: (h) => h.length > 0 },
  { id: 'tag', name: 'Got one', desc: 'Make your first tag', icon: 'tag', earned: (h) => h.some((r) => r.tags > 0) },
  { id: 'survivor', name: 'Untouchable', desc: 'Survive a round as a runner', icon: 'run', earned: (h) => h.some((r) => r.startTeam === 'runner' && r.won && r.team === 'runner') },
  { id: 'sweep', name: 'Clean sweep', desc: 'Catch every runner as a tagger', icon: 'trophy', earned: (h) => h.some((r) => r.startTeam === 'tagger' && r.won && r.reason === 'sweep') },
  { id: 'hat', name: 'Hat-trick', desc: 'Make 3 tags in one round', icon: 'star', earned: (h) => h.some((r) => r.tags >= 3) },
  { id: 'immune', name: 'Immune', desc: 'Survive an Infection round', icon: 'ghost', earned: (h) => h.some((r) => r.mode === 'infection' && r.startTeam === 'runner' && r.team === 'runner' && r.won) },
  { id: 'agent', name: 'Double life', desc: 'Win as an undercover agent', icon: 'eye', earned: (h) => h.some((r) => r.mode === 'undercover' && r.agent && r.won) },
  { id: 'detective', name: 'Detective', desc: 'Vote out an agent as crew', icon: 'people', earned: (h) => h.some((r) => r.mode === 'undercover' && !r.agent && r.won && r.reason === 'votes') },
  { id: 'surge', name: 'Storm chaser', desc: 'Win a Surge round', icon: 'zone', earned: (h) => h.some((r) => r.mode === 'surge' && r.won) },
  { id: 'sprinter', name: 'Sprinter', desc: 'Hit 20 km/h in a round', icon: 'timer', earned: (h) => h.some((r) => r.topSpeed >= 5.56) },
  { id: 'marathon', name: 'Marathon', desc: 'Cover 42 km in total', icon: 'map', earned: (h) => h.reduce((s, r) => s + r.distanceM, 0) >= 42_195 },
  { id: 'regular', name: 'Regular', desc: 'Play 10 rounds', icon: 'calendar', earned: (h) => h.length >= 10 },
  { id: 'night', name: 'Night owl', desc: 'Finish a round after dark (after 8 pm)', icon: 'moon', earned: (h) => h.some((r) => new Date(r.endedAt).getHours() >= 20) },
];

export function badges(h: RoundRecord[]): Badge[] {
  return BADGES.map(({ earned, ...b }) => ({ ...b, got: earned(h) }));
}
