// How to play, in plain words.
import { MODES } from '../../engine/settings';
import { Icon, Sheet } from '../ui/kit';
import { RULES } from '../../engine/room';

export function HowToSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="How to play" onClose={onClose} tall>
      <ol class="howto">
        <li>
          <Icon name="people" />
          <div>
            <b>Get a group together.</b> One person hosts and shares the 6-letter code. Everyone else joins on their own phone. Two players is enough; more is better.
          </div>
        </li>
        <li>
          <Icon name="zone" />
          <div>
            <b>Pick a zone.</b> The host draws the play area on the map: a park, a campus, a few streets. Leave the zone and the taggers start to see you.
          </div>
        </li>
        <li>
          <Icon name="run" />
          <div>
            <b>Runners get a head start.</b> Taggers wait at the start while runners scatter and hide. The phone counts down, so nobody has to count to ten.
          </div>
        </li>
        <li>
          <Icon name="radar" />
          <div>
            <b>Pings give runners away.</b> Every few minutes, each runner's location flashes on the taggers' maps, with how old it is. Runners get warned, so keep moving.
          </div>
        </li>
        <li>
          <Icon name="tag" />
          <div>
            <b>Tag for real.</b> Catch a runner with a touch. They hold “I got tagged”, or you type their 3-digit tag code. The phone keeps score.
          </div>
        </li>
        <li>
          <Icon name="timer" />
          <div>
            <b>Beat the clock.</b> Runners win if anyone is still free when time runs out. Taggers win by catching everyone. The zone can shrink to force a finish.
          </div>
        </li>
      </ol>
      <h4>Modes</h4>
      {MODES.map((m) => (
        <div class="mode-explain">
          <b>{m.name}.</b> {m.rules}
        </div>
      ))}
      <h4>Quest drops</h4>
      <p class="muted">Turn on quest drops and power-ups land in the zone. Stand on one for {RULES.dropHoldSec} seconds to grab it. Runners can get Ghost (skip a ping), Decoy (fake ping) or Radar (see taggers for 20 s). Taggers can get Scan (instant ping) or Sonar (distance to the nearest runner).</p>
      <h4>Radio</h4>
      <p class="muted">
        <b>Everyone</b> is typed messages that pop up on every phone, for things the whole game needs to know. Every phone is also told whenever someone is tagged. Your <b>team</b> channel is
        private: type, or join your team's voice chat and talk live, like a call. Join or leave it any time. Only the host can send a voice message to everyone.
      </p>
      <h4>Friends and replays</h4>
      <p class="muted">
        Add friends in <b>Friends</b> with your friend code, then invite them straight into your lobby: they just tap Join. After a round, <b>Watch the replay</b> to see
        everyone's routes and tags on the map, and the host can start a <b>rematch</b> in one tap. Friends who only want to watch can use a watch link.
      </p>
      <h4>Keep it safe</h4>
      <ul class="safety-list">
        <li>Keep Tag Quest open with the screen on during a round. Use Pocket mode to darken it.</li>
        <li>Never chase into roads. Look up at every crossing.</li>
        <li>Stay out of private property, building sites, railways and water.</li>
        <li>Anyone can press SOS: the round pauses and everyone sees where they are.</li>
        <li>The host can mark no-go areas (roads, car parks). Your phone buzzes if you walk into one.</li>
      </ul>
    </Sheet>
  );
}
