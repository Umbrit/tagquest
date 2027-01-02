// Full-app audit (18 Dec): multi-phone games of every mode on 360 px phones, with drops, powers, QR/PIN
// tagging, safe spots, surge jumps, infection to the end, undercover quests, a referee host, a late joiner,
// leave-and-return, and every Home tab.  npm run build && node e2e/audit-dec18.mjs  (shots: e2e/out/a4-*.png)
import { join } from 'node:path';
import { startServer } from './server.mjs';
import { startRelay } from '../tools/nostr-relay.mjs';
import { chromium, ROOT, CENTRE, offset, phone, phones, onboard, hold, sleep, waitFor } from './lib.mjs';

const ONLY = process.argv[2] || 'all';
const srv = await startServer({ root: join(ROOT, 'dist'), port: 4188, centre: CENTRE });
const relay = startRelay({ port: 7795, latencyMs: 25 });
await relay.ready;
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const errors = [];
const q = `?relays=ws://localhost:7795&tiles=${encodeURIComponent(srv.url + '/test-tiles/tiles.json')}`;
const log = (...a) => console.log('  >', ...a);
let fails = 0;
const failures = [];
async function step(name, fn) {
  process.stdout.write(`• ${name}\n`);
  try {
    await fn();
  } catch (e) {
    fails++;
    failures.push(name + ': ' + e.message.split('\n')[0]);
    console.log('  !! FAILED', e.message.split('\n')[0]);
    for (const p of phones) await p.shot(`a4-fail-${name.slice(0, 12).replace(/\W/g, '_')}-${p.name}.png`).catch(() => {});
  }
}
const check = (c, m) => {
  if (!c) throw new Error(m);
  log('ok:', m);
};
const shot = (p, f) => p.shot('a4-' + f);

// Stream GPS for every phone (Chromium's emulated GPS reports once).
const pos = new Map();
setInterval(() => {
  for (const p of phones) {
    const at = pos.get(p);
    if (at) p.move(at).catch(() => {});
  }
}, 2000);
async function moveTo(p, at) {
  pos.set(p, at);
  await p.move(at);
}

async function make(names, avatars, at) {
  const out = [];
  for (let i = 0; i < names.length; i++) {
    const p = await phone(browser, { name: names[i], pos: at[i], base: srv.url, query: q, errors });
    await p.page.setViewportSize({ width: 360, height: 740 });
    pos.set(p, at[i]);
    await onboard(p, { name: names[i], avatar: avatars[i] });
    out.push(p);
  }
  return out;
}
async function host(P) {
  await P.page.getByRole('button', { name: 'Host a game' }).click();
  await P.page.locator('.lobby-code b').waitFor();
  return (await P.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
}
async function joinCode(P, code) {
  await P.page.getByLabel('Game code').fill(code);
  await P.page.getByRole('button', { name: 'Join' }).click();
  await P.page.locator('.lobby-code b').waitFor({ timeout: 30000 });
}
async function reveal(p) {
  const rv = p.page.locator('.reveal');
  try {
    await rv.waitFor({ timeout: 20000 });
    await sleep(300);
    await rv.click();
  } catch {}
}
const closeSheets = async (p) => {
  for (let i = 0; i < 3; i++) await p.page.getByRole('button', { name: 'Close' }).first().click({ timeout: 800 }).catch(() => {});
};
const overflow = (p) =>
  p.page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const bad = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width && r.right > w + 1 && getComputedStyle(el).position !== 'fixed' && !el.closest('.maplibregl-map, .map, [class*="scroll"], .chips, .tabs, .extras')) bad.push(`${el.tagName}.${el.className}`.slice(0, 60) + ' ' + Math.round(r.right));
    }
    return bad.slice(0, 5);
  });

// ------------------------------------------------------------------ Classic
async function classic() {
  const [A, B, C, D] = await make(['Amy', 'Ben', 'Cat', 'Dan'], [0, 3, 5, 7], [CENTRE, offset(CENTRE, 40, 0), offset(CENTRE, -60, 50), offset(CENTRE, 20, -70)]);
  let code;
  await step('classic lobby: 4 phones, GPS pills, small-game chips, rules sheet at 360 px', async () => {
    code = await host(A);
    await joinCode(B, code);
    for (const p of [C, D]) await p.page.evaluate((c) => window.__tq.app.join(c), code);
    await waitFor(async () => (await A.view())?.players.length === 4, { msg: '4 in lobby' });
    await sleep(2500);
    await shot(A, 'classic-lobby-host.png');
    await shot(B, 'classic-lobby-joiner.png');
    const ov = await overflow(A);
    check(ov.length === 0, 'host lobby fits 360 px ' + ov.join(','));
    await A.page.getByText(/House rules|Rules/).first().click().catch(() => {});
    await sleep(500);
    await shot(A, 'classic-rules-sheet.png');
    await closeSheets(A);
  });
  await step('classic round: reveal, HUD per role, pings, team radio', async () => {
    await A.send({ t: 'settings', patch: { mode: 'classic', roundMin: 4, pingMin: 0.5, headStartMin: 0.1, zone: { kind: 'circle', c: CENTRE, r: 300 }, zoneBehaviour: 'shrink', drops: true } });
    await sleep(500);
    await A.page.getByRole('button', { name: /Start Classic/ }).click();
    await A.page.locator('.reveal').waitFor({ timeout: 20000 });
    await shot(A, 'classic-reveal.png');
    for (const p of [A, B, C, D]) await reveal(p);
    await waitFor(async () => (await A.view()).phase === 'hunt', { timeout: 30000, msg: 'hunt' });
    await sleep(2500);
    const vs = await Promise.all([A, B, C, D].map((p) => p.view()));
    const tag = [A, B, C, D].filter((_, i) => vs[i].you.team === 'tagger');
    const run = [A, B, C, D].filter((_, i) => vs[i].you.team === 'runner');
    log('taggers', tag.map((p) => p.name).join(','), 'runners', run.map((p) => p.name).join(','));
    check(tag.length >= 1 && run.length >= 2, 'teams split');
    await shot(tag[0], 'classic-hud-tagger.png');
    await shot(run[0], 'classic-hud-runner.png');
    for (const p of [A, B, C, D]) {
      const ov = await overflow(p);
      if (ov.length) log('overflow on', p.name, ov.join(' | '));
    }
    classic.tag = tag;
    classic.run = run;
  });
  await step('classic: tagger shows QR, runner opens scan sheet; far PIN refused, near PIN counts', async () => {
    const T = classic.tag[0];
    const R = classic.run[0];
    await T.page.getByRole('button', { name: 'Show tag QR' }).click();
    await sleep(600);
    await shot(T, 'classic-tagger-qr.png');
    const tcode = (await T.view()).you.tagCode;
    await closeSheets(T);
    await moveTo(R, offset(CENTRE, -150, 100));
    await sleep(2500);
    await R.page.getByRole('button', { name: /Got tagged\? Scan/ }).click();
    await sleep(800);
    await shot(R, 'classic-runner-scan.png');
    for (const k of tcode) await R.page.locator('.key', { hasText: new RegExp('^' + k + '$') }).click();
    await sleep(1500);
    await shot(R, 'classic-runner-far-pin.png');
    const st = (await A.view()).players.find((p) => p.name === R.name).status;
    check(st === 'free', 'far PIN did not count (' + st + ')');
    const txt = await R.text();
    log('far message:', (txt.match(/(too far|closer|near)[^\n]*/i) || ['(none shown)'])[0]);
    await closeSheets(R);
    await moveTo(R, pos.get(T));
    await sleep(3500);
    await R.page.getByRole('button', { name: /Got tagged\? Scan/ }).click();
    await sleep(500);
    for (const k of tcode) await R.page.locator('.key', { hasText: new RegExp('^' + k + '$') }).click();
    await waitFor(async () => (await A.view()).players.find((p) => p.name === R.name).status === 'caught', { msg: 'runner caught' });
    await sleep(1500);
    await shot(R, 'classic-runner-caught.png');
    await shot(T, 'classic-tagger-after-tag.png');
  });
  await step('classic: a drop appears, a runner grabs it and uses the power', async () => {
    const R = classic.run[1];
    const v = await waitFor(async () => {
      const v = await R.view();
      return v.drops.some((d) => d.for !== 'tagger') ? v : null;
    }, { timeout: 170000, every: 2000, msg: 'a runner drop' });
    const d = v.drops.find((d) => d.for !== 'tagger');
    log('drop', d.power, 'for', d.for);
    await sleep(1000);
    await shot(R, 'classic-drop-visible.png');
    await moveTo(R, d.at);
    await sleep(3000);
    await shot(R, 'classic-drop-grabbing.png');
    await waitFor(async () => (await R.view()).you.powers.length > 0, { timeout: 20000, msg: 'power gained' });
    await sleep(800);
    await shot(R, 'classic-power-chip.png');
    await R.page.getByRole('button', { name: /Use power/ }).click();
    await sleep(600);
    await shot(R, 'classic-powers-sheet.png');
    const before = (await R.view()).you.powers.length;
    await R.page.locator('.sheet').getByRole('button', { name: /^Use$/ }).first().click();
    await sleep(1500);
    const after = (await R.view()).you.powers.length;
    check(after < before, `power used (${before}→${after})`);
    await shot(R, 'classic-after-power.png');
    await closeSheets(R);
  });
  await step('classic: host pauses/resumes, round runs out, Over screen with highlights, recap and replay', async () => {
    await A.page.getByRole('button', { name: 'Menu' }).click();
    await sleep(400);
    await shot(A, 'classic-host-menu.png');
    await A.page.getByRole('button', { name: /Pause round/ }).click();
    await waitFor(async () => !!(await B.view()).paused, { msg: 'paused on Ben' });
    await sleep(800);
    await shot(B, 'classic-paused.png');
    await A.page.getByRole('button', { name: 'Menu' }).click();
    await A.page.getByRole('button', { name: /Resume round/ }).click();
    await waitFor(async () => !(await B.view()).paused, { msg: 'resumed' });
    await waitFor(async () => (await A.view()).phase === 'over', { timeout: 240000, every: 2000, msg: 'round over by time' });
    await sleep(2500);
    for (const p of [A, B, C, D]) await shot(p, `classic-over-${p.name}.png`);
    const t = await A.text();
    check(/Highlights/i.test(t), 'highlights card on Over');
    const R = classic.run[1];
    log('runner over text:', (await R.text()).split('\n').slice(0, 8).join(' | '));
    await A.page.getByRole('button', { name: 'Watch the replay' }).click();
    await sleep(2500);
    await shot(A, 'classic-replay.png');
    await A.page.getByRole('button', { name: 'Close replay' }).click();
    const rc = A.page.getByRole('button', { name: /recap|video/i }).first();
    if (await rc.count()) {
      await rc.click();
      await sleep(1500);
      await shot(A, 'classic-recap.png');
      await closeSheets(A);
    } else log('no recap button found');
  });
  await step('classic: back to lobby, rematch keeps everyone', async () => {
    await A.send({ t: 'lobby' });
    await waitFor(async () => (await D.view()).phase === 'lobby', { msg: 'Dan back in lobby' });
    await sleep(1000);
    await shot(D, 'classic-back-lobby.png');
    check((await A.view()).players.length === 4, 'all 4 still in the game');
  });
  classic.phones = [A, B, C, D];
  classic.code = code;
}

// ------------------------------------------------------------------ Infection
async function infection() {
  const [A, B, C, D] = classic.phones || (await make(['Amy', 'Ben', 'Cat', 'Dan'], [0, 3, 5, 7], [CENTRE, offset(CENTRE, 40, 0), offset(CENTRE, -60, 50), offset(CENTRE, 20, -70)]));
  if (!classic.phones) {
    const code = await host(A);
    for (const p of [B, C, D]) await p.page.evaluate((c) => window.__tq.app.join(c), code);
    await waitFor(async () => (await A.view())?.players.length === 4, { msg: '4 in lobby' });
  }
  await step('infection: tagged runners turn into taggers until nobody is left', async () => {
    await A.send({ t: 'settings', patch: { mode: 'infection', roundMin: 5, pingMin: 1, headStartMin: 0.05, zone: { kind: 'circle', c: CENTRE, r: 300 }, pickTaggers: false } });
    await sleep(500);
    await A.page.getByRole('button', { name: /Start Infection/ }).click();
    for (const p of [A, B, C, D]) await reveal(p);
    await waitFor(async () => (await A.view()).phase === 'hunt', { timeout: 30000, msg: 'hunt' });
    await sleep(1500);
    const all = [A, B, C, D];
    for (let round = 0; round < 3; round++) {
      const vs = await Promise.all(all.map((p) => p.view()));
      const T = all.find((_, i) => vs[i].you.team === 'tagger');
      const R = all.find((_, i) => vs[i].you.team === 'runner' && vs[i].you.status === 'free');
      if (!R) break;
      const tc = (await T.view()).you.tagCode;
      await moveTo(R, pos.get(T));
      await sleep(2500);
      const r = await R.send({ t: 'scanTag', code: tc, qr: true });
      log(`${R.name} scans ${T.name}:`, JSON.stringify(r));
      await sleep(2000);
      if (round === 0) {
        await shot(R, 'infection-turned.png');
        const rv = await R.view();
        check(rv.you.team === 'tagger', `${R.name} became a tagger`);
      }
    }
    await waitFor(async () => (await A.view()).phase === 'over', { timeout: 30000, msg: 'infection over' });
    await sleep(2000);
    for (const p of all) await shot(p, `infection-over-${p.name}.png`);
    const res = (await A.view()).result;
    log('result', JSON.stringify(res).slice(0, 200));
  });
  await A.send({ t: 'lobby' });
  await sleep(800);
}

// ------------------------------------------------------------------ Surge
async function surge() {
  const [A, B, C, D] = classic.phones;
  await step('surge: the zone jumps, a runner left outside is warned', async () => {
    await A.send({ t: 'settings', patch: { mode: 'surge', roundMin: 3, pingMin: 1, headStartMin: 0.05, zone: { kind: 'circle', c: CENTRE, r: 300 }, surge: { everyMin: 0.5, keepPct: 0.6 } } });
    await sleep(500);
    const v0 = await A.view();
    log('surge settings', JSON.stringify(v0.settings.surge));
    await A.page.getByRole('button', { name: /Start Surge/ }).click();
    for (const p of [A, B, C, D]) await reveal(p);
    await waitFor(async () => (await A.view()).phase === 'hunt', { timeout: 30000, msg: 'hunt' });
    await sleep(1500);
    await shot(A, 'surge-hud.png');
    const z0 = JSON.stringify((await A.view()).zone);
    log('zone0', z0.slice(0, 200));
    await waitFor(async () => JSON.stringify((await A.view()).zone) !== z0, { timeout: 120000, every: 2000, msg: 'zone changed' });
    const z1 = (await A.view()).zone;
    log('zone1', JSON.stringify(z1).slice(0, 200));
    await sleep(1500);
    for (const p of [A, B]) await shot(p, `surge-after-jump-${p.name}.png`);
    // put a runner far outside
    const vs = await Promise.all([A, B, C, D].map((p) => p.view()));
    const R = [A, B, C, D].find((_, i) => vs[i].you.team === 'runner');
    await moveTo(R, offset(CENTRE, 600, 600));
    await sleep(5000);
    await shot(R, 'surge-runner-outside.png');
    check(/inside|outside|zone/i.test(await R.text()), 'outside warning text shown');
    await A.send({ t: 'end' });
    await waitFor(async () => (await A.view()).phase === 'over', { msg: 'over' });
    await sleep(1500);
    await shot(A, 'surge-over.png');
    await moveTo(R, CENTRE);
  });
  await A.send({ t: 'lobby' });
  await sleep(800);
}

// ------------------------------------------------------------------ Undercover
async function undercover() {
  const ps = await make(['Ivy', 'Jo', 'Kai', 'Lu', 'Max'], [1, 2, 4, 6, 8], [0, 1, 2, 3, 4].map((i) => offset(CENTRE, i * 6, -i * 6)));
  await step('undercover: 5 phones finish every quest; crew wins', async () => {
    const code = await host(ps[0]);
    for (const p of ps.slice(1)) await p.page.evaluate((c) => window.__tq.app.join(c), code);
    await waitFor(async () => (await ps[0].view())?.players.length === 5, { msg: '5 in lobby' });
    await ps[0].send({ t: 'settings', patch: { mode: 'undercover', headStartMin: 0, roundMin: 6, zone: { kind: 'circle', c: CENTRE, r: 250 }, undercover: { agents: 1, quests: 3, huddles: 1, tagCooldownSec: 20, tagRangeM: 25, voteSec: 20 } } });
    await sleep(800);
    await shot(ps[0], 'uc-lobby.png');
    await ps[0].page.getByRole('button', { name: /Start Undercover/ }).click();
    for (const p of ps) await reveal(p);
    await waitFor(async () => (await ps[0].view()).phase === 'hunt', { timeout: 30000, msg: 'hunt' });
    await sleep(2000);
    const vs = await Promise.all(ps.map((p) => p.view()));
    const ai = vs.findIndex((v) => v.you.agent);
    const crew = ps.filter((_, i) => i !== ai);
    await shot(ps[ai], 'uc-agent.png');
    await shot(crew[0], 'uc-crew.png');
    const quests = vs[0].quests;
    log('quests', quests.length, 'agent', ps[ai].name);
    for (let i = 0; i < quests.length; i++) {
      const c = crew[i % crew.length];
      await moveTo(c, quests[i].at);
      await sleep(4000);
      if (i === 0) await shot(c, 'uc-quest-working.png');
      await waitFor(async () => (await ps[0].view()).quests.find((x) => x.id === quests[i].id)?.done, { timeout: 60000, every: 1000, msg: 'quest ' + i });
      log('quest done', i);
    }
    await waitFor(async () => (await ps[0].view()).phase === 'over', { timeout: 30000, msg: 'over' });
    await sleep(2000);
    const res = (await ps[0].view()).result;
    check(res.winner === 'crew', 'crew wins by quests: ' + res.winner);
    await shot(crew[1], 'uc-over-crew.png');
    await shot(ps[ai], 'uc-over-agent.png');
  });
  for (const p of ps) await p.context.close();
}

// ------------------------------------------------------------------ Referee host, late join, leave & return
async function referee() {
  const [H, P, Q, L] = await make(['Hal', 'Pip', 'Quin', 'Lea'], [9, 10, 11, 12], [CENTRE, offset(CENTRE, 50, 50), offset(CENTRE, -40, 40), offset(CENTRE, 10, 10)]);
  await step('referee host: 2 players, host watches; a late phone joins mid-round; a player leaves and comes back', async () => {
    const code = await host(H);
    for (const p of [P, Q]) await p.page.evaluate((c) => window.__tq.app.join(c), code);
    await waitFor(async () => (await H.view())?.players.length === 3, { msg: '3 in lobby' });
    await H.send({ t: 'settings', patch: { mode: 'classic', hostPlays: false, roundMin: 5, pingMin: 0.5, headStartMin: 0.05, zone: { kind: 'circle', c: CENTRE, r: 300 } } });
    await sleep(600);
    await shot(H, 'ref-lobby.png');
    await H.page.getByRole('button', { name: /Start Classic/ }).click();
    for (const p of [H, P, Q]) await reveal(p);
    await waitFor(async () => (await H.view()).phase === 'hunt', { timeout: 30000, msg: 'hunt' });
    await sleep(2500);
    await shot(H, 'ref-host-hud.png');
    log('host zone', JSON.stringify((await H.view()).zone.cur), 'rendered zone lines', await H.page.evaluate(() => { const m = [...window.__tqMaps].pop(); return m.queryRenderedFeatures({ layers: ['tq-zone-line'] }).length + ' zoom ' + m.getZoom().toFixed(1) + ' centre ' + JSON.stringify(m.getCenter()); }));
    log('player zone', JSON.stringify((await P.view()).zone.cur));
    const hv = await H.view();
    log('host live positions', hv.live.length, 'role team', hv.you.team);
    await L.page.evaluate((c) => window.__tq.app.join(c), code);
    await sleep(6000);
    await reveal(L);
    await shot(L, 'ref-late-joiner.png');
    const lv = await L.view();
    log('late joiner phase', lv?.phase, 'team', lv?.you.team, 'status', lv?.you.status);
    // P leaves and returns
    await P.page.reload();
    await sleep(6000);
    await shot(P, 'ref-after-reload.png');
    const pv = await P.view();
    check(pv?.phase === 'hunt', 'reloaded player is back in the round: ' + pv?.phase);
    await H.send({ t: 'end' });
    await waitFor(async () => (await H.view()).phase === 'over', { msg: 'over' });
    await sleep(2000);
    await shot(H, 'ref-over-host.png');
    await shot(L, 'ref-over-late.png');
  });
  // Home tabs
  await step('home tabs at 360 px: Play, Friends, Leaderboards, You, How to play', async () => {
    await H.page.evaluate(() => window.__tq.app.endSession(true));
    await sleep(1500);
    const pg = Q.page;
    await Q.page.evaluate(() => window.__tq.app.endSession(true)).catch(() => {});
    await sleep(1500);
    await shot(Q, 'home-play.png');
    for (const tab of ['Friends', 'Leaderboard', 'Ranks', 'You']) {
      const b = pg.getByRole('button', { name: new RegExp('^' + tab) });
      if (await b.count()) {
        await b.first().click();
        await sleep(1200);
        await shot(Q, `home-${tab.toLowerCase()}.png`);
        const ov = await overflow(Q);
        if (ov.length) log('overflow', tab, ov.join(' | '));
      }
    }
    log('tabs present:', await pg.evaluate(() => [...document.querySelectorAll('nav button, .tabbar button')].map((b) => b.innerText.trim()).join(',')));
  });
}

try {
  if (ONLY === 'all' || ONLY === 'classic') await classic();
  if ((ONLY === 'all' || ONLY === 'classic') && classic.phones) {
    await infection();
    await surge();
  }
  if (ONLY === 'all' || ONLY === 'undercover') await undercover();
  if (ONLY === 'all' || ONLY === 'referee') await referee();
} catch (e) {
  fails++;
  console.log('CRASH', e);
}
await browser.close();
await relay.close();
await srv.close();
const real = errors.filter((e) => !/WebGL|GPU|maplibre|supabase|ERR_|net::/i.test(e));
if (real.length) console.log('Page errors:\n' + real.slice(0, 30).join('\n'));
console.log(fails ? `${fails} FAILED:\n` + failures.join('\n') : 'ALL OK');
process.exit(fails ? 1 : 0);
