// Drawn things that aren't the app or the park: confetti, power cards, the ping timeline, the camera picture.
import { render, type ComponentChildren } from 'preact';
import { AVATAR_URL } from '../../src/client/brand/avatars';
import { Icon, LOGO_URL } from '../../src/client/ui/kit';
import { POWER_INFO } from '../../src/engine/room';
import type { PowerId } from '../../src/engine/types';
import { clamp, hash } from './lib';
import { CAST, type Pid } from './sim';

const COLOURS = ['#FFB020', '#19D3FF', '#FF4F7B', '#2ED47A', '#FFFFFF', '#4D86FF'];

/** Confetti, `t` seconds after it was let off. */
export function drawConfetti(canvas: HTMLCanvasElement, t: number) {
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, canvas.width, canvas.height);
  if (t < 0 || t > 5) return;
  for (let i = 0; i < 170; i++) {
    const side = i % 2 ? 1 : -1;
    const v = 900 + hash(i) * 1300;
    const a = -Math.PI / 2 + side * (0.12 + hash(i + 0.3) * 0.62) * -1;
    const drag = 1 - Math.exp(-2.1 * t);
    const x = 540 + side * 470 + (Math.cos(a) * v * drag) / 2.1 + Math.sin(t * 3 + i) * 24;
    const y = 1500 + (Math.sin(a) * v * drag) / 2.1 + 190 * t * t * (0.6 + hash(i + 0.7) * 0.5);
    g.save();
    g.translate(x, y);
    g.rotate(t * (2 + hash(i + 0.9) * 5) * side);
    g.scale(1, Math.cos(t * (5 + hash(i + 0.2) * 6) + i));
    g.globalAlpha = clamp((5 - t) / 1.2);
    g.fillStyle = COLOURS[i % COLOURS.length];
    g.fillRect(-11, -7, 22, 14);
    g.restore();
  }
}

/** Markup for a bit of JSX. */
export function html(node: ComponentChildren): string {
  const d = document.createElement('div');
  render(node, d);
  return d.innerHTML;
}

export const power = (id: PowerId, text: string = POWER_INFO[id].desc) =>
  html(
    <div class="power" style={{ '--c': POWER_INFO[id].team === 'runner' ? '#19D3FF' : '#FF7D9D' }}>
      <div class="ic">
        <Icon name={id} size={64} />
      </div>
      <div>
        <small>{POWER_INFO[id].team === 'runner' ? 'For runners' : 'For taggers'}</small>
        <b>{POWER_INFO[id].name}</b>
        <span>{text}</span>
      </div>
    </div>,
  );

export const note = (icon: string, title: string, text: string, color = '#FFB020') =>
  html(
    <div class="power" style={{ '--c': color }}>
      <div class="ic">
        <Icon name={icon} size={64} />
      </div>
      <div>
        <b>{title}</b>
        <span>{text}</span>
      </div>
    </div>,
  );

export const iconText = (icon: string, text: string) =>
  html(
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '16px' }}>
      <Icon name={icon} size={46} />
      {text}
    </span>,
  );

export const hostButton = () =>
  html(
    <div class="host-btn">
      <Icon name="flag" size={62} />
      Host a game
    </div>,
  );

/** Who you're looking at in a close-up. */
export function nameCard(pid: Pid, sub = '') {
  const c = CAST.find((x) => x.id === pid)!;
  return html(
    <div class="namecard" style={{ '--pc': c.color }}>
      <img src={(AVATAR_URL as any)[c.emoji]} alt="" />
      <div>
        {c.name}
        {sub && <small>{sub}</small>}
      </div>
    </div>,
  );
}

/** A team's name with everyone who is in it. */
export const team = (name: string, ids: Pid[]) =>
  html(
    <span class="team">
      {name}
      {ids.map((id) => {
        const c = CAST.find((x) => x.id === id)!;
        return <img src={(AVATAR_URL as any)[c.emoji]} alt="" style={{ '--pc': c.color }} />;
      })}
    </span>,
  );

/** The corners a camera draws round a QR code, and the link it finds. */
export const finder = (link = '') =>
  html(
    <div class="finder">
      <i />
      <i />
      <i />
      <i />
      {link && <b>{link}</b>}
    </div>,
  );

/** Where somebody was when the ping went, marked on the real ground. `t`: seconds since it landed. */
export function wasHere(pid: Pid, t: number): string {
  const c = CAST.find((x) => x.id === pid)!;
  return html(
    <svg width="900" height="620" viewBox="-450 -430 900 620" style={{ display: 'block', overflow: 'visible' }}>
      {[0, 1, 2].map((i) => {
        const k = (t * 0.55 + i / 3) % 1;
        return <ellipse rx={60 + 300 * k} ry={22 + 108 * k} fill="none" stroke="#19D3FF" stroke-width={14 * (1 - k) + 3} opacity={(1 - k) * clamp(t * 3)} />;
      })}
      <ellipse rx="74" ry="27" fill="#19D3FF" opacity="0.55" />
      <path d="M0 0 L-34 -62 L34 -62 Z" fill="#071233" stroke="#19D3FF" stroke-width="7" stroke-linejoin="round" />
      <foreignObject x="-330" y="-232" width="660" height="180">
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <div class="who" style={{ '--pc': c.color, '--ring': '#19D3FF', position: 'static', display: 'flex', zoom: 1.45 }}>
            <img src={(AVATAR_URL as any)[c.emoji]} alt="" />
            <b>{c.name} was here</b>
          </div>
        </div>
      </foreignObject>
    </svg>,
  );
}

/** line: with its thin line of words on top, which gets lost in leaves and sky. */
export const logo = (w: number, line = false) => `<img src="${line ? LOGO_URL.banner : LOGO_URL.bannerCompact}" width="${w}" alt="" />`;

/** When the pings come in a 30 minute hunt: every four minutes, then every minute for the last five. */
export const PING_MINUTES = [0, 4, 8, 12, 16, 20, 24, 25, 26, 27, 28, 29];
export function pingLine(k: number, rush: number): string {
  const X = (m: number) => 40 + (m / 30) * 860;
  return html(
    <svg width="940" height="190" viewBox="0 0 940 190" style={{ display: 'block', margin: '-6px -36px 0' }}>
      <rect x="40" y="92" width="860" height="16" rx="8" fill="rgba(143,227,255,.22)" />
      <rect x="40" y="92" width={860 * clamp(k)} height="16" rx="8" fill="#5CC8FF" />
      <rect x={X(24.4)} y="70" width={X(30) - X(24.4) + 12} height="60" rx="18" fill="#FFB020" opacity={0.28 * rush} />
      {PING_MINUTES.map((m, i) => {
        const on = clamp((k * 30 - m) * 1.6 + 0.4);
        const last = m >= 24.5;
        return (
          <g transform={`translate(${X(m)} 100) scale(${0.5 + 0.5 * on})`} opacity={0.25 + 0.75 * on}>
            <circle r={last ? 13 : 19} fill={last ? '#FFB020' : '#19D3FF'} stroke="#071233" stroke-width="5" />
            {!last && i % 1 === 0 && <circle r={19 + 26 * clamp((k * 30 - m) / 2)} fill="none" stroke="#19D3FF" stroke-width="4" opacity={1 - clamp((k * 30 - m) / 2)} />}
          </g>
        );
      })}
      {[0, 10, 20, 30].map((m) => (
        <text x={X(m)} y="165" text-anchor={m === 0 ? 'start' : m === 30 ? 'end' : 'middle'} font-family="Inter Variable" font-weight="700" font-size="27" fill="#A3B6E2">
          {m ? `${m} min` : 'Start'}
        </text>
      ))}
      <text x="40" y="44" font-family="Inter Variable" font-weight="800" font-size="34" fill="#fff">
        Pings in a 30 min game
      </text>
    </svg>,
  );
}

/** Standing on a quest drop: five seconds on the clock. `k`: 0 when they start, 1 when it's theirs. */
export function standing(k: number): string {
  const v = clamp(k);
  const R = 104;
  return html(
    <svg width="280" height="280" viewBox="-140 -140 280 280" style={{ display: 'block' }}>
      <circle r="130" fill="rgba(7,18,51,.9)" />
      <circle r={R} fill="none" stroke="rgba(143,227,255,.25)" stroke-width="22" />
      <circle r={R} fill="none" stroke="#FFB020" stroke-width="22" stroke-linecap="round" transform="rotate(-90)" stroke-dasharray={`${v * 2 * Math.PI * R} 999`} />
      <text y="38" text-anchor="middle" font-family="Unbounded Variable" font-weight="900" font-size="104" fill="#fff">
        {Math.max(1, Math.ceil(5 - v * 5))}
      </text>
    </svg>,
  );
}
