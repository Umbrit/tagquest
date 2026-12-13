// House rules. The host changes them; everyone else can read them.
import type { Settings } from '../../engine/types';
import { HEAD_STEPS, MODES, PING_STEPS, PRESETS, ROUND_STEPS, applyPreset } from '../../engine/settings';
import { Segmented, Sheet, Stepper, Toggle, fmtMins } from '../ui/kit';
import { RULES } from '../../engine/room';

const EXPOSE_STEPS = [0, 10, 20, 30, 45, 60, 90, 120];
const CATCH_STEPS = [0, 60, 90, 120, 180, 300, 600];
const SHRINK_START = [0, 2, 5, 10, 15, 20, 30, 45, 60];
const SHRINK_EVERY = [1, 2, 3, 4, 5, 7, 10, 15];
const FINAL_PCT = [20, 25, 30, 35, 40, 50, 60, 70];
const SURGE_EVERY = [1, 2, 3, 4, 5, 7, 10];
const KEEP_PCT = [45, 55, 65, 75, 85];
const TAGGERS = [0, 1, 2, 3, 4, 5, 6, 8, 10];
const AGENTS = [0, 1, 2, 3];
const QUESTS = [3, 4, 5, 6, 8, 10, 12];
const HUDDLES = [0, 1, 2, 3];
const COOLDOWN = [20, 30, 45, 60, 90, 120];
const RANGE = [10, 15, 20, 25, 35, 50];
const VOTE = [30, 45, 60, 90, 120];

const secs = (v: number) => (v === 0 ? 'Never' : v < 60 ? `${v} s` : v % 60 === 0 ? `${v / 60} min` : `${Math.floor(v / 60)} min ${v % 60} s`);

export function rulesSummary(s: Settings): string[] {
  const out = [`${fmtMins(s.roundMin)} round`, s.pingMin > 0 ? `Ping every ${fmtMins(s.pingMin)}` : 'No pings', s.headStartMin > 0 ? `${fmtMins(s.headStartMin)} head start` : 'No head start'];
  if (s.mode !== 'undercover') out.push(s.tagRule === 'confirm' ? 'Runner confirms tags' : s.tagRule === 'code' ? 'Tag codes' : 'Confirm or code');
  if (s.mode === 'surge') out.push(`Surge every ${fmtMins(s.surge.everyMin)}`);
  else if (s.zone.kind !== 'none') out.push(s.zoneBehaviour === 'shrink' ? 'Zone shrinks' : 'Fixed zone');
  if (s.drops) out.push('Quest drops');
  if (s.endgameRush && s.pingMin > 1) out.push('Endgame rush');
  return out;
}

export function RulesSheet({ settings: s, canEdit, onPatch, onClose }: { settings: Settings; canEdit: boolean; onPatch: (p: Partial<Settings>) => void; onClose: () => void }) {
  const dis = !canEdit;
  const mode = MODES.find((m) => m.id === s.mode)!;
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
      <h4>Timing</h4>
      <Stepper label="Round length" value={s.roundMin} steps={ROUND_STEPS} onChange={(v) => onPatch({ roundMin: v })} format={fmtMins} disabled={dis} />
      <Stepper label="Head start" value={s.headStartMin} steps={HEAD_STEPS} onChange={(v) => onPatch({ headStartMin: v })} format={(v) => (v ? fmtMins(v) : 'None')} disabled={dis} />
      {s.mode !== 'undercover' && (
        <>
          <Stepper label="Ping runners every" value={s.pingMin} steps={PING_STEPS} onChange={(v) => onPatch({ pingMin: v })} format={(v) => (v ? fmtMins(v) : 'Off')} disabled={dis} />
          <Toggle label="Endgame rush" sub={`Pings every minute in the last ${RULES.rushLastMin} minutes`} checked={s.endgameRush} onChange={(v) => onPatch({ endgameRush: v })} disabled={dis} />
          <h4>Teams</h4>
          <Stepper label="Taggers" value={s.taggers} steps={TAGGERS} onChange={(v) => onPatch({ taggers: v })} format={(v) => (v ? String(v) : 'Auto')} disabled={dis} />
          <h4>Tagging</h4>
          <Segmented
            value={s.tagRule}
            disabled={dis}
            onChange={(v) => onPatch({ tagRule: v })}
            options={[
              { id: 'confirm', label: 'Runner confirms' },
              { id: 'code', label: 'Tag code' },
              { id: 'both', label: 'Either' },
            ]}
          />
          <p class="muted small">
            {s.tagRule === 'confirm' && 'Tagged runners hold “I got tagged” on their own phone.'}
            {s.tagRule === 'code' && 'Every runner has a 3-digit code. Taggers type it in to make the tag count.'}
            {s.tagRule === 'both' && 'Runners can confirm, or taggers can type the runner’s 3-digit code.'}
          </p>
        </>
      )}
      <h4>Zone</h4>
      {s.mode === 'surge' ? (
        <>
          <Stepper label="Surge every" value={s.surge.everyMin} steps={SURGE_EVERY} onChange={(v) => onPatch({ surge: { ...s.surge, everyMin: v } })} format={fmtMins} disabled={dis} />
          <Stepper label="Each surge keeps" value={s.surge.keepPct} steps={KEEP_PCT} onChange={(v) => onPatch({ surge: { ...s.surge, keepPct: v } })} format={(v) => `${v}%`} disabled={dis} />
        </>
      ) : (
        <>
          <Segmented
            value={s.zoneBehaviour}
            disabled={dis || s.zone.kind === 'none'}
            onChange={(v) => onPatch({ zoneBehaviour: v })}
            options={[
              { id: 'fixed', label: 'Stays the same' },
              { id: 'shrink', label: 'Shrinks' },
            ]}
          />
          {s.zoneBehaviour === 'shrink' && s.zone.kind !== 'none' && (
            <>
              <Stepper label="First shrink after" value={s.shrink.startMin} steps={SHRINK_START} onChange={(v) => onPatch({ shrink: { ...s.shrink, startMin: v } })} format={(v) => (v ? fmtMins(v) : 'Straight away')} disabled={dis} />
              <Stepper label="Then every" value={s.shrink.everyMin} steps={SHRINK_EVERY} onChange={(v) => onPatch({ shrink: { ...s.shrink, everyMin: v } })} format={fmtMins} disabled={dis} />
              <Stepper label="Final size" value={s.shrink.finalPct} steps={FINAL_PCT} onChange={(v) => onPatch({ shrink: { ...s.shrink, finalPct: v } })} format={(v) => `${v}%`} disabled={dis} />
              <Segmented
                value={s.shrink.endSpot === 'placed' ? 'centre' : s.shrink.endSpot}
                disabled={dis}
                onChange={(v) => onPatch({ shrink: { ...s.shrink, endSpot: v } })}
                options={[
                  { id: 'centre', label: 'Ends in the middle' },
                  { id: 'random', label: 'Ends somewhere random' },
                ]}
              />
            </>
          )}
        </>
      )}
      {s.zone.kind !== 'none' && (
        <>
          <Stepper label="Outside the zone: exposed after" value={s.outExposeSec} steps={EXPOSE_STEPS} onChange={(v) => onPatch({ outExposeSec: v })} format={secs} disabled={dis} />
          <Stepper label="Outside the zone: caught after" value={s.outCatchSec} steps={CATCH_STEPS} onChange={(v) => onPatch({ outCatchSec: v })} format={secs} disabled={dis} />
        </>
      )}
      {s.mode === 'undercover' && (
        <>
          <h4>Undercover</h4>
          <Stepper label="Agents" value={s.undercover.agents} steps={AGENTS} onChange={(v) => onPatch({ undercover: { ...s.undercover, agents: v } })} format={(v) => (v ? String(v) : 'Auto')} disabled={dis} />
          <Stepper label="Quests to finish" value={s.undercover.quests} steps={QUESTS} onChange={(v) => onPatch({ undercover: { ...s.undercover, quests: v } })} format={String} disabled={dis} />
          <Stepper label="Huddles each" value={s.undercover.huddles} steps={HUDDLES} onChange={(v) => onPatch({ undercover: { ...s.undercover, huddles: v } })} format={(v) => (v ? String(v) : 'None')} disabled={dis} />
          <Stepper label="Agent tag cooldown" value={s.undercover.tagCooldownSec} steps={COOLDOWN} onChange={(v) => onPatch({ undercover: { ...s.undercover, tagCooldownSec: v } })} format={secs} disabled={dis} />
          <Stepper label="Agent tag range" value={s.undercover.tagRangeM} steps={RANGE} onChange={(v) => onPatch({ undercover: { ...s.undercover, tagRangeM: v } })} format={(v) => `${v} m`} disabled={dis} />
          <Stepper label="Voting time" value={s.undercover.voteSec} steps={VOTE} onChange={(v) => onPatch({ undercover: { ...s.undercover, voteSec: v } })} format={secs} disabled={dis} />
        </>
      )}
      <h4>Extras</h4>
      {s.mode !== 'undercover' && (
        <Toggle
          label="Quest drops"
          sub={s.zone.kind === 'none' ? 'Drops land inside the zone, so they need one.' : `Power-ups land in the zone. Stand on one for ${RULES.dropHoldSec} s to grab it.`}
          checked={s.drops && s.zone.kind !== 'none'}
          onChange={(v) => onPatch({ drops: v })}
          disabled={dis || s.zone.kind === 'none'}
        />
      )}
      <div class="field-label">Voice clips on Radio</div>
      <Segmented
        value={s.voice}
        disabled={dis}
        onChange={(v) => onPatch({ voice: v })}
        options={[
          { id: 'off', label: 'Off' },
          { id: 'taggers', label: 'Taggers' },
          { id: 'all', label: 'Everyone' },
        ]}
      />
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
    </Sheet>
  );
}
