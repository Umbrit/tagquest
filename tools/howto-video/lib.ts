// Small helpers for timing and drawing.
export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export type Ease = (k: number) => number;
export const linear: Ease = (k) => k;
export const inOut: Ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
export const out: Ease = (k) => 1 - Math.pow(1 - k, 3);
export const inn: Ease = (k) => k * k * k;
/** Overshoots a little, then settles. */
export const back: Ease = (k) => 1 + 2.4 * Math.pow(k - 1, 3) + 1.4 * Math.pow(k - 1, 2);
/** 0 before t0, 1 after t0+dur, eased in between. */
export const ramp = (t: number, t0: number, dur: number, ease: Ease = inOut) => (dur <= 0 ? (t >= t0 ? 1 : 0) : ease(clamp((t - t0) / dur)));
/** Fades in at t0 and out before t1. */
export const window01 = (t: number, t0: number, t1: number, fade = 0.25) => Math.min(ramp(t, t0, fade, out), 1 - ramp(t, t1 - fade, fade, inn));

/** A value that moves between keyframes: [time, value, seconds to get there (ending at time + dur), ease]. */
export class Track<T extends Record<string, number>> {
  private keys: { t: number; dur: number; to: Partial<T>; ease: Ease }[] = [];
  constructor(private start: T) {}
  to(t: number, to: Partial<T>, dur = 0.9, ease: Ease = inOut): this {
    this.keys.push({ t, dur, to, ease });
    this.keys.sort((a, b) => a.t - b.t);
    return this;
  }
  at(t: number): T {
    const v = { ...this.start };
    for (const k of this.keys) {
      if (t < k.t) break;
      const e = ramp(t, k.t, k.dur, k.ease);
      for (const [n, to] of Object.entries(k.to)) (v as any)[n] = lerp((v as any)[n], to as number, e);
    }
    return v;
  }
}

export function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

export const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((ok, bad) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => bad(new Error(`no image ${src.slice(0, 80)}`));
    i.src = src;
  });

/** Always the same "random" number for the same input. */
export const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
