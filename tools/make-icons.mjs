// Renders the Tag Quest mark to PNG icons (app icons, maskable icon, Apple touch icon, share image).
// Run: npm run icons   (uses the pre-installed Playwright Chromium)
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Playwright is pre-installed globally in CI and dev containers; load it through require.
const { chromium } = createRequire(import.meta.url)('playwright');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'icons');
mkdirSync(out, { recursive: true });

const mark = (rx = 116) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4D86FF"/><stop offset="1" stop-color="#1133C4"/></linearGradient></defs><rect width="512" height="512" rx="${rx}" fill="url(#g)"/><path d="M318 150a118 118 0 0 1 70 70" stroke="#8FE3FF" stroke-width="30" fill="none" stroke-linecap="round"/><path d="M332 82a186 186 0 0 1 124 124" stroke="#8FE3FF" stroke-width="30" fill="none" stroke-linecap="round" opacity="0.55"/><path d="M222 108c-68 0-122 53-122 120 0 86 122 182 122 182s122-96 122-182c0-67-54-120-122-120z" fill="#fff"/><circle cx="222" cy="226" r="46" fill="#1E4FE0"/><path d="M150 436h144" stroke="#8FE3FF" stroke-width="26" stroke-linecap="round" opacity="0.9"/></svg>`;

// Maskable: full-bleed background, artwork inside the 80% safe circle.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4D86FF"/><stop offset="1" stop-color="#1133C4"/></linearGradient></defs><rect width="512" height="512" fill="url(#g)"/><g transform="translate(76 76) scale(0.703)"><path d="M318 150a118 118 0 0 1 70 70" stroke="#8FE3FF" stroke-width="30" fill="none" stroke-linecap="round"/><path d="M332 82a186 186 0 0 1 124 124" stroke="#8FE3FF" stroke-width="30" fill="none" stroke-linecap="round" opacity="0.55"/><path d="M222 108c-68 0-122 53-122 120 0 86 122 182 122 182s122-96 122-182c0-67-54-120-122-120z" fill="#fff"/><circle cx="222" cy="226" r="46" fill="#1E4FE0"/><path d="M150 436h144" stroke="#8FE3FF" stroke-width="26" stroke-linecap="round" opacity="0.9"/></g></svg>`;

writeFileSync(join(out, 'icon.svg'), mark());

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });

async function png(svg, size, file, bg = 'transparent') {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:${bg}"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${size}" height="${size}" style="display:block"></body></html>`);
  await page.waitForTimeout(50);
  await page.screenshot({ path: join(out, file), omitBackground: bg === 'transparent' });
}

await png(mark(), 192, 'icon-192.png');
await png(mark(), 512, 'icon-512.png');
await png(maskable, 512, 'maskable-512.png');
await png(mark(0), 180, 'apple-touch-icon.png');
await png(mark(), 32, 'favicon-32.png');

// Share image (1200x630)
await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(`<html><body style="margin:0;width:1200px;height:630px;overflow:hidden;font-family:'Arial Black',Arial,sans-serif;background:radial-gradient(120% 100% at 85% 0%,#2F6BFF 0%,rgba(47,107,255,0) 60%),linear-gradient(160deg,#0B1F5C,#071233);color:#fff;display:flex;align-items:center;gap:56px;padding:0 90px;box-sizing:border-box">
<img src="data:image/svg+xml;base64,${Buffer.from(mark()).toString('base64')}" width="300" height="300">
<div><div style="font-size:120px;line-height:.9;font-weight:900;letter-spacing:2px">TAG<br><span style="color:#8FE3FF">QUEST</span></div>
<div style="font:600 38px Arial,sans-serif;margin-top:28px;color:#C9DAFF">Real-world tag,<br>refereed by your phone.</div></div></body></html>`);
await page.screenshot({ path: join(out, 'og.jpg'), type: 'jpeg', quality: 86 });

await browser.close();
console.log('icons written to', out);
