// Text to SVG path data with opentype.js, so the logos carry their lettering as shapes and need no fonts.
import opentype from 'opentype.js';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const cache = {};

/** Load a font file from an @fontsource package (WOFF, which opentype.js reads). */
export function font(pkg, file) {
  if (!cache[file]) {
    const dir = dirname(require.resolve(`@fontsource/${pkg}/package.json`));
    const buf = readFileSync(join(dir, 'files', file));
    cache[file] = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  }
  return cache[file];
}

/** Lay out one line: baseline at y, starting at x or centred on cx. Returns { d, width }. */
export function text(f, str, { size, x = 0, y = 0, cx = null, tracking = 0 }) {
  const scale = size / f.unitsPerEm;
  const glyphs = f.stringToGlyphs(str);
  const adv = [];
  let width = 0;
  for (let i = 0; i < glyphs.length; i++) {
    let a = glyphs[i].advanceWidth * scale;
    if (i < glyphs.length - 1) a += f.getKerningValue(glyphs[i], glyphs[i + 1]) * scale + tracking;
    adv.push(a);
    width += a;
  }
  let px = cx != null ? cx - width / 2 : x;
  const path = new opentype.Path();
  for (let i = 0; i < glyphs.length; i++) {
    path.extend(glyphs[i].getPath(px, y, size));
    px += adv[i];
  }
  return { d: path.toPathData(1), width };
}
