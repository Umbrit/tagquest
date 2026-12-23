// Round over: who won, how you did, the standings, and the shareable round card.
import { useState } from 'preact/hooks';
import type { LatLng, PlayerView, RoundResult } from '../../engine/types';
import { roundAwards } from '../awards';
import type { SessionBase } from '../../net/session';
import { describeCatch, RULES } from '../../engine/room';
import { formatDistance, formatSpeed } from '../../engine/geo';
import { modeName } from '../../engine/settings';
import { app, winnerIsMine } from '../state';
import { act } from '../ui/actions';
import { Knocks } from '../ui/Knocks';
import { Avatar, Btn, HoldButton, Icon, fmtClock } from '../ui/kit';
import { RunningScore } from '../ui/RunningScore';
import { TrailSketch } from '../ui/TrailSketch';
import { makeRoundCard } from '../ui/roundCard';
import { shareOrCopy } from '../device/feedback';
import { teamColour } from '../hooks';
import { ReplayView } from './Replay';
import { RecapSheet } from './Recap';

export function winnerText(v: PlayerView, r: RoundResult): string {
  switch (r.winner) {
    case 'runner':
      return 'Runners win!';
    case 'tagger':
      return v.settings.mode === 'infection' ? 'The infection wins!' : 'Taggers win!';
    case 'crew':
      return 'The crew wins!';
    case 'agents':
      return 'The agents win!';
    default:
      return 'Round over';
  }
}

export function reasonText(r: RoundResult): string {
  switch (r.reason) {
    case 'time':
      return "Time's up.";
    case 'sweep':
      return 'Every runner was caught.';
    case 'host':
      return 'The host ended the round.';
    case 'quests':
      return 'Every quest is done.';
    case 'votes':
      return 'Every agent was voted out.';
    case 'agents':
      return 'The agents took over.';
    case 'empty':
      return 'Not enough players left.';
    default:
      return '';
  }
}

export function Over({ s, v, trail }: { s: SessionBase; v: PlayerView; trail: LatLng[] }) {
  const r = v.result!;
  const isHost = v.hostId === v.me;
  const mine = r.standings.find((x) => x.pid === v.me);
  const won = mine ? winnerIsMine(v, mine.team, mine.startTeam, mine.undercover) : null;
  const [busy, setBusy] = useState(false);
  const [replay, setReplay] = useState(false);
  const [recap, setRecap] = useState(false);
  const [starting, setStarting] = useState(false);
  const rp = s.replay && s.replay.round === v.round ? s.replay : null;
  const undercover = v.settings.mode === 'undercover';
  const infected = v.settings.mode === 'infection' && mine?.startTeam === 'runner' && mine.team === 'tagger';
  // A runner (or crew member) who was caught still wins with the team, but shouldn't read as if they survived.
  const caughtWon = !!mine && !infected && !!mine.caughtHow && mine.startTeam === 'runner';
  const awards = roundAwards(r.standings, v.settings.mode, v.settings.units);
  const winTeam = r.winner === 'runner' || r.winner === 'crew' ? 'runner' : r.winner === 'tagger' || r.winner === 'agents' ? 'tagger' : null;

  const share = async () => {
    if (!mine) return;
    setBusy(true);
    try {
      const team = undercover ? (mine.undercover ? 'agent' : 'crew') : mine.startTeam;
      const survived = mine.startTeam === 'runner' && (mine.status === 'free' || (v.settings.mode === 'infection' && mine.team === 'runner'));
      const headline =
        won === true
          ? team === 'tagger'
            ? `${mine.tags} TAG${mine.tags === 1 ? '' : 'S'}`
            : team === 'agent'
              ? 'UNDETECTED'
              : survived || team === 'crew'
                ? `SURVIVED`
                : 'WE WON'
          : team === 'runner'
            ? `CAUGHT AT ${fmtClock(mine.survivedMs)}`
            : won === false
              ? 'NEXT TIME'
              : 'ROUND DONE';
      const blob = await makeRoundCard({
        headline,
        sub: winnerText(v, r),
        mode: v.settings.mode,
        team,
        won,
        survivedMs: mine.survivedMs,
        tags: mine.tags,
        distanceM: mine.distanceM,
        topSpeed: mine.topSpeed,
        points: mine.points,
        players: r.standings.length,
        trail,
        units: v.settings.units,
        date: r.endedAt,
        name: mine.name,
        avatar: mine.emoji,
        color: mine.color,
      });
      if (!blob) throw new Error('no canvas');
      const file = new File([blob], 'tag-quest-round.png', { type: 'image/png' });
      const res = await shareOrCopy({ files: [file], title: 'Tag Quest', text: `${winnerText(v, r)} My Tag Quest round.` });
      if (res !== 'shared') {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'tag-quest-round.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        app.toast('Round card saved', 'good', 2000);
      }
    } catch {
      app.toast("Couldn't make the round card on this phone.", 'bad');
    }
    setBusy(false);
  };

  return (
    <div class={`screen over win-${winTeam ?? 'none'}`}>
      <div class="over-hero">
        <div class="over-kicker">
          Round {v.round} · {modeName(v.settings.mode)}
        </div>
        <h1 class="over-title">{winnerText(v, r)}</h1>
        <p class="over-reason">{reasonText(r)}</p>
        {won != null && <div class={`over-you ${won ? 'won' : 'lost'}`}>{won ? (infected ? 'Infected · you won' : caughtWon ? 'Caught · your team won' : 'You won') : 'You lost'}</div>}
      </div>

      <Knocks s={s} v={v} />
      {mine && (
        <div class="card my-round">
          <TrailSketch pts={trail} color={teamColour(mine.startTeam)} w={88} h={88} />
          <div class="my-stats">
            {mine.startTeam === 'runner' && !mine.undercover && (
              <div>
                <small>{mine.caughtHow && !infected ? 'Caught at' : 'Survived'}</small>
                <b>{fmtClock(mine.survivedMs)}</b>
              </div>
            )}
            {undercover && !mine.undercover ? (
              <div>
                <small>Quests</small>
                <b>{mine.questsDone ?? 0}</b>
              </div>
            ) : (
              <div>
                <small>Tags</small>
                <b>{mine.tags}</b>
              </div>
            )}
            <div>
              <small>Distance</small>
              <b>{formatDistance(mine.distanceM, v.settings.units)}</b>
            </div>
            <div>
              <small>Top speed</small>
              <b>{formatSpeed(mine.topSpeed, v.settings.units)}</b>
            </div>
            <div>
              <small>Points</small>
              <b class="pts">+{mine.points}</b>
            </div>
          </div>
        </div>
      )}
      {!r.counted && <p class="muted small center">Didn’t count for the leaderboards: rounds need {RULES.seasonMinHuntMin}+ min of chase.</p>}

      {awards.length > 0 && (
        <div class="card awards">
          <div class="card-kicker">Highlights</div>
          <div class="award-grid">
            {awards.map((a) => (
              <div class={`award${a.pid === v.me ? ' me' : ''}`}>
                <Avatar emoji={a.emoji} color={a.color} size={30} />
                <span>
                  <small>{a.title}</small>
                  <b>{a.name}</b>
                  <em>{a.value}</em>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div class="card">
        <div class="card-kicker">Standings</div>
        <ol class="standings">
          {r.standings.map((p, i) => (
            <li class={p.pid === v.me ? 'me' : ''}>
              <span class="rank">{i + 1}</span>
              <Avatar emoji={p.emoji} color={p.color} size={34} />
              <span class="grow">
                <b>{p.name}</b>
                <small>
                  {undercover ? (p.undercover ? 'Agent' : 'Crew') : p.startTeam === 'tagger' ? 'Tagger' : p.team === 'tagger' ? 'Runner → infected' : 'Runner'}
                  {p.caughtHow ? ` · ${describeCatch(p.caughtHow)} at ${fmtClock(p.survivedMs)}` : p.status === 'left' ? ' · left the game' : p.startTeam === 'runner' && p.status === 'free' ? ' · survived' : ''}
                  {p.tags ? ` · ${p.tags} tag${p.tags === 1 ? '' : 's'}` : ''}
                </small>
              </span>
              <span class="pts">+{p.points}</span>
            </li>
          ))}
        </ol>
      </div>

      {/* After one round it would only repeat the standings. */}
      {(v.night?.rounds ?? 0) > 1 && <RunningScore v={v} />}

      <div class="over-actions">
        {isHost && s.status.state !== 'closed' && (
          <Btn
            icon="replay"
            big
            block
            disabled={starting}
            onClick={async () => {
              setStarting(true);
              const r = await act(s, { t: 'rematch' }, false);
              setStarting(false);
              if (r.ok) {
                const away = v.players.filter((p) => !p.connected && !p.spectator && p.status !== 'left' && (p.id !== v.hostId || v.settings.hostPlays)).map((p) => p.name);
                app.toast(away.length ? `Rematch! ${away.join(', ')} ${away.length === 1 ? "isn't" : "aren't"} connected and will watch.` : undercover ? 'Rematch! Same players, same rules.' : 'Rematch! Taggers swapped, same rules.', 'good', 3500);
              }
            }}
          >
            {starting ? 'Starting…' : 'Rematch now'}
          </Btn>
        )}
        <Btn kind={isHost ? 'ghost' : 'primary'} icon="map" big block disabled={!rp} onClick={() => setReplay(true)}>
          {rp ? 'Watch the replay' : 'Loading the replay…'}
        </Btn>
        <Btn kind="ghost" icon="film" big block disabled={!rp} onClick={() => setRecap(true)}>
          Make a recap video
        </Btn>
        {mine && (
          <Btn kind="ghost" icon="share" big block disabled={busy} onClick={share}>
            {busy ? 'Making your card…' : 'Share round card'}
          </Btn>
        )}
        {s.status.state === 'closed' ? (
          <>
            <div class="waiting">{s.status.detail ?? 'The host ended this game.'} Thanks for playing!</div>
            <Btn kind="ghost" big block icon="back" onClick={() => app.endSession(false)}>
              Back to home
            </Btn>
          </>
        ) : isHost ? (
          <Btn kind="ghost" big block icon="play" onClick={() => void act(s, { t: 'lobby' }, false)}>
            Back to lobby to change things
          </Btn>
        ) : (
          <div class="waiting">
            <span class="pulse-dot" /> Waiting for the host to set up the next round…
          </div>
        )}
        {s.status.state !== 'closed' && (
          <HoldButton kind="quiet" icon="back" ms={600} onHold={() => app.endSession(true)}>
            {isHost ? 'Hold to end the game' : 'Hold to leave'}
          </HoldButton>
        )}
      </div>
      {replay && rp && <ReplayView replay={rp} nogo={v.settings.nogo} onClose={() => setReplay(false)} />}
      {recap && rp && (
        <RecapSheet
          input={{
            replay: rp,
            title: winnerText(v, r),
            reason: reasonText(r),
            winTeam,
            top: [...r.standings]
              .filter((p) => p.status !== 'left')
              .sort((a, b) => b.points - a.points)
              .slice(0, 3)
              .map((p) => ({ name: p.name, emoji: p.emoji, color: p.color, points: p.points, team: p.startTeam === 'tagger' || p.undercover ? ('tagger' as const) : ('runner' as const) })),
          }}
          onClose={() => setRecap(false)}
        />
      )}
    </div>
  );
}
