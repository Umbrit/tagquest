// The lobby: share the code, pick the mode, zone and rules, choose teams, add bots, start.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Pref, PlayerView, PublicPlayer, Settings, Team, ZoneShape } from '../../engine/types';
import type { SessionBase } from '../../net/session';
import { MODES, modeName } from '../../engine/settings';
import { formatCode } from '../../engine/words';
import { formatDistance } from '../../engine/geo';
import { signedDistance, zoneLabel } from '../../engine/zone';
import { app } from '../state';
import { act } from '../ui/actions';
import { Avatar, Btn, HoldButton, Icon, Segmented, Sheet } from '../ui/kit';
import { QrCode } from '../ui/qr';
import { MapView, type MapApi } from '../map/MapView';
import { maskFC, zoneFC } from '../map/geojson';
import { shareOrCopy } from '../device/feedback';
import { inviteLink, mapTheme, useLocator } from '../hooks';
import { ZoneEditor } from './ZoneEditor';
import { RulesSheet, rulesSummary } from './RulesSheet';
import { Joystick } from '../ui/Joystick';

type Open = null | 'invite' | 'mode' | 'rules' | 'zone' | 'leave' | { player: string };

export function ConnChip({ s }: { s: SessionBase }) {
  const st = s.status;
  if (s.kind === 'practice') return <span class="chip-status st-practice">Practice</span>;
  const label =
    st.state === 'online'
      ? `Live · ${st.relays ?? 0}/${st.relaysTotal ?? 0}`
      : st.state === 'waiting-host'
        ? 'Host quiet'
        : st.state === 'offline'
          ? 'Offline'
          : st.state === 'error'
            ? 'Problem'
            : 'Connecting';
  return (
    <span class={`chip-status st-${st.state}`} title={st.detail}>
      <span class="dot" /> {label}
    </span>
  );
}

export function GpsLine() {
  const loc = useLocator();
  const f = loc.fix;
  if (loc.simulated) return <div class="gps-line ok">📍 Simulated GPS: steer with the joystick</div>;
  if (loc.permission === 'denied') return <div class="gps-line bad">📍 Location is blocked. Allow it for this site in your browser settings, then reload.</div>;
  if (!f || Date.now() - f.t > 60_000) return <div class="gps-line warn">📍 {loc.error ?? 'Finding your location…'}</div>;
  if (f.acc > 60) return <div class="gps-line warn">📍 Weak GPS (±{Math.round(f.acc)} m). Step outside for a clearer sky.</div>;
  return <div class="gps-line ok">📍 GPS ready (±{Math.round(f.acc)} m)</div>;
}

function MiniMap({ zone }: { zone: ZoneShape }) {
  const api = useRef<MapApi | null>(null);
  const [ready, setReady] = useState(false);
  const loc = useLocator();
  useEffect(() => {
    const m = api.current;
    if (!m) return;
    m.setData('tq-zone', zoneFC(zone));
    m.setData('tq-mask', maskFC(zone));
    if (zone.kind !== 'none') m.fitShape(zone, 18);
    else if (loc.fix) m.flyTo(loc.fix, 14);
  }, [ready, JSON.stringify(zone)]);
  const centre = zone.kind === 'circle' ? zone.c : zone.kind === 'poly' ? zone.pts[0] : loc.fix ?? undefined;
  return (
    <div class="mini-map">
      <MapView
        theme={mapTheme()}
        center={centre}
        zoom={14}
        interactive={false}
        attribution={false}
        onReady={(a) => {
          api.current = a;
          setReady(true);
        }}
      />
    </div>
  );
}

function teamTag(p: PublicPlayer, v: PlayerView): string {
  if (v.settings.mode === 'undercover') return '';
  if (p.forced) return p.forced === 'tagger' ? 'Tagger' : 'Runner';
  if (p.pref === 'random') return 'Either';
  return p.pref === 'tagger' ? 'Wants tagger' : 'Wants runner';
}

export function Lobby({ s, v }: { s: SessionBase; v: PlayerView }) {
  const [open, setOpen] = useState<Open>(null);
  const [starting, setStarting] = useState(false);
  const loc = useLocator();
  const isHost = v.hostId === v.me;
  const set = v.settings;
  const mode = MODES.find((m) => m.id === set.mode)!;
  const me = v.players.find((p) => p.id === v.me);
  const participants = v.players.filter((p) => p.id !== v.hostId || set.hostPlays);
  const minPlayers = set.mode === 'undercover' ? 3 : 2;
  const humans = v.players.filter((p) => !p.isBot).length;
  const bots = v.players.length - humans;
  const link = inviteLink(v.code);
  const patch = (p: Partial<Settings>) => void act(s, { t: 'settings', patch: p }, false);

  // Hosted before the GPS had a fix: once it does, bring a far-away circle zone to the host (once).
  const movedZone = useRef(false);
  useEffect(() => {
    if (!isHost || movedZone.current || !loc.fix || v.phase !== 'lobby' || set.zone.kind !== 'circle') return;
    movedZone.current = true;
    if (signedDistance(set.zone, loc.fix) > 20_000) {
      patch({ zone: { ...set.zone, c: { lat: loc.fix.lat, lng: loc.fix.lng } } });
      app.toast('Zone moved to where you are', 'info', 2500);
    }
  }, [isHost, !!loc.fix, v.phase]);

  const start = async () => {
    setStarting(true);
    app.setPrefs({ lastSettings: { ...set, zone: set.zone } });
    const r = await act(s, { t: 'start' }, false);
    setStarting(false);
    if (r.ok) app.toast('Round starting!', 'good', 2000);
  };

  const share = async () => {
    const r = await shareOrCopy({ title: 'Tag Quest', text: `Join my Tag Quest game! Code ${formatCode(v.code)}`, url: link });
    if (r === 'copied') app.toast('Invite link copied', 'good', 2000);
  };

  const selected = open && typeof open === 'object' ? v.players.find((p) => p.id === open.player) : undefined;

  return (
    <div class="screen lobby">
      <header class="lobby-top">
        <button class="icon-btn" aria-label="Leave game" onClick={() => setOpen('leave')}>
          <Icon name="back" />
        </button>
        <button class="lobby-code" onClick={() => setOpen('invite')} aria-label="Show invite">
          <small>{s.kind === 'practice' ? 'Practice game' : 'Game code'}</small>
          <b>{formatCode(v.code)}</b>
        </button>
        <ConnChip s={s} />
      </header>

      <div class="lobby-scroll">
        {s.kind !== 'practice' && (
          <div class="invite-row">
            <Btn icon="share" onClick={share}>
              Invite
            </Btn>
            <Btn kind="ghost" icon="qr" onClick={() => setOpen('invite')}>
              QR code
            </Btn>
          </div>
        )}

        <button class="card card-btn mode-card" onClick={() => setOpen('mode')}>
          <div class="card-kicker">Mode</div>
          <div class="mode-name">{mode.name}</div>
          <div class="muted">{mode.tagline}</div>
          {isHost && <Icon name="edit" class="card-corner" size={18} />}
        </button>

        <div class="card zone-card">
          <MiniMap zone={set.zone} />
          <div class="zone-meta">
            <div>
              <div class="card-kicker">Zone</div>
              <b>{set.zone.kind === 'none' ? 'No zone' : zoneLabel(set.zone, set.units)}</b>
              {set.zone.kind !== 'none' && (
                <div class="muted small">{set.mode === 'surge' ? `Surges every ${set.surge.everyMin} min` : set.zoneBehaviour === 'shrink' ? `Shrinks to ${set.shrink.finalPct}%` : 'Stays the same'}</div>
              )}
              {loc.fix && set.zone.kind !== 'none' && (
                <div class="muted small">
                  {signedDistance(set.zone, loc.fix) <= 0 ? "You're inside" : `${formatDistance(signedDistance(set.zone, loc.fix), set.units)} away`}
                </div>
              )}
            </div>
            {isHost && (
              <Btn kind="ghost" icon="edit" onClick={() => setOpen('zone')}>
                Edit
              </Btn>
            )}
          </div>
        </div>

        <button class="card card-btn" onClick={() => setOpen('rules')}>
          <div class="card-kicker">Rules</div>
          <div class="chips-static">
            {rulesSummary(set).map((t) => (
              <span class="pill">{t}</span>
            ))}
          </div>
          <Icon name={isHost ? 'edit' : 'info'} class="card-corner" size={18} />
        </button>

        {set.mode !== 'undercover' && (me && (me.id !== v.hostId || set.hostPlays)) && (
          <div class="card">
            <div class="card-kicker">I want to be</div>
            <Segmented<Pref>
              value={me.pref}
              onChange={(pref) => void act(s, { t: 'pref', pref }, false)}
              options={[
                { id: 'runner', label: 'Runner', icon: 'run', tone: 'runner' },
                { id: 'random', label: 'Either', icon: 'shuffle' },
                { id: 'tagger', label: 'Tagger', icon: 'tag', tone: 'tagger' },
              ]}
            />
            {me.forced && <p class="muted small">The host put you on {me.forced === 'tagger' ? 'taggers' : 'runners'}.</p>}
          </div>
        )}

        <div class="card">
          <div class="card-head">
            <div class="card-kicker">
              Players · {v.players.length}
              {bots ? ` (${bots} bot${bots === 1 ? '' : 's'})` : ''}
            </div>
            {isHost && (
              <Btn kind="quiet" icon="bot" onClick={() => void act(s, { t: 'addBot' }, false)}>
                Add bot
              </Btn>
            )}
          </div>
          <ul class="player-list">
            {v.players.map((p) => (
              <li>
                <button class="player-row" disabled={!isHost || p.id === v.me} onClick={() => setOpen({ player: p.id })}>
                  <Avatar emoji={p.emoji} color={p.color} size={38} />
                  <span class="pr-name">
                    {p.name}
                    {p.id === v.me && <small> (you)</small>}
                    {p.isHost && <Icon name="crown" size={15} class="crown" />}
                  </span>
                  <span class="pr-side">
                    {p.isBot && <span class="pill pill-bot">BOT</span>}
                    {p.isHost && !set.hostPlays && <span class="pill">Referee</span>}
                    {!(p.isHost && !set.hostPlays) && teamTag(p, v) && <span class={`pill ${p.forced ? 'pill-' + p.forced : ''}`}>{teamTag(p, v)}</span>}
                    {!p.isBot && <span class={`conn-dot ${p.connected ? 'on' : ''}`} title={p.connected ? 'Connected' : 'Not connected'} />}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {humans < 2 && s.kind !== 'practice' && <p class="muted small">Share the code so friends can join. You can also add bots to try it out.</p>}
        </div>

        <GpsLine />
        <p class="muted small privacy-note">
          <Icon name="eye" size={14} /> Your location is shared only while a round is running, and only as the rules allow.
        </p>
      </div>

      <footer class="lobby-foot">
        {isHost ? (
          <Btn big block icon="play" disabled={starting || participants.length < minPlayers} onClick={start}>
            {participants.length < minPlayers ? `Need ${minPlayers - participants.length} more player${minPlayers - participants.length === 1 ? '' : 's'}` : `Start ${modeName(set.mode)}`}
          </Btn>
        ) : (
          <div class="waiting">
            <span class="pulse-dot" /> Waiting for {v.players.find((p) => p.isHost)?.name ?? 'the host'} to start…
          </div>
        )}
      </footer>

      {loc.simulated && <Joystick />}

      {open === 'invite' && (
        <Sheet title="Invite players" onClose={() => setOpen(null)}>
          <div class="invite">
            <div class="code-big">{formatCode(v.code)}</div>
            <QrCode text={link} size={220} />
            <p class="muted small">Friends scan this, or open Tag Quest and enter the code.</p>
            <div class="row gap">
              <Btn icon="share" onClick={share}>
                Share link
              </Btn>
              <Btn
                kind="ghost"
                icon="copy"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(v.code);
                    app.toast('Code copied', 'good', 1800);
                  } catch {
                    app.toast(formatCode(v.code), 'info');
                  }
                }}
              >
                Copy code
              </Btn>
            </div>
          </div>
        </Sheet>
      )}

      {open === 'mode' && (
        <Sheet title="Game mode" onClose={() => setOpen(null)} tall>
          {!isHost && <p class="muted small">Only the host can change the mode.</p>}
          <div class="mode-list">
            {MODES.map((m) => (
              <button
                class={`mode-option ${m.id === set.mode ? 'on' : ''}`}
                disabled={!isHost}
                onClick={() => {
                  patch({ mode: m.id });
                  setOpen(null);
                }}
              >
                <div class="mo-head">
                  <b>{m.name}</b>
                  {m.id === set.mode && <Icon name="check" size={18} />}
                </div>
                <div class="mo-tag">{m.tagline}</div>
                <div class="muted small">{m.rules}</div>
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {open === 'rules' && <RulesSheet settings={set} canEdit={isHost} onPatch={patch} onClose={() => setOpen(null)} />}

      {open === 'zone' && isHost && (
        <ZoneEditor
          initial={set.zone}
          units={set.units}
          onClose={() => setOpen(null)}
          onSave={(z) => {
            patch({ zone: z });
            setOpen(null);
          }}
        />
      )}

      {open === 'leave' && (
        <Sheet title={isHost ? 'End this game?' : 'Leave this game?'} onClose={() => setOpen(null)}>
          <p class="muted">{isHost ? 'Everyone in the lobby will be sent home.' : 'You can rejoin with the code while the game is open.'}</p>
          <div class="row gap">
            <Btn kind="ghost" onClick={() => setOpen(null)}>
              Stay
            </Btn>
            <Btn kind="danger" onClick={() => app.endSession(true)}>
              {isHost ? 'End game' : 'Leave'}
            </Btn>
          </div>
        </Sheet>
      )}

      {selected && isHost && (
        <Sheet
          title={
            <span class="row gap-s">
              <Avatar emoji={selected.emoji} color={selected.color} size={30} /> {selected.name}
            </span>
          }
          onClose={() => setOpen(null)}
        >
          {set.mode !== 'undercover' && (
            <>
              <div class="field-label">Team</div>
              <Segmented<'auto' | Team>
                value={selected.forced ?? 'auto'}
                onChange={(t) => void act(s, { t: 'assign', pid: selected.id, team: t === 'auto' ? null : t }, false)}
                options={[
                  { id: 'runner', label: 'Runner', tone: 'runner' },
                  { id: 'auto', label: 'Their choice' },
                  { id: 'tagger', label: 'Tagger', tone: 'tagger' },
                ]}
              />
            </>
          )}
          <div class="sheet-actions">
            {selected.isBot ? (
              <Btn
                kind="danger"
                icon="trash"
                onClick={() => {
                  void act(s, { t: 'removeBot', pid: selected.id }, false);
                  setOpen(null);
                }}
              >
                Remove bot
              </Btn>
            ) : (
              <HoldButton
                icon="close"
                onHold={() => {
                  void act(s, { t: 'kick', pid: selected.id }, `${selected.name} was removed`);
                  setOpen(null);
                }}
              >
                Hold to remove from game
              </HoldButton>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}

