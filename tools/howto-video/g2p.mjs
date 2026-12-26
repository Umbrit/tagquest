// Words to phonemes, in the alphabet the Kokoro voice speaks (British English).
//   node g2p.mjs <folder of the misaki-js package>  < [{"text":"…"}]  > [{"text":"…","ph":"…"}]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const dir = process.argv[2];
const { fromDir } = await import(pathToFileURL(`${dir}/src/node.js`).href);
const toPhonemes = await fromDir(`${dir}/data/`)('gb');
/** Names the dictionary says differently from how people here say them. */
const FIX = [['ˈɑːvə', 'ˈAvə']]; // Ava: "AY-vuh"
const lines = JSON.parse(readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify(lines.map((l) => ({ ...l, ph: FIX.reduce((p, [a, b]) => p.replaceAll(a, b), toPhonemes(l.text)) }))));
