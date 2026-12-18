// Renders the Tag Quest logos to PNG icons (app icons, maskable icon, Apple touch icon, favicons) and the share image.
// Run: npm run icons   (logos.mjs writes src/client/brand first; uses the pre-installed Playwright Chromium)
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crestIcon } from './brand/logos.mjs';

// Playwright is pre-installed globally in CI and dev containers; load it through require.
const { chromium } = createRequire(import.meta.url)('playwright');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const brand = join(root, 'src', 'client', 'brand');
const out = join(root, 'public', 'icons');
mkdirSync(out, { recursive: true });

const read = (f) => readFileSync(join(brand, f), 'utf8');
const b64 = (s) => Buffer.from(s).toString('base64');

// SVG icons: the full crest icon for installs, the simpler shield for browser tabs.
copyFileSync(join(brand, 'icon.svg'), join(out, 'icon.svg'));
copyFileSync(join(brand, 'favicon.svg'), join(out, 'favicon.svg'));

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });

async function png(svg, size, file, bg = 'transparent') {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:${bg}"><img src="data:image/svg+xml;base64,${b64(svg)}" width="${size}" height="${size}" style="display:block"></body></html>`);
  await page.waitForTimeout(50);
  await page.screenshot({ path: join(out, file), omitBackground: bg === 'transparent' });
}

await png(read('icon.svg'), 192, 'icon-192.png');
await png(read('icon.svg'), 512, 'icon-512.png');
// Maskable: full-bleed tile, artwork shrunk into the 80% safe circle.
await png(crestIcon({ rx: 0, art: 0.8 }), 512, 'maskable-512.png');
// iOS rounds the corners itself.
await png(crestIcon({ rx: 0 }), 180, 'apple-touch-icon.png');
await png(read('favicon.svg'), 32, 'favicon-32.png');

// Share image (1200 x 630): the banner logo, which is the landscape logo.
const font = (pkg, file) => readFileSync(join(root, 'node_modules', '@fontsource-variable', pkg, 'files', file)).toString('base64');
await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(`<html><head><style>
@font-face{font-family:Inter;font-weight:100 900;src:url(data:font/woff2;base64,${font('inter', 'inter-latin-wght-normal.woff2')}) format('woff2')}
body{margin:0;width:1200px;height:630px;overflow:hidden;box-sizing:border-box;color:#fff;font-family:Inter,sans-serif;
background:radial-gradient(70% 90% at 50% 42%,#173A8F 0%,rgba(23,58,143,0) 70%),linear-gradient(165deg,#0B1F5C 0%,#071233 70%);
display:flex;flex-direction:column;align-items:center;justify-content:center;gap:34px;position:relative}
.rings{position:absolute;inset:0;background:repeating-radial-gradient(circle at 50% 44%,rgba(143,227,255,0) 0 118px,rgba(143,227,255,0.07) 118px 121px)}
img{position:relative;width:940px;height:auto;display:block}
p{position:relative;margin:0;font-weight:600;font-size:36px;letter-spacing:.2px;color:#C9DAFF}
</style></head><body><div class="rings"></div>
<img src="data:image/svg+xml;base64,${b64(read('banner.svg'))}" alt="">
<p>Real-world tag, refereed by your phone.</p></body></html>`);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(100);
await page.screenshot({ path: join(out, 'og.jpg'), type: 'jpeg', quality: 88 });

await browser.close();
console.log('icons written to', out);
