// House rules. The host changes them; everyone else can read them.
import type { Settings } from '../../engine/types';
import { HEAD_STEPS, MODES, PING_STEPS, PRESETS, ROUND_STEPS, applyPreset, autoShrink, autoSurge } from '../../engine/settings';
import { Segmented, Sheet, Stepper, Toggle, fmtMins } from '../ui/kit';
import { RULES } from '../../engine/room';

const AGENTS = [0, 1, 2, 3];
const QUESTS = [3, 4, 5, 6, 8, 10, 12];

const secs = (v: number) => (v === 0 ? 'Never' : v < 60 ? `${v} s` : v % 60 === 0 ? `${v / 60} min` : `${Math.floor(v / 60)} min ${v % 60} s`);

export function rulesSummary(s: Settings): string[] {
  const out = [`${fmtMins(s.roundMin)} round`, s.pingMin > 0 ? `Ping every ${fmtMins(s.pingMin)}` : 'No pings', s.headStartMin > 0 ? `${fmtMins(s.headStartMin)} head start` : 'No head start'];
  if (s.mode !== 'undercover') out.push(s.pickTaggers ? 'Host picks taggers' : s.taggers ? `${s.taggers} random tagger${s.taggers === 1 ? '' : 's'}` : 'Random taggers');
  if (s.mode === 'surge') out.push(`Surge every ${fmtMins(s.surge.everyMin)}`);
  else if (s.zone.kind !== 'none') out.push(s.zoneBehaviour === 'shrink' ? 'Zone shrinks' : 'Fixed zone');
  if (s.drops) out.push('Quest drops');
  return out;
}

export function RulesSheet({ settings: s, canEdit, onPatch, onClose }: { settings: Settings; canEdit: boolean; onPatch: (p: Partial<Settings>) => void; onClose: () => void }) {
  const dis = !canEdit;
  const mode = MODES.find((m) => m.id === s.mode)!;
  // Shrink and surge timing follow the round length, so the host only sets what matters.
  const setRound = (v: number) => onPatch({ roundMin: v, shrink: autoShrink(v, s.shrink), surge: autoSurge(v) });
  return (
    <Sheet title="House rules" onClose={onClose} tall>
      {!canEdit && <p class="muted small">Only the host can change the rules.</p>}
      <div class="mode-explain">
        <b>{mode.name}.</b> {mode.rules}
      </div>
      {canEdit && (
        <div class="chips">
          {PRESETS.map((p) => (
            <button class="chip" onClick={() => onPatch(applyPreset(s, p))}>
              <b>{p.name}</b>
              <small>{p.blurb}</small>
            </button>
          ))}
        </div>
      )}
      <Stepper label="Round length" value={s.roundMin} steps={ROUND_STEPS} onChange={setRound} format={fmtMins} disabled={dis} />
      <Stepper label="Head start" value={s.headStartMin} steps={HEAD_STEPS} onChange={(v) => onPatch({ headStartMin: v })} format={(v) => (v ? fmtMins(v) : 'None')} disabled={dis} />
      {s.mode !== 'undercover' && (
        <Stepper label="Ping runners every" value={s.pingMin} steps={PING_STEPS} onChange={(v) => onPatch({ pingMin: v })} format={(v) => (v ? fmtMins(v) : 'Off')} disabled={dis} />
      )}
      {s.mode !== 'surge' && (
        <Toggle
          label="Zone shrinks"
          sub={s.zone.kind === 'none' ? 'Add a zone first.' : 'Closes in during the round, so it ends up face to face.'}
          checked={s.zoneBehaviour === 'shrink' && s.zone.kind !== 'none'}
          onChange={(v) => onPatch({ zoneBehaviour: v ? 'shrink' : 'fixed', shrink: autoShrink(s.roundMin, s.shrink) })}
          disabled={dis || s.zone.kind === 'none'}
        />
      )}
      {s.mode === 'undercover' ? (
        <>
          <Stepper label="Agents" value={s.undercover.agents} steps={AGENTS} onChange={(v) => onPatch({ undercover: { ...s.undercover, agents: v } })} format={(v) => (v ? String(v) : 'Auto')} disabled={dis} />
          <Stepper label="Quests to finish" value={s.undercover.quests} steps={QUESTS} onChange={(v) => onPatch({ undercover: { ...s.undercover, quests: v } })} format={String} disabled={dis} />
        </>
      ) : (
        <Toggle
          label="Quest drops"
          sub={s.zone.kind === 'none' ? 'Drops land inside the zone, so they need one.' : `Power-ups land in the zone. Stand on one for ${RULES.dropHoldSec} s to grab it.`}
          checked={s.drops && s.zone.kind !== 'none'}
          onChange={(v) => onPatch({ drops: v })}
          disabled={dis || s.zone.kind === 'none'}
        />
      )}
      <Toggle label="Host plays" sub="Off: the host referees and watches everyone live" checked={s.hostPlays} onChange={(v) => onPatch({ hostPlays: v })} disabled={dis} />
      <div class="field-label">Units</div>
      <Segmented
        value={s.units}
        disabled={dis}
        onChange={(v) => onPatch({ units: v })}
        options={[
          { id: 'metric', label: 'Metres & km' },
          { id: 'imperial', label: 'Yards & miles' },
        ]}
      />
      <p class="muted small rules-fixed">
        Always on: runners confirm a tag or the tagger types their 3-digit code; pings every minute in the last {RULES.rushLastMin} minutes; outside the zone you show up live after{' '}
        {secs(s.outExposeSec)} and are caught after {secs(s.outCatchSec)}.
      </p>
    </Sheet>
  );
}
