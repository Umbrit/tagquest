// One game mode, explained: opened from the mode tiles on Home. Info only; the host picks the mode in the lobby.
import type { Mode } from '../../engine/types';
import { MODES } from '../../engine/settings';
import { Icon, Sheet } from '../ui/kit';

type Row = { icon: string; label: string; text: string };

const INFO: Record<Mode, Row[]> = {
  classic: [
    { icon: 'people', label: 'Teams', text: 'Taggers against runners. The host picks the taggers, or leaves it random.' },
    { icon: 'radar', label: 'Pings', text: "Every few minutes each runner's spot flashes on the taggers' maps." },
    { icon: 'tag', label: 'Tagged', text: "You're out, and watch the rest of the round live." },
    { icon: 'trophy', label: 'Winning', text: 'Runners win if anyone is still free when time runs out. Taggers win by catching everyone.' },
    { icon: 'user', label: 'Players', text: '2 or more.' },
  ],
  infection: [
    { icon: 'people', label: 'Teams', text: 'Starts like Classic: a few taggers, everyone else runs.' },
    { icon: 'tag', label: 'Tagged', text: 'You switch sides and start tagging. The hunt grows with every catch.' },
    { icon: 'trophy', label: 'Winning', text: 'The last runners standing win when time runs out. Taggers win if nobody is left.' },
    { icon: 'user', label: 'Players', text: '2 or more. Best with a big group.' },
  ],
  surge: [
    { icon: 'people', label: 'Teams', text: 'Taggers against runners, with pings, like Classic.' },
    { icon: 'zone', label: 'The surge', text: 'Every few minutes the zone jumps to a smaller spot inside it. The next spot shows on the map before it moves.' },
    { icon: 'warn', label: 'Outside', text: 'Get caught outside the zone and the taggers start to see you.' },
    { icon: 'trophy', label: 'Winning', text: 'Same as Classic: survive the clock, or catch everyone.' },
    { icon: 'map', label: 'Needs', text: 'A zone, and 2 or more players.' },
  ],
  undercover: [
    { icon: 'eye', label: 'Teams', text: 'Everyone looks like a runner. A few are secret agents: about 1 in 5, or as many as the host sets.' },
    { icon: 'tag', label: 'Agents', text: 'Tag the crew in secret from up to 25 m away. No pings give anyone away.' },
    { icon: 'flag', label: 'The crew', text: 'Finish quests at spots on the map, call a huddle, and vote out who you suspect.' },
    { icon: 'trophy', label: 'Winning', text: 'The crew win by finishing every quest or voting out every agent. Agents win if they match the crew, or the clock runs out.' },
    { icon: 'map', label: 'Needs', text: 'A zone, and 3 or more players.' },
  ],
};

export function ModeInfoSheet({ mode, onClose }: { mode: Mode; onClose: () => void }) {
  const m = MODES.find((x) => x.id === mode)!;
  return (
    <Sheet title={m.name} onClose={onClose} class={`mode-sheet ms-${m.id}`}>
      <p class="mode-sheet-tag">{m.tagline}</p>
      <ul class="howto mode-facts">
        {INFO[mode].map((r) => (
          <li>
            <Icon name={r.icon} />
            <div>
              <b>{r.label}</b>
              <span>{r.text}</span>
            </div>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
