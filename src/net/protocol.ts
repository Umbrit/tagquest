// Wire format for serverless (relay) games. Everything private is sealed (AES-GCM) before it
// leaves the phone; relays only ever see random ids and ciphertext.
import type { Command, CommandResult, Fix, PlayerView, Profile, Replay, RoomState } from '../engine/types';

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
  /** This phone can take over as referee: 1 = in a browser, 2 = in the Android app (runs with the screen off). */
  can?: number;
}

/** What the host knows about one phone, as handed to a backup. */
export interface PeerSeat {
  pub: string;
  resume: string;
  can?: number;
  /** Its latest commands and their results, so one sent again after a takeover doesn't run twice. */
  done?: [number, CommandResult][];
}

/**
 * The backup's copy of the game: everything another phone needs to carry on as the referee. It holds the game's own
 * keys, so the other phones notice nothing but a different phone answering. Routes travel separately (they're big).
 */
export interface BackupCopy {
  room: RoomState;
  key: { pub: string; jwk: JsonWebKey };
  /** Every phone in the game, the referee's own seat included. */
  peers: Record<string, PeerSeat>;
  aud: Record<string, { ep: number; k: string; members: string[] }>;
}

/** Routes so far, thinned: [referee clock, lat, lng] per player. */
export interface BackupTrails {
  round: number;
  pts: Record<string, [number, number, number][]>;
}

/**
 * Which referee a message is from. Each takeover raises the term, so when two phones both think they're refereeing
 * (the old one just woke up), everyone follows the higher one and the other steps down.
 */
export interface Term {
  term: number;
  ref: string;
}

export function outranks(a: Term, b: Term): boolean {
  return a.term > b.term || (a.term === b.term && a.ref > b.ref);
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
  /** Which referee sent this. */
  term?: number;
  ref?: string;
  /** This phone's place in the line of backups (0 = first), while it's in it. */
  bk?: number;
  copy?: BackupCopy;
  trails?: BackupTrails;
  /** The referee is leaving on purpose: take over now. */
  take?: boolean;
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
