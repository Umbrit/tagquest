// Builds the Tag Quest logos as self-contained SVGs (lettering converted to shapes, so no fonts needed).
//   Crest   = the main logo: square and portrait spots, the app icon, the welcome screen, round cards.
//   Tactical = the banner logo: landscape and wide spots, headers, link previews.
// Run: npm run icons   (writes src/client/brand/*, then make-icons.mjs renders the PNG icons and share image)
// Lettering: Russo One, Saira Condensed, Black Ops One and Bebas Neue (all SIL Open Font License).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { font, text } from './text.mjs';

const F = {
  russo: () => font('russo-one', 'russo-one-latin-400-normal.woff'),
  saira: () => font('saira-condensed', 'saira-condensed-latin-900-normal.woff'),
  ops: () => font('black-ops-one', 'black-ops-one-latin-400-normal.woff'),
  bebas: () => font('bebas-neue', 'bebas-neue-latin-400-normal.woff'),
};

export const NAVY = '#071233';
const SHIELD = 'M360 96L500 66L640 96L640 262Q640 372 500 444Q360 372 360 262Z';
const BLADES = [
  [[372, 150], [246, 104], [196, 150], [372, 206]],
  [[372, 214], [214, 186], [172, 236], [372, 268]],
  [[372, 276], [232, 270], [204, 316], [372, 326]],
];

function star(cx, cy, r, inner = 0.45) {
  let p = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * inner : r;
    p += `${i ? 'L' : 'M'}${(cx + rr * Math.cos(a)).toFixed(1)} ${(cy + rr * Math.sin(a)).toFixed(1)}`;
  }
  return p + 'Z';
}

const crestDefs = (id) => `<linearGradient id="${id}-sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4D86FF"/><stop offset="1" stop-color="#0F2A8A"/></linearGradient>
<linearGradient id="${id}-wing" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E6F8FF"/><stop offset="1" stop-color="#19D3FF"/></linearGradient>
<linearGradient id="${id}-bolt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE680"/><stop offset="1" stop-color="#FFA000"/></linearGradient>
<linearGradient id="${id}-txt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#CFEFFF"/></linearGradient>
<clipPath id="${id}-shclip"><path d="${SHIELD}"/></clipPath>`;

const wings = (id) =>
  [false, true]
    .map((m) =>
      BLADES.map((b) => `<path d="M${b.map(([x, y]) => `${m ? 1000 - x : x} ${y}`).join('L')}Z" fill="url(#${id}-wing)" stroke="${NAVY}" stroke-width="16" stroke-linejoin="round" paint-order="stroke"/>`).join(''),
    )
    .join('');

/** The shield with the lightning strike and the TQ monogram (crest coordinates, 1000 wide). */
function shield(id) {
  const tq = text(F.russo(), 'TQ', { size: 196, cx: 500, y: 318, tracking: -6 });
  return `<path d="${SHIELD}" fill="${NAVY}" stroke="${NAVY}" stroke-width="44" stroke-linejoin="round"/>
<path d="${SHIELD}" fill="url(#${id}-sh)" stroke="#FFFFFF" stroke-width="12" stroke-linejoin="round" paint-order="stroke"/>
<path d="M500 66L640 96L640 262Q640 372 500 444Z" fill="#000000" opacity="0.16" clip-path="url(#${id}-shclip)"/>
<path d="M586 70L452 262L522 262L462 452L628 214L550 214L630 70Z" fill="url(#${id}-bolt)" stroke="${NAVY}" stroke-width="10" stroke-linejoin="round" clip-path="url(#${id}-shclip)"/>
<g transform="skewX(-8) translate(38 0)">
<path d="${tq.d}" fill="${NAVY}" stroke="${NAVY}" stroke-width="26" stroke-linejoin="round" transform="translate(0 8)"/>
<path d="${tq.d}" fill="url(#${id}-txt)" stroke="${NAVY}" stroke-width="14" stroke-linejoin="round" paint-order="stroke"/>
</g>`;
}

const stars = (id, big, small, y0, y1, dx, sw) => `<path d="${star(500, y0, big)}" fill="url(#${id}-bolt)" stroke="${NAVY}" stroke-width="${sw + 1}" stroke-linejoin="round" paint-order="stroke"/>
<path d="${star(500 - dx, y1, small)}" fill="url(#${id}-bolt)" stroke="${NAVY}" stroke-width="${sw}" stroke-linejoin="round" paint-order="stroke"/>
<path d="${star(500 + dx, y1, small)}" fill="url(#${id}-bolt)" stroke="${NAVY}" stroke-width="${sw}" stroke-linejoin="round" paint-order="stroke"/>`;

/** The main logo: winged shield, TQ monogram, lightning strike, stars and the TAG QUEST banner. */
export function crestLogo() {
  const id = 'tqc';
  const banner = text(F.saira(), 'TAG QUEST', { size: 92, cx: 500, y: 470, tracking: 6 });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 560">
<defs>
${crestDefs(id)}
<linearGradient id="${id}-ban" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF7A9C"/><stop offset="1" stop-color="#E02D5C"/></linearGradient>
</defs>
${wings(id)}
${shield(id)}
${stars(id, 26, 18, 34, 50, 60, 7)}
<path d="M140 400L232 400L232 500L140 500L170 450Z" fill="#B0204A" stroke="${NAVY}" stroke-width="14" stroke-linejoin="round" paint-order="stroke"/>
<path d="M860 400L768 400L768 500L860 500L830 450Z" fill="#B0204A" stroke="${NAVY}" stroke-width="14" stroke-linejoin="round" paint-order="stroke"/>
<path d="M200 386L800 386L826 436L800 486L200 486L174 436Z" fill="url(#${id}-ban)" stroke="${NAVY}" stroke-width="16" stroke-linejoin="round" paint-order="stroke"/>
<path d="M200 386L800 386L812 409L188 409Z" fill="#FFFFFF" opacity="0.22"/>
<g transform="skewX(-10) translate(80 0)">
<path d="${banner.d}" fill="${NAVY}" transform="translate(0 6)"/>
<path d="${banner.d}" fill="#FFFFFF" stroke="${NAVY}" stroke-width="10" stroke-linejoin="round" paint-order="stroke"/>
</g>
</svg>`;
}

/**
 * The app icon: the crest (no banner) on a blue tile, 512 x 512.
 * rx: corner radius (0 for full-bleed icons the system masks itself). art: extra scale for the artwork (maskable safe zone).
 */
export function crestIcon({ rx = 116, art = 1 } = {}) {
  const id = 'tqi';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<defs>
<linearGradient id="${id}-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2F6BFF"/><stop offset="1" stop-color="#0B1F5C"/></linearGradient>
<radialGradient id="${id}-glow" cx="0.5" cy="0.45" r="0.5"><stop offset="0" stop-color="#5CC8FF" stop-opacity="0.55"/><stop offset="1" stop-color="#5CC8FF" stop-opacity="0"/></radialGradient>
${crestDefs(id)}
</defs>
<rect width="512" height="512" rx="${rx}" fill="url(#${id}-bg)"/>
<circle cx="256" cy="236" r="230" fill="url(#${id}-glow)"/>
<g transform="translate(256 262) scale(${(0.66 * art).toFixed(4)}) translate(-500 -252)">
${wings(id)}
${shield(id)}
${stars(id, 30, 20, 26, 44, 68, 8)}
</g>
</svg>`;
}

/** A simpler icon for browser tabs (16 to 32 px): the shield alone, filling the tile. */
export function crestFavicon() {
  const id = 'tqf';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<defs>
<linearGradient id="${id}-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2F6BFF"/><stop offset="1" stop-color="#0B1F5C"/></linearGradient>
${crestDefs(id)}
</defs>
<rect width="512" height="512" rx="116" fill="url(#${id}-bg)"/>
<g transform="translate(256 262) scale(0.98) translate(-500 -255)">
${shield(id)}
</g>
</svg>`;
}

/** The banner logo: TAG QUEST with the Q as a scope locked on target. kicker adds HIDE • HUNT • TAG above. */
export function tacticalLogo({ kicker = true } = {}) {
  const id = 'tqt';
  const size = 132;
  const base = 330;
  const ops = F.ops();
  const probeL = text(ops, 'TAG', { size, x: 0, y: base, tracking: 4 });
  const probeR = text(ops, 'UEST', { size, x: 0, y: base, tracking: 4 });
  const gapL = 44,
    qW = 196,
    total = probeL.width + gapL + qW + probeR.width;
  const x0 = (1000 - total) / 2 + 20;
  const left = text(ops, 'TAG', { size, x: x0, y: base, tracking: 4 });
  const right = text(ops, 'UEST', { size, x: x0 + probeL.width + gapL + qW, y: base, tracking: 4 });
  const qx = x0 + probeL.width + gapL + qW / 2 - 8;
  const qy = base - size * 0.37;
  const cx0 = x0 - 30;
  let top = '';
  if (kicker) {
    const kick = text(F.bebas(), 'HIDE  •  HUNT  •  TAG', { size: 46, cx: 500, y: 120, tracking: 10 });
    top = `<path d="${kick.d}" fill="#5CC8FF"/>
<path d="M150 104H${(500 - kick.width / 2 - 20).toFixed(0)}M${(500 + kick.width / 2 + 20).toFixed(0)} 104H850" stroke="#5CC8FF" stroke-width="5" opacity="0.7"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 480">
<defs>
<linearGradient id="${id}-s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="0.55" stop-color="#DCE7FF"/><stop offset="1" stop-color="#8FB4FF"/></linearGradient>
<linearGradient id="${id}-bar" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2F6BFF"/><stop offset="1" stop-color="#19D3FF"/></linearGradient>
</defs>
${top}
<g transform="skewX(-7) translate(36 0)">
<g fill="#19D3FF"><path d="M${cx0 - 16} 236L${cx0 + 14} 266L${cx0 - 16} 296L${cx0 - 2} 296L${cx0 + 28} 266L${cx0 - 2} 236Z"/><path d="M${cx0 - 52} 236L${cx0 - 22} 266L${cx0 - 52} 296L${cx0 - 38} 296L${cx0 - 8} 266L${cx0 - 38} 236Z" opacity="0.55"/></g>
<path d="${left.d}" fill="${NAVY}" stroke="${NAVY}" stroke-width="24" stroke-linejoin="round" transform="translate(6 8)"/>
<path d="${left.d}" fill="url(#${id}-s)" stroke="${NAVY}" stroke-width="14" stroke-linejoin="round" paint-order="stroke"/>
<path d="${right.d}" fill="${NAVY}" stroke="${NAVY}" stroke-width="24" stroke-linejoin="round" transform="translate(6 8)"/>
<path d="${right.d}" fill="url(#${id}-s)" stroke="${NAVY}" stroke-width="14" stroke-linejoin="round" paint-order="stroke"/>
<g transform="translate(${qx.toFixed(1)} ${qy.toFixed(1)})">
<circle r="56" fill="none" stroke="${NAVY}" stroke-width="32"/>
<path d="M40 40L84 84" stroke="${NAVY}" stroke-width="38" stroke-linecap="round"/>
<g stroke="${NAVY}" stroke-width="24" stroke-linecap="round"><path d="M0 -86V-64"/><path d="M0 64V86"/><path d="M-86 0H-64"/><path d="M64 0H86"/></g>
<circle r="56" fill="none" stroke="url(#${id}-s)" stroke-width="15"/>
<path d="M40 40L84 84" stroke="#FFFFFF" stroke-width="21" stroke-linecap="round"/>
<g stroke="#FFFFFF" stroke-width="9" stroke-linecap="round"><path d="M0 -86V-64"/><path d="M0 64V86"/><path d="M-86 0H-64"/><path d="M64 0H86"/></g>
<circle r="30" fill="none" stroke="#FF4F7B" stroke-width="4" opacity="0.75"/>
<circle r="17" fill="#FF4F7B" stroke="${NAVY}" stroke-width="8" paint-order="stroke"/>
</g>
<path d="M${(x0 + 10).toFixed(1)} 382H${(x0 + total - 70).toFixed(1)}L${(x0 + total - 90).toFixed(1)} 410H${(x0 - 10).toFixed(1)}Z" fill="url(#${id}-bar)" stroke="${NAVY}" stroke-width="10" stroke-linejoin="round" paint-order="stroke"/>
<rect x="${(x0 + total - 56).toFixed(1)}" y="380" width="32" height="32" fill="#FF4F7B" stroke="${NAVY}" stroke-width="8" paint-order="stroke"/>
</g>
</svg>`;
}

/** Crop an SVG's viewBox to what it actually draws (measured in a browser), plus a small margin. */
async function cropped(page, svg, pad = 8) {
  const [, vx, vy, vw, vh] = svg.match(/viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/).map(Number);
  const M = 150; // look beyond the original box too
  const big = svg.replace(/viewBox="[^"]*"/, `viewBox="${vx - M} ${vy - M} ${vw + 2 * M} ${vh + 2 * M}" width="${vw + 2 * M}" height="${vh + 2 * M}"`);
  const b = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(src)));
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (data[(y * width + x) * 4 + 3] > 6) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    return { x0, y0, x1: x1 + 1, y1: y1 + 1 };
  }, big);
  const x = Math.floor(vx - M + b.x0 - pad),
    y = Math.floor(vy - M + b.y0 - pad),
    w = Math.ceil(b.x1 - b.x0 + 2 * pad),
    h = Math.ceil(b.y1 - b.y0 + 2 * pad);
  return { svg: svg.replace(/viewBox="[^"]*"/, `width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}"`), w, h };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const out = join(root, 'src', 'client', 'brand');
  mkdirSync(out, { recursive: true });
  // Playwright is pre-installed globally in CI and dev containers; load it through require.
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const crest = await cropped(page, crestLogo());
  const banner = await cropped(page, tacticalLogo({ kicker: true }));
  const compact = await cropped(page, tacticalLogo({ kicker: false }));
  await browser.close();
  writeFileSync(join(out, 'crest.svg'), crest.svg + '\n');
  writeFileSync(join(out, 'banner.svg'), banner.svg + '\n');
  writeFileSync(join(out, 'banner-compact.svg'), compact.svg + '\n');
  writeFileSync(join(out, 'icon.svg'), crestIcon() + '\n');
  writeFileSync(join(out, 'favicon.svg'), crestFavicon() + '\n');
  writeFileSync(
    join(out, 'sizes.ts'),
    `// Written by tools/brand/logos.mjs: each logo's drawn size, for aspect ratios.\nexport const LOGO_SIZE = {\n  crest: { w: ${crest.w}, h: ${crest.h} },\n  banner: { w: ${banner.w}, h: ${banner.h} },\n  bannerCompact: { w: ${compact.w}, h: ${compact.h} },\n} as const;\n`,
  );
  console.log('logos written to', out, { crest: [crest.w, crest.h], banner: [banner.w, banner.h], compact: [compact.w, compact.h] });
}
