// The friends list on this phone: one FriendsHub, started once the player has a profile.
import { useEffect, useReducer } from 'preact/hooks';
import { FriendsHub, friendLink, readFriendLink, type GameInvite } from '../net/friends';
import { app } from './state';
import { cue } from './device/feedback';

let hub: FriendsHub | null = null;
let starting: Promise<FriendsHub> | null = null;
const listeners = new Set<() => void>();

/** A friend link opened on this phone, waiting for the player to say yes. */
export let pendingFriend: { pub: string; name: string } | null = null;
/** The newest invite, for the pop-up. */
export let invitePopup: GameInvite | null = null;

function emit() {
  for (const fn of listeners) fn();
}

export function friendsHub(): FriendsHub | null {
  return hub;
}

/** Start the hub (once). Relays come from the same override as games (?relays=…) so tests stay local. */
export function startFriends(relays?: string[]): Promise<FriendsHub> {
  if (starting) return starting;
  starting = FriendsHub.create({
    relays,
    profile: () => {
      const p = app.profile;
      return p ? { name: p.name, emoji: p.emoji, color: p.color } : { name: 'Player', emoji: 'fox', color: '#2F6BFF' };
    },
  }).then((h) => {
    hub = h;
    app.fpub = h.pub;
    h.subscribe(emit);
    h.onNotice = (t) => {
      app.toast(t, 'good');
      cue('good');
    };
    h.onInvite = (inv) => {
      // Already in that game, or on the way in from its link: nothing to show.
      if ((app.session?.code ?? app.pendingJoin) === inv.code) return;
      // Mid-round, a pop-up would cover the map: a toast points to the Friends tab instead.
      const phase = app.session?.view?.phase;
      if (phase === 'headstart' || phase === 'hunt' || phase === 'huddle') {
        app.toast(`${inv.name} invited you to a game. It's in Friends when you're done.`, 'info', 5000);
        emit();
        return;
      }
      invitePopup = inv;
      cue('msg');
      emit();
    };
    h.onInviteGone = (code) => {
      if (invitePopup?.code === code) invitePopup = null;
      emit();
    };
    app.onHostEnded = (code) => void h.gameEnded(code);
    h.connect();
    emit();
    return h;
  });
  return starting;
}

export function myFriendLink(): string {
  if (!hub) return '';
  return friendLink(`${location.origin}${location.pathname}`, hub.pub, app.profile?.name ?? '');
}

/** Called on load and on every hash change: a friend link offers to add that person. */
export function readFriendHash(): boolean {
  const f = readFriendLink(location.hash);
  if (!f) return false;
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch {}
  pendingFriend = f;
  emit();
  return true;
}

export function clearPendingFriend() {
  pendingFriend = null;
  emit();
}

export function closeInvitePopup() {
  invitePopup = null;
  emit();
}

export function useFriends(): FriendsHub | null {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    listeners.add(force as any);
    return () => void listeners.delete(force as any);
  }, []);
  return hub;
}

/** "active 3 h ago" */
export function lastSeenText(t?: number): string {
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 2) return 'active just now';
  if (m < 60) return `active ${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `active ${h} h ago`;
  return `active ${Math.round(h / 24)} days ago`;
}
