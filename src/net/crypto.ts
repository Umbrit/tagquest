// End-to-end encryption for serverless games. Uses WebCrypto only (works in browsers and Node 20+).
//  - Room key: derived from the 6-character game code. Only used for join requests.
//  - Pairwise keys: ECDH P-256 between the host and each player, for commands and private views.
//  - Audience keys: random keys the host hands out per team, so teammates can share live
//    positions directly without anyone else (including the other team) being able to read them.

const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

export function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function hex(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  const a = new Uint8Array(new ArrayBuffer(n));
  globalThis.crypto.getRandomValues(a);
  return a;
}

export function randomId(bytes = 9): string {
  return b64(randomBytes(bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256(data: string | Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const buf = typeof data === 'string' ? enc.encode(data) : data;
  return new Uint8Array(await subtle().digest('SHA-256', buf));
}

async function hkdf(ikm: Uint8Array<ArrayBuffer>, salt: string, info: string): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', ikm, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode(salt), info: enc.encode(info) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Topic all players of a game subscribe to. Does not reveal the code. */
export async function roomTopic(code: string): Promise<string> {
  return 'tq1-' + hex(await sha256('tagquest/topic/v1/' + code.toUpperCase())).slice(0, 40);
}

export async function roomKey(code: string): Promise<CryptoKey> {
  return hkdf(enc.encode('tagquest:' + code.toUpperCase()), 'tq-room-v1', 'room');
}

export interface KeyPair {
  pub: string; // base64 raw public key
  priv: CryptoKey;
  jwk?: JsonWebKey;
}

export async function newKeyPair(): Promise<KeyPair> {
  const kp = (await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const raw = await subtle().exportKey('raw', kp.publicKey);
  const jwk = await subtle().exportKey('jwk', kp.privateKey);
  return { pub: b64(raw), priv: kp.privateKey, jwk };
}

export async function importKeyPair(pub: string, jwk: JsonWebKey): Promise<KeyPair> {
  const priv = await subtle().importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return { pub, priv, jwk };
}

/** Pairwise AES key between two parties (same result on both sides). */
export async function pairKey(mine: KeyPair, theirPub: string, context: string): Promise<CryptoKey> {
  const pub = await subtle().importKey('raw', unb64(theirPub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = await subtle().deriveBits({ name: 'ECDH', public: pub }, mine.priv, 256);
  return hkdf(new Uint8Array(bits), 'tq-pair-v1', context);
}

export async function importAesKey(raw: string): Promise<CryptoKey> {
  return subtle().importKey('raw', unb64(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export function newAesKeyRaw(): string {
  return b64(randomBytes(32));
}

const canCompress = () => typeof (globalThis as any).CompressionStream === 'function';

async function streamBytes(input: Uint8Array<ArrayBuffer>, stream: any): Promise<Uint8Array<ArrayBuffer>> {
  const body = new Blob([input]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(body).arrayBuffer());
}

/** Encrypt a JSON value. Output: base64 of [flag(1) | iv(12) | ciphertext]. flag 1 = deflated. */
export async function seal(key: CryptoKey, value: unknown): Promise<string> {
  let data: Uint8Array<ArrayBuffer> = enc.encode(JSON.stringify(value));
  let flag = 0;
  if (data.length > 600 && canCompress()) {
    data = await streamBytes(data, new (globalThis as any).CompressionStream('deflate-raw'));
    flag = 1;
  }
  const iv = randomBytes(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, data));
  const out = new Uint8Array(1 + 12 + ct.length);
  out[0] = flag;
  out.set(iv, 1);
  out.set(ct, 13);
  return b64(out);
}

export async function open<T = unknown>(key: CryptoKey, sealed: string): Promise<T> {
  const buf = unb64(sealed);
  const flag = buf[0];
  const iv = buf.slice(1, 13);
  const ct = buf.slice(13);
  let data: Uint8Array<ArrayBuffer> = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv }, key, ct));
  if (flag === 1) data = await streamBytes(data, new (globalThis as any).DecompressionStream('deflate-raw'));
  return JSON.parse(dec.decode(data)) as T;
}

/** Try to open; return undefined instead of throwing (wrong key, tampered, other team). */
export async function tryOpen<T = unknown>(key: CryptoKey | undefined, sealed: string | undefined): Promise<T | undefined> {
  if (!key || !sealed) return undefined;
  try {
    return await open<T>(key, sealed);
  } catch {
    return undefined;
  }
}
