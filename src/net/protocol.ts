// Wire format for serverless (relay) games. Everything private is sealed (AES-GCM) before it
// leaves the phone; relays only ever see random ids and ciphertext.
import type { Command, CommandResult, Fix, PlayerView, Profile } from '../engine/types';

export const PROTOCOL = 1;

/** Join request, sealed with the room key derived from the game code. */
export interface HelloBody {
  profile: Profile;
  seasonPts?: number;
  /** Secret from a previous welcome, to rejoin the same seat from a new key. */
  resume?: string;
  app?: string;
}

export interface WelcomeBody {
  ok: boolean;
  error?: string;
  msg?: string;
  resume?: string;
}

export interface CmdBody {
  id: number;
  cmd: Command;
}

export interface AudKey {
  aud: string;
  ep: number;
  k: string;
}

export interface FramePayload {
  view?: PlayerView;
  acks?: { id: number; res: CommandResult }[];
  keys?: { pub: AudKey | null; read: AudKey[] };
  /** The host is closing the game. */
  bye?: string;
}

export interface VoiceBody {
  mime: string;
  data: string;
  dur: number;
}

export type Wire =
  | { v: 1; k: 'h'; pid: string; pub: string; d: string }
  | { v: 1; k: 'w'; to: string; hpub: string; d: string }
  | { v: 1; k: 'c'; pid: string; d: string }
  | { v: 1; k: 'f'; s: number; to: Record<string, string> }
  | { v: 1; k: 'p'; pid: string; aud?: string; ep?: number; a?: string; r?: string }
  | { v: 1; k: 'v'; pid: string; aud: string; ep: number; a: string }
  | { v: 1; k: 'b'; d: string };

export type PosBody = Fix;

export function parseWire(content: string): Wire | null {
  try {
    const w = JSON.parse(content);
    if (!w || w.v !== PROTOCOL || typeof w.k !== 'string') return null;
    return w as Wire;
  } catch {
    return null;
  }
}

/** Largest event content we send to a relay (most relays accept 64 KB+). */
export const MAX_EVENT_BYTES = 48_000;
