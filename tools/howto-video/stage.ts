// The stage: draws one frame of the film at a time. film.mjs asks for frame after frame and photographs each one;
// nothing here runs on the computer's own clock, so it doesn't matter how long a frame takes.
import '@fontsource-variable/unbounded';
import '@fontsource-variable/inter';
import type { Command, CommandResult, ZoneShape } from '../../src/engine/types';
import { zoneAt } from '../../src/engine/zone';
import { AVATAR_URL } from '../../src/client/brand/avatars';
import { back, clamp, inOut, inn, lerp, out, ramp, Track, window01, type Ease } from './lib';
import { CAST, CODE, Sim, type Beat, type Pid, type SimOptions } from './sim';
import { RUNNER, TAGGER, World, type Cam, type Fx, type Token, type Trail } from './world';
import { SCENES } from './scenes';
import { drawConfetti } from './art';
import { Live, LIFT, mixQuad, onto, Shot, type Quad, type ShotOpts } from './live';

export const FPS = 30;
const TITLE_FOR = 0.8; // how long a chapter's title card stays before it slides away

export interface Word {
  w: string;
  t0: number;
  t1: number;
}
interface Chapter {
  id: string;
  title: string;
  dur: number;
  words: Word[];
  lines: number[];
  cues: Record<string, number>;
}

export interface SceneDef {
  id: string;
  /** Options for the example game; leave out `beats` for a scene that plays its own. */
  sim: () => SimOptions;
  /** Where the game is at the start (seconds after Start); null: still in the lobby. */
  from: number | null;
  build: (s: Scene) => void | Promise<void>;
}

type Target = string | (() => { x: number; y: number; w: number; h: number } | null);

const css = (el: HTMLElement, s: Partial<CSSStyleDeclaration>) => Object.assign(el.style, s);
const div = (cls: string, parent?: Element) => {
  const d = document.createElement('div');
  d.className = cls;
  parent?.appendChild(d);
  return d;
};
/** Has a map got everything it needs for this picture? (Its own loaded() also waits for fades, and time stands still here.) */
const drawn = (m: any) => !!m.style?.loaded() && m.areTilesLoaded() && !m._sourcesDirty;
const realWait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

// ---------------- a phone on set ----------------
export class Phone {
  readonly box = div('phone');
  private frame = document.createElement('iframe');
  private bar = div('bar');
  private home = div('home');
  private spotEl = div('spot');
  private finger = div('finger');
  private keys = div('keys');
  private ripple = div('ripple');
  tag: HTMLElement | null = null;
  /** Middle of the phone on the picture, its size (1 = 390 px wide), its tilt and how solid it is. */
  place: Track<{ x: number; y: number; s: number; r: number; a: number }>;
  /** How many times a second the referee sends this phone a fresh view. */
  perSec = 5;
  private shownAt = -1e9;
  private spots: { t0: number; t1: number; at: Target; pad: number; soft: boolean; round: number }[] = [];
  private taps: { t: number; at: Target; drag?: [number, number] }[] = [];
  on = true;

  constructor(
    private stage: Stage,
    readonly pid: Pid,
    /** tall: as long as the phones in the footage. flat: on the picture by itself even before it has been in a hand. */
    readonly opts: { dpr?: number; joined?: boolean; name?: string | false; local?: Record<string, unknown>; key?: string; sim?: Sim; roleSeen?: boolean; tall?: boolean; flat?: boolean } = {},
  ) {
    this.place = new Track({ x: 540, y: 884, s: this.size, r: 0, a: 1 });
  }
  /** How tall the glass is. */
  private get H() {
    return this.opts.tall ? 844 : 800;
  }
  /** The size at which the whole phone fits between the chapter's name and the words. */
  private get size() {
    return this.opts.tall ? 1.5 : 1.58;
  }

  /** Tells this phone from another one of the same player's. */
  get key(): string {
    return this.opts.key ?? this.pid;
  }
  get sim(): Sim {
    return this.opts.sim ?? this.stage.sim;
  }
  get win(): any {
    return this.frame.contentWindow;
  }
  get doc(): Document {
    return this.frame.contentDocument!;
  }
  get api(): any {
    return this.win.__phone;
  }
  private get K(): any {
    return this.win.__clock;
  }

  async mount() {
    const who = CAST.find((c) => c.id === this.pid)!;
    this.box.style.setProperty('--h', `${this.H}px`);
    const glass = div('glass', this.box);
    this.frame.src = `./phone.html?pid=${this.pid}&key=${this.key}`;
    glass.append(this.frame);
    glass.append(this.keys, this.spotEl, this.bar, div('cam'), this.home, this.ripple, this.finger);
    if (this.opts.name !== false) {
      this.tag = div('tag', this.box);
      this.tag.style.setProperty('--pc', who.color);
      const img = document.createElement('img');
      img.src = (AVATAR_URL as any)[who.emoji];
      this.tag.append(img, this.opts.name || `${who.name}’s phone`);
    }
    document.getElementById('phones')!.append(this.box);
    for (let i = 0; !this.win?.__phone && i < 2000; i++) await realWait(5);
    if (!this.win?.__phone) throw new Error(`${this.pid}'s phone did not start`);
    await this.doc.fonts.ready;
    if (this.opts.joined !== false) {
      this.api.enter(CODE);
      this.show();
    }
  }

  /** The element a selector means: plain CSS, or "css|words" for the first one containing those words. */
  find(sel: string): HTMLElement | null {
    const [q, words] = sel.split('|');
    const all = [...this.doc.querySelectorAll<HTMLElement>(q)];
    const live = all.filter((e) => e.getClientRects().length > 0);
    return (words ? live.find((e) => (e.textContent ?? '').includes(words)) : live[0]) ?? null;
  }
  /** A rectangle on the phone's glass, in the phone's own pixels. */
  rect(at: Target): { x: number; y: number; w: number; h: number } | null {
    if (typeof at === 'function') return at();
    const e = this.find(at);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  /** Where a spot on the ground is on this phone's map. */
  ground(ll: { lat: number; lng: number }, size = 60): () => { x: number; y: number; w: number; h: number } | null {
    return () => {
      const m = this.api.maps().at(-1);
      if (!m) return null;
      const box = m.getContainer().getBoundingClientRect();
      const p = m.project([ll.lng, ll.lat]);
      return { x: box.left + p.x - size / 2, y: box.top + p.y - size / 2, w: size, h: size };
    };
  }

  /** Move in on part of the screen, so that it sits at (px, py) on the picture. */
  focus(t: number, at: Target, s: number, dur = 0.9, px = 540, py = 800, ease: Ease = inOut) {
    this.stage.scene.at(t, () => {
      const r = this.rect(at);
      if (!r) return console.warn(`nothing to look at: ${at} on ${this.pid}'s phone at ${t.toFixed(2)}`);
      this.place.to(t, { s, x: px - (r.x + r.w / 2 - 195) * s, y: py - (r.y + r.h / 2 - this.H / 2) * s }, dur, ease);
    });
  }
  /** Back to showing the whole phone. */
  whole(t: number, dur = 0.8, to: Partial<{ x: number; y: number; s: number; r: number; a: number }> = {}) {
    this.place.to(t, { x: 540, y: 884, s: this.size, r: 0, ...to }, dur);
  }
  spot(t0: number, t1: number, at: Target, o: { pad?: number; soft?: boolean; round?: number } = {}) {
    this.spots.push({ t0, t1, at, pad: o.pad ?? 7, soft: !!o.soft, round: o.round ?? 16 });
  }
  /** A finger taps something at time t; what happens is what the app does. */
  tap(t: number, at: Target, o: { act?: () => void; quiet?: boolean; hold?: number; real?: boolean } = {}) {
    // real: the finger in the footage does it.
    if (!o.real) this.taps.push({ t, at });
    this.stage.scene.at(t, () => {
      const e = typeof at === 'string' ? this.find(at) : null;
      if (typeof at === 'string' && !e) return console.warn(`nothing to tap: ${at} on ${this.pid}'s phone at ${t.toFixed(2)}`);
      if (!o.quiet) this.stage.sound('tap', t);
      if (o.act) return o.act();
      if (!e) return;
      if (o.hold) {
        const P = this.win.PointerEvent;
        e.dispatchEvent(new P('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true }));
        this.stage.scene.at(t + o.hold, () => e.dispatchEvent(new P('pointerup', { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true })));
      } else e.click();
    });
  }
  /** Tap a spot on this phone's map. */
  tapMap(t: number, ll: { lat: number; lng: number }) {
    this.tap(t, this.ground(ll, 10), { act: () => this.api.maps().at(-1)?.fire('click', { lngLat: { lng: ll.lng, lat: ll.lat }, preventDefault() {} }) });
  }
  type(t: number, sel: string, text: string, every = 0.13) {
    [...text].forEach((_, i) =>
      this.stage.scene.at(t + i * every, () => {
        const e = this.find(sel) as HTMLInputElement | null;
        if (!e) return;
        const set = Object.getOwnPropertyDescriptor(this.win.HTMLInputElement.prototype, 'value')!.set!;
        set.call(e, text.slice(0, i + 1));
        e.dispatchEvent(new this.win.Event('input', { bubbles: true }));
        this.pressed.push({ t: t + i * every, k: text[i].toUpperCase() });
        this.stage.sound('key', t + i * every);
      }),
    );
  }
  /** Scroll a list ('page': the whole screen) until something in it sits `gap` pixels from the top of the phone. */
  scrollTo(t: number, box: string, at: string, dur = 0.8, gap = 130) {
    let from = 0;
    let to = 0;
    const find = () => (box === 'page' ? [this.doc.body, this.doc.documentElement].sort((a, b) => b.scrollHeight - b.clientHeight - (a.scrollHeight - a.clientHeight))[0] : this.find(box));
    this.stage.scene.at(t, () => {
      const b = find();
      const r = this.rect(at);
      if (!b || !r) return console.warn(`can't scroll to ${at}`);
      from = b.scrollTop;
      to = Math.min(b.scrollHeight - b.clientHeight, from + r.y - gap);
    });
    this.stage.scene.during(t, t + dur + 0.05, (now) => {
      const b = find();
      if (b) b.scrollTop = lerp(from, to, ramp(now, t, dur));
    });
  }

  show() {
    const s = this.stage;
    this.shownAt = s.t;
    this.K.clock.wall = this.sim.now;
    this.K.fix(this.sim.fixOf(this.pid));
    const v = structuredClone(this.sim.view(this.pid));
    v.rev = ++s.revs; // every look is fresh, so people glide instead of hopping once a second
    const replay = this.sim.room.s.phase === 'over' ? structuredClone(this.sim.room.replay()) : null;
    this.api.show(v, replay);
  }
  /** Give this phone the route it walked before the scene began (for the sketch at the end). */
  walked(from: number, to: number) {
    for (let g = from; g <= to; g += 3) {
      this.K.clock.wall = this.sim.now - (to - g) * 1000;
      this.K.fix(this.sim.fixAt(this.pid, g));
    }
    this.K.clock.wall = this.sim.now;
  }
  /** A finger slides along something (a time bar), from one share of its width to another. */
  slide(t: number, dur: number, sel: string, from: number, to: number, move: (k: number) => void) {
    this.slides.push({ t, dur, sel, from, to });
    this.stage.scene.during(t, t + dur + 0.04, (now) => move(lerp(from, to, ramp(now, t, dur))));
  }
  private slides: { t: number; dur: number; sel: string; from: number; to: number }[] = [];

  /** Is any of it on the picture, now or in a moment? */
  inShot(t: number, soon = 0.35): boolean {
    return [t, t + soon].some((x) => {
      const h = this.stage.scene.footage.phase(this, x);
      if (h === 'hidden') return false;
      if (h !== 'flat') return true;
      const q = this.place.at(x);
      return q.a > 0.001 && Math.abs(q.x - 540) < 540 + 270 * q.s && Math.abs(q.y - 960) < 960 + 480 * q.s;
    });
  }

  async frameAt(t: number) {
    const K = this.K;
    K.clock.wall = this.sim.now;
    if (this.on && this.api.session && this.stage.t - this.shownAt >= 1000 / this.perSec - 1) this.show();
    if (!this.inShot(t) && t > -1.5) {
      // Out of shot: the app carries on, but nothing needs drawing.
      K.runTimers(this.stage.t);
      await null;
      this.box.style.visibility = 'hidden';
      return;
    }
    for (let pass = 0; pass < 4; pass++) {
      K.runTimers(this.stage.t);
      await null;
      K.runFrames();
      await null;
    }
    // Maps draw in workers: wait for them.
    const maps = this.api.maps() as any[];
    for (let i = 0; i < 700 && maps.some((m) => !drawn(m)); i++) {
      await realWait(2);
      K.runTimers(this.stage.t);
      K.runFrames();
    }
    K.runFrames();
    await null;
    K.runFrames();
    K.stepAnimations();
    this.dress(t);
  }

  /** The case, the clock at the top, the finger and the spotlight. */
  private dress(t: number) {
    const p = this.place.at(t);
    const h = this.stage.scene.footage.phase(this, t);
    const mid = this.H / 2 + 12;
    if (h === 'hidden') css(this.box, { visibility: 'hidden' });
    else if (h === 'flat') css(this.box, { transformOrigin: `207px ${mid}px`, transform: `translate(${p.x - 207}px, ${p.y - mid}px) rotate(${p.r}deg) scale(${p.s})`, opacity: String(p.a), visibility: p.a <= 0.001 ? 'hidden' : 'visible' });
    else {
      // In a hand: the glass sits exactly on the screen of the phone in the footage, and the fingers are in front of it.
      const q = mixQuad(h.shot.quad(t), this.corners(p), h.k);
      css(this.box, { transformOrigin: '0 0', transform: onto(q, 12, 12, 390, this.H), opacity: '1', visibility: 'visible' });
    }
    const k = typeof h === 'string' ? 1 : h.k;
    this.box.classList.toggle('held', k < 0.02);
    this.box.style.setProperty('--case', String(clamp(k * 1.6)));
    this.box.style.setProperty('--round', `${lerp(0, 52, clamp(k * 3))}px`);
    // The name tag bows out when it would run into the chapter's name at the top.
    if (this.tag) this.tag.style.opacity = String(clamp((p.y - (this.H / 2 + 40) * p.s - 120) / 40) * clamp((k - 0.8) * 5));
    const d = new Date(this.sim.now + 3_600_000); // British summer time
    const map = !!this.doc.querySelector('.round, .fullscreen') && !this.doc.querySelector('.sheet, .reveal, .huddle');
    // A page scrolled up doesn't show through the clock and battery.
    const scrolled = Math.max(this.doc.body.scrollTop, this.doc.documentElement.scrollTop) > 6;
    this.bar.className = `bar ${map ? 'dark' : scrolled ? 'solid' : ''}`;
    this.home.className = `home ${map ? 'dark' : ''}`;
    this.home.style.display = this.doc.querySelector('.sheet') ? 'none' : 'block';
    this.bar.innerHTML = `<span>${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}</span><svg viewBox="0 0 62 14" fill="currentColor"><rect x="0" y="8" width="3" height="6" rx="1"/><rect x="5" y="5" width="3" height="9" rx="1"/><rect x="10" y="2" width="3" height="12" rx="1"/><rect x="15" y="0" width="3" height="14" rx="1"/><rect x="30" y="1" width="26" height="12" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="32.4" y="3.4" width="18" height="7.2" rx="1.6"/><rect x="58" y="5" width="2.4" height="4.4" rx="1"/></svg>`;
    // spotlight
    const sp = this.spots.find((x) => t >= x.t0 && t < x.t1);
    const r = sp && this.rect(sp.at);
    if (sp && r) {
      const a = window01(t, sp.t0, sp.t1, 0.22);
      const grow = lerp(16, 0, ramp(t, sp.t0, 0.35, out)) + Math.sin((t - sp.t0) * 5) * 1.2;
      const pad = sp.pad + grow;
      this.spotEl.className = `spot ${sp.soft ? 'soft' : ''}`;
      css(this.spotEl, { display: 'block', opacity: String(a), left: `${r.x - pad}px`, top: `${r.y - pad}px`, width: `${r.w + pad * 2}px`, height: `${r.h + pad * 2}px`, borderRadius: `${sp.round + pad / 2}px` });
    } else this.spotEl.style.display = 'none';
    // finger
    const tp = this.taps.find((x) => t >= x.t - 0.5 && t < x.t + 0.4);
    const q = tp && this.rect(tp.at);
    if (tp && q) this.lastTap = { t: tp.t, x: q.x + q.w / 2, y: q.y + q.h / 2 };
    const L = this.lastTap;
    if (L && t >= L.t - 0.5 && t < L.t + 0.4) {
      const come = ramp(t, L.t - 0.5, 0.4, out);
      const press = 1 - 0.22 * Math.max(0, 1 - Math.abs(t - L.t) / 0.12);
      css(this.finger, { display: 'block', left: `${L.x + (1 - come) * 46}px`, top: `${L.y + (1 - come) * 74}px`, opacity: String(Math.min(come * 1.4, 1 - ramp(t, L.t + 0.18, 0.2, inn))), transform: `scale(${press})` });
      const k = (t - L.t) / 0.4;
      css(this.ripple, { display: k >= 0 && k < 1 ? 'block' : 'none', left: `${L.x}px`, top: `${L.y}px`, transform: `scale(${0.5 + out(clamp(k)) * 1.1})`, opacity: String(1 - clamp(k)) });
    } else {
      this.finger.style.display = 'none';
      this.ripple.style.display = 'none';
    }
    const sl = this.slides.find((x) => t >= x.t - 0.4 && t < x.t + x.dur + 0.3);
    const b = sl && this.rect(sl.sel);
    if (sl && b) {
      const come = ramp(t, sl.t - 0.4, 0.35, out);
      css(this.finger, { display: 'block', left: `${b.x + lerp(sl.from, sl.to, ramp(t, sl.t, sl.dur)) * b.w}px`, top: `${b.y + b.h / 2 + (1 - come) * 50}px`, opacity: String(Math.min(come, 1 - ramp(t, sl.t + sl.dur + 0.08, 0.2, inn))), transform: 'scale(0.9)' });
    }
  }
  private lastTap: { t: number; x: number; y: number } | null = null;

  /** Where the corners of the glass are when the phone is by itself on the picture. */
  private corners(p: { x: number; y: number; s: number; r: number }): Quad {
    const a = (p.r * Math.PI) / 180;
    const [w, h] = [195 * p.s, (this.H / 2) * p.s];
    return ([[-w, -h], [w, -h], [w, h], [-w, h]] as Quad).map(([x, y]) => [p.x + x * Math.cos(a) - y * Math.sin(a), p.y + x * Math.sin(a) + y * Math.cos(a)]);
  }

  /** The phone's own keyboard, up from t0 to t1. Keys light up as type() presses them. */
  keyboard(t0: number, t1: number) {
    this.keys.innerHTML = ['1234567890', 'qwertyuiop', 'asdfghjkl', '⇧zxcvbnm⌫', '⌄ .↵']
      .map((row) => `<div>${[...row].map((c) => `<i class="${/[⇧⌫⌄↵]/.test(c) ? 'fn' : c === ' ' ? 'space' : ''}" data-k="${c.toUpperCase()}">${c === ' ' ? 'space' : c.toUpperCase()}</i>`).join('')}</div>`)
      .join('');
    this.stage.scene.during(-9, 1e9, (t) => {
      const k = Math.min(ramp(t, t0, 0.25, out), 1 - ramp(t, t1, 0.22, inn));
      css(this.keys, { display: k > 0 ? 'block' : 'none', transform: `translateY(${(1 - k) * 105}%)` });
      const hit = this.pressed.findLast((x) => t >= x.t && t < x.t + 0.13)?.k;
      for (const e of this.keys.querySelectorAll<HTMLElement>('i')) e.classList.toggle('on', e.dataset.k === hit);
    });
  }
  private pressed: { t: number; k: string }[] = [];
}

// ---------------- one chapter ----------------
export class Scene {
  phones: Phone[] = [];
  private todo: { t: number; fn: () => void; done?: boolean }[] = [];
  private hooks: { t0: number; t1: number; fn: (t: number) => void }[] = [];
  private keys: { t: number; g: number; rate: number }[] = [];
  /** The bird's-eye camera. */
  cam = new Track<Cam>({ x: -60, y: 0, span: 760, pitch: 48, bearing: -14, px: 0.5, py: 0.46 });
  /** How much the brand backdrop covers the park (1: all of it). */
  backdrop = new Track<{ a: number }>({ a: 0 });
  shade = new Track<{ a: number }>({ a: 1 });
  title = true;
  ends = true;
  /** Say something over a player's head: [from, to, player, words]. */
  says: [number, number, Pid, string][] = [];
  halos: [number, number, Pid, string][] = [];
  hide = new Set<Pid>();
  /** Players who pop up at a moment instead of being there from the start. */
  pops = new Map<Pid, number>();
  /** Before this, nobody has a side yet. */
  teamsFrom = -1;
  /** The backdrop only covers the picture down to here, for words and buttons over the park. */
  deep = 0;
  /** Only the picture: no captions, chapter bar or map credit. */
  bare = false;
  confetti: number | null = null;
  names = true;
  /** Keep the marks where runners were pinged on the park until this time. */
  ghostsUntil = -1;
  trailSec: number | null = null;
  tagWords = true;
  extraFx: { t0: number; dur: number; fx: Omit<Fx, 'k'> }[] = [];
  /** Real life. */
  footage = new Live();

  constructor(
    readonly stage: Stage,
    readonly ch: Chapter,
  ) {}
  get dur() {
    return this.ch.dur;
  }
  get sim() {
    return this.stage.sim;
  }
  /** When a cue in the script is said. */
  cue(name: string): number {
    const t = this.ch.cues[name];
    if (t === undefined) throw new Error(`no cue [[${name}]] in ${this.ch.id}`);
    return t;
  }
  at(t: number, fn: () => void) {
    this.todo.push({ t, fn });
    this.todo.sort((a, b) => a.t - b.t);
  }
  during(t0: number, t1: number, fn: (t: number) => void) {
    this.hooks.push({ t0, t1, fn });
  }
  /** From film time t, the game is at g seconds and runs at this speed. */
  play(t: number, g: number, rate = 1) {
    this.keys.push({ t, g, rate });
    this.keys.sort((a, b) => a.t - b.t);
  }
  gameAt(t: number): number | null {
    if (!this.keys.length) return null;
    let k = this.keys[0];
    for (const x of this.keys) if (x.t <= t + 1e-6) k = x;
    return k.g + (t - k.t) * k.rate;
  }
  rateAt(t: number): number {
    let k = this.keys[0];
    for (const x of this.keys) if (x.t <= t + 1e-6) k = x;
    return k?.rate ?? 1;
  }
  async phone(pid: Pid, o: ConstructorParameters<typeof Phone>[2] = {}): Promise<Phone> {
    const p = new Phone(this.stage, pid, o);
    this.phones.push(p);
    this.stage.specs.set(p.key, p);
    await p.mount();
    return p;
  }
  /** Cut to a real-life shot (see shots.py) from t0 to t1. With a phone, the app runs on the phone in the footage. */
  live(t0: number, t1: number, shot: string, o: ShotOpts = {}): Shot {
    const x = new Shot(shot, t0, t1, o);
    this.footage.add(x);
    return x;
  }
  /** The same, but at `lift` the app comes out of the hand and carries on by itself on the blue backdrop. */
  liveLift(t0: number, lift: number, shot: string, phone: Phone, o: ShotOpts = {}): Shot {
    return this.live(t0, lift + LIFT + 0.7, shot, { phone, lift, fadeOut: 0.65, ...o });
  }
  /** Something else to draw in every picture from t0 to t1, which may take a while. */
  inset(t0: number, t1: number, draw: (t: number) => Promise<void>) {
    this.insets.push({ t0, t1, draw });
  }
  insets: { t0: number; t1: number; draw: (t: number) => Promise<void> }[] = [];
  /** Words on the picture. slam: they land with a bang instead of growing. */
  label(t0: number, t1: number, text: string, o: { x?: number; y: number; kind?: 'pill' | 'big' | 'sub' | 'mode'; color?: string; html?: boolean; size?: number; slam?: number }) {
    const el = div(`label ${o.kind ?? 'pill'}`, document.getElementById('labels')!);
    if (o.html) el.innerHTML = text;
    else el.textContent = text;
    if (o.color) el.style.setProperty('--c', o.color);
    if (o.size) el.style.fontSize = `${o.size}px`;
    css(el, { left: `${o.x ?? 540}px`, top: `${o.y}px`, display: 'none' });
    this.during(-9, 1e9, (t) => {
      const a = t < t0 || t > t1 ? 0 : window01(t, t0, t1, 0.24);
      const grow = o.slam === undefined ? `scale(${lerp(0.7, 1, ramp(t, t0, 0.36, out))})` : `scale(${lerp(1.9, 1, ramp(t, t0, 0.17, out)) + 0.05 * Math.sin(clamp((t - t0 - 0.17) / 0.3) * Math.PI)}) rotate(${o.slam}deg)`;
      css(el, { display: a > 0 ? 'block' : 'none', opacity: String(o.slam === undefined ? a : Math.min(1, a * 2.5)), transform: `translate(-50%, -50%) ${grow}` });
    });
    return el;
  }
  fx(t0: number, dur: number, fx: Omit<Fx, 'k'>) {
    this.extraFx.push({ t0, dur, fx });
  }
  /** A word that lands on the footage with a flash. */
  hit(t: number, dur: number, word: string, o: { x?: number; y: number; color?: string; size?: number; quiet?: boolean }) {
    const flash = div('flash', document.getElementById('labels')!);
    this.during(-9, 1e9, (now) => css(flash, { display: now >= t && now < t + 0.2 ? 'block' : 'none', opacity: String(0.6 * (1 - clamp((now - t) / 0.2))) }));
    const el = this.label(t, t + dur, `<div class="hit" style="--c:${o.color ?? '#FFB020'}"><svg viewBox="-100 -100 200 200" preserveAspectRatio="none"></svg><b></b></div>`, { x: o.x, y: o.y, html: true, kind: 'big', size: o.size ?? 150, slam: -6 });
    el.querySelector('b')!.textContent = word;
    this.during(t, t + dur, (now) => {
      const k = now - t;
      const pts = Array.from({ length: 36 }, (_, i) => {
        const a = (i / 36) * Math.PI * 2 + k * 0.25;
        const r = i % 2 ? 66 + 4 * Math.sin(i * 5) : 92 + 7 * Math.sin(i * 3.1);
        return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`;
      });
      el.querySelector('svg')!.innerHTML = `<polygon points="${pts.join(' ')}" fill="var(--c)" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>`;
    });
    if (!o.quiet) this.at(t, () => this.stage.sound('hit', t));
    return el;
  }
  runDue(t: number) {
    for (;;) {
      const x = this.todo.find((y) => !y.done && y.t <= t + 1e-6);
      if (!x) break;
      x.done = true;
      x.fn();
    }
    for (const h of this.hooks) if (t >= h.t0 && t < h.t1) h.fn(t);
  }
}

// ---------------- the stage ----------------
export class Stage {
  t = 0; // film time in this chapter, ms (phones read it)
  wall = 0; // time of day in the example game, ms
  revs = 0;
  sim!: Sim;
  scene!: Scene;
  world = new World();
  specs = new Map<string, Phone>();
  sounds: { t: number; name: string; gain?: number }[] = [];
  private timing!: { chapters: Chapter[] };
  private chunks: { t0: number; t1: number; words: Word[] }[] = [];
  private pings = 0;
  private fx: { from: number; dur: number; fx: Omit<Fx, 'k'> }[] = [];
  private ghosts: { from: number; fx: Omit<Fx, 'k'> }[] = [];
  private free = new Set<string>();
  private zoneR: number | null = null;
  private entering = new Map<string, () => void>();
  private runs = new Map<string, { t: number; m: number; x: number; y: number }>();

  // ---------- what the phones ask ----------
  phoneSpec(key: string) {
    const p = this.specs.get(key)!;
    const c = CAST.find((x) => x.id === p.pid)!;
    const o = p.opts;
    return {
      dpr: o.dpr ?? 2,
      local: {
        'tq.profile': { name: c.name, emoji: c.emoji, color: c.color },
        'tq.prefs': { units: 'metric', mapTheme: 'day', sound: true, vibrate: true, keepAwake: true, onboarded: true, ageOk: true, ranksOn: true, presets: [] },
        'tq.videoSeen': '1',
        ...o.local,
      },
      session: { 'tq.roleSeen': o.roleSeen === false ? '' : `${CODE}:1` },
    };
  }
  command(key: string, cmd: Command): CommandResult {
    const p = this.specs.get(key)!;
    const r = p.sim.send(p.pid, cmd);
    queueMicrotask(() => this.scene.phones.forEach((p) => p.api?.session?.view && p.show()));
    return structuredClone(r);
  }
  enter(key: string): Promise<{ code: string }> {
    return new Promise((ok) => this.entering.set(key, () => ok({ code: CODE })));
  }
  /** Let a phone that pressed Host or Join into the game. */
  letIn(pid: Pid) {
    this.entering.get(pid)?.();
    this.entering.delete(pid);
    queueMicrotask(() => queueMicrotask(() => this.scene.phones.forEach((p) => p.api?.session && p.show())));
  }
  buzz(key: string, pattern: string) {
    const names: Record<string, string> = { '[80,60,80]': 'ping', '[200,80,200,80,200]': 'pinged', '[400,100,400]': 'tag', '[150,80,150,80,150]': 'zone', '[100,50,100,50,300]': 'start', '[60,40,60]': 'good', '[300,100,300,100,300]': 'urgent', '[40]': 'msg', '[120,60,120]': 'shout' };
    const p = this.specs.get(key);
    if (this.t >= 0 && names[pattern] && p && p.place.at(this.t / 1000).a > 0.3 && !this.mute) this.sound(names[pattern], this.t / 1000);
  }
  mute = false;
  tagText = 'TAGGED!';
  sound(name: string, t: number, gain?: number) {
    if (t < 0 || this.sounds.some((x) => x.name === name && Math.abs(x.t - t) < 0.25)) return;
    this.sounds.push({ t: +t.toFixed(3), name, ...(gain ? { gain } : {}) });
  }

  /** Switch the park (and phones without a game of their own) to another game. */
  swap(sim: Sim) {
    this.sim = sim;
    this.lastT = this.t;
    this.pings = sim.room.s.pingCount;
    this.free = new Set(sim.room.freeRunners().map((p) => p.id));
    this.runs.clear();
    this.fx = [];
    this.zoneR = null;
  }

  /** When real life is on the picture, for the sounds of the woods. */
  lives() {
    return this.scene.footage.shots.map((x) => ({ shot: x.name, t0: +x.t0.toFixed(3), t1: +Math.min(x.t1, x.o.lift ?? 1e9).toFixed(3) }));
  }

  // ---------- a chapter ----------
  list() {
    return this.timing.chapters.map((c) => ({ id: c.id, title: c.title, dur: c.dur, frames: Math.round(c.dur * FPS) }));
  }
  async init() {
    this.timing = await (await fetch('./voice/timing.json')).json();
    await Promise.all(['800 40px "Inter Variable"', '900 40px "Unbounded Variable"'].map((f) => document.fonts.load(f)));
    await this.world.init(document.getElementById('map')!, document.getElementById('over') as HTMLCanvasElement);
  }
  async load(id: string) {
    // The poster is a scene without words.
    const ch = this.timing.chapters.find((c) => c.id === id) ?? { id, title: '', dur: 4, words: [], lines: [], cues: {} };
    const def = SCENES.find((s) => s.id === id)!;
    this.sounds = [];
    this.sim = new Sim(def.sim());
    if (def.from !== null) {
      this.sim.joinAll();
      this.sim.start();
      this.sim.advanceTo(def.from - 2.05);
    }
    this.t = -2000;
    this.wall = this.sim.now;
    this.scene = new Scene(this, ch);
    this.chunks = chunk(ch);
    this.buildChapters(ch);
    await def.build(this.scene);
    await this.scene.footage.load();
    this.pings = this.sim.room.s.pingCount;
    this.free = new Set(this.sim.room.freeRunners().map((p) => p.id));
    // Two quiet seconds first, so everything on screen has settled.
    for (let t = -2; t < -0.01; t += 0.1) await this.at(t);
    if (this.scene.title) this.sound('whoosh', 0.62, 0.8);
    if (this.scene.ends) this.sound('whoosh', this.scene.dur - 0.36, 0.8);
    return { frames: Math.round(ch.dur * FPS) };
  }

  async frame(i: number) {
    await this.at(i / FPS);
  }

  private async at(t: number) {
    const s = this.scene;
    this.t = t * 1000;
    s.runDue(t);
    const g = s.gameAt(t);
    if (g !== null) this.sim.advanceTo(g);
    else this.sim.advance(Math.max(0, this.t - (this.lastT ?? this.t)));
    this.lastT = this.t;
    this.wall = this.sim.now;
    this.notice(t);
    for (const p of s.phones) {
      if (p.on) await p.frameAt(t);
      else p.box.style.visibility = 'hidden';
    }
    for (const x of s.insets) if (t >= x.t0 && t < x.t1) await x.draw(t);
    const cover = s.backdrop.at(t).a;
    await s.footage.draw(t);
    const real = s.footage.covers(t);
    if (cover < 0.999 && !real) await this.drawWorld(t);
    // Footage needs less of a shadow under the words than the map does.
    const now = s.footage.at(t);
    const bright = now ? now.alpha(t) * (1 - now.lifted(t)) : 0;
    css(document.getElementById('scrim')!, { opacity: String(1 - bright) });
    css(document.getElementById('scrim2')!, { opacity: String(bright) });
    css(document.getElementById('backdrop')!, { opacity: String(cover), display: cover <= 0.001 ? 'none' : 'block' });
    drawConfetti(document.getElementById('confetti') as HTMLCanvasElement, s.confetti === null ? -1 : t - s.confetti);
    this.drawCaption(t);
    this.drawChapters(t);
    this.drawCard(t);
    document.getElementById('stage')!.classList.toggle('bare', s.bare);
    document.getElementById('stage')!.classList.toggle('deep', s.deep > 0);
    document.getElementById('stage')!.style.setProperty('--deep', `${s.deep}px`);
    css(document.getElementById('credit')!, { opacity: (!real && (cover < 0.5 || s.deep > 0)) || s.phones.some((p) => p.on && p.inShot(t, 0) && p.doc.querySelector('.map')) ? '1' : '0' });
  }
  private lastT: number | undefined;

  /** Turn what just happened in the game into something to see and hear. */
  private notice(t: number) {
    const room = this.sim.room;
    const now = new Set(room.freeRunners().map((p) => p.id));
    if (room.s.pingCount > this.pings) {
      this.pings = room.s.pingCount;
      const seen = new Map(this.sim.view('kai').pings.filter((p) => p.n === this.pings).map((p) => [p.pid, p.at]));
      this.ghosts = [];
      for (const c of CAST) {
        const ll = seen.get(c.id);
        if (!ll || this.scene.hide.has(c.id)) continue;
        const [x, y] = this.sim.xyOf(ll);
        this.fx.push({ from: t, dur: 1.5, fx: { kind: 'ping', x, y, color: '#19D3FF' } });
        this.ghosts.push({ from: t, fx: { kind: 'ghost', x, y, color: '#19D3FF', avatar: c.emoji, text: room.s.pings.some((p) => p.n === this.pings && p.pid === c.id && p.decoy) ? 'Fake spot' : `${c.name} was here` } });
      }
      if (seen.size) this.sound('ping', t);
    }
    for (const id of this.free)
      if (!now.has(id)) {
        const [x, y] = this.sim.where(id as Pid);
        if (this.scene.tagWords) this.fx.push({ from: t, dur: 1.7, fx: { kind: 'tag', x, y, color: '#FF4F7B', text: this.tagText } });
        this.sound('tag', t);
      }
    this.free = now;
  }

  /** Where to draw a player: exact at normal speed, evened out over a moment when the game runs fast. */
  private drawnAt(id: Pid, g: number, rate: number): [number, number] {
    const w = rate > 12 ? rate * 0.16 : 0;
    if (!w) return this.sim.whereAt(id, Math.max(0, g));
    let x = 0;
    let y = 0;
    for (let i = -5; i <= 5; i++) {
      const [a, b] = this.sim.whereAt(id, Math.max(0, g + (i / 5) * w));
      x += a / 11;
      y += b / 11;
    }
    return [x, y];
  }

  tokens(t: number): Token[] {
    const s = this.scene;
    const rate = s.rateAt(t);
    const out: Token[] = [];
    for (const c of CAST) {
      if (s.hide.has(c.id)) continue;
      const p = this.sim.room.player(c.id);
      if (!p) continue;
      const [x, y] = this.drawnAt(c.id, this.sim.g, rate);
      const speed = this.sim.speed(c.id) * (rate > 0 ? 1 : 0);
      // Steps follow the ground covered; when the game runs fast, the legs don't have to keep up.
      const r = this.runs.get(c.id) ?? { t, m: 0, x, y };
      const dt = Math.max(0, t - r.t);
      const m = r.m + (rate > 2.5 ? (speed > 0.4 ? dt * 4.2 : 0) : Math.hypot(x - r.x, y - r.y));
      this.runs.set(c.id, { t, m, x, y });
      const playing = this.sim.room.playing;
      const say = s.says.find(([a, b, id]) => id === c.id && t >= a && t < b);
      const halo = s.halos.find(([a, b, id]) => id === c.id && t >= a && t < b);
      out.push({ id: c.id, name: c.name, avatar: c.emoji, color: c.color, team: (playing || this.sim.room.s.phase === 'over') && t >= s.teamsFrom ? p.team : null, scale: s.pops.has(c.id) ? ramp(t, s.pops.get(c.id)!, 0.42, back) : 1, x, y, run: m, speed, out: p.status === 'caught', say: say?.[3], sayAlpha: say ? window01(t, say[0], say[1], 0.22) : 0, halo: halo?.[3], noName: !s.names });
    }
    return out;
  }

  private async drawWorld(t: number) {
    const s = this.scene;
    const w = this.world;
    const cam = s.cam.at(t);
    w.look(cam);
    for (let i = 0; i < 800; i++) {
      w.map.redraw();
      if (w.ready()) break;
      await realWait(4);
    }
    w.map.redraw();
    const room = this.sim.room;
    const g = Math.max(0, this.sim.g) * 1000;
    let zone: ZoneShape | null = room.s.settings.zone;
    let next: ZoneShape | null = null;
    let flash = 0;
    if (room.s.zoneStages.length) {
      const z = zoneAt(room.s.zoneStages, g);
      zone = z.cur;
      const v = this.sim.view('maya');
      next = v.zone.next?.shape ?? null;
      if (zone.kind === 'circle') {
        // The ring glides to its new size; in the game it changes at once.
        const dt = 1 / FPS;
        this.zoneR = this.zoneR === null ? zone.r : lerp(this.zoneR, zone.r, 1 - Math.exp(-dt * 5));
        flash = clamp(Math.abs(this.zoneR - zone.r) / 22);
        zone = { ...zone, r: this.zoneR };
      }
    }
    const span = s.trailSec ?? (s.rateAt(t) > 2.5 ? 26 : 7);
    const trails: Trail[] = [];
    if (this.sim.g > 0)
      for (const c of CAST) {
        const p = room.player(c.id);
        if (!p || s.hide.has(c.id) || p.status === 'caught' || !p.team) continue;
        const pts: [number, number][] = [];
        for (let i = 0; i <= 26; i++) {
          const q = this.drawnAt(c.id, this.sim.g - span * (1 - i / 26), s.rateAt(t));
          const l = pts[pts.length - 1];
          if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > 0.3) pts.push(q);
        }
        trails.push({ color: p.team === 'tagger' ? TAGGER : RUNNER, pts });
      }
    const fx: Fx[] = [];
    if (t < s.ghostsUntil) for (const x of this.ghosts) fx.push({ ...x.fx, k: Math.min(ramp(t, x.from, 0.3, out), 1 - ramp(t, s.ghostsUntil - 0.4, 0.4)) } as Fx);
    for (const x of [...this.fx, ...s.extraFx.map((e) => ({ from: e.t0, dur: e.dur, fx: e.fx }))]) if (t >= x.from && t < x.from + x.dur) fx.push({ ...x.fx, k: (t - x.from) / x.dur } as Fx);
    const g0 = this.sim.g;
    const safeEnd = room.s.settings.safe?.length && room.s.phase === 'hunt' && g0 < 120 + 300;
    w.draw(
      {
        cam,
        tokens: this.tokens(t),
        trails,
        fx,
        zone,
        next,
        nogo: room.s.settings.nogo,
        safe: room.s.phase === 'lobby' || room.s.phase === 'headstart' || safeEnd ? room.s.settings.safe : [],
        drops: room.s.drops.map((d) => ({ at: d.at, alpha: 1 })),
        shade: s.shade.at(t).a,
        zoneFlash: flash,
      },
      t,
    );
  }

  // ---------- words, chapters, cards ----------
  private drawCaption(t: number) {
    const el = document.getElementById('caption')!;
    const i = this.chunks.findIndex((c, k) => t >= c.t0 - 0.14 && t < Math.min(c.t1 + 0.4, (this.chunks[k + 1]?.t0 ?? 1e9) - 0.14));
    if (i < 0) return void (el.innerHTML = '');
    const c = this.chunks[i];
    el.innerHTML = '';
    const p = document.createElement('p');
    p.style.margin = '0';
    c.words.forEach((w, k) => {
      const e = document.createElement('span');
      const end = c.words[k + 1]?.t0 ?? w.t1 + 0.12;
      e.className = t < w.t0 - 0.03 ? 'next' : t < end - 0.03 ? 'now' : '';
      e.textContent = w.w;
      p.append(e, ' ');
    });
    const pop = ramp(t, c.t0 - 0.14, 0.16, out);
    css(p, { transform: `translateY(${lerp(14, 0, pop)}px)`, opacity: String(pop) });
    el.append(p);
  }
  private segs: HTMLElement[] = [];
  private buildChapters(ch: Chapter) {
    document.getElementById('phones')!.replaceChildren();
    document.getElementById('labels')!.replaceChildren();
    this.specs.clear();
    this.fx = [];
    this.ghosts = [];
    this.runs.clear();
    this.zoneR = null;
    this.lastT = undefined;
    this.mute = false;
    this.tagText = 'TAGGED!';
    const el = document.getElementById('chapters')!;
    el.innerHTML = '<div class="segs"></div><div class="name"></div>';
    const box = el.firstElementChild as HTMLElement;
    this.segs = this.timing.chapters.map((c) => {
      const i = document.createElement('i');
      i.style.flex = `${c.dur} 1 0`;
      const b = document.createElement('b');
      i.append(b);
      box.append(i);
      return b;
    });
    el.querySelector('.name')!.textContent = ch.title;
    const n = this.timing.chapters.indexOf(ch);
    const card = document.getElementById('card')!;
    card.innerHTML = `<div class="wipe a"></div><div class="wipe b"></div><div class="num">${n}</div><div class="title"></div>`;
    card.querySelector('.title')!.textContent = ch.title;
  }
  private drawChapters(t: number) {
    const n = this.timing.chapters.indexOf(this.scene.ch);
    this.segs.forEach((b, i) => (b.style.width = i < n ? '100%' : i > n ? '0' : `${clamp(t / this.scene.dur) * 100}%`));
  }
  /** The title card at the start of a chapter, and the sweep that covers the cut at its end. */
  private drawCard(t: number) {
    const s = this.scene;
    const card = document.getElementById('card')!;
    const [a, b, num, title] = [...card.children] as HTMLElement[];
    const end = s.dur;
    let xa = 120;
    let xb = 120;
    if (s.title && t < TITLE_FOR + 0.6) {
      xb = 100 * ramp(t, TITLE_FOR - 0.02, 0.42, inn);
      xa = 100 * ramp(t, TITLE_FOR + 0.09, 0.42, inn);
    } else if (s.ends && t > end - 0.5) {
      xa = -100 + 100 * ramp(t, end - 0.45, 0.3, out);
      xb = -100 + 100 * ramp(t, end - 0.36, 0.32, out);
    }
    const on = Math.abs(xb) < 100 || Math.abs(xa) < 100;
    card.style.display = on ? 'block' : 'none';
    if (!on) return;
    css(a, { transform: `translateX(${xa * 1.25}%) skewX(-10deg)` });
    css(b, { transform: `translateX(${xb * 1.25}%) skewX(-10deg)` });
    const show = s.title && t < TITLE_FOR + 0.5;
    const k = ramp(t, 0, 0.32, out);
    const away = ramp(t, TITLE_FOR - 0.02, 0.4, inn);
    css(title, { opacity: show ? String(k) : '0', transform: `translateX(${lerp(-90, 0, k) + away * 1250}px)` });
    css(num, { opacity: show ? String(k) : '0', transform: `translateX(${lerp(-50, 0, k) + away * 1250}px)` });
  }
}

/** Captions: a sentence or a clause at a time, two lines at most. */
function chunk(ch: Chapter) {
  const out: { t0: number; t1: number; words: Word[] }[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (cur.length) out.push({ t0: cur[0].t0, t1: cur[cur.length - 1].t1, words: cur });
    cur = [];
  };
  const ends = new Set(ch.lines.map((n) => n - 1));
  ch.words.forEach((w, i) => {
    cur.push(w);
    const len = cur.map((x) => x.w).join(' ').length;
    // What is left of this sentence: don't leave one or two words alone on the next caption.
    let rest = '';
    for (let k = i + 1; k < ch.words.length && !/[.!?]$/.test(ch.words[k - 1].w) && !ends.has(k - 1); k++) rest += ` ${ch.words[k].w}`;
    if (ends.has(i) || /[.!?]$/.test(w.w)) {
      const next = ch.words[i + 1];
      // Short sentences share a caption with the next one.
      let nl = 0;
      if (next && !ends.has(i)) for (let k = i + 1; k < ch.words.length; k++) { nl += ch.words[k].w.length + 1; if (/[.!?]$/.test(ch.words[k].w) || ends.has(k)) break; }
      if (!ends.has(i) && len + nl <= 44 && next.t0 - w.t1 < 0.5) return;
      flush();
    } else if (len + rest.length <= 60) return;
    else if (/,$/.test(w.w) && len >= 18) flush();
    else if (len >= 40 && rest.length > 12) {
      // … unless a comma is just ahead, which is a better place to stop.
      const on = /^[^,]*,/.exec(rest);
      if (!on || len + on[0].length > 56) flush();
    }
  });
  flush();
  return out;
}

export const beatsFrom = (story: Beat[], skip: string[] = []) => story.filter((b) => !skip.includes(b.id));

const stage = new Stage();
(window as any).__stage = stage;
(window as any).stageReady = stage.init().then(() => true);
