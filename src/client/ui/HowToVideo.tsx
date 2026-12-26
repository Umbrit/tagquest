// The how-to-play video: a card at the top of the How to play sheet, a slim row for players who haven't played yet, and
// the player itself. The player is part of the page rather than the phone's own full screen, which the Android app's
// web view doesn't have. The video streams from the site and nothing loads until someone presses play.
// tools/howto-video/ makes the video.
import { useEffect, useRef, useState } from 'preact/hooks';
import { HOWTO_VIDEO as V } from '../howtoVideo';
import { chapterAt, videoLink } from '../video';
import { shareOrCopy } from '../device/feedback';
import { app } from '../state';
import { Btn, Icon, fmtClock } from './kit';

const SEEN_KEY = 'tq.videoSeen';
const HIDE_AFTER_MS = 2800;
const videoUrl = `${import.meta.env.BASE_URL}${V.file}?v=${V.v}`;
const posterUrl = `${import.meta.env.BASE_URL}${V.poster}?v=${V.v}`;
const length = `${Math.round(V.seconds / 60)} min`;

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}
function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {}
}

export function VideoCard() {
  return (
    <button type="button" class="vid-card" onClick={() => app.openVideo()} aria-label={`Watch how to play, ${length}`}>
      <img src={posterUrl} alt="" decoding="async" />
      <span class="vid-card-play">
        <Icon name="play" size={30} />
      </span>
      <span class="vid-card-len">{fmtClock(V.seconds * 1000)}</span>
    </button>
  );
}

/** For players who haven't finished a round yet. Gone once they've watched it, played, or closed the row. */
export function VideoRow() {
  const [hidden, setHidden] = useState(seen);
  if (hidden || app.history.length > 0 || seen()) return null;
  return (
    <div class="install-row video-row" data-testid="video-row">
      <button type="button" class="install-main" onClick={() => app.openVideo()}>
        <span class="video-row-icon">
          <Icon name="play" size={20} />
        </span>
        <span class="install-text">
          <b>Watch how to play</b>
        </span>
        <span class="install-pill" aria-hidden="true">
          {length}
        </span>
      </button>
      <button
        type="button"
        class="icon-btn install-close"
        aria-label="Hide the video"
        onClick={() => {
          markSeen();
          setHidden(true);
        }}
      >
        <Icon name="close" size={18} />
      </button>
    </div>
  );
}

/** Where to pick up again if it's closed part-way (until the app is reloaded). */
let leftAt = 0;

export function VideoPlayer({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const chapterList = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(leftAt);
  const [state, setState] = useState<'loading' | 'playing' | 'paused' | 'ended' | 'failed'>('loading');
  const [bars, setBars] = useState(true);
  const [list, setList] = useState(false);
  const [touched, setTouched] = useState(0); // counts taps, so the buttons stay up a while longer
  const total = V.seconds;
  const now = chapterAt(t);
  const touch = () => setTouched((n) => n + 1);

  const play = () => {
    const el = video.current;
    if (!el) return;
    if (state === 'failed') el.load();
    if (state === 'ended') el.currentTime = 0;
    // A phone that refuses to start by itself shows the play button instead.
    el.play().catch(() => setState((s) => (s === 'failed' ? s : 'paused')));
  };
  const jump = (to: number) => {
    const el = video.current;
    if (!el) return;
    el.currentTime = to;
    setT(to);
    touch();
  };

  // The phone's back button closes the video, not the app.
  useEffect(() => {
    let popped = false;
    history.pushState({ tqVideo: 1 }, '');
    const onPop = () => {
      popped = true;
      onClose();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (!popped && history.state?.tqVideo) history.back();
    };
  }, []);

  useEffect(() => {
    const el = video.current!;
    if (leftAt) el.currentTime = leftAt;
    play();
    return () => {
      leftAt = el.ended || el.currentTime < 5 ? 0 : el.currentTime;
      el.pause();
      // Let go of the download too.
      el.removeAttribute('src');
      el.load();
    };
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      if (e.key === ' ') (e.preventDefault(), toggle());
      if (e.key === 'ArrowRight') jump(Math.min(total, (video.current?.currentTime ?? 0) + 5));
      if (e.key === 'ArrowLeft') jump(Math.max(0, (video.current?.currentTime ?? 0) - 5));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // The list opens at the chapter that's playing.
  useEffect(() => {
    const box = chapterList.current;
    const on = box?.querySelector<HTMLElement>('.on');
    if (box && on) box.scrollTop = on.offsetTop - (box.clientHeight - on.offsetHeight) / 2;
  }, [list]);

  // The buttons slip away while it plays.
  useEffect(() => {
    if (state !== 'playing' || !bars || list) return;
    const id = setTimeout(() => setBars(false), HIDE_AFTER_MS);
    return () => clearTimeout(id);
  }, [state, bars, list, touched]);

  const toggle = () => {
    touch();
    if (state === 'playing') {
      video.current?.pause();
      setBars(true);
    } else play();
  };

  const share = async () => {
    const r = await shareOrCopy({ title: 'How to play Tag Quest', url: videoLink() });
    if (r === 'copied') app.toast('Video link copied', 'good', 2000);
  };

  return (
    <div class={`vp ${bars || state !== 'playing' ? 'bars' : ''}`} role="dialog" aria-modal="true" aria-label="How to play video">
      <div class="vp-frame">
        <video
          ref={video}
          src={videoUrl}
          poster={posterUrl}
          playsInline
          preload="auto"
          onClick={() => {
            if (list) return setList(false);
            if (state === 'playing') setBars(!bars);
            touch();
          }}
          onTimeUpdate={(e) => {
            const at = (e.target as HTMLVideoElement).currentTime;
            setT(at);
            if (at >= (V.chapters.at(-1)?.[0] ?? total)) markSeen();
          }}
          onPlaying={() => setState('playing')}
          onWaiting={() => setState((s) => (s === 'playing' ? 'loading' : s))}
          onPause={(e) => setState((e.target as HTMLVideoElement).ended ? 'ended' : 'paused')}
          onEnded={() => {
            setState('ended');
            setBars(true);
          }}
          onError={() => video.current?.getAttribute('src') && setState('failed')}
        />
        <div class="vp-top">
          <button class="icon-btn solid" aria-label="Share the video" onClick={share}>
            <Icon name="share" />
          </button>
          <button class="icon-btn solid" aria-label="Close the video" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        {state === 'failed' ? (
          <div class="vp-mid vp-failed">
            <p>The video didn't load. Check your connection.</p>
            <Btn icon="replay" onClick={play}>
              Try again
            </Btn>
          </div>
        ) : (
          <button class="vp-mid vp-play" aria-label={state === 'playing' ? 'Pause' : state === 'ended' ? 'Watch again' : 'Play'} onClick={toggle}>
            {state === 'loading' ? <span class="vp-spin" /> : <Icon name={state === 'playing' ? 'pause' : state === 'ended' ? 'replay' : 'play'} size={38} />}
          </button>
        )}
        <div class="vp-bottom">
          {list && (
            <div class="vp-list" role="list" ref={chapterList}>
              {V.chapters.map(([at, title], i) => (
                <button
                  role="listitem"
                  class={i === now ? 'on' : ''}
                  onClick={() => {
                    jump(at);
                    setList(false);
                    play();
                  }}
                >
                  <span>{title}</span>
                  <small>{fmtClock(Math.floor(at) * 1000)}</small>
                </button>
              ))}
            </div>
          )}
          <div class="vp-line">
            <span class="vp-time">
              {fmtClock(Math.floor(t) * 1000)} / {fmtClock(total * 1000)}
            </span>
            <button class="vp-chapters" aria-expanded={list} onClick={() => (setList(!list), touch())}>
              Chapters
            </button>
          </div>
          <div class="vp-seek">
            <div class="vp-segs" aria-hidden="true">
              {V.chapters.map(([at], i) => {
                const end = V.chapters[i + 1]?.[0] ?? total;
                return (
                  <i style={{ flexGrow: end - at }}>
                    <b style={{ width: `${Math.min(1, Math.max(0, (t - at) / (end - at))) * 100}%` }} />
                  </i>
                );
              })}
            </div>
            <input type="range" min={0} max={Math.floor(total)} step={1} value={Math.floor(t)} aria-label="Video time" aria-valuetext={V.chapters[now]?.[1]} onInput={(e) => jump(Number((e.target as HTMLInputElement).value))} />
          </div>
        </div>
      </div>
    </div>
  );
}
