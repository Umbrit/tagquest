// One player's phone filling the whole picture, for the promo videos: the real app playing the how-to-play video's
// example game. film-phone.mjs asks for one frame after another and photographs each, like a screen recording.
import '@fontsource-variable/inter';
import type { Command, CommandResult } from '../../src/engine/types';
import { clamp, inOut, lerp, out, ramp } from '../howto-video/lib';
import { CAST, CODE, Sim, type Pid, type SimOptions } from '../howto-video/sim';
import { SHOTS } from './shots';

export const FPS = 30;
const ask = new URLSearchParams(location.search);
const SCALE = Number(ask.get('scale') ?? 2);
/** The map's look: 'night' for evening footage, 'day' for daylight. */
const LOOK = ask.get('look') === 'day' ? 'day' : 'night';
document.getElementById('phone')!.style.transform = `scale(${SCALE})`;

export interface Shot {
  id: string;
  /** Whose phone it is. */
  pid: Pid;
  dur: number;
  sim: SimOptions;
  /** Seconds after Start when the shot begins; null: still in the lobby. */
  from: number | null;
  /** Game seconds that pass for every second of film. */
  rate?: number;
  /** Show the "You are…" card at the start of the round. */
  reveal?: boolean;
  /** The player isn't in the game yet: they join on screen. */
  outside?: boolean;
  act?: (r: Rig) => void;
}

const el = (id: string) => document.getElementById(id)!;
const realWait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Has a map got everything it needs for this picture? */
const drawn = (m: any) => !!m.style?.loaded() && m.areTilesLoaded() && !m._sourcesDirty;

export class Rig {
  t = 0; // film time in ms (the phone reads it)
  wall = 0;
  sim!: Sim;
  shot!: Shot;
  sounds: { t: number; name: string }[] = [];
  private revs = 0;
  private frame!: HTMLIFrameElement;
  private shownAt = -1e9;
  private todo: { t: number; fn: () => void }[] = [];
  private hooks: { t0: number; t1: number; fn: (t: number) => void }[] = [];
  private taps: { t: number; at: string; x?: number; y?: number }[] = [];
  private entering: (() => void) | null = null;
  private keys: { t: number; g: number; rate: number }[] = [];

  // ---------- what the phone asks ----------
  phoneSpec() {
    const c = CAST.find((x) => x.id === this.shot.pid)!;
    return {
      dpr: SCALE,
      local: {
        'tq.profile': { name: c.name, emoji: c.emoji, color: c.color },
        'tq.prefs': { units: 'metric', mapTheme: LOOK, sound: true, vibrate: true, keepAwake: true, onboarded: true, ageOk: true, ranksOn: true, presets: [] },
        'tq.videoSeen': '1',
      },
      session: { 'tq.roleSeen': this.shot.reveal ? '' : `${CODE}:1` },
    };
  }
  command(_key: string, cmd: Command): CommandResult {
    const r = this.sim.send(this.shot.pid, cmd);
    queueMicrotask(() => this.api?.session?.view && this.show());
    return structuredClone(r);
  }
  enter(): Promise<{ code: string }> {
    return new Promise((ok) => (this.entering = () => ok({ code: CODE })));
  }
  buzz(_key: string, pattern: string) {
    if (this.t >= 0) this.sounds.push({ t: +(this.t / 1000).toFixed(3), name: pattern });
  }

  // ---------- what a shot does ----------
  at(t: number, fn: () => void) {
    this.todo.push({ t, fn });
    this.todo.sort((a, b) => a.t - b.t);
  }
  during(t0: number, t1: number, fn: (t: number) => void) {
    this.hooks.push({ t0, t1, fn });
  }
  /** From film time t the game is at g seconds and runs at this speed. */
  play(t: number, g: number, rate = 1) {
    this.keys.push({ t, g, rate });
    this.keys.sort((a, b) => a.t - b.t);
  }
  get win(): any {
    return this.frame.contentWindow;
  }
  get doc(): Document {
    return this.frame.contentDocument!;
  }
  get api(): any {
    return this.win?.__phone;
  }
  letIn() {
    this.entering?.();
    this.entering = null;
  }
  /** Plain CSS, or "css|words" for the first one containing those words. */
  find(sel: string): HTMLElement | null {
    const [q, words] = sel.split('|');
    const live = [...this.doc.querySelectorAll<HTMLElement>(q)].filter((e) => e.getClientRects().length > 0);
    return (words ? live.find((e) => (e.textContent ?? '').includes(words)) : live[0]) ?? null;
  }
  tap(t: number, sel: string) {
    this.taps.push({ t, at: sel });
    this.at(t, () => {
      const e = this.find(sel);
      if (!e) return console.warn(`nothing to tap: ${sel} at ${t}`);
      e.click();
    });
  }
  type(t: number, sel: string, text: string, every = 0.13) {
    [...text].forEach((_, i) =>
      this.at(t + i * every, () => {
        const e = this.find(sel) as HTMLInputElement | null;
        if (!e) return;
        Object.getOwnPropertyDescriptor(this.win.HTMLInputElement.prototype, 'value')!.set!.call(e, text.slice(0, i + 1));
        e.dispatchEvent(new this.win.Event('input', { bubbles: true }));
      }),
    );
  }
  scrollTo(t: number, box: string, sel: string, dur = 0.8, gap = 130) {
    let from = 0;
    let to = 0;
    this.at(t, () => {
      const b = this.find(box);
      const r = this.find(sel)?.getBoundingClientRect();
      if (!b || !r) return console.warn(`can't scroll to ${sel}`);
      from = b.scrollTop;
      to = Math.min(b.scrollHeight - b.clientHeight, from + r.top - gap);
    });
    this.during(t, t + dur + 0.05, (now) => {
      const b = this.find(box);
      if (b) b.scrollTop = lerp(from, to, ramp(now, t, dur, inOut));
    });
  }
  /** Zoom and move the app's own map, as a finger would. */
  map(): any {
    return this.api.maps().at(-1);
  }

  /** Give this phone the route it walked before the shot began (for the sketch on the last screen). */
  walked(from: number, to: number) {
    const K = this.win.__clock;
    for (let g = from; g <= to; g += 3) {
      K.clock.wall = this.sim.now - (to - g) * 1000;
      K.fix(this.sim.fixAt(this.shot.pid, g));
    }
    K.clock.wall = this.sim.now;
  }

  show() {
    this.shownAt = this.t;
    const K = this.win.__clock;
    K.clock.wall = this.sim.now;
    K.fix(this.sim.fixOf(this.shot.pid));
    const v = structuredClone(this.sim.view(this.shot.pid));
    v.rev = ++this.revs;
    this.api.show(v, this.sim.room.s.phase === 'over' ? structuredClone(this.sim.room.replay()) : null);
  }

  list() {
    return SHOTS.map((s) => ({ id: s.id, frames: Math.round(s.dur * FPS) }));
  }
  async load(id: string) {
    const shot = SHOTS.find((s) => s.id === id)!;
    this.shot = shot;
    this.todo = [];
    this.hooks = [];
    this.taps = [];
    this.keys = [];
    this.sounds = [];
    this.sim = new Sim(shot.sim);
    if (shot.from !== null) {
      this.sim.joinAll();
      this.sim.start();
      this.sim.advanceTo(Math.max(0, shot.from - 2 * (shot.rate ?? 1)));
      this.play(0, shot.from, shot.rate ?? 1);
    }
    this.t = -2000;
    this.wall = this.sim.now;
    this.frame = document.createElement('iframe');
    this.frame.src = `../howto-video/phone.html?pid=${shot.pid}&key=${shot.pid}`;
    el('glass').replaceChildren(this.frame);
    for (let i = 0; !this.api && i < 2000; i++) await realWait(5);
    if (!this.api) throw new Error('the phone did not start');
    await this.doc.fonts.ready;
    if (!shot.outside) {
      this.api.enter(CODE);
      this.show();
    }
    shot.act?.(this);
    for (let t = shot.reveal ? -0.1 : -2; t < -0.01; t += 0.1) await this.frameAt(t);
    return { frames: Math.round(shot.dur * FPS) };
  }

  async frameAt(t: number) {
    this.t = t * 1000;
    while (this.todo.length && this.todo[0].t <= t + 1e-6) this.todo.shift()!.fn();
    for (const h of this.hooks) if (t >= h.t0 && t < h.t1) h.fn(t);
    let k = this.keys[0];
    for (const x of this.keys) if (x.t <= t + 1e-6) k = x;
    if (k) this.sim.advanceTo(k.g + (t - k.t) * k.rate);
    else this.sim.advance(Math.max(0, this.t - this.last));
    this.last = this.t;
    this.wall = this.sim.now;
    const K = this.win.__clock;
    K.clock.wall = this.sim.now;
    if (this.api.session && this.t - this.shownAt >= 199) this.show();
    this.draw = false;
    for (const m of this.api.maps()) this.thrifty(m);
    for (let pass = 0; pass < 4; pass++) {
      K.runTimers(this.t);
      await null;
      K.runFrames();
      await null;
    }
    const maps = this.api.maps() as any[];
    for (const m of maps) this.thrifty(m);
    // The map's workers need a moment after every change.
    for (let i = 0; i < 1500 && maps.some((m) => !drawn(m)); i++) {
      await realWait(3);
      K.runTimers(this.t);
      K.runFrames();
    }
    K.runFrames();
    await null;
    this.draw = true;
    for (const m of maps) if (this.stale.has(m)) m.triggerRepaint();
    K.runFrames();
    this.stale.clear();
    K.stepAnimations();
    this.dress(t);
  }
  private last = -2000;
  private draw = true;
  private stale = new Set<any>();
  /** Painting the map is the slow part (there's no graphics card here), so paint it once per picture at most. */
  private thrifty(m: any) {
    if (m.__thrifty) return;
    m.__thrifty = true;
    const paint = m.painter.render.bind(m.painter);
    m.painter.render = (...a: unknown[]) => (this.draw ? paint(...a) : void this.stale.add(m));
  }

  private dress(t: number) {
    // The example game starts at 14:00; a phone in the night look says it's evening.
    const d = new Date(this.sim.now + 3_600_000 + (LOOK === 'day' ? 0 : 7.2 * 3_600_000));
    const onMap = !!this.doc.querySelector('.round, .fullscreen') && !this.doc.querySelector('.sheet, .reveal, .huddle');
    const dark = onMap && LOOK === 'day';
    el('bar').className = dark ? 'dark' : '';
    el('home').style.background = dark ? 'rgba(11,16,32,.85)' : '';
    el('bar').innerHTML = `<span>${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}</span><svg viewBox="0 0 78 13" fill="currentColor"><rect x="0" y="8" width="3.2" height="4.6" rx="1"/><rect x="5" y="5.6" width="3.2" height="7" rx="1"/><rect x="10" y="3" width="3.2" height="9.6" rx="1"/><rect x="15" y="0.4" width="3.2" height="12.2" rx="1"/><path d="M33 2.2c2.6 0 5 1 6.800 2.700l1.200-1.300A11.600 11.600 0 0 0 33 .4a11.600 11.600 0 0 0-8 3.200l1.200 1.300A9.800 9.800 0 0 1 33 2.200Zm0 4.100c1.500 0 2.900.6 3.900 1.500l1.300-1.300A7.500 7.500 0 0 0 33 4.400a7.500 7.500 0 0 0-5.200 2.100l1.300 1.300A5.700 5.700 0 0 1 33 6.300Zm2.200 3.200L33 11.800l-2.200-2.300a3.200 3.200 0 0 1 4.400 0Z"/><rect x="48.500" y="0.900" width="24" height="11.300" rx="3.600" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1"/><rect x="50.200" y="2.600" width="17" height="7.900" rx="2.200"/><path d="M74 4.600v4c.800-.3 1.400-1.100 1.400-2s-.600-1.700-1.400-2Z" opacity=".5"/></svg>`;
    // A light touch mark, like a screen recording with touches shown.
    const tp = this.taps.find((x) => t >= x.t - 0.16 && t < x.t + 0.26);
    const mark = el('touch');
    const r = tp && (this.find(tp.at)?.getBoundingClientRect() ?? null);
    if (tp && r) Object.assign(tp, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    if (tp?.x !== undefined) Object.assign(mark.style, { display: 'block', left: `${tp.x}px`, top: `${tp.y}px`, opacity: String(Math.min(ramp(t, tp.t - 0.16, 0.12, out), 1 - clamp((t - tp.t - 0.12) / 0.14))) });
    else mark.style.display = 'none';
  }
}

const rig = new Rig();
(window as any).__stage = rig;
(window as any).stageReady = document.fonts.load('600 16px "Inter Variable"').then(() => true);
