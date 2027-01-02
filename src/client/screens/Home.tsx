// Home: play (host, join), ranks (leaderboards and badges) and you (profile, history, settings).
import { useEffect, useState } from 'preact/hooks';
import { MODES, modeName } from '../../engine/settings';
import type { Mode } from '../../engine/types';
import { formatCode, isValidCode, normaliseCode } from '../../engine/words';
import { formatDistance, formatSpeed } from '../../engine/geo';
import { app, useApp, type RoundRecord } from '../state';
import { useAccount, accountsOn } from '../account';
import { boardRounds, resetsIn, useBoard, weekEnds, type Period } from '../leaderboard';
import { unlockAudio } from '../device/feedback';
import { relayOverride, setRelayOverride, APP_VERSION } from '../config';
import { Avatar, BannerLogo, Btn, HoldButton, Icon, Segmented, Sheet, Toggle, fmtClock } from '../ui/kit';
import { ProfileEditor, profileValid } from '../ui/ProfileEditor';
import { TrailSketch } from '../ui/TrailSketch';
import { HowToSheet } from './HowTo';
import { POINTS } from '../../engine/room';
import { AndroidAppLink, AndroidAppSettings, AppUpdateBanner, GetAndroidApp } from '../ui/AndroidApp';
import { inAndroidApp } from '../device/native';
import { badges } from '../badges';
import { useFriends } from '../friends';
import { FriendsTab } from './Friends';
import { AccountCard } from './Account';
import { InstallRow } from '../ui/Install';
import { PromoCards, VideoRow } from '../ui/Videos';
import { ModeInfoSheet } from './ModeInfo';

type Tab = 'play' | 'friends' | 'ranks' | 'you';

export function Home() {
  useApp();
  const hub = useFriends();
  const [tab, setTab] = useState<Tab>('play');
  const waiting = hub ? hub.friends().filter((f) => f.status === 'in').length + hub.invites().length : 0;
  return (
    <div class="screen home">
      <div class="home-scroll">
        {tab === 'play' && <PlayTab />}
        {tab === 'friends' && <FriendsTab />}
        {tab === 'ranks' && <RanksTab onSignIn={() => setTab('you')} />}
        {tab === 'you' && <YouTab />}
      </div>
      <nav class="tabbar">
        {(
          [
            ['play', 'play', 'Play'],
            ['friends', 'people', 'Friends'],
            ['ranks', 'trophy', 'Ranks'],
            ['you', 'user', 'You'],
          ] as [Tab, string, string][]
        ).map(([id, icon, label]) => (
          <button class={`tab ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)} aria-current={tab === id}>
            <Icon name={icon} />
            <span>{label}</span>
            {id === 'friends' && waiting > 0 && <span class="tab-badge">{waiting}</span>}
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
  const [modeInfo, setModeInfo] = useState<Mode | null>(null);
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
        <div class="home-me">
          <span>{p.name}</span>
          <Avatar emoji={p.emoji} color={p.color} size={42} />
        </div>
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

      <VideoRow />
      <GetAndroidApp />

      <div class="home-grid">
        <button class="tile" onClick={() => setSheet('howto')}>
          <Icon name="info" />
          <b>How to play</b>
          <small>Video and rules</small>
        </button>
        <button class="tile" onClick={() => setSheet('plan')}>
          <Icon name="calendar" />
          <b>Plan a game</b>
          <small>Send a calendar invite</small>
        </button>
      </div>

      <InstallRow />

      <h4 class="modes-head">Game modes</h4>
      <div class="modes-strip">
        {MODES.map((m) => (
          <button type="button" class={`mode-mini mm-${m.id}`} aria-label={`About ${m.name}`} onClick={() => setModeInfo(m.id)}>
            <span class="mode-mini-top">
              <b>{m.name}</b>
              <Icon name="info" size={16} />
            </span>
            <small>{m.tagline}</small>
          </button>
        ))}
      </div>

      <h4 class="modes-head">Videos</h4>
      <PromoCards />

      <p class="muted small center safety-foot">
        <Icon name="warn" size={14} /> Play in public places. Never chase into roads.
      </p>

      {sheet === 'howto' && <HowToSheet onClose={() => setSheet(null)} />}
      {sheet === 'plan' && <PlanSheet onClose={() => setSheet(null)} />}
      {modeInfo && <ModeInfoSheet mode={modeInfo} onClose={() => setModeInfo(null)} />}
    </div>
  );
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

/** Calendar files keep lines to 75 characters: longer ones continue on the next line after a space. */
function foldIcs(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = ' ' + rest.slice(74);
  }
  out.push(rest);
  return out.join('\r\n');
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
    const place = where.trim().replace(/[\r\n]+/g, ' ').slice(0, 80);
    // Calendar text escapes backslashes, commas and semicolons.
    const icsText = (t: string) => t.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1');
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
      place ? `LOCATION:${icsText(place)}` : '',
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
      .map(foldIcs)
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
    </Sheet>
  );
}

// ---------------- Ranks ----------------
function RanksTab({ onSignIn }: { onSignIn: () => void }) {
  const acc = useAccount();
  const [scope, setScope] = useState<'all' | 'friends'>('all');
  const [period, setPeriod] = useState<Period>('week');
  const { board, loading } = useBoard(period, scope === 'friends', acc.user?.id);
  const signedIn = !!acc.user;
  const meRow = board?.rows.find((r) => r.me);
  // Without an account (or before the board loads) your points come from this phone's rounds.
  const since = period === 'week' ? weekEnds() - 7 * 86_400_000 : 0;
  const localPts = boardRounds(app.history)
    .filter((r) => r.endedAt >= since)
    .reduce((s, r) => s + r.points, 0);
  const pts = meRow?.points ?? localPts;
  const bs = badges(app.history);
  const rows = board?.rows ?? [];

  return (
    <div class="tab-page">
      <h2 class="page-title">Ranks</h2>
      <div class="lb-controls">
        <Segmented
          value={scope}
          onChange={setScope}
          options={[
            { id: 'all', label: 'Everyone', icon: 'trophy' },
            { id: 'friends', label: 'Friends', icon: 'people' },
          ]}
        />
        <Segmented
          value={period}
          onChange={setPeriod}
          options={[
            { id: 'week', label: 'This week' },
            { id: 'all', label: 'All time' },
          ]}
        />
      </div>

      <div class="season-card lb-me">
        <div class="card-kicker">
          {period === 'week' ? 'This week' : 'All time'}
          {meRow ? ` · #${meRow.rank}` : ''}
        </div>
        <div class="season-pts">
          {pts}
          <small> pts</small>
        </div>
        <div class="muted small">
          {[period === 'week' ? `Resets in ${resetsIn()}` : '', signedIn && !app.prefs.ranksOn ? 'Hidden from others' : ''].filter(Boolean).join(' · ')}
        </div>
        {accountsOn && !signedIn && (
          <Btn kind="ghost" icon="user" onClick={onSignIn}>
            Sign in to get on the board
          </Btn>
        )}
      </div>

      <div class="card">
        <div class="card-kicker">{scope === 'friends' ? 'You and your friends' : 'Top 100'}</div>
        {board?.error === 'missing' && <p class="muted small">Leaderboards are on their way.</p>}
        {board?.error === 'offline' && !rows.length && <p class="muted small">Couldn't load the board. Check your connection.</p>}
        {!board && loading && <p class="muted small">Loading…</p>}
        {board && !board.error && !rows.length && (
          <p class="muted small">{scope === 'friends' ? 'No points from you or your friends yet.' : period === 'week' ? 'No points yet this week.' : 'No points yet.'}</p>
        )}
        <ol class="standings lb">
          {rows.map((r, i) => (
            <li class={`${r.me ? 'me' : ''} ${r.rank <= 3 ? 'top' + r.rank : ''} ${r.me && i >= 100 ? 'after-gap' : ''}`}>
              <span class="rank">{r.rank}</span>
              <Avatar emoji={r.avatar} color={r.color} size={32} />
              <span class="grow">
                <b>{r.name}</b>
                <small>
                  {r.me ? 'you · ' : ''}
                  {r.rounds} {r.rounds === 1 ? 'round' : 'rounds'}
                </small>
              </span>
              <span class="pts">{r.points}</span>
            </li>
          ))}
        </ol>
      </div>

      <div class="card">
        <div class="card-kicker">How points work</div>
        <PointsTable />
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
        {!app.history.length && <p class="muted small">No rounds yet.</p>}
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

      <AccountCard />

      <div class="card settings">
        <div class="card-kicker">Settings</div>
        <div class="field-label">Units</div>
        <Segmented
          value={pr.units}
          onChange={(v) => app.setPrefs({ units: v })}
          options={[
            { id: 'metric', label: 'Metres & km' },
            { id: 'imperial', label: 'Yards & miles' },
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
        <Toggle label="Show me on leaderboards" checked={pr.ranksOn} onChange={(v) => app.setPrefs({ ranksOn: v })} />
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
          Tag Quest {APP_VERSION}. Games run phone to phone through encrypted messages, with no location history. Your rounds and badges stay on this phone unless you sign in. With an account they're kept in it too, and counted rounds (points only, never where) go on the leaderboards.
        </p>
        <AndroidAppLink />
        <p class="small muted map-credit">
          Map data ©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
            OpenStreetMap contributors
          </a>
          , tiles built by Tag Quest (with{' '}
          <a href="https://openfreemap.org" target="_blank" rel="noopener">
            OpenFreeMap
          </a>{' '}
          as backup) in the{' '}
          <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">
            OpenMapTiles
          </a>{' '}
          schema, drawn in Tag Quest's own minimal style.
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

const POINT_GROUPS: { icon: string; role: string; cls: string; rows: [string, string][] }[] = [
  {
    icon: 'run',
    role: 'Runners',
    cls: 'runner',
    rows: [
      [`Every 5 min free (max ${POINTS.runnerTimeCap})`, `+${POINTS.runnerPer5Min}`],
      ['Survive to the end', `+${POINTS.runnerSurvived}`],
    ],
  },
  {
    icon: 'tag',
    role: 'Taggers',
    cls: 'tagger',
    rows: [
      ['Each tag', `+${POINTS.perTag}`],
      ['Catch everyone', `+${POINTS.taggerSweep}`],
    ],
  },
  {
    icon: 'eye',
    role: 'Undercover',
    cls: 'agent',
    rows: [
      ['Crew: each quest', `+${POINTS.crewPerQuest}`],
      ['Crew: win', `+${POINTS.crewWin}`],
      ['Agent: each tag', `+${POINTS.agentPerTag}`],
      ['Agent: win', `+${POINTS.agentsWin}`],
    ],
  },
  { icon: 'star', role: 'Anyone', cls: 'any', rows: [['Each quest drop', `+${POINTS.perDrop}`]] },
];

function PointsTable() {
  return (
    <div class="points-table">
      {POINT_GROUPS.map((g) => (
        <div class={`pt-group ${g.cls}`}>
          <div class="pt-role">
            <Icon name={g.icon} size={16} /> {g.role}
          </div>
          {g.rows.map(([what, pts]) => (
            <div class="pt-row">
              <span>{what}</span>
              <b class="pt-chip">{pts}</b>
            </div>
          ))}
        </div>
      ))}
      <p class="muted small">Games under 3 min or with 1 player don't count.</p>
    </div>
  );
}
