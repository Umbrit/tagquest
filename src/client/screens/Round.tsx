// The round: full-screen map with the referee's clock, pings, zone and the player's actions.
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { FeedItem, PlayerView, PowerId, PublicPlayer } from '../../engine/types';
import type { SessionBase } from '../../net/session';
import { POWER_INFO, RULES } from '../../engine/room';
import { signedDistance, isInside } from '../../engine/zone';
import { bearing, formatDistance, haversine, plusCode } from '../../engine/geo';
import { QUICK_CHIPS } from '../../engine/words';
import { app } from '../state';
import { Knocks } from '../ui/Knocks';
import { act } from '../ui/actions';
import { Avatar, Btn, HoldButton, Icon, Sheet, fmtClock, useTicker } from '../ui/kit';
import { MapView, type MapApi } from '../map/MapView';
import { dropsFC, maskFC, nogoFC, pingsFC, playersFC, questsFC, safeFC, trailFC, zoneFC } from '../map/geojson';
import { mapTheme, playerName, roleOf, teamColour, useLocator } from '../hooks';
import { startCompass, stopCompass, cue } from '../device/feedback';
import { VoiceRecorder, voiceSupported } from '../device/voice';
import { MAX_IN_CALL, type TeamCall } from '../device/teamcall';
import { nativeAlert } from '../device/native';
import { askMedia, mediaAllowed, mediaMessage } from '../device/media';
import { fixLocation, showMediaProblem } from '../ui/permissions';
import { useTeamCall } from '../hooks';
import { QrCode } from '../ui/qr';
import { cameraSupported, pinFromQr, startQrScan, tagQrText } from '../device/qrscan';
import { RulesSheet } from './RulesSheet';
import { HuddleOverlay } from './Huddle';
import { ConnChip } from './Lobby';

type SheetId = null | 'help' | 'menu' | 'players' | 'code' | 'myqr' | 'agent' | 'powers' | 'rules' | 'leave' | 'end';

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const dir = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

interface Props {
  s: SessionBase;
  v: PlayerView;
  trail: { lat: number; lng: number }[];
  unread: number;
  radioOpen: boolean;
  setRadioOpen: (o: boolean) => void;
  call: TeamCall | null;
}

export function Round({ s, v, trail, unread, radioOpen, setRadioOpen, call }: Props) {
  useTicker(500);
  const loc = useLocator();
  const fix = loc.fix;
  const theme = mapTheme(fix);
  const api = useRef<MapApi | null>(null);
  const [ready, setReady] = useState(false);
  const [follow, setFollow] = useState(false);
  const [sheet, setSheet] = useState<SheetId>(null);
  const [pocket, setPocket] = useState(false);
  const [headingUp, setHeadingUp] = useState(false);
  const [compassDeg, setCompassDeg] = useState<number | null>(null);
  const [placingSafe, setPlacingSafe] = useState(false);
  const lastPingSeen = useRef(v.timers.pingN);
  const rootRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);

  const g = s.gameNow();
  const now = s.refNow();
  const role = roleOf(v);
  const y = v.you;
  const me = v.players.find((p) => p.id === v.me);
  const isHost = v.hostId === v.me;
  const set = v.settings;
  const undercover = set.mode === 'undercover';
  const alive = y.status === 'free' && !!y.team;
  const myColour = teamColour(role.key === 'runner' || role.key === 'crew' || role.key === 'agent' ? 'runner' : role.key === 'tagger' ? 'tagger' : null, theme);

  const placedSafeLive = set.safe.length > 0 && (v.safeEndG == null || g < v.safeEndG);

  // ---------- map ----------
  useEffect(() => {
    const m = api.current;
    if (!m) return;
    m.setData('tq-zone', zoneFC(v.zone.cur));
    m.setData('tq-mask', maskFC(v.zone.cur));
    m.setData('tq-next', zoneFC(v.zone.next?.shape));
    m.setData('tq-drops', dropsFC(v.drops.filter((d) => d.for === 'any' || d.for === y.team)));
    m.setData('tq-quests', questsFC(v.quests));
    m.setData('tq-nogo', nogoFC(v.settings.nogo));
    m.setData('tq-safe', safeFC(placedSafeLive ? v.settings.safe : [], v.safeDrops));
  }, [ready, v.rev, theme, placedSafeLive]);

  // No-go areas: buzz once on the way in, and keep a banner up until you're out.
  // A few metres of slack on the way out, so GPS wobble at the edge doesn't buzz again and again.
  const wasInNogo = useRef(false);
  const inNogo = !!fix && (v.settings.nogo ?? []).some((z) => signedDistance(z, fix) <= (wasInNogo.current ? 10 : 0));
  useEffect(() => {
    if (inNogo && !wasInNogo.current) {
      cue('urgent');
      // With the phone locked (Android app): the banner can't be seen, so a notification that buzzes.
      nativeAlert('Tag Quest: no-go area', "You're in a no-go area. Get out safely.", 'zone');
    }
    wasInNogo.current = inNogo;
  }, [inNogo]);

  const secondTick = Math.floor(Date.now() / 1000);
  useEffect(() => {
    const m = api.current;
    if (!m) return;
    const live = s.livePositions();
    const liveIds = new Set(live.filter((l) => l.why !== 'self').map((l) => l.pid));
    m.setData('tq-pings', pingsFC(v.pings.filter((p) => !liveIds.has(p.pid)), v.players, now));
    m.setData('tq-players', playersFC(live, v.players, v.me, now));
    m.setData('tq-trail', trailFC([{ pts: trail, color: myColour }]));
  }, [ready, v.rev, secondTick, theme]);

  useEffect(() => {
    const m = api.current;
    if (!m || !fix) return;
    const hdg = compassDeg ?? loc.heading;
    m.setSelf({ lat: fix.lat, lng: fix.lng, acc: fix.acc, heading: hdg, color: myColour, stale: Date.now() - fix.t > 30_000, avatar: me?.emoji, fill: me?.color });
    if (follow) m.map.easeTo({ center: [fix.lng, fix.lat], duration: 700, bearing: headingUp && hdg != null ? hdg : m.map.getBearing() });
  }, [ready, fix?.t, fix?.lat, follow, compassDeg, headingUp, myColour, me?.emoji, me?.color]);

  useEffect(() => {
    if (!ready || !api.current) return;
    if (v.zone.cur.kind !== 'none') api.current.fitShape(v.zone.cur, 70);
    else if (fix) api.current.flyTo(fix, 16);
  }, [ready]);

  // Flash the map when a ping lands (taggers and spectators see where runners were).
  useEffect(() => {
    if (v.timers.pingN > lastPingSeen.current) {
      lastPingSeen.current = v.timers.pingN;
      document.body.classList.add('ping-flash');
      setTimeout(() => document.body.classList.remove('ping-flash'), 900);
    }
  }, [v.timers.pingN]);

  useEffect(() => {
    document.body.classList.add('in-round');
    return () => {
      document.body.classList.remove('in-round');
      stopCompass();
    };
  }, []);

  // The top card grows with extra lines; banners and the map buttons sit just below it.
  useEffect(() => {
    const hud = hudRef.current;
    const root = rootRef.current;
    if (!hud || !root) return;
    const set = () => root.style.setProperty('--hud-h', `${Math.round(hud.offsetHeight)}px`);
    set();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(set);
    ro.observe(hud);
    return () => ro.disconnect();
  }, []);

  const toggleCompass = async () => {
    if (headingUp) {
      setHeadingUp(false);
      stopCompass();
      setCompassDeg(null);
      api.current?.setBearing(0);
      return;
    }
    const ok = await startCompass((d) => setCompassDeg(Math.round(d)));
    if (!ok) {
      app.toast('Compass not available on this phone. North is up.', 'info');
      api.current?.setBearing(0);
      return;
    }
    setHeadingUp(true);
    setFollow(true);
  };

  // ---------- numbers for the top card ----------
  const phaseLabel = v.paused ? 'PAUSED' : v.phase === 'headstart' ? 'HEAD START' : v.phase === 'huddle' ? 'HUDDLE' : 'HUNT';
  const clockMs = v.phase === 'headstart' ? (v.timers.headEndG ?? 0) - g : (v.timers.roundEndG ?? 0) - g;
  const pingIn = v.timers.nextPingG != null && set.pingMin > 0 && !undercover ? v.timers.nextPingG - g : null;
  const zoneNext = v.zone.next ?? v.zone.upcoming;
  const zoneIn = zoneNext ? zoneNext.atG - g : null;
  const sd = fix && v.zone.cur.kind !== 'none' ? signedDistance(v.zone.cur, fix) : null;
  const outsideNext = fix && v.zone.next ? !isInside(v.zone.next.shape, fix, fix.acc) : false;
  const latestPings = latestPerRunner(v);
  const nearestPing =
    fix && (role.key === 'tagger' || role.key === 'spectator' || role.key === 'out') && latestPings.length
      ? latestPings.map((p) => ({ p, d: haversine(fix, p.at) })).sort((a, b) => a.d - b.d)[0]
      : null;
  const units = set.units;

  return (
    <div class={`round role-${role.key} ${v.paused ? 'is-paused' : ''}`} ref={rootRef}>
      <MapView
        theme={theme}
        center={v.zone.cur.kind === 'circle' ? v.zone.cur.c : fix ?? undefined}
        zoom={15}
        onReady={(a) => {
          api.current = a;
          setReady(true);
        }}
        onMoveStart={() => setFollow(false)}
        onClick={
          placingSafe
            ? (ll) => {
                setPlacingSafe(false);
                void act(s, { t: 'safeDrop', at: ll }, false);
              }
            : undefined
        }
      />

      {/* ---------- top card ---------- */}
      <div class="hud" ref={hudRef}>
        <div class="hud-main">
          <div class="hud-left">
            <span class={`phase-pill ph-${v.paused ? 'paused' : v.phase}`}>{phaseLabel}</span>
            <span class={`role-chip rc-${role.key}`}>{role.label}</span>
          </div>
          <div class={`hud-clock ${clockMs < 60_000 && v.phase === 'hunt' ? 'urgent' : ''}`} aria-label="Time left">
            {fmtClock(clockMs)}
          </div>
        </div>
        <div class="hud-row">
          {pingIn != null && v.phase !== 'huddle' && (
            <span class={`hud-stat ${pingIn < 15_000 ? 'soon' : ''}`}>
              <Icon name="radar" size={15} /> {v.phase === 'headstart' ? 'First ping' : 'Ping'} {fmtClock(pingIn)}
            </span>
          )}
          {zoneIn != null && zoneNext && v.phase !== 'huddle' && (
            <span class={`hud-stat ${zoneIn < 30_000 ? 'soon' : ''}`}>
              <Icon name="zone" size={15} /> {zoneNext.kind === 'surge' ? 'Surge' : 'Shrink'} {fmtClock(zoneIn)}
            </span>
          )}
          {!undercover && (
            <span class="hud-stat" title="Runners still free">
              <Icon name="run" size={15} /> {v.counts.runnersFree}/{v.counts.runnersTotal} free
            </span>
          )}
          {!undercover && (
            <span class="hud-stat" title="Taggers">
              <Icon name="tag" size={15} /> {v.counts.taggers} tagger{v.counts.taggers === 1 ? '' : 's'}
            </span>
          )}
          {undercover && (
            <span class="hud-stat">
              <Icon name="flag" size={15} /> Quests {v.counts.questsDone}/{v.counts.questsTotal}
            </span>
          )}
          {undercover && (
            <span class="hud-stat">
              <Icon name="people" size={15} /> {v.counts.runnersFree} still in
            </span>
          )}
        </div>
        {(sd != null || nearestPing || y.lastPing) && (
          <div class="hud-row hud-sub">
            {sd != null && alive && (
              <span class={sd > 0 ? 'bad' : sd > -25 ? 'warn' : ''}>{sd > 0 ? `Outside the zone by ${formatDistance(sd, units)}` : `${formatDistance(-sd, units)} to the zone edge`}</span>
            )}
            {outsideNext && alive && <span class="warn">Get inside the dashed line</span>}
            {nearestPing && (
              <span>
                Nearest ping {formatDistance(nearestPing.d, units)} {dir(bearing(fix!, nearestPing.p.at))}
              </span>
            )}
            {role.key === 'runner' && y.lastPing && <span>You were pinged {fmtClock(now - y.lastPing.fixT)} ago</span>}
          </div>
        )}
      </div>

      {/* ---------- banners ---------- */}
      <div class="banners">
        <Knocks s={s} v={v} max={1} />
        {(s.status.state === 'waiting-host' || s.status.state === 'offline' || s.status.state === 'connecting') && (
          <div class="banner b-warn">
            <Icon name="radio" size={18} /> {s.status.detail ?? 'Reconnecting…'}
          </div>
        )}
        {v.paused && v.paused.reason === 'help' && (
          <div class="banner b-urgent">
            <Icon name="help" size={18} /> {v.paused.by === v.me ? 'Help is on. Everyone can see where you are.' : `${playerName(v, v.paused.by)} needs help. Round paused.`}
          </div>
        )}
        {v.paused && v.paused.reason === 'host' && (
          <div class="banner b-info">
            <Icon name="pause" size={18} /> Paused by the host. Stay where you are.
          </div>
        )}
        {placingSafe && (
          <div class="banner b-good safe-placing">
            <span>
              <Icon name="safe" size={18} /> Tap the map to drop a safe spot.
            </span>
            <button class="link-btn" style="pointer-events:auto" onClick={() => setPlacingSafe(false)}>
              Cancel
            </button>
          </div>
        )}
        {y.safe?.untilG != null && alive && (
          <div class="banner b-good">
            <Icon name="safe" size={18} /> SAFE: nobody can tag you here. <b>Move on in {fmtClock(y.safe.untilG - g)}</b>
          </div>
        )}
        {y.safe?.over && alive && (
          <div class="banner b-urgent">
            <Icon name="safe" size={18} /> {undercover ? 'Safe time is up. Leave the safe zone.' : 'Safe time is up. Taggers can see you: leave the safe zone!'}
          </div>
        )}
        {y.safe?.coolG != null && alive && (
          <div class="banner b-warn">
            <Icon name="safe" size={18} /> No cover here yet. <b>Safe again in {fmtClock(y.safe.coolG - g)}</b>
          </div>
        )}
        {v.safeDrops.length > 0 && !y.safe && !placingSafe && (
          <div class="banner b-info">
            <Icon name="safe" size={18} /> Safe spot on the map <b>{fmtClock(v.safeDrops[0].endsG - g)} left</b>
          </div>
        )}
        {v.phase === 'hunt' && placedSafeLive && v.safeEndG != null && v.safeDrops.length === 0 && !y.safe && !placingSafe && (
          <div class="banner b-info">
            <Icon name="safe" size={18} /> Safe zones run out in <b>{fmtClock(v.safeEndG - g)}</b>
          </div>
        )}
        {inNogo && (
          <div class="banner b-urgent">
            <Icon name="nogo" size={18} /> NO-GO AREA. Leave it the way you came in, safely.
          </div>
        )}
        {y.outOfZone && alive && (
          <div class="banner b-urgent">
            <Icon name="warn" size={18} />
            {y.exposed ? 'EXPOSED: taggers can see you live.' : 'OUTSIDE THE ZONE! Get back in.'}
            {y.outOfZone.exposeG != null && !y.exposed && <b> Exposed in {fmtClock(y.outOfZone.exposeG - g)}</b>}
            {y.outOfZone.catchG != null && <b> Out in {fmtClock(y.outOfZone.catchG - g)}</b>}
          </div>
        )}
        {(role.key === 'out' || role.key === 'ghost' || role.key === 'spectator') && (
          <div class="banner b-info">
            <Icon name="eye" size={18} /> {role.sub}
          </div>
        )}
        {y.effects.radarUntilG != null && y.effects.radarUntilG > g && (
          <div class="banner b-good">
            <Icon name="radar" size={18} /> Radar: taggers visible for {fmtClock(y.effects.radarUntilG - g)}
          </div>
        )}
        {y.sonarM != null && (
          <div class="banner b-good">
            <Icon name="sonar" size={18} /> Sonar: nearest runner about {formatDistance(y.sonarM, units)} away
            {y.effects.sonarUntilG != null && y.effects.sonarUntilG > g && <b> {fmtClock(y.effects.sonarUntilG - g)}</b>}
          </div>
        )}
        {(y.effects.ghostNext || y.effects.decoyNext) && (
          <div class="banner b-good">
            <Icon name={y.effects.ghostNext ? 'ghost' : 'decoy'} size={18} /> {y.effects.ghostNext ? 'Ghost ready: your next ping is skipped.' : 'Decoy ready: your next ping is fake.'}
          </div>
        )}
        {(!fix || Date.now() - fix.t > 30_000) && alive && (
          <div class="banner b-warn">
            <Icon name="locate" size={18} /> {loc.permission === 'denied' || (loc.permission === 'prompt' && loc.error) ? (
              <>
                Location is blocked.
                <button type="button" class="allow-btn" onClick={() => void fixLocation()}>
                  Allow
                </button>
              </>
            ) : (
              'No fresh GPS fix. Keep Tag Quest open, with the screen on.'
            )}
          </div>
        )}
      </div>

      {/* ---------- floating map buttons ---------- */}
      <div class="fab-col">
        <button class="fab fab-sos" aria-label="Get help" onClick={() => setSheet('help')}>
          SOS
        </button>
        <button class={`fab ${follow ? 'on' : ''}`} aria-label="Follow me" onClick={() => (fix ? (setFollow(true), api.current?.flyTo(fix, 16.5)) : app.toast('Waiting for GPS…'))}>
          <Icon name="locate" />
        </button>
        <button class="fab" aria-label="Show the zone" onClick={() => (setFollow(false), api.current?.fitShape(v.zone.cur, 70))}>
          <Icon name="zone" />
        </button>
        <button class={`fab ${headingUp ? 'on' : ''}`} aria-label="Compass" onClick={toggleCompass}>
          <Icon name="compass" />
        </button>
      </div>

      {/* ---------- bottom dock ---------- */}
      <div class="dock">
        <CallBar v={v} call={call} onOpen={() => setRadioOpen(true)} />
        <Extras s={s} v={v} g={g} fix={fix} onPowers={() => setSheet('powers')} />
        <div class="dock-row">
          <button class="dock-btn" onClick={() => setRadioOpen(true)} aria-label="Radio">
            <Icon name="radio" />
            <span>Radio</span>
            {unread > 0 && <span class="badge">{unread > 9 ? '9+' : unread}</span>}
          </button>
          <div class="dock-main">
            <MainAction v={v} g={g} openCode={() => setSheet('code')} openMyQr={() => setSheet('myqr')} openAgent={() => setSheet('agent')} />
          </div>
          <button class="dock-btn" onClick={() => setSheet('menu')} aria-label="Menu">
            <Icon name="dots" />
            <span>Menu</span>
          </button>
        </div>
      </div>

      {radioOpen && <RadioSheet s={s} v={v} call={call} onClose={() => setRadioOpen(false)} />}
      {sheet === 'help' && <HelpSheet s={s} v={v} onClose={() => setSheet(null)} />}
      {sheet === 'code' && <ScanSheet s={s} v={v} g={g} onClose={() => setSheet(null)} />}
      {sheet === 'myqr' && <MyQrSheet v={v} onClose={() => setSheet(null)} />}
      {sheet === 'agent' && <AgentSheet s={s} v={v} g={g} onClose={() => setSheet(null)} />}
      {sheet === 'powers' && <PowersSheet s={s} v={v} onClose={() => setSheet(null)} />}
      {sheet === 'players' && <PlayersSheet s={s} v={v} onClose={() => setSheet(null)} />}
      {sheet === 'rules' && <RulesSheet settings={set} canEdit={false} onPatch={() => {}} onClose={() => setSheet(null)} />}
      {sheet === 'menu' && (
        <Sheet title="Menu" onClose={() => setSheet(null)}>
          <div class="menu-list">
            <button class="menu-item" onClick={() => setSheet('players')}>
              <Icon name="people" /> Players
            </button>
            <button class="menu-item" onClick={() => setSheet('rules')}>
              <Icon name="info" /> Rules
            </button>
            <button
              class="menu-item"
              onClick={() => {
                setSheet(null);
                setPocket(true);
              }}
            >
              <Icon name="pocket" /> Pocket mode <small>Dark screen, alerts still buzz</small>
            </button>
            <button class="menu-item" onClick={() => app.setPrefs({ mapTheme: theme === 'day' ? 'night' : 'day' })}>
              <Icon name={theme === 'day' ? 'moon' : 'sun'} /> {theme === 'day' ? 'Night map' : 'Day map'}
            </button>
            <button class="menu-item" onClick={() => setSheet('help')}>
              <Icon name="help" /> Get help
            </button>
            {undercover && alive && y.huddlesLeft > 0 && v.phase === 'hunt' && (
              <HoldButton
                kind="tagger"
                icon="people"
                onHold={() => {
                  void act(s, { t: 'huddle' }, false);
                  setSheet(null);
                }}
              >
                Hold to call a huddle ({y.huddlesLeft} left)
              </HoldButton>
            )}
            {isHost && v.phase === 'hunt' && !v.paused && (v.safeDropsLeft ?? 0) > 0 && v.safeDrops.length === 0 && (
              <button
                class="menu-item"
                onClick={() => {
                  setSheet(null);
                  setPlacingSafe(true);
                }}
              >
                <Icon name="safe" /> Drop a safe spot <small>{v.safeDropsLeft} left this round</small>
              </button>
            )}
            {isHost && !v.paused && v.phase !== 'huddle' && (
              <button
                class="menu-item"
                onClick={() => {
                  void act(s, { t: 'pause' }, false);
                  setSheet(null);
                }}
              >
                <Icon name="pause" /> Pause round
              </button>
            )}
            {isHost && v.paused && v.paused.reason !== 'huddle' && (
              <button
                class="menu-item"
                onClick={() => {
                  void act(s, { t: 'resume' }, false);
                  setSheet(null);
                }}
              >
                <Icon name="play" /> Resume round
              </button>
            )}
            {isHost && (
              <HoldButton
                icon="stop"
                onHold={() => {
                  void act(s, { t: 'end' }, false);
                  setSheet(null);
                }}
              >
                Hold to end the round
              </HoldButton>
            )}
            <HoldButton kind="ghost" icon="back" onHold={() => app.endSession(true)}>
              {isHost ? 'Hold to end the game for everyone' : 'Hold to leave the game'}
            </HoldButton>
          </div>
          <div class="menu-foot">
            <ConnChip s={s} /> <span class="muted small">Code {v.code}</span>
          </div>
        </Sheet>
      )}

      {v.phase === 'huddle' && v.huddle && <HuddleOverlay s={s} v={v} />}

      {pocket && (
        <div class="pocket" onDblClick={() => setPocket(false)}>
          <div class="pocket-clock">{fmtClock(clockMs)}</div>
          {pingIn != null && <div class="pocket-sub">Ping in {fmtClock(pingIn)}</div>}
          <div class="pocket-sub">{role.label}</div>
          <HoldButton kind="ghost" ms={700} onHold={() => setPocket(false)}>
            Hold to wake
          </HoldButton>
        </div>
      )}
    </div>
  );
}

function latestPerRunner(v: PlayerView) {
  const best = new Map<string, PlayerView['pings'][number]>();
  for (const p of v.pings) {
    const b = best.get(p.pid);
    if (!b || p.n > b.n) best.set(p.pid, p);
  }
  return [...best.values()].filter((p) => v.players.find((x) => x.id === p.pid)?.status === 'free');
}

// ---------- the main button ----------
function MainAction({ v, g, openCode, openMyQr, openAgent }: { v: PlayerView; g: number; openCode: () => void; openMyQr: () => void; openAgent: () => void }) {
  const role = roleOf(v);
  const y = v.you;
  if (role.key === 'runner') {
    return (
      <Btn kind="runner" icon="tag" onClick={openCode} disabled={v.phase !== 'hunt' || !!v.paused}>
        {v.phase === 'headstart' ? 'Head start: hide!' : 'Got tagged? Scan'}
      </Btn>
    );
  }
  if (role.key === 'tagger') {
    return (
      <Btn kind="tagger" icon="tag" onClick={openMyQr} disabled={!y.tagCode}>
        {v.phase === 'headstart' ? 'Your tag QR' : 'Show tag QR'}
      </Btn>
    );
  }
  if (role.key === 'agent') {
    const cdLeft = y.canTagG != null ? y.canTagG - g : 0;
    return (
      <Btn kind="tagger" icon="tag" onClick={openAgent} disabled={v.phase !== 'hunt' || cdLeft > 0}>
        {cdLeft > 0 ? `Tag ready in ${fmtClock(cdLeft)}` : 'Secret tag'}
      </Btn>
    );
  }
  if (role.key === 'crew' || role.key === 'ghost') {
    return (
      <div class="dock-note">
        Quests {v.counts.questsDone}/{v.counts.questsTotal}. Stand on a quest spot for {RULES.questHoldSec} s.
      </div>
    );
  }
  return <div class="dock-note">{role.key === 'out' ? "You're out. Watching live." : role.label === 'Referee' ? 'Refereeing live. Players and tags are in Menu.' : 'Spectating live.'}</div>;
}

// ---------- extra row: tag code, quests, drops, powers ----------
function Extras({ s, v, g, fix, onPowers }: { s: SessionBase; v: PlayerView; g: number; fix: { lat: number; lng: number } | null; onPowers: () => void }) {
  const y = v.you;
  const role = roleOf(v);
  const units = v.settings.units;
  const items: JSX.Element[] = [];
  if ((role.key === 'crew' || role.key === 'ghost' || role.key === 'agent') && fix) {
    const open = v.quests.filter((q) => !q.done);
    const near = open.map((q) => ({ q, d: haversine(fix, q.at) })).sort((a, b) => a.d - b.d)[0];
    if (near) {
      const hold = RULES.questHoldSec * 1000;
      const working = near.q.workBy === v.me && near.q.workSince != null;
      const done = working ? Math.max(0, g - near.q.workSince!) : 0;
      const other = !working && near.q.workBy && near.d <= RULES.questRadiusM + 10 ? playerName(v, near.q.workBy) : null;
      items.push(
        <span class={`xchip quest ${working ? 'is-working' : ''}`}>
          <Icon name="flag" size={14} /> {near.q.name} ·{' '}
          {working ? `stay ${Math.max(1, Math.ceil((hold - done) / 1000))} s` : other ? `${other} is on it` : `${formatDistance(near.d, units)} ${dir(bearing(fix, near.q.at))}`}
          {working && <span class="xbar" style={{ width: `${Math.min(100, (done / hold) * 100)}%` }} />}
        </span>,
      );
    }
  }
  if (fix && v.drops.length && y.status === 'free') {
    const mine = v.drops.filter((d) => d.for === 'any' || d.for === y.team);
    const near = mine.map((d) => ({ d, m: haversine(fix, d.at) })).sort((a, b) => a.m - b.m)[0];
    if (near) {
      const hold = RULES.dropHoldSec * 1000;
      const claiming = near.d.claimBy === v.me && near.d.claimSince != null;
      const done = claiming ? Math.max(0, g - near.d.claimSince!) : 0;
      items.push(
        <span class={`xchip drop ${claiming ? 'is-working' : ''}`}>
          <Icon name="star" size={14} /> {claiming ? `Grabbing drop · stay ${Math.max(1, Math.ceil((hold - done) / 1000))} s` : `Drop ${formatDistance(near.m, units)} ${dir(bearing(fix, near.d.at))}`}
          {claiming && <span class="xbar" style={{ width: `${Math.min(100, (done / hold) * 100)}%` }} />}
        </span>,
      );
    }
  }
  if (y.powers.length)
    items.push(
      <button class="xchip power" onClick={onPowers}>
        {y.powers.map((p) => (
          <Icon name={p} size={16} />
        ))}{' '}
        Use power
      </button>,
    );
  if (!items.length) return null;
  return <div class="extras">{items}</div>;
}

// ---------- sheets ----------
function Keypad({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (v: string) => void }) {
  return (
    <>
      <div class="code-slots" aria-live="polite">
        {[0, 1, 2].map((i) => (
          <span class={`slot ${value[i] ? 'filled' : ''}`}>{value[i] ?? ''}</span>
        ))}
      </div>
      <div class="keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k) =>
          k === '' ? (
            <span />
          ) : (
            <button class="key" disabled={disabled} onClick={() => onChange(k === '⌫' ? value.slice(0, -1) : (value + k).slice(0, 3))}>
              {k}
            </button>
          ),
        )}
      </div>
    </>
  );
}

/** Runner: scan the tagger's QR code to confirm the tag, or type the PIN under it. */
function ScanSheet({ s, v, g, onClose }: { s: SessionBase; v: PlayerView; g: number; onClose: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [cam, setCam] = useState<'starting' | 'on' | 'off'>(cameraSupported() ? 'starting' : 'off');
  const [camError, setCamError] = useState<unknown>(null);
  const [tries, setTries] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const busyRef = useRef(false);
  const lastBad = useRef('');
  const locked = v.you.codeLockG != null && v.you.codeLockG > g;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  const submit = async (c: string, qr: boolean) => {
    if (busyRef.current || lockedRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const r = await act(s, { t: 'scanTag', code: c, qr }, false);
    busyRef.current = false;
    setBusy(false);
    if (r.ok) {
      cue('tag');
      onClose();
    } else setCode('');
    return r;
  };

  useEffect(() => {
    if (cam !== 'starting' || !video.current) return;
    let scan: { stop(): void } | null = null;
    let dead = false;
    startQrScan(video.current, (text) => {
      const pin = pinFromQr(text);
      // The same wrong code stays in view: only report it once.
      if (!pin || pin === lastBad.current) return;
      void submit(pin, true).then((r) => {
        if (r && !r.ok) lastBad.current = pin;
      });
    })
      .then((sc) => {
        if (dead) sc.stop();
        else {
          scan = sc;
          setCam('on');
        }
      })
      .catch((e) => {
        if (dead) return;
        setCamError(e);
        if (tries > 0) showMediaProblem(e, 'camera');
        setCam('off');
      });
    return () => {
      dead = true;
      scan?.stop();
    };
  }, [tries]);
  const retryCam = () => {
    setCam('starting');
    setTries((n) => n + 1);
  };

  const type = (n: string) => {
    if (busy || locked) return;
    setCode(n);
    if (n.length === 3) void submit(n, false);
  };
  return (
    <Sheet title="Scan the tagger's QR" onClose={onClose}>
      <div class="scan">
        {cam !== 'off' ? (
          <div class="scan-view">
            <video ref={video} muted playsInline />
            <span class="scan-frame" />
          </div>
        ) : (
          <div class="scan-nocam">
            <p class="muted small">{camError ? mediaMessage(camError, 'camera').text : 'Camera not available.'}</p>
            {camError ? (
              <button type="button" class="allow-btn" onClick={retryCam}>
                Try the camera again
              </button>
            ) : null}
          </div>
        )}
        {locked && <p class="form-error">Too many wrong codes. Try again in {fmtClock(v.you.codeLockG! - g)}.</p>}
        <p class="scan-or">Or type the PIN under their QR</p>
        <div class="code-entry">
          <Keypad value={code} disabled={busy || locked} onChange={type} />
        </div>
      </div>
    </Sheet>
  );
}

/** Tagger: the QR code the runner scans, with the PIN under it as a backup. */
function MyQrSheet({ v, onClose }: { v: PlayerView; onClose: () => void }) {
  const pin = v.you.tagCode;
  // Close by itself once this tagger is no longer tagging (round over, caught in another mode).
  useEffect(() => {
    if (!pin) onClose();
  }, [pin]);
  if (!pin) return null;
  return (
    <Sheet title="Your tag QR" onClose={onClose}>
      <div class="myqr">
        <QrCode text={tagQrText(pin)} size={248} />
        <div class="myqr-pin">
          PIN <b>{pin}</b>
        </div>
      </div>
    </Sheet>
  );
}

function AgentSheet({ s, v, g, onClose }: { s: SessionBase; v: PlayerView; g: number; onClose: () => void }) {
  const loc = useLocator();
  const fix = loc.fix;
  const live = s.livePositions();
  const range = v.settings.undercover.tagRangeM;
  const targets = v.players
    .filter((p) => p.id !== v.me && p.status === 'free' && !p.agent && p.team)
    .map((p) => {
      const l = live.find((x) => x.pid === p.id);
      return { p, d: l && fix ? haversine(fix, l) : Infinity };
    })
    .sort((a, b) => a.d - b.d);
  const cd = v.you.canTagG != null ? v.you.canTagG - g : 0;
  return (
    <Sheet title="Secret tag" onClose={onClose}>
      <p class="muted small">Get within {range} m.</p>
      <ul class="pick-list">
        {targets.map(({ p, d }) => (
          <li>
            <button
              class="pick"
              disabled={cd > 0 || d > range * 2.5}
              onClick={async () => {
                const r = await act(s, { t: 'utag', target: p.id }, false);
                if (r.ok) onClose();
              }}
            >
              <Avatar emoji={p.emoji} color={p.color} size={34} />
              <span class="grow">{p.name}</span>
              <span class={d <= range ? 'good' : 'muted'}>{isFinite(d) ? formatDistance(d, v.settings.units) : '—'}</span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

function PowersSheet({ s, v, onClose }: { s: SessionBase; v: PlayerView; onClose: () => void }) {
  return (
    <Sheet title="Your powers" onClose={onClose}>
      <ul class="pick-list">
        {v.you.powers.map((p: PowerId) => (
          <li>
            <div class="power-row">
              <span class="power-ic">
                <Icon name={p} size={26} />
              </span>
              <span class="grow">
                <b>{POWER_INFO[p].name}</b>
                <small>{POWER_INFO[p].desc}</small>
              </span>
              <Btn
                kind={v.you.team === 'tagger' ? 'tagger' : 'runner'}
                onClick={async () => {
                  const r = await act(s, { t: 'power', power: p }, false);
                  if (r.ok) onClose();
                }}
              >
                Use
              </Btn>
            </div>
          </li>
        ))}
      </ul>
      {!v.you.powers.length && <p class="muted">No powers yet.</p>}
    </Sheet>
  );
}

function PlayersSheet({ s, v, onClose }: { s: SessionBase; v: PlayerView; onClose: () => void }) {
  const isHost = v.hostId === v.me;
  const [sel, setSel] = useState<string | null>(null);
  const groups: { title: string; list: PublicPlayer[] }[] = v.settings.mode === 'undercover'
    ? [
        { title: 'Still in', list: v.players.filter((p) => p.status === 'free' && p.team) },
        { title: 'Out', list: v.players.filter((p) => p.status !== 'free' || !p.team) },
      ]
    : [
        { title: 'Runners', list: v.players.filter((p) => p.team === 'runner') },
        { title: 'Taggers', list: v.players.filter((p) => p.team === 'tagger') },
        { title: 'Watching', list: v.players.filter((p) => !p.team) },
      ];
  const selected = v.players.find((p) => p.id === sel);
  return (
    <Sheet title="Players" onClose={onClose} tall>
      {groups
        .filter((gp) => gp.list.length)
        .map((gp) => (
          <>
            <h4>
              {gp.title} · {gp.list.length}
            </h4>
            <ul class="player-list">
              {gp.list.map((p) => (
                <li>
                  <button class="player-row" disabled={!isHost || p.id === v.me} onClick={() => setSel(p.id)}>
                    <Avatar emoji={p.emoji} color={p.color} size={34} ring={p.help ? '#FF2D2D' : undefined} />
                    <span class="pr-name">
                      {p.name}
                      {p.id === v.me && <small> (you)</small>}
                      {p.isHost && <Icon name="crown" size={14} class="crown" />}
                    </span>
                    <span class="pr-side">
                      {p.tags > 0 && <span class="pill">{p.tags} tag{p.tags === 1 ? '' : 's'}</span>}
                      {isHost && p.battery != null && p.battery <= 20 && (
                        <span class={`pill pill-battery ${p.battery <= 10 ? 'low' : ''}`} title="Battery">
                          <Icon name="battery" size={13} /> {p.battery}%
                        </span>
                      )}
                      {isHost && p.id === v.backup && <span class="pill">Backup</span>}
                      <span class={`pill st-${p.status}`}>{p.status === 'free' ? (p.help ? 'Needs help' : p.infected ? 'Infected' : 'In') : p.status === 'caught' ? 'Out' : p.status === 'ghost' ? 'Ghost' : 'Left'}</span>
                      <span class={`conn-dot ${p.connected ? 'on' : ''}`} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ))}
      {selected && isHost && (
        <div class="host-actions">
          <div class="field-label">Host: {selected.name}</div>
          <div class="row gap wrap">
            {selected.status === 'free' && selected.team === 'runner' && v.settings.mode !== 'undercover' && (
              <Btn
                kind="tagger"
                onClick={() => {
                  void act(s, { t: 'hostTag', pid: selected.id });
                  setSel(null);
                }}
              >
                Mark as tagged
              </Btn>
            )}
            {(selected.status === 'caught' || selected.status === 'ghost' || selected.infected) && (
              <Btn
                kind="ghost"
                onClick={() => {
                  void act(s, { t: 'undoTag', pid: selected.id });
                  setSel(null);
                }}
              >
                Undo tag
              </Btn>
            )}
            <HoldButton
              onHold={() => {
                void act(s, { t: 'kick', pid: selected.id }, `${selected.name} was removed. New players now need your OK.`);
                setSel(null);
              }}
            >
              Hold to remove
            </HoldButton>
          </div>
        </div>
      )}
    </Sheet>
  );
}

function HelpSheet({ s, v, onClose }: { s: SessionBase; v: PlayerView; onClose: () => void }) {
  const loc = useLocator();
  const f = loc.fix;
  const on = v.you.help;
  const coords = f ? `${f.lat.toFixed(5)}, ${f.lng.toFixed(5)}` : 'No location yet';
  return (
    <Sheet title="Get help" onClose={onClose} class="help-sheet">
      <p>
        <b>In danger or hurt?</b> Call the emergency services first.
      </p>
      <div class="row gap">
        <a class="btn btn-danger btn-big grow" href="tel:999">
          <Icon name="phone" /> Call 999
        </a>
        <a class="btn btn-ghost btn-big" href="tel:112">
          112
        </a>
      </div>
      <div class="where">
        <div class="field-label">Your location</div>
        <div class="where-coords">{coords}</div>
        {f && <div class="muted small">Plus Code {plusCode(f.lat, f.lng)} · ±{Math.round(f.acc)} m</div>}
        {f && (
          <Btn
            kind="quiet"
            icon="copy"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(`${coords} (Plus Code ${plusCode(f.lat, f.lng)})`);
                app.toast('Location copied', 'good', 1800);
              } catch {}
            }}
          >
            Copy
          </Btn>
        )}
      </div>
      {v.phase !== 'over' && (
        <>
          {!on ? (
            <HoldButton icon="help" onHold={() => void act(s, { t: 'help', on: true }, 'Everyone has been alerted. The round is paused.')}>
              Hold to alert everyone and pause
            </HoldButton>
          ) : (
            <Btn kind="primary" big block icon="check" onClick={() => void act(s, { t: 'help', on: false }, false)}>
              I'm OK now
            </Btn>
          )}
          <p class="muted small">Alerting pauses the round for everyone and shows your location to every player until you say you're OK.</p>
        </>
      )}
      <ul class="safety-list">
        <li>Never run into roads. Stop and look at every crossing.</li>
        <li>Stay out of private property, building sites, railways and water.</li>
        <li>Play in daylight or well-lit areas, and stick together after dark.</li>
      </ul>
    </Sheet>
  );
}

/** Name of a team call room (the team key the call is sealed with). */
export function roomName(room: string | null): string {
  return room === 'T' ? 'Taggers' : room === 'R' ? 'Runners' : room === 'A' ? 'Crew' : room === 'G' ? 'Ghosts' : 'Spectators';
}

const JOIN_ERR: Record<string, string> = {
  unsupported: "This browser can't do voice chat. Try Chrome, or the Tag Quest app.",
  'no-room': 'Voice chat opens when the round starts.',
  full: `The call is full (${MAX_IN_CALL} people).`,
};

async function joinCall(call: TeamCall) {
  const r = await call.join();
  if (r === 'no-mic') showMediaProblem(call.micError, 'mic');
  else if (r !== 'ok') app.toast(JOIN_ERR[r] ?? "Couldn't join the call.", 'bad', 4000);
}

/** The team call: who is in it, and join / mute / leave. */
function CallPanel({ v, call }: { v: PlayerView; call: TeamCall }) {
  useTeamCall(call);
  const others = call.others();
  const full = others.length >= MAX_IN_CALL - 1;
  const label = roomName(call.room);
  return (
    <div class={`call-panel ${call.joined ? 'on' : ''}`}>
      <div class="call-head">
        <div>
          <b>{label} voice chat</b>
          <div class="muted small">
            {call.joined ? 'In the call' : others.length ? `${others.length} in the call now` : 'Nobody in the call yet'}
          </div>
        </div>
        {call.joined ? (
          <div class="row gap-s">
            <button class={`icon-btn solid ${call.muted ? 'muted-on' : ''}`} aria-label={call.muted ? 'Unmute' : 'Mute'} onClick={() => call.setMuted(!call.muted)}>
              <Icon name={call.muted ? 'micOff' : 'mic'} />
            </button>
            <button class="icon-btn solid hangup" aria-label="Leave the call" onClick={() => call.leave()}>
              <Icon name="hangup" />
            </button>
          </div>
        ) : (
          <Btn icon="phone" disabled={call.joining || full} onClick={() => void joinCall(call)}>
            {call.joining ? 'Joining…' : full ? 'Full' : 'Join'}
          </Btn>
        )}
      </div>
      {(others.length > 0 || call.joined) && (
        <div class="call-people">
          {call.joined && (
            <span class={`call-person ${call.speaking() ? 'talking' : ''}`}>
              <Avatar emoji={v.players.find((p) => p.id === v.me)?.emoji} color={v.players.find((p) => p.id === v.me)?.color ?? '#3D7BFF'} size={30} />
              <small>You{call.muted ? ' (muted)' : ''}</small>
            </span>
          )}
          {others.map((o) => {
            const p = v.players.find((x) => x.id === o.pid);
            const st = call.joined ? (o.state === 'connected' ? '' : o.state === 'failed' ? " · can't connect" : ' · connecting') : '';
            return (
              <span class={`call-person ${o.speaking ? 'talking' : ''} ${call.joined && o.state === 'failed' ? 'failed' : ''}`}>
                <Avatar emoji={p?.emoji} color={p?.color ?? '#3D7BFF'} size={30} />
                <small>
                  {p?.name ?? 'Someone'}
                  {o.muted ? ' (muted)' : ''}
                  {st}
                </small>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** A slim bar over the map while you're in your team's call, so mute and leave are one tap away. */
export function CallBar({ v, call, onOpen }: { v: PlayerView; call: TeamCall | null; onOpen: () => void }) {
  useTeamCall(call);
  if (!call?.joined) return null;
  const talking = call.others().filter((o) => o.speaking);
  const who = talking.length ? talking.map((o) => playerName(v, o.pid)).join(', ') : call.speaking() ? 'You' : null;
  return (
    <div class="call-bar">
      <button class="call-bar-main" onClick={onOpen}>
        <span class={`live-dot ${who ? 'talking' : ''}`} />
        <span>
          <b>{roomName(call.room)} call</b> · {call.others().length + 1} in
          {who ? <small> · {who} talking</small> : null}
        </span>
      </button>
      <button class={`icon-btn ${call.muted ? 'muted-on' : ''}`} aria-label={call.muted ? 'Unmute' : 'Mute'} onClick={() => call.setMuted(!call.muted)}>
        <Icon name={call.muted ? 'micOff' : 'mic'} size={18} />
      </button>
      <button class="icon-btn hangup" aria-label="Leave the call" onClick={() => call.leave()}>
        <Icon name="hangup" size={18} />
      </button>
    </div>
  );
}

/** The host's voice broadcast: hold to record up to 10 seconds; every phone in the game plays it. */
function BroadcastButton({ s }: { s: SessionBase }) {
  const [rec, setRec] = useState<VoiceRecorder | null>(null);
  const recRef = useRef<VoiceRecorder | null>(null);
  const asking = useRef(false);
  const startRec = async () => {
    if (asking.current) return;
    const r = new VoiceRecorder();
    recRef.current = r;
    // The first time, the prompt takes over the screen mid-hold: only ask, then hold again to talk.
    if (!(await mediaAllowed('mic'))) {
      recRef.current = null;
      asking.current = true;
      try {
        await askMedia('mic');
        app.toast('Microphone on. Hold the button to talk.', 'good');
      } catch (e) {
        showMediaProblem(e, 'mic');
      }
      asking.current = false;
      return;
    }
    if (recRef.current !== r) return; // a quick tap: already let go
    const ok = await r.start(() => void stopRec());
    if (!ok) {
      recRef.current = null;
      showMediaProblem(r.error, 'mic');
      return;
    }
    if (recRef.current === r) setRec(r);
    else void r.stop(); // let go before the mic started
  };
  const stopRec = async () => {
    const r = recRef.current;
    recRef.current = null;
    setRec(null);
    if (!r) return;
    const clip = await r.stop();
    if (clip) {
      s.sendVoice(clip);
      app.toast('Voice message sent to everyone', 'good', 1800);
    } else app.toast('Hold the button while you talk', 'info', 1800);
  };
  if (!voiceSupported()) return null;
  return (
    <button
      type="button"
      class={`broadcast-btn ${rec ? 'rec' : ''}`}
      aria-label="Hold to broadcast to everyone"
      onPointerDown={(e) => {
        e.preventDefault();
        void startRec();
      }}
      onPointerUp={() => void stopRec()}
      onPointerCancel={() => void stopRec()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Icon name="megaphone" size={18} /> {rec ? 'Recording… let go to send' : 'Hold to talk to everyone'}
    </button>
  );
}

type RadioTab = 'all' | 'team';

function RadioSheet({ s, v, call, onClose }: { s: SessionBase; v: PlayerView; call: TeamCall | null; onClose: () => void }) {
  const [text, setText] = useState('');
  const [tab, setTab] = useState<RadioTab>(() => (call?.joined ? 'team' : 'all'));
  const list = useRef<HTMLDivElement>(null);
  const role = roleOf(v);
  const isHost = v.hostId === v.me;
  const chipsKey = role.key === 'tagger' || role.key === 'agent' ? 'tagger' : role.key === 'runner' || role.key === 'crew' ? 'runner' : 'spec';
  const chips = QUICK_CHIPS[chipsKey];
  const undercover = v.settings.mode === 'undercover';
  const watching = !v.you.team || v.you.status === 'caught' || v.you.status === 'ghost' || v.you.status === 'left';
  // In Undercover the crew's team text is everyone's text (agents bluff in the open); the call is still the crew's.
  const teamText = !(undercover && !watching);
  const room = call?.room ?? s.voiceRoom();
  const items = v.feed.filter((f: FeedItem) => (tab === 'all' ? f.kind !== 'chat' || f.to === 'all' : f.kind === 'chat' && f.to !== 'all'));

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [v.feed.length, tab]);

  const send = async (t: string) => {
    const clean = t.trim();
    if (!clean) return;
    const r = await act(s, { t: 'radio', text: clean, ch: tab === 'all' ? 'all' : 'team' }, false);
    if (r.ok) setText('');
  };

  return (
    <Sheet title="Radio" onClose={onClose} tall class="radio-sheet">
      <div class="radio-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'all'} class={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>
          <Icon name="megaphone" size={16} /> Everyone
        </button>
        <button role="tab" aria-selected={tab === 'team'} class={tab === 'team' ? 'on' : ''} onClick={() => setTab('team')}>
          <Icon name="people" size={16} /> {roomName(room)}
          {call?.joined && <span class="live-dot" />}
        </button>
      </div>
      {tab === 'team' && call && <CallPanel v={v} call={call} />}
      <div class="radio-log" ref={list}>
        {items.length === 0 && (
          <p class="muted">{tab === 'all' ? 'No messages yet.' : teamText ? `Only ${roomName(room).toLowerCase()} see messages here.` : 'In Undercover, typed messages go to everyone: use the Everyone tab.'}</p>
        )}
        {items.map((f: FeedItem) => (f.kind === 'chat' ? <ChatLine v={v} f={f} /> : <LogLine f={f} />))}
      </div>
      {tab === 'all' && isHost && <BroadcastButton s={s} />}
      {(tab === 'all' || teamText) && (
        <>
          {tab === 'team' && (
            <div class="chips">
              {chips.map((c) => (
                <button class="chip chip-quick" onClick={() => void send(c)}>
                  {c}
                </button>
              ))}
            </div>
          )}
          <form
            class="radio-input"
            onSubmit={(e) => {
              e.preventDefault();
              void send(text);
            }}
          >
            <input value={text} maxLength={200} placeholder={tab === 'all' ? 'Message everyone' : `Message ${roomName(room).toLowerCase()}`} onInput={(e) => setText((e.target as HTMLInputElement).value)} enterKeyHint="send" />
            <button type="submit" class="icon-btn solid" aria-label="Send" disabled={!text.trim()}>
              <Icon name="send" />
            </button>
          </form>
        </>
      )}
    </Sheet>
  );
}

function ChatLine({ v, f }: { v: PlayerView; f: FeedItem }) {
  const p = v.players.find((x) => x.id === f.from);
  const mine = f.from === v.me;
  return (
    <div class={`chat ${mine ? 'mine' : ''}`}>
      {!mine && <Avatar emoji={p?.emoji} color={p?.color ?? '#3D7BFF'} size={28} />}
      <div class="bubble">
        {!mine && <b>{p?.name ?? 'Someone'}</b>}
        <span>{f.text}</span>
      </div>
      <time>{f.g >= 0 ? fmtClock(f.g) : ''}</time>
    </div>
  );
}

function LogLine({ f }: { f: FeedItem }) {
  return (
    <div class={`log tone-${f.tone ?? 'info'}`}>
      <time>{f.g >= 0 ? fmtClock(f.g) : '·'}</time>
      <span>{f.text}</span>
    </div>
  );
}

