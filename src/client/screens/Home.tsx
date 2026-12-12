// Home: play (host, join), ranks (season and badges) and you (profile, history, settings).
import { useEffect, useState } from 'preact/hooks';
import { MODES, modeName } from '../../engine/settings';
import { formatCode, isValidCode, normaliseCode } from '../../engine/words';
import { formatDistance, formatSpeed } from '../../engine/geo';
import { app, seasonEnds, seasonKey, useApp, type RoundRecord } from '../state';
import { unlockAudio } from '../device/feedback';
import { relayOverride, setRelayOverride, APP_VERSION } from '../config';
import { Avatar, BannerLogo, Btn, HoldButton, Icon, Segmented, Sheet, Toggle, fmtClock } from '../ui/kit';
import { ProfileEditor, profileValid } from '../ui/ProfileEditor';
import { TrailSketch } from '../ui/TrailSketch';
import { HowToSheet } from './HowTo';
import { AndroidAppLink, AndroidAppSettings, AppUpdateBanner, GetAndroidApp } from '../ui/AndroidApp';
import { inAndroidApp } from '../device/native';

type Tab = 'play' | 'ranks' | 'you';

export function Home() {
  useApp();
  const [tab, setTab] = useState<Tab>('play');
  return (
    <div class="screen home">
      <div class="home-scroll">
        {tab === 'play' && <PlayTab />}
        {tab === 'ranks' && <RanksTab />}
        {tab === 'you' && <YouTab />}
      </div>
      <nav class="tabbar">
        {(
          [
            ['play', 'play', 'Play'],
            ['ranks', 'trophy', 'Ranks'],
            ['you', 'user', 'You'],
          ] as [Tab, string, string][]
        ).map(([id, icon, label]) => (
          <button class={`tab ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)} aria-current={tab === id}>
            <Icon name={icon} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

// ---------------- Play ----------------
function PlayTab() {
  const [code, setCode] = useState(app.pendingJoin ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'howto' | 'plan'>(null);
  const savedHost = app.savedHost();
  const savedJoin = app.savedJoin();
  const p = app.profile!;

  const host = async () => {
    unlockAudio();
    setBusy('host');
    try {
      await app.host();
    } catch (e) {
      app.toast("Couldn't start a game. Check your connection.", 'bad');
    }
    setBusy(null);
  };
  const join = async (c = code) => {
    unlockAudio();
    const n = normaliseCode(c);
    if (!isValidCode(n)) {
      app.toast('Codes are 6 letters and numbers, like K7Q 2MX.', 'bad');
      return;
    }
    setBusy('join');
    app.pendingJoin = null;
    try {
      await app.join(n);
    } catch {
      app.toast("Couldn't join. Check your connection.", 'bad');
    }
    setBusy(null);
  };

  return (
    <div class="tab-page">
      <header class="home-head">
        <h1 class="home-logo">
          <BannerLogo width={214} />
        </h1>
        <Avatar emoji={p.emoji} color={p.color} size={42} />
      </header>
      <p class="tagline">Real-world tag, refereed by your phone.</p>
      <AppUpdateBanner />

      {savedHost && (
        <div class="resume">
          <div>
            <b>Your game {formatCode(savedHost.code)} is still open</b>
            <small>{savedHost.room.phase === 'lobby' ? 'In the lobby' : 'Round in progress'}</small>
          </div>
          <div class="row gap-s">
            <Btn onClick={() => void app.resumeHost(savedHost)}>Resume</Btn>
            <button class="icon-btn" aria-label="Forget" onClick={() => app.forgetSaved()}>
              <Icon name="close" />
            </button>
          </div>
        </div>
      )}
      {!savedHost && savedJoin && (
        <div class="resume">
          <div>
            <b>Rejoin {formatCode(savedJoin.code)}?</b>
            <small>You were in this game a moment ago</small>
          </div>
          <div class="row gap-s">
            <Btn onClick={() => void join(savedJoin.code)}>Rejoin</Btn>
            <button class="icon-btn" aria-label="Forget" onClick={() => app.forgetSaved()}>
              <Icon name="close" />
            </button>
          </div>
        </div>
      )}

      <div class="play-actions">
        <Btn big block icon="flag" onClick={host} disabled={!!busy}>
          {busy === 'host' ? 'Setting up…' : 'Host a game'}
        </Btn>
        <form
          class="join-box"
          onSubmit={(e) => {
            e.preventDefault();
            void join();
          }}
        >
          <input
            class="code-input"
            value={formatCode(normaliseCode(code))}
            placeholder="ENTER CODE"
            aria-label="Game code"
            autoCapitalize="characters"
            autoComplete="off"
            spellcheck={false}
            inputMode="text"
            maxLength={7}
            onInput={(e) => setCode(normaliseCode((e.target as HTMLInputElement).value))}
          />
          <Btn type="submit" kind="light" icon="enter" disabled={!!busy || normaliseCode(code).length < 6}>
            {busy === 'join' ? '…' : 'Join'}
          </Btn>
        </form>
      </div>

      <GetAndroidApp />

      <div class="home-grid">
        <button class="tile" onClick={() => setSheet('howto')}>
          <Icon name="info" />
          <b>How to play</b>
          <small>Rules in 60 seconds</small>
        </button>
        <button class="tile" onClick={() => setSheet('plan')}>
          <Icon name="calendar" />
          <b>Plan a game</b>
          <small>Send a calendar invite</small>
        </button>
      </div>

      <div class="modes-strip">
        {MODES.map((m) => (
          <div class={`mode-mini mm-${m.id}`}>
            <b>{m.name}</b>
            <small>{m.tagline}</small>
          </div>
        ))}
      </div>

      <p class="muted small center safety-foot">
        <Icon name="warn" size={14} /> Play in public places. Never chase into roads.
      </p>

      {sheet === 'howto' && <HowToSheet onClose={() => setSheet(null)} />}
      {sheet === 'plan' && <PlanSheet onClose={() => setSheet(null)} />}
    </div>
  );
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function PlanSheet({ onClose }: { onClose: () => void }) {
  const d = new Date(Date.now() + 24 * 3600_000);
  d.setHours(15, 0, 0, 0);
  const [when, setWhen] = useState(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
  const [where, setWhere] = useState('');
  const [mins, setMins] = useState(90);
  const make = async () => {
    const start = new Date(when);
    if (isNaN(start.getTime())) return app.toast('Pick a date and time', 'bad');
    const end = new Date(start.getTime() + mins * 60_000);
    const f = (x: Date) => `${x.getUTCFullYear()}${pad(x.getUTCMonth() + 1)}${pad(x.getUTCDate())}T${pad(x.getUTCHours())}${pad(x.getUTCMinutes())}00Z`;
    const place = where.trim().replace(/[\r\n,;]/g, ' ').slice(0, 80);
    const link = `${location.origin}${location.pathname}`;
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Tag Quest//Plan a game//EN',
      'BEGIN:VEVENT',
      `UID:${Date.now()}-${Math.random().toString(36).slice(2)}@tagquest`,
      `DTSTAMP:${f(new Date())}`,
      `DTSTART:${f(start)}`,
      `DTEND:${f(end)}`,
      'SUMMARY:Tag Quest',
      place ? `LOCATION:${place}` : '',
      `DESCRIPTION:Real-world tag. Open Tag Quest when you arrive and join the host's code: ${link}`,
      'BEGIN:VALARM',
      'TRIGGER:-PT30M',
      'ACTION:DISPLAY',
      'DESCRIPTION:Tag Quest in 30 minutes',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ]
      .filter(Boolean)
      .join('\r\n');
    const file = new File([ics], 'tag-quest.ics', { type: 'text/calendar' });
    const text = `Tag Quest ${start.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${place ? ` at ${place}` : ''}. Bring a charged phone! ${link}`;
    try {
      if (navigator.share && (navigator as any).canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Tag Quest', text });
        return;
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tag-quest.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    try {
      await navigator.clipboard.writeText(text);
      app.toast('Invite saved and message copied', 'good');
    } catch {
      app.toast('Invite saved', 'good');
    }
  };
  return (
    <Sheet title="Plan a game" onClose={onClose}>
      <label class="field">
        <span class="field-label">When</span>
        <input type="datetime-local" value={when} onInput={(e) => setWhen((e.target as HTMLInputElement).value)} />
      </label>
      <label class="field">
        <span class="field-label">Where to meet</span>
        <input value={where} maxLength={80} placeholder="e.g. the bandstand, Victoria Park" onInput={(e) => setWhere((e.target as HTMLInputElement).value)} />
      </label>
      <div class="field-label">How long</div>
      <Segmented<string>
        value={String(mins)}
        onChange={(v) => setMins(+v)}
        options={[
          { id: '60', label: '1 h' },
          { id: '90', label: '1.5 h' },
          { id: '120', label: '2 h' },
          { id: '180', label: '3 h' },
        ]}
      />
      <Btn big block icon="calendar" onClick={make}>
        Send the invite
      </Btn>
      <p class="muted small">Makes a calendar file with a 30-minute reminder. The meeting place is only in the invite.</p>
    </Sheet>
  );
}

// ---------------- Ranks ----------------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

interface Badge {
  id: string;
  name: string;
  desc: string;
  icon: string;
  got: boolean;
}

export function badges(h: RoundRecord[]): Badge[] {
  const real = h;
  const total = real.reduce((s, r) => s + r.distanceM, 0);
  return [
    { id: 'first', name: 'First chase', desc: 'Play a round with friends', icon: 'flag', got: real.length > 0 },
    { id: 'tag', name: 'Got one', desc: 'Make your first tag', icon: 'tag', got: real.some((r) => r.tags > 0) },
    { id: 'survivor', name: 'Untouchable', desc: 'Survive a round as a runner', icon: 'run', got: real.some((r) => r.startTeam === 'runner' && r.won && r.team === 'runner') },
    { id: 'sweep', name: 'Clean sweep', desc: 'Catch every runner as a tagger', icon: 'trophy', got: real.some((r) => r.startTeam === 'tagger' && r.won && r.reason === 'sweep') },
    { id: 'hat', name: 'Hat-trick', desc: 'Make 3 tags in one round', icon: 'star', got: real.some((r) => r.tags >= 3) },
    { id: 'immune', name: 'Immune', desc: 'Survive an Infection round', icon: 'ghost', got: real.some((r) => r.mode === 'infection' && r.startTeam === 'runner' && r.team === 'runner' && r.won) },
    { id: 'agent', name: 'Double life', desc: 'Win as an undercover agent', icon: 'eye', got: real.some((r) => r.mode === 'undercover' && r.agent && r.won) },
    { id: 'detective', name: 'Detective', desc: 'Vote out an agent as crew', icon: 'people', got: real.some((r) => r.mode === 'undercover' && !r.agent && r.won && r.reason === 'votes') },
    { id: 'surge', name: 'Storm chaser', desc: 'Win a Surge round', icon: 'zone', got: real.some((r) => r.mode === 'surge' && r.won) },
    { id: 'sprinter', name: 'Sprinter', desc: 'Hit 20 km/h in a round', icon: 'timer', got: real.some((r) => r.topSpeed >= 5.56) },
    { id: 'marathon', name: 'Marathon', desc: 'Cover 42 km in total', icon: 'map', got: total >= 42_195 },
    { id: 'regular', name: 'Regular', desc: 'Play 10 rounds', icon: 'calendar', got: real.length >= 10 },
    { id: 'night', name: 'Night owl', desc: 'Finish a round after dark (after 8 pm)', icon: 'moon', got: real.some((r) => new Date(r.endedAt).getHours() >= 20) },
  ];
}

function RanksTab() {
  const key = seasonKey();
  const [y, m] = key.split('-').map(Number);
  const pts = app.seasonPoints();
  const rounds = app.seasonRounds();
  const daysLeft = Math.max(0, Math.ceil((seasonEnds() - Date.now()) / 86_400_000));
  const p = app.profile!;
  // People you've played with this season, with the points they brought to the game.
  const board = new Map<string, { name: string; emoji: string; color: string; pts: number; me?: boolean }>();
  for (const r of app.history.filter((r) => seasonKey(r.endedAt) === key)) {
    for (const f of r.playedWith) {
      const k = `${f.name}|${f.emoji}`;
      const prev = board.get(k);
      if (!prev || (f.seasonPts ?? 0) > prev.pts) board.set(k, { name: f.name, emoji: f.emoji, color: f.color, pts: f.seasonPts ?? 0 });
    }
  }
  const rows = [...board.values(), { name: p.name, emoji: p.emoji, color: p.color, pts, me: true }].sort((a, b) => b.pts - a.pts);
  const bs = badges(app.history);

  return (
    <div class="tab-page">
      <h2 class="page-title">Ranks</h2>
      <div class="season-card">
        <div class="card-kicker">
          Season · {MONTHS[m - 1]} {y}
        </div>
        <div class="season-pts">
          {pts}
          <small> pts</small>
        </div>
        <div class="muted small">
          {rounds.length} round{rounds.length === 1 ? '' : 's'} counted · {daysLeft} day{daysLeft === 1 ? '' : 's'} left
        </div>
      </div>

      <div class="card">
        <div class="card-kicker">Your crew this season</div>
        {!app.prefs.ranksOn && <p class="muted small">Your points are hidden from others (change this in You → Settings).</p>}
        <ol class="standings">
          {rows.map((r, i) => (
            <li class={r.me ? 'me' : ''}>
              <span class="rank">{i + 1}</span>
              <Avatar emoji={r.emoji} color={r.color} size={32} />
              <span class="grow">
                <b>{r.name}</b>
                {r.me && <small>you</small>}
              </span>
              <span class="pts">{r.pts}</span>
            </li>
          ))}
        </ol>
        <p class="muted small">Built on your phone from games you play. Friends' points travel with them when they join a game. No locations are ever kept.</p>
      </div>

      <div class="card">
        <div class="card-kicker">How points work</div>
        <ul class="points-list">
          <li>Runners: +2 for every 5 minutes free (up to 12), +8 for surviving to the end.</li>
          <li>Taggers: +3 per tag, +8 for catching everyone.</li>
          <li>Undercover: crew +2 per quest and +6 for a win; agents +4 per tag and +8 for a win.</li>
          <li>Quest drops: +1 each. Tiny games (fewer than 2 players or under 3 minutes) don't count.</li>
        </ul>
      </div>

      <div class="card">
        <div class="card-kicker">
          Badges · {bs.filter((b) => b.got).length}/{bs.length}
        </div>
        <div class="badges">
          {bs.map((b) => (
            <div class={`badge-tile ${b.got ? 'got' : ''}`} title={b.desc}>
              <span class="badge-ic">
                <Icon name={b.icon} size={22} />
              </span>
              <b>{b.name}</b>
              <small>{b.desc}</small>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------- You ----------------
function YouTab() {
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState(app.profile!);
  const [relays, setRelays] = useState((relayOverride() ?? []).join(', '));
  const [detail, setDetail] = useState<RoundRecord | null>(null);
  const pr = app.prefs;
  const h = app.history;
  const totals = {
    rounds: h.length,
    wins: h.filter((r) => r.won).length,
    tags: h.reduce((s, r) => s + r.tags, 0),
    dist: h.reduce((s, r) => s + r.distanceM, 0),
    surv: h.reduce((s, r) => s + r.survivedMs, 0),
    top: h.reduce((s, r) => Math.max(s, r.topSpeed), 0),
  };
  useEffect(() => setDraft(app.profile!), [edit]);
  const p = app.profile!;

  return (
    <div class="tab-page">
      <div class="you-head">
        <Avatar emoji={p.emoji} color={p.color} size={64} />
        <div class="grow">
          <h2>{p.name}</h2>
          <small class="muted">
            {totals.rounds} {totals.rounds === 1 ? 'round' : 'rounds'} · {totals.wins} {totals.wins === 1 ? 'win' : 'wins'}
          </small>
        </div>
        <Btn kind="ghost" icon="edit" onClick={() => setEdit(true)}>
          Edit
        </Btn>
      </div>

      <div class="stat-grid">
        <div>
          <small>Tags</small>
          <b>{totals.tags}</b>
        </div>
        <div>
          <small>Distance</small>
          <b>{formatDistance(totals.dist, pr.units)}</b>
        </div>
        <div>
          <small>Time free</small>
          <b>{fmtClock(totals.surv)}</b>
        </div>
        <div>
          <small>Top speed</small>
          <b>{formatSpeed(totals.top, pr.units)}</b>
        </div>
      </div>

      <div class="card">
        <div class="card-kicker">Recent rounds</div>
        {!app.history.length && <p class="muted small">Your rounds show up here, with the route you ran. They stay on this phone.</p>}
        <ul class="history">
          {app.history.slice(0, 30).map((r) => (
            <li>
              <button class="hist-row" onClick={() => setDetail(r)}>
                <TrailSketch pts={r.trail} color={r.startTeam === 'tagger' || r.agent ? '#FF4F7B' : '#19D3FF'} w={52} h={52} />
                <span class="grow">
                  <b>
                    {modeName(r.mode)} · {r.agent ? 'Agent' : r.startTeam === 'tagger' ? 'Tagger' : 'Runner'}
                  </b>
                  <small>
                    {new Date(r.endedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · {r.players} players
                  </small>
                </span>
                <span class={`result ${r.won ? 'won' : r.won === false ? 'lost' : ''}`}>{r.won ? 'Won' : r.won === false ? 'Lost' : '—'}</span>
                <span class="pts">+{r.points}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div class="card settings">
        <div class="card-kicker">Settings</div>
        <div class="field-label">Units</div>
        <Segmented
          value={pr.units}
          onChange={(v) => app.setPrefs({ units: v })}
          options={[
            { id: 'metric', label: 'Metres & km' },
            { id: 'imperial', label: 'Feet & miles' },
          ]}
        />
        <div class="field-label">Map</div>
        <Segmented
          value={pr.mapTheme}
          onChange={(v) => app.setPrefs({ mapTheme: v })}
          options={[
            { id: 'auto', label: 'Auto', icon: 'compass' },
            { id: 'day', label: 'Day', icon: 'sun' },
            { id: 'night', label: 'Night', icon: 'moon' },
          ]}
        />
        <Toggle label="Sounds" checked={pr.sound} onChange={(v) => app.setPrefs({ sound: v })} />
        <Toggle label="Vibration" sub="Where your phone supports it" checked={pr.vibrate} onChange={(v) => app.setPrefs({ vibrate: v })} />
        <Toggle
          label="Keep the screen on in games"
          sub={inAndroidApp() ? 'Optional in the app: games keep going with the screen off' : 'Needed: phones pause web apps when the screen locks'}
          checked={pr.keepAwake} onChange={(v) => app.setPrefs({ keepAwake: v })} />
        <Toggle label="Share my season points" sub="Friends see your points on their crew board" checked={pr.ranksOn} onChange={(v) => app.setPrefs({ ranksOn: v })} />
        <details class="advanced">
          <summary>Advanced</summary>
          <label class="field">
            <span class="field-label">Custom relays (comma separated wss:// addresses)</span>
            <input value={relays} placeholder="Default relays" onInput={(e) => setRelays((e.target as HTMLInputElement).value)} />
          </label>
          <div class="row gap">
            <Btn
              kind="ghost"
              onClick={() => {
                const list = relays
                  .split(',')
                  .map((x) => x.trim())
                  .filter((x) => /^wss?:\/\//.test(x));
                setRelayOverride(list.length ? list : null);
                app.toast(list.length ? `Using ${list.length} custom relay${list.length === 1 ? '' : 's'}` : 'Using default relays', 'good');
              }}
            >
              Save relays
            </Btn>
            <Btn
              kind="quiet"
              onClick={() => {
                setRelayOverride(null);
                setRelays('');
                app.toast('Using default relays', 'good');
              }}
            >
              Reset
            </Btn>
          </div>
          <HoldButton
            icon="trash"
            onHold={() => {
              try {
                for (const k of Object.keys(localStorage)) if (k.startsWith('tq.')) localStorage.removeItem(k);
              } catch {}
              location.reload();
            }}
          >
            Hold to delete all my Tag Quest data
          </HoldButton>
        </details>
      </div>

      <AndroidAppSettings />

      <div class="card about">
        <div class="card-kicker">About</div>
        <p class="small">
          Tag Quest {APP_VERSION}. Games run phone to phone through encrypted messages; there are no accounts and no location history. Your rounds and badges are stored only on this phone.
        </p>
        <AndroidAppLink />
        <p class="small muted map-credit">
          Map data ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
            OpenStreetMap contributors
          </a>
          , tiles by{' '}
          <a href="https://openfreemap.org" target="_blank" rel="noopener">
            OpenFreeMap
          </a>{' '}
          ©{' '}
          <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">
            OpenMapTiles
          </a>
          , drawn in Tag Quest's own minimal style.
        </p>
      </div>

      {edit && (
        <Sheet title="Edit profile" onClose={() => setEdit(false)}>
          <ProfileEditor value={draft} onChange={setDraft} />
          <Btn
            big
            block
            disabled={!profileValid(draft)}
            onClick={() => {
              app.setProfile({ ...draft, name: draft.name.trim().slice(0, 16) });
              setEdit(false);
            }}
          >
            Save
          </Btn>
        </Sheet>
      )}
      {detail && (
        <Sheet title={`${modeName(detail.mode)} · ${new Date(detail.endedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`} onClose={() => setDetail(null)}>
          <div class="hist-detail">
            <TrailSketch pts={detail.trail} color={detail.startTeam === 'tagger' || detail.agent ? '#FF4F7B' : '#19D3FF'} w={280} h={200} />
            <div class="stat-grid">
              <div>
                <small>Result</small>
                <b>{detail.won ? 'Won' : detail.won === false ? 'Lost' : '—'}</b>
              </div>
              <div>
                <small>Points</small>
                <b>+{detail.points}</b>
              </div>
              <div>
                <small>Place</small>
                <b>
                  {detail.place}/{detail.players}
                </b>
              </div>
              <div>
                <small>Tags</small>
                <b>{detail.tags}</b>
              </div>
              <div>
                <small>Distance</small>
                <b>{formatDistance(detail.distanceM, pr.units)}</b>
              </div>
              <div>
                <small>Time free</small>
                <b>{fmtClock(detail.survivedMs)}</b>
              </div>
            </div>
            {detail.playedWith.length > 0 && (
              <div class="played-with">
                <small class="muted">Played with</small>
                <ul>
                  {detail.playedWith.map((f) => (
                    <li>
                      <Avatar emoji={f.emoji} color={f.color} size={26} /> {f.name}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
