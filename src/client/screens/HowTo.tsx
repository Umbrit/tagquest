// How to play: the video, then short, skimmable rows all the way down.
import type { ComponentChildren } from 'preact';
import { MODES } from '../../engine/settings';
import { Icon, Sheet } from '../ui/kit';
import { POWER_INFO, RULES, RUNNER_POWERS, TAGGER_POWERS } from '../../engine/room';
import { VideoCard } from '../ui/HowToVideo';

function Row({ icon, title, badge, children }: { icon: string; title: string; badge?: ComponentChildren; children: ComponentChildren }) {
  return (
    <li>
      <Icon name={icon} />
      <div>
        <b>
          {title}
          {badge}
        </b>
        <span>{children}</span>
      </div>
    </li>
  );
}

const MODE_ICON: Record<string, string> = { classic: 'tag', infection: 'people', surge: 'zone', undercover: 'eye' };
const MODE_SHORT: Record<string, string> = {
  classic: 'Tagged runners are out. Catch everyone to win.',
  infection: 'Tagged runners become taggers.',
  surge: 'The zone jumps to a smaller spot every few minutes.',
  undercover: 'Secret agents tag up close. The crew does quests and votes them out.',
};

export function HowToSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="How to play" onClose={onClose} tall>
      <VideoCard />
      <ol class="howto">
        <Row icon="people" title="Get a group">One host shares a 6-letter code. 2+ players.</Row>
        <Row icon="zone" title="Pick a zone">The host draws the play area. Leave it and you show up.</Row>
        <Row icon="run" title="Runners hide">Taggers wait out the head start.</Row>
        <Row icon="radar" title="Pings">Runners flash on taggers' maps every few minutes.</Row>
        <Row icon="tag" title="Tag for real">Touch them, then they scan your tag QR, or type the PIN under it.</Row>
        <Row icon="timer" title="Win">Taggers: catch everyone. Runners: anyone free at time-up.</Row>
      </ol>

      <h4>Modes</h4>
      <ul class="howto">
        {MODES.map((m) => (
          <Row icon={MODE_ICON[m.id] ?? 'flag'} title={m.name}>
            {MODE_SHORT[m.id] ?? m.rules}
          </Row>
        ))}
      </ul>

      <h4>Quest drops</h4>
      <p class="howto-lead">Stand on one for {RULES.dropHoldSec} s to grab a power.</p>
      <ul class="howto">
        {[...RUNNER_POWERS, ...TAGGER_POWERS].map((id) => (
          <Row icon={id} title={POWER_INFO[id].name} badge={<em class={`howto-team ${POWER_INFO[id].team}`}>{POWER_INFO[id].team}</em>}>
            {POWER_INFO[id].desc}
          </Row>
        ))}
      </ul>

      <h4>Radio</h4>
      <ul class="howto">
        <Row icon="radio" title="Everyone">Text that pops up on every phone.</Row>
        <Row icon="mic" title="Team">Private text or live voice chat.</Row>
        <Row icon="megaphone" title="Host">Can send voice to everyone.</Row>
      </ul>

      <h4>Friends and replays</h4>
      <ul class="howto">
        <Row icon="addfriend" title="Friends">Add by friend code, invite in one tap.</Row>
        <Row icon="replay" title="Replay">Watch everyone's routes after a round.</Row>
        <Row icon="safe" title="Safe zones">Runners can't be tagged there for {RULES.safeStaySec} s, then must leave. Zones run out {RULES.safeLastsMin} min into the chase.</Row>
        <Row icon="shuffle" title="Rematch">Host restarts in one tap. Taggers swap each round and points add up.</Row>
        <Row icon="eye" title="Watch">Share a watch link with spectators.</Row>
      </ul>

      <h4>Stay safe</h4>
      <ul class="howto">
        <Row icon="pocket" title="Screen on">Keep the app open. Pocket mode darkens it.</Row>
        <Row icon="warn" title="Roads">Never chase into traffic.</Row>
        <Row icon="nogo" title="No-go">No private land, building sites, railways or water. Hosts can mark no-go areas.</Row>
        <Row icon="phone" title="SOS">Pauses the round and shows where you are.</Row>
      </ul>
    </Sheet>
  );
}
