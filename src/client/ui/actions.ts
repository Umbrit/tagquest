// Send a command and tell the player what happened.
import type { Command, CommandResult } from '../../engine/types';
import type { SessionBase } from '../../net/session';
import { app } from '../state';

const ERRORS: Record<string, string> = {
  'host-only': 'Only the host can do that.',
  'not-lobby': 'Only in the lobby.',
  'not-connected': 'Still connecting to the game…',
  timeout: "The host didn't answer. Check your connection.",
  'not-hunt': 'The round is not running.',
};

export async function act(s: SessionBase | null, cmd: Command, okToast?: string | false): Promise<CommandResult> {
  if (!s) return { ok: false, error: 'no-session' };
  const r = await s.send(cmd);
  if (!r.ok) {
    if (r.error !== 'closed') app.toast(r.msg ?? ERRORS[r.error ?? ''] ?? 'That did not work. Try again.', 'bad');
  } else if (okToast !== false && (okToast || r.msg)) app.toast((okToast || r.msg)!, 'good');
  return r;
}
