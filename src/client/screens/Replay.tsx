// Round replay: everyone's route on the real map, played back with a scrubber. Tags show where and when
// they happened, and the zone shrinks or jumps as it did in the round.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { LatLng, LivePos, PublicPlayer, Replay, ZoneShape } from '../../engine/types';
import { describeCatch } from '../../engine/room';
import { MapView, type MapApi } from '../map/MapView';
import { maskFC, marksFC, nogoFC, playersFC, trailFC, zoneFC } from '../map/geojson';
import { Avatar, Btn, Icon, Segmented, fmtClock } from '../ui/kit';
import { mapTheme } from '../hooks';

const SPEEDS = ['10', '30', '60'] as const;
type Speed = (typeof SPEEDS)[number];

/** Where a player was at time t (seconds), between their two nearest route points. */
export function posAt(pts: [number, number, number][], t: number): LatLng | null {
  if (!pts.length || t < pts[0][0]) return null;
  let i = 0;
  while (i + 1 < pts.length && pts[i + 1][0] <= t) i++;
  const a = pts[i];
  const b = pts[i + 1];
  if (!b) return { lat: a[1], lng: a[2] };
  const k = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]);
  return { lat: a[1] + (b[1] - a[1]) * k, lng: a[2] + (b[2] - a[2]) * k };
}

export function ReplayView({ replay: r, nogo, onClose }: { replay: Replay; nogo?: ZoneShape[]; onClose: () => void }) {
  const total = Math.max(1, Math.round((r.end - r.start) / 1000));
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>('30');
  const [focus, setFocus] = useState<string | null>(null);
  const api = useRef<MapApi | null>(null);
  const [ready, setReady] = useState(false);
  const theme = mapTheme();

  // Play: move the clock on smoothly at the chosen speed; stop at the end.
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setT((x) => {
        const n = Math.min(total, x + dt * Number(speed));
        if (n >= total) setPlaying(false);
        return n;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, total]);

  const people: PublicPlayer[] = useMemo(
    () =>
      r.players.map(
        (p) =>
          ({ id: p.pid, name: p.name, emoji: p.emoji, color: p.color, team: p.team, pref: 'random', forced: null, status: 'free', isHost: false, connected: true, tags: 0, help: false }) as PublicPlayer,
      ),
    [r],
  );
  const caughtAt = useMemo(() => new Map(r.tags.map((x) => [x.pid, x.t])), [r]);

  // Everything on the map at time t.
  useEffect(() => {
    const m = api.current;
    if (!m) return;
    const zone = [...r.zones].reverse().find((z) => z.t <= t)?.shape ?? r.zones[0]?.shape ?? null;
    m.setData('tq-zone', zoneFC(zone));
    m.setData('tq-mask', maskFC(zone));
    m.setData('tq-nogo', nogoFC(r.nogo ?? nogo));
    const shown = focus ? r.players.filter((p) => p.pid === focus) : r.players;
    // In Infection a tagged runner joins the hunt: the rest of their route turns tagger pink.
    const infectedAt = (pid: string) => (r.mode === 'infection' ? caughtAt.get(pid) : undefined);
    const ll = (x: [number, number, number]) => ({ lat: x[1], lng: x[2] });
    m.setData(
      'tq-trail',
      trailFC(
        shown.flatMap((p) => {
          const pts = p.pts.filter((x) => x[0] <= t);
          const base = p.team === 'tagger' || p.agent ? '#FF4F7B' : '#19D3FF';
          const at = infectedAt(p.pid);
          if (at == null || at > t) return [{ pts: pts.map(ll), color: base }];
          const cut = pts.findIndex((x) => x[0] >= at);
          const before = cut < 0 ? pts : pts.slice(0, cut);
          const after = cut < 0 ? [] : pts.slice(cut);
          const here = posAt(p.pts, at);
          return [
            { pts: [...before.map(ll), ...(here ? [here] : [])], color: base },
            { pts: [...(here ? [here] : []), ...after.map(ll)], color: '#FF4F7B' },
          ];
        }),
      ),
    );
    const now = Date.now();
    const live: LivePos[] = [];
    for (const p of shown) {
      const at = posAt(p.pts, t);
      const out = caughtAt.has(p.pid) && t >= caughtAt.get(p.pid)!;
      // In Classic and Surge a tagged runner is out: their pin goes, the tag mark stays.
      if (at && !(out && (r.mode === 'classic' || r.mode === 'surge'))) live.push({ pid: p.pid, lat: at.lat, lng: at.lng, acc: 5, t: now, why: 'everyone' });
    }
    const teamNow = people.map((p) => (infectedAt(p.id) != null && infectedAt(p.id)! <= t ? ({ ...p, team: 'tagger' } as PublicPlayer) : p));
    m.setData('tq-players', playersFC(live, teamNow, '', now));
    const byId = new Map(r.players.map((p) => [p.pid, p]));
    m.setData(
      'tq-marks',
      marksFC(
        r.tags
          .filter((x) => x.t <= t && (!focus || x.pid === focus || x.by === focus))
          .map((x) => ({ at: { lat: x.lat, lng: x.lng }, color: '#FFB020', label: `${byId.get(x.pid)?.name ?? '?'} · ${fmtClock(Math.max(0, x.t - r.headSec) * 1000)}` })),
      ),
    );
  }, [ready, Math.floor(t * 4), focus, theme]);

  useEffect(() => {
    const m = api.current;
    if (!ready || !m) return;
    const z = r.zones[0]?.shape;
    if (z && z.kind !== 'none') m.fitShape(z, 50);
    else {
      const first = r.players.find((p) => p.pts.length)?.pts[0];
      if (first) m.flyTo({ lat: first[1], lng: first[2] }, 16);
    }
  }, [ready]);

  // Picking a player brings them into view.
  useEffect(() => {
    const m = api.current;
    if (!ready || !m || !focus) return;
    const p = r.players.find((x) => x.pid === focus);
    const at = p && (posAt(p.pts, t) ?? (p.pts[0] ? { lat: p.pts[0][1], lng: p.pts[0][2] } : null));
    if (at) m.map.easeTo({ center: [at.lng, at.lat], duration: 600 });
  }, [focus, ready]);

  const phase = t < r.headSec ? 'Head start' : 'Hunt';
  const shownClock = t < r.headSec ? r.headSec - t : t - r.headSec;
  const events = r.tags.filter((x) => x.t <= t).length;

  return (
    <div class="fullscreen replay">
      <MapView
        theme={theme}
        onReady={(a) => {
          api.current = a;
          setReady(true);
        }}
      />
      <div class="replay-top">
        <button class="icon-btn solid" aria-label="Close replay" onClick={onClose}>
          <Icon name="close" />
        </button>
        <div class="replay-title">
          <b>Round {r.round} replay</b>
          <small>
            {phase} · {fmtClock(shownClock * 1000)} · {events} tag{events === 1 ? '' : 's'}
          </small>
        </div>
      </div>
      <div class="replay-panel">
        <div class="replay-people">
          <button class={`rp-chip ${focus === null ? 'on' : ''}`} onClick={() => setFocus(null)}>
            Everyone
          </button>
          {r.players.map((p) => (
            <button class={`rp-chip ${focus === p.pid ? 'on' : ''} team-${p.team === 'tagger' || p.agent ? 'tagger' : 'runner'}`} onClick={() => setFocus(focus === p.pid ? null : p.pid)}>
              <Avatar emoji={p.emoji} color={p.color} size={22} /> {p.name}
            </button>
          ))}
        </div>
        <div class="replay-scrub-wrap">
          {/* Each tag is a mark on the timeline: tap it to jump to just before it happened. */}
          <div class="replay-ticks" aria-hidden={r.tags.length === 0}>
            {r.tags.map((x) => (
              <button
                class={`replay-tick${x.t <= t ? ' past' : ''}`}
                style={{ left: `${(Math.min(total, Math.max(0, x.t)) / total) * 100}%` }}
                aria-label={`Jump to ${r.players.find((p) => p.pid === x.pid)?.name ?? 'a'} tag`}
                onClick={() => {
                  setPlaying(false);
                  setT(Math.max(0, x.t - 3));
                }}
              />
            ))}
          </div>
        <input
          class="replay-scrub"
          type="range"
          min={0}
          max={total}
          step={1}
          value={Math.round(t)}
          aria-label="Replay time"
          onInput={(e) => {
            setPlaying(false);
            setT(Number((e.target as HTMLInputElement).value));
          }}
        />
        </div>
        <div class="row gap replay-controls">
          <Btn
            icon={playing ? 'pause' : 'play'}
            onClick={() => {
              if (!playing && t >= total) setT(0);
              setPlaying(!playing);
            }}
          >
            {playing ? 'Pause' : t >= total ? 'Again' : 'Play'}
          </Btn>
          <Segmented<Speed> value={speed} onChange={setSpeed} options={SPEEDS.map((x) => ({ id: x, label: `${x}×` }))} />
        </div>
        {focus && <FocusLine r={r} pid={focus} />}
      </div>
    </div>
  );
}

function FocusLine({ r, pid }: { r: Replay; pid: string }) {
  const p = r.players.find((x) => x.pid === pid)!;
  const tag = r.tags.find((x) => x.pid === pid);
  const made = r.tags.filter((x) => x.by === pid).length;
  const by = tag?.by ? r.players.find((x) => x.pid === tag.by)?.name : undefined;
  return (
    <p class="muted small">
      {p.name}: {tag ? `${describeCatch(tag.how)}${by ? ` by ${by}` : ''} at ${fmtClock(Math.max(0, tag.t - r.headSec) * 1000)}` : p.team === 'runner' ? 'never caught' : 'tagger'}
      {made ? ` · made ${made} tag${made === 1 ? '' : 's'}` : ''}
    </p>
  );
}
