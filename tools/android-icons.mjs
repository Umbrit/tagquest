// Renders the Android app's icons from the Crest logo: adaptive launcher icon layers (background, foreground,
// monochrome for themed icons; the foreground doubles as the launch screen icon) and the status-bar notification icon.
// Run: node tools/android-icons.mjs   (uses the pre-installed Playwright Chromium, like make-icons.mjs)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crestIcon } from './brand/logos.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const res = join(root, 'android-app', 'android', 'app', 'src', 'main', 'res');
const b64 = (s) => Buffer.from(s).toString('base64');

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

// Adaptive icons are 108 dp; launchers show the middle 72 dp and may cut it to a circle 66 dp across.
// crestIcon's art at scale 0.8 fits an 80% circle, so 0.61 keeps it inside the 61% (66/108) safe circle.
const full = crestIcon({ rx: 0, art: 0.61 });
const noTile = (svg) => svg.replace(/<rect [^>]*\/>/, '').replace(/<circle [^>]*\/>/, '');
const foreground = noTile(full);
const background = crestIcon({ rx: 0 }).replace(/<g transform[\s\S]*<\/g>/, '');
// Notification icon: the crest's outline in white, filling the 24 dp icon.
const notification = noTile(crestIcon({ rx: 0, art: 1.42 }));

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });

async function png(svg, size, file, { white = false } = {}) {
  mkdirSync(dirname(file), { recursive: true });
  await page.setViewportSize({ width: size, height: size });
  const filter = white ? 'filter:brightness(0) invert(1);' : '';
  await page.setContent(
    `<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${b64(svg)}" width="${size}" height="${size}" style="display:block;${filter}"></body></html>`,
  );
  await page.waitForTimeout(50);
  await page.screenshot({ path: file, omitBackground: true });
}

for (const [d, k] of Object.entries(DENSITIES)) {
  const s = Math.round(108 * k);
  await png(background, s, join(res, `mipmap-${d}`, 'ic_launcher_background.png'));
  await png(foreground, s, join(res, `mipmap-${d}`, 'ic_launcher_foreground.png'));
  await png(foreground, s, join(res, `mipmap-${d}`, 'ic_launcher_monochrome.png'), { white: true });
  await png(notification, Math.round(24 * k), join(res, `drawable-${d}`, 'ic_stat_tagquest.png'), { white: true });
}

// A preview of the launcher icon as a circle and a rounded square, for checking by eye.
if (process.argv.includes('--preview')) {
  const out = process.argv[process.argv.indexOf('--preview') + 1];
  await page.setViewportSize({ width: 760, height: 260 });
  const layer = (svg) => `url(data:image/svg+xml;base64,${b64(svg)})`;
  const icon = (r) =>
    `<div style="width:216px;height:216px;border-radius:${r};overflow:hidden;background:${layer(foreground)} center/324px,${layer(background)} center/324px"></div>`;
  await page.setContent(
    `<html><body style="margin:0;background:#dfe6f3;display:flex;gap:22px;align-items:center;justify-content:center;height:260px">${icon('50%')}${icon('28%')}<div style="width:96px;height:96px;background:#333;display:flex;align-items:center;justify-content:center"><img src="data:image/svg+xml;base64,${b64(notification)}" width="72" height="72" style="filter:brightness(0) invert(1)"></div><div style="width:216px;height:216px;border-radius:50%;background:#071233;display:flex;align-items:center;justify-content:center;overflow:hidden"><img src="data:image/svg+xml;base64,${b64(foreground)}" width="324" height="324"></div></body></html>`,
  );
  await page.waitForTimeout(100);
  await page.screenshot({ path: out });
}

await browser.close();
console.log('Android icons written to', res);
