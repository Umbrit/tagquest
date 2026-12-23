// Wire format for serverless (relay) games. Everything private is sealed (AES-GCM) before it
// leaves the phone; relays only ever see random ids and ciphertext.
import type { Command, CommandResult, Fix, PlayerView, Profile, Replay } from '../engine/types';

export const PROTOCOL = 1;

/** Join request, sealed with the room key derived from the game code. */
export interface HelloBody {
  profile: Profile;
  seasonPts?: number;
  /** Secret from a previous welcome, to rejoin the same seat from a new key. */
  resume?: string;
  app?: string;
  /** Join only to watch. */
  watch?: boolean;
  /** Friend key, so other players can add this one as a friend. */
  fpub?: string;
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
  /** Goodbye: 'removed' (taken out), 'denied' (not let in), anything else means the game is over. */
  bye?: string;
  /** The finished round's routes and tags, sent once per round. */
  replay?: Replay;
}

/** The host's voice broadcast: a short clip every phone in the game plays (sealed with the everyone key 'E'). */
export interface VoiceBody {
  mime: string;
  data: string;
  dur: number;
}

/**
 * Team voice chat signalling (WebRTC), sealed with the sender's team key so only teammates can read it.
 *  here:   "I'm in the call" (sent on joining and every few seconds while in it; `to` answers one newcomer).
 *  bye:    left the call.
 *  offer / answer: the session description for one pair of phones (with every ICE candidate already in it).
 * `n` is the sender's call id (new on every join); `rn` is the call id of the phone it is talking to.
 */
export interface SignalBody {
  t: 'here' | 'bye' | 'offer' | 'answer';
  n: string;
  to?: string;
  rn?: string;
  sdp?: string;
  muted?: boolean;
}

export type Wire =
  | { v: 1; k: 'h'; pid: string; pub: string; d: string }
  | { v: 1; k: 'w'; to: string; hpub: string; d: string }
  | { v: 1; k: 'c'; pid: string; d: string }
  | { v: 1; k: 'f'; s: number; to: Record<string, string> }
  | { v: 1; k: 'p'; pid: string; aud?: string; ep?: number; a?: string; r?: string }
  | { v: 1; k: 'v'; pid: string; aud: string; ep: number; a: string }
  | { v: 1; k: 's'; pid: string; aud: string; ep: number; a: string }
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
