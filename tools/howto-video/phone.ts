// The app on one player's phone, wired to the example game on the stage instead of to other phones.
import type { Command, CommandResult, PlayerView, Replay } from '../../src/engine/types';
import { SessionBase } from '../../src/net/session';
import '../../src/client/main';

interface StageForPhones {
  command(key: string, cmd: Command): CommandResult;
  /** The player hosted or joined on screen: answer with their seat once the stage is ready for them. */
  enter(key: string, how: 'host' | 'join', code?: string): Promise<{ code: string }>;
}
const stage = (parent as any).__stage as StageForPhones;
const K = (window as any).__clock;
const pid = K.pid as string;
const key = K.key as string;
const { app } = (window as any).__tq as { app: any };

/** A seat in the example game. The screens only ever see this side of a session, so they can't tell. */
class FilmSession extends SessionBase {
  readonly kind = 'relay' as const;
  readonly id = 1;
  readonly watching = false;
  readonly waiting = false;
  readonly refused = false;
  readonly room = undefined;
  constructor(code: string) {
    super(code, pid);
    this.status = { state: 'online', relays: 4, relaysTotal: 4 };
  }
  show(v: PlayerView, replay: Replay | null) {
    this.replay = replay;
    this.acceptView(v);
  }
  connecting(on: boolean) {
    this.setStatus(on ? { state: 'connecting', detail: 'Looking for the host…' } : { state: 'online', detail: undefined });
  }
  async send(cmd: Command): Promise<CommandResult> {
    return stage.command(key, cmd);
  }
  sendFix() {}
  override voiceRoom() {
    const y = this.view?.you;
    return !this.view || this.view.phase === 'lobby' || !y?.team ? null : y.status !== 'free' ? 'spec' : y.team === 'tagger' ? 'T' : 'R';
  }
  relayInfo() {
    return [];
  }
  saveNow() {}
  leave() {}
  close() {}
}

let session: FilmSession | null = null;
function enter(code: string): FilmSession {
  session = new FilmSession(code);
  app.attach(session);
  return session;
}
app.host = async () => {
  const { code } = await stage.enter(key, 'host');
  return enter(code);
};
app.join = async (code: string) => {
  const s = enter(code);
  s.connecting(true);
  await stage.enter(key, 'join', code);
  s.connecting(false);
  return s;
};

(window as any).__phone = {
  app,
  enter,
  /** The view the referee would send this phone now. */
  show(v: PlayerView, replay: Replay | null) {
    session?.show(v, replay);
  },
  get session() {
    return session;
  },
  get call() {
    return (window as any).__tq.call;
  },
  maps: (): any[] => [...((window as any).__tqMaps ?? [])],
};
