// Builds the Tag Quest player avatars: 16 characters drawn in the logo style (navy outlines, two-tone
// shading, glossy eyes). Each is a 256 x 256 SVG with a transparent background: the app draws it on the
// player's colour inside a ringed circle, so the bottom of each character is cut off by that circle.
// Run: npm run icons   (writes src/client/brand/avatars/*.svg; the game's list of ids is AVATARS in src/engine/words.ts)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const N = '#071233';
const st = (w = 8) => `stroke="${N}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
const grad = (id, top, bottom, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`;
const mirror = (d) => d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => `${256 - Number(x)} ${y}`);
const both = (d, attrs) => `<path d="${d}" ${attrs}/><path d="${mirror(d)}" ${attrs}/>`;
/** Round eye: white, navy pupil looking (dx, dy), two glints. */
const eye = (x, y, r, dx = 0, dy = 0) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="#FFFFFF" ${st(6)}/><circle cx="${x + dx}" cy="${y + dy}" r="${(r * 0.55).toFixed(1)}" fill="${N}"/><circle cx="${(x + dx - r * 0.22).toFixed(1)}" cy="${(y + dy - r * 0.24).toFixed(1)}" r="${(r * 0.2).toFixed(1)}" fill="#FFFFFF"/>`;
const glint = (x, y, r = 4) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#FFFFFF"/>`;
/** Shoulders, cut off by the avatar circle. */
const SHOULDERS = 'M30 272 C34 216 76 198 128 198 C180 198 222 216 226 272 Z';
/** A soft light patch on the upper left of a shape. */
const shine = (d, o = 0.35) => `<path d="${d}" fill="#FFFFFF" opacity="${o}"/>`;
const svg = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><defs>${defs}</defs>${body}</svg>`;

const A = {};

// ---------------------------------------------------------------- Fox: the sly runner
A.fox = () => {
  const head = 'M128 62 C176 62 206 92 210 128 L226 150 L198 156 C188 186 160 202 128 202 C96 202 68 186 58 156 L30 150 L46 128 C50 92 80 62 128 62 Z';
  const ear = 'M60 118 L52 36 Q54 26 64 30 L120 76 Z';
  return svg(
    grad('o', '#FFB066', '#F0601A') + grad('c', '#FFFFFF', '#FFE2C4'),
    `<path d="${SHOULDERS}" fill="url(#o)" ${st()}/>
<path d="M96 272 Q94 236 108 222 Q116 234 128 220 Q140 234 148 222 Q162 236 160 272 Z" fill="url(#c)" ${st(6)}/>
${both(ear, `fill="url(#o)" ${st()}`)}
${both('M68 100 L64 50 L104 80 Z', 'fill="#FFD3BF"')}
<path d="${head}" fill="url(#o)"/>
${shine('M84 84 C100 70 122 68 140 70 C112 76 96 88 86 104 Z', 0.4)}
<path d="M128 132 C150 132 170 142 198 154 C188 182 160 200 128 200 C96 200 68 182 58 154 C86 142 106 132 128 132 Z" fill="url(#c)"/>
<path d="M128 70 L140 74 L134 112 L122 112 L116 74 Z" fill="#D9480F" opacity="0.55"/>
<path d="${head}" fill="none" ${st()}/>
<path d="M84 124 Q100 114 116 126 Q114 144 100 144 Q86 144 84 124 Z" fill="${N}"/>
<path d="M172 124 Q156 114 140 126 Q142 144 156 144 Q170 144 172 124 Z" fill="${N}"/>
${glint(105, 130, 4.5)}${glint(161, 130, 4.5)}
<path d="M80 114 L116 120 M176 114 L140 120" ${st(7)} fill="none"/>
<path d="M116 156 Q128 148 140 156 Q138 168 128 170 Q118 168 116 156 Z" fill="${N}"/>${glint(124, 155, 2.6)}
<path d="M128 170 Q127 180 116 182 M128 170 Q133 180 146 176" fill="none" ${st(5)}/>`,
  );
};

// ---------------------------------------------------------------- Ninja: the silent hider
A.ninja = () => {
  const head = 'M128 50 C174 50 206 84 206 128 C206 172 174 204 128 204 C82 204 50 172 50 128 C50 84 82 50 128 50 Z';
  return svg(
    grad('h', '#4A5072', '#1B1F33') + grad('b', '#FF7A9C', '#E02D5C') + grad('s', '#FFE0C2', '#F0B88C'),
    `<path d="${SHOULDERS}" fill="url(#h)" ${st()}/>
<path d="M200 92 Q232 74 248 92 Q228 100 212 106 Z" fill="url(#b)" ${st(6)}/>
<path d="M200 102 Q228 114 238 136 Q218 128 204 114 Z" fill="url(#b)" ${st(6)}/>
<path d="${head}" fill="url(#h)" ${st()}/>
${shine('M74 96 C86 70 108 58 132 58 C104 70 88 86 80 110 Z', 0.18)}
<path d="M56 116 Q128 98 200 116 L198 150 Q128 134 58 150 Z" fill="url(#s)" ${st(6)}/>
<path d="M54 84 Q128 62 202 84 L202 104 Q128 82 54 104 Z" fill="url(#b)" ${st(6)}/>
<path d="M78 128 Q96 116 114 128 Q96 140 78 128 Z" fill="#FFFFFF" ${st(5)}/>
<path d="M178 128 Q160 116 142 128 Q160 140 178 128 Z" fill="#FFFFFF" ${st(5)}/>
<circle cx="100" cy="128" r="6.5" fill="${N}"/><circle cx="156" cy="128" r="6.5" fill="${N}"/>${glint(98, 125, 2.4)}${glint(154, 125, 2.4)}
<path d="M76 114 L112 121 M180 114 L144 121" fill="none" ${st(7)}/>
<path d="M72 160 Q82 182 106 192" fill="none" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round" opacity="0.16"/>`,
  );
};

// ---------------------------------------------------------------- Ghost: now you see me
A.ghost = () => {
  const body = 'M128 40 C184 40 214 84 214 140 L214 226 Q200 242 188 226 Q176 210 164 226 Q152 242 140 226 Q128 210 116 226 Q104 242 92 226 Q80 210 68 226 Q56 242 42 226 L42 140 C42 84 72 40 128 40 Z';
  return svg(
    grad('g', '#FFFFFF', '#C9DEFF'),
    `<path d="M46 150 Q20 142 16 114 Q32 114 48 128 Z" fill="url(#g)" ${st(7)}/>
<path d="M210 138 Q238 118 236 90 Q220 96 208 118 Z" fill="url(#g)" ${st(7)}/>
<path d="${body}" fill="url(#g)"/>
<path d="M172 58 C200 78 214 110 214 140 L214 226 Q200 242 188 226 L188 124 C188 98 182 76 172 58 Z" fill="#8FB4FF" opacity="0.38"/>
${shine('M66 104 C70 76 92 54 120 50 C96 62 82 80 78 112 Z', 0.9)}
<path d="${body}" fill="none" ${st()}/>
<ellipse cx="100" cy="118" rx="14" ry="19" fill="${N}"/><ellipse cx="156" cy="118" rx="14" ry="19" fill="${N}"/>
${glint(95, 109, 5.5)}${glint(151, 109, 5.5)}${glint(104, 128, 2.5)}${glint(160, 128, 2.5)}
<ellipse cx="80" cy="148" rx="12" ry="7" fill="#FF8FB1" opacity="0.75"/><ellipse cx="176" cy="148" rx="12" ry="7" fill="#FF8FB1" opacity="0.75"/>
<ellipse cx="128" cy="160" rx="13" ry="16" fill="${N}"/>
<path d="M118 166 Q128 158 138 166 Q136 175 128 175 Q120 175 118 166 Z" fill="#FF7A9C"/>`,
  );
};

// ---------------------------------------------------------------- Raccoon: the masked bandit
A.raccoon = () => {
  const head = 'M128 58 C180 58 216 90 216 134 C216 174 180 202 128 202 C76 202 40 174 40 134 C40 90 76 58 128 58 Z';
  const ear = 'M62 94 Q50 42 84 44 Q104 50 108 76 Z';
  return svg(
    grad('f', '#B9C3D6', '#6D7892') + grad('m', '#3A4057', '#161A28'),
    `<path d="${SHOULDERS}" fill="url(#f)" ${st()}/>
${both(ear, `fill="url(#f)" ${st()}`)}
${both('M70 84 Q66 58 84 58 Q96 62 98 76 Z', 'fill="#3A4057"')}
<path d="${head}" fill="url(#f)"/>
${shine('M70 100 C80 76 104 64 130 64 C104 74 88 88 80 110 Z', 0.35)}
<path d="M118 60 L138 60 L134 100 L122 100 Z" fill="#3A4057" opacity="0.85"/>
<path d="M66 102 Q94 84 118 104 Q92 98 66 102 Z M190 102 Q162 84 138 104 Q164 98 190 102 Z" fill="#FFFFFF"/>
<path d="M128 142 C154 142 178 154 184 172 C172 192 152 202 128 202 C104 202 84 192 72 172 C78 154 102 142 128 142 Z" fill="#F4F7FC"/>
<path d="M44 124 Q64 102 100 110 Q120 116 128 124 Q136 116 156 110 Q192 102 212 124 Q206 148 176 152 Q150 154 128 140 Q106 154 80 152 Q50 148 44 124 Z" fill="url(#m)"/>
<path d="${head}" fill="none" ${st()}/>
${eye(98, 128, 12, 2, 1)}${eye(158, 128, 12, -2, 1)}
<path d="M116 160 Q128 152 140 160 Q138 170 128 172 Q118 170 116 160 Z" fill="${N}"/>${glint(124, 159, 2.4)}
<path d="M128 172 Q126 182 114 182 M128 172 Q134 182 146 178" fill="none" ${st(5)}/>`,
  );
};

// ---------------------------------------------------------------- Bunny: the sprinter
A.bunny = () => {
  const head = 'M128 74 C166 74 196 104 196 142 C196 180 166 206 128 206 C90 206 60 180 60 142 C60 104 90 74 128 74 Z';
  return svg(
    grad('w', '#FFFFFF', '#D5DFF2') + grad('j', '#3FE0FF', '#0E8FC4'),
    `<path d="${SHOULDERS}" fill="url(#j)" ${st()}/>
<path d="M92 214 L128 250 L164 214" fill="none" stroke="#FFFFFF" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M94 98 Q70 48 82 22 Q104 14 113 46 Q120 72 114 98 Z" fill="url(#w)" ${st()}/>
<path d="M96 84 Q82 50 88 32 Q100 30 104 50 Q108 70 104 86 Z" fill="#FFB3C7"/>
<path d="M144 98 Q146 58 164 40 Q182 26 204 36 Q198 54 182 62 Q166 72 166 100 Z" fill="url(#w)" ${st()}/>
<path d="M152 86 Q154 62 168 50 Q180 42 192 42 Q186 52 176 58 Q162 68 160 88 Z" fill="#FFB3C7"/>
<path d="${head}" fill="url(#w)" ${st()}/>
<path d="M62 116 Q128 92 194 116 L193 136 Q128 112 63 136 Z" fill="url(#j)" ${st(6)}/>
<path d="M66 126 Q128 103 190 126" fill="none" stroke="#FFFFFF" stroke-width="4" opacity="0.9"/>
${eye(104, 152, 13, 2, -1)}${eye(152, 152, 13, -2, -1)}
<ellipse cx="82" cy="174" rx="10" ry="6" fill="#FF8FB1" opacity="0.7"/><ellipse cx="174" cy="174" rx="10" ry="6" fill="#FF8FB1" opacity="0.7"/>
<path d="M121 168 L135 168 L128 176 Z" fill="#FF7A9C" ${st(4)}/>
<path d="M128 176 Q122 186 112 182 M128 176 Q134 186 144 182" fill="none" ${st(5)}/>
<rect x="120" y="182" width="16" height="13" rx="3" fill="#FFFFFF" ${st(4)}/><path d="M128 183 V194" ${st(3)}/>`,
  );
};

// ---------------------------------------------------------------- Wolf: the hunter
A.wolf = () => {
  const head = 'M128 58 C172 58 204 84 210 120 L222 160 L196 162 C186 188 158 204 128 204 C98 204 70 188 60 162 L34 160 L46 120 C52 84 84 58 128 58 Z';
  const ear = 'M54 108 L58 28 Q62 20 70 26 L114 72 Z';
  return svg(
    grad('f', '#9FB2D6', '#4E6088') + grad('m', '#FFFFFF', '#D6E0F0') + grad('e', '#FFE27A', '#FFAE1F'),
    `<path d="${SHOULDERS}" fill="url(#f)" ${st()}/>
<path d="M94 272 Q96 234 106 218 Q114 232 128 228 Q142 232 150 218 Q160 234 162 272 Z" fill="url(#m)" ${st(6)}/>
${both(ear, `fill="url(#f)" ${st()}`)}
${both('M64 90 L66 46 L98 74 Z', 'fill="#33415F"')}
<path d="${head}" fill="url(#f)"/>
${shine('M78 90 C92 72 112 64 134 64 C108 74 94 88 84 108 Z', 0.35)}
<path d="M128 62 L144 68 L136 112 L120 112 L112 68 Z" fill="#3C4A6B" opacity="0.55"/>
<path d="M128 136 C152 136 168 150 172 168 C164 190 148 202 128 202 C108 202 92 190 84 168 C88 150 104 136 128 136 Z" fill="url(#m)"/>
<path d="${head}" fill="none" ${st()}/>
<path d="M80 124 Q98 110 116 126 Q98 138 80 124 Z" fill="url(#e)" ${st(5)}/>
<path d="M176 124 Q158 110 140 126 Q158 138 176 124 Z" fill="url(#e)" ${st(5)}/>
<ellipse cx="100" cy="125" rx="4" ry="7.5" fill="${N}"/><ellipse cx="156" cy="125" rx="4" ry="7.5" fill="${N}"/>${glint(96, 120, 2.4)}${glint(152, 120, 2.4)}
<path d="M76 108 L116 118 M180 108 L140 118" fill="none" ${st(8)}/>
<path d="M112 160 Q128 150 144 160 Q142 174 128 176 Q114 174 112 160 Z" fill="${N}"/>${glint(122, 159, 2.8)}
<path d="M104 184 Q128 196 152 184" fill="none" ${st(5)}/>
<path d="M136 189 L144 188 L141 199 Z" fill="#FFFFFF" ${st(3)}/>`,
  );
};

// ---------------------------------------------------------------- Shark: always circling
A.shark = () => {
  const head = 'M128 58 C186 58 222 104 222 156 C222 204 180 234 128 234 C76 234 34 204 34 156 C34 104 70 58 128 58 Z';
  return svg(
    grad('s', '#7FB0F5', '#3359A6') + grad('b', '#FFFFFF', '#DCE6F5'),
    `<path d="M108 68 Q122 8 170 14 Q150 38 152 70 Z" fill="url(#s)" ${st()}/>
<path d="${head}" fill="url(#s)"/>
${shine('M62 112 C72 84 96 66 124 64 C98 78 82 96 74 124 Z', 0.35)}
<path d="M42 170 C70 158 100 154 128 154 C156 154 186 158 214 170 C206 208 170 232 128 232 C86 232 50 208 42 170 Z" fill="url(#b)"/>
<path d="${head}" fill="none" ${st()}/>
<path d="M60 166 Q128 214 196 166 Q192 182 176 194 Q128 226 80 194 Q64 182 60 166 Z" fill="${N}"/>
<path d="M68 172 L76 186 L84 178 L92 194 L100 184 L108 199 L116 188 L124 202 L132 188 L140 199 L148 184 L156 194 L164 178 L172 186 L180 172 Q128 204 68 172 Z" fill="#FFFFFF"/>
<path d="M98 210 Q128 222 158 210 Q128 214 98 210 Z" fill="#FF7A9C"/>
${eye(92, 120, 12, 3, 1)}${eye(164, 120, 12, -3, 1)}
<path d="M74 100 L108 110 M182 100 L148 110" fill="none" ${st(7)}/>
<path d="M46 136 Q42 146 46 156 M56 134 Q52 144 56 154 M210 136 Q214 146 210 156 M200 134 Q204 144 200 154" fill="none" ${st(4)}/>`,
  );
};

// ---------------------------------------------------------------- Owl: sees everything at night
A.owl = () => {
  const body = 'M128 50 C178 50 212 88 212 140 C212 196 176 236 128 236 C80 236 44 196 44 140 C44 88 78 50 128 50 Z';
  return svg(
    grad('p', '#A98BFF', '#5B3BC9') + grad('d', '#F6F1FF', '#D9CCFF') + grad('e', '#FFE27A', '#FFA51F'),
    `${both('M62 92 L46 36 L100 66 Z', `fill="url(#p)" ${st()}`)}
<path d="${body}" fill="url(#p)"/>
${shine('M68 100 C78 74 100 58 126 56 C100 70 86 86 80 112 Z', 0.3)}
${both('M48 140 Q30 192 62 230 Q80 200 78 156 Z', 'fill="#4A2DAE"')}
<path d="M100 92 C126 92 128 110 128 112 C128 110 130 92 156 92 C182 92 196 112 194 134 C192 160 170 172 156 170 C140 168 132 160 128 152 C124 160 116 168 100 170 C86 172 64 160 62 134 C60 112 74 92 100 92 Z" fill="url(#d)" ${st(6)}/>
<path d="${body}" fill="none" ${st()}/>
<circle cx="100" cy="130" r="21" fill="url(#e)" ${st(5)}/><circle cx="156" cy="130" r="21" fill="url(#e)" ${st(5)}/>
<circle cx="102" cy="131" r="11" fill="${N}"/><circle cx="154" cy="131" r="11" fill="${N}"/>${glint(98, 126, 4)}${glint(150, 126, 4)}
<path d="M72 102 L120 114 M184 102 L136 114" fill="none" ${st(7)}/>
<path d="M116 154 L140 154 L128 174 Z" fill="url(#e)" ${st(5)}/>
<path d="M104 196 l8 8 l8 -8 M136 196 l8 8 l8 -8 M120 212 l8 8 l8 -8" fill="none" stroke="#D9CCFF" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
  );
};

// ---------------------------------------------------------------- Cat: the shadow
A.cat = () => {
  const head = 'M128 60 C178 60 212 94 212 136 C212 178 176 204 128 204 C80 204 44 178 44 136 C44 94 78 60 128 60 Z';
  const ear = 'M54 114 L60 32 Q64 24 72 30 L118 72 Z';
  return svg(
    grad('k', '#4D5582', '#1A1E33') + grad('e', '#8BFFC9', '#16C47F'),
    `<path d="${SHOULDERS}" fill="url(#k)" ${st()}/>
${both(ear, `fill="url(#k)" ${st()}`)}
${both('M64 96 L68 48 L102 76 Z', 'fill="#FF8FB1"')}
<path d="${head}" fill="url(#k)" ${st()}/>
${shine('M70 104 C80 80 102 66 128 66 C104 76 88 92 80 114 Z', 0.16)}
<path d="M76 130 Q98 106 120 130 Q98 150 76 130 Z" fill="url(#e)" ${st(5)}/>
<path d="M180 130 Q158 106 136 130 Q158 150 180 130 Z" fill="url(#e)" ${st(5)}/>
<path d="M98 115 Q105 130 98 145 Q91 130 98 115 Z M158 115 Q165 130 158 145 Q151 130 158 115 Z" fill="${N}"/>
${glint(92, 124, 3.4)}${glint(152, 124, 3.4)}
<path d="M120 160 L136 160 L128 169 Z" fill="#FF8FB1"/>
<path d="M128 169 Q124 180 112 178 M128 169 Q132 180 144 178" fill="none" stroke="#C9D6EE" stroke-width="4.5" stroke-linecap="round"/>
<path d="M58 154 L94 160 M56 170 L94 168 M198 154 L162 160 M200 170 L162 168" fill="none" stroke="#C9D6EE" stroke-width="3.5" stroke-linecap="round" opacity="0.9"/>`,
  );
};

// ---------------------------------------------------------------- Spy: undercover
A.spy = () => {
  const face = 'M128 82 C164 82 188 108 188 144 C188 180 160 202 128 202 C96 202 68 180 68 144 C68 108 92 82 128 82 Z';
  return svg(
    grad('c', '#EBC889', '#B38446') + grad('s', '#FFD9B5', '#E8A574') + grad('h', '#465C9A', '#1B2550') + grad('g', '#3A4A82', '#071233'),
    `<path d="${SHOULDERS}" fill="url(#c)" ${st()}/>
<path d="M110 198 L128 240 L146 198 Z" fill="#FFFFFF" ${st(5)}/>
<path d="M123 206 L133 206 L137 238 L128 248 L119 238 Z" fill="#FF4F7B" ${st(4)}/>
<path d="M84 204 L66 164 L114 198 Z M172 204 L190 164 L142 198 Z" fill="url(#c)" ${st(6)}/>
<circle cx="66" cy="148" r="12" fill="url(#s)" ${st(6)}/><circle cx="190" cy="148" r="12" fill="url(#s)" ${st(6)}/>
<path d="${face}" fill="url(#s)" ${st()}/>
<path d="M68 104 Q70 50 128 46 Q186 50 188 104 Q128 86 68 104 Z" fill="url(#h)" ${st()}/>
<path d="M128 50 L120 72" stroke="#0B1638" stroke-width="5" stroke-linecap="round"/>
<path d="M70 96 Q128 80 186 96 L186 106 Q128 90 70 106 Z" fill="#FF4F7B"/>
<path d="M36 106 Q128 78 220 106 Q224 120 208 122 Q128 100 48 122 Q32 120 36 106 Z" fill="url(#h)" ${st()}/>
<path d="M78 128 H120 V146 A12 12 0 0 1 108 158 H90 A12 12 0 0 1 78 146 Z" fill="url(#g)" ${st(5)}/>
<path d="M136 128 H178 V146 A12 12 0 0 1 166 158 H148 A12 12 0 0 1 136 146 Z" fill="url(#g)" ${st(5)}/>
<path d="M120 135 H136" ${st(6)}/>
<path d="M86 140 L100 132 M144 140 L158 132" stroke="#8FE3FF" stroke-width="5" stroke-linecap="round"/>
<path d="M112 180 Q132 186 148 172" fill="none" ${st(5)}/>`,
  );
};

// ---------------------------------------------------------------- Robot: the tracker
A.robot = () => {
  return svg(
    grad('m', '#EEF3FB', '#8FA3CB') + grad('v', '#14286B', '#050D29') + grad('p', '#FF8FB1', '#E02D5C'),
    `<path d="${SHOULDERS}" fill="url(#m)" ${st()}/>
<rect x="100" y="216" width="56" height="30" rx="8" fill="#14286B" ${st(5)}/>
<circle cx="116" cy="231" r="5" fill="#19D3FF"/><circle cx="140" cy="231" r="5" fill="#FF4F7B"/>
<path d="M128 56 V28" ${st(6)}/>
<circle cx="128" cy="24" r="12" fill="url(#p)" ${st(5)}/>${glint(124, 20, 3.5)}
<rect x="34" y="112" width="26" height="50" rx="9" fill="#7F93BA" ${st(6)}/><rect x="196" y="112" width="26" height="50" rx="9" fill="#7F93BA" ${st(6)}/>
<rect x="52" y="56" width="152" height="144" rx="38" fill="url(#m)" ${st()}/>
${shine('M66 104 C66 80 80 66 104 64 C86 76 76 90 74 112 Z', 0.6)}
<rect x="68" y="94" width="120" height="66" rx="24" fill="url(#v)" ${st(6)}/>
<path d="M88 130 Q100 112 112 130 M144 130 Q156 112 168 130" fill="none" stroke="#19D3FF" stroke-width="16" stroke-linecap="round" opacity="0.3"/>
<path d="M88 130 Q100 112 112 130 M144 130 Q156 112 168 130" fill="none" stroke="#8FF1FF" stroke-width="7.5" stroke-linecap="round"/>
<path d="M110 146 Q128 154 146 146" fill="none" stroke="#8FF1FF" stroke-width="5" stroke-linecap="round"/>
<circle cx="72" cy="74" r="5" fill="#7F93BA" ${st(3)}/><circle cx="184" cy="74" r="5" fill="#7F93BA" ${st(3)}/>
<rect x="76" y="170" width="18" height="8" rx="4" fill="#FF8FB1"/><rect x="162" y="170" width="18" height="8" rx="4" fill="#FF8FB1"/>`,
  );
};

// ---------------------------------------------------------------- Alien: not from round here
A.alien = () => {
  const head = 'M128 50 C184 50 214 92 210 134 C206 174 168 206 128 206 C88 206 50 174 46 134 C42 92 72 50 128 50 Z';
  return svg(
    grad('g', '#9DFFB6', '#22B35E') + grad('e', '#2A3C86', '#050D29') + grad('u', '#E3EBF7', '#9DB0D3'),
    `<path d="${SHOULDERS}" fill="url(#u)" ${st()}/>
<path d="M92 200 Q128 222 164 200" fill="none" stroke="#19D3FF" stroke-width="7" stroke-linecap="round"/>
<path d="M100 64 Q88 36 74 28 M156 64 Q168 36 182 28" fill="none" ${st(6)}/>
<circle cx="72" cy="26" r="11" fill="url(#g)" ${st(5)}/><circle cx="184" cy="26" r="11" fill="url(#g)" ${st(5)}/>
<path d="${head}" fill="url(#g)" ${st()}/>
${shine('M66 106 C72 80 94 62 122 58 C98 72 84 88 78 114 Z', 0.45)}
<path d="M66 126 Q74 94 114 114 Q118 148 96 152 Q70 152 66 126 Z" fill="url(#e)" ${st(5)}/>
<path d="M190 126 Q182 94 142 114 Q138 148 160 152 Q186 152 190 126 Z" fill="url(#e)" ${st(5)}/>
<ellipse cx="88" cy="118" rx="8" ry="5" fill="#FFFFFF" transform="rotate(-25 88 118)"/><ellipse cx="160" cy="118" rx="8" ry="5" fill="#FFFFFF" transform="rotate(-25 160 118)"/>
${glint(100, 138, 2.6)}${glint(172, 138, 2.6)}
<circle cx="74" cy="164" r="6" fill="#1E9E52" opacity="0.5"/><circle cx="182" cy="164" r="6" fill="#1E9E52" opacity="0.5"/>
<path d="M114 176 Q128 186 142 176" fill="none" ${st(5)}/>`,
  );
};

// ---------------------------------------------------------------- Zombie: Infection's finest
A.zombie = () => {
  const head = 'M128 60 C176 60 208 92 208 136 C208 178 176 204 128 204 C80 204 48 178 48 136 C48 92 80 60 128 60 Z';
  return svg(
    grad('z', '#B9EE9C', '#5C9F52') + grad('h', '#4A4960', '#24232F') + grad('t', '#8F9DBD', '#56638A'),
    `<path d="${SHOULDERS}" fill="url(#t)" ${st()}/>
<path d="M92 200 L102 214 L110 202 L120 218 L128 204 L136 218 L146 202 L154 214 L164 200" fill="url(#z)" ${st(5)}/>
<path d="${head}" fill="url(#z)" ${st()}/>
${shine('M72 112 C78 90 96 76 118 72 C98 86 86 100 80 120 Z', 0.35)}
<path d="M54 116 Q48 70 88 56 Q100 36 124 48 Q142 32 164 48 Q200 52 204 100 Q188 84 172 90 Q162 70 140 80 Q124 64 108 82 Q88 72 76 92 Q60 96 54 116 Z" fill="url(#h)" ${st(6)}/>
<ellipse cx="98" cy="134" rx="22" ry="14" fill="#3E6B39" opacity="0.35"/>
${eye(98, 132, 16, 5, 3)}
<circle cx="160" cy="134" r="12" fill="#FFFFFF" ${st(6)}/><circle cx="157" cy="137" r="5" fill="${N}"/>
<path d="M146 134 Q160 116 174 134 Z" fill="url(#z)"/><path d="M146 134 Q160 124 174 134" fill="none" ${st(5)}/>
<path d="M108 98 L144 106" fill="none" ${st(4)}/><path d="M116 92 L114 104 M126 94 L124 106 M136 96 L134 108" fill="none" ${st(4)}/>
<path d="M100 172 Q128 190 160 166" fill="none" ${st(6)}/>
<rect x="114" y="176" width="11" height="10" rx="2" fill="#FFFFFF" ${st(3.5)}/><rect x="133" y="175" width="11" height="9" rx="2" fill="#FFFFFF" ${st(3.5)}/>`,
  );
};

// ---------------------------------------------------------------- Knight: on a quest
A.knight = () => {
  const helm = 'M128 52 C178 52 206 90 206 138 L206 188 Q128 218 50 188 L50 138 C50 90 78 52 128 52 Z';
  return svg(
    grad('s', '#F2F6FC', '#8193B5') + grad('p', '#FF8FB1', '#D92A57'),
    `<path d="${SHOULDERS}" fill="url(#s)" ${st()}/>
<path d="M50 224 Q128 206 206 224" fill="none" ${st(5)}/>
<circle cx="84" cy="236" r="5" fill="#6D7FA6"/><circle cx="172" cy="236" r="5" fill="#6D7FA6"/>
<path d="M118 58 Q110 18 148 10 Q182 4 198 30 Q170 26 160 46 Q154 58 148 66 Z" fill="url(#p)" ${st()}/>
<path d="${helm}" fill="url(#s)"/>
${shine('M64 112 C68 82 90 62 116 58 C94 74 80 92 76 122 Z', 0.7)}
<path d="M128 56 V108" stroke="#FFFFFF" stroke-width="6" opacity="0.6"/>
<path d="${helm}" fill="none" ${st()}/>
<path d="M62 122 Q128 106 194 122 L192 144 Q128 130 64 144 Z" fill="${N}"/>
<ellipse cx="100" cy="130" rx="15" ry="8" fill="#19D3FF" opacity="0.35"/><ellipse cx="156" cy="130" rx="15" ry="8" fill="#19D3FF" opacity="0.35"/>
<ellipse cx="100" cy="130" rx="9" ry="4.5" fill="#BFF6FF"/><ellipse cx="156" cy="130" rx="9" ry="4.5" fill="#BFF6FF"/>
<g fill="${N}"><circle cx="112" cy="166" r="3.5"/><circle cx="128" cy="168" r="3.5"/><circle cx="144" cy="166" r="3.5"/><circle cx="120" cy="180" r="3.5"/><circle cx="136" cy="180" r="3.5"/></g>
<circle cx="66" cy="158" r="5" fill="#6D7FA6"/><circle cx="190" cy="158" r="5" fill="#6D7FA6"/>`,
  );
};

// ---------------------------------------------------------------- Pirate: hunts for the drops
A.pirate = () => {
  const face = 'M128 72 C168 72 194 102 194 142 C194 180 164 204 128 204 C92 204 62 180 62 142 C62 102 88 72 128 72 Z';
  return svg(
    grad('s', '#FFD9B5', '#E8A574') + grad('r', '#FF6F93', '#D3204D') + `<clipPath id="sh"><path d="${SHOULDERS}"/></clipPath>`,
    `<path d="${SHOULDERS}" fill="#FFFFFF"/>
<g clip-path="url(#sh)" fill="none" stroke="#2F4C9E" stroke-width="11"><path d="M20 222 Q128 200 236 222"/><path d="M20 246 Q128 224 236 246"/></g>
<path d="${SHOULDERS}" fill="none" ${st()}/>
<circle cx="64" cy="148" r="12" fill="url(#s)" ${st(6)}/>
<circle cx="62" cy="170" r="8" fill="none" stroke="#FFC83D" stroke-width="5"/>
<path d="${face}" fill="url(#s)" ${st()}/>
<path d="M190 106 Q222 96 234 114 Q214 118 200 122 Z" fill="url(#r)" ${st(6)}/>
<path d="M192 118 Q218 132 222 152 Q206 142 196 128 Z" fill="url(#r)" ${st(6)}/>
<path d="M58 126 Q54 68 128 62 Q202 68 198 126 Q128 102 58 126 Z" fill="url(#r)" ${st()}/>
<g fill="#FFFFFF" opacity="0.9"><circle cx="96" cy="88" r="5"/><circle cx="128" cy="78" r="5"/><circle cx="160" cy="88" r="5"/><circle cx="112" cy="104" r="4"/><circle cx="146" cy="104" r="4"/></g>
<path d="M70 108 Q120 112 150 128 M178 126 Q190 120 196 112" fill="none" ${st(5)}/>
<path d="M144 124 Q164 116 180 128 Q178 150 162 152 Q146 150 144 124 Z" fill="${N}"/>
${eye(102, 138, 12, 2, 0)}
<path d="M86 118 Q102 110 118 118" fill="none" ${st(6)}/>
<path d="M100 170 Q128 200 160 168 Q128 182 100 170 Z" fill="${N}" ${st(4)}/>
<path d="M108 174 Q128 184 152 172 L150 178 Q128 188 110 180 Z" fill="#FFFFFF"/>
<rect x="134" y="174" width="9" height="9" rx="2" fill="#FFC83D"/>`,
  );
};

// ---------------------------------------------------------------- Astronaut: from orbit
A.astro = () => {
  const visor = 'M74 114 C74 88 98 76 128 76 C158 76 182 88 182 114 L182 142 C182 170 158 184 128 184 C98 184 74 170 74 142 Z';
  return svg(
    grad('w', '#FFFFFF', '#BFCCE3') + grad('v', '#3157C4', '#060E2E'),
    `<path d="${SHOULDERS}" fill="url(#w)" ${st()}/>
<circle cx="168" cy="236" r="11" fill="#FF4F7B" ${st(4)}/><rect x="80" y="228" width="34" height="14" rx="4" fill="#19D3FF" ${st(4)}/>
<path d="M78 208 Q128 226 178 208 L178 196 Q128 214 78 196 Z" fill="#8FA3C8" ${st(5)}/>
<rect x="200" y="104" width="18" height="40" rx="7" fill="#C9D6EE" ${st(5)}/><circle cx="209" cy="98" r="7" fill="#FF4F7B" ${st(4)}/>
<circle cx="128" cy="128" r="82" fill="url(#w)" ${st()}/>
${shine('M64 110 C68 80 92 56 122 52 C96 68 80 88 76 118 Z', 0.9)}
<path d="${visor}" fill="url(#v)" ${st(6)}/>
<path d="M90 106 Q98 90 120 88" fill="none" stroke="#FFFFFF" stroke-width="8" stroke-linecap="round" opacity="0.85"/>
<circle cx="90" cy="124" r="4.5" fill="#FFFFFF" opacity="0.85"/>
<path d="M158 146 L162 136 L166 146 L176 150 L166 154 L162 164 L158 154 L148 150 Z" fill="#8FE3FF"/>
<path d="M150 112 L152 107 L154 112 L159 114 L154 116 L152 121 L150 116 L145 114 Z" fill="#FFFFFF" opacity="0.8"/>`,
  );
};

/** Order shown in the picker, with display names. Ids are at most 8 characters (the game keeps 8). */
export const AVATAR_LIST = [
  ['fox', 'Fox'],
  ['ninja', 'Ninja'],
  ['ghost', 'Ghost'],
  ['raccoon', 'Raccoon'],
  ['bunny', 'Bunny'],
  ['wolf', 'Wolf'],
  ['shark', 'Shark'],
  ['owl', 'Owl'],
  ['cat', 'Cat'],
  ['spy', 'Spy'],
  ['robot', 'Robot'],
  ['alien', 'Alien'],
  ['zombie', 'Zombie'],
  ['knight', 'Knight'],
  ['pirate', 'Pirate'],
  ['astro', 'Astronaut'],
];

export function avatarSvg(id) {
  return A[id]();
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const out = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'client', 'brand', 'avatars');
  mkdirSync(out, { recursive: true });
  for (const [id] of AVATAR_LIST) writeFileSync(join(out, `${id}.svg`), avatarSvg(id).replace(/\n/g, '') + '\n');
  console.log('avatars written to', out, AVATAR_LIST.length);
}
