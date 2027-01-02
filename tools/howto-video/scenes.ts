// What happens in each chapter: which phones are on set, who taps what, and where the camera looks. Times come from
// the cues in script.mjs, so if the words change, the pictures move with them.
import type { PowerId, Settings } from '../../src/engine/types';
import type { Phone, Scene, SceneDef } from './stage';
import { back, clamp, inOut, lerp, linear, out, ramp } from './lib';
import { finder, hostButton, iconText, logo, nameCard, note, pingLine, power, standing, team, wasHere } from './art';
import { nameTag, onto, Shot, through } from './live';
import { at, follow, mmss as g, NOGO, posOf, RULES_FOR_STORY, SAFE, Sim, SPOT, STORY, ZONE, type Leg, type Pid } from './sim';
import { TAGGER, RUNNER } from './world';

/** With this seed the app itself draws Kai and Ava as the taggers. */
const SEED = 12;
const story =
  (...skip: string[]) =>
  () => ({ seed: SEED, settings: RULES_FOR_STORY, beats: STORY, skip });
const HOME = { x: SPOT.start[0], y: SPOT.start[1] };
/** The six of them side by side in two rows, so nobody hides behind anybody (the first and last chapters). */
const GROUP: Record<Pid, [number, number]> = { maya: [-23, 7], zara: [-14, -6], kai: [-5, 7], sam: [4.5, -6], ava: [13.5, 7], leo: [22.5, -6] };
const together = () => ({ seed: SEED, settings: RULES_FOR_STORY, pos: (id: Pid): [number, number] => [HOME.x + GROUP[id][0], HOME.y + GROUP[id][1]] });
const clock = (left: number) => `<small>TIME LEFT</small>${Math.floor(left / 60)}:${String(Math.max(0, Math.ceil(left)) % 60).padStart(2, '0')}`;

/** The example game once more, at another moment, for a phone that needs a game of its own. */
function moment(from: number, o: { skip?: string[]; pos?: (pid: Pid, t: number) => [number, number] } = {}) {
  const s = new Sim({ ...story(...(o.skip ?? []))(), ...(o.pos ? { pos: o.pos } : {}) });
  s.joinAll();
  s.start();
  s.advanceTo(from);
  return s;
}
/** Keeps a game of its own going while it's in the picture: at film time t0 it is at g0 seconds. */
const carryOn = (s: Scene, sim: Sim, t0: number, t1: number, g0: number, rate = 1) => s.during(t0 - 0.5, t1, (t) => sim.advanceTo(g0 + (t - t0) * rate));
/** The clock of the round, big, over the footage. */
function bigClock(s: Scene, t0: number, t1: number, x = 540, y = 300) {
  const c = s.label(t0, t1, '', { x, y, kind: 'sub', html: true });
  c.className = 'label clock';
  s.during(t0 - 0.1, t1 + 0.1, () => (c.innerHTML = s.sim.g < 120 ? clock(120 - s.sim.g).replace('TIME LEFT', 'HEAD START') : clock(Math.max(0, 1920 - s.sim.g))));
  return c;
}
/** The name of whoever is in the close-up. */
const named = (s: Scene, pid: Pid, t0: number, t1: number, sub = '', y = 1340) => s.label(t0, t1, nameCard(pid, sub), { y, html: true, kind: 'sub' });
/** Something drawn right on the footage, under the name tags, while this shot is on. */
function onFootage(s: Scene, film: Shot, cls: string, html: string, draw: (el: HTMLElement, t: number) => void) {
  const el = document.createElement('div');
  el.className = cls;
  el.innerHTML = html;
  document.getElementById('tags')!.prepend(el);
  s.during(-9, 1e9, (t) => {
    const on = t >= film.t0 - 1e-6 && t < film.t1 - 1e-6;
    el.style.display = on ? 'block' : 'none';
    if (on) draw(el, t);
  });
}
/** The zone on a real park, from a drone: the ring grows out of the middle and everything outside it goes dark. Players stand
 *  in it at shares of the square around the ring. */
function zoneFromAbove(s: Scene, film: Shot, grow: number, pins: { id: Pid; name?: string; from: number; at: (t: number) => [number, number] }[]) {
  onFootage(s, film, 'fromabove', '<svg viewBox="0 0 1000 1000"><path/><circle class="halo" cx="500" cy="500"/><circle cx="500" cy="500"/></svg>', (el, t) => {
    const r = Math.max(1, 500 * ramp(t, grow, 0.7, back));
    el.querySelector('path')!.setAttribute('d', `M-2600-2600H3600V3600H-2600ZM${500 - r} 500a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`);
    for (const c of el.querySelectorAll('circle')) c.setAttribute('r', String(r));
    el.style.opacity = String(ramp(t, grow, 0.2));
    el.style.transform = onto(film.quad(t), 0, 0, 1000, 1000);
  });
  for (const p of pins) {
    const el = nameTag(p.id, document.getElementById('tags')!);
    if (p.name) el.querySelector('b')!.textContent = p.name;
    else el.classList.add('small');
    s.during(-9, 1e9, (t) => {
      const on = t >= Math.max(film.t0, p.from) && t < film.t1 - 1e-6;
      el.style.display = on ? 'flex' : 'none';
      if (!on) return;
      const [x, y] = through(film.quad(t), ...p.at(t));
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${0.85 * lerp(0.4, 1, ramp(t, p.from, 0.3, back))})`;
    });
  }
}
/** Rings that spread from a point on the footage, one after the other. */
function rings(s: Scene, film: Shot, t0: number, from: (t: number) => [number, number], o: { color: string; every: number; secs: number; size: number; n?: number }) {
  onFootage(s, film, 'rings', '<i></i>'.repeat(4), (el, t) => {
    const [x, y] = from(t);
    [...el.children].forEach((c, i) => {
      const age = t - t0 - i * o.every;
      const k = o.n === undefined ? (age % (4 * o.every)) / o.secs : age / o.secs;
      const on = age >= 0 && k < 1 && i < (o.n ?? 4);
      const d = o.size * out(clamp(k));
      Object.assign((c as HTMLElement).style, { display: on ? 'block' : 'none', left: `${x - d / 2}px`, top: `${y - d / 2}px`, width: `${d}px`, height: `${d}px`, borderColor: o.color, opacity: String(1 - k * k) });
    });
  });
}

/** What a phone's camera sees while it scans: the footage of another phone, with that phone's own screen on it. */
async function throughCamera(s: Scene, t0: number, t1: number, by: Phone, of: Phone, shot: string) {
  const film = new Shot(shot, t0, t1, { phone: of, punch: 0, tags: false, bounce: true });
  await film.load();
  let screen: HTMLElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let frame: HTMLElement | null = null;
  s.inset(t0, t1, async (t) => {
    const view = by.find('.scan-view');
    const sheet = of.doc.querySelector('.myqr')?.closest('.sheet');
    if (!view || !sheet) return;
    if (!canvas?.isConnected) {
      const d = by.doc.createElement('div');
      d.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#071233';
      d.innerHTML = `<div data-frame style="position:absolute;left:0;top:0;width:1080px;height:1920px;transform-origin:0 0"><div data-screen style="position:absolute;left:0;top:0;width:390px;height:844px;overflow:hidden;background:#0b1f5c;transform-origin:0 0"></div><canvas width="1080" height="1920" style="position:absolute;inset:0"></canvas></div>`;
      view.insertBefore(d, view.querySelector('.scan-frame'));
      canvas = d.querySelector('canvas');
      screen = d.querySelector('[data-screen]');
      frame = d.querySelector('[data-frame]');
      const copy = by.doc.importNode(sheet, true) as HTMLElement;
      copy.style.cssText += ';position:absolute;left:0;right:0;bottom:0;animation:none;transform:none';
      screen!.append(copy);
    }
    await film.draw(canvas!, t, true);
    screen!.style.transform = onto(film.quad(t), 0, 0, 390, 844);
    // Held so that the code is in the middle of the finder, by a hand that is never quite still.
    const code = of.doc.querySelector('.myqr canvas, .myqr svg, .myqr img')?.getBoundingClientRect();
    const m = code ? through(film.quad(t), (code.left + code.width / 2) / 390, (code.top + code.height / 2) / 844) : [540, 1200];
    const near = lerp(1.45, 1.75, ramp(t, t0, t1 - t0)) * (view.clientWidth / 1080);
    const x = view.clientWidth / 2 - m[0] * near + 2.2 * Math.sin(t * 2.3) + 1.2 * Math.sin(t * 5.1);
    const y = view.clientHeight / 2 - m[1] * near + 2 * Math.sin(t * 1.9 + 1) + Math.sin(t * 4.3);
    frame!.style.transform = `translate(${x}px, ${y}px) scale(${near})`;
  });
}

/** A lobby of its own, for looking back at how the host set the game up. */
function lobby(settings: Partial<Settings>) {
  const s = new Sim({ seed: 5, settings });
  s.joinAll();
  return s;
}

export const SCENES: SceneDef[] = [
  // ------------------------------------------------------------------------------------------------ welcome
  {
    id: 'welcome',
    from: null,
    sim: together,
    async build(s) {
      s.title = false;
      s.sim.joinAll();
      s.backdrop.to(-3, { a: 1 }, 0);
      const six = s.cue('six') - 0.1;
      const ref = s.cue('ref') - 0.1;
      s.live(0, ref / 2, 'in-run', { dim: 0.32, punch: 0 });
      s.live(ref / 2, ref, 'in-sprint', { dim: 0.32 });
      s.label(0.25, ref - 0.02, logo(900), { y: 453, kind: 'big', html: true });
      s.label(0.9, ref - 0.02, 'How to play', { y: 625, kind: 'big', size: 76 });
      // "And your phone's the referee"
      const hunt = moment(g('4:03'));
      const kai = await s.phone('kai', { sim: hunt, tall: true, name: false, dpr: 2.4 });
      carryOn(s, hunt, ref, six, g('4:04'));
      s.live(ref, six, 'w-hand', { phone: kai });
      // The six of them
      const each = Math.min(0.95, (s.dur - six - 0.9) / 6);
      (['maya', 'leo', 'zara', 'sam', 'kai', 'ava'] as Pid[]).forEach((id, i) => {
        const t = six + i * each;
        s.live(t, t + each, `face-${id}`, { punch: 0.1 });
        named(s, id, t + 0.05, t + each);
        s.at(t + 0.05, () => s.stage.sound('pop', t + 0.05));
      });
      s.live(six + 6 * each, s.dur, 'in-back');
    },
  },
  // ------------------------------------------------------------------------------------------------ the whole game, fast
  {
    id: 'quick',
    from: 2,
    sim: story(),
    async build(s) {
      const [split, hide, hunt, tag, ping, zone, win1, win2, go] = ['split', 'hide', 'hunt', 'tag', 'ping', 'zone', 'win1', 'win2', 'go'].map((c) => s.cue(c));
      const over = s.cue('over') - 0.1;
      // The two teams stay up until the runners run: into “…get a head start”
      const away = hide + 0.42;
      s.play(-3, 1.9, 0);
      s.play(away + 0.1, 4, 112 / (hunt - away));
      s.play(hunt + 0.1, g('2:01'), (g('4:12') - g('2:01')) / (tag - hunt + 0.15));
      s.play(tag + 0.25, g('4:12'), 2);
      s.play(tag + 1.5, g('4:16'), (g('5:59') - g('4:16')) / (ping - tag - 0.9));
      s.play(ping + 0.6, g('5:59.4'), 2);
      s.play(ping + 1.7, g('6:02'), 1);
      s.play(zone - 0.1, g('10:40'), (g('28:12') - g('10:40')) / (win1 - zone));
      s.play(win1 - 0.05, g('28:14'), 0);
      s.play(win2 - 0.1, g('31:08'), (g('32:00') - g('31:08')) / (over - win2 + 0.1));
      s.backdrop.to(-3, { a: 1 }, 0).to(zone - 0.9, { a: 0 }, 0.1).to(win1 + 0.3, { a: 1 }, 0.1);
      // Who's who
      const side = (pid: Pid) => (t: number) => (t < (pid === 'kai' || pid === 'ava' ? split + 1.88 : split + 1.28) ? null : pid === 'kai' || pid === 'ava' ? ('tagger' as const) : ('runner' as const));
      const all = Object.fromEntries((['maya', 'leo', 'zara', 'sam', 'kai', 'ava'] as Pid[]).map((id) => [id, { small: true, size: 1.15, from: 1.5, side: side(id), pop: split + (id === 'kai' || id === 'ava' ? 1.88 : 1.28) }]));
      s.live(0, away, 'q-group', { tags: all });
      // One above the other in the middle: side by side, each name would stand over the wrong people
      s.label(split + 1.23, away - 0.02, team('Runners', ['maya', 'zara', 'sam', 'leo']), { y: 292, html: true, color: RUNNER, size: 58 });
      s.label(split + 1.83, away - 0.02, team('Taggers', ['ava', 'kai']), { y: 428, html: true, color: TAGGER, size: 58 });
      for (const t of [split + 1.28, split + 1.88]) s.at(t, () => s.stage.sound('pop', t));
      // Run, hide, get caught
      s.live(away, hunt - 0.05, 'q-run');
      s.live(hunt - 0.05, tag - 0.05, 'q-hunt');
      s.live(tag - 0.05, ping - 0.05, 'q-catch', { tags: { sam: { side: (t) => (t < tag + 0.8 ? 'runner' : 'out') } } });
      s.hit(tag + 0.75, 1.5, 'TAGGED!', { y: 560, color: TAGGER, size: 118 });
      bigClock(s, away + 0.05, ping - 0.15);
      // The ping, on a tagger's phone
      const kai = await s.phone('kai', { tall: true, name: false, dpr: 2.4 });
      s.live(ping - 0.05, zone - 0.05, 'q-ping', { phone: kai });
      // The zone shrinks
      s.cam.to(-3, { x: -62, y: -8, span: 690, pitch: 34, bearing: 2, py: 0.47 }, 0);
      s.cam.to(zone - 0.1, { x: -60, y: 0, span: 620, pitch: 32, bearing: 16 }, win1 - zone, linear);
      bigClock(s, zone - 0.02, win1 - 0.08);
      // Who wins
      s.live(win1 - 0.05, win2 - 0.05, 'q-lift');
      s.label(win1 + 0.15, win2 - 0.1, 'Catch everyone', { y: 1330, kind: 'pill', color: TAGGER, size: 56 });
      s.live(win2 - 0.05, over, 'q-maya');
      bigClock(s, win2 + 0.02, over - 0.02);
      s.label(win2 + 0.9, over - 0.05, 'Stay free until 0:00', { y: 1330, kind: 'pill', color: RUNNER, size: 56 });
      s.live(over, go - 0.05, 'q-win', { punch: 0.12 });
      s.label(over + 0.1, go - 0.1, 'Runners win!', { y: 420, kind: 'big', color: '#FFFFFF', size: 112 });
      s.confetti = over + 0.05;
      s.at(over + 0.05, () => s.stage.sound('win', over + 0.05));
      // Step by step
      const home = await s.phone('maya', { joined: false, tall: true, name: false });
      s.live(go - 0.05, s.dur, 'q-home', { phone: home });
    },
  },
  // ------------------------------------------------------------------------------------------------ start a game
  {
    id: 'setup',
    from: null,
    sim: () => ({ seed: 5, settings: { zone: { kind: 'circle' as const, c: at(-20, -60), r: 400 } } }),
    async build(s) {
      const C = (n: string) => s.cue(n);
      s.backdrop.to(-3, { a: 1 }, 0);
      const maya = await s.phone('maya', { joined: false, tall: true });
      const leo = await s.phone('leo', { joined: false, tall: true, name: false });
      // Maya hosts
      const host = C('tap') + 0.6;
      const code = host + 0.72;
      s.live(0, C('tap') - 0.05, 's-maya');
      const hosts = C('host') + 1.45;
      named(s, 'maya', hosts, C('tap') - 0.05, 'The host');
      s.at(hosts, () => s.stage.sound('pop', hosts));
      s.liveLift(C('tap') - 0.05, code, 's-host', maya);
      maya.tap(host, 'button|Host a game');
      s.at(host + 0.28, () => s.stage.letIn('maya'));
      maya.focus(C('code') + 0.5, '.lobby-code', 2.4, 0.55, 540, 700);
      maya.spot(C('code') + 1.05, C('join') - 0.1, '.lobby-code', { pad: 4 });
      // Everyone else types the code…
      s.live(C('join') - 0.05, C('qr') - 0.05, 's-join', { phone: leo });
      leo.keyboard(C('join') - 1, C('qr') + 2);
      leo.scrollTo(C('join') - 0.9, 'page', '.join-box', 0.1, 150);
      leo.type(C('join') + 0.4, '.code-input', 'K7Q2MX', 0.2);
      leo.tap(C('qr') - 0.45, '.join-box button', { real: true });
      s.at(C('qr') - 0.1, () => (s.sim.join('leo'), s.stage.letIn('leo')));
      // … or scans it
      maya.tap(C('join') + 1.2, '.invite-row button|QR', { real: true, quiet: true });
      s.live(C('qr') - 0.05, C('free') - 0.05, 's-qr', { phone: maya });
      const frame = s.label(C('qr') + 0.2, C('free') - 0.1, finder('Join the game'), { y: 900, html: true, kind: 'sub' });
      s.during(C('qr') - 0.1, C('free'), (t) => {
        const r = maya.rect('.invite svg');
        if (!r) return;
        const q = s.footage.at(t)!.quad(t);
        const [a, b] = [through(q, r.x / 390, (r.y + r.h / 2) / 844), through(q, (r.x + r.w) / 390, (r.y + r.h / 2) / 844)];
        const w = Math.hypot(b[0] - a[0], b[1] - a[1]) * 1.2 * (1 + 0.25 * (1 - clamp((t - C('qr') - 0.25) / 0.35)));
        Object.assign(frame.style, { left: `${(a[0] + b[0]) / 2}px`, top: `${(a[1] + b[1]) / 2}px` });
        Object.assign((frame.firstElementChild as HTMLElement).style, { width: `${w}px`, height: `${w}px` });
      });
      s.at(C('qr') + 0.6, () => s.stage.sound('blip2', C('qr') + 0.6));
      // The lobby fills up
      const full = C('lobby') - 0.35;
      maya.tap(C('free') - 0.06, '.sheet button[aria-label="Close"]', { real: true, quiet: true });
      maya.scrollTo(C('free') - 0.02, '.lobby-scroll', '.player-list', 0.35, 330);
      s.liveLift(C('free') - 0.05, full, 's-lobby', maya);
      (['kai', 'zara', 'sam', 'ava'] as Pid[]).forEach((id, i) => s.at(C('free') + 0.45 + i * 0.75, () => (s.sim.join(id), s.stage.sound('pop', C('free') + 0.45 + i * 0.75))));
      s.label(C('free') + 1.95, full - 0.05, iconText('check', 'Nothing to install'), { x: 540, y: 1420, html: true, color: '#2ED47A', size: 46 });
      s.label(C('free') + 3.3, full - 0.05, iconText('check', 'No account needed'), { x: 540, y: 1530, html: true, color: '#2ED47A', size: 46 });
      maya.focus(C('lobby') + 0.5, '.player-list', 2.0, 0.9, 540, 830);
      // Mode
      maya.whole(C('mode') - 0.75, 0.6);
      maya.scrollTo(C('mode') - 0.7, '.lobby-scroll', '.invite-row', 0.6, 118);
      maya.tap(C('mode') + 0.6, '.mode-card');
      maya.focus(C('mode') + 0.8, '.mode-option|Classic', 2.2, 0.7, 540, 760);
      maya.spot(C('mode') + 1.45, C('mode') + 2.95, '.mode-option|Classic', { pad: 4 });
      maya.tap(C('mode') + 3.1, '.mode-option|Classic');
      // Taggers
      maya.focus(C('taggers') + 0.05, '.taggers-card', 2.3, 0.6, 540, 780);
      // Drawing lots: the ring jumps from one player to the next and stops at Kai and Ava
      const spin = C('pick') - 0.28;
      const drawn = C('drawn') + 0.07;
      const choose = C('choose') + 0.06;
      const jumps: number[] = [];
      for (let t = spin + 0.15, gap = 0.07; t < drawn - 0.05; t += gap, gap *= 1.14) jumps.push(t);
      const line: Pid[] = ['maya', 'sam', 'zara', 'leo', 'ava', 'kai'];
      const isIt = (id: Pid, t: number) => {
        if (t >= drawn) return id === 'kai' || id === 'ava';
        const n = jumps.filter((x) => x <= t).length;
        return n > 0 && (line[n % 6] === id || line[(n + 2) % 6] === id);
      };
      for (const t of jumps) s.at(t, () => s.stage.sound('tick', t));
      s.at(drawn, () => s.stage.sound('good', drawn));
      s.live(spin, choose, 's-random', {
        tags: Object.fromEntries(line.map((id) => [id, { side: (t: number) => (isIt(id, t) ? 'tagger' : null), small: (t: number) => t < drawn || !isIt(id, t), size: 0.8, ...(id === 'kai' || id === 'ava' ? { pop: drawn } : {}) }])),
      });
      s.label(spin + 0.1, choose - 0.05, iconText('shuffle', 'Random'), { y: 420, html: true, color: '#2F6BFF', size: 60 });
      maya.spot(choose + 0.1, choose + 1.7, '.taggers-card .seg-btn|Host picks', { pad: 3 });
      const more = '.taggers-card button[aria-label^="More"]';
      maya.tap(C('choose') + 1.9, more);
      maya.tap(C('choose') + 2.45, more);
      // Zone
      maya.whole(C('zone') - 0.85, 0.5);
      maya.scrollTo(C('zone') - 0.8, '.lobby-scroll', '.zone-card', 0.5, 150);
      maya.tap(C('zone') + 0.05, '.zone-meta button');
      // … on a real park
      const park = s.live(C('zone') + 0.36, C('move') - 0.12, 's-park');
      const six: [Pid, number, number][] = [['maya', 0.44, 0.4], ['leo', 0.24, 0.55], ['zara', 0.66, 0.3], ['sam', 0.72, 0.62], ['kai', 0.5, 0.78], ['ava', 0.36, 0.2]];
      zoneFromAbove(s, park, C('zone') + 0.45, six.map(([id, x, y], i) => ({ id, from: C('zone') + 1.1 + i * 0.1, at: () => [x, y] as [number, number] })));
      s.at(C('zone') + 0.45, () => s.stage.sound('zone', C('zone') + 0.45));
      for (const i of [0, 2, 4]) s.at(C('zone') + 1.1 + i * 0.1, () => s.stage.sound('pop', C('zone') + 1.1 + i * 0.1));
      maya.tapMap(C('move') + 0.35, at(...SPOT.centre));
      maya.focus(C('size') - 0.05, '.ze-panel', 1.95, 0.6, 540, 1090);
      maya.tap(C('size') + 0.7, '.ze-panel button[aria-label^="Less"]');
      maya.whole(C('size') + 1.0, 0.6);
      maya.tap(C('nogo') - 0.35, '.ze-panel button|Use this zone');
      // No-go area
      maya.tap(C('nogo') + 0.75, '.nogo-meta button');
      maya.tapMap(C('nogo') + 2.4, at(...SPOT.lake));
      maya.tap(C('nogo') + 3.0, '.ze-panel button[aria-label^="More"]');
      maya.tap(C('nogo') + 3.45, '.ze-panel button[aria-label^="More"]');
      // Leo's phone, later on, when he walks into it
      const enter = C('nogo2') + 0.45;
      const lake = moment(150, { pos: (id, t) => (id === 'leo' ? [SPOT.lake[0] - 30, SPOT.lake[1] + 74.2 - (t - 160) * 1.7] : posOf(id, t)) });
      const lost = await s.phone('leo', { key: 'leo2', sim: lake, tall: true, name: false, dpr: 2.4 });
      carryOn(s, lake, enter, C('rules'), 160);
      s.live(C('nogo2') - 0.05, C('rules') - 0.05, 's-nogo', { phone: lost, buzz: [enter + 0.1, enter + 0.65] });
      s.at(enter + 0.1, () => s.stage.sound('buzz', enter + 0.1));
      maya.tap(C('rules') - 1.2, '.ze-panel button|Save no-go', { real: true, quiet: true });
      // Rules
      maya.scrollTo(C('rules') - 0.5, '.lobby-scroll', '.lobby-scroll > .card-btn:last-of-type', 0.3, 420);
      maya.tap(C('rules') + 0.55, '.lobby-scroll > .card-btn:last-of-type');
      maya.scrollTo(C('rules') + 0.9, '.sheet', '.stepper|Round length', 0.6, 330);
      maya.focus(C('rules') + 1.5, '.stepper|Round length', 2.2, 0.7, 540, 760);
      maya.spot(C('rules') + 2.2, C('start') - 0.75, '.stepper|Round length', { pad: 6 });
      maya.tap(C('start') - 0.55, '.sheet button[aria-label="Close"]', { real: true, quiet: true });
      // Start
      const press = C('press') - 0.1;
      s.live(C('start') - 0.25, press, 's-ready');
      s.live(press, s.dur, 's-start', { phone: maya });
      maya.tap(press + 0.6, '.lobby-foot button', { real: true, act: () => s.stage.sound('start', press + 0.6) });
    },
  },
  // ------------------------------------------------------------------------------------------------ roles
  {
    id: 'roles',
    from: 0.3,
    sim: story(),
    async build(s) {
      const [m, k, run, wait] = ['maya', 'kai', 'run', 'wait'].map((c) => s.cue(c) - 0.06);
      s.play(-3, 0.35, 0);
      s.play(run, 1, 1);
      s.play(wait, 23, 1);
      s.backdrop.to(-3, { a: 1 }, 0);
      const maya = await s.phone('maya', { roleSeen: false, tall: true, name: false });
      const kai = await s.phone('kai', { roleSeen: false, tall: true, name: false });
      // The app puts the card away after a few seconds, so their phones only wake up just before she talks about them.
      maya.on = kai.on = false;
      s.stage.mute = true;
      s.at(m - 1.6, () => (maya.on = kai.on = true));
      s.live(0, m, 'r-look');
      s.live(m, k, 'r-maya', { phone: maya });
      s.live(k, run, 'r-kai', { phone: kai });
      for (const t of [m, k]) s.at(t, () => s.stage.sound('good', t));
      s.live(run, wait, 'r-run', { tags: { leo: { dx: -25, small: true, below: false }, zara: { dx: 240, dy: 110, below: false } } });
      s.live(wait, s.dur, 'r-ava');
      bigClock(s, run + 0.05, s.dur + 1, 180, 222);
    },
  },
  // ------------------------------------------------------------------------------------------------ the screen
  {
    id: 'screen',
    from: 48,
    sim: story(),
    async build(s) {
      const C = (n: string) => s.cue(n);
      s.play(-3, 45, 1);
      s.backdrop.to(-3, { a: 1 }, 0);
      const maya = await s.phone('maya', { dpr: 2.4, tall: true });
      const self = '.self-dot .self-core';
      const ring = () => {
        const a = maya.ground(at(SPOT.centre[0], SPOT.centre[1] + 300), 0)()!;
        const b = maya.ground(at(SPOT.centre[0], SPOT.centre[1] - 300), 0)()!;
        return { x: a.x - (b.y - a.y) / 2, y: a.y, w: b.y - a.y, h: b.y - a.y };
      };
      s.liveLift(0, C('you') - 0.72, 'c-hold', maya);
      maya.focus(C('you') - 0.72, self, 2.7, 0.75, 540, 800);
      maya.spot(C('you') + 0.05, C('ring') - 0.25, self, { pad: 10, round: 60 });
      maya.whole(C('ring') - 0.35, 0.7, { s: 1.9, y: 850 });
      const stay = C('ring') + 1.35;
      maya.spot(C('ring') + 0.15, stay, ring, { pad: 5, round: 400, soft: true });
      // The same ring on a real park: up to the edge, and back in
      const park = s.live(stay, C('clock') - 0.36, 'c-park');
      zoneFromAbove(s, park, stay - 1, [
        { id: 'maya', name: 'You', from: stay, at: (t) => (t < stay + 0.95 ? [lerp(0.42, 0.88, ramp(t, stay + 0.1, 0.85, inOut)), lerp(0.62, 0.36, ramp(t, stay + 0.1, 0.85, inOut))] : [lerp(0.88, 0.6, ramp(t, stay + 0.95, 0.8, inOut)), lerp(0.36, 0.48, ramp(t, stay + 0.95, 0.8, inOut))]) },
      ]);
      maya.focus(C('clock') - 0.4, '.hud', 2.55, 0.8, 540, 700);
      maya.spot(C('clock') + 0.2, C('pingin') - 0.05, '.hud-clock', { pad: 5 });
      maya.spot(C('pingin'), C('shrinkin') - 0.05, '.hud-stat|ping', { pad: 6 });
      maya.spot(C('shrinkin'), C('free') - 0.1, '.hud-stat|Shrink', { pad: 6 });
      maya.spot(C('free'), C('mates') - 0.3, '.hud-stat|free', { pad: 6 });
      // Your own team, in real life and as pins
      const pins = C('mates') + 1.16;
      s.live(C('mates') - 0.06, pins, 'c-team');
      s.at(C('mates') + 0.04, () => s.stage.sound('pop', C('mates') + 0.04));
      maya.whole(C('mates') + 0.1, 0.8, { s: 1.9, y: 850 });
      (['leo', 'zara', 'sam'] as Pid[]).forEach((id, i) => {
        const pin = () => {
          const r = maya.ground(at(...s.sim.where(id)), 0)();
          return r && { x: r.x - 24, y: r.y - 52, w: 48, h: 56 };
        };
        maya.spot(pins + 0.08 + i * 0.32, pins + 0.4 + i * 0.32, pin, { pad: 7, round: 24, soft: true });
      });
      // Nobody on the map, but somebody behind you
      const look = C('look') - 0.12;
      const start = maya.ground(at(...SPOT.start), 74);
      maya.spot(C('nosee') + 0.1, look, start, { pad: 0, round: 60, soft: true });
      s.label(C('nosee') + 0.3, look, 'Taggers don’t show', { y: 1340, color: TAGGER, size: 46 });
      s.live(look, s.dur, 'c-turn', { tags: { ava: { from: look + 1.6 } } });
      s.at(look + 0.95, () => s.stage.sound('whoosh', look + 0.95));
      s.at(look + 1.6, () => s.stage.sound('pop', look + 1.6));
    },
  },
  // ------------------------------------------------------------------------------------------------ pings
  {
    id: 'pings',
    from: 114,
    sim: story(),
    async build(s) {
      const C = (n: string) => s.cue(n);
      const land = C('buzz') - 1.8; // when the ping comes: she has just said so
      s.play(-3, g('2:00') - land - 3, 1);
      s.play(C('snap') - 0.2, g('2:09'), 7.9 / (C('move') - C('snap') + 0.1));
      s.play(C('move') - 0.1, g('2:17'), 5);
      s.backdrop.to(-3, { a: 1 }, 0);
      const kai = await s.phone('kai', { dpr: 2.4, tall: true });
      // Ava's waiting is over, and Kai's off
      const off = C('hunt') + 1.5;
      s.live(0.7, off, 'r-ava');
      s.live(off, C('comes') - 0.08, 'p-kai');
      s.live(C('comes') - 0.08, C('buzz') - 0.08, 'p-map', { phone: kai });
      // Every runner's phone buzzes
      const one = (C('seen') - C('buzz')) / 3;
      for (const [i, id] of (['leo', 'maya', 'zara'] as Pid[]).entries()) {
        const p = await s.phone(id, { tall: true, name: false });
        const t = C('buzz') - 0.08 + i * one;
        s.live(t, t + one, `b-${id}`, { phone: p, buzz: [t + 0.04, t + one - 0.09] });
        s.at(t + 0.04, () => s.stage.sound('buzz', t + 0.04));
      }
      // What the taggers see
      kai.place.to(-3, { x: 540, y: 850, s: 1.9 }, 0);
      const out1 = C('seen') + 0.9;
      s.liveLift(C('seen') - 0.08, out1, 'p-seen', kai);
      const mark = (id: Pid) => () => {
        const p = s.sim.view('kai').pings.find((q) => q.pid === id);
        const r = p && kai.ground(p.at, 0)();
        return r ? { x: r.x - 24, y: r.y - 24, w: 48, h: 48 } : null;
      };
      (['leo', 'maya', 'zara', 'sam'] as Pid[]).forEach((id, i) => kai.spot(out1 + 0.5 + i * 0.48, out1 + 0.96 + i * 0.48, mark(id), { pad: 6, round: 40, soft: true }));
      // Only a snapshot
      const snap = C('snap') - 0.35;
      kai.place.to(snap, { y: 2850 }, 0.45);
      s.backdrop.to(snap, { a: 0 }, 0.35);
      s.at(snap + 0.6, () => s.phones.forEach((p) => (p.on = false)));
      s.cam.to(-3, { x: 40, y: 0, span: 420, pitch: 44, bearing: -8, py: 0.46 }, 0).to(snap, { x: 112, y: 30, span: 250 }, 2.4);
      s.ghostsUntil = C('move') + 1;
      // Move!
      const go = C('move') - 0.05;
      s.live(go, go + 2.3, 'p-go');
      s.live(go + 2.3, C('gone') - 0.3, 'p-ava');
      s.live(C('gone') - 0.3, C('every') - 0.3, 'p-gone', { punch: 0 });
      const here = s.label(C('gone') - 0.02, C('every') - 0.3, '', { y: 850, html: true, kind: 'sub' });
      s.during(C('gone') - 0.1, C('every'), (t) => (here.innerHTML = wasHere('leo', t - C('gone') + 0.02)));
      s.at(C('gone') - 0.02, () => s.stage.sound('blip', C('gone') - 0.02));
      // How often
      const e = C('every');
      s.backdrop.to(go + 1, { a: 1 }, 0.1);
      const r = C('rush');
      s.label(e - 0.1, r + 0.7, 'Every 4 min', { y: 590, kind: 'big', color: '#8FE3FF', size: 100 });
      s.label(r + 0.88, r + 2.55, 'Last 5 min', { y: 590, kind: 'big', color: '#FFB020', size: 100 });
      s.label(r + 2.7, s.dur - 0.42, 'Every minute', { y: 590, kind: 'big', color: '#FFB020', size: 100 });
      const l = s.label(e - 0.2, s.dur - 0.42, '', { y: 860, kind: 'sub', html: true });
      l.className = 'label line';
      s.during(e - 0.3, s.dur, (t) => {
        const k = t < r ? ((t - e) / (r - e)) * (24.4 / 30) : 24.4 / 30 + clamp((t - r - 1.7) / 2.2) * (5.6 / 30);
        l.innerHTML = pingLine(Math.max(0, k), Math.max(0, Math.min(1, (t - r - 0.85) * 3)));
      });
      [0, 4, 8, 12, 16, 20, 24].forEach((m) => s.at(e + (m / 24.4) * (r - e), () => s.stage.sound('blip', e + (m / 24.4) * (r - e))));
      [25, 26, 27, 28, 29].forEach((m) => s.at(r + 1.7 + ((m - 24.4) / 5.6) * 2.2, () => s.stage.sound('blip2', r + 1.7 + ((m - 24.4) / 5.6) * 2.2)));
    },
  },
  // ------------------------------------------------------------------------------------------------ tagging
  {
    id: 'tag',
    from: 236,
    sim: story('sam-tag'),
    async build(s) {
      const C = (n: string) => s.cue(n);
      s.play(-3, g('4:02'), 1);
      s.play(C('qr') - 0.5, g('4:14'), 1);
      s.backdrop.to(-3, { a: 1 }, 0);
      const kai = await s.phone('kai', { tall: true, flat: true });
      const sam = await s.phone('sam', { tall: true, dpr: 2.4 });
      kai.place.to(-3, { x: -460, y: 880, s: 1.2 }, 0);
      // Caught
      s.live(0.7, 2.1, 't-sam');
      s.live(2.1, C('touch') - 0.02, 't-chase');
      s.live(C('touch') - 0.02, C('touch') + 3, 't-touch');
      s.hit(C('touch') + 0.84, 1.6, 'TAG!', { y: 345, size: 170 });
      const show = C('qr') - 0.08;
      s.live(C('touch') + 3, show, 't-laugh');
      // Kai shows the code, Sam scans it
      const scan = C('scan') - 0.1;
      s.live(show, scan, 't-show', { phone: kai });
      kai.tap(C('qr') + 0.85, '.dock-main button');
      const pin = C('pin');
      s.liveLift(scan, pin - 0.72, 't-scan', sam);
      sam.place.to(-3, { s: 1.75, y: 870 }, 0);
      sam.tap(C('scan') + 0.7, '.dock-main button', { real: true });
      await throughCamera(s, C('scan') + 0.75, C('out') - 0.3, sam, kai, 't-cam');
      sam.spot(C('scan') + 1.72, pin - 0.1, '.scan-frame', { pad: 2, soft: true });
      // The PIN instead
      sam.place.to(pin - 0.02, { x: 1560, y: 880, s: 1.3 }, 0.5);
      kai.focus(pin - 0.02, '.myqr-pin', 2.1, 0.55, 540, 860);
      kai.spot(pin + 0.7, pin + 2.3, '.myqr-pin b', { pad: 8 });
      kai.place.to(pin + 2.3, { x: -420, y: 880, s: 1.2 }, 0.5);
      s.at(pin + 2.3, () => {
        const r = sam.rect('.code-entry')!;
        sam.place.to(pin + 2.3, { s: 2.0, x: 540 - (r.x + r.w / 2 - 195) * 2, y: 820 - (r.y + r.h / 2 - 422) * 2 }, 0.5);
      });
      [...s.sim.code('kai')].forEach((d, i) => sam.tap(pin + 3.05 + i * 0.42, `.key|${d}`));
      // Out
      sam.whole(pin + 4.25, 0.5, { s: 1.75, y: 870 });
      s.live(C('out') - 0.1, C('watch') - 0.02, 't-out', { tags: { sam: { side: 'out', text: 'Sam is out' } } });
      s.live(C('watch') - 0.02, s.dur, 't-watch', { phone: sam });
      sam.spot(C('watch') + 1.15, C('watch') + 3, '.banner|Watching', { pad: 5, soft: true });
    },
  },
  // ------------------------------------------------------------------------------------------------ safe zones
  {
    id: 'safe',
    from: 318,
    sim: story(),
    async build(s) {
      const C = (n: string) => s.cue(n);
      const inside = C('in') + 0.35;
      s.play(-3, g('5:31') - inside - 3, 1);
      s.backdrop.to(-3, { a: 1 }, 0).to(C('in') - 0.6, { a: 0 }, 0.1).to(C('in') + 1.7, { a: 1 }, 0.1);
      const maya = await s.phone('maya', { tall: true, name: false, dpr: 2.4 });
      const plan = C('plan') + 0.45;
      s.live(0.7, plan, 'a-close');
      s.live(plan, C('in') - 0.33, 'a-plan');
      s.label(plan + 0.15, C('in') - 0.4, 'Maya has a plan', { y: 1370, color: RUNNER, size: 52 });
      // Into the circle
      s.cam.to(-3, { x: -180, y: 130, span: 130, pitch: 56, bearing: 160, py: 0.5 }, 0);
      s.cam.to(C('in') - 0.4, { x: -196, y: 97, span: 96, bearing: 178 }, 1.9, inOut);
      s.at(inside, () => s.stage.sound('good', inside));
      s.fx(inside, 1.1, { kind: 'power', x: -198, y: 94, color: '#22D69A', text: 'SAFE' });
      // The banner on Maya's phone, with Ava waiting outside
      const over = C('over') - 0.07;
      s.live(C('in') + 1.5, over, 'a-safe', { phone: maya });
      maya.spot(C('in') + 2.8, over - 0.2, '.banner.b-good', { pad: 4, soft: true });
      // Stay too long, and Ava's map shows her
      const late = moment(g('6:28'), { pos: (id, t) => posOf(id, id === 'maya' ? Math.min(t, g('5:40')) : t) });
      const ava = await s.phone('ava', { sim: late, tall: true, name: false, dpr: 2.4 });
      carryOn(s, late, over + 0.5, C('leave') + 0.5, g('6:31'));
      s.live(over, C('leave') - 0.07, 'a-seen', { phone: ava });
      const pin = () => {
        const r = ava.ground(SAFE.kind === 'circle' ? SAFE.c : at(0, 0), 0)();
        return r && { x: r.x - 24, y: r.y - 52, w: 48, h: 56 };
      };
      ava.spot(over + 1.7, C('leave') - 0.2, pin, { pad: 9, round: 26, soft: true });
      s.live(C('leave') - 0.07, C('lobby') - 0.3, 'a-go');
      // How the host adds one
      const l = C('lobby');
      const host = await s.phone('maya', { key: 'maya2', sim: lobby({ zone: ZONE, nogo: [NOGO] }), name: 'Maya’s lobby', tall: true });
      host.scrollTo(-1.2, '.lobby-scroll', '.safe-meta', 0.1, 470);
      host.place.to(-3, { s: 1.42, a: 0 }, 0).to(l - 0.31, { a: 1 }, 0.01).to(l - 0.3, { s: 1.5 }, 0.5, out);
      host.tap(l + 0.55, '.safe-meta button');
      host.tapMap(l + 1.75, at(...SPOT.safe));
      host.focus(l + 2.0, '.ze-hint', 1.95, 0.7, 540, 640);
      host.spot(l + 2.7, s.dur - 0.45, '.ze-hint', { pad: 5, soft: true });
    },
  },
  // ------------------------------------------------------------------------------------------------ quest drops
  {
    id: 'drops',
    from: 416,
    sim: story('ghost'),
    async build(s) {
      const C = (n: string) => s.cue(n);
      const got = C('got') + 0.35;
      const there = C('got') - 1.25; // Leo is standing on it
      const landed = C('landed') - 0.17;
      s.play(-3, g('7:00') - landed - 3, 1);
      s.play(C('stand') - 0.45, g('7:30') - (got - C('stand') + 0.45) * 3.4, 3.4);
      s.play(got + 0.3, g('7:31.2'), 1);
      s.backdrop.to(-3, { a: 1 }, 0);
      const leo = await s.phone('leo', { dpr: 2.4, tall: true });
      const star = leo.ground(at(...SPOT.drop), 56);
      leo.place.to(-3, { s: 1.9, y: 850 }, 0);
      s.live(0.7, landed - 0.6, 'd-leo');
      s.liveLift(landed - 0.6, landed + 0.45, 'd-map', leo);
      leo.focus(landed + 0.45, star, 2.3, 0.6, 540, 820);
      leo.spot(landed + 0.55, C('stand') - 0.4, star, { pad: 4, round: 40 });
      // Run and stand on it
      const run = C('stand') - 0.45;
      leo.place.to(run + 0.05, { y: 2850, s: 1.58, x: 540 }, 0.45);
      s.backdrop.to(run + 0.05, { a: 0 }, 0.35);
      s.at(run - 0.1, () => s.cam.to(run - 0.1, { x: -38, y: 14, span: 190, pitch: 54, bearing: -22, py: 0.5 }, 0).to(run, { x: -2, y: 27, span: 96, bearing: 6 }, got - run));
      s.at(got, () => s.stage.sound('win2', got));
      // Standing on it, for real
      s.live(there, C('ghost') - 0.5, 'd-stand');
      s.backdrop.to(there + 1, { a: 1 }, 0.1);
      const wait = s.label(there + 0.1, got, '', { y: 1290, html: true, kind: 'sub' });
      s.during(there, got + 0.1, (t) => (wait.innerHTML = standing((t - there - 0.1) / (got - there - 0.1))));
      s.hit(got, 1.5, 'GHOST!', { y: 350, size: 124, color: '#8FE3FF', quiet: true });
      // Use it
      const gh = C('ghost');
      leo.place.to(gh - 0.6, { y: 1000, s: 1.45 }, 0.05).to(gh - 0.5, { y: 884, s: 1.5 }, 0.5, out);
      leo.focus(gh - 0.05, '.dock', 2.1, 0.45, 540, 1240);
      leo.tap(gh + 0.5, '.xchip.power');
      leo.tap(gh + 1.1, '.power-row button');
      leo.whole(gh + 1.2, 0.35, { s: 1.9, y: 1010 });
      const pass = C('ghost') + 2.3;
      leo.spot(gh + 1.4, pass, '.banner|Ghost', { pad: 4 });
      // The ping goes right past him
      const calm = s.live(pass, C('decoy') - 0.1, 'd-ghost');
      rings(s, calm, pass + 0.05, () => [540, -260], { color: TAGGER, every: 0.18, secs: 0.75, size: 5200, n: 2 });
      s.at(pass + 0.05, () => s.stage.sound('ping', pass + 0.05));
      s.hit(pass + 0.42, C('decoy') - 0.14 - pass - 0.42, 'SKIPPED!', { y: 330, size: 118, color: '#8FE3FF', quiet: true });
      s.at(pass + 0.42, () => s.stage.sound('good', pass + 0.42));
      // The other powers, each one used in a little game of its own
      const cards = C('decoy') - 0.2;
      const end = C('switch') - 0.45;
      const [radar, scan, sonar] = [C('radar') - 0.3, C('scan') - 0.35, C('sonar') - 0.1];
      const card = (id: PowerId, t0: number, t1: number, text?: string) => {
        s.label(t0, t1, power(id, text), { y: 1385, html: true, kind: 'sub' });
        s.at(t0, () => s.stage.sound('pop', t0));
      };
      const demo = new Sim(powersGame());
      demo.joinAll();
      demo.send('maya', { t: 'assign', pid: 'ava', team: 'tagger' });
      begin(demo);
      const story = s.sim;
      s.at(cards - 0.16, () => {
        leo.opts.sim = story;
        demo.advanceTo(57);
        s.stage.swap(demo);
        s.hide = new Set(['maya', 'zara', 'sam']);
      });
      leo.place.to(cards - 0.15, { x: -700, r: -8 }, 0.45);
      s.at(cards + 0.5, () => (leo.on = false));
      // Decoy: the ping lands somewhere else, and the taggers run there
      const fake = C('decoy') + 2.05;
      s.backdrop.to(cards - 0.15, { a: 0 }, 0.35);
      s.cam.to(cards - 0.17, { x: -98, y: 2, span: 205, pitch: 50, bearing: -12, py: 0.44 }, 0).to(cards, { bearing: 4 }, radar - cards, linear);
      s.play(cards - 0.15, PING_G - (fake - cards + 0.15), 1);
      s.play(fake + 0.3, PING_G + 0.3, 7);
      s.ghostsUntil = radar + 0.1;
      s.at(fake + 0.05, () => {
        demo.advanceTo(PING_G + 0.05);
        const [x, y] = demo.xyOf(demo.room.s.pings.find((p) => p.decoy)!.at);
        s.fx(fake + 0.05, 1.5, { kind: 'power', x, y, color: '#19D3FF', text: 'FAKE!' });
      });
      s.says.push([fake + 0.75, radar, 'leo', 'Nope!']);
      card('decoy', C('decoy') + 0.95, radar);
      // Radar: the taggers turn up on a runner's map
      const eyes = await s.phone('leo', { key: 'leo3', sim: demo, dpr: 2.4 });
      const hunter = await s.phone('kai', { key: 'kai3', sim: demo, dpr: 2.4 });
      for (const p of [eyes, hunter]) {
        p.place.to(-3, { x: 1600, y: 760, s: 1.9, r: 8 }, 0);
        s.at(-1.2, () => (p.on = false));
      }
      const use = (t: number, pid: Pid, id: PowerId) =>
        s.at(t, () => {
          demo.room.player(pid)!.powers = [id];
          demo.send(pid, { t: 'power', power: id });
          s.stage.sound('win2', t);
          eyes.show();
          hunter.show();
        });
      s.at(radar - 0.05, () => {
        demo.room.s.feed = []; // the Decoy's messages are old news
        eyes.on = true;
        eyes.show();
      });
      s.backdrop.to(radar, { a: 1 }, 0.35);
      eyes.place.to(radar, { x: 540, r: 0 }, 0.5, out);
      s.play(radar + 0.5, PING_G + 16, 1);
      card('radar', radar + 0.35, scan);
      use(C('radar') + 0.55, 'leo', 'radar');
      const both = () => {
        const q = (['kai', 'ava'] as Pid[]).map((id) => eyes.ground(at(...demo.where(id)), 0)()).filter((r) => !!r);
        if (q.length < 2) return null;
        const x = Math.min(...q.map((r) => r!.x)) - 26;
        const y = Math.min(...q.map((r) => r!.y)) - 54;
        return { x, y, w: Math.max(...q.map((r) => r!.x)) + 26 - x, h: Math.max(...q.map((r) => r!.y)) + 18 - y };
      };
      const seen = C('radar') + 1.95;
      eyes.spot(C('radar') + 1.35, seen, both, { pad: 4, round: 26 });
      // … so there they are
      for (const [id, a, b] of [['kai', seen, seen + 1.05], ['ava', seen + 1.05, scan + 0.42]] as [Pid, number, number][]) {
        const film = s.live(a, b, `d-${id}`, { tags: { [id]: { from: a + 0.18, pop: a + 0.3 } } });
        onFootage(s, film, 'radar', '', (el, t) => el.style.setProperty('--turn', `${((t - seen) * 300) % 360}deg`));
        s.at(a + 0.18, () => s.stage.sound('blip', a + 0.18));
      }
      // Scan: every runner, right now
      s.at(scan - 0.05, () => {
        demo.room.s.pings = [];
        demo.room.s.feed = [];
        hunter.on = true;
        hunter.show();
      });
      eyes.place.to(scan, { x: -640, r: -8 }, 0.45);
      s.at(scan + 0.6, () => (eyes.on = false));
      hunter.place.to(scan, { x: 540, r: 0 }, 0.5, out);
      card('scan', C('scan') + 0.95, sonar);
      use(C('scan') + 2, 'kai', 'scan');
      // Sonar: how close the nearest one is
      card('sonar', C('sonar') + 0.15, end, 'How far away the nearest runner is');
      use(C('sonar') + 0.6, 'kai', 'sonar');
      const close = C('sonar') + 1.6;
      hunter.spot(C('sonar') + 0.95, close, '.banner|Sonar', { pad: 5 });
      const near = s.live(close, end + 0.4, 'd-near', { tags: { leo: { from: close + 0.85, pop: close + 1, text: 'Nearest runner' } } });
      rings(s, near, close + 0.2, (t) => { const h = near.head('ava', t) ?? [230, 860, 190]; return [h[0], h[1] + h[2] * 0.6]; }, { color: TAGGER, every: 0.45, secs: 1.5, size: 2100 });
      s.at(close + 0.85, () => s.stage.sound('ping', close + 0.85));
      hunter.place.to(end - 0.1, { x: -640, r: -8 }, 0.45);
      // Turning them on
      const host = await s.phone('maya', { key: 'maya2', sim: lobby({ zone: ZONE, nogo: [NOGO], safe: [SAFE] }), name: 'Maya’s lobby' });
      host.place.to(-3, { x: 1600, r: 8 }, 0);
      const last = '.lobby-scroll > .card-btn:last-of-type';
      host.scrollTo(-1.2, '.lobby-scroll', last, 0.1, 420);
      s.at(-0.6, () => (host.on = false));
      s.at(end - 0.2, () => ((host.on = true), host.show()));
      host.place.to(end, { x: 540, r: 0 }, 0.55, out);
      host.tap(end + 1.15, last);
      host.scrollTo(end + 1.4, '.sheet', '.toggle|Quest drops', 0.6, 420);
      host.focus(end + 1.9, '.toggle|Quest drops', 2.15, 0.7, 540, 1120);
      host.tap(end + 3.4, '.toggle|Quest drops');
      host.spot(end + 3.75, s.dur - 0.45, '.toggle|Quest drops', { pad: 6 });
    },
  },
  // ------------------------------------------------------------------------------------------------ the zone
  {
    id: 'zone',
    from: 655,
    sim: story('zara-tag'),
    async build(s) {
      const C = (n: string) => s.cue(n);
      const shrink = C('shrink') - 0.05;
      const live = C('live') + 1.05;
      const warn = C('minute') - 0.57;
      s.play(-3, g('11:00') - warn - 3, 1);
      s.play(C('dash') + 1.2, g('11:09'), (g('11:58.5') - g('11:09')) / (shrink - C('dash') - 2.7));
      s.play(shrink - 1.5, g('11:58.5'), 1);
      s.play(shrink + 0.6, g('12:00.6'), (g('12:29') - g('12:00.6')) / (live - shrink - 0.8));
      s.play(live - 0.2, g('12:29.8'), 1);
      const back1 = C('back') + 0.15;
      s.play(C('two') - 0.3, g('12:35'), (g('12:52') - g('12:35')) / (back1 - C('two') + 0.1));
      const hit = C('caught') + 0.62;
      s.play(back1, g('12:52.6'), (g('13:20') - g('12:52.6')) / (hit - back1));
      s.play(hit, g('13:20'), 0.5);
      const zara = await s.phone('zara', { tall: true, name: false, dpr: 2.4 });
      const ava = await s.phone('ava', { dpr: 2.4, tall: true, name: false });
      // The warning, on Zara's phone
      const dash = C('dash') - 0.45;
      s.live(0.6, dash, 'z-warn', { phone: zara, buzz: [warn + 0.05, warn + 0.6] });
      s.at(warn + 0.05, () => s.stage.sound('buzz', warn + 0.05));
      // The new edge
      const late = shrink + 0.85; // “Oh no” is for the edge going past her
      s.backdrop.to(-3, { a: 1 }, 0).to(dash - 0.2, { a: 0 }, 0.1).to(late + 0.3, { a: 1 }, 0.1);
      s.cam.to(-3, { x: -60, y: 0, span: 760, pitch: 40, bearing: -8, py: 0.46 }, 0);
      s.cam.to(dash - 0.1, { x: -120, y: 0, span: 640, bearing: 0 }, 2.4);
      s.label(C('dash') + 0.7, shrink - 1.0, 'New edge', { y: 1330, color: '#FFB020', size: 46 });
      s.cam.to(shrink - 1.2, { x: -300, y: 0, span: 240, pitch: 52, bearing: 14 }, 1.3);
      // Too late
      const seen = C('live') - 0.05;
      s.live(late, seen, 'z-late');
      const red = (t0: number, t1: number) => {
        const d = s.label(t0, t1, '<div class="danger"></div>', { y: 960, html: true, kind: 'sub' });
        s.during(t0, t1, (t) => (d.style.opacity = String(0.62 + 0.38 * Math.sin((t - t0) * 9))));
      };
      red(late, seen);
      s.label(late + 0.15, seen, 'Outside the zone', { y: 1370, color: '#FF5468', size: 50 });
      // What the taggers see
      s.live(seen, C('two') - 0.4, 'z-live', { phone: ava });
      const pin = () => {
        const r = ava.ground(at(...s.sim.where('zara')), 0)();
        return r && { x: r.x - 24, y: r.y - 52, w: 48, h: 56 };
      };
      ava.spot(live + 0.6, C('two') - 0.45, pin, { pad: 8, round: 24, soft: true });
      s.live(C('two') - 0.4, C('back') - 0.4, 'z-two', { phone: zara });
      zara.spot(C('two') + 0.25, C('back') - 0.5, '.banner.b-urgent', { pad: 4, soft: true });
      // Back in, and caught
      s.live(C('back') - 0.4, C('caught') - 0.25, 'z-back');
      s.live(C('caught') - 0.25, s.dur, 'z-stare');
      s.at(hit, () => s.sim.send('zara', { t: 'scanTag', code: s.sim.code('ava'), qr: true }));
      s.hit(hit + 0.35, 1.6, 'GOTCHA!', { y: 1300, size: 120, color: TAGGER });
    },
  },
  // ------------------------------------------------------------------------------------------------ radio
  {
    id: 'radio',
    from: 1196,
    sim: story(),
    async build(s) {
      const C = (n: string) => s.cue(n);
      s.play(-3, 1195, 1);
      s.backdrop.to(-3, { a: 1 }, 0);
      const ava = await s.phone('ava', { tall: true, flat: true });
      const app = 1.85;
      s.live(0.6, app, 'o-team');
      ava.place.to(-3, { s: 1.7, y: 900 }, 0).to(app, { s: 1.95, y: 870 }, 0.6, out);
      ava.tap(C('radio') + 1.75, '.dock-btn');
      ava.spot(C('all') + 0.15, C('team') - 0.05, '.radio-tabs button|Everyone', { pad: 3 });
      ava.tap(C('team') + 0.3, '.radio-tabs button|Taggers');
      ava.tap(C('team') + 1.0, '.chip-quick|Heading to the ping');
      s.at(C('team') + 1.45, () => s.sim.send('kai', { t: 'radio', text: 'Cut them off!', ch: 'team' }));
      ava.tap(C('call') + 0.45, '.call-panel button|Join', {
        act: () => {
          const call = ava.api.call;
          Object.assign(call, { joined: true, room: 'T' });
          call.others = () => [{ pid: 'kai', muted: false, state: 'connected', speaking: Math.sin(ava.win.performance.now() / 330) > -0.35 }];
          call.speaking = () => Math.sin(ava.win.performance.now() / 330) <= -0.35;
          call.emit();
          s.stage.sound('good', C('call') + 0.45);
        },
      });
      s.during(C('call') + 0.5, s.dur, (t) => Math.floor(t * 30) % 5 === 0 && ava.api.call.emit());
      ava.focus(C('call') + 0.7, '.call-panel', 2.35, 0.6, 540, 800);
      s.live(C('call') + 1.5, s.dur, 'o-run', { phone: ava });
    },
  },
  // ------------------------------------------------------------------------------------------------ the end
  {
    id: 'final',
    from: 1610,
    sim: story(),
    async build(s) {
      const C = (n: string) => s.cue(n);
      const time = C('time') + 0.15;
      const caught = C('got') + 0.3;
      s.play(-3, g('27:00') - 6.6, 1);
      s.play(C('leo') - 0.1, g('30:02'), (g('30:21') - g('30:02')) / (caught - C('leo') + 0.1));
      s.play(caught, g('30:21'), 0.8);
      s.play(C('maya') - 0.4, g('30:58'), 0.5);
      const run = C('chase') + 0.1;
      s.play(run, g('31:00'), 1);
      s.play(run + 1.35, g('31:03'), (g('32:00.05') - g('31:03')) / (time - run - 1.35));
      s.play(C('rematch') + 1, 0, 1);
      s.backdrop.to(-3, { a: 1 }, 0);
      const maya = await s.phone('maya', { tall: true, dpr: 2.4 });
      s.at(-1.6, () => maya.walked(3, 1610));
      s.live(0.6, 2.45, 'l-maya');
      s.live(2.45, C('leo') - 0.05, 'l-hud', { phone: maya });
      // Two against one
      s.live(C('leo') - 0.05, C('leo') + 1.15, 'l-leo');
      named(s, 'leo', C('leo') + 0.02, C('leo') + 1.15);
      s.live(C('leo') + 1.15, C('got') - 0.05, 'l-kai');
      s.live(C('got') - 0.05, C('maya') - 0.25, 'l-got');
      s.hit(caught + 0.02, 1.5, 'TAG!', { y: 1340, size: 150 });
      // Just Maya left
      s.live(C('maya') - 0.25, C('chase') - 0.15, 'l-down');
      named(s, 'maya', C('maya') + 0.95, C('chase') - 0.15, 'The last runner');
      const clockShot = C('chase') + 1.4;
      s.live(C('chase') - 0.15, clockShot, 'l-clock', { phone: maya });
      s.live(clockShot, clockShot + 1.45, 'l-chase', { tags: { kai: { dx: -190, dy: 70 } } });
      s.live(clockShot + 1.45, time, 'l-run', { tags: false });
      bigClock(s, clockShot, time + 0.3);
      for (let k = 10; k > 0; k--) {
        const t = time - (k / 11.6) * (time - run - 1.35) * (11.6 / 57);
        s.at(t, () => s.stage.sound('tick', t));
      }
      const o = C('over') - 0.4;
      s.live(time, o, 'l-win', { punch: 0.12 });
      s.label(time + 0.12, o - 0.05, 'Runners win!', { y: 400, kind: 'big', size: 112 });
      s.confetti = time + 0.1;
      s.at(time + 0.1, () => s.stage.sound('win', time + 0.1));
      // On the phone
      s.liveLift(o, C('awards') - 0.35, 'l-over', maya);
      const scroll = 'page';
      s.at(C('rematch'), () => s.sim.drawTagger('maya'));
      maya.scrollTo(C('awards') - 0.35, scroll, '.awards', 0.6, 120);
      maya.focus(C('awards') + 0.05, '.awards', 2.0, 0.6, 540, 800);
      maya.whole(C('replay') - 0.45, 0.5);
      maya.scrollTo(C('replay') - 0.4, scroll, '.over-actions', 0.5, 300);
      maya.tap(C('replay') + 0.35, 'button|Watch the replay');
      maya.whole(C('replay') + 0.5, 0.5, { s: 1.75, y: 862 });
      // Drag the time bar, so the whole game's routes draw themselves.
      const bar = '.replay-scrub';
      maya.slide(C('replay') + 0.95, 1.95, bar, 0.04, 0.97, (k) => {
        const e = maya.find(bar) as HTMLInputElement | null;
        if (!e) return;
        Object.getOwnPropertyDescriptor(maya.win.HTMLInputElement.prototype, 'value')!.set!.call(e, String(Math.round(k * Number(e.max))));
        e.dispatchEvent(new maya.win.Event('input', { bubbles: true }));
      });
      maya.tap(C('rematch') - 0.12, 'button[aria-label="Close replay"]');
      maya.focus(C('rematch') + 0.05, 'button|Rematch now', 2.1, 0.4, 540, 820);
      maya.tap(C('rematch') + 1, 'button|Rematch now');
      maya.whole(C('rematch') + 1.1, 0.5, { s: 1.7, y: 870 });
    },
  },
  // ------------------------------------------------------------------------------------------------ modes
  {
    id: 'modes',
    from: null,
    sim: () => infection(),
    async build(s) {
      const C = (n: string) => s.cue(n);
      const inf = C('inf') - 0.5;
      const sur = C('surge') - 0.5;
      const und = C('und') - 0.5;
      s.sim.joinAll();
      s.sim.send('kai', { t: 'watch', on: false });
      begin(s.sim);
      s.play(-3, 0.5, 0);
      s.backdrop.to(-3, { a: 1 }, 0).to(sur - 0.5, { a: 0 }, 0.1);
      s.live(0, inf + 0.3, 'm-names', { dim: 0.42, tags: false });
      s.label(2.65, inf + 0.25, 'Infection', { x: 540, y: 560, kind: 'big', color: '#2ED47A' });
      s.label(3.0, inf + 0.25, 'Surge', { x: 540, y: 740, kind: 'big', color: '#FFB020' });
      s.label(3.35, inf + 0.25, 'Undercover', { x: 540, y: 920, kind: 'big', color: '#FF4F7B' });
      // Infection: every tag adds a tagger
      const turns: [Pid, number][] = [['sam', C('inf') + 1.8], ['zara', C('inf') + 2.5], ['leo', C('inf') + 3.2]];
      s.live(inf + 0.3, sur, 'm-infect', {
        tags: {
          kai: { side: 'tagger', size: 0.95 },
          maya: { side: 'runner', size: 0.95, pop: C('inf2') + 0.3 },
          ...Object.fromEntries(turns.map(([id, t]) => [id, { side: (now: number) => (now < t ? 'runner' : 'tagger'), size: 0.95, pop: t, small: true }])),
        },
      });
      for (const [, t] of turns) s.at(t, () => s.stage.sound('tag', t));
      s.label(C('inf') - 0.1, sur - 0.1, 'Infection', { y: 290, kind: 'mode', color: '#2ED47A' });
      // Surge: the zone jumps
      const surge = new Sim(surgeGame());
      surge.joinAll();
      begin(surge);
      const jump = C('surge') + 1.65;
      const stages = surge.room.s.zoneStages;
      const jumpG = stages[1].at / 1000;
      surge.advanceTo(jumpG - 2.5);
      s.at(sur, () => s.stage.swap(surge));
      s.play(sur, jumpG - (jump - sur), 1);
      const to = surge.xyOf((stages[1].shape as any).c);
      s.at(sur - 0.01, () => s.cam.to(sur - 0.01, { x: SPOT.centre[0], y: SPOT.centre[1], span: 640, pitch: 44, bearing: -10, py: 0.48 }, 0).to(jump + 0.2, { x: (to[0] + SPOT.centre[0]) / 2, y: (to[1] + SPOT.centre[1]) / 2, span: 520, bearing: 6 }, 2.6));
      s.label(C('surge') - 0.2, und - 0.1, 'Surge', { y: 290, kind: 'mode', color: '#FFB020' });
      s.at(jump, () => s.stage.sound('zone', jump));
      s.says.push([jump + 0.35, und - 0.3, 'leo', 'It moved!'], [jump + 0.9, und - 0.3, 'zara', 'Run!']);
      // Undercover: who is it?
      const secret = new Sim({ seed: 3, settings: { mode: 'undercover', zone: ZONE, headStartMin: 0, undercover: { agents: 1, quests: 5, tagRangeM: 15, tagCooldownSec: 40, huddleSec: 60, huddlesEach: 1 } as any } });
      secret.joinAll();
      begin(secret);
      secret.advance(1500);
      const agent = secret.room.players().find((p) => p.agent)!.id as Pid;
      const crew = (['maya', 'leo', 'zara', 'sam', 'kai', 'ava'] as Pid[]).find((p) => p !== agent)!;
      const spy = await s.phone(agent, { key: 'spy', sim: secret, roleSeen: false, name: false, tall: true });
      const voter = await s.phone(crew, { key: 'voter', sim: secret, name: false, tall: true, flat: true });
      spy.place.to(-3, { x: 540, y: 1000, s: 1.38, r: 0 }, 0);
      voter.place.to(-3, { x: 1600, r: 8 }, 0);
      spy.on = voter.on = false;
      s.at(und - 0.1, () => ((spy.on = true), (voter.on = true)));
      s.backdrop.to(und + 0.1, { a: 1 }, 0.1);
      // Any of them could be the one
      const who = C('und') + 1.85;
      const any = Object.fromEntries((['ava', 'sam', 'leo', 'zara', 'kai', 'maya'] as Pid[]).map((id) => [id, { side: null, text: '?', size: 1 }]));
      s.live(und, who, 'm-suspect', { tags: any });
      s.label(C('und') - 0.2, who - 0.05, 'Undercover', { y: 1480, kind: 'mode', color: '#FF7D9D' });
      s.label(who, C('vote') + 0.3, 'Undercover', { y: 250, kind: 'mode', color: '#FF7D9D' });
      spy.place.to(who, { y: 950, s: 1.46 }, 0.4, out);
      // Quests on the map, then the huddle and the vote
      spy.place.to(C('quest') - 0.5, { x: -640, r: -8 }, 0.45);
      voter.place.to(C('quest') - 0.5, { x: 540, y: 950, s: 1.46, r: 0 }, 0.5, out);
      s.at(C('vote') - 0.15, () => {
        secret.send(crew, { t: 'huddle' });
        voter.show();
      });
      const names: Record<string, string> = { maya: 'Maya', leo: 'Leo', zara: 'Zara', sam: 'Sam', kai: 'Kai', ava: 'Ava' };
      s.live(C('vote') + 0.65, s.dur, 'm-vote', { phone: voter, tags: false });
      voter.tap(C('vote') + 1.65, `.vote|${names[agent]}`, { real: true });
      s.at(C('vote') + 2.45, () => {
        for (const p of secret.room.players()) if (p.id !== crew) secret.send(p.id as Pid, { t: 'vote', target: p.id === agent ? crew : agent } as any);
        secret.advance(1000);
        voter.show();
        s.stage.sound('win2', C('vote') + 2.45);
      });
    },
  },
  // ------------------------------------------------------------------------------------------------ safety
  {
    id: 'safety',
    from: 500,
    sim: story(),
    async build(s) {
      const C = (n: string) => s.cue(n);
      s.play(-3, 497, 1);
      s.backdrop.to(-3, { a: 1 }, 0);
      const zara = await s.phone('zara', { tall: true, flat: true });
      const so = C('sos') - 0.2;
      s.live(0.6, C('private') - 0.05, 'y-road', { punch: 0 });
      s.live(C('private') - 0.05, so, 'y-land');
      s.label(C('road') + 0.05, C('private') - 0.05, note('warn', 'Watch the roads', 'Never chase anyone into traffic.'), { y: 1340, html: true, kind: 'sub' });
      s.label(C('private') + 0.05, so, note('nogo', 'Public places only', 'Stay off private land.', '#FF7D9D'), { y: 1340, html: true, kind: 'sub' });
      for (const n of ['road', 'private']) s.at(C(n) + 0.05, () => s.stage.sound('pop', C(n) + 0.05));
      // SOS
      const app = C('sos') + 1.0;
      s.live(so, app, 'y-help');
      zara.place.to(-3, { s: 1.42 }, 0).to(app, { s: 1.5 }, 0.4, out);
      zara.spot(app + 0.05, C('sos') + 1.75, '.fab-sos', { pad: 5, round: 30 });
      zara.tap(C('sos') + 1.85, '.fab-sos');
      zara.focus(C('where') - 0.1, '.where', 2.05, 0.6, 540, 830);
      zara.spot(C('where') + 0.4, C('where') + 1.25, '.where', { pad: 4 });
      zara.spot(C('where') + 1.3, C('pause') - 0.1, '.help-sheet .row', { pad: 5 });
      zara.focus(C('pause') - 0.1, '.btn-hold', 2.05, 0.4, 540, 830);
      zara.tap(C('pause') + 0.15, '.btn-hold', { hold: 1.4 });
      zara.tap(C('pause') + 1.75, '.sheet button[aria-label="Close"]', { quiet: true });
      zara.whole(C('pause') + 1.6, 0.5, { s: 1.7, y: 870 });
      // Screen on
      s.at(C('screen') - 0.3, () => s.sim.send('zara', { t: 'help', on: false }));
      const dark = C('android') - 0.42;
      s.liveLift(C('screen') - 0.05, dark, 'y-on', zara);
      zara.tap(C('screen') + 0.65, '.dock-btn[aria-label="Menu"]');
      zara.tap(C('screen') + 1.45, '.menu-item|Pocket mode');
      s.label(dark + 0.3, s.dur - 0.45, 'Pocket mode: dark, but still on', { y: 1380, color: '#8FE3FF', size: 40 });
      s.label(C('android') + 0.35, s.dur - 0.45, note('check', 'Android app', 'Works with the screen off.', '#2ED47A'), { y: 440, html: true, kind: 'sub' });
      s.at(C('android') + 0.35, () => s.stage.sound('pop', C('android') + 0.35));
    },
  },
  // ------------------------------------------------------------------------------------------------ bye
  {
    id: 'outro',
    from: null,
    sim: together,
    build(s) {
      s.sim.joinAll();
      s.ends = false;
      s.backdrop.to(-3, { a: 1 }, 0);
      s.live(0, s.dur + 0.05, 'b-walk', { punch: 0, dim: 0.16 });
      s.label(1.0, s.dur + 9, logo(880), { y: 481, kind: 'big', html: true });
      const h = s.cue('host');
      s.label(h - 0.35, s.dur + 9, hostButton(), { y: 710, kind: 'sub', html: true });
      s.at(h + 0.35, () => s.stage.sound('tap', h + 0.35));
      s.label(s.cue('bye') + 0.1, s.dur + 9, 'umbrit.github.io/tagquest', { y: 855, kind: 'sub' });
      s.confetti = h + 0.4;
      s.at(h + 0.4, () => s.stage.sound('win', h + 0.4));
    },
  },
  // ------------------------------------------------------------------------------------------------ the poster (a still)
  {
    id: 'poster',
    from: null,
    sim: together,
    async build(s) {
      s.sim.joinAll();
      s.title = s.ends = false;
      s.bare = true;
      s.backdrop.to(-3, { a: 1 }, 0);
      const hunt = moment(g('4:05'));
      const kai = await s.phone('kai', { sim: hunt, tall: true, name: false, dpr: 2.4 });
      s.live(0, 9, 'w-hand', { phone: kai, punch: 0, owner: false, bounce: true });
      s.label(-3, 9, logo(820, true), { y: 190, kind: 'big', html: true });
      s.label(-3, 9, 'How to play', { y: 1700, kind: 'big', size: 124 });
    },
  },
];

// ---------------- little games for the clips of the other modes ----------------
/** Kai tags first in these, so the host picks him. */
function begin(sim: Sim) {
  if (sim.room.s.settings.mode !== 'undercover') sim.send('maya', { t: 'assign', pid: 'kai', team: 'tagger' });
  sim.start();
}

function infection() {
  const X = SPOT.centre[0];
  const routes: Record<Pid, Leg[]> = {
    maya: [[0, X + 34, 44], [2, X + 44, 34], [6, X + 52, 40]],
    leo: [[0, X + 26, -30], [1.6, X + 36, -40], [4.6, X + 14, -56], [6, X + 4, -44]],
    zara: [[0, X - 20, 40], [2.4, X - 6, 52], [3.7, X + 10, 44], [6, X + 10, 44]],
    sam: [[0, X - 34, -6], [1.7, X - 44, 14], [2.1, X - 44, 14], [3.6, X + 7, 41], [4.2, X + 7, 41], [6, X + 36, 32]],
    kai: [[0, X - 58, -30], [1.6, X - 46, 11], [2.3, X - 46, 11], [4.4, X + 8, -44], [5.2, X + 8, -46], [6, X + 2, -44]],
    ava: [[0, X + 60, -6], [3, X + 66, 10], [6, X + 72, 6]],
  };
  const tag = (who: Pid, by: Pid) => (s: Sim) => void s.send(who, { t: 'scanTag', code: s.code(by), qr: true });
  return {
    seed: 2,
    settings: { mode: 'infection', zone: ZONE, headStartMin: 0, pickTaggers: true, pingMin: 4 } as Partial<Settings>,
    pos: follow(routes),
    beats: [
      { id: 'a', g: 1.75, run: tag('sam', 'kai') },
      { id: 'b', g: 3.75, run: tag('zara', 'sam') },
      { id: 'c', g: 4.75, run: tag('leo', 'kai') },
    ],
  };
}

/** When the ping comes in the powers' game: Leo has a Decoy on, so his lands somewhere else. */
const PING_G = 60;
const DECOY_SEED = 3;

function powersGame(seed = DECOY_SEED) {
  const routes: Record<Pid, Leg[]> = {
    leo: [[0, -168, 34], [PING_G + 1.5, -168, 34], [PING_G + 16, -196, 12], [PING_G + 40, -232, -20]],
    kai: [[0, -96, -96], [PING_G - 5, -96, -96], [PING_G + 0.6, -110, -52], [PING_G + 13, -66, 22], [PING_G + 24, -96, 40], [PING_G + 40, -110, 20]],
    ava: [[0, -40, -92], [PING_G - 5, -40, -92], [PING_G + 0.8, -62, -58], [PING_G + 13, -40, 8], [PING_G + 26, 22, -30], [PING_G + 40, 30, -60]],
    maya: [[0, 120, 128], [PING_G + 40, 96, 150]],
    zara: [[0, -70, 226], [PING_G + 40, -96, 214]],
    sam: [[0, 128, -66], [PING_G + 40, 140, -30]],
  };
  return {
    seed,
    settings: { ...RULES_FOR_STORY, safe: [], headStartMin: 0, pickTaggers: true } as Partial<Settings>,
    pos: follow(routes),
    beats: [
      {
        id: 'set',
        g: 1,
        run: (s: Sim) => {
          s.room.s.nextDropG = 1e12;
          s.room.s.nextPingG = PING_G * 1000;
          s.room.player('leo')!.powers = ['decoy'];
          s.send('leo', { t: 'power', power: 'decoy' });
        },
      },
    ],
  };
}

function surgeGame() {
  // Everyone waits in the middle, then runs for the new zone.
  const probe = new Sim({ seed: 4, settings: { mode: 'surge', zone: ZONE, headStartMin: 0, pickTaggers: true } });
  probe.joinAll();
  begin(probe);
  const st = probe.room.s.zoneStages[1];
  const c = probe.xyOf((st.shape as any).c);
  const t = st.at / 1000;
  const from: Record<Pid, [number, number]> = { maya: [-130, 20], leo: [-20, 90], zara: [-170, -60], sam: [-60, -110], kai: [40, -30], ava: [-110, 120] };
  const routes = Object.fromEntries(
    Object.entries(from).map(([id, [x, y]], i) => {
      const k = 0.62 + (i % 3) * 0.1;
      return [id, [[0, x, y], [t + 0.5, x, y], [t + 14, x + (c[0] - x) * k, y + (c[1] - y) * k]]];
    }),
  ) as Record<Pid, Leg[]>;
  return { seed: 4, settings: { mode: 'surge', zone: ZONE, headStartMin: 0, pickTaggers: true } as Partial<Settings>, pos: follow(routes) };
}
