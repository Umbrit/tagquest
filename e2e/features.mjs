// Browser tests for the Dec 14 features: friends (add by link, accept, invite into a game with no code),
// watch links, battery warnings to the host, no-go areas, saved presets, rematch, the map replay and the
// install button.  npm run build && node e2e/features.mjs   (screenshots in e2e/out/f-*.png)
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { startServer } from './server.mjs';
import { startRelay } from '../tools/nostr-relay.mjs';
import { chromium, ROOT, CENTRE, offset, phone, phones, onboard, sleep, waitFor, assert } from './lib.mjs';

const SCALE = Number(process.env.SHOT_SCALE || 1);
const srv = await startServer({ root: join(ROOT, 'dist'), port: 4174, centre: CENTRE });
const relay = startRelay({ port: 7781, capture: true, latencyMs: 20 });
await relay.ready;
const browser = await chromium.launch();
const errors = [];
const q = `?relays=ws://localhost:7781&tiles=${encodeURIComponent(srv.url + '/test-tiles/tiles.json')}`;
let passed = 0;

async function step(name, fn) {
  const t0 = Date.now();
  process.stdout.write(`• ${name} … `);
  try {
    await fn();
  } catch (e) {
    let i = 0;
    for (const p of phones) await p.page.screenshot({ path: join(ROOT, 'e2e', 'out', `f-fail-${++i}-${p.name}.png`) }).catch(() => {});
    console.log('FAILED');
    console.error(e);
    console.error(errors.join('\n'));
    await browser.close();
    await relay.close();
    srv.close?.();
    process.exit(1);
  }
  passed++;
  console.log(`ok (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

/** Makes the round's recap video on a phone and checks it: a playable 1080×1920 MP4 of about 12–16 s, with and without the map. */
async function recapVideo(P) {
  await P.page.getByRole('button', { name: 'Make a recap video' }).click();
  await P.page.getByText(/Making your video/).waitFor({ timeout: 10000 });
  await P.shot('f-11b-recap-making.png');
  const check = async (label) => {
    await P.page.locator('video.recap-preview').waitFor({ timeout: 90000 });
    const info = await P.page.evaluate(async () => {
      const v = document.querySelector('video.recap-preview');
      if (v.readyState < 1) await new Promise((r) => v.addEventListener('loadedmetadata', r, { once: true }));
      const blob = await (await fetch(v.src)).blob();
      return { w: v.videoWidth, h: v.videoHeight, d: v.duration, type: blob.type, size: blob.size };
    });
    console.log(`  recap (${label}): ${info.w}×${info.h}, ${info.d.toFixed(1)} s, ${info.type}, ${(info.size / 1e6).toFixed(2)} MB`);
    assert(info.w === 1080 && info.h === 1920, `recap is 1080×1920 (${label})`);
    assert(info.d > 10 && info.d < 18, `recap lasts 10–18 s (${label})`);
    assert(info.size > 50000, `recap has real content (${label})`);
  };
  await check('map');
  // Keep the video for a look (e2e/out/recap-map.mp4).
  const b64 = await P.page.evaluate(async () => {
    const blob = await (await fetch(document.querySelector('video.recap-preview').src)).blob();
    return await new Promise((r) => {
      const fr = new FileReader();
      fr.onload = () => r(String(fr.result).split(',')[1]);
      fr.readAsDataURL(blob);
    });
  });
  writeFileSync(join(ROOT, 'e2e', 'out', 'recap-map.mp4'), Buffer.from(b64, 'base64'));
  await sleep(4000);
  await P.shot('f-11c-recap.png');
  const first = await P.page.locator('video.recap-preview').getAttribute('src');
  await P.page.getByRole('radio', { name: 'No map' }).click();
  await waitFor(async () => (await P.page.locator('video.recap-preview').getAttribute('src').catch(() => null)) !== first, { timeout: 90000, msg: 'the no-map video replaces the map one' });
  await check('no map');
  await P.shot('f-11d-recap-nomap.png');
  await P.page.getByRole('button', { name: 'Close', exact: true }).click();
}

const lowBattery = `navigator.getBattery = () => Promise.resolve(Object.assign(new EventTarget(), { level: 0.12, charging: false }));`;

const A = await phone(browser, { name: 'Amy', pos: CENTRE, base: srv.url, query: q, errors, scale: SCALE });
const B = await phone(browser, { name: 'Ben', pos: offset(CENTRE, 30, 30), base: srv.url, query: q, errors, scale: SCALE, initScript: lowBattery });
let C;
let code = '';

await step('Amy and Ben add each other as friends from a friend link', async () => {
  await onboard(A, { name: 'Amy', avatar: 0 });
  await onboard(B, { name: 'Ben', avatar: 3 });
  await A.page.getByRole('button', { name: 'Friends' }).click();
  await A.page.getByRole('button', { name: 'My code', exact: true }).click();
  await A.page.locator('.qr').waitFor();
  await sleep(400);
  await A.shot('f-01-friend-code.png');
  await A.page.getByRole('button', { name: 'Close', exact: true }).click();
  const pub = await waitFor(() => A.page.evaluate(() => window.__tq.friends()?.pub), { msg: "Amy's friend key" });
  const link = `${srv.url}/${q}#/friend/${pub.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}/Amy`;
  await B.page.goto(link);
  await B.page.getByText('Add a friend').waitFor({ timeout: 15000 });
  await B.shot('f-02-add-friend.png');
  await B.page.getByRole('button', { name: 'Add friend' }).click();
  await A.page.getByText('Friend requests').waitFor({ timeout: 15000 });
  assert((await A.page.locator('.tab-badge').innerText()) === '1', 'Friends tab shows 1 waiting');
  await A.shot('f-03-request.png');
  await A.page.getByRole('button', { name: 'Accept' }).click();
  await waitFor(() => B.page.evaluate(() => window.__tq.friends().friends().some((f) => f.status === 'friend' && f.name === 'Amy')), { msg: 'Ben sees Amy as a friend' });
});

await step('Amy hosts and invites Ben from the lobby; Ben joins with one tap', async () => {
  await A.page.getByRole('button', { name: 'Play' }).click();
  await A.page.getByRole('button', { name: 'Host a game' }).click();
  await A.page.locator('.lobby-code b').waitFor();
  code = (await A.page.locator('.lobby-code b').innerText()).replace(/\s/g, '');
  await A.page.locator('.invite-row').getByRole('button', { name: 'Friends' }).click();
  await A.page.getByRole('dialog').getByRole('button', { name: 'Invite', exact: true }).click();
  await sleep(300);
  await A.shot('f-04-invite-friends.png');
  await B.page.getByText('Game invite').waitFor({ timeout: 15000 });
  await B.shot('f-05-invite-popup.png');
  await B.page.getByRole('dialog').getByRole('button', { name: 'Join', exact: true }).click();
  await B.page.locator('.lobby-code b').waitFor({ timeout: 30000 });
  await waitFor(async () => (await A.view())?.players.length === 2, { msg: 'Ben is in the lobby' });
  await A.page.getByRole('button', { name: 'Close', exact: true }).click();
  await A.page.locator('.invite-row').getByRole('button', { name: 'Friends' }).click();
  await A.page.getByText('Opened your invite').waitFor({ timeout: 15000 });
  await A.page.getByRole('button', { name: 'Close', exact: true }).click();
});

await step('Cat opens a watch link and joins as a watcher', async () => {
  C = await phone(browser, { name: 'Cat', pos: offset(CENTRE, -40, 0), base: srv.url, query: `${q}#/watch/${code}`, errors, scale: SCALE });
  await onboard(C, { name: 'Cat', avatar: 5 }).catch(() => {});
  await C.page.locator('.lobby-code b').waitFor({ timeout: 30000 });
  await waitFor(async () => (await A.view())?.players.find((p) => p.name === 'Cat')?.spectator === true, { msg: 'Cat shows as watching' });
  await A.page.locator('.pill', { hasText: 'Watching' }).waitFor();
  await C.page.getByRole('radio', { name: 'Just watching' }).waitFor();
});

await step("Ben's low battery shows on the host's phone", async () => {
  await waitFor(async () => (await A.view())?.players.find((p) => p.name === 'Ben')?.battery === 12, { msg: "host sees Ben's battery" });
  await A.page.locator('.pill-battery').waitFor();
  assert((await A.view()).feed.some((f) => /Ben's battery is at 12%/.test(f.text)), 'host got the warning');
  assert(!(await C.view()).feed.some((f) => /battery/.test(f.text)), 'others do not');
  await sleep(500);
  await A.shot('f-06-lobby.png');
  await A.page.locator('.zone-card').screenshot({ path: join(ROOT, 'e2e', 'out', 'f-06b-zone-card.png') });
});

await step('the host marks a no-go area and saves the rules as a preset', async () => {
  await A.page.locator('.nogo-meta').getByRole('button', { name: 'Add' }).click();
  await A.page.locator('.nogo-editor').waitFor();
  await sleep(1500);
  const box = await A.page.locator('.nogo-editor .map').boundingBox();
  await A.page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.42);
  await sleep(500);
  await A.shot('f-07-nogo-editor.png');
  await A.page.getByRole('button', { name: 'Save no-go areas' }).click();
  await waitFor(async () => (await B.view()).settings.nogo.length === 1, { msg: 'no-go area reaches Ben' });
  await sleep(300);
  await A.page.locator('.zone-card').screenshot({ path: join(ROOT, 'e2e', 'out', 'f-07b-zone-card-nogo.png') });
  // A safe zone too (e.g. at the start spot).
  await A.page.locator('.safe-meta').getByRole('button', { name: 'Add' }).click();
  await A.page.locator('.safe-editor').waitFor();
  await sleep(1500);
  const sbox = await A.page.locator('.safe-editor .map').boundingBox();
  await A.page.mouse.click(sbox.x + sbox.width * 0.5, sbox.y + sbox.height * 0.62);
  await sleep(500);
  await A.shot('f-07c-safe-editor.png');
  await A.page.getByRole('button', { name: 'Save safe zones' }).click();
  await waitFor(async () => (await B.view()).settings.safe.length === 1, { msg: 'safe zone reaches Ben' });
  await sleep(300);
  await A.page.locator('.zone-card').screenshot({ path: join(ROOT, 'e2e', 'out', 'f-07d-zone-card-safe.png') });
  await A.page.locator('.card-btn', { hasText: 'Rules' }).click();
  await A.page.getByRole('button', { name: 'Save these rules' }).click();
  await A.page.getByPlaceholder('e.g. Sunday park game').fill('Hyde Park');
  await A.page.getByRole('button', { name: 'Save', exact: true }).click();
  await A.page.locator('.chip-saved', { hasText: 'Hyde Park' }).waitFor();
  await A.shot('f-08-presets.png');
  const saved = await A.page.evaluate(() => window.__tq.app.prefs.presets);
  assert(saved.length === 1 && saved[0].settings.nogo.length === 1, 'preset keeps the no-go area');
  assert(saved[0].settings.safe.length === 1, 'preset keeps the safe zone');
  await A.page.getByRole('button', { name: 'Close', exact: true }).click();
});

await step('in the round, walking into the no-go area warns the player', async () => {
  const z = (await A.view()).settings.nogo[0];
  const r = await A.send({ t: 'settings', patch: { roundMin: 20, pingMin: 0, headStartMin: 0, zone: { kind: 'circle', c: CENTRE, r: 400 }, zoneBehaviour: 'fixed' } });
  assert(r.ok, 'settings');
  await A.page.getByRole('button', { name: /Start Classic/ }).click();
  for (const p of [A, B]) {
    const rv = p.page.locator('.reveal');
    await rv.waitFor({ timeout: 20000 });
    await rv.click().catch(() => {});
  }
  assert((await C.view()).you.team === null, 'Cat only watches');
  await B.move(z.c);
  await B.page.locator('.banner', { hasText: 'NO-GO AREA' }).waitFor({ timeout: 20000 });
  await sleep(600);
  await B.shot('f-09-nogo-warning.png');
  // Move about a bit so the routes have something in them.
  for (let i = 1; i <= 6; i++) {
    await A.move(offset(CENTRE, i * 15, i * 5));
    await B.move(offset(z.c, -i * 12, i * 10));
    await sleep(900);
  }
});

await step("a runner in a safe zone can't be tagged; the host drops a safe spot", async () => {
  const va = await A.view();
  const [R, T] = va.you.team === 'runner' ? [A, B] : [B, A];
  const sz = va.settings.safe[0];
  await T.page.locator('.banner', { hasText: 'Safe zones run out in' }).waitFor({ timeout: 20000 });
  await T.shot('f-09a-safe-countdown.png');
  await R.move(sz.c);
  await R.page.locator('.banner', { hasText: 'nobody can tag you here' }).waitFor({ timeout: 20000 });
  await sleep(500);
  await R.shot('f-09b-safe-banner.png');
  const code = (await R.view()).you.tagCode;
  const r = await T.send({ t: 'tagCode', code });
  assert(!r.ok && r.error === 'safe', 'tag refused in the safe zone: ' + JSON.stringify(r));
  // The host drops a short-lived safe spot from the menu by tapping the map.
  await A.page.getByRole('button', { name: 'Menu' }).click();
  await A.page.getByRole('button', { name: /Drop a safe spot/ }).click();
  await A.page.locator('.banner', { hasText: 'Tap the map to drop a safe spot' }).waitFor();
  const mbox = await A.page.locator('.round .map').boundingBox();
  await A.page.mouse.click(mbox.x + mbox.width * 0.45, mbox.y + mbox.height * 0.55);
  await waitFor(async () => (await B.view()).safeDrops.length === 1, { msg: 'safe spot reaches Ben' });
  await sleep(800);
  await A.shot('f-09c-safe-drop.png');
  await R.move(offset(sz.c, 120, 200));
  await waitFor(async () => !(await R.view()).you.safe?.untilG, { msg: 'runner left the safe zone' });
});

await step('the round ends; everyone can watch the replay; the host starts a rematch', async () => {
  await A.send({ t: 'end' });
  await B.page.getByRole('button', { name: 'Watch the replay' }).waitFor({ timeout: 20000 });
  await C.page.getByRole('button', { name: 'Watch the replay' }).waitFor({ timeout: 20000 });
  await A.shot('f-10-over-host.png');
  await B.page.getByRole('button', { name: 'Watch the replay' }).click();
  await B.page.locator('.replay').waitFor();
  await sleep(2500);
  const rp = await B.page.evaluate(() => window.__tq.app.session.replay);
  assert(rp.players.length === 2 && rp.players.every((p) => p.pts.length >= 2), 'replay has both routes');
  await B.shot('f-11-replay.png');
  await B.page.getByRole('button', { name: 'Close replay' }).click();
  await recapVideo(B);
  const taggerIds = (v) => v.players.filter((p) => p.team === 'tagger').map((p) => p.id);
  const first = taggerIds(await B.view());
  await A.page.getByRole('button', { name: 'Rematch now' }).click();
  await waitFor(async () => (await B.view())?.round === 2 && (await B.view()).phase !== 'over', { msg: 'round 2 under way on Ben' });
  const second = taggerIds(await B.view());
  assert(first.length === 1 && second.length === 1 && first[0] !== second[0], 'the other player tags in round 2');
});

await step('the running score adds up the rounds, on the results and in the lobby', async () => {
  // A round stopped in the head start doesn't count, so wait for the chase.
  await waitFor(async () => (await A.view()).phase === 'hunt', { timeout: 90000, msg: 'round 2 chase' });
  await sleep(1500);
  await A.send({ t: 'end' });
  await B.page.getByText('Running score · 2 rounds').waitFor({ timeout: 20000 });
  assert((await B.view()).night.scores.every((x) => x.taggerRounds === 1), 'both tagged once');
  await sleep(4500);
  await B.page.locator('.running-score').scrollIntoViewIfNeeded();
  await B.shot('f-11d-running-score.png');
  await A.page.getByRole('button', { name: /Back to lobby/ }).click();
  await B.page.locator('.lobby .running-score').waitFor({ timeout: 20000 });
  await B.page.locator('.running-score').scrollIntoViewIfNeeded();
  await sleep(500);
  await B.shot('f-11e-lobby-score.png');
});

await step('the install button shows when the browser offers it', async () => {
  const D = await phone(browser, { name: 'Dee', pos: CENTRE, base: srv.url, query: q, errors, scale: SCALE });
  await onboard(D, { name: 'Dee', avatar: 1 });
  await D.page.evaluate(() => {
    const e = new Event('beforeinstallprompt');
    e.prompt = () => Promise.resolve();
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
  });
  await D.page.getByRole('button', { name: /Install app/ }).waitFor();
  await D.shot('f-12-install.png');
  await D.page.getByRole('button', { name: 'About Undercover' }).click();
  await D.page.getByText('A zone, and 3 or more players.').waitFor();
  await D.shot('f-12b-mode-info.png');
  await D.page.getByRole('button', { name: 'Close' }).click();
  await D.page.getByRole('button', { name: 'Friends' }).click();
  await sleep(300);
  await D.shot('f-13-friends-empty.png');
});

await step('the how-to-play video plays from Home, the rules sheet and its own link', async () => {
  const V = await phone(browser, { name: 'Vic', pos: CENTRE, base: srv.url, query: q, errors, scale: SCALE });
  const { page } = V;
  const video = () => page.evaluate(() => (({ currentTime, duration, paused, videoWidth, videoHeight, error }) => ({ currentTime, duration, paused, videoWidth, videoHeight, error: error?.message }))(document.querySelector('.vp video')));
  const plays = () => waitFor(async () => (await video()).currentTime > 0.5, { msg: 'the video to play' });
  await onboard(V, { name: 'Vic', avatar: 3 });
  // Somebody who has never played: one tap from Home.
  await page.getByTestId('video-row').waitFor();
  await V.shot('f-13b-video-row.png');
  await page.getByRole('button', { name: 'Watch how to play' }).click();
  await plays();
  const v = await video();
  assert(v.duration > 240 && v.duration < 600, `the video is a few minutes long (${v.duration})`);
  assert(v.videoHeight > v.videoWidth, 'it is upright, like a phone');
  // Jump to a chapter.
  await page.getByRole('button', { name: 'Chapters' }).click();
  await V.shot('f-13c-video-chapters.png');
  const [, at] = (await page.locator('.vp-list button', { hasText: 'Tagging' }).innerText()).match(/(\d+:\d+)/);
  const secs = at.split(':').reduce((m, s) => m * 60 + Number(s), 0);
  await page.locator('.vp-list button', { hasText: 'Tagging' }).click();
  await waitFor(async () => { const n = await video(); return !n.paused && n.currentTime > secs && n.currentTime < secs + 20; }, { msg: 'the Tagging chapter' });
  await V.shot('f-13d-video-playing.png');
  // The buttons slip away, and a tap brings them back.
  await waitFor(() => page.evaluate(() => !document.querySelector('.vp').classList.contains('bars')), { msg: 'the buttons to hide' });
  await page.locator('.vp video').click();
  await page.getByRole('button', { name: 'Pause' }).click();
  await waitFor(async () => (await video()).paused, { msg: 'the video to pause' });
  // The phone's back button closes the video and stays in the app.
  await page.goBack();
  await page.locator('.vp').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Host a game' }).waitFor();
  // The rules sheet has it at the top, and picks up where it was left.
  await page.getByRole('button', { name: /^How to play/ }).click();
  await page.locator('.vid-card').click();
  await waitFor(async () => (await video()).currentTime > secs, { msg: 'the video to pick up where it was' });
  await page.getByRole('button', { name: 'Close the video' }).click();
  await page.locator('.vp').waitFor({ state: 'detached' });
  await V.shot('f-13e-how-to-play.png');
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Hide the video' }).click();
  assert((await page.getByTestId('video-row').count()) === 0, 'the row can be closed');
  await V.context.close();
  // The link works on a phone that has never opened the app.
  const N = await phone(browser, { name: 'New', pos: CENTRE, base: srv.url, query: `${q}#/how-to-play`, errors, scale: SCALE });
  await N.page.locator('.vp video').waitFor();
  assert(!(await N.page.evaluate(() => location.hash)), 'the link is used once');
  await N.page.getByRole('button', { name: 'Close the video' }).click();
  await N.page.getByRole('button', { name: /^(Let's play|Play without an account)$/ }).waitFor();
  await N.context.close();
});

await step('the 30-second videos play from the first screen and Home, can be saved and sent, and have pages of their own', async () => {
  const M = await phone(browser, { name: 'Mia', pos: CENTRE, base: srv.url, query: q, errors, scale: SCALE, initScript: 'window.__shared = []; navigator.share = async (d) => void window.__shared.push(d);' });
  const { page } = M;
  const video = (sel = '.vp video') => page.evaluate((s) => (({ currentTime, duration, paused, muted, videoWidth, videoHeight, src }) => ({ currentTime, duration, paused, muted, videoWidth, videoHeight, src }))(document.querySelector(s)), sel);
  const plays = (sel) => waitFor(async () => (await video(sel)).currentTime > 0.4, { msg: 'the video to play' });
  const cards = page.getByTestId('promos').locator('button');
  // The first screen, before anyone has set anything up.
  await cards.first().waitFor();
  assert((await cards.count()) === 3, 'three videos');
  await waitFor(() => page.evaluate(() => [...document.querySelectorAll('.promo img')].every((i) => i.complete && i.naturalWidth > 0)), { msg: 'their pictures' });
  await M.shot('f-13f-welcome-videos.png');
  await page.getByRole('button', { name: 'Watch Why are you hiding?, 31 seconds' }).click();
  await plays();
  const v = await video();
  assert(v.duration > 28 && v.duration < 32 && v.videoHeight === 1920 && v.videoWidth === 1080, `half a minute, upright, full HD (${JSON.stringify(v)})`);
  assert(!v.muted, 'with sound, as it was started by a tap');
  await page.getByRole('button', { name: 'Share the video' }).click();
  const sent = await page.evaluate(() => window.__shared[0]);
  assert(sent.url === `${srv.url}/why-are-you-hiding`, `shares the video's own link (${sent.url})`);
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save the video' }).click()]);
  assert(saved.suggestedFilename() === 'tag-quest-why-are-you-hiding.mp4', `saves it (${saved.suggestedFilename()})`);
  await M.shot('f-13g-promo.png');
  // At the end it offers to go again, clear of the address on the end card.
  await page.evaluate(() => { const el = document.querySelector('.vp video'); el.currentTime = el.duration - 0.5; });
  await page.getByRole('button', { name: 'Watch again' }).waitFor();
  await M.shot('f-13h-promo-end.png');
  await page.getByRole('button', { name: 'Watch again' }).click();
  await waitFor(async () => { const n = await video(); return !n.paused && n.currentTime < 20; }, { msg: 'it to start again' });
  // On to how to play, in the same player: one step back closes it.
  await page.locator('.vp video').click();
  await page.locator('.vp').getByRole('button', { name: 'How to play' }).click();
  await waitFor(async () => { const n = await video(); return n.duration > 240 && n.currentTime > 0.4; }, { msg: 'how to play' });
  await page.getByRole('button', { name: 'Chapters' }).waitFor();
  await page.goBack();
  await page.locator('.vp').waitFor({ state: 'detached' });
  await onboard(M, { name: 'Mia', avatar: 5 });
  await cards.nth(2).scrollIntoViewIfNeeded();
  await M.shot('f-13i-home-videos.png');
  await cards.nth(2).click();
  await plays();
  assert((await video()).src.includes('/night-chase.mp4'), 'the third is the night chase');
  await page.getByRole('button', { name: 'Close the video' }).click();
  await page.locator('.vp').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Host a game' }).waitFor();
  // The page a friend's link opens: the video straight away, then the game.
  for (const id of ['your-phones-the-ref', 'why-are-you-hiding', 'night-chase']) {
    await page.goto(`${srv.url}/${id}${q}`);
    await plays('#v');
    assert((await video('#v')).src.includes(`/${id}.mp4`), `${id} has its own page`);
  }
  await M.shot('f-13j-promo-page.png');
  await page.getByText('Play Tag Quest').click();
  await page.getByRole('button', { name: 'Host a game' }).waitFor();
  await M.context.close();
});

// A pretend Supabase (the real one isn't reachable from tests): sign-up, sign-in and the players table.
const sb = { rows: new Map(), users: new Map(), pw: new Map(), lbPlayers: new Map(), lbRounds: new Map() };
// Two other players already on the boards.
for (const [id, name, avatar, color, pts] of [['u-zed', 'Zed', 'shark', '#FF4F7B', 64], ['u-ola', 'Ola', 'owl', '#19D3FF', 12]]) {
  sb.lbPlayers.set(id, { id, name, avatar, color, fpub: null, shown: true });
  sb.lbRounds.set(id + '|r', { user_id: id, round_id: 'r', ended_at: new Date(Date.now() - 2 * 3600_000).toISOString(), points: pts, won: true });
}
async function fakeSupabase(context) {
  await context.route(/cfytzdxqeanccxluyzss\.supabase\.co/, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: body === undefined ? '' : JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const session = (u) => ({ access_token: 'tok-' + u.id, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'ref-' + u.id, user: u });
    if (url.pathname === '/auth/v1/signup') {
      const { email } = req.postDataJSON();
      if (sb.users.has(email)) return json(200, { id: crypto.randomUUID(), email, aud: 'authenticated', role: 'authenticated', identities: [], app_metadata: {}, user_metadata: {} });
      const u = { id: crypto.randomUUID(), email, aud: 'authenticated', role: 'authenticated', created_at: new Date().toISOString(), app_metadata: {}, user_metadata: {} };
      sb.users.set(email, u);
      sb.pw.set(email, req.postDataJSON().password);
      return json(200, session(u));
    }
    if (url.pathname === '/auth/v1/token') {
      const { email, password } = req.postDataJSON();
      const u = sb.pw.get(email) === password ? sb.users.get(email) : null;
      return u ? json(200, session(u)) : json(400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' });
    }
    if (url.pathname === '/auth/v1/recover') {
      sb.recover = (sb.recover || []).concat(req.postDataJSON().email);
      return json(200, {});
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (url.pathname === '/auth/v1/user') {
      const id = (req.headers()['authorization'] || '').replace('Bearer tok-', '');
      const u = [...sb.users.values()].find((x) => x.id === id);
      return u ? json(200, u) : json(401, { msg: 'no user' });
    }
    if (url.pathname === '/rest/v1/players') {
      const id = (req.headers()['authorization'] || '').replace('Bearer tok-', '');
      if (req.method() === 'POST') {
        const body = req.postDataJSON();
        const row = Array.isArray(body) ? body[0] : body;
        if (row.id !== id) return json(403, { message: 'row level security' });
        sb.rows.set(id, row);
        return json(201);
      }
      if (req.method() === 'GET') return json(200, sb.rows.has(id) ? [{ data: sb.rows.get(id).data }] : []);
      if (req.method() === 'DELETE') {
        sb.rows.delete(id);
        return json(204);
      }
    }
    // Leaderboards: the two tables and the board function (supabase/leaderboards.sql).
    const uid = (req.headers()['authorization'] || '').replace('Bearer tok-', '');
    if (url.pathname === '/rest/v1/lb_players' && req.method() === 'POST') {
      const body = req.postDataJSON();
      for (const row of Array.isArray(body) ? body : [body]) {
        if (row.id !== uid) return json(403, { message: 'row level security' });
        sb.lbPlayers.set(uid, row);
      }
      return json(201);
    }
    if (url.pathname === '/rest/v1/lb_rounds' && req.method() === 'POST') {
      const body = req.postDataJSON();
      for (const row of Array.isArray(body) ? body : [body]) {
        if (row.user_id !== uid) return json(403, { message: 'row level security' });
        if (row.points > 200) return json(400, { code: '23514', message: 'check' });
        const k = uid + '|' + row.round_id;
        if (!sb.lbRounds.has(k)) sb.lbRounds.set(k, row);
      }
      return json(201);
    }
    if (/^\/rest\/v1\/lb_/.test(url.pathname) && req.method() === 'DELETE') {
      for (const [k, r] of sb.lbRounds) if (r.user_id === uid) sb.lbRounds.delete(k);
      sb.lbPlayers.delete(uid);
      return json(204);
    }
    if (url.pathname === '/rest/v1/rpc/leaderboard') {
      const { period, friends } = req.postDataJSON();
      const since = period === 'week' ? Date.now() - 7 * 86400_000 : 0;
      const tot = new Map();
      for (const r of sb.lbRounds.values()) {
        if (Date.parse(r.ended_at) < since) continue;
        const t = tot.get(r.user_id) ?? { points: 0, rounds: 0, wins: 0 };
        t.points += r.points;
        t.rounds++;
        if (r.won) t.wins++;
        tot.set(r.user_id, t);
      }
      const rows = [...tot]
        .map(([id, t]) => ({ id, p: sb.lbPlayers.get(id), ...t }))
        .filter((x) => x.p && (x.p.shown || x.id === uid) && (!friends || x.id === uid || friends.includes(x.p.fpub)))
        .sort((a, b) => b.points - a.points)
        .map((x, i, all) => ({ rank: all.findIndex((y) => y.points === x.points) + 1, name: x.p.name, avatar: x.p.avatar, color: x.p.color, points: x.points, rounds: x.rounds, wins: x.wins, me: x.id === uid }));
      return json(200, rows);
    }
    return json(404, { message: 'not mocked: ' + url.pathname });
  });
}

await step('accounts: sign up on one phone, sign in on a new phone and get the same profile and friend key', async () => {
  const E = await phone(browser, { name: 'Eve', pos: CENTRE, base: srv.url, query: q, errors, scale: SCALE });
  await fakeSupabase(E.context);
  // Welcome screen offers "Create account"; signing up carries on to the profile step.
  await E.page.getByRole('button', { name: 'Play without an account' }).waitFor();
  await E.shot('f-14a-welcome.png');
  await E.page.getByRole('button', { name: 'Create account' }).click();
  await E.page.locator('.account-card').getByLabel('Email').fill('eve@example.com');
  await E.page.locator('.account-card').getByLabel('Password').fill('runrunrun');
  await E.page.getByRole('button', { name: 'Make my account' }).click();
  await E.page.getByText("Who's playing?").waitFor({ timeout: 15000 });
  await onboard(E, { name: 'Eve', avatar: 2, account: true });
  // The account card lives in the You tab.
  await E.page.getByRole('button', { name: 'You', exact: true }).click();
  await E.page.getByText('Signed in as').waitFor({ timeout: 15000 });
  await E.page.locator('.account-card').scrollIntoViewIfNeeded();
  await waitFor(() => [...sb.rows.values()].some((r) => r.data?.profile?.name === 'Eve' && r.data?.fkey?.pub), { msg: 'account row saved' });
  await sleep(400);
  await E.shot('f-14-account.png');
  const evePub = await E.page.evaluate(() => window.__tq.friends().pub);

  // Leaderboards: a counted round goes up with Eve's name (never her email) and she's ranked on the board.
  await E.page.evaluate(() => {
    const a = window.__tq.app;
    const now = Date.now();
    const base = { code: 'ABC123', mode: 'classic', team: 'runner', startTeam: 'runner', winner: 'runner', reason: 'time', counted: true, tags: 1, survivedMs: 600000, distanceM: 900, topSpeed: 3, players: 3, place: 1, trail: [], playedWith: [] };
    a.history = [
      { ...base, id: 'ABC123:2:' + (now - 60000), round: 2, endedAt: now - 60000, won: true, points: 23 },
      { ...base, id: 'ABC123:1:' + (now - 900000), round: 1, endedAt: now - 900000, won: false, points: 4, counted: false },
      ...a.history,
    ];
    a.setPrefs({});
  });
  await waitFor(() => [...sb.lbRounds.values()].some((r) => r.points === 23), { msg: 'counted round sent to the leaderboard' });
  assert(![...sb.lbRounds.values()].some((r) => r.points === 4), 'uncounted round stays off the board');
  const evePlayer = [...sb.lbPlayers.values()].find((p) => p.name === 'Eve');
  assert(evePlayer && evePlayer.fpub === evePub && evePlayer.shown === true, 'board row has name, friend key and shown flag');
  assert(!JSON.stringify([...sb.lbPlayers.values(), ...sb.lbRounds.values()]).includes('example.com'), 'no email on the boards');
  await E.page.getByRole('button', { name: 'Ranks' }).click();
  await E.page.locator('.lb li.me').getByText('Eve').waitFor({ timeout: 15000 });
  const ranks = await E.page.locator('.lb li').allInnerTexts();
  assert(ranks.length === 3 && /Zed/.test(ranks[0]) && /Eve/.test(ranks[1]) && /Ola/.test(ranks[2]), 'board order: ' + JSON.stringify(ranks));
  assert(/#2/.test(await E.page.locator('.lb-me').innerText()), 'own rank shown');
  await sleep(300);
  await E.shot('f-16-leaderboard.png');
  // Friends board: just Eve until her friends have points.
  await E.page.getByRole('radio', { name: 'Friends' }).click();
  await waitFor(async () => (await E.page.locator('.lb li').count()) === 1, { msg: 'friends board shows only Eve' });
  await E.page.getByRole('radio', { name: 'All time' }).click();
  await sleep(300);
  await E.shot('f-17-leaderboard-friends.png');
  // Hiding yourself: others stop seeing you.
  await E.page.getByRole('button', { name: 'You', exact: true }).click();
  await E.page.getByText('Show me on leaderboards').click();
  await waitFor(() => [...sb.lbPlayers.values()].find((p) => p.name === 'Eve')?.shown === false, { msg: 'hidden from the boards' });

  const F = await phone(browser, { name: 'Eve2', pos: CENTRE, base: srv.url, query: q, errors, scale: SCALE });
  await fakeSupabase(F.context);
  await F.page.getByRole('button', { name: 'I already have an account' }).click();
  await F.page.locator('.account-card').getByLabel('Email').fill('eve@example.com');
  await F.page.locator('.account-card').getByLabel('Password').fill('runrunrun');
  await F.page.locator('.account-card').getByRole('button', { name: 'Sign in' }).click();
  await F.page.getByText('Play it safe').waitFor({ timeout: 15000 });
  await F.page.getByText("I'll follow these rules").click();
  await F.page.getByText("I'm 13 or older").click();
  await F.page.getByRole('button', { name: 'Next' }).click();
  await F.page.getByRole('button', { name: 'Allow location' }).click();
  await F.page.getByRole('button', { name: 'Host a game' }).waitFor();
  assert((await F.page.evaluate(() => window.__tq.app.profile.name)) === 'Eve', 'profile came from the account');
  await waitFor(() => F.page.evaluate((p) => window.__tq.friends()?.pub === p, evePub), { msg: 'friend key follows the account' });

  // Creating an account with an email that already has one: spotted, and the card switches to Sign in.
  const G = await phone(browser, { name: 'Eve3', pos: CENTRE, base: srv.url, query: q, errors, scale: SCALE });
  await fakeSupabase(G.context);
  await G.page.getByRole('button', { name: 'Create account' }).click();
  await G.page.locator('.account-card').getByLabel('Email').fill('eve@example.com');
  await G.page.locator('.account-card').getByLabel('Password').fill('wrongpass1');
  await G.page.getByRole('button', { name: 'Make my account' }).click();
  await G.page.getByText('That email already has an account').waitFor({ timeout: 15000 });
  await G.shot('f-15-account-exists.png');
  assert((await G.page.locator('.account-card').getByLabel('Email').inputValue()) === 'eve@example.com', 'email kept');
  // Forgot password: its own pop-up with the email filled in, then a reminder to look in spam.
  await G.page.getByRole('button', { name: 'Forgot password?' }).click();
  const forgot = G.page.locator('.forgot-sheet');
  assert((await forgot.getByLabel('Email').inputValue()) === 'eve@example.com', 'reset pop-up has the email');
  await sleep(500);
  await G.shot('f-15b-forgot.png');
  await forgot.getByRole('button', { name: 'Send reset link' }).click();
  await forgot.getByText('spam').waitFor({ timeout: 15000 });
  assert(sb.recover?.includes('eve@example.com'), 'reset email asked for');
  await sleep(500);
  await G.shot('f-15c-forgot-sent.png');
  await forgot.getByRole('button', { name: 'Done' }).click();
  await forgot.waitFor({ state: 'detached' });
  await G.page.locator('.account-card').getByLabel('Password').fill('runrunrun');
  await G.page.locator('.account-card').getByRole('button', { name: 'Sign in' }).click();
  await G.page.getByText('Play it safe').waitFor({ timeout: 15000 });
});

const bad = errors.filter((e) => !/WebSocket|ERR_CONNECTION|net::|navigator.vibrate|supabase/.test(e));
assert(bad.length === 0, 'no page errors:\n' + bad.join('\n'));
// Friend messages and game traffic carry only routing fields and ciphertext; names never show.
const OPAQUE = /^[A-Za-z0-9+/=]+$/;
for (const raw of relay.captured) {
  const w = JSON.parse(JSON.parse(raw).content);
  for (const [k, val] of Object.entries(w)) {
    assert(['v', 'k', 'pid', 'pub', 'hpub', 'to', 's', 'aud', 'ep', 'd', 'a', 'r', 'from'].includes(k), `unexpected field "${k}" on the wire`);
    if (['d', 'a', 'r', 'from'].includes(k)) assert(typeof val === 'string' && OPAQUE.test(val), `${k} is opaque`);
  }
}
const all = relay.captured.join('\n');
for (const word of ['"Amy"', '"Ben"', '"Cat"', 'Hyde Park']) assert(!all.includes(word), `${word} is not visible on the relay`);
console.log(`\n${passed} steps passed.`);
await browser.close();
await relay.close();
srv.close?.();
process.exit(0);
