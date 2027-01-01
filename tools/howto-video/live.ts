// Real life on the stage: footage of the players, and phones in people's hands with the running app on their screens.
// live.py makes the pictures (one per frame) and says where the phone's screen and the players' heads are in each.
import { AVATAR_URL } from '../../src/client/brand/avatars';
import { back, clamp, inOut, lerp, out, ramp, window01 } from './lib';
import { CAST, type Pid } from './sim';
import type { Phone } from './stage';

const FPS = 30;
/** How long the app takes to come out of a hand and fill the picture. */
export const LIFT = 0.55;

/** Corners: top left, top right, bottom right, bottom left. */
export type Quad = [number, number][];
interface Info {
  n: number;
  ext: string;
  quad?: Quad[];
  /** For each player, in every picture: the middle of the head, its top, and how tall it is. */
  who?: Partial<Record<Pid, [number, number, number][]>>;
}

export type Side = 'runner' | 'tagger' | 'out' | null;
export interface TagOpts {
  from?: number;
  to?: number;
  /** The colour round the tag. Without it: the side this player is on in the example game. */
  side?: Side | ((t: number) => Side);
  text?: string | ((t: number) => string);
  /** Only the avatar. */
  small?: boolean | ((t: number) => boolean);
  /** Under the chin instead of over the head. */
  below?: boolean;
  dx?: number;
  dy?: number;
  size?: number;
  /** Jumps at this moment, when something about it changes. */
  pop?: number;
}

export interface ShotOpts {
  /** The phone whose screen is the app. */
  phone?: Phone;
  /** Seconds into the footage where it starts. */
  from?: number;
  /** When the app comes out of the hand and fills the picture; the footage stays behind it, out of focus. */
  lift?: number;
  fadeIn?: number;
  fadeOut?: number;
  /** How much closer the first moment is, so the cut has some punch. */
  punch?: number;
  /** When the phone buzzes in the hand. */
  buzz?: [number, number];
  /** Darker and out of focus, for words on top. */
  dim?: number;
  blur?: number;
  /** Name tags for the players whose heads were followed: false for none, or something else for some of them. */
  tags?: false | Partial<Record<Pid, TagOpts | false>>;
  /** Say whose phone it is, over the phone (unless false). */
  owner?: false;
  /** Runs backwards and forwards if it's on for longer than it lasts. */
  bounce?: boolean;
  /** Keep other phones in the picture. */
  over?: boolean;
}

export class Shot {
  info!: Info;
  constructor(
    readonly name: string,
    readonly t0: number,
    readonly t1: number,
    readonly o: ShotOpts,
  ) {}
  async load() {
    const r = await fetch(`./live/${this.name}.json`);
    if (!r.ok) {
      // film.mjs --draft: carry on without footage that isn't made yet.
      if (!(window as any).__draft) throw new Error(`no footage called ${this.name}: run live.py`);
      this.info = { n: 9999, ext: '', quad: [[[240, 260], [840, 260], [840, 1558], [240, 1558]]] };
      return;
    }
    this.info = await r.json();
    const until = Math.min(this.t1, this.o.lift ?? 1e9);
    const need = Math.round((until - this.t0 + (this.o.from ?? 0)) * FPS);
    if (need > this.info.n + 2 && !this.o.bounce) console.warn(`${this.name} is ${((need - this.info.n) / FPS).toFixed(2)} s too short`);
    if (this.o.phone && !this.info.quad) throw new Error(`there is no phone in ${this.name}`);
  }
  /** Which picture is on at time t. It stops when the app has left the hand. */
  index(t: number): number {
    const end = this.o.lift === undefined ? t : Math.min(t, this.o.lift + LIFT);
    const i = Math.round((end - this.t0 + (this.o.from ?? 0)) * FPS);
    const last = this.info.n - 1;
    if (this.o.bounce && i > last) return Math.abs(((i - last) % (2 * last)) - last);
    return clamp(i, 0, last);
  }
  /** A little closer at the cut, and shaking while the phone buzzes. */
  private look(t: number): { z: number; dx: number; dy: number } {
    const z = (1 + (this.o.punch ?? 0.045) * (1 - out(clamp((t - this.t0) / 0.4)))) * (this.o.buzz ? 1.02 : 1);
    const b = this.o.buzz;
    const f = Math.round(t * FPS);
    return b && t >= b[0] && t < b[1] ? { z, dx: f % 2 ? 7 : -7, dy: ((f % 3) - 1) * 3 } : { z, dx: 0, dy: 0 };
  }
  private moved(t: number, [x, y]: [number, number]): [number, number] {
    const { z, dx, dy } = this.look(t);
    return [540 + (x - 540) * z + dx, 900 + (y - 900) * z + dy];
  }
  quad(t: number): Quad {
    return (this.info.quad![this.index(t)] ?? this.info.quad![0]).map((p) => this.moved(t, p));
  }
  /** Middle of a head, its top, and its height on the picture; evened out over a few pictures. */
  head(pid: Pid, t: number): [number, number, number] | null {
    const list = this.info.who?.[pid];
    if (!list) return null;
    const i = this.index(t);
    let n = 0;
    const v = [0, 0, 0];
    for (let k = Math.max(0, i - 3); k <= Math.min(list.length - 1, i + 3); k++, n++) list[k].forEach((x, j) => (v[j] += x));
    const [x, y] = this.moved(t, [v[0] / n, v[1] / n]);
    return [x, y, (v[2] / n) * this.look(t).z];
  }
  alpha(t: number): number {
    return Math.min(this.o.fadeIn ? ramp(t, this.t0, this.o.fadeIn, out) : 1, this.o.fadeOut ? 1 - ramp(t, this.t1 - this.o.fadeOut, this.o.fadeOut) : 1);
  }
  /** 0: the app is in the hand. 1: it's out. */
  lifted(t: number): number {
    return this.o.lift === undefined ? 0 : ramp(t, this.o.lift, LIFT, inOut);
  }

  private last: { i: number; pic: ImageBitmap } | null = null;
  async picture(i: number): Promise<ImageBitmap> {
    if (this.last?.i === i) return this.last.pic;
    if (!this.info.ext) {
      const c = new OffscreenCanvas(1080, 1920);
      const g = c.getContext('2d')!;
      g.fillStyle = '#3f6b4a';
      g.fillRect(0, 0, 1080, 1920);
      if (this.o.phone) g.clearRect(240, 260, 600, 1298);
      g.fillStyle = '#fff';
      g.font = '60px sans-serif';
      g.fillText(this.name, 60, 1640);
      return c.transferToImageBitmap();
    }
    const r = await fetch(`./live/${this.name}/${String(i).padStart(4, '0')}.${this.info.ext}`);
    const pic = await createImageBitmap(await r.blob()).catch((e) => {
      if (!(window as any).__draft) throw new Error(`${this.name} ${i}: ${e.message}`);
      return this.last ? createImageBitmap(this.last.pic) : createImageBitmap(new ImageData(1080, 1920));
    });
    this.last?.pic.close();
    this.last = { i, pic };
    return pic;
  }

  private key = '';
  /** Draws the shot on a canvas the size of the picture. */
  async draw(c: HTMLCanvasElement, t: number, force = false) {
    const i = this.index(t);
    const { z, dx, dy } = this.look(t);
    const k = this.lifted(t);
    const key = `${i} ${z.toFixed(4)} ${dx} ${dy} ${k.toFixed(3)}`;
    if (key === this.key && !force) return;
    this.key = key;
    const pic = await this.picture(i);
    const g = c.getContext('2d')!;
    const [W, H] = [1080, 1920];
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    const blur = lerp(this.o.blur ?? 0, 30, k);
    const s = z * (1 + 0.06 * k + (this.o.blur ? 0.04 : 0));
    g.filter = blur > 0.2 ? `blur(${blur.toFixed(1)}px)` : 'none';
    g.drawImage(pic, 540 - 540 * s + dx, 900 - 900 * s + dy, W * s, H * s);
    g.filter = 'none';
    if (this.o.phone && k < 1) {
      // Daylight on the glass, behind the fingers and in front of the app.
      const q = this.quad(t);
      g.globalCompositeOperation = 'destination-over';
      g.globalAlpha = 1 - k;
      const l = g.createLinearGradient(q[0][0], q[0][1], lerp(q[0][0], q[2][0], 0.75), lerp(q[0][1], q[2][1], 0.55));
      l.addColorStop(0, 'rgba(255,255,255,0.15)');
      l.addColorStop(0.5, 'rgba(255,255,255,0.05)');
      l.addColorStop(0.505, 'rgba(255,255,255,0.015)');
      l.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = l;
      g.beginPath();
      q.forEach(([x, y], n) => (n ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.fill();
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
    }
    const dark = Math.max(this.o.dim ?? 0, 0.74 * k);
    if (dark) {
      g.globalAlpha = dark;
      const l = g.createLinearGradient(0, 0, 0, H);
      l.addColorStop(0, '#123089');
      l.addColorStop(0.5, '#071233');
      l.addColorStop(1, '#071233');
      g.fillStyle = l;
      g.fillRect(0, 0, W, H);
      g.globalAlpha = 1;
    }
  }
}

/** The transform that puts a w × h rectangle (its top left at left, top) exactly on four corners. */
export function onto(q: Quad, left: number, top: number, w: number, h: number): string {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const [dx1, dy1, dx2, dy2] = [x1 - x2, y1 - y2, x3 - x2, y3 - y2];
  const [sx, sy] = [x0 - x1 + x2 - x3, y0 - y1 + y2 - y3];
  const det = dx1 * dy2 - dx2 * dy1;
  const G = (sx * dy2 - dx2 * sy) / det;
  const K = (dx1 * sy - sx * dy1) / det;
  const [a, b, d, e, g, k] = [(x1 - x0 + G * x1) / w, (x3 - x0 + K * x3) / h, (y1 - y0 + G * y1) / w, (y3 - y0 + K * y3) / h, G / w, K / h];
  const i = 1 - g * left - k * top;
  const m = [a, d, 0, g, b, e, 0, k, 0, 0, i, 0, x0 - a * left - b * top, y0 - d * left - e * top, 0, i].map((v) => v / i);
  return `matrix3d(${m.map((v) => v.toFixed(9)).join(',')})`;
}
/** Where a point of the glass (0 to 1 across and down) is on the picture. */
export function through(q: Quad, u: number, v: number): [number, number] {
  const m = onto(q, 0, 0, 1, 1).slice(9, -1).split(',').map(Number);
  const w = m[3] * u + m[7] * v + m[15];
  return [(m[0] * u + m[4] * v + m[12]) / w, (m[1] * u + m[5] * v + m[13]) / w];
}
export const mixQuad = (a: Quad, b: Quad, k: number): Quad => a.map(([x, y], i) => [lerp(x, b[i][0], k), lerp(y, b[i][1], k)]);

/** A player's avatar and name, in the colour of their side. */
export function nameTag(pid: Pid, parent: Element): HTMLElement {
  const who = CAST.find((c) => c.id === pid)!;
  const el = document.createElement('div');
  el.className = 'who';
  el.style.setProperty('--pc', who.color);
  const img = document.createElement('img');
  img.src = (AVATAR_URL as any)[who.emoji];
  const b = document.createElement('b');
  b.textContent = who.name;
  el.append(img, b);
  parent.append(el);
  return el;
}

/** All the footage of a chapter. */
export class Live {
  shots: Shot[] = [];
  private tags: { shot: Shot; pid: Pid; el: HTMLElement; o: TagOpts; low?: boolean }[] = [];
  private owners: { shot: Shot; el: HTMLElement }[] = [];
  private canvas = document.getElementById('live') as HTMLCanvasElement;
  private fill = document.getElementById('livefill')!;
  private layer = document.getElementById('tags')!;
  private shown: Shot | null = null;

  constructor() {
    this.layer.replaceChildren();
  }
  add(shot: Shot) {
    this.shots.push(shot);
    this.shots.sort((a, b) => a.t0 - b.t0);
  }
  async load() {
    await Promise.all(this.shots.map((s) => s.load()));
    for (const s of this.shots) {
      if (s.o.phone && s.o.owner !== false) {
        const el = nameTag(s.o.phone.pid, this.layer);
        el.querySelector('b')!.textContent += '’s phone';
        this.owners.push({ shot: s, el });
      }
      if (s.o.tags === false) continue;
      for (const pid of Object.keys(s.info.who ?? {}) as Pid[]) {
        const o = s.o.tags?.[pid];
        if (o !== false) this.tags.push({ shot: s, pid, el: nameTag(pid, this.layer), o: o ?? {} });
      }
    }
  }
  at(t: number): Shot | null {
    return this.shots.findLast((s) => t >= s.t0 - 1e-6 && t < s.t1 - 1e-6) ?? null;
  }
  /** Is a phone in someone's hand now (and how far out of it), by itself on the picture, or not there at all? */
  phase(p: Phone, t: number): { shot: Shot; k: number } | 'flat' | 'hidden' {
    const now = this.at(t);
    if (now?.o.phone === p) {
      const k = now.lifted(t);
      return k < 1 ? { shot: now, k } : 'flat';
    }
    if (now && !now.o.over && !(now.o.lift !== undefined && t >= now.o.lift)) return 'hidden';
    const mine = this.shots.filter((s) => s.o.phone === p);
    return !p.opts.flat && mine.length && !mine.some((s) => s.o.lift !== undefined && s.o.lift <= t) ? 'hidden' : 'flat';
  }
  /** Does the footage cover the whole picture? */
  covers(t: number): boolean {
    const s = this.at(t);
    return !!s && s.alpha(t) >= 0.999;
  }
  async draw(t: number) {
    const s = this.at(t);
    const a = s?.alpha(t) ?? 0;
    this.canvas.style.display = a > 0.001 ? 'block' : 'none';
    this.canvas.style.opacity = String(a);
    this.fill.style.display = s?.o.phone && a > 0.001 ? 'block' : 'none';
    this.fill.style.opacity = String(a);
    if (s) await s.draw(this.canvas, t, this.shown !== s);
    this.shown = s;
    for (const x of this.tags) this.place(x, s, t);
    for (const { shot, el } of this.owners) {
      if (shot !== s) {
        el.style.display = 'none';
        continue;
      }
      const room = shot.o.phone!.sim.room;
      const side = room.s.phase === 'lobby' ? null : room.player(shot.o.phone!.pid)?.team;
      el.className = `who ${side ?? ''}`;
      const q = shot.quad(t);
      const w = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]);
      const size = 0.8;
      const half = (el.offsetWidth || 300) * 0.5 * size + 20;
      const x = clamp((q[0][0] + q[1][0]) / 2, half, 1080 - half);
      const y = Math.max(162, (q[0][1] + q[1][1]) / 2 - 0.085 * w - 50);
      Object.assign(el.style, { display: 'flex', opacity: String(ramp(t, shot.t0 + 0.05, 0.12, out) * (1 - clamp(shot.lifted(t) * 4))), transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${size * lerp(0.7, 1, ramp(t, shot.t0 + 0.05, 0.25, back))})` });
    }
  }
  private place(tag: (typeof this.tags)[number], now: Shot | null, t: number) {
    const { shot, pid, el, o } = tag;
    const from = o.from ?? shot.t0 + 0.1;
    const to = Math.min(o.to ?? 1e9, shot.t1);
    const h = shot === now && t >= from && t < to ? shot.head(pid, t) : null;
    // Nothing for a head that is out of the picture.
    if (!h || h[0] < -20 || h[0] > 1100) return void (el.style.display = 'none');
    const c = CAST.find((x) => x.id === pid)!;
    const side = typeof o.side === 'function' ? o.side(t) : o.side === undefined ? (c.tagger ? 'tagger' : 'runner') : o.side;
    el.className = `who ${side ?? ''} ${(typeof o.small === 'function' ? o.small(t) : o.small) ? 'small' : ''}`;
    el.querySelector('b')!.textContent = (typeof o.text === 'function' ? o.text(t) : o.text) ?? c.name;
    const scale = (h: number[]) => o.size ?? clamp(h[2] / 190, 0.72, 1.15);
    const size = scale(h);
    const turn = o.pop !== undefined ? 1 + 0.35 * window01(t, o.pop - 0.05, o.pop + 0.4, 0.2) : 1;
    const half = (el.offsetWidth || 200) * 0.5 * size * turn + 16;
    // Over the head, unless there's no room under the chapter's name at some point in the shot: then below it all along.
    tag.low ??= o.below;
    if (tag.low === undefined) {
      tag.low = false;
      for (let x = from; x < to; x += 0.1) {
        const a = shot.head(pid, x);
        if (a && a[0] > -20 && a[0] < 1100 && a[1] - 96 * scale(a) < 150) tag.low = true;
      }
    }
    const below = tag.low;
    const x = clamp(h[0] + (o.dx ?? 0), half, 1080 - half);
    const y = clamp((below ? h[1] + h[2] * 1.28 : h[1] - 46 * size) + (o.dy ?? 0), 176, 1560);
    Object.assign(el.style, {
      display: 'flex',
      opacity: String(Math.min(1, ramp(t, from, 0.14, out), to < shot.t1 - 0.01 ? 1 - ramp(t, to - 0.15, 0.15) : 1)),
      transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${size * turn * lerp(0.6, 1, ramp(t, from, 0.3, back))})`,
    });
  }
}
