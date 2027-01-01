// Draws every caption and the end card as see-through pictures, for edit.py to lay over the footage.
//
//   node captions.mjs <list.json> <folder>      list.json comes from edit.py
//
// The lettering is TikTok Sans (free, OFL), with the black edge people use on their own videos.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [list, out] = process.argv.slice(2);
const FONT = process.env.FONT_DIR ?? join(dirname(fileURLToPath(import.meta.url)), '../../node_modules/@fontsource/tiktok-sans/files');
const BRAND = join(dirname(fileURLToPath(import.meta.url)), '../../src/client/brand');
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const face = (w) => `@font-face{font-family:TT;font-weight:${w};src:url(data:font/woff2;base64,${readFileSync(join(FONT, `tiktok-sans-latin-${w}-normal.woff2`)).toString('base64')})}`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** *word* stands out (yellow); ~word~ is the taggers' pink; ^word^ is the runners' blue; | is a new line. */
const mark = (s) =>
  esc(s)
    .replace(/\*([^*]+)\*/g, '<b class="y">$1</b>')
    .replace(/~([^~]+)~/g, '<b class="p">$1</b>')
    .replace(/\^([^^]+)\^/g, '<b class="c">$1</b>')
    .replace(/\|/g, '<br>');

const CSS = `${[600, 700, 800, 900].map(face).join('')}
*{margin:0;box-sizing:border-box}
body{background:transparent;font-family:TT,'Noto Color Emoji';-webkit-font-smoothing:antialiased}
.item{display:inline-block;padding:34px 40px 40px;text-align:center;max-width:1010px;color:#fff;letter-spacing:-.4px}
.item b{font-weight:inherit}
.y{color:#ffe04a}.p{color:#ff6d8f}.c{color:#58dcff}
.say,.text{font-weight:800;line-height:1.12;paint-order:stroke fill;-webkit-text-stroke:13px #000;stroke-linejoin:round;text-shadow:0 5px 16px rgba(0,0,0,.35)}
.say{font-size:74px}
.text{font-size:66px}
.big{font-size:104px;font-weight:900}
.box{font-weight:700;font-size:54px;line-height:1.62}
.box span{background:#fff;color:#0b0b0b;border-radius:16px;padding:9px 24px 11px;box-decoration-break:clone;-webkit-box-decoration-break:clone}
.box .p{color:#d81b4c}.box .c{color:#0a72c9}
.end{width:1080px;max-width:none;height:1920px;padding:0;position:relative;display:block}
.end .logo{position:absolute;left:190px;top:330px;width:700px;filter:drop-shadow(0 12px 40px rgba(0,0,0,.55))}
.end .l1{position:absolute;left:0;right:0;top:850px;font-size:82px;font-weight:900;letter-spacing:-1px;text-shadow:0 4px 26px rgba(0,0,0,.6)}
.end .qr{position:absolute;left:370px;top:1000px;width:340px;height:340px;border-radius:34px;background:#fff;padding:24px;box-shadow:0 16px 50px rgba(0,0,0,.45)}
.end .qr svg{width:100%;height:100%;display:block}
.end .l2{position:absolute;left:0;right:0;top:1376px;font-size:50px;font-weight:700;text-shadow:0 3px 20px rgba(0,0,0,.7)}
`;

const items = JSON.parse(readFileSync(list, 'utf8'));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
const logo = readFileSync(join(BRAND, 'crest.svg'), 'utf8').replace('<svg ', '<svg class="logo" ');
await page.setContent(`<style>${CSS}</style><div id="at"></div>`);
await page.evaluate(() => Promise.all([600, 700, 800, 900].map((w) => document.fonts.load(`${w} 60px TT`))));
const sizes = {};
for (const it of items) {
  const html =
    it.style === 'end'
      ? `<div class="item end">${logo}<div class="l1">${mark(it.text)}</div><div class="qr">${it.qr}</div><div class="l2">${mark(it.sub)}</div></div>`
      : `<div class="item ${it.style}${it.big ? ' big' : ''}">${it.style === 'box' ? `<span>${mark(it.text)}</span>` : mark(it.text)}</div>`;
  await page.evaluate((h) => (document.getElementById('at').innerHTML = h), html);
  const el = page.locator('.item');
  const b = await el.boundingBox();
  await el.screenshot({ path: join(out, `${it.id}.png`), omitBackground: true });
  sizes[it.id] = { w: Math.ceil(b.width), h: Math.ceil(b.height) };
}
writeFileSync(join(out, 'sizes.json'), JSON.stringify(sizes));
await browser.close();
