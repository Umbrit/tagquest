// The running score: everyone's points across all the rounds of this game.
import type { PlayerView } from '../../engine/types';
import { Avatar } from './kit';

export function RunningScore({ v }: { v: PlayerView }) {
  const n = v.night;
  if (!n) return null;
  return (
    <div class="card running-score">
      <div class="card-kicker">
        Running score · {n.rounds} round{n.rounds === 1 ? '' : 's'}
      </div>
      <ol class="standings">
        {n.scores.map((p) => (
          <li key={p.pid} class={p.pid === v.me ? 'me' : ''}>
            {/* Level on points = same place. */}
            <span class="rank">{n.scores.findIndex((x) => x.points === p.points) + 1}</span>
            <Avatar emoji={p.emoji} color={p.color} size={34} />
            <span class="grow">
              <b>{p.name}</b>
              <small>
                {p.wins} win{p.wins === 1 ? '' : 's'}
                {p.taggerRounds > 0 && ` · tagger ${p.taggerRounds}×`}
              </small>
            </span>
            <span class="pts">{p.points}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
