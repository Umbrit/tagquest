// What happens in each chapter: which phones are on set, who taps what, and where the camera looks. Times come from
// the cues in script.mjs, so if the words change, the pictures move with them.
import type { PowerId, Settings } from '../../src/engine/types';
import type { SceneDef } from './stage';
import { back, inOut, linear, out } from './lib';
import { cameraPicture, hostButton, iconText, logo, note, pingLine, power } from './art';
import { at, follow, mmss as g, NOGO, RULES_FOR_STORY, SAFE, Sim, SPOT, STORY, ZONE, type Leg, type Pid } from './sim';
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
/** Open grass, for the poster. */
const HOME_SPOT = [-205, -95] as const;
const clock = (left: number) => `<small>TIME LEFT</small>${Math.floor(left / 60)}:${String(Math.max(0, Math.ceil(left)) % 60).padStart(2, '0')}`;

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
    build(s) {
      s.title = false;
      s.sim.joinAll();
      const six = s.cue('six');
      s.cam.to(-3, { x: 60, y: 60, span: 2500, pitch: 20, bearing: 24, py: 0.5 }, 0);
      s.cam.to(0, { ...HOME, span: 100, pitch: 56, bearing: -26, py: 0.52 }, six - 0.2, inOut);
      s.cam.to(six - 0.1, { bearing: 10, span: 74 }, s.dur - six + 1, linear);
      s.shade.to(-3, { a: 0 }, 0);
      s.backdrop.to(-3, { a: 0.76 }, 0).to(six - 1.1, { a: 0 }, 0.9);
      (['maya', 'leo', 'zara', 'sam', 'kai', 'ava'] as Pid[]).forEach((id, i) => {
        s.pops.set(id, six + 0.15 + i * 0.17);
        s.at(six + 0.15 + i * 0.17, () => s.stage.sound('pop', six + 0.15 + i * 0.17));
      });
      s.says.push([six + 3.4, s.dur - 0.5, 'maya', 'Ready?']);
      s.label(0.25, six - 0.35, logo(900), { y: 560, kind: 'big', html: true });
      s.label(0.9, six - 0.35, 'How to play', { y: 770, kind: 'big', size: 76 });
    },
  },
  // ------------------------------------------------------------------------------------------------ the whole game, fast
  {
    id: 'quick',
    from: 2,
    sim: story(),
    build(s) {
      const [split, hide, hunt, tag, ping, zone, win1, win2, go] = ['split', 'hide', 'hunt', 'tag', 'ping', 'zone', 'win1', 'win2', 'go'].map((c) => s.cue(c));
      const over = win2 + 3.75;
      s.play(-3, 1.9, 0);
      s.play(hide + 0.1, 4, 50);
      s.play(hunt + 0.1, g('2:01'), (g('4:12') - g('2:01')) / (tag - hunt - 0.25));
      s.play(tag - 0.15, g('4:12'), 2);
      s.play(tag + 1.5, g('4:16'), (g('5:59') - g('4:16')) / (ping - tag - 0.9));
      s.play(ping + 0.6, g('5:59.4'), 2);
      s.play(ping + 1.7, g('6:02'), (g('9:59') - g('6:02')) / 0.85);
      s.play(ping + 2.55, g('9:59'), 2);
      s.play(zone - 0.1, g('10:40'), (g('28:12') - g('10:40')) / (win1 - zone - 0.2));
      s.play(win1 - 0.3, g('28:12'), (g('30:22') - g('28:12')) / 1.9);
      s.play(win1 + 1.6, g('30:22'), 1);
      s.play(win2, g('31:08'), (g('32:00') - g('31:08')) / (over - win2));
      s.teamsFrom = split + 0.5;
      s.cam.to(-3, { ...HOME, span: 84, pitch: 55, bearing: -20, py: 0.52 }, 0).to(0, { bearing: -8 }, split, linear);
      s.cam.to(hide - 0.45, { x: -62, y: -8, span: 690, pitch: 34, bearing: -10, py: 0.47 }, 1.5);
      s.cam.to(hunt, { bearing: 6 }, zone - hunt, linear);
      s.cam.to(zone, { x: -60, y: 0, span: 620, pitch: 32, bearing: 16 }, win1 - zone, linear);
      s.cam.to(win1 - 0.3, { x: -76, y: 24, span: 250, pitch: 48, bearing: 4 }, 1.4);
      s.cam.to(win2 + 0.1, { x: -18, y: -26, span: 230, bearing: -14 }, 1.4);
      s.cam.to(over - 1.7, { x: 12, y: 10, span: 120, bearing: -34, pitch: 57 }, 1.9);
      s.label(split + 0.25, hide - 0.1, 'Runners', { x: 320, y: 420, kind: 'pill', color: RUNNER, size: 58 });
      s.label(split + 0.75, hide - 0.1, 'Taggers', { x: 760, y: 420, kind: 'pill', color: TAGGER, size: 58 });
      s.at(split + 0.5, () => s.stage.sound('good', split + 0.5));
      s.says.push([hide - 0.5, hide + 1.3, 'kai', '3… 2… 1…'], [hunt + 0.05, hunt + 1.2, 'kai', 'Here we come!']);
      const c = s.label(hide + 0.1, over + 0.2, '', { y: 300, kind: 'sub', html: true });
      c.className = 'label clock';
      s.during(hide, over + 0.3, () => (c.innerHTML = s.sim.g < 120 ? clock(120 - s.sim.g).replace('TIME LEFT', 'HEAD START') : clock(1920 - s.sim.g)));
      s.label(win1 + 0.15, win2 - 0.1, 'Catch everyone', { y: 1330, kind: 'pill', color: TAGGER, size: 52 });
      s.label(win2 + 1.7, over - 0.05, 'Stay free until 0:00', { y: 1330, kind: 'pill', color: RUNNER, size: 52 });
      s.label(over + 0.1, go + 1.9, 'Runners win!', { y: 440, kind: 'big', color: '#FFFFFF', size: 104 });
      s.confetti = over + 0.05;
      s.at(over + 0.05, () => s.stage.sound('win', over + 0.05));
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
      const maya = await s.phone('maya', { joined: false });
      const kai = await s.phone('kai', { joined: false });
      kai.place.to(-3, { x: 1500, y: 880, s: 1.32, r: 7 }, 0);
      // Host a game
      const host = C('tap') + 0.55;
      maya.focus(C('tap') - 0.6, '.play-actions', 2.3, 0.9, 540, 860);
      maya.tap(host, 'button|Host a game');
      s.at(host + 0.28, () => s.stage.letIn('maya'));
      maya.focus(host + 0.4, '.lobby-code', 2.4, 0.6, 540, 700);
      maya.spot(C('code') + 0.35, C('join') - 0.1, '.lobby-code', { pad: 4 });
      // Everyone joins
      maya.place.to(C('join') - 0.1, { x: 282, y: 880, s: 1.2, r: -2 }, 0.7);
      kai.place.to(C('join') - 0.05, { x: 798, y: 880, s: 1.2, r: 2 }, 0.75, back);
      kai.focus(C('join') + 0.75, '.join-box', 2.25, 0.6, 540, 800);
      kai.type(C('join') + 1.05, '.code-input', 'K7Q2MX', 0.13);
      kai.tap(C('qr') + 0.1, '.join-box button');
      const others: Pid[] = ['kai', 'leo', 'zara', 'sam', 'ava'];
      s.at(C('qr') + 0.45, () => (s.sim.join('kai'), s.stage.letIn('kai')));
      kai.place.to(C('qr') + 0.5, { x: 1560, y: 880, s: 1.3, r: 8 }, 0.6);
      maya.whole(C('qr') + 0.45, 0.6);
      maya.tap(C('qr') + 1.05, '.invite-row button|QR');
      maya.focus(C('qr') + 1.35, '.invite', 1.95, 0.6, 540, 800);
      others.slice(1).forEach((id, i) => s.at(C('free') + 0.2 + i * 0.75, () => (s.sim.join(id), s.stage.sound('pop', C('free') + 0.2 + i * 0.75))));
      s.label(C('free') + 0.7, C('lobby') - 0.3, iconText('check', 'Nothing to install'), { x: 540, y: 1330, html: true, color: '#2ED47A', size: 42 });
      s.label(C('free') + 2.6, C('lobby') - 0.3, iconText('check', 'No account needed'), { x: 540, y: 1430, html: true, color: '#2ED47A', size: 42 });
      // In the lobby
      maya.tap(C('lobby') - 0.15, '.sheet button[aria-label="Close"]');
      maya.whole(C('lobby') - 0.2, 0.7);
      maya.scrollTo(C('lobby') + 0.5, '.lobby-scroll', '.player-list', 0.9, 210);
      maya.focus(C('lobby') + 1.2, '.player-list', 2.0, 0.9, 540, 830);
      // Mode
      maya.whole(C('mode') - 0.75, 0.6);
      maya.scrollTo(C('mode') - 0.7, '.lobby-scroll', '.invite-row', 0.6, 118);
      maya.tap(C('mode') + 0.45, '.mode-card');
      maya.focus(C('mode') + 0.65, '.mode-option|Classic', 2.2, 0.7, 540, 760);
      maya.spot(C('mode') + 1.25, C('mode') + 2.6, '.mode-option|Classic', { pad: 4 });
      maya.tap(C('mode') + 2.75, '.mode-option|Classic');
      // Taggers
      maya.focus(C('taggers') + 0.1, '.taggers-card', 2.3, 0.7, 540, 780);
      maya.spot(C('taggers') + 0.9, C('taggers') + 3.0, '.taggers-card .seg-btn|Random', { pad: 3 });
      maya.spot(C('taggers') + 3.05, C('taggers') + 4.6, '.taggers-card .seg-btn|Host picks', { pad: 3 });
      const more = '.taggers-card button[aria-label^="More"]';
      maya.tap(C('zone') - 1.75, more);
      maya.tap(C('zone') - 1.1, more);
      // Zone
      maya.whole(C('zone') - 0.45, 0.6);
      maya.scrollTo(C('zone') - 0.4, '.lobby-scroll', '.zone-card', 0.7, 150);
      maya.tap(C('zone') + 0.95, '.zone-meta button');
      maya.tapMap(C('move') + 0.35, at(...SPOT.centre));
      maya.focus(C('size') - 0.05, '.ze-panel', 1.95, 0.6, 540, 1090);
      maya.tap(C('size') + 0.7, '.ze-panel button[aria-label^="Less"]');
      maya.whole(C('size') + 1.0, 0.6);
      maya.tap(C('nogo') - 0.35, '.ze-panel button|Use this zone');
      // No-go area
      maya.tap(C('nogo') + 0.75, '.nogo-meta button');
      maya.tapMap(C('nogo') + 2.1, at(...SPOT.lake));
      maya.tap(C('nogo') + 2.75, '.ze-panel button[aria-label^="More"]');
      maya.tap(C('nogo') + 3.25, '.ze-panel button[aria-label^="More"]');
      maya.tap(C('rules') - 0.65, '.ze-panel button|Save no-go');
      // Rules
      maya.scrollTo(C('rules') - 0.3, '.lobby-scroll', '.lobby-scroll > .card-btn:last-of-type', 0.5, 420);
      maya.tap(C('rules') + 0.55, '.lobby-scroll > .card-btn:last-of-type');
      maya.scrollTo(C('rules') + 0.9, '.sheet', '.stepper|Round length', 0.6, 330);
      maya.focus(C('rules') + 1.5, '.stepper|Round length', 2.2, 0.7, 540, 760);
      maya.spot(C('rules') + 2.2, C('start') - 0.75, '.stepper|Round length', { pad: 6 });
      maya.tap(C('start') - 0.5, '.sheet button[aria-label="Close"]');
      // Start
      maya.whole(C('start') - 0.45, 0.6);
      maya.focus(C('press') - 0.35, '.lobby-foot', 2.2, 0.6, 540, 900);
      maya.tap(C('press') + 0.45, '.lobby-foot button', { act: () => s.stage.sound('start', C('press') + 0.45) });
    },
  },
  // ------------------------------------------------------------------------------------------------ roles
  {
    id: 'roles',
    from: 0.3,
    sim: story(),
    async build(s) {
      const [m, k, run, wait] = ['maya', 'kai', 'run', 'wait'].map((c) => s.cue(c));
      s.play(-3, 0.35, 0);
      s.play(run - 0.3, 3, 5.5);
      s.play(wait - 0.2, 20, 7);
      s.backdrop.to(-3, { a: 1 }, 0).to(run - 0.35, { a: 0 }, 0.35);
      const maya = await s.phone('maya', { roleSeen: false });
      const kai = await s.phone('kai', { roleSeen: false });
      maya.place.to(-3, { x: 282, y: 880, s: 1.2, r: -2 }, 0).to(m - 0.25, { x: 420, s: 1.5, r: -3 }, 0.5, back);
      kai.place.to(-3, { x: 798, y: 880, s: 1.2, r: 2 }, 0).to(m - 0.25, { x: 1010, s: 1.04, r: 5 }, 0.5);
      maya.place.to(k - 0.2, { x: 70, s: 1.04, r: -5 }, 0.5);
      kai.place.to(k - 0.2, { x: 660, s: 1.5, r: 3 }, 0.5, back);
      maya.place.to(run - 0.5, { x: -420, r: -14 }, 0.5);
      kai.place.to(run - 0.5, { x: 1500, r: 14 }, 0.5);
      s.at(run + 0.1, () => s.phones.forEach((p) => (p.on = false)));
      s.cam.to(-3, { ...HOME, span: 130, pitch: 56, bearing: -20, py: 0.5 }, 0);
      s.cam.to(run - 0.2, { x: -95, y: 0, span: 330, pitch: 50, bearing: -6 }, wait - run);
      s.cam.to(wait - 0.25, { ...HOME, span: 96, pitch: 60, bearing: 16, py: 0.52 }, 1.1);
      s.says.push([run + 0.15, run + 1.7, 'maya', 'Run!'], [wait + 0.25, wait + 1.5, 'kai', '…98, 97, 96…'], [wait + 1.55, s.dur - 0.3, 'ava', 'No peeking!']);
      s.trailSec = 9;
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
      const maya = await s.phone('maya', { dpr: 2.4 });
      const me = maya.ground(SAFE.kind === 'circle' ? SAFE.c : at(0, 0), 10);
      void me;
      const self = '.self-dot .self-core';
      const ring = () => {
        const a = maya.ground(at(SPOT.centre[0], SPOT.centre[1] + 300), 0)()!;
        const b = maya.ground(at(SPOT.centre[0], SPOT.centre[1] - 300), 0)()!;
        return { x: a.x - (b.y - a.y) / 2, y: a.y, w: b.y - a.y, h: b.y - a.y };
      };
      maya.focus(C('you') - 0.55, self, 2.7, 0.75, 540, 800);
      maya.spot(C('you') + 0.05, C('ring') - 0.25, self, { pad: 10, round: 60 });
      maya.whole(C('ring') - 0.35, 0.7, { s: 1.9, y: 850 });
      maya.spot(C('ring') + 0.15, C('clock') - 0.35, ring, { pad: 5, round: 400, soft: true });
      maya.focus(C('clock') - 0.4, '.hud', 2.55, 0.8, 540, 700);
      maya.spot(C('clock') + 0.2, C('pingin') - 0.05, '.hud-clock', { pad: 5 });
      maya.spot(C('pingin'), C('shrinkin') - 0.05, '.hud-stat|ping', { pad: 6 });
      maya.spot(C('shrinkin'), C('free') - 0.1, '.hud-stat|Shrink', { pad: 6 });
      maya.spot(C('free'), C('mates') - 0.3, '.hud-stat|free', { pad: 6 });
      maya.whole(C('mates') - 0.45, 0.8, { s: 1.9, y: 850 });
      (['leo', 'zara', 'sam'] as Pid[]).forEach((id, i) => {
        const pin = () => {
          const r = maya.ground(at(...s.sim.where(id)), 0)();
          return r && { x: r.x - 24, y: r.y - 52, w: 48, h: 56 };
        };
        maya.spot(C('mates') + 0.35 + i * 0.5, C('mates') + 0.85 + i * 0.5, pin, { pad: 7, round: 24, soft: true });
      });
      const start = maya.ground(at(...SPOT.start), 74);
      maya.spot(C('nosee') + 0.1, s.dur - 0.45, start, { pad: 0, round: 60, soft: true });
      s.label(C('nosee') + 0.45, s.dur - 0.45, 'Taggers don’t show', { y: 1340, color: TAGGER, size: 46 });
    },
  },
  // ------------------------------------------------------------------------------------------------ pings
  {
    id: 'pings',
    from: 114,
    sim: story(),
    async build(s) {
      const C = (n: string) => s.cue(n);
      const land = 4.7;
      s.play(-3, g('2:00') - land - 3, 1);
      s.play(C('snap') - 0.2, g('2:09'), 3);
      s.play(C('move') - 0.1, g('2:17'), 5);
      s.play(C('ava') - 0.15, g('2:30'), (g('3:19') - g('2:30')) / (C('gone') - C('ava') + 0.1));
      s.play(C('gone'), g('3:19'), 1);
      const kai = await s.phone('kai', { dpr: 2.4 });
      const maya = await s.phone('maya');
      maya.place.to(-3, { x: 1500, s: 1.5, r: 8 }, 0);
      kai.place.to(-3, { x: 540, y: 2850 }, 0).to(2.35, { y: 884, s: 1.58 }, 0.7, out);
      s.cam.to(-3, { ...HOME, span: 104, pitch: 58, bearing: 18, py: 0.5 }, 0).to(0.5, { bearing: 4, span: 90 }, 2.4, linear);
      s.says.push([0.95, 2.4, 'kai', 'Ready or not…']);
      s.backdrop.to(2.5, { a: 1 }, 0.4);
      kai.focus(3.05, '.hud', 2.3, 0.6, 540, 700);
      kai.spot(3.3, land - 0.1, '.hud-stat|ping', { pad: 6 });
      kai.whole(land - 0.15, 0.45, { s: 1.9, y: 850 });
      // Maya's phone buzzes
      const buzz = C('buzz');
      kai.place.to(buzz - 0.35, { x: 120, s: 1.2, r: -6, y: 880 }, 0.5);
      maya.place.to(buzz - 0.35, { x: 640, s: 1.62, r: 2 }, 0.5, back);
      s.during(buzz + 0.05, buzz + 0.75, (t) => maya.place.to(t, { r: 2 + (Math.floor(t * 30) % 2 ? 1.6 : -1.6) }, 0));
      s.at(buzz + 0.78, () => maya.place.to(buzz + 0.78, { r: 2 }, 0.1));
      s.at(buzz + 0.1, () => s.stage.sound('buzz', buzz + 0.1));
      // Back to what the taggers see
      maya.place.to(C('seen') - 0.3, { x: 1560, r: 10 }, 0.5);
      kai.place.to(C('seen') - 0.3, { x: 540, y: 850, s: 1.9, r: 0 }, 0.55);
      const mark = (id: Pid) => () => {
        const p = s.sim.view('kai').pings.find((q) => q.pid === id);
        const r = p && kai.ground(p.at, 0)();
        return r ? { x: r.x - 24, y: r.y - 24, w: 48, h: 48 } : null;
      };
      (['leo', 'maya', 'zara', 'sam'] as Pid[]).forEach((id, i) => kai.spot(C('seen') + 0.35 + i * 0.62, C('seen') + 0.95 + i * 0.62, mark(id), { pad: 6, round: 40, soft: true }));
      // Only a snapshot
      const snap = C('snap') - 0.35;
      kai.place.to(snap, { y: 2850 }, 0.45);
      s.backdrop.to(snap, { a: 0 }, 0.35);
      s.at(snap + 0.6, () => s.phones.forEach((p) => (p.on = false)));
      s.at(snap - 0.05, () => s.cam.to(snap - 0.05, { x: 40, y: 0, span: 420, pitch: 44, bearing: -8, py: 0.46 }, 0).to(snap, { x: 112, y: 30, span: 250 }, 2.4));
      s.ghostsUntil = C('every') - 0.35;
      s.says.push([C('move') + 0.3, C('ava') - 0.3, 'leo', 'Time to move!']);
      s.cam.to(C('ava') - 0.4, { x: 10, y: -10, span: 430, pitch: 46, bearing: -4 }, 0.8);
      s.cam.to(C('ava') + 0.9, { x: 120, y: 40, span: 190, pitch: 54, bearing: 10 }, 1.3);
      s.says.push([C('gone') + 0.15, C('every') - 0.35, 'ava', 'Where’s Leo?']);
      // How often
      const e = C('every');
      s.backdrop.to(e - 0.4, { a: 1 }, 0.35);
      s.label(e + 0.05, C('rush') + 0.2, 'Every 4 min', { y: 590, kind: 'big', color: '#8FE3FF', size: 100 });
      s.label(C('rush') + 0.35, s.dur - 0.42, 'Every minute', { y: 590, kind: 'big', color: '#FFB020', size: 100 });
      const l = s.label(e - 0.1, s.dur - 0.42, '', { y: 860, kind: 'sub', html: true });
      l.className = 'label line';
      s.during(e - 0.15, s.dur, (t) => {
        const k = t < C('rush') ? ((t - e) / (C('rush') - e)) * (24.4 / 30) : 24.4 / 30 + ((t - C('rush')) / 2.3) * (5.6 / 30);
        l.innerHTML = pingLine(Math.max(0, k), Math.max(0, Math.min(1, (t - C('rush') + 0.2) * 3)));
      });
      [0, 4, 8, 12, 16, 20, 24].forEach((m) => s.at(e + (m / 24.4) * (C('rush') - e), () => s.stage.sound('blip', e + (m / 24.4) * (C('rush') - e))));
      [25, 26, 27, 28, 29].forEach((m) => s.at(C('rush') + ((m - 24.4) / 5.6) * 2.3, () => s.stage.sound('blip2', C('rush') + ((m - 24.4) / 5.6) * 2.3)));
    },
  },
  // ------------------------------------------------------------------------------------------------ tagging
  {
    id: 'tag',
    from: 236,
    sim: story('sam-tag'),
    async build(s) {
      const C = (n: string) => s.cue(n);
      const touch = C('touch') + 0.1;
      const R = 1.7;
      s.play(-3, g('4:12') - (touch + 3) * R, R);
      s.play(touch, g('4:12'), 0.35);
      s.play(C('qr') - 0.5, g('4:14'), 1);
      const kai = await s.phone('kai');
      const sam = await s.phone('sam');
      kai.place.to(-3, { x: 282, y: 2700, s: 1.2, r: -2 }, 0);
      sam.place.to(-3, { x: 798, y: 2700, s: 1.2, r: 2 }, 0);
      s.at(-2.5, () => s.phones.forEach((p) => (p.on = false)));
      s.cam.to(-3, { x: -160, y: -202, span: 104, pitch: 52, bearing: -34, py: 0.52 }, 0);
      s.cam.to(0.5, { x: -188, y: -189, span: 68, bearing: -4 }, touch - 0.5, inOut);
      s.cam.to(touch - 0.2, { x: -193, y: -183, span: 37, pitch: 57, bearing: 14, py: 0.55 }, 1.2);
      s.halos.push([0.9, touch - 0.3, 'sam', '#FFB020']);
      s.says.push([1.0, 2.6, 'kai', 'Got you now!'], [2.3, touch - 0.2, 'sam', 'Uh oh…'], [touch + 2.0, touch + 3.4, 'sam', 'Oh, you got me!'], [touch + 3.45, C('qr') - 0.6, 'kai', 'Nice run!']);
      s.fx(touch, 1.6, { kind: 'tag', x: -193.3, y: -183.3, color: '#FFB020', text: 'TAG!' });
      s.at(touch, () => s.stage.sound('hit', touch));
      // On the phones
      const q = C('qr') - 0.45;
      s.at(q - 0.1, () => s.phones.forEach((p) => ((p.on = true), p.show())));
      s.backdrop.to(q, { a: 1 }, 0.35);
      kai.place.to(q, { y: 880 }, 0.55, back);
      sam.place.to(q + 0.1, { y: 880 }, 0.55, back);
      kai.place.to(C('qr') + 0.15, { x: 330, s: 1.36 }, 0.4);
      sam.place.to(C('qr') + 0.15, { x: 850, s: 1.06 }, 0.4);
      kai.tap(C('qr') + 0.85, '.dock-main button');
      kai.place.to(C('scan') - 0.1, { x: 215, s: 1.06 }, 0.45);
      sam.place.to(C('scan') - 0.1, { x: 740, s: 1.4 }, 0.45);
      sam.tap(C('scan') + 0.55, '.dock-main button');
      let hand: HTMLElement | null = null;
      s.during(C('scan') + 0.75, C('out') - 0.4, (t) => {
        const view = sam.find('.scan-view');
        if (!view) return;
        if (!hand) {
          const pic = cameraPicture(sam.doc, kai.find('.myqr svg')?.outerHTML ?? '', s.sim.code('kai'));
          view.insertBefore(pic, view.querySelector('.scan-frame'));
          hand = pic.querySelector('[data-hand]');
        }
        if (hand) hand.style.transform = `translate(calc(-50% + ${Math.sin(t * 2.1) * 4}px), calc(-50% + ${Math.cos(t * 1.7) * 3}px)) rotate(${-3 + Math.sin(t * 1.3)}deg)`;
      });
      sam.focus(C('scan') + 0.95, '.scan-view', 2.0, 0.6, 600, 800);
      sam.spot(C('scan') + 1.9, C('pin') - 0.5, '.scan-frame', { pad: 2, soft: true });
      // The PIN instead
      const pin = C('pin');
      sam.place.to(pin - 0.35, { x: 1500, y: 880, s: 1.3 }, 0.5);
      kai.focus(pin - 0.35, '.myqr-pin', 2.1, 0.55, 540, 860);
      kai.spot(pin + 0.25, pin + 1.75, '.myqr-pin b', { pad: 8 });
      kai.place.to(pin + 1.75, { x: -420, y: 880, s: 1.2 }, 0.5);
      s.at(pin + 1.75, () => {
        const r = sam.rect('.code-entry')!;
        sam.place.to(pin + 1.75, { s: 2.0, x: 540 - (r.x + r.w / 2 - 195) * 2, y: 820 - (r.y + r.h / 2 - 400) * 2 }, 0.5);
      });
      [...s.sim.code('kai')].forEach((d, i) => sam.tap(pin + 2.55 + i * 0.42, `.key|${d}`));
      // Out
      sam.whole(pin + 3.75, 0.6, { s: 1.75, y: 870 });
      sam.spot(C('out') + 0.1, C('watch') - 0.1, '.role-chip', { pad: 6 });
      sam.spot(C('watch') + 0.1, s.dur - 0.5, '.banner|Watching', { pad: 5 });
    },
  },
  // ------------------------------------------------------------------------------------------------ safe zones
  {
    id: 'safe',
    from: 322,
    sim: story(),
    async build(s) {
      const C = (n: string) => s.cue(n);
      const inside = C('in') - 0.35;
      s.play(-3, g('5:31') - inside - 3, 1);
      s.play(C('over') - 0.2, g('5:39'), 3.2);
      s.play(C('leave') - 0.45, g('5:51.5'), 1.4);
      const maya = await s.phone('maya');
      maya.place.to(-3, { x: 760, y: 2700, s: 1.3 }, 0);
      s.cam.to(-3, { x: -172, y: 152, span: 150, pitch: 56, bearing: 160, py: 0.5 }, 0);
      s.cam.to(0.7, { x: -195, y: 100, span: 135, bearing: 176 }, inside - 0.7, inOut);
      s.halos.push([0.9, inside - 0.4, 'maya', '#FFB020']);
      s.says.push([2.5, inside - 0.1, 'maya', 'Nearly there!'], [inside + 2.2, C('over') - 0.2, 'ava', 'Oh, come on!']);
      s.at(inside, () => s.stage.sound('good', inside));
      s.fx(inside, 1.1, { kind: 'power', x: -198, y: 94, color: '#22D69A', text: 'SAFE' });
      // The banner on Maya's phone
      maya.place.to(C('in') + 0.75, { x: 540, y: 1180, s: 1.72 }, 0.6, out);
      s.cam.to(C('in') + 0.7, { py: 0.2, span: 170 }, 0.7);
      maya.spot(C('in') + 1.7, C('over') + 0.2, '.banner.b-good', { pad: 4 });
      maya.spot(C('over') + 0.35, C('leave') - 0.4, '.banner b', { pad: 5 });
      maya.place.to(C('leave') - 0.5, { y: 2850 }, 0.5);
      s.cam.to(C('leave') - 0.5, { x: -178, y: 92, span: 160, py: 0.5, bearing: 150 }, 0.8);
      s.says.push([C('leave') + 0.05, C('lobby') - 0.3, 'maya', 'Bye!']);
      // How the host adds one
      const l = C('lobby');
      const back2 = lobby({ zone: ZONE, nogo: [NOGO] });
      const host = await s.phone('maya', { key: 'maya2', sim: back2, name: 'Maya’s lobby' });
      host.place.to(-3, { x: 1600, s: 1.58, r: 8 }, 0);
      s.at(l - 0.5, () => ((maya.on = false), (host.on = true), host.show()));
      s.at(-0.6, () => (host.on = false));
      host.scrollTo(-1.2, '.lobby-scroll', '.safe-meta', 0.1, 470);
      s.backdrop.to(l - 0.4, { a: 1 }, 0.35);
      host.place.to(l - 0.35, { x: 540, r: 0 }, 0.55, out);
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
      s.play(-3, g('7:00') - 4.1, 1);
      s.play(C('stand') - 0.45, g('7:30') - (got - C('stand') + 0.45) * 3.4, 3.4);
      s.play(got + 0.3, g('7:31.2'), 1);
      s.backdrop.to(-3, { a: 1 }, 0);
      const leo = await s.phone('leo', { dpr: 2.4 });
      const star = leo.ground(at(...SPOT.drop), 56);
      leo.place.to(-3, { s: 1.9, y: 850 }, 0);
      leo.focus(1.5, star, 2.3, 1.0, 540, 820);
      leo.spot(1.75, C('stand') - 0.55, star, { pad: 4, round: 40 });
      // Run and stand on it
      const run = C('stand') - 0.45;
      leo.place.to(run - 0.05, { y: 2850, s: 1.58, x: 540 }, 0.45);
      s.backdrop.to(run - 0.05, { a: 0 }, 0.35);
      s.at(run - 0.1, () => s.cam.to(run - 0.1, { x: -38, y: 14, span: 190, pitch: 54, bearing: -22, py: 0.5 }, 0).to(run, { x: -2, y: 27, span: 96, bearing: 6 }, got - run));
      s.at(got, () => (s.stage.sound('win2', got), void 0));
      s.fx(got, 1.5, { kind: 'power', x: 0, y: 27, color: '#FFB020', text: 'GHOST!' });
      // Use it
      const gh = C('ghost');
      leo.place.to(gh - 0.55, { y: 884 }, 0.6, out);
      s.backdrop.to(gh - 0.5, { a: 1 }, 0.4);
      leo.focus(gh + 0.1, '.dock', 2.1, 0.6, 540, 1240);
      leo.tap(gh + 0.85, '.xchip.power');
      leo.tap(gh + 1.95, '.power-row button');
      leo.whole(gh + 2.1, 0.5, { s: 1.9, y: 1010 });
      leo.spot(gh + 2.5, C('decoy') - 0.35, '.banner|Ghost', { pad: 4 });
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
      eyes.spot(C('radar') + 1.5, scan - 0.35, both, { pad: 4, round: 26 });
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
      card('scan', C('scan') + 0.6, sonar);
      use(C('scan') + 1.75, 'kai', 'scan');
      // Sonar: how close the nearest one is
      card('sonar', C('sonar') + 0.15, end, 'How far away the nearest runner is');
      use(C('sonar') + 0.6, 'kai', 'sonar');
      hunter.spot(C('sonar') + 1.05, end - 0.1, '.banner|Sonar', { pad: 5 });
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
      host.tap(end + 3.1, '.toggle|Quest drops');
      host.spot(end + 3.5, s.dur - 0.45, '.toggle|Quest drops', { pad: 6 });
    },
  },
  // ------------------------------------------------------------------------------------------------ the zone
  {
    id: 'zone',
    from: 655,
    sim: story('zara-tag'),
    async build(s) {
      const C = (n: string) => s.cue(n);
      const shrink = C('shrink') + 0.1;
      const live = C('live') + 0.65;
      s.play(-3, g('11:00') - 4.5, 1);
      s.play(C('dash') + 1.2, g('11:09'), (g('11:58.5') - g('11:09')) / (shrink - C('dash') - 2.7));
      s.play(shrink - 1.5, g('11:58.5'), 1);
      s.play(shrink + 0.6, g('12:00.6'), (g('12:29') - g('12:00.6')) / (live - shrink - 0.8));
      s.play(live - 0.2, g('12:29.8'), 1);
      const back1 = C('back') + 0.15;
      s.play(C('two') - 0.3, g('12:35'), (g('12:52') - g('12:35')) / (back1 - C('two') + 0.1));
      const hit = C('caught') + 0.75;
      s.play(back1, g('12:52.6'), (g('13:20') - g('12:52.6')) / (hit - back1));
      s.play(hit, g('13:20'), 0.5);
      const zara = await s.phone('zara');
      const ava = await s.phone('ava', { dpr: 2.4 });
      ava.place.to(-3, { x: 1600, r: 8 }, 0);
      s.backdrop.to(-3, { a: 1 }, 0);
      zara.place.to(-3, { s: 1.75, y: 870 }, 0);
      zara.focus(1.7, '.toast', 2.1, 0.7, 540, 560);
      // The new edge
      const dash = C('dash') - 0.45;
      zara.place.to(dash, { y: 2850, s: 1.58, x: 540 }, 0.45);
      s.backdrop.to(dash, { a: 0 }, 0.35);
      s.at(-1, () => s.cam.to(-1, { x: -60, y: 0, span: 760, pitch: 40, bearing: -8, py: 0.46 }, 0));
      s.cam.to(dash, { x: -120, y: 0, span: 640, bearing: 0 }, 2.4);
      s.label(C('dash') + 0.7, shrink - 1.0, 'New edge', { y: 1330, color: '#FFB020', size: 46 });
      s.cam.to(shrink - 1.2, { x: -300, y: 0, span: 240, pitch: 52, bearing: 14 }, 1.3);
      s.halos.push([shrink + 0.2, live, 'zara', '#FF5468']);
      s.says.push([shrink + 0.35, live - 0.3, 'zara', 'Oh no!']);
      // What the taggers see
      ava.place.to(live - 0.35, { x: 540, y: 850, s: 1.9, r: 0 }, 0.5, out);
      s.backdrop.to(live - 0.35, { a: 1 }, 0.35);
      const pin = () => {
        const r = ava.ground(at(...s.sim.where('zara')), 0)();
        return r && { x: r.x - 24, y: r.y - 52, w: 48, h: 56 };
      };
      ava.spot(live + 0.6, C('two') - 0.45, pin, { pad: 8, round: 24 });
      ava.place.to(C('two') - 0.4, { x: 1600, r: 8 }, 0.45);
      zara.place.to(C('two') - 0.4, { y: 1010, s: 1.9 }, 0.5, out);
      zara.spot(C('two') + 0.25, C('back') - 0.4, '.banner.b-urgent', { pad: 4 });
      // Back in, and caught
      const w = C('back') - 0.4;
      zara.place.to(w, { y: 2850 }, 0.45);
      s.backdrop.to(w, { a: 0 }, 0.35);
      s.at(w - 0.05, () => s.cam.to(w - 0.05, { x: -315, y: -10, span: 200, pitch: 52, bearing: 20 }, 0).to(w, { x: -240, y: -52, span: 120, bearing: 40, pitch: 57 }, hit - w));
      s.says.push([back1, back1 + 0.9, 'zara', 'Phew!'], [hit + 0.55, s.dur - 0.45, 'ava', 'Gotcha!']);
      s.at(hit, () => s.sim.send('zara', { t: 'scanTag', code: s.sim.code('ava'), qr: true }));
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
      const ava = await s.phone('ava');
      ava.tap(C('radio') + 0.75, '.dock-btn');
      ava.whole(C('all') - 0.5, 0.6, { s: 1.95, y: 870 });
      ava.spot(C('all') + 0.05, C('team') - 0.05, '.radio-tabs button|Everyone', { pad: 3 });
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
      ava.focus(C('call') + 0.85, '.call-panel', 2.35, 0.7, 540, 800);
    },
  },
  // ------------------------------------------------------------------------------------------------ the end
  {
    id: 'final',
    from: 1616,
    sim: story(),
    async build(s) {
      const C = (n: string) => s.cue(n);
      const time = C('time') + 0.15;
      const caught = C('got') + 0.3;
      s.play(-3, g('27:00') - 4.2, 1);
      s.play(2.1, g('27:01'), (g('30:00.4') - g('27:01')) / (C('leo') - 0.15 - 2.1));
      s.play(C('leo') - 0.15, g('30:02'), (g('30:21') - g('30:02')) / (caught - C('leo') + 0.15));
      s.play(caught, g('30:21'), 0.8);
      s.play(C('maya') - 0.4, g('30:58'), 1);
      const run = C('chase') + 0.1;
      const cut = run + 2.4;
      s.play(run, g('31:00'), 15 / (cut - run));
      s.play(cut, g('31:46'), (g('32:00.05') - g('31:46')) / (time - cut));
      s.play(C('rematch') + 0.75, 0, 1);
      const maya = await s.phone('maya');
      s.at(-1.6, () => maya.walked(3, 1613));
      maya.place.to(-3, { y: 2850 }, 0);
      s.cam.to(-3, { x: -60, y: 0, span: 560, pitch: 46, bearing: -16, py: 0.47 }, 0).to(0.5, { span: 330, bearing: 6 }, C('leo') - 0.8);
      s.cam.to(C('leo') - 0.3, { x: -84, y: 74, span: 165, pitch: 55, bearing: 20 }, 1.1);
      s.cam.to(caught - 0.4, { x: -104, y: 68, span: 105 }, 0.7);
      s.at(C('maya') - 0.42, () => s.cam.to(C('maya') - 0.42, { x: -78, y: -6, span: 190, pitch: 56, bearing: -30 }, 0).to(C('maya') - 0.4, { x: -76, y: -14, span: 120, bearing: -12 }, run - C('maya') + 0.4, linear));
      s.halos.push([C('leo') + 0.2, caught - 0.4, 'leo', '#FFB020'], [C('maya') + 0.1, run, 'maya', '#19D3FF']);
      s.says.push([C('maya') + 0.75, run - 0.1, 'maya', 'Just me left…'], [run + 0.6, cut - 0.2, 'kai', 'There!']);
      s.cam.to(run, { x: -58, y: -44, span: 170, bearing: 10 }, cut - run, linear);
      s.at(cut - 0.01, () => s.cam.to(cut - 0.01, { x: 34, y: -34, span: 112, pitch: 60, bearing: -52 }, 0).to(cut, { x: 14, y: 10, bearing: -30, span: 96 }, time - cut, linear));
      const c = s.label(C('chase') - 0.2, time + 0.3, '', { y: 300, kind: 'sub', html: true });
      c.className = 'label clock';
      s.during(C('chase') - 0.3, time + 0.4, () => (c.innerHTML = clock(1920 - s.sim.g)));
      for (let k = 10; k > 0; k--) {
        const t = time - (k / 14.05) * (time - cut);
        s.at(t, () => s.stage.sound('tick', t));
      }
      s.label(time + 0.15, C('over') - 0.45, 'Runners win!', { y: 460, kind: 'big', size: 104 });
      s.confetti = time + 0.1;
      s.at(time + 0.1, () => s.stage.sound('win', time + 0.1));
      s.says.push([time + 0.5, C('over') - 0.5, 'maya', 'YES!']);
      // On the phone
      const o = C('over') - 0.45;
      s.backdrop.to(o, { a: 1 }, 0.35);
      maya.place.to(o, { y: 884 }, 0.55, out);
      const scroll = 'page';
      s.at(C('rematch'), () => s.sim.drawTagger('maya'));
      maya.scrollTo(C('awards') - 0.35, scroll, '.awards', 0.6, 120);
      maya.focus(C('awards') + 0.05, '.awards', 2.0, 0.6, 540, 800);
      maya.whole(C('replay') - 0.45, 0.5);
      maya.scrollTo(C('replay') - 0.4, scroll, '.over-actions', 0.5, 300);
      maya.tap(C('replay') + 0.35, 'button|Watch the replay');
      maya.whole(C('replay') + 0.5, 0.5, { s: 1.8, y: 862 });
      // Drag the time bar, so the whole game's routes draw themselves.
      const bar = '.replay-scrub';
      maya.slide(C('replay') + 0.95, 1.45, bar, 0.04, 0.97, (k) => {
        const e = maya.find(bar) as HTMLInputElement | null;
        if (!e) return;
        Object.getOwnPropertyDescriptor(maya.win.HTMLInputElement.prototype, 'value')!.set!.call(e, String(Math.round(k * Number(e.max))));
        e.dispatchEvent(new maya.win.Event('input', { bubbles: true }));
      });
      maya.tap(C('rematch') - 0.12, 'button[aria-label="Close replay"]');
      maya.focus(C('rematch') + 0.05, 'button|Rematch now', 2.1, 0.4, 540, 820);
      maya.tap(C('rematch') + 0.75, 'button|Rematch now');
      maya.whole(C('rematch') + 0.85, 0.5, { s: 1.75, y: 870 });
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
      s.play(inf, 0.5, 1);
      s.shade.to(-3, { a: 1 }, 0);
      s.backdrop.to(-3, { a: 1 }, 0).to(inf, { a: 0 }, 0.35);
      s.label(0.85, inf + 0.05, 'Infection', { x: 540, y: 560, kind: 'big', color: '#2ED47A' });
      s.label(1.15, inf + 0.05, 'Surge', { x: 540, y: 740, kind: 'big', color: '#FFB020' });
      s.label(1.45, inf + 0.05, 'Undercover', { x: 540, y: 920, kind: 'big', color: '#FF4F7B' });
      // Infection: every tag adds a tagger
      s.tagWords = true;
      s.stage.tagText = 'INFECTED!';
      s.cam.to(-3, { x: -60, y: 0, span: 210, pitch: 52, bearing: -16, py: 0.5 }, 0).to(inf, { span: 165, bearing: 8 }, sur - inf, linear);
      s.label(C('inf') - 0.2, sur - 0.1, 'Infection', { y: 290, kind: 'mode', color: '#2ED47A' });
      // Surge: the zone jumps
      const surge = new Sim(surgeGame());
      surge.joinAll();
      begin(surge);
      const jump = C('surge') + 1.35;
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
      const spy = await s.phone(agent, { key: 'spy', sim: secret, roleSeen: false, name: false });
      const voter = await s.phone(crew, { key: 'voter', sim: secret, name: false });
      spy.place.to(-3, { x: 1600, r: 8 }, 0);
      voter.place.to(-3, { x: 1600, r: 8 }, 0);
      spy.on = voter.on = false;
      s.at(und - 0.1, () => ((spy.on = true), (voter.on = true)));
      s.backdrop.to(und, { a: 1 }, 0.35);
      spy.place.to(und, { x: 540, y: 950, s: 1.5, r: 0 }, 0.55, out);
      s.label(C('und') - 0.2, s.dur - 0.4, 'Undercover', { y: 250, kind: 'mode', color: '#FF7D9D' });
      // Quests on the map, then the huddle and the vote
      spy.place.to(C('quest') - 0.5, { x: -640, r: -8 }, 0.45);
      voter.place.to(C('quest') - 0.5, { x: 540, y: 950, s: 1.5, r: 0 }, 0.5, out);
      s.at(C('vote') - 0.15, () => {
        secret.send(crew, { t: 'huddle' });
        voter.show();
      });
      const names: Record<string, string> = { maya: 'Maya', leo: 'Leo', zara: 'Zara', sam: 'Sam', kai: 'Kai', ava: 'Ava' };
      voter.tap(C('vote') + 1.05, `.vote|${names[agent]}`);
      s.at(C('vote') + 1.75, () => {
        for (const p of secret.room.players()) if (p.id !== crew) secret.send(p.id as Pid, { t: 'vote', target: p.id === agent ? crew : agent } as any);
        secret.advance(1000);
        voter.show();
        s.stage.sound('win2', C('vote') + 1.75);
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
      const zara = await s.phone('zara');
      zara.place.to(-3, { y: 2850 }, 0);
      s.at(-1.5, () => (zara.on = false));
      s.shade.to(-3, { a: 0.35 }, 0);
      s.names = false;
      s.hide = new Set(['maya', 'leo', 'zara', 'sam', 'kai', 'ava']);
      s.cam.to(-3, { x: 60, y: -330, span: 330, pitch: 55, bearing: -24, py: 0.5 }, 0).to(0, { x: 170, y: -300, bearing: -10 }, C('sos'), linear);
      s.label(C('road') + 0.05, C('sos') - 0.35, note('warn', 'Watch the roads', 'Never chase anyone into traffic.'), { y: 620, html: true, kind: 'sub' });
      s.label(C('private') + 0.05, C('sos') - 0.35, note('nogo', 'Public places only', 'Stay off private land.', '#FF7D9D'), { y: 830, html: true, kind: 'sub' });
      for (const n of ['road', 'private']) s.at(C(n) + 0.05, () => s.stage.sound('pop', C(n) + 0.05));
      // SOS
      const so = C('sos') - 0.35;
      s.at(so - 0.1, () => ((zara.on = true), zara.show()));
      s.backdrop.to(so, { a: 1 }, 0.35);
      zara.place.to(so, { y: 884, s: 1.58 }, 0.5, out);
      zara.spot(C('sos') + 0.6, C('sos') + 1.35, '.fab-sos', { pad: 5, round: 30 });
      zara.tap(C('sos') + 1.5, '.fab-sos');
      zara.focus(C('where') - 0.1, '.where', 2.05, 0.6, 540, 830);
      zara.spot(C('where') + 0.4, C('where') + 1.25, '.where', { pad: 4 });
      zara.spot(C('where') + 1.3, C('pause') - 0.1, '.help-sheet .row', { pad: 5 });
      zara.focus(C('pause') - 0.1, '.btn-hold', 2.05, 0.4, 540, 830);
      zara.tap(C('pause') + 0.15, '.btn-hold', { hold: 1.4 });
      zara.tap(C('pause') + 1.75, '.sheet button[aria-label="Close"]', { quiet: true });
      zara.whole(C('pause') + 1.6, 0.5, { s: 1.75, y: 870 });
      // Screen on
      s.at(C('screen') + 0.1, () => s.sim.send('zara', { t: 'help', on: false }));
      zara.tap(C('screen') + 0.5, '.dock-btn[aria-label="Menu"]');
      zara.spot(C('screen') + 0.8, C('screen') + 1.4, '.menu-item|Pocket mode', { pad: 3 });
      zara.tap(C('screen') + 1.5, '.menu-item|Pocket mode');
      s.label(C('screen') + 1.75, C('android') + 0.2, 'Pocket mode: dark, but still on', { y: 1380, color: '#8FE3FF', size: 40 });
      s.label(C('android') + 0.15, s.dur - 0.45, note('check', 'Android app', 'Works with the screen off.', '#2ED47A'), { y: 440, html: true, kind: 'sub' });
      s.at(C('android') + 0.15, () => s.stage.sound('pop', C('android') + 0.15));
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
      s.shade.to(-3, { a: 0 }, 0);
      s.deep = 830;
      s.backdrop.to(-3, { a: 0.86 }, 0);
      s.cam.to(-3, { ...HOME, span: 112, pitch: 57, bearing: 9, py: 0.665 }, 0).to(-3, { bearing: -9, span: 96 }, s.dur + 3, linear);
      s.says.push([1.0, 2.3, 'kai', 'Again?'], [2.35, 4.0, 'maya', 'My turn to tag!']);
      s.label(1.0, s.dur + 9, logo(880), { y: 440, kind: 'big', html: true });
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
    sim: () => ({
      seed: SEED,
      settings: { zone: ZONE },
      // Three on each side: the app puts its play button in the middle.
      pos: (id) => ({ maya: [-18.5, 5], zara: [-10.5, -5], sam: [-21.5, -9], leo: [18.5, 5], kai: [10.5, -5], ava: [21.5, -9] })[id].map((v, i) => v + HOME_SPOT[i]) as [number, number],
    }),
    build(s) {
      s.sim.joinAll();
      s.title = s.ends = false;
      s.bare = true;
      s.names = false;
      s.shade.to(-3, { a: 0 }, 0);
      s.deep = 540;
      s.backdrop.to(-3, { a: 0.86 }, 0);
      s.cam.to(-3, { x: HOME_SPOT[0], y: HOME_SPOT[1], span: 58, pitch: 52, bearing: -12, py: 0.53 }, 0);
      s.label(-3, 9, logo(900), { y: 420, kind: 'big', html: true });
      s.label(-3, 9, 'How to play', { y: 1610, kind: 'big', size: 124 });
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
