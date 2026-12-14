// Shared helpers for the browser tests.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const { chromium } = createRequire(import.meta.url)('playwright');
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const OUT = join(ROOT, 'e2e', 'out');
mkdirSync(OUT, { recursive: true });

export const CENTRE = { lat: 51.5073, lng: -0.1657 };

export function offset(p, north, east) {
  return { lat: p.lat + north / 111_320, lng: p.lng + east / (111_320 * Math.cos((p.lat * Math.PI) / 180)) };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function assert(cond, msg) {
  if (!cond) throw new Error('Assertion failed: ' + msg);
}

export async function waitFor(fn, { timeout = 20000, every = 200, msg = 'condition' } = {}) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await sleep(every);
  }
  throw new Error(`Timed out waiting for ${msg}${last instanceof Error ? ': ' + last.message : ''}`);
}

/** A phone: its own browser context with its own storage and GPS position. */
export const phones = new Set();
export async function phone(browser, { name, pos, base, query, scale = 1, errors, realTiles = false, userAgent, initScript, noGeo = false }) {
  const context = await browser.newContext({
    ...(userAgent ? { userAgent } : {}),
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: scale,
    isMobile: true,
    hasTouch: true,
    geolocation: { latitude: pos.lat, longitude: pos.lng, accuracy: 6 },
    permissions: noGeo ? ['microphone'] : ['geolocation', 'microphone'],
    locale: 'en-GB',
    timezoneId: 'Europe/London',
  });
  // The real tile host isn't reachable from the test machine: answer instantly (unless testing live).
  if (!realTiles) await context.route(/tiles\.openfreemap\.org/, (r) => r.fulfill({ status: 404, body: '' }));
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`[${name}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|404|glyph|tiles\.openfreemap/i.test(m.text())) errors.push(`[${name}] console: ${m.text()}`);
  });
  await page.goto(`${base}/${query}`);
  context.on('close', () => phones.delete(p));
  const p = {
    name,
    context,
    page,
    async move(np) {
      await context.setGeolocation({ latitude: np.lat, longitude: np.lng, accuracy: 6 });
    },
    async shot(file) {
      await page.screenshot({ path: join(OUT, file) });
    },
    async text() {
      return page.evaluate(() => document.body.innerText);
    },
    async view() {
      return page.evaluate(() => {
        const s = window.__tq?.app?.session;
        return s?.view ? JSON.parse(JSON.stringify(s.view)) : null;
      });
    },
    async send(cmd) {
      return page.evaluate((c) => window.__tq.app.session.send(c), cmd);
    },
  };
  phones.add(p);
  return p;
}

export async function onboard(p, { name, avatar = 0, account = false }) {
  const { page } = p;
  if (!account) await page.getByRole('button', { name: /^(Let's play|Play without an account)$/ }).click();
  await page.getByPlaceholder('What friends call you').fill(name);
  await page.locator('.avatar-option').nth(avatar).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByText("I'll follow these rules").click();
  await page.getByText("I'm 13 or older").click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Allow location' }).click();
  await page.getByRole('button', { name: 'Host a game' }).waitFor();
}

/** Press and hold a hold-to-confirm button. */
export async function hold(page, locator, ms = 1500) {
  await locator.scrollIntoViewIfNeeded();
  await locator.hover(); // waits until the element is visible, stable (not animating) and on top
  const box = await locator.boundingBox();
  if (!box) throw new Error('hold: element not visible');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await sleep(ms);
  await page.mouse.up();
}
