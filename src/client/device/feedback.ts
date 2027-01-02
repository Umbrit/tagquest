// Sounds, vibration, screen wake lock, torch and compass: the "phone referee" senses.
import { KEEP_AWAKE_MP4, KEEP_AWAKE_WEBM } from './keepawake-media';
import { nativeApp } from './native';

let ctx: AudioContext | null = null;
let soundOn = true;
let vibrateOn = true;

export function setFeedbackPrefs(sound: boolean, vibrate: boolean) {
  soundOn = sound;
  vibrateOn = vibrate;
}

/** The shared audio context (unlocked by the first tap), for playing voice messages. */
export function audioContext(): AudioContext | null {
  unlockAudio();
  return ctx;
}

/** Call from a tap so browsers allow audio later. */
export function unlockAudio() {
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {}
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.18) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, ctx.currentTime + start);
  g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
  g.gain.exponentialRampToValueAtTime(gain, ctx.currentTime + start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(ctx.currentTime + start);
  o.stop(ctx.currentTime + start + dur + 0.05);
}

export type Cue = 'ping' | 'pinged' | 'tag' | 'zone' | 'start' | 'good' | 'urgent' | 'tick' | 'msg' | 'shout';

const PATTERNS: Record<Cue, { v: number[]; play: () => void }> = {
  ping: { v: [80, 60, 80], play: () => (tone(880, 0, 0.12), tone(1320, 0.14, 0.18)) },
  pinged: { v: [200, 80, 200, 80, 200], play: () => (tone(660, 0, 0.12, 'square', 0.1), tone(660, 0.18, 0.12, 'square', 0.1), tone(990, 0.36, 0.2, 'square', 0.1)) },
  tag: { v: [400, 100, 400], play: () => (tone(220, 0, 0.3, 'sawtooth', 0.12), tone(165, 0.3, 0.4, 'sawtooth', 0.12)) },
  zone: { v: [150, 80, 150, 80, 150], play: () => (tone(740, 0, 0.1, 'triangle'), tone(740, 0.15, 0.1, 'triangle'), tone(740, 0.3, 0.1, 'triangle')) },
  start: { v: [100, 50, 100, 50, 300], play: () => (tone(523, 0, 0.12), tone(659, 0.12, 0.12), tone(784, 0.24, 0.12), tone(1047, 0.36, 0.3)) },
  good: { v: [60, 40, 60], play: () => (tone(784, 0, 0.1), tone(1047, 0.1, 0.2)) },
  urgent: { v: [300, 100, 300, 100, 300], play: () => (tone(988, 0, 0.15, 'square', 0.1), tone(784, 0.18, 0.15, 'square', 0.1), tone(988, 0.36, 0.15, 'square', 0.1)) },
  tick: { v: [30], play: () => tone(1200, 0, 0.05, 'sine', 0.08) },
  msg: { v: [40], play: () => tone(1046, 0, 0.08, 'sine', 0.1) },
  shout: { v: [120, 60, 120], play: () => (tone(1046, 0, 0.1, 'triangle', 0.16), tone(1318, 0.12, 0.16, 'triangle', 0.16)) },
};

export function cue(c: Cue) {
  const p = PATTERNS[c];
  const app = nativeApp();
  if (vibrateOn && app) void app.vibrate({ pattern: p.v }).catch(() => {});
  else if (vibrateOn && 'vibrate' in navigator) {
    try {
      navigator.vibrate(p.v);
    } catch {}
  }
  if (soundOn) {
    try {
      unlockAudio();
      p.play();
    } catch {}
  }
}

// ---------- wake lock ----------
// The screen must stay on during a round (browsers pause pages when it locks). Use the Screen Wake
// Lock API where it works; otherwise loop a tiny silent video, which phones treat as "watching".

let wakeLock: any = null;
let wantAwake = false;
let nativeFailed = false;
let video: HTMLVideoElement | null = null;
let videoOn = false;

/** iOS version (e.g. 17.5), or 0 when not iOS. */
function iosVersion(): number {
  if (typeof navigator === 'undefined') return 0;
  const m = /(?:iPhone|iPad|iPod).* OS (\d+)[_.](\d+)/.exec(navigator.userAgent);
  return m ? Number(m[1]) + Number(m[2]) / 100 : 0;
}

/** The API exists but doesn't keep the screen on in iPhone home-screen apps before iOS 18.4. */
function nativeUsable(): boolean {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator) || nativeFailed) return false;
  const ios = iosVersion();
  const standalone = (navigator as any).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
  return !(ios && ios < 18.04 && standalone);
}

function videoEl(): HTMLVideoElement {
  if (video) return video;
  const v = document.createElement('video');
  v.setAttribute('title', 'Tag Quest');
  v.setAttribute('playsinline', '');
  v.setAttribute('muted', '');
  v.muted = true;
  for (const [type, src] of [
    ['webm', KEEP_AWAKE_WEBM],
    ['mp4', KEEP_AWAKE_MP4],
  ]) {
    const el = document.createElement('source');
    el.src = src;
    el.type = `video/${type}`;
    v.appendChild(el);
  }
  v.addEventListener('loadedmetadata', () => {
    if (v.duration <= 1) v.loop = true;
    else
      v.addEventListener('timeupdate', () => {
        if (v.currentTime > 0.5) v.currentTime = Math.random();
      });
  });
  video = v;
  return v;
}

function startVideo() {
  if (videoOn) return;
  try {
    const p = videoEl().play();
    videoOn = true;
    p?.catch?.(() => {
      videoOn = false;
    });
  } catch {
    videoOn = false;
  }
}

function stopVideo() {
  if (!video || !videoOn) return;
  videoOn = false;
  try {
    video.pause();
  } catch {}
}

async function acquire() {
  if (!wantAwake || document.visibilityState !== 'visible' || wakeLock || !nativeUsable()) return;
  try {
    const lock = await (navigator as any).wakeLock.request('screen');
    if (!wantAwake) {
      lock.release?.();
      return;
    }
    wakeLock = lock;
    wakeLock.addEventListener?.('release', () => {
      wakeLock = null;
    });
    stopVideo();
  } catch {
    wakeLock = null;
    nativeFailed = true; // the next tap starts the video instead
  }
}

/** Every tap: wake the audio (browsers only allow it from a tap) and make sure the screen stays on. */
function onTap() {
  unlockAudio();
  if (!wantAwake || wakeLock) return;
  if (nativeUsable()) void acquire();
  else startVideo(); // must start inside the tap
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void acquire();
    else stopVideo();
  });
  for (const ev of ['pointerup', 'touchend', 'click'] as const) document.addEventListener(ev, onTap, { capture: true, passive: true });
}

export function keepAwake(on: boolean) {
  const app = nativeApp();
  if (app) {
    // The Android app keeps the screen on itself (and plays on with it off).
    wantAwake = false;
    nativeAwake = on;
    void app.keepAwake({ on }).catch(() => {});
    return;
  }
  wantAwake = on;
  if (on) void acquire();
  else {
    stopVideo();
    if (wakeLock) {
      try {
        wakeLock.release();
      } catch {}
      wakeLock = null;
    }
  }
}

/** Whether the screen is being kept on right now (for status hints). */
export function isKeptAwake(): boolean {
  return !!wakeLock || videoOn || nativeAwake;
}

let nativeAwake = false;

export function wakeLockSupported() {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

// ---------- torch ----------
let torchTrack: MediaStreamTrack | null = null;

/** Turn the camera torch on or off. Returns false where the browser can't (e.g. iPhone Safari). */
export async function setTorch(on: boolean): Promise<boolean> {
  try {
    if (!on) {
      torchTrack?.stop();
      torchTrack = null;
      return true;
    }
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const track = stream.getVideoTracks()[0];
    const caps: any = (track as any).getCapabilities?.() ?? {};
    if (!caps.torch) {
      track.stop();
      return false;
    }
    await track.applyConstraints({ advanced: [{ torch: true } as any] });
    torchTrack = track;
    return true;
  } catch {
    return false;
  }
}

// ---------- compass ----------
type HeadingFn = (deg: number) => void;
let headingHandler: ((e: any) => void) | null = null;

export async function startCompass(fn: HeadingFn): Promise<boolean> {
  stopCompass();
  const D: any = (window as any).DeviceOrientationEvent;
  if (!D) return false;
  try {
    if (typeof D.requestPermission === 'function') {
      const r = await D.requestPermission();
      if (r !== 'granted') return false;
    }
  } catch {
    return false;
  }
  headingHandler = (e: any) => {
    let h: number | null = null;
    if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
    else if (e.absolute && typeof e.alpha === 'number') h = 360 - e.alpha;
    if (h != null && isFinite(h)) fn(h);
  };
  window.addEventListener('deviceorientationabsolute', headingHandler as any);
  window.addEventListener('deviceorientation', headingHandler as any);
  return true;
}

export function stopCompass() {
  if (!headingHandler) return;
  window.removeEventListener('deviceorientationabsolute', headingHandler as any);
  window.removeEventListener('deviceorientation', headingHandler as any);
  headingHandler = null;
}

// ---------- sharing ----------
export async function shareOrCopy(data: { title?: string; text?: string; url?: string; files?: File[] }): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (navigator.share && (!data.files || (navigator as any).canShare?.({ files: data.files }))) {
      await navigator.share(data);
      return 'shared';
    }
  } catch (e: any) {
    if (e?.name === 'AbortError') return 'failed';
  }
  try {
    await navigator.clipboard.writeText([data.text, data.url].filter(Boolean).join(' '));
    return 'copied';
  } catch {
    return 'failed';
  }
}
