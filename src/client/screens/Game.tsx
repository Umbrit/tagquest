// One game session: connects the phone's sensors to the session and picks the screen
// (connecting, lobby, round, round over) from the referee's view.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { FeedItem, LatLng } from '../../engine/types';
import type { SessionBase } from '../../net/session';
import { app, useApp } from '../state';
import { locator } from '../device/locator';
import { cue, keepAwake, type Cue } from '../device/feedback';
import { holdGameOpen } from '../device/native';
import { playClip } from '../device/voice';
import { haversine } from '../../engine/geo';
import { formatCode } from '../../engine/words';
import { AppIcon, Btn, Icon } from '../ui/kit';
import { Lobby } from './Lobby';
import { Round } from './Round';
import { Over } from './Over';
import { RoleReveal } from './RoleReveal';
import { playerName, useSession } from '../hooks';

const LIVE = new Set(['headstart', 'hunt', 'huddle']);

function cueFor(f: FeedItem, me: string): Cue | null {
  if (f.kind === 'chat') return f.from && f.from !== me ? 'msg' : null;
  if (!f.alert) return null;
  if (f.kind === 'ping') return f.tone === 'urgent' ? 'pinged' : 'ping';
  if (f.kind === 'tag') return 'tag';
  if (f.kind === 'zone' || f.kind === 'warn') return f.tone === 'good' ? 'good' : 'zone';
  if (f.kind === 'phase') return 'start';
  if (f.tone === 'urgent') return 'urgent';
  if (f.tone === 'good') return 'good';
  return 'msg';
}

export function Game({ s }: { s: SessionBase }) {
  useApp();
  useSession(s);
  const v = s.view;
  const [unread, setUnread] = useState(0);
  const [radioOpen, setRadioOpen] = useState(false);
  const radioOpenRef = useRef(false);
  radioOpenRef.current = radioOpen;
  const lastFeed = useRef(-1);
  const trail = useRef<LatLng[]>([]);
  const trailRound = useRef<string>('');
  const [roleSeen, setRoleSeen] = useState<string>(() => sessionStorage.getItem('tq.roleSeen') ?? '');

  // Sensors: GPS on, screen kept awake. In the Android app, the game also keeps going with the screen off.
  useEffect(() => {
    locator.start();
    keepAwake(app.prefs.keepAwake);
    const release = holdGameOpen(
      () => s.view,
      (fn) => s.subscribe(fn),
    );
    return () => {
      keepAwake(false);
      release();
    };
  }, []);

  // Share location with the referee, only while a round is running.
  useEffect(() => {
    const push = () => {
      const view = s.view;
      const f = locator.fix;
      if (!view || !f || !LIVE.has(view.phase)) return;
      s.sendFix(f);
      // Record this phone's own trail for the round card.
      const key = `${view.code}:${view.round}`;
      if (trailRound.current !== key) {
        trailRound.current = key;
        trail.current = [];
      }
      const last = trail.current[trail.current.length - 1];
      if (!last || haversine(last, f) >= 8) trail.current.push({ lat: +f.lat.toFixed(6), lng: +f.lng.toFixed(6) });
    };
    const unsub = locator.subscribe(push);
    // Standing still: some phones stop reporting, so re-send the latest fix every few seconds.
    const id = setInterval(() => {
      const f = locator.fix;
      const view = s.view;
      if (!f || !view || !LIVE.has(view.phase)) return;
      if (Date.now() - f.t < 120_000 && !locator.error) s.sendFix({ ...f, t: Math.max(f.t, Date.now() - 2000) });
    }, 4000);
    return () => {
      unsub();
      clearInterval(id);
    };
  }, [s]);

  // Voice clips from teammates.
  useEffect(() => {
    s.onVoice = (clip) => {
      const view = s.view;
      app.toast(`🎙 ${view ? playerName(view, clip.from) : 'Teammate'}`, 'info', 2500);
      playClip(clip);
    };
    return () => {
      s.onVoice = undefined;
    };
  }, [s]);

  // Alerts: new feed items become pop-ups, sounds and vibrations.
  useEffect(() => {
    if (!v) return;
    let maxId = lastFeed.current;
    const fresh: FeedItem[] = [];
    for (const f of v.feed) {
      if (f.id > lastFeed.current) fresh.push(f);
      maxId = Math.max(maxId, f.id);
    }
    const first = lastFeed.current < 0;
    lastFeed.current = maxId;
    if (first) return; // don't replay history when (re)joining
    let played: Cue | null = null;
    let chats = 0;
    // The results screen says who won: keep it clear of pop-ups.
    const quiet = v.phase === 'over';
    if (quiet && app.toasts.length) {
      app.toasts = [];
      app.emit();
    }
    // The huddle card already says who called it and how the vote went.
    const huddleCard = v.phase === 'huddle' && !!v.huddle;
    for (const f of fresh) {
      if (f.kind === 'chat') {
        if (f.from !== v.me) chats++;
      } else if (f.alert && !quiet && !(huddleCard && f.kind === 'huddle')) app.toast(f.text, f.tone);
      const c = cueFor(f, v.me);
      if (c && !played) played = c;
    }
    if (played) cue(played);
    if (chats && !radioOpenRef.current) setUnread((n) => n + chats);
  }, [v?.feed]);

  // Keep this phone's trail with the round history.
  useEffect(() => {
    if (v?.phase === 'over' && v.result && trail.current.length > 1) {
      app.attachTrail(`${v.code}:${v.round}:${v.result.endedAt}`, trail.current.slice(0, 400));
    }
  }, [v?.phase, v?.result?.endedAt]);

  const st = s.status.state;

  if (st === 'closed' && (!v || v.phase !== 'over')) {
    return (
      <div class="screen center-screen">
        <AppIcon size={72} />
        <h2>{/removed/.test(s.status.detail ?? '') ? 'Removed from the game' : 'Game over'}</h2>
        <p class="muted">{s.status.detail ?? 'This game has ended.'}</p>
        <Btn big onClick={() => app.endSession(false)}>
          Back to home
        </Btn>
      </div>
    );
  }

  if (!v) {
    const failed = st === 'error';
    return (
      <div class="screen center-screen">
        <div class={`finder ${failed ? 'is-failed' : ''}`}>
          <AppIcon size={84} />
          {!failed && <span class="finder-ring" />}
        </div>
        <div class="code-big">{formatCode(s.code)}</div>
        <h2>{failed ? "Can't find that game" : 'Joining…'}</h2>
        <p class="muted">{s.status.detail ?? 'Connecting…'}</p>
        {!failed && s.status.relays != null && (
          <p class="muted small">
            <Icon name="radio" size={14} /> {s.status.relays}/{s.status.relaysTotal ?? '?'} relays connected
          </p>
        )}
        <div class="row gap">
          {failed && (
            <Btn
              icon="shuffle"
              onClick={() => {
                const code = s.code;
                void app.join(code);
              }}
            >
              Try again
            </Btn>
          )}
          <Btn kind="ghost" onClick={() => app.endSession(true)}>
            Cancel
          </Btn>
        </div>
      </div>
    );
  }

  const roleKey = `${v.code}:${v.round}`;
  const showReveal = LIVE.has(v.phase) && v.you.team && roleSeen !== roleKey && v.phase !== 'huddle';
  const dismissReveal = () => {
    sessionStorage.setItem('tq.roleSeen', roleKey);
    setRoleSeen(roleKey);
  };

  return (
    <>
      {v.phase === 'lobby' && <Lobby s={s} v={v} />}
      {LIVE.has(v.phase) && (
        <Round
          s={s}
          v={v}
          trail={trail.current}
          unread={unread}
          radioOpen={radioOpen}
          setRadioOpen={(o) => {
            setRadioOpen(o);
            if (o) setUnread(0);
          }}
        />
      )}
      {v.phase === 'over' && <Over s={s} v={v} trail={trail.current} />}
      {showReveal && <RoleReveal v={v} onDone={dismissReveal} />}
    </>
  );
}
