// The big "you are…" card at the start of each round.
import { useEffect } from 'preact/hooks';
import type { PlayerView } from '../../engine/types';
import { modeName } from '../../engine/settings';
import { Icon } from '../ui/kit';
import { minutes } from '../../engine/room';
import { roleOf } from '../hooks';
import { cue } from '../device/feedback';

export function RoleReveal({ v, onDone }: { v: PlayerView; onDone: () => void }) {
  const role = roleOf(v);
  useEffect(() => {
    cue('start');
    const t = setTimeout(onDone, 6500);
    return () => clearTimeout(t);
  }, []);
  const head = v.settings.headStartMin;
  let tip = '';
  if (role.key === 'runner') tip = head > 0 ? `Run and hide! Taggers are held for ${minutes(head)}.` : 'No head start. Run!';
  else if (role.key === 'tagger') tip = head > 0 ? `Wait here for ${minutes(head)} while the runners hide. No peeking.` : 'No head start. Go hunt!';
  else if (role.key === 'agent') {
    const mates = v.players.filter((p) => p.agent && p.id !== v.me).map((p) => p.name);
    tip = 'Nobody else knows. Tag crew members when nobody is watching.' + (mates.length ? ` Your fellow agent${mates.length === 1 ? '' : 's'}: ${mates.join(', ')}.` : '');
  }
  else if (role.key === 'crew') tip = `Finish ${v.settings.undercover.quests} quests together, or vote the agent out.`;
  else tip = role.sub;
  const icon = role.key === 'tagger' || role.key === 'agent' ? 'tag' : role.key === 'runner' || role.key === 'crew' ? 'run' : 'eye';
  return (
    <div class={`reveal reveal-${role.key}`} onClick={onDone} role="dialog" aria-label={`You are ${role.label}`}>
      <div class="reveal-card">
        <div class="reveal-mode">
          Round {v.round} · {modeName(v.settings.mode)}
        </div>
        <div class="reveal-icon">
          <Icon name={icon} size={56} />
        </div>
        <div class="reveal-you">You are</div>
        <div class="reveal-role">{role.label}</div>
        <p class="reveal-tip">{tip}</p>
        <div class="reveal-tap">Tap to start</div>
      </div>
    </div>
  );
}
