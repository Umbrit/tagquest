// Small UI kit: icons, logo, buttons, sheets, steppers, avatars.
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

const ICONS: Record<string, string> = {
  play: 'M8 5v14l11-7z',
  enter: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3',
  bot: 'M12 8V4H8M4 8h16a0 0 0 0 1 0 0v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM2 14h2M20 14h2M9 13v2M15 13v2',
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
  radio: 'M21 12a8 8 0 0 1-11.9 7L3 21l2-6.1A8 8 0 1 1 21 12z',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
  help: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 8v5M12 16.5h.01',
  people: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  share: 'M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13',
  qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v.01M14 20h.01M17 17h4v4h-4',
  copy: 'M9 9h11v11H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  close: 'M18 6 6 18M6 6l12 12',
  back: 'M15 18l-6-6 6-6',
  check: 'M20 6 9 17l-5-5',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  crown: 'M2 18h20M3 7l5 5 4-7 4 7 5-5-2 11H5z',
  locate: 'M12 2v3M12 19v3M2 12h3M19 12h3M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  compass: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM16.2 7.8l-2.1 6.3-6.3 2.1 2.1-6.3z',
  layers: 'M12 2 2 7l10 5 10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
  torch: 'M18 6 6 18M9 3h6l3 3-9 9-3-3zM14 14l5 5',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  stop: 'M5 5h14v14H5z',
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3',
  run: 'M13 4a2 2 0 1 0 4 0 2 2 0 0 0-4 0M4 17l5-1 2.5-3M18 22l-2-6-4-3 2-5 3 3 3 1M6 10l3-3 4 1',
  tag: 'M12 2 2 12l10 10 10-10zM12 8v4M12 16h.01',
  timer: 'M10 2h4M12 14l3-3M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16z',
  zone: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v2M12 19v2M3 12h2M19 12h2',
  star: 'M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  ghost: 'M5 21V10a7 7 0 0 1 14 0v11l-2.3-2-2.4 2-2.3-2-2.3 2-2.4-2zM9 10h.01M15 10h.01',
  decoy: 'M12 2a6 6 0 0 0-6 6c0 4.5 6 10 6 10s6-5.5 6-10a6 6 0 0 0-6-6zM4 22h16M12 8h.01',
  radar: 'M12 12 19 5M12 2a10 10 0 1 0 10 10M12 6a6 6 0 1 0 6 6M12 10a2 2 0 1 0 2 2',
  scan: 'M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4M7 12h10',
  sonar: 'M2 12h4l3-8 6 16 3-8h4',
  phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z',
  warn: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
  calendar: 'M3 5h18v16H3zM16 3v4M8 3v4M3 10h18',
  pocket: 'M5 3h14v18H5zM9 18h6',
  flag: 'M4 22V4M4 4h13l-2 4 2 4H4',
  shuffle: 'M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5',
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 16v-4M12 8h.01',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  chart: 'M3 3v18h18M8 17V9M13 17V5M18 17v-6',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
};

export function Icon({ name, size = 22, class: cls, fill }: { name: string; size?: number; class?: string; fill?: boolean }) {
  const d = ICONS[name] ?? ICONS.info;
  const filled = fill || name === 'play' || name === 'stop';
  return (
    <svg
      class={`icon ${cls ?? ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

/** The mark as a standalone SVG string (round cards, icons). */
export const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4D86FF"/><stop offset="1" stop-color="#1133C4"/></linearGradient></defs><rect width="512" height="512" rx="116" fill="url(#g)"/><path d="M318 150a118 118 0 0 1 70 70" stroke="#8FE3FF" stroke-width="30" fill="none" stroke-linecap="round"/><path d="M332 82a186 186 0 0 1 124 124" stroke="#8FE3FF" stroke-width="30" fill="none" stroke-linecap="round" opacity="0.55"/><path d="M222 108c-68 0-122 53-122 120 0 86 122 182 122 182s122-96 122-182c0-67-54-120-122-120z" fill="#fff"/><circle cx="222" cy="226" r="46" fill="#1E4FE0"/><path d="M150 436h144" stroke="#8FE3FF" stroke-width="26" stroke-linecap="round" opacity="0.9"/></svg>`;

/** The Tag Quest mark: a location pin sending out a ping. */
export function LogoMark({ size = 56 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <defs>
        <linearGradient id="tqg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#4D86FF" />
          <stop offset="1" stop-color="#1133C4" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill="url(#tqg)" />
      <path d="M318 150a118 118 0 0 1 70 70" stroke="#8FE3FF" stroke-width="30" fill="none" stroke-linecap="round" />
      <path d="M332 82a186 186 0 0 1 124 124" stroke="#8FE3FF" stroke-width="30" fill="none" stroke-linecap="round" opacity="0.55" />
      <path d="M222 108c-68 0-122 53-122 120 0 86 122 182 122 182s122-96 122-182c0-67-54-120-122-120z" fill="#fff" />
      <circle cx="222" cy="226" r="46" fill="#1E4FE0" />
      <path d="M150 436h144" stroke="#8FE3FF" stroke-width="26" stroke-linecap="round" opacity="0.9" />
    </svg>
  );
}

export function Wordmark({ size = 'lg' }: { size?: 'sm' | 'lg' }) {
  return (
    <div class={`wordmark wm-${size}`}>
      <LogoMark size={size === 'lg' ? 64 : 34} />
      <div class="wm-text">
        <span class="wm-tag">TAG</span>
        <span class="wm-quest">QUEST</span>
      </div>
    </div>
  );
}

type BtnProps = JSX.HTMLAttributes<HTMLButtonElement> & {
  kind?: 'primary' | 'ghost' | 'danger' | 'quiet' | 'runner' | 'tagger' | 'light';
  icon?: string;
  big?: boolean;
  block?: boolean;
  disabled?: boolean;
  type?: 'button' | 'submit';
};

export function Btn({ kind = 'primary', icon, big, block, children, class: cls, ...rest }: BtnProps) {
  return (
    <button type="button" class={`btn btn-${kind} ${big ? 'btn-big' : ''} ${block ? 'btn-block' : ''} ${cls ?? ''}`} {...rest}>
      {icon && <Icon name={icon} size={big ? 24 : 20} />}
      {children != null && <span>{children}</span>}
    </button>
  );
}

export function Sheet({ title, onClose, children, tall, class: cls }: { title?: ComponentChildren; onClose: () => void; children: ComponentChildren; tall?: boolean; class?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div class="sheet-wrap" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class={`sheet ${tall ? 'sheet-tall' : ''} ${cls ?? ''}`} role="dialog" aria-modal="true">
        <div class="sheet-head">
          <div class="sheet-title">{title}</div>
          <button class="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div class="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function Stepper({ label, value, steps, onChange, format, disabled }: { label: string; value: number; steps: number[]; onChange: (v: number) => void; format: (v: number) => string; disabled?: boolean }) {
  let idx = steps.findIndex((s) => s === value);
  if (idx < 0) idx = steps.reduce((best, s, i) => (Math.abs(s - value) < Math.abs(steps[best] - value) ? i : best), 0);
  return (
    <div class={`stepper ${disabled ? 'is-disabled' : ''}`}>
      <div class="stepper-label">{label}</div>
      <div class="stepper-ctl">
        <button class="icon-btn" aria-label={`Less ${label}`} disabled={disabled || idx <= 0} onClick={() => onChange(steps[Math.max(0, idx - 1)])}>
          <Icon name="minus" />
        </button>
        <div class="stepper-val">{format(value)}</div>
        <button class="icon-btn" aria-label={`More ${label}`} disabled={disabled || idx >= steps.length - 1} onClick={() => onChange(steps[Math.min(steps.length - 1, idx + 1)])}>
          <Icon name="plus" />
        </button>
      </div>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, disabled }: { value: T; options: { id: T; label: string; icon?: string; tone?: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div class="seg" role="radiogroup">
      {options.map((o) => (
        <button role="radio" aria-checked={value === o.id} class={`seg-btn ${value === o.id ? 'on' : ''} ${o.tone ? 'tone-' + o.tone : ''}`} disabled={disabled} onClick={() => onChange(o.id)}>
          {o.icon && <Icon name={o.icon} size={18} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ label, sub, checked, onChange, disabled }: { label: string; sub?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label class={`toggle ${disabled ? 'is-disabled' : ''}`}>
      <span class="toggle-text">
        <span>{label}</span>
        {sub && <small>{sub}</small>}
      </span>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} />
      <span class="toggle-ui" aria-hidden="true" />
    </label>
  );
}

export function Avatar({ emoji, color, size = 40, ring }: { emoji: string; color: string; size?: number; ring?: string }) {
  return (
    <span class="avatar" style={{ width: size, height: size, background: color, fontSize: size * 0.55, boxShadow: ring ? `0 0 0 3px ${ring}` : undefined }}>
      {emoji}
    </span>
  );
}

/** Press and hold to confirm (for "I got tagged", "Alert everyone"). */
export function HoldButton({ ms = 1200, onHold, children, kind = 'danger', icon, class: cls, disabled }: { ms?: number; onHold: () => void; children: ComponentChildren; kind?: string; icon?: string; class?: string; disabled?: boolean }) {
  const [p, setP] = useState(0);
  const t = useRef<number | null>(null);
  const start = useRef(0);
  const fired = useRef(false);
  const stop = () => {
    if (t.current) cancelAnimationFrame(t.current);
    t.current = null;
    setP(0);
  };
  const step = () => {
    const f = Math.min(1, (performance.now() - start.current) / ms);
    setP(f);
    if (f >= 1) {
      if (!fired.current) {
        fired.current = true;
        onHold();
      }
      stop();
      return;
    }
    t.current = requestAnimationFrame(step);
  };
  const down = (e: Event) => {
    e.preventDefault();
    if (disabled) return;
    fired.current = false;
    start.current = performance.now();
    t.current = requestAnimationFrame(step);
  };
  return (
    <button
      type="button"
      class={`btn btn-${kind} btn-hold ${cls ?? ''}`}
      disabled={disabled}
      onPointerDown={down}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !fired.current && onHold()}
    >
      <span class="hold-fill" style={{ transform: `scaleX(${p})` }} />
      {icon && <Icon name={icon} />}
      <span>{children}</span>
    </button>
  );
}

export function fmtClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export function fmtMins(m: number): string {
  if (m < 1) return `${Math.round(m * 60)} s`;
  if (m >= 60 && m % 60 === 0) return `${m / 60} h`;
  if (m > 60) return `${Math.floor(m / 60)} h ${m % 60} min`;
  return `${m} min`;
}

/** Re-render every `ms` (for countdowns). */
export function useTicker(ms = 250) {
  const [, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}
