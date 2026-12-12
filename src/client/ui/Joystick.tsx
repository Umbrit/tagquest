// On-screen joystick that walks the simulated GPS position (for practising indoors and testing).
import { useRef, useState } from 'preact/hooks';
import { locator } from '../device/locator';

export function Joystick() {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const active = useRef<number | null>(null);

  const move = (e: PointerEvent) => {
    const el = base.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let dx = (e.clientX - cx) / (r.width / 2);
    let dy = (e.clientY - cy) / (r.height / 2);
    const m = Math.hypot(dx, dy);
    if (m > 1) {
      dx /= m;
      dy /= m;
    }
    setKnob({ x: dx, y: dy });
    locator.steer(dx, -dy);
  };
  const end = () => {
    active.current = null;
    setKnob({ x: 0, y: 0 });
    locator.steer(0, 0);
  };

  return (
    <div
      ref={base}
      class="joystick"
      aria-label="Walk (simulated GPS)"
      onPointerDown={(e) => {
        active.current = e.pointerId;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => active.current === e.pointerId && move(e)}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div class="joy-knob" style={{ transform: `translate(calc(-50% + ${knob.x * 34}px), calc(-50% + ${knob.y * 34}px))` }} />
      <span class="joy-label">SIM</span>
    </div>
  );
}
