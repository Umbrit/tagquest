// What the promo videos show of the app. Every screen is the real app, and every ping, tag and shrink is the engine's.
import { at, mmss as g, RULES_FOR_STORY, STORY } from '../howto-video/sim';
import type { Settings } from '../../src/engine/types';
import type { Shot } from './rig';

const SEED = 12; // the app draws Kai and Ava as the taggers
const story = (...skip: string[]) => ({ seed: SEED, settings: { ...RULES_FOR_STORY, nogo: [], safe: [], drops: false } as Partial<Settings>, beats: STORY.filter((b) => !/drop|ghost/.test(b.id)), skip });

export const SHOTS: Shot[] = [
  {
    // Everyone turns up in the host's lobby.
    id: 'lobby',
    pid: 'maya',
    dur: 5,
    from: null,
    sim: { seed: 5, settings: { zone: { kind: 'circle', c: at(-20, -60), r: 400 } } },
    act(r) {
      (['kai', 'ava', 'leo', 'zara', 'sam'] as const).forEach((id, i) => r.at(0.7 + i * 0.42, () => r.sim.join(id)));
      r.scrollTo(1.2, '.lobby-scroll', '.player-list', 1.0, 250);
    },
  },
  {
    // A friend types the code.
    id: 'join',
    pid: 'kai',
    dur: 3.4,
    from: null,
    outside: true,
    sim: { seed: 5, settings: { zone: { kind: 'circle', c: at(-20, -60), r: 400 } } },
    act(r) {
      r.type(0.35, '.code-input', 'K7Q2MX', 0.17);
      r.tap(1.75, '.join-box button');
      r.at(2.0, () => (r.sim.join('kai'), r.letIn()));
    },
  },
  { id: 'reveal-tagger', pid: 'kai', dur: 3, from: 0.3, rate: 0.2, reveal: true, sim: story() },
  { id: 'reveal-runner', pid: 'maya', dur: 3, from: 0.3, rate: 0.2, reveal: true, sim: story() },
  // The head start, on a runner's phone.
  { id: 'headstart', pid: 'leo', dur: 4, from: 6, rate: 1, sim: story() },
  // The first ping, on a tagger's phone.
  { id: 'ping', pid: 'kai', dur: 6, from: g('2:00') - 3, rate: 1, sim: story() },
  // The same moment on a runner's phone.
  { id: 'pinged', pid: 'leo', dur: 5, from: g('2:00') - 2, rate: 1, sim: story() },
  // The zone closes in.
  { id: 'shrink', pid: 'maya', dur: 5, from: g('11:56'), rate: 2, sim: story() },
  {
    id: 'qr',
    pid: 'kai',
    dur: 4,
    from: g('4:10'),
    rate: 1,
    sim: story(),
    act(r) {
      r.tap(0.8, 'button|Show tag QR');
    },
  },
  { id: 'caught', pid: 'sam', dur: 5, from: g('4:13') - 1.5, rate: 1, sim: story() },
  // The last seconds of a runner who was never caught.
  {
    id: 'win',
    pid: 'maya',
    dur: 7,
    from: g('32:00') - 3.5,
    rate: 1,
    sim: story(),
    act(r) {
      r.at(-1.5, () => r.walked(0, g('32:00') - 6));
    },
  },
];
