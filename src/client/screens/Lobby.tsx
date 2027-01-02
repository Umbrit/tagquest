// The lobby: share the code, pick the mode, zone and rules, choose teams, start.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PlayerView, PublicPlayer, Settings, Team, ZoneShape } from '../../engine/types';
import type { SessionBase } from '../../net/session';
import { MODES, modeName, tuneForPlayers } from '../../engine/settings';
import { minutes, safeLastsMin } from '../../engine/room';
import { formatCode } from '../../engine/words';
import { formatDistance } from '../../engine/geo';
import { signedDistance, zoneLabel } from '../../engine/zone';
import { app } from '../state';
import { act } from '../ui/actions';
import { fixLocation } from '../ui/permissions';
import { Avatar, Btn, HoldButton, Icon, Segmented, Sheet, Stepper } from '../ui/kit';
import { RunningScore } from '../ui/RunningScore';
import { Knocks } from '../ui/Knocks';
import { VideoRow } from '../ui/Videos';
import { QrCode } from '../ui/qr';
import { MapView, type MapApi } from '../map/MapView';
import { boundsOf, maskFC, zoneFC } from '../map/geojson';
import { prefetchArea } from '../map/ukTiles';
import { shareOrCopy } from '../device/feedback';
import { inviteLink, mapTheme, useLocator, watchLink } from '../hooks';
import { ZoneEditor } from './ZoneEditor';
import { RulesSheet, rulesSummary } from './RulesSheet';
import { AddPlayerFriend, InviteFriendsSheet } from './Friends';
import { NoGoEditor } from './NoGoEditor';
import { nogoFC, safeFC } from '../map/geojson';

type Open = null | 'invite' | 'friends' | 'mode' | 'rules' | 'zone' | 'nogo' | 'safe' | 'leave' | { player: string };

export function ConnChip({ s }: { s: SessionBase }) {
  const st = s.status;
  const label =
    st.state === 'online'
      ? 'Online'
      : st.state === 'waiting-host'
        ? 'Host quiet'
        : st.state === 'offline'
          ? 'Offline'
          : st.state === 'error'
            ? 'Problem'
            : 'Connecting';
  return (
    <span class={`chip-status st-${st.state}`} title={st.detail ?? (st.relaysTotal ? `Connected through ${st.relays ?? 0} of ${st.relaysTotal} relays` : undefined)}>
      <span class="dot" /> {label}
    </span>
  );
}

export function GpsLine() {
  const loc = useLocator();
  const f = loc.fix;
  if (loc.permission === 'denied' || (loc.permission === 'prompt' && loc.error))
    return (
      <div class="gps-line bad">
        <span>📍 {loc.permission === 'denied' ? 'Location is blocked.' : 'Location is off.'}</span>
        <button type="button" class="allow-btn" onClick={() => void fixLocation()}>
          Allow
        </button>
      </div>
    );
  if (!f || Date.now() - f.t > 60_000) return <div class="gps-line warn">📍 {loc.error ?? 'Finding your location…'}</div>;
  if (f.acc > 60) return <div class="gps-line warn">📍 Weak GPS (±{Math.round(f.acc)} m). Step outside for a clearer sky.</div>;
  return <div class="gps-line ok">📍 GPS ready (±{Math.round(f.acc)} m)</div>;
}

function MiniMap({ zone, nogo, safe }: { zone: ZoneShape; nogo: ZoneShape[]; safe: ZoneShape[] }) {
  const api = useRef<MapApi | null>(null);
  const [ready, setReady] = useState(false);
  const loc = useLocator();
  useEffect(() => {
    const m = api.current;
    if (!m) return;
    m.setData('tq-zone', zoneFC(zone));
    m.setData('tq-mask', maskFC(zone));
    m.setData('tq-nogo', nogoFC(nogo));
    m.setData('tq-safe', safeFC(safe));
    if (zone.kind !== 'none') {
      m.fitShape(zone, 18);
      // Save the zone's map on this phone now, so the round's map is instant and survives bad signal.
      void prefetchArea(boundsOf(zone));
    }
    else if (loc.fix) m.flyTo(loc.fix, 14);
  }, [ready, JSON.stringify(zone), JSON.stringify(nogo), JSON.stringify(safe)]);
  const centre = zone.kind === 'circle' ? zone.c : zone.kind === 'poly' ? zone.pts[0] : loc.fix ?? undefined;
  return (
    <div class="mini-map">
      <MapView
        theme={mapTheme()}
        center={centre}
        zoom={14}
        interactive={false}
        onReady={(a) => {
          api.current = a;
          setReady(true);
        }}
      />
    </div>
  );
}

/** The side a player will be on, when the host is picking the taggers. */
function teamTag(p: PublicPlayer, v: PlayerView): Team | null {
  if (v.settings.mode === 'undercover' || !v.settings.pickTaggers) return null;
  if (p.isHost && !v.settings.hostPlays) return null;
  if (p.spectator) return null;
  return p.forced === 'tagger' ? 'tagger' : 'runner';
}

const TAGGER_COUNTS = [0, 1, 2, 3, 4, 5, 6, 8, 10];

export function Lobby({ s, v }: { s: SessionBase; v: PlayerView }) {
  const [open, setOpen] = useState<Open>(null);
  const [starting, setStarting] = useState(false);
  const loc = useLocator();
  const isHost = v.hostId === v.me;
  const set = v.settings;
  const mode = MODES.find((m) => m.id === set.mode)!;
  const me = v.players.find((p) => p.id === v.me);
  // Only phones that are connected get a team when the round starts (the referee checks the same).
  const players = v.players.filter((p) => (p.id !== v.hostId || set.hostPlays) && !p.spectator);
  const nogo = set.nogo ?? [];
  const safe = set.safe ?? [];
  const watching = v.players.filter((p) => p.spectator).length;
  const participants = players.filter((p) => p.connected);
  const tuned = tuneForPlayers(set, participants.length);
  const offline = players.filter((p) => !p.connected);
  const minPlayers = set.mode === 'undercover' ? 3 : 2;
  const picking = set.mode !== 'undercover' && set.pickTaggers;
  const pickedTaggers = participants.filter((p) => p.forced === 'tagger').length;
  const pickProblem = !picking ? null : pickedTaggers === 0 ? 'Pick at least one tagger' : pickedTaggers >= participants.length ? 'Leave at least one runner' : null;
  // Surge moves the zone and Undercover puts quests in it: both need one.
  const needsZone = set.zone.kind === 'none' && (set.mode === 'surge' || set.mode === 'undercover');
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
          <small>Game code</small>
          <b>{formatCode(v.code)}</b>
        </button>
        <ConnChip s={s} />
      </header>

      <div class="lobby-scroll">
        <Knocks s={s} v={v} />
        {!isHost && <VideoRow />}
        <div class="invite-row">
          <Btn icon="share" onClick={share}>
            Invite
          </Btn>
          <Btn kind="ghost" icon="people" onClick={() => setOpen('friends')}>
            Friends
          </Btn>
          <Btn kind="ghost" icon="qr" onClick={() => setOpen('invite')}>
            QR
          </Btn>
        </div>

        <button class="card card-btn mode-card" onClick={() => setOpen('mode')}>
          <div class="card-kicker">Mode</div>
          <div class="mode-name">{mode.name}</div>
          <div class="muted">{mode.tagline}</div>
          {isHost && <Icon name="edit" class="card-corner" size={18} />}
        </button>

        {set.mode !== 'undercover' && (
          <div class="card taggers-card">
            <div class="card-kicker">Taggers</div>
            <Segmented<'random' | 'pick'>
              value={set.pickTaggers ? 'pick' : 'random'}
              disabled={!isHost}
              onChange={(m) => patch({ pickTaggers: m === 'pick' })}
              options={[
                { id: 'random', label: 'Random', icon: 'shuffle' },
                { id: 'pick', label: 'Host picks', icon: 'tag', tone: 'tagger' },
              ]}
            />
            {set.pickTaggers ? (
              <p class="muted small">
                {isHost
                  ? v.night && pickedTaggers > 0
                    ? 'Next taggers are lined up. Tap to change them.'
                    : pickedTaggers === 0
                    ? 'Tap Tagger next to the players you want hunting. Everyone else runs.'
                    : `${pickedTaggers} tagger${pickedTaggers === 1 ? '' : 's'} picked. Everyone else runs.`
                  : `${v.players.find((p) => p.isHost)?.name ?? 'The host'} is picking the taggers.`}
              </p>
            ) : isHost ? (
              <Stepper label="How many" value={set.taggers} steps={TAGGER_COUNTS} onChange={(n) => patch({ taggers: n })} format={(n) => (n ? String(n) : 'Auto')} />
            ) : (
              <p class="muted small">{`${set.taggers ? `${set.taggers} picked` : 'Picked'} ${v.night ? 'from whoever has waited longest' : 'at random'} when the round starts.`}</p>
            )}
          </div>
        )}

        <div class="card">
          <div class="card-head">
            <div class="card-kicker">
              Players · {v.players.length - watching}
              {watching > 0 && ` · ${watching} watching`}
            </div>
          </div>
          <ul class="player-list">
            {v.players.map((p) => (
              <li class="player-li">
                <button class="player-row" disabled={p.id === v.me} onClick={() => setOpen({ player: p.id })}>
                  <Avatar emoji={p.emoji} color={p.color} size={38} />
                  <span class="pr-name">
                    {p.name}
                    {p.id === v.me && <small> (you)</small>}
                    {p.isHost && <Icon name="crown" size={15} class="crown" />}
                  </span>
                  <span class="pr-side">
                    {p.isHost && !set.hostPlays && <span class="pill">Referee</span>}
                    {p.spectator && <span class="pill">Watching</span>}
                    {isHost && p.id === v.backup && !teamTag(p, v) && !(p.gps === 'none' || p.gps === 'weak') && <span class="pill">Backup</span>}
                    {isHost && p.battery != null && p.battery <= 20 && (
                      <span class={`pill pill-battery ${p.battery <= 10 ? 'low' : ''}`} title="Battery">
                        <Icon name="battery" size={13} /> {p.battery}%
                      </span>
                    )}
                    {isHost && p.id !== v.me && !p.spectator && (p.gps === 'none' || p.gps === 'weak') && (
                      <span class={`pill pill-gps ${p.gps}`} title="Location">
                        {p.gps === 'none' ? 'No GPS' : 'Weak GPS'}
                      </span>
                    )}
                    {!isHost && teamTag(p, v) && <span class={`pill pill-${teamTag(p, v)}`}>{teamTag(p, v) === 'tagger' ? 'Tagger' : 'Runner'}</span>}
                    <span class={`conn-dot ${p.connected ? 'on' : ''}`} title={p.connected ? 'Connected' : 'Not connected'} />
                  </span>
                </button>
                {isHost && teamTag(p, v) && (
                  <button
                    class={`pick-btn ${teamTag(p, v) === 'tagger' ? 'on' : ''}`}
                    aria-pressed={teamTag(p, v) === 'tagger'}
                    aria-label={`${p.name} is a tagger`}
                    onClick={() => void act(s, { t: 'assign', pid: p.id, team: teamTag(p, v) === 'tagger' ? null : 'tagger' }, false)}
                  >
                    <Icon name="tag" size={15} /> Tagger
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!isHost && me && (
            <div class="watch-toggle">
              <Segmented<'play' | 'watch'>
                value={me.spectator ? 'watch' : 'play'}
                onChange={(m) => void act(s, { t: 'watch', on: m === 'watch' })}
                options={[
                  { id: 'play', label: 'Playing', icon: 'run' },
                  { id: 'watch', label: 'Just watching', icon: 'eye' },
                ]}
              />
            </div>
          )}
        </div>

        <RunningScore v={v} />

        <div class="card zone-card">
          <MiniMap zone={set.zone} nogo={nogo} safe={safe} />
          <div class="zone-meta">
            <div>
              <div class="card-kicker">Zone</div>
              <b>{set.zone.kind === 'none' ? 'No zone' : zoneLabel(set.zone, set.units)}</b>
              {set.zone.kind !== 'none' && (
                <div class="muted small">{set.mode === 'surge' ? `Surges every ${set.surge.everyMin} min` : set.zoneBehaviour === 'shrink' ? `Shrinks to ${tuned.shrink.finalPct}%` : 'Stays the same'}</div>
              )}
              {needsZone && <div class="small warn-text">{mode.name} needs a zone</div>}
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
          <div class="nogo-meta">
            <span>
              <Icon name="nogo" size={18} />
              {nogo.length ? `${nogo.length} no-go area${nogo.length === 1 ? '' : 's'}` : 'No no-go areas'}
            </span>
            {isHost && (
              <Btn kind="ghost" icon={nogo.length ? 'edit' : 'plus'} onClick={() => setOpen('nogo')}>
                {nogo.length ? 'Edit' : 'Add'}
              </Btn>
            )}
          </div>
          <div class="safe-meta">
            <span>
              <Icon name="safe" size={18} />
              {safe.length ? `${safe.length} safe zone${safe.length === 1 ? '' : 's'} · first ${minutes(safeLastsMin(set.roundMin))}` : 'No safe zones'}
            </span>
            {isHost && (
              <Btn kind="ghost" icon={safe.length ? 'edit' : 'plus'} onClick={() => setOpen('safe')}>
                {safe.length ? 'Edit' : 'Add'}
              </Btn>
            )}
          </div>
        </div>

        <button class="card card-btn" onClick={() => setOpen('rules')}>
          <div class="card-kicker">Rules</div>
          <div class="chips-static">
            {rulesSummary(tuned).map((t) => (
              <span class="pill">{t}</span>
            ))}
          </div>
          <Icon name={isHost ? 'edit' : 'info'} class="card-corner" size={18} />
        </button>

        <GpsLine />
      </div>

      <footer class="lobby-foot">
        {isHost && offline.length > 0 && (
          <p class="muted small offline-note">
            {offline.map((p) => p.name).join(', ')} {offline.length === 1 ? "isn't" : "aren't"} connected and will watch this round.
          </p>
        )}
        {isHost ? (
          <Btn big block icon="play" disabled={starting || participants.length < minPlayers || needsZone || !!pickProblem} onClick={start}>
            {participants.length < minPlayers
              ? `Need ${minPlayers - participants.length} more player${minPlayers - participants.length === 1 ? '' : 's'}`
              : needsZone
                ? 'Add a zone to start'
                : pickProblem
                  ? pickProblem
                  : `Start ${modeName(set.mode)}`}
          </Btn>
        ) : (
          <div class="waiting">
            <span class="pulse-dot" /> Waiting for {v.players.find((p) => p.isHost)?.name ?? 'the host'} to start…
          </div>
        )}
      </footer>

      {open === 'invite' && (
        <Sheet title="Invite players" onClose={() => setOpen(null)}>
          <div class="invite">
            <div class="code-big">{formatCode(v.code)}</div>
            <QrCode text={link} size={220} />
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
            <Btn
              kind="quiet"
              icon="eye"
              onClick={async () => {
                const r = await shareOrCopy({ title: 'Tag Quest', text: `Watch my Tag Quest game live (code ${formatCode(v.code)})`, url: watchLink(v.code) });
                if (r === 'copied') app.toast('Watch link copied', 'good', 2000);
              }}
            >
              Share a watch link
            </Btn>
          </div>
        </Sheet>
      )}

      {open === 'friends' && <InviteFriendsSheet code={v.code} mode={set.mode} onClose={() => setOpen(null)} />}

      {open === 'safe' && isHost && (
        <NoGoEditor
          kind="safe"
          roundMin={set.roundMin}
          initial={safe}
          other={nogo}
          zone={set.zone}
          units={set.units}
          onClose={() => setOpen(null)}
          onSave={(list) => {
            patch({ safe: list });
            setOpen(null);
          }}
        />
      )}

      {open === 'nogo' && isHost && (
        <NoGoEditor
          other={safe}
          initial={nogo}
          zone={set.zone}
          units={set.units}
          onClose={() => setOpen(null)}
          onSave={(list) => {
            patch({ nogo: list });
            setOpen(null);
          }}
        />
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

      {selected && (
        <Sheet
          title={
            <span class="row gap-s">
              <Avatar emoji={selected.emoji} color={selected.color} size={30} /> {selected.name}
            </span>
          }
          onClose={() => setOpen(null)}
        >
          <AddPlayerFriend fpub={selected.fpub} name={selected.name} />
          {isHost && (
            <div class="sheet-actions">
              <HoldButton
                icon="close"
                onHold={() => {
                  void act(s, { t: 'kick', pid: selected.id }, `${selected.name} was removed. New players now need your OK.`);
                  setOpen(null);
                }}
              >
                Hold to remove from game
              </HoldButton>
            </div>
          )}
        </Sheet>
      )}
    </div>
  );
}

