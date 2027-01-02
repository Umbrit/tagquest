import { describe, expect, it } from 'vitest';
import { GameRoom } from '../../src/engine/room';

const T0 = Date.UTC(2026, 11, 23, 18, 0, 0);
const who = (name: string) => ({ name, emoji: 'fox', color: '#16C47F' });
const KEY = 'B'.repeat(88);

function room() {
  const r = new GameRoom({ code: 'TESTQ7', hostId: 'host', host: who('Host'), now: T0, seed: 1 });
  r.join('ben', who('Ben'), T0);
  r.join('dee', who('Dee'), T0, { fpub: KEY });
  return r;
}

describe('joining after a removal', () => {
  it('lets new phones straight in until somebody is removed', () => {
    expect(room().join('new', who('Eve'), T0).ok).toBe(true);
  });

  it('makes a removed player with a fresh id wait for the host, who alone sees them', () => {
    const r = room();
    r.apply('host', { t: 'kick', pid: 'dee' }, T0);
    expect(r.join('dee-2', who('Sneaky'), T0).error).toBe('wait');
    expect(r.join('dee-2', who('Sneaky'), T0 + 4000).error).toBe('wait');
    expect(r.player('dee-2')).toBeUndefined();
    expect(r.viewFor('host', T0).knocks).toEqual([{ id: 'dee-2', name: 'Sneaky', emoji: 'fox', color: '#16C47F' }]);
    expect(r.viewFor('ben', T0).knocks).toBeUndefined();
    expect(r.apply('ben', { t: 'admit', pid: 'dee-2', ok: true }, T0).ok).toBe(false);
    expect(r.apply('host', { t: 'admit', pid: 'dee-2', ok: false }, T0).ok).toBe(true);
    expect(r.join('dee-2', who('Sneaky'), T0)).toMatchObject({ error: 'removed', msg: "The host didn't let you in." });
    expect(r.viewFor('host', T0).knocks).toBeUndefined();
  });

  it('seats someone the host lets in, and players already in just reconnect', () => {
    const r = room();
    r.apply('host', { t: 'kick', pid: 'dee' }, T0);
    r.join('eve', who('Eve'), T0);
    r.apply('host', { t: 'admit', pid: 'eve', ok: true }, T0);
    expect(r.join('eve', who('Eve'), T0).ok).toBe(true);
    expect(r.join('ben', who('Ben'), T0).ok).toBe(true);
    // Survives the host's phone reloading.
    const back = GameRoom.restore(JSON.parse(JSON.stringify(r.toJSON())));
    expect(back.join('eve', who('Eve'), T0).ok).toBe(true);
    expect(back.join('zed', who('Zed'), T0).error).toBe('wait');
  });

  it("refuses a removed player's friend key on a new id without asking the host", () => {
    const r = room();
    r.apply('host', { t: 'kick', pid: 'dee' }, T0);
    expect(r.join('dee-3', who('Dee'), T0, { fpub: KEY }).error).toBe('removed');
    expect(r.viewFor('host', T0).knocks).toBeUndefined();
  });

  it('forgets phones that stop asking, but not because the host slept, and caps the queue', () => {
    const r = room();
    r.apply('host', { t: 'kick', pid: 'dee' }, T0);
    r.tick(T0);
    r.join('eve', who('Eve'), T0);
    r.tick(T0 + 120_000);
    expect(r.s.knocks).toHaveLength(1);
    for (let t = T0 + 121_000; t < T0 + 170_000; t += 1000) r.tick(t);
    expect(r.s.knocks).toHaveLength(0);
    for (let i = 0; i < 12; i++) r.join('x' + i, who('X' + i), T0 + 170_000);
    expect(r.s.knocks).toHaveLength(10);
    expect(r.join('x11', who('X11'), T0 + 170_000).error).toBe('busy');
  });
});
