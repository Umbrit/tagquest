// Undercover huddle: everyone meets up, talks it over and votes someone out (or skips).
import type { PlayerView } from '../../engine/types';
import type { SessionBase } from '../../net/session';
import { act } from '../ui/actions';
import { Avatar, Btn, Icon, fmtClock, useTicker } from '../ui/kit';
import { playerName } from '../hooks';

export function HuddleOverlay({ s, v }: { s: SessionBase; v: PlayerView }) {
  useTicker(500);
  const h = v.huddle!;
  const now = s.refNow();
  const canVote = v.you.status === 'free' && !!v.you.team && !h.result;
  const alive = v.players.filter((p) => p.status === 'free' && p.team);
  const left = Math.max(0, h.endsAt - now);

  if (h.result) {
    const ej = h.result.ejected ? v.players.find((p) => p.id === h.result!.ejected) : null;
    return (
      <div class="huddle">
        <div class="huddle-card">
          <div class="huddle-kicker">Huddle result</div>
          {ej ? (
            <>
              <Avatar emoji={ej.emoji} color={ej.color} size={72} />
              <h2>{ej.name} was voted out</h2>
              <p class={h.result.wasAgent ? 'good big' : 'bad big'}>{h.result.wasAgent ? 'They WERE undercover!' : 'They were NOT undercover.'}</p>
            </>
          ) : (
            <h2>Nobody was voted out</h2>
          )}
          <div class="tally">
            {Object.entries(h.result.tally)
              .sort((a, b) => b[1] - a[1])
              .map(([pid, n]) => (
                <span class="pill">
                  {pid === 'skip' ? 'Skip' : playerName(v, pid)}: {n}
                </span>
              ))}
          </div>
          {h.resumeAt && <p class="muted">{h.result.final ? 'Results' : 'Back to it'} in {fmtClock(h.resumeAt - now)}</p>}
        </div>
      </div>
    );
  }

  return (
    <div class="huddle">
      <div class="huddle-card">
        <div class="huddle-kicker">
          <Icon name="people" size={16} /> Huddle called by {playerName(v, h.calledBy)}
        </div>
        <h2>Who is undercover?</h2>
        <p class="muted">The round is paused. Talk it over, then vote. {fmtClock(left)} left.</p>
        <ul class="vote-list">
          {alive
            .filter((p) => p.id !== v.me)
            .map((p) => (
              <li>
                <button class={`vote ${h.myVote === p.id ? 'on' : ''}`} disabled={!canVote} onClick={() => void act(s, { t: 'vote', target: p.id }, false)}>
                  <Avatar emoji={p.emoji} color={p.color} size={36} />
                  <span class="grow">{p.name}</span>
                  {h.voted.includes(p.id) && <span class="pill">voted</span>}
                  {h.myVote === p.id && <Icon name="check" />}
                </button>
              </li>
            ))}
        </ul>
        <Btn kind={h.myVote === 'skip' ? 'primary' : 'ghost'} block disabled={!canVote} onClick={() => void act(s, { t: 'vote', target: 'skip' }, false)}>
          Skip vote
        </Btn>
        <p class="muted small">
          {h.voted.length}/{alive.length} voted{!canVote && !h.result ? ' · you can watch but not vote' : ''}
        </p>
      </div>
    </div>
  );
}
