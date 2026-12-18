// Round highlights on the Over screen: who tagged most, was hardest to catch, ran fastest and furthest.
import type { Settings, Standing } from '../engine/types';
import { formatDistance, formatSpeed } from '../engine/geo';

function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export interface Award {
  title: string;
  pid: string;
  name: string;
  emoji: string;
  color: string;
  value: string;
}

/** Round highlights (most tags, longest run or most quests, fastest, furthest), each only when someone earned it. */
export function roundAwards(standings: Standing[], mode: Settings['mode'], units: Settings['units']): Award[] {
  const ps = standings.filter((p) => p.status !== 'left');
  if (ps.length < 2) return [];
  const best = (score: (p: Standing) => number) => {
    let top: Standing | null = null;
    for (const p of ps) if (score(p) > 0 && (!top || score(p) > score(top))) top = p;
    return top;
  };
  const out: Award[] = [];
  const add = (title: string, p: Standing | null, value: (p: Standing) => string) => {
    if (p) out.push({ title, pid: p.pid, name: p.name, emoji: p.emoji, color: p.color, value: value(p) });
  };
  add(mode === 'undercover' ? 'Sharpest agent' : 'Top tagger', best((p) => p.tags), (p) => `${p.tags} tag${p.tags === 1 ? '' : 's'}`);
  // Longest run only means something when somebody got caught (otherwise every runner ties on the clock).
  if (mode !== 'undercover' && ps.some((p) => p.startTeam === 'runner' && p.caughtHow)) {
    add('Hardest to catch', best((p) => (p.startTeam === 'runner' ? p.survivedMs : 0)), (p) => `${clock(p.survivedMs)} free`);
  }
  if (mode === 'undercover') add('Quest master', best((p) => (p.undercover ? 0 : (p.questsDone ?? 0))), (p) => `${p.questsDone} quest${p.questsDone === 1 ? '' : 's'}`);
  add('Fastest', best((p) => p.topSpeed), (p) => formatSpeed(p.topSpeed, units));
  add('Furthest', best((p) => p.distanceM), (p) => formatDistance(p.distanceM, units));
  return out;
}
