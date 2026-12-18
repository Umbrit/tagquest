// House rules. The host changes them; everyone else can read them.
import type { Settings } from '../../engine/types';
import { HEAD_STEPS, MODES, PING_STEPS, PRESETS, ROUND_STEPS, applyPreset, autoShrink, autoSurge } from '../../engine/settings';
import { Btn, Icon, Segmented, Sheet, Stepper, Toggle, fmtMins } from '../ui/kit';
import { useState } from 'preact/hooks';
import { app, useApp } from '../state';
import { zoneCentre, zoneLabel } from '../../engine/zone';
import { formatDistance, haversine } from '../../engine/geo';
import { locator } from '../device/locator';
import { RULES } from '../../engine/room';

const AGENTS = [0, 1, 2, 3];
const MAX_PRESETS = 8;
/** A saved zone further than this from the host is somewhere else: its rules load, its map areas don't. */
const PRESET_FAR_M = 3000;

/** How far a preset's zone is from this phone, or null when either is unknown. */
function presetAway(p: Partial<Settings>): number | null {
  const fix = locator.fix;
  const c = p.zone && p.zone.kind !== 'none' ? zoneCentre(p.zone) : null;
  return fix && c ? haversine(c, { lat: fix.lat, lng: fix.lng }) : null;
}

function loadPreset(p: { name: string; settings: Partial<Settings> }, onPatch: (p: Partial<Settings>) => void) {
  const away = presetAway(p.settings);
  if (away != null && away > PRESET_FAR_M) {
    const { zone: _z, nogo: _n, safe: _s, ...rules } = p.settings;
    onPatch(rules);
    app.toast(`Loaded "${p.name}". Its zone is ${formatDistance(away, p.settings.units ?? 'metric')} away, so your zone stays.`, 'info', 4500);
    return;
  }
  onPatch(p.settings);
  app.toast(`Loaded "${p.name}"`, 'good', 1800);
}

/** The rules a saved preset keeps: everything the host sets, including the zone, no-go areas and safe zones. */
function presetOf(s: Settings): Partial<Settings> {
  const { mode, roundMin, pingMin, headStartMin, zone, zoneBehaviour, taggers, pickTaggers, drops, hostPlays, undercover, units, nogo, safe } = s;
  return { mode, roundMin, pingMin, headStartMin, zone, zoneBehaviour, taggers, pickTaggers, drops, hostPlays, undercover, units, nogo, safe };
}

function SavedPresets({ s, onPatch }: { s: Settings; onPatch: (p: Partial<Settings>) => void }) {
  useApp();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const list = app.prefs.presets ?? [];
  const save = () => {
    const n = name.trim().slice(0, 24);
    if (!n) return;
    const rest = list.filter((p) => p.name.toLowerCase() !== n.toLowerCase());
    app.setPrefs({ presets: [{ name: n, settings: presetOf(s) }, ...rest].slice(0, MAX_PRESETS) });
    app.toast(`Saved "${n}"`, 'good', 2000);
    setNaming(false);
    setName('');
  };
  return (
    <div class="saved-presets">
      <div class="field-label">Your presets</div>
      {list.length > 0 && (
        <div class="chips">
          {list.map((p) => (
            <span class="chip chip-saved">
              <button class="chip-main" onClick={() => loadPreset(p, onPatch)}>
                <b>{p.name}</b>
                <small>
                  {modeLabel(p.settings.mode)} · {fmtMins(p.settings.roundMin ?? 30)}
                  {p.settings.zone && p.settings.zone.kind !== 'none' ? ` · ${zoneLabel(p.settings.zone, p.settings.units ?? 'metric')}` : ''}
                  {(presetAway(p.settings) ?? 0) > PRESET_FAR_M ? ' · elsewhere' : ''}
                </small>
              </button>
              <button class="chip-x" aria-label={`Delete ${p.name}`} onClick={() => app.setPrefs({ presets: list.filter((x) => x !== p) })}>
                <Icon name="close" size={14} />
              </button>
            </span>
          ))}
        </div>
      )}
      {naming ? (
        <form
          class="row gap preset-name"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input value={name} maxLength={24} placeholder="e.g. Sunday park game" autoFocus onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          <Btn type="submit" icon="check" disabled={!name.trim()}>
            Save
          </Btn>
        </form>
      ) : (
        <Btn kind="ghost" icon="plus" onClick={() => setNaming(true)}>
          Save these rules
        </Btn>
      )}
    </div>
  );
}

const modeLabel = (m?: string) => MODES.find((x) => x.id === m)?.name ?? 'Classic';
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
      {canEdit && <SavedPresets s={s} onPatch={onPatch} />}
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
        Always on: the tagged runner scans the tagger's QR or types the PIN under it; pings every minute in the last {RULES.rushLastMin} minutes; outside the zone you show up live after{' '}
        {secs(s.outExposeSec)} and are caught after {secs(s.outCatchSec)}.
      </p>
    </Sheet>
  );
}
