// GameSession: this phone's place in one game, whatever its job. It wraps a HostSession (this phone referees) or a
// RelayClientSession (another phone does) and swaps one for the other when the referee's phone drops out and a backup
// takes over, or when a phone that was replaced comes back. The UI talks to this and never notices the swap.
import type { Command, CommandResult, Fix } from '../engine/types';
import { SessionBase, type VoiceClip } from './session';
import { HostSession, type HostOptions } from './host';
import { RelayClientSession, type ClientOptions, type ClientSeat, type Takeover } from './client';
import type { SignalBody } from './protocol';

let seq = 0;

export class GameSession extends SessionBase {
  /** Tells one game on this phone from the next. */
  readonly id = ++seq;
  cur: HostSession | RelayClientSession;
  /** Joined only to watch. */
  readonly watching: boolean;
  private opts: ClientOptions;
  private swapping?: Promise<void>;
  private ended = false;
  private unsub?: () => void;

  private constructor(cur: HostSession | RelayClientSession, opts: ClientOptions) {
    super(cur.code, cur.pid);
    this.cur = cur;
    this.opts = opts;
    this.watching = !!opts.watch;
    this.use(cur);
  }

  static async host(opts: HostOptions, extra: Partial<ClientOptions> = {}): Promise<GameSession> {
    const { code, profile, seasonPts, store, WebSocketImpl, log, fpub, native } = opts;
    return new GameSession(await HostSession.create(opts), { code, profile, seasonPts, store, WebSocketImpl, log, fpub, native, ...extra });
  }

  static async join(opts: ClientOptions): Promise<GameSession> {
    return new GameSession(await RelayClientSession.join(opts), opts);
  }

  /** Whether this phone is refereeing ('host') or following another one ('relay'). */
  get kind(): 'host' | 'relay' {
    return this.cur.kind;
  }

  /** The referee's room, when this phone has it. */
  get room() {
    return this.cur instanceof HostSession ? this.cur.room : undefined;
  }

  /** The host has to let this phone in first. */
  get waiting(): boolean {
    return this.cur instanceof RelayClientSession && this.cur.waiting;
  }
  /** The host won't have this phone in the game. */
  get refused(): boolean {
    return this.cur instanceof RelayClientSession && this.cur.refused;
  }

  private use(cur: HostSession | RelayClientSession) {
    this.unsub?.();
    this.cur = cur;
    cur.onVoice = (c) => this.onVoice?.(c);
    cur.onSignal = (from, body) => this.onSignal?.(from, body);
    if (cur instanceof HostSession) cur.onDemote = (seat) => this.swap(() => this.follow(seat));
    else cur.onTakeover = (t) => this.swap(() => this.referee(t));
    this.unsub = cur.subscribe(() => this.mirror());
    this.mirror();
  }

  private mirror() {
    const c = this.cur;
    // A fresh session has nothing to show for a moment: keep what's on screen.
    if (c.view) {
      this.view = c.view;
      this.direct = c.direct;
      this.offset = c.offset;
      this.replay = c.replay ?? (this.replay?.round === c.view.round && c.view.phase === 'over' ? this.replay : null);
    }
    this.status = c.status;
    this.emit();
  }

  private swap(fn: () => Promise<void>) {
    this.swapping = fn()
      .catch((e) => {
        console.error(e);
        this.setStatus({ state: 'error', detail: 'Lost the game. Try joining again.' });
      })
      .finally(() => (this.swapping = undefined));
  }

  private async referee(t: Takeover) {
    const { code, profile, store, WebSocketImpl, log, native, fpub, referee } = this.opts;
    const h = await HostSession.create({ ...referee, code, pid: this.pid, profile, online: true, relays: t.saved.relays, store, WebSocketImpl, log, native, fpub, saved: t.saved, takeFrom: t.from, pool: t.pool });
    if (this.ended) return h.leave();
    this.use(h);
    for (const p of t.pending) void h.send(p.cmd).then(p.resolve);
  }

  private async follow(seat: ClientSeat) {
    const c = await RelayClientSession.join({ ...this.opts, seat });
    if (this.ended) return void c.leave();
    this.use(c);
  }

  override wake() {
    this.cur.wake();
  }

  async send(cmd: Command): Promise<CommandResult> {
    // Between jobs, or just woken up and not sure who's refereeing: wait for that first.
    if (this.cur instanceof HostSession) await this.cur.settled();
    await this.swapping;
    return this.cur.send(cmd);
  }

  sendFix(fix: Fix) {
    this.cur.sendFix(fix);
  }

  override sendVoice(clip: Omit<VoiceClip, 'from' | 'at'>) {
    this.cur.sendVoice(clip);
  }

  override voiceRoom() {
    return this.cur.voiceRoom();
  }

  override sendSignal(body: SignalBody) {
    this.cur.sendSignal(body);
  }

  relayInfo() {
    return this.cur.relayInfo();
  }

  /** Before the page goes away. */
  saveNow() {
    if (this.cur instanceof HostSession) this.cur.saveNow();
  }

  /** Leave for good. The host ends the game for everyone; anyone else just leaves it. */
  leave() {
    const c = this.cur;
    const host = this.isHost;
    this.stop();
    if (c instanceof HostSession) host ? c.close('host left') : c.leave();
    else void (host ? c.endGame() : c.leave());
  }

  /** Disconnect without telling anyone (the saved seat stays). */
  close() {
    const c = this.cur;
    this.stop();
    if (c instanceof HostSession) c.suspend();
    else c.close();
  }

  private stop() {
    this.ended = true;
    this.unsub?.();
  }
}
