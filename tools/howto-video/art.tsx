// Drawn things that aren't the app or the park: confetti, power cards, the ping timeline, the camera picture.
import { render, type ComponentChildren } from 'preact';
import { Icon, LOGO_URL } from '../../src/client/ui/kit';
import { POWER_INFO } from '../../src/engine/room';
import type { PowerId } from '../../src/engine/types';
import { clamp, hash } from './lib';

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

export const logo = (w: number) => `<img src="${LOGO_URL.banner}" width="${w}" alt="" />`;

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

/** What Sam's camera sees: Kai holding up the tag QR. */
export function cameraPicture(doc: Document, qr: string, pin: string): HTMLElement {
  const d = doc.createElement('div');
  d.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:radial-gradient(120% 90% at 30% 10%,#bfe3a8 0,#7fb873 45%,#4e8a56 100%)';
  d.innerHTML = `<div style="position:absolute;left:-10%;top:-6%;width:120%;height:40%;background:linear-gradient(180deg,#cfe8ff,#a9d6b4);filter:blur(9px)"></div>
<div data-hand style="position:absolute;left:50%;top:50%;width:52%;transform:translate(-50%,-50%) rotate(-3deg)">
<div style="position:relative;background:#05070f;border-radius:20px;padding:6px;box-shadow:0 14px 30px rgba(0,20,10,.45)"><div style="background:#0f2660;border-radius:15px;padding:14px 12px 10px;text-align:center"><div style="background:#fff;border-radius:9px;padding:7px;line-height:0">${qr.replace('<svg ', '<svg style="width:100%;height:auto;display:block" ')}</div><div style="font:800 13px/1.2 Inter Variable;color:#eaf1ff;margin-top:8px">PIN ${pin}</div></div></div></div>`;
  return d;
}
