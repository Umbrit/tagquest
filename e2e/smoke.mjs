import { startServer } from './server.mjs';
import { chromium, ROOT, CENTRE, phone, onboard, sleep } from './lib.mjs';
import { startRelay } from '../tools/nostr-relay.mjs';
import { join } from 'node:path';

const srv = await startServer({ root: join(ROOT, 'dist'), port: 4173, centre: CENTRE });
const relay = startRelay({ port: 7778 });
const browser = await chromium.launch();
const errors = [];
const q = `?relays=ws://localhost:7778&tiles=${encodeURIComponent(srv.url + '/test-tiles/tiles.json')}`;
try {
  const a = await phone(browser, { name: 'A', pos: CENTRE, base: srv.url, query: q, errors, scale: 1 });
  await a.shot('smoke-0-welcome.png');
  await onboard(a, { name: 'Amy' });
  await a.shot('smoke-1-home.png');
  await a.page.getByRole('button', { name: 'Host a game' }).click();
  await a.page.locator('.lobby-code b').waitFor();
  await sleep(2500);
  await a.shot('smoke-2-lobby.png');
  console.log('code', await a.page.locator('.lobby-code b').innerText(), 'tiles served', srv.stats.tiles);
} catch (e) {
  console.error('FAILED', e);
} finally {
  console.log('errors:', errors.length ? errors.join('\n') : 'none');
  await browser.close();
  relay.close();
  await srv.close();
}
