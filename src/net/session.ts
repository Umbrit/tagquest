// What the UI talks to. A session is one phone's seat in one game, whatever carries the data:
// HostSession (this phone runs the referee) or
// RelayClientSession (joined someone else's game over encrypted relay messages).
import type { Command, CommandResult, Fix, LivePos, PlayerView, Replay } from '../engine/types';
import type { SignalBody } from './protocol';

export type ConnState = 'connecting' | 'online' | 'waiting-host' | 'offline' | 'error' | 'closed';

export interface ConnStatus {
  state: ConnState;
  relays?: number;
  relaysTotal?: number;
  detail?: string;
  lastFrameAt?: number;
}

export interface VoiceClip {
  from: string;
  mime: string;
  data: string; // base64
  dur: number;
  at: number;
}

export interface KeyStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export class MemoryStore implements KeyStore {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

export function defaultStore(): KeyStore {
  try {
    const ls = (globalThis as any).localStorage as KeyStore | undefined;
    if (ls) {
      ls.setItem('tq.probe', '1');
      ls.removeItem('tq.probe');
      return ls;
    }
  } catch {}
  return new MemoryStore();
}

export abstract class SessionBase {
  abstract readonly kind: 'host' | 'relay';
  code: string;
  pid: string;
  view: PlayerView | null = null;
  /** The last finished round, for the replay (null until a round ends). */
  replay: Replay | null = null;
  status: ConnStatus = { state: 'connecting' };
  /** Referee clock minus local clock (ms). */
  offset = 0;
  private offsets: number[] = [];
  /** Positions received directly from teammates (fresher than the last view). */
  direct = new Map<string, LivePos>();
  /** The host's voice broadcasts (every phone plays them). */
  onVoice?: (clip: VoiceClip) => void;
  /** Team voice chat signalling from a teammate. */
  onSignal?: (from: string, body: SignalBody) => void;
  private listeners = new Set<() => void>();
  private lastEmit = 0;

  constructor(code: string, pid: string) {
    this.code = code;
    this.pid = pid;
  }

  get isHost(): boolean {
    return this.view ? this.view.hostId === this.pid : this.kind === 'host';
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  protected emit() {
    this.lastEmit = Date.now();
    for (const fn of this.listeners) {
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
    }
  }

  protected setStatus(s: Partial<ConnStatus>) {
    this.status = { ...this.status, ...s };
    this.emit();
  }

  protected acceptView(v: PlayerView) {
    const off = v.now - Date.now();
    this.offsets.push(off);
    if (this.offsets.length > 7) this.offsets.shift();
    const sorted = [...this.offsets].sort((a, b) => a - b);
    this.offset = sorted[Math.floor(sorted.length / 2)];
    this.view = v;
    // Drop direct positions for players we are no longer allowed to see.
    const allowed = new Set(v.live.map((l) => l.pid));
    for (const pid of [...this.direct.keys()]) if (!allowed.has(pid)) this.direct.delete(pid);
    this.emit();
  }

  /** Referee clock now. */
  refNow(): number {
    return Date.now() + this.offset;
  }

  /** Game clock now, derived from the last view (frozen while paused). */
  gameNow(): number {
    const v = this.view;
    if (!v || v.game < 0) return -1;
    if (v.paused || v.phase === 'over' || v.phase === 'huddle') return v.game;
    return v.game + (this.refNow() - v.now);
  }

  /** Live positions to draw: the view's list, upgraded with fresher direct messages. */
  livePositions(): LivePos[] {
    const v = this.view;
    if (!v) return [];
    return v.live.map((l) => {
      const d = this.direct.get(l.pid);
      return d && d.t > l.t ? { ...l, lat: d.lat, lng: d.lng, acc: d.acc, t: d.t, hdg: d.hdg } : l;
    });
  }

  /** The phone woke up or came back online: reconnect and catch up straight away. */
  wake(): void {}

  abstract send(cmd: Command): Promise<CommandResult>;
  abstract sendFix(fix: Fix): void;
  /** Host only: play a short clip on every phone in the game. */
  sendVoice(_clip: Omit<VoiceClip, 'from' | 'at'>): void {}
  /** The team audience this phone's voice chat belongs to right now (null: no team call, e.g. in the lobby). */
  voiceRoom(): string | null {
    return null;
  }
  /** Send team voice chat signalling to this phone's team. */
  sendSignal(_body: SignalBody): void {}
  abstract close(): void;
}
