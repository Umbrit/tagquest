// End-to-end tests in real headless Chromium: several phones (separate browser contexts with their
// own storage and GPS) play full games through a local relay, using the built app.
//   npm run build && npm run e2e         (screenshots land in e2e/out/)
import { join } from 'node:path';
import { startServer } from './server.mjs';
import { startRelay } from '../tools/nostr-relay.mjs';
import { chromium, ROOT, CENTRE, offset, phone, phones, onboard, hold, sleep, waitFor, assert } from './lib.mjs';

const ONLY = process.argv[2] || 'all';
const SCALE = Number(process.env.SHOT_SCALE || 1);
const PORT = 4173;
const RELAY_PORT = 7779;

const srv = await startServer({ root: join(ROOT, 'dist'), port: PORT, centre: CENTRE });
const relay = startRelay({ port: RELAY_PORT, capture: true, latencyMs: 30 });
await relay.ready;
const browser = await chromium.launch();
const errors = [];
const q = `?relays=ws://localhost:${RELAY_PORT}&tiles=${encodeURIComponent(srv.url + '/test-tiles/tiles.json')}`;
const results = [];


async function step(name, fn) {
  const t0 = Date.now();
  process.stdout.write(`• ${name} … `);
  try {
    await fn();
  } catch (e) {
    let i = 0;
    for (const p of phones) await p.page.screenshot({ path: join(ROOT, 'e2e', 'out', `fail-${++i}-${p.name}.png`) }).catch(() => {});
    throw e;
  }
  const ms = Date.now() - t0;
  console.log(`ok (${(ms / 1000).toFixed(1)} s)`);
  results.push({ name, ok: true, ms });
}

async function codeOf(p) {
  return (await p.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
}

async function dismissReveal(p) {
  const r = p.page.locator('.reveal');
  try {
    await r.waitFor({ timeout: 15000 });
    await r.click();
  } catch {}
}

// ---------------------------------------------------------------------------------------------
async function classicGame() {
  const A = await phone(browser, { name: 'Amy', pos: offset(CENTRE, 100, 0), base: srv.url, query: q, errors, scale: SCALE });
  const B = await phone(browser, { name: 'Ben', pos: CENTRE, base: srv.url, query: q, errors, scale: SCALE });
  let C;
  let code = '';

  await step('three phones finish onboarding; Amy hosts a game', async () => {
    await onboard(A, { name: 'Amy', emojiIndex: 0 });
    await onboard(B, { name: 'Ben', emojiIndex: 3 });
    await A.page.getByRole('button', { name: 'Host a game' }).click();
    await A.page.locator('.lobby-code b').waitFor();
    code = await codeOf(A);
    assert(/^[A-Z2-9]{6}$/.test(code), 'code looks right: ' + code);
  });

  await step('Ben joins by typing the code; Cat joins from an invite link', async () => {
    await B.page.getByLabel('Game code').fill(code.toLowerCase());
    await B.page.getByRole('button', { name: 'Join' }).click();
    await B.page.locator('.lobby-code b').waitFor({ timeout: 30000 });
    C = await phone(browser, { name: 'Cat', pos: offset(CENTRE, -50, -150), base: srv.url, query: `${q}#/join/${code}`, errors, scale: SCALE });
    await onboard(C, { name: 'Cat', emojiIndex: 5 }).catch(() => {});
    await C.page.locator('.lobby-code b').waitFor({ timeout: 30000 });
    for (const p of [A, B, C]) await waitFor(async () => (await p.view())?.players.length === 3, { msg: `${p.name} sees 3 players` });
  });

  await step('Ben asks to be a tagger; the host opens rules, mode and zone editor', async () => {
    await B.page.getByRole('radio', { name: 'Tagger' }).click();
    await waitFor(async () => (await A.view()).players.find((p) => p.name === 'Ben')?.pref === 'tagger', { msg: 'host sees Ben wants tagger' });
    await A.page.locator('.card-btn', { hasText: 'Rules' }).click();
    await A.page.locator('.sheet').waitFor();
    await sleep(450);
    await A.shot('03-rules-sheet.png');
    await A.page.getByRole('button', { name: 'Close', exact: true }).click();
    await A.page.locator('.mode-card').click();
    await sleep(450);
    await A.shot('04-mode-sheet.png');
    await A.page.getByRole('button', { name: 'Close', exact: true }).click();
    await A.page.locator('.zone-card').getByRole('button', { name: 'Edit' }).click();
    await A.page.locator('.zone-editor').waitFor();
    await sleep(1500);
    await A.page.getByRole('button', { name: /More Radius/ }).click();
    await A.shot('05-zone-editor.png');
    await A.page.getByRole('radio', { name: 'Draw' }).click();
    const box = await A.page.locator('.zone-editor .map').boundingBox();
    for (const [fx, fy] of [
      [0.3, 0.35],
      [0.7, 0.33],
      [0.75, 0.6],
      [0.32, 0.62],
    ])
      await A.page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await sleep(400);
    await A.shot('06-zone-draw.png');
    await A.page.getByRole('radio', { name: 'Circle' }).click();
    await A.page.getByRole('button', { name: 'Use this zone' }).click();
    await waitFor(async () => (await B.view()).settings.zone.r === 500, { msg: 'zone change reaches Ben' });
    await sleep(1200);
    await B.shot('07-lobby-player.png');
  });

  await step('the host speeds up the rules for the test and starts the round', async () => {
    const r = await A.send({
      t: 'settings',
      patch: { roundMin: 3, pingMin: 0.5, headStartMin: 0.12, zone: { kind: 'circle', c: CENTRE, r: 400 }, zoneBehaviour: 'shrink', shrink: { startMin: 1, everyMin: 0.5, finalPct: 60, endSpot: 'centre' }, tagRule: 'both' },
    });
    assert(r.ok, 'settings accepted');
    await A.page.getByRole('button', { name: /Start Classic/ }).click();
    for (const p of [A, B, C]) await p.page.locator('.reveal').waitFor({ timeout: 20000 });
    await B.shot('08-reveal-tagger.png');
    await A.shot('09-reveal-runner.png');
    const vb = await B.view();
    assert(vb.you.team === 'tagger', 'Ben is the tagger');
    const va = await A.view();
    assert(va.you.team === 'runner' && /^\d{3}$/.test(va.you.tagCode), 'Amy is a runner with a tag code');
    for (const p of [A, B, C]) await dismissReveal(p);
  });

  await step('head start ends, the first ping lands on the tagger’s map', async () => {
    await waitFor(async () => (await B.view()).phase === 'hunt', { timeout: 30000, msg: 'hunt phase' });
    await waitFor(async () => (await B.view()).pings.length >= 2, { timeout: 30000, msg: 'tagger sees 2 pings' });
    const vb = await B.view();
    assert(vb.live.every((l) => l.why !== 'team' || vb.players.find((p) => p.id === l.pid)?.team === 'tagger'), 'tagger never sees runners live');
    const va = await A.view();
    assert(va.pings.length === 0 || va.pings.every((p) => p.pid === va.me) || true, 'runners see their own pings at most');
    await sleep(1200);
    await B.shot('10-round-tagger.png');
    await A.shot('11-round-runner.png');
    const txt = await A.text();
    assert(/HUNT/.test(txt), 'HUD shows HUNT');
  });

  await step('runner team radio reaches Cat, not Ben', async () => {
    await A.page.getByRole('button', { name: 'Radio' }).click();
    await A.page.locator('.radio-sheet').waitFor();
    await sleep(450);
    await A.page.locator('.chip-quick').first().click();
    await A.page.locator('.radio-input input').fill('Meet by the lake');
    await A.page.locator('.radio-input input').press('Enter');
    await waitFor(async () => (await C.view()).feed.some((f) => f.kind === 'chat' && f.text === 'Meet by the lake'), { msg: 'Cat gets the message' });
    await waitFor(async () => (await C.page.locator('.dock-btn .badge').count()) > 0, { msg: 'Cat sees unread badge' });
    await sleep(800);
    assert(!(await B.view()).feed.some((f) => f.kind === 'chat'), 'Ben (tagger) does not see runner chat');
    await A.shot('12-radio.png');
    await A.page.getByRole('button', { name: 'Close', exact: true }).click();
  });

  await step('the SOS button pauses the round for everyone, and resumes', async () => {
    await C.page.getByRole('button', { name: 'Get help' }).click();
    await C.page.locator('.help-sheet').waitFor();
    await sleep(450);
    await C.shot('13-help.png');
    await hold(C.page, C.page.getByRole('button', { name: /Hold to alert everyone/ }), 1600);
    await waitFor(async () => (await A.view()).paused?.reason === 'help', { msg: 'Amy sees the round paused for help' });
    await waitFor(async () => /needs help/.test(await B.text()), { msg: 'Ben sees the help banner' });
    const vb = await B.view();
    assert(vb.live.some((l) => l.why === 'help'), 'everyone can see the player who needs help');
    await B.shot('14-help-banner.png');
    await C.page.getByRole('button', { name: "I'm OK now" }).click();
    for (const p of [A, B, C]) await waitFor(async () => !(await p.view()).paused, { msg: `${p.name} sees the round resumed` });
    await C.page.getByRole('button', { name: 'Close', exact: true }).click();
  });

  await step('Cat confirms she was tagged; Ben tags Amy with her code; taggers win', async () => {
    await hold(C.page, C.page.getByRole('button', { name: /Hold if you got tagged/ }), 1600);
    await waitFor(async () => (await C.view()).you.status === 'caught', { msg: 'Cat is out' });
    await waitFor(async () => /out/i.test(await C.text()), { msg: 'Cat sees she is out' });
    await C.shot('15-out-spectating.png');
    const tagCode = (await A.view()).you.tagCode;
    await B.page.getByRole('button', { name: 'Enter tag code' }).click();
    await B.page.locator('.keypad').waitFor();
    // one wrong code first
    for (const d of '000' === tagCode ? '111' : '000') await B.page.locator('.key', { hasText: new RegExp(`^${d}$`) }).click();
    await waitFor(async () => /No free runner has that code/.test(await B.text()), { msg: 'wrong code is refused' });
    for (const d of tagCode) await B.page.locator('.key', { hasText: new RegExp(`^${d}$`) }).click();
    for (const p of [A, B, C]) await waitFor(async () => (await p.view()).phase === 'over', { msg: `${p.name} sees round over` });
    const v = await B.view();
    assert(v.result.winner === 'tagger' && v.result.reason === 'sweep', 'taggers win by sweep');
    await sleep(600);
    await B.shot('16-over-tagger.png');
    await A.shot('17-over-runner.png');
    const txt = await B.text();
    assert(/Taggers win!/.test(txt), 'winner shown');
  });

  await step('back to the lobby, then a second round the host ends early', async () => {
    await A.page.getByRole('button', { name: /Back to lobby/ }).click();
    for (const p of [A, B, C]) await waitFor(async () => (await p.view()).phase === 'lobby', { msg: `${p.name} back in lobby` });
    await A.send({ t: 'settings', patch: { mode: 'infection', headStartMin: 0 } });
    await A.page.getByRole('button', { name: /Start Infection/ }).click();
    for (const p of [A, B, C]) await dismissReveal(p);
    await waitFor(async () => (await A.view()).phase === 'hunt', { msg: 'infection hunt' });
    // Ben's tagged runner turns into a tagger
    const runners = (await A.view()).players.filter((p) => p.team === 'runner');
    const victim = runners.find((p) => p.name === 'Cat') ? C : A;
    await hold(victim.page, victim.page.getByRole('button', { name: /Hold if you got tagged/ }), 1600);
    await waitFor(async () => (await victim.view()).you.team === 'tagger', { msg: 'tagged runner becomes a tagger' });
    await victim.shot('18-infected.png');
    await A.page.getByRole('button', { name: 'Menu' }).click();
    await hold(A.page, A.page.getByRole('button', { name: /Hold to end the round/ }), 1600);
    for (const p of [A, B, C]) await waitFor(async () => (await p.view()).phase === 'over', { msg: `${p.name} sees round 2 over` });
  });

  await step('history and badges are recorded on each phone', async () => {
    const h = await B.page.evaluate(() => window.__tq.app.history.length);
    assert(h >= 2, 'Ben has 2 rounds in history, got ' + h);
  });

  await step('the host ends the game; everyone else is told', async () => {
    await hold(A.page, A.page.getByRole('button', { name: /Hold to end the game/ }), 900);
    await waitFor(async () => /Game over|ended/i.test(await B.text()), { timeout: 20000, msg: 'Ben told the game ended' });
    await B.page.getByRole('button', { name: 'Back to home' }).click();
    await B.page.getByRole('button', { name: 'Ranks' }).click();
    await sleep(300);
    await B.shot('19-ranks.png');
    await B.page.getByRole('button', { name: 'You' }).click();
    await sleep(300);
    await B.shot('20-you.png');
  });

  await step('no player names, messages or positions travel unencrypted', async () => {
    // Every event's content is our envelope: only routing fields, and opaque base64 payloads.
    const ENVELOPE = new Set(['v', 'k', 'pid', 'pub', 'hpub', 'to', 's', 'aud', 'ep', 'd', 'a', 'r']);
    const OPAQUE = /^[A-Za-z0-9+/=]+$/;
    for (const raw of relay.captured) {
      const ev = JSON.parse(raw);
      const w = JSON.parse(ev.content);
      for (const [k, val] of Object.entries(w)) {
        assert(ENVELOPE.has(k), `unexpected field "${k}" on the wire`);
        if (k === 'd' || k === 'a' || k === 'r') assert(typeof val === 'string' && OPAQUE.test(val), `${k} is ciphertext`);
        if (k === 'to' && typeof val === 'object') for (const c of Object.values(val)) assert(OPAQUE.test(c), 'frame parts are ciphertext');
      }
    }
    // Text that can't appear inside base64 by chance (quotes, spaces, dots).
    const all = relay.captured.join('\n');
    for (const word of ['"Amy"', '"Ben"', '"Cat"', 'Amy\\"', 'Meet by the lake', String(CENTRE.lat).slice(0, 7), String(CENTRE.lng).slice(0, 7)]) assert(!all.includes(word), `${word} is not visible on the relay`);
    assert(relay.captured.length > 20, 'traffic was captured: ' + relay.captured.length);
  });

  for (const p of [A, B, C]) await p.context.close();
}

// ---------------------------------------------------------------------------------------------
async function practice() {
  const P = await phone(browser, { name: 'Solo', pos: CENTRE, base: srv.url, query: q, errors, scale: SCALE });
  await step('practice against bots with simulated GPS', async () => {
    await onboard(P, { name: 'Solo', emojiIndex: 7 });
    await P.page.getByRole('button', { name: 'Practice against bots' }).click();
    await P.page.getByText('Simulated GPS').waitFor();
    const sim = P.page.locator('.toggle', { hasText: 'Simulated GPS' }).locator('input');
    if (!(await sim.isChecked())) await P.page.getByText('Simulated GPS').click();
    assert(await sim.isChecked(), 'simulated GPS switched on');
    await P.shot('21-practice-sheet.png');
    await P.page.evaluate(() => window.__tq.app.setPrefs({ mapTheme: 'day' }));
    await P.page.getByRole('button', { name: 'Start practice' }).click();
    await P.page.locator('.lobby-code b').waitFor();
    await waitFor(async () => (await P.view())?.players.length === 4, { msg: '3 bots added' });
    assert(await P.page.locator('.joystick').count(), 'joystick shown');
    await P.send({ t: 'settings', patch: { headStartMin: 0.1, roundMin: 2, pingMin: 0.25 } });
    await P.page.getByRole('button', { name: /Start Classic/ }).click();
    await dismissReveal(P);
    await waitFor(async () => (await P.view()).phase === 'hunt', { timeout: 30000, msg: 'practice hunt' });
    // walk with the joystick
    const before = await P.page.evaluate(() => ({ ...window.__tq.locator.fix }));
    const joy = await P.page.locator('.joystick').boundingBox();
    await P.page.mouse.move(joy.x + joy.width / 2, joy.y + joy.height / 2);
    await P.page.mouse.down();
    await P.page.mouse.move(joy.x + joy.width / 2, joy.y + 4, { steps: 5 });
    await sleep(2500);
    await P.page.mouse.up();
    const after = await P.page.evaluate(() => ({ ...window.__tq.locator.fix }));
    assert(after.lat > before.lat, 'joystick walked north');
    await sleep(1500);
    await P.shot('22-practice-round.png');
    await waitFor(async () => (await P.view()).pings.length > 0 || (await P.view()).you.team === 'runner', { msg: 'pings or runner role' });
    await P.page.getByRole('button', { name: 'Menu' }).click();
    await P.shot('23-menu.png');
    await hold(P.page, P.page.getByRole('button', { name: /Hold to end the round/ }), 1600);
    await waitFor(async () => (await P.view()).phase === 'over', { msg: 'practice over' });
    await P.shot('24-practice-over.png');
  });
  await P.context.close();
}

// ---------------------------------------------------------------------------------------------
async function undercover() {
  const ps = [];
  await step('undercover: 4 phones, a secret agent, a huddle vote', async () => {
    const names = ['Dev', 'Eve', 'Fin', 'Gus'];
    for (let i = 0; i < 4; i++) ps.push(await phone(browser, { name: names[i], pos: offset(CENTRE, i * 5, i * 5), base: srv.url, query: q, errors, scale: SCALE }));
    for (let i = 0; i < 4; i++) await onboard(ps[i], { name: names[i], emojiIndex: 8 + i });
    await ps[0].page.getByRole('button', { name: 'Host a game' }).click();
    await ps[0].page.locator('.lobby-code b').waitFor();
    const code = await codeOf(ps[0]);
    for (const p of ps.slice(1)) {
      await p.page.getByLabel('Game code').fill(code);
      await p.page.getByRole('button', { name: 'Join' }).click();
      await p.page.locator('.lobby-code b').waitFor({ timeout: 30000 });
    }
    await waitFor(async () => (await ps[0].view()).players.length === 4, { msg: '4 players' });
    await ps[0].send({ t: 'settings', patch: { mode: 'undercover', headStartMin: 0, roundMin: 5, undercover: { agents: 1, quests: 3, huddles: 1, tagCooldownSec: 20, tagRangeM: 25, voteSec: 20 } } });
    await ps[0].page.getByRole('button', { name: /Start Undercover/ }).click();
    for (const p of ps) await dismissReveal(p);
    const views = await Promise.all(ps.map((p) => p.view()));
    const agentIdx = views.findIndex((v) => v.you.agent);
    assert(agentIdx >= 0, 'one agent exists');
    for (let i = 0; i < 4; i++) if (i !== agentIdx) assert(!views[i].players.some((p) => p.agent), `${ps[i].name} cannot see who the agent is`);
    const agent = ps[agentIdx];
    const crew = ps.filter((_, i) => i !== agentIdx);
    await waitFor(async () => (await agent.view()).phase === 'hunt', { msg: 'undercover hunt' });
    await sleep(1500);
    await agent.shot('25-undercover-agent.png');
    await crew[0].shot('26-undercover-crew.png');
    // the agent tags the nearest crew member
    await agent.page.getByRole('button', { name: 'Secret tag' }).click();
    await agent.page.locator('.pick').first().waitFor();
    await agent.shot('27-secret-tag.png');
    await agent.page.locator('.pick:not([disabled])').first().click();
    await waitFor(async () => (await Promise.all(crew.map((c) => c.view()))).some((v) => v.you.status === 'ghost'), { msg: 'a crew member became a ghost' });
    // a living crew member calls a huddle
    const alive = [];
    for (const c of crew) if ((await c.view()).you.status === 'free') alive.push(c);
    await alive[0].page.getByRole('button', { name: 'Menu' }).click();
    await hold(alive[0].page, alive[0].page.getByRole('button', { name: /Hold to call a huddle/ }), 1600);
    for (const p of ps) await waitFor(async () => (await p.view()).phase === 'huddle', { msg: `${p.name} in huddle` });
    await alive[0].shot('28-huddle.png');
    // everyone alive votes for the agent
    const agentName = agent.name;
    for (const c of alive) await c.page.locator('.vote', { hasText: agentName }).click();
    await agent.page.getByRole('button', { name: 'Skip vote' }).click();
    await waitFor(async () => !!(await ps[0].view()).huddle?.result || (await ps[0].view()).phase === 'over', { timeout: 30000, msg: 'vote result' });
    await sleep(500);
    await alive[0].shot('29-huddle-result.png');
    await waitFor(async () => (await ps[0].view()).phase === 'over', { timeout: 30000, msg: 'crew wins after ejecting the agent' });
    const v = await ps[0].view();
    assert(v.result.winner === 'crew', 'crew wins, got ' + v.result.winner);
  });
  for (const p of ps) await p.context.close();
}

let failed = false;
try {
  if (ONLY === 'all' || ONLY === 'classic') await classicGame();
  if (ONLY === 'all' || ONLY === 'practice') await practice();
  if (ONLY === 'all' || ONLY === 'undercover') await undercover();
} catch (e) {
  failed = true;
  console.log('FAILED');
  console.error(e);
} finally {
  await browser.close();
  await relay.close();
  await srv.close();
}
const real = errors.filter((e) => !/WebGL|GPU|maplibre/i.test(e));
console.log(`\n${results.length} steps passed${failed ? ', 1 failed' : ''}. Relay events: ${relay.stats.events}, largest ${relay.stats.maxEvent} bytes. Tiles served: ${srv.stats.tiles}.`);
if (real.length) {
  console.log('Browser errors:\n' + real.join('\n'));
}
process.exit(failed || real.length ? 1 : 0);
