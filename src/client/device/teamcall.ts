// Team voice chat: a live call with your own team, that anyone on the team can join or leave at any time.
//
// There is no server, so the call is peer to peer (WebRTC): every two phones in the call talk directly, with the
// audio encrypted by WebRTC itself (DTLS-SRTP). The phones find each other through the game's relays, using
// messages sealed with the team's key, so only teammates can read them (the other team never learns that a call is
// on). STUN servers tell each phone its public address; there is no TURN relay, so on a few mobile networks two
// phones can't reach each other and show "Can't connect".
import type { SessionBase } from '../../net/session';
import type { SignalBody } from '../../net/protocol';
import { randomId } from '../../net/crypto';
import { openMedia } from './media';
import { nativeApp } from './native';

export const ICE_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
/** Most phones in one team call (each phone sends its voice to every other one). */
export const MAX_IN_CALL = 10;
const HEARTBEAT_MS = 6000;
const GONE_MS = 20_000;
const ICE_WAIT_MS = 2500;
const RETRY_MS = 12_000;

export type LinkState = 'connecting' | 'connected' | 'failed';
export type JoinResult = 'ok' | 'unsupported' | 'no-mic' | 'no-room' | 'full';

interface Member {
  n: string;
  lastSeen: number;
  muted: boolean;
}

interface Link {
  rn: string;
  pc: RTCPeerConnection;
  audio?: HTMLAudioElement;
  state: LinkState;
  startedAt: number;
  offerer: boolean;
}

export interface TeamCallOptions {
  iceServers?: RTCIceServer[];
  heartbeatMs?: number;
}

export function callSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).RTCPeerConnection === 'function' && !!navigator.mediaDevices?.getUserMedia;
}

export class TeamCall {
  joined = false;
  joining = false;
  muted = false;
  /** The team audience the call belongs to (changes when your team does: you are taken out of the old call). */
  room: string | null = null;
  private n = '';
  private members = new Map<string, Member>();
  private links = new Map<string, Link>();
  private levels = new Map<string, number>();
  private stream: MediaStream | null = null;
  private timer?: ReturnType<typeof setInterval>;
  private lastBeat = 0;
  private lastReply = new Map<string, number>();
  private listeners = new Set<() => void>();
  private opts: TeamCallOptions;
  /** Set when the call ended because your team changed (for a message on screen). */
  movedOut = false;
  /** Why the microphone didn't open, after join() said 'no-mic'. */
  micError: unknown = null;

  constructor(
    private s: SessionBase,
    opts: TeamCallOptions = {},
  ) {
    this.opts = opts;
    this.room = s.voiceRoom();
    s.onSignal = (from, body) => void this.onSignal(from, body);
    this.timer = setInterval(() => this.tick(), 1000);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
    }
  }

  /** Teammates in the call now (not counting you). */
  others(): { pid: string; muted: boolean; state: LinkState | 'waiting'; speaking: boolean }[] {
    const now = Date.now();
    const out = [];
    for (const [pid, m] of this.members) {
      if (now - m.lastSeen > GONE_MS) continue;
      const l = this.links.get(pid);
      out.push({ pid, muted: m.muted, state: l ? l.state : ('waiting' as const), speaking: (this.levels.get(pid) ?? 0) > 0.02 });
    }
    return out;
  }

  /** You are talking (your mic is picking up sound). */
  speaking(): boolean {
    return (this.levels.get(this.s.pid) ?? 0) > 0.02;
  }

  async join(): Promise<JoinResult> {
    if (this.joined || this.joining) return 'ok';
    if (!callSupported()) return 'unsupported';
    this.room = this.s.voiceRoom();
    if (!this.room) return 'no-room';
    if (this.others().length >= MAX_IN_CALL - 1) return 'full';
    this.joining = true;
    this.emit();
    try {
      this.stream = await openMedia('mic', { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      this.micError = e;
      this.joining = false;
      this.emit();
      return 'no-mic';
    }
    this.joining = false;
    if (this.s.voiceRoom() !== this.room) {
      this.stopMic();
      this.emit();
      return 'no-room';
    }
    this.joined = true;
    this.movedOut = false;
    this.muted = false;
    this.n = randomId(6);
    // In the Android app: keep the mic allowed with the screen off, and play the call on the speaker.
    void nativeApp()?.voice?.({ on: true }).catch(() => {});
    this.beat();
    // Phones already in the call: the one with the smaller id calls the other.
    for (const pid of this.members.keys()) this.maybeConnect(pid);
    this.watchLevels();
    this.emit();
    return 'ok';
  }

  leave(tell = true) {
    if (!this.joined && !this.joining) return;
    if (tell && this.joined) this.s.sendSignal({ t: 'bye', n: this.n });
    this.joined = false;
    this.joining = false;
    for (const pid of [...this.links.keys()]) this.dropLink(pid);
    this.stopMic();
    this.levels.clear();
    void nativeApp()?.voice?.({ on: false }).catch(() => {});
    this.emit();
  }

  setMuted(m: boolean) {
    this.muted = m;
    for (const t of this.stream?.getAudioTracks() ?? []) t.enabled = !m;
    if (this.joined) this.beat();
    this.emit();
  }

  /** Stop for good (leaving the game). */
  close() {
    this.leave();
    clearInterval(this.timer);
    if (this.s.onSignal) this.s.onSignal = undefined;
    this.listeners.clear();
  }

  private stopMic() {
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
  }

  private beat(to?: string) {
    if (!this.joined) return;
    if (!to) this.lastBeat = Date.now();
    this.s.sendSignal({ t: 'here', n: this.n, muted: this.muted, ...(to ? { to } : {}) });
  }

  private tick() {
    const now = Date.now();
    // Your team changed (tagged, infected, round over): leave the old team's call.
    const room = this.s.voiceRoom();
    if (room !== this.room) {
      const was = this.joined;
      this.leave(false);
      this.members.clear();
      this.room = room;
      this.movedOut = was;
      this.emit();
      return;
    }
    let changed = false;
    for (const [pid, m] of this.members) {
      if (now - m.lastSeen > GONE_MS) {
        this.members.delete(pid);
        this.dropLink(pid);
        changed = true;
      }
    }
    if (this.joined) {
      if (now - this.lastBeat >= (this.opts.heartbeatMs ?? HEARTBEAT_MS)) this.beat();
      for (const [pid, l] of this.links) {
        // A call that never connected: the phone that started it tries again.
        if (l.offerer && l.state !== 'connected' && now - l.startedAt > RETRY_MS) {
          this.dropLink(pid);
          this.maybeConnect(pid);
          changed = true;
        }
      }
    }
    if (changed) this.emit();
  }

  private async onSignal(from: string, b: SignalBody) {
    const now = Date.now();
    if (b.t === 'bye') {
      const m = this.members.get(from);
      if (m && m.n === b.n) {
        this.members.delete(from);
        this.dropLink(from);
        this.emit();
      }
      return;
    }
    const known = this.members.get(from);
    if (known && known.n !== b.n) this.dropLink(from); // they left and joined again
    const fresh = !known || known.n !== b.n;
    this.members.set(from, { n: b.n, lastSeen: now, muted: !!b.muted });
    if (b.t === 'here') {
      if (this.joined) {
        // Say hello straight back to a newcomer, so they don't wait for the next heartbeat.
        if (fresh && b.to !== this.s.pid && now - (this.lastReply.get(from) ?? 0) > 3000) {
          this.lastReply.set(from, now);
          this.beat(from);
        }
        this.maybeConnect(from);
      }
      this.emit();
      return;
    }
    if (!this.joined || b.to !== this.s.pid || b.rn !== this.n || !b.sdp) return;
    if (b.t === 'offer') {
      this.dropLink(from);
      const l = this.newLink(from, b.n, false);
      try {
        await l.pc.setRemoteDescription({ type: 'offer', sdp: b.sdp });
        await l.pc.setLocalDescription(await l.pc.createAnswer());
        await iceDone(l.pc);
        if (this.links.get(from) !== l || !l.pc.localDescription) return;
        this.s.sendSignal({ t: 'answer', n: this.n, to: from, rn: b.n, sdp: l.pc.localDescription.sdp });
      } catch (e) {
        console.warn('voice: answer failed', e);
        l.state = 'failed';
      }
    } else if (b.t === 'answer') {
      const l = this.links.get(from);
      if (!l || l.rn !== b.n || l.pc.signalingState !== 'have-local-offer') return;
      try {
        await l.pc.setRemoteDescription({ type: 'answer', sdp: b.sdp });
      } catch (e) {
        console.warn('voice: answer rejected', e);
        l.state = 'failed';
      }
    }
    this.emit();
  }

  private maybeConnect(pid: string) {
    const m = this.members.get(pid);
    if (!this.joined || !m || this.links.has(pid) || !(this.s.pid < pid)) return;
    void this.offer(pid, m.n);
  }

  private async offer(pid: string, rn: string) {
    const l = this.newLink(pid, rn, true);
    try {
      await l.pc.setLocalDescription(await l.pc.createOffer());
      await iceDone(l.pc);
      if (this.links.get(pid) !== l || !l.pc.localDescription) return;
      this.s.sendSignal({ t: 'offer', n: this.n, to: pid, rn, sdp: l.pc.localDescription.sdp });
    } catch (e) {
      console.warn('voice: offer failed', e);
      l.state = 'failed';
      this.emit();
    }
  }

  private newLink(pid: string, rn: string, offerer: boolean): Link {
    const pc = new RTCPeerConnection({ iceServers: this.opts.iceServers ?? ICE_SERVERS });
    const l: Link = { rn, pc, state: 'connecting', startedAt: Date.now(), offerer };
    this.links.set(pid, l);
    for (const t of this.stream?.getAudioTracks() ?? []) pc.addTrack(t, this.stream!);
    if (!this.stream) pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.ontrack = (e) => {
      if (this.links.get(pid) !== l) return;
      const audio = l.audio ?? document.createElement('audio');
      audio.autoplay = true;
      audio.setAttribute('playsinline', '');
      audio.dataset.voice = pid;
      audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      if (!l.audio) {
        l.audio = audio;
        audio.style.display = 'none';
        document.body.appendChild(audio);
      }
      void audio.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (this.links.get(pid) !== l) return;
      const st = pc.connectionState;
      const next: LinkState = st === 'connected' ? 'connected' : st === 'failed' || st === 'closed' ? 'failed' : l.state === 'connected' && st === 'disconnected' ? 'connecting' : l.state;
      if (next !== l.state) {
        l.state = next;
        if (next === 'connecting') l.startedAt = Date.now();
        this.emit();
      }
    };
    return l;
  }

  private dropLink(pid: string) {
    const l = this.links.get(pid);
    if (!l) return;
    this.links.delete(pid);
    this.levels.delete(pid);
    try {
      l.pc.close();
    } catch {}
    if (l.audio) {
      l.audio.srcObject = null;
      l.audio.remove();
    }
  }

  // Who is talking: audio levels from each connection (and your own mic), a few times a second.
  private levelTimer?: ReturnType<typeof setInterval>;
  private watchLevels() {
    clearInterval(this.levelTimer);
    this.levelTimer = setInterval(async () => {
      if (!this.joined) return clearInterval(this.levelTimer);
      let changed = false;
      const set = (pid: string, v: number) => {
        const was = (this.levels.get(pid) ?? 0) > 0.02;
        this.levels.set(pid, v);
        if (was !== v > 0.02) changed = true;
      };
      for (const [pid, l] of this.links) {
        let level = 0;
        for (const r of l.pc.getReceivers()) for (const src of r.getSynchronizationSources?.() ?? []) if (Date.now() - src.timestamp < 1000) level = Math.max(level, src.audioLevel ?? 0);
        set(pid, level);
      }
      // Your own level, from the first connection's outgoing stats.
      const first = [...this.links.values()].find((l) => l.state === 'connected');
      if (first && !this.muted) {
        try {
          const stats = await first.pc.getStats();
          let level = 0;
          stats.forEach((r: any) => {
            if (r.type === 'media-source' && r.kind === 'audio' && typeof r.audioLevel === 'number') level = r.audioLevel;
          });
          set(this.s.pid, level);
        } catch {}
      } else set(this.s.pid, 0);
      if (changed) this.emit();
    }, 400);
  }

  /** For tests: audio bytes received from each teammate so far. */
  async debugBytes(): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const [pid, l] of this.links) {
      let n = 0;
      (await l.pc.getStats()).forEach((r: any) => {
        if (r.type === 'inbound-rtp' && r.kind === 'audio') n += r.bytesReceived ?? 0;
      });
      out[pid] = n;
    }
    return out;
  }

  /** For tests: the state of each connection. */
  debugLinks(): Record<string, LinkState> {
    return Object.fromEntries([...this.links].map(([pid, l]) => [pid, l.state]));
  }
}

/** Wait until the browser has gathered its network addresses (or a short while), so one message carries them all. */
function iceDone(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(done, ICE_WAIT_MS);
    function done() {
      clearTimeout(t);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    }
    function check() {
      if (pc.iceGatheringState === 'complete') done();
    }
    pc.addEventListener('icegatheringstatechange', check);
  });
}
