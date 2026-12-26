// Game codes, tag codes, avatars, colours and a small profanity filter for names and Radio.

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1
export const CODE_LENGTH = 6;

const BLOCKED_IN_CODES = ['FUK', 'FUC', 'SHT', 'CNT', 'KKK', 'NZI', 'SEX', 'FAG', 'GAY', 'ASS', 'XXX', 'WTF', 'DCK', 'PNS', 'TWT', 'NGR', 'NGA'];

/** Uppercase and strip spaces/dashes. Codes never contain O, 0, I or 1, so those are left for validation to flag. */
export function normaliseCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CODE_LENGTH);
}

export function isValidCode(code: string): boolean {
  if (code.length !== CODE_LENGTH) return false;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return false;
  return true;
}

export function makeCode(rand: () => number = Math.random): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < CODE_LENGTH; i++) c += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
    if (!BLOCKED_IN_CODES.some((w) => c.includes(w))) return c;
  }
}

export function formatCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}


/**
 * Player avatars: Tag Quest's own characters, drawn by tools/brand/avatars.mjs into src/client/brand/avatars/<id>.svg.
 * The game passes the id around in the player's `emoji` field (it keeps at most 8 characters, so ids stay short).
 */
export const AVATARS = ['fox', 'ninja', 'ghost', 'raccoon', 'bunny', 'wolf', 'shark', 'owl', 'cat', 'spy', 'robot', 'alien', 'zombie', 'knight', 'pirate', 'astro'] as const;
export type AvatarId = (typeof AVATARS)[number];

export const AVATAR_NAMES: Record<AvatarId, string> = {
  fox: 'Fox',
  ninja: 'Ninja',
  ghost: 'Ghost',
  raccoon: 'Raccoon',
  bunny: 'Bunny',
  wolf: 'Wolf',
  shark: 'Shark',
  owl: 'Owl',
  cat: 'Cat',
  spy: 'Spy',
  robot: 'Robot',
  alien: 'Alien',
  zombie: 'Zombie',
  knight: 'Knight',
  pirate: 'Pirate',
  astro: 'Astronaut',
};

/** The emoji avatars of earlier versions, matched to the closest character. */
const FROM_EMOJI: Record<string, AvatarId> = {
  '🦊': 'fox', '🐺': 'wolf', '🦉': 'owl', '🐸': 'alien', '🐙': 'shark', '🦄': 'knight', '🐯': 'cat', '🐼': 'raccoon',
  '🐧': 'owl', '🦖': 'zombie', '🐝': 'bunny', '🦈': 'shark', '🐲': 'knight', '🦝': 'raccoon', '🐨': 'raccoon', '🦩': 'bunny',
  '👻': 'ghost', '👽': 'alien', '🤠': 'pirate', '🥷': 'ninja', '🧢': 'spy', '⚡': 'robot', '🔥': 'fox', '🌟': 'astro', '🤖': 'robot',
};

export function isAvatarId(v: unknown): v is AvatarId {
  return typeof v === 'string' && (AVATARS as readonly string[]).includes(v);
}

/** Any stored or received avatar value as a character id: old emoji map to their match, anything else to a steady pick. */
export function avatarId(v: string): AvatarId {
  if (isAvatarId(v)) return v;
  const known = FROM_EMOJI[v];
  if (known) return known;
  let h = 0;
  for (let i = 0; i < v.length; i++) h = (h * 31 + v.charCodeAt(i)) >>> 0;
  return AVATARS[h % AVATARS.length];
}

export const PLAYER_COLOURS = ['#3D7BFF', '#00B8D9', '#7C5CFF', '#16C47F', '#FF8A00', '#FF4D8D', '#F5C400', '#00A3A3', '#B45CFF', '#FF6B3D', '#5B8CFF', '#2EC4B6'];

export const QUEST_NAMES = [
  'Hack the bench',
  'Scan the lamppost',
  'Charge the beacon',
  'Crack the code box',
  'Fix the radio mast',
  'Plant the tracker',
  'Download the map',
  'Reboot the drone',
  'Collect the keycard',
  'Tune the antenna',
  'Unlock the cache',
  'Calibrate the compass',
];

export const QUICK_CHIPS: Record<'runner' | 'tagger' | 'spec', string[]> = {
  runner: ['On the move', 'Hiding', 'Tagger near me!', 'Split up', 'Meet at the centre', 'Zone shrinking, head in', 'All clear'],
  tagger: ['Heading to the ping', 'Cover the north', 'Cover the south', 'I see one!', 'Cut them off', 'Spread out', 'Box them in'],
  spec: ['Good luck!', 'So close!', 'Nice tag', 'Run!'],
};

// A compact filter for names and Radio: strong words match anywhere in a word, the rest only at the
// start of a word, with an allowlist so towns and normal words (Scunthorpe, cocktail) get through.
const STRONG = ['fuck', 'fuk', 'fck', 'shit', 'nigger', 'nigga', 'faggot'];
const PREFIX = [
  'cunt', 'bitch', 'bastard', 'wank', 'twat', 'prick', 'dick', 'cock', 'pussy', 'slut', 'whore', 'bollock', 'arsehole', 'asshole',
  'fag', 'retard', 'spastic', 'spaz', 'paki', 'chink', 'kike', 'tranny', 'nazi', 'rape', 'rapist', 'bellend', 'knob', 'tosser', 'minge',
  'shag', 'sht',
];
const ALLOW = ['dickens', 'cocktail', 'cockney', 'cockpit', 'cockerel', 'shaggy', 'scunthorpe', 'pakistan', 'rapeseed', 'knobble', 'prickly', 'cocky'];
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

function squash(w: string): string {
  return w
    .toLowerCase()
    .split('')
    .map((c) => LEET[c] ?? c)
    .join('')
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1+/g, '$1');
}

const dedupe = (w: string) => w.replace(/(.)\1+/g, '$1');
const STRONG_SQ = STRONG.map(dedupe);
const PREFIX_SQ = PREFIX.map(dedupe);
const ALLOW_SQ = ALLOW.map(dedupe);

function badToken(tok: string): boolean {
  const f = squash(tok);
  if (f.length < 3) return false;
  if (ALLOW_SQ.some((a) => f.startsWith(a))) return false;
  return STRONG_SQ.some((b) => f.includes(b)) || PREFIX_SQ.some((b) => f.startsWith(b));
}

export function isProfane(text: string): boolean {
  const tokens = text.split(/[^\p{L}\p{N}@$!]+/u).filter(Boolean);
  if (tokens.some(badToken)) return true;
  // catches spaced-out letters like "f u c k"
  const flat = squash(text);
  return STRONG_SQ.some((b) => flat.includes(b));
}

/** Replace profane words with stars, keeping the first letter. */
export function cleanText(text: string): string {
  return text.replace(/[\p{L}\p{N}@$!]+/gu, (word) => (badToken(word) ? word[0] + '*'.repeat(Math.max(2, word.length - 1)) : word));
}

export function cleanName(name: string, fallback = 'Player'): string {
  const n = (name || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
  if (!n || isProfane(n)) return fallback;
  return n;
}
