// Friends: your friend QR code and link, requests, your friends, game invites from them, and inviting friends
// into a game with one tap (no codes).
import { useState } from 'preact/hooks';
import { app, useApp } from '../state';
import { clearPendingFriend, closeInvitePopup, friendsHub, invitePopup, lastSeenText, myFriendLink, pendingFriend, useFriends } from '../friends';
import type { GameInvite } from '../../net/friends';
import { modeName } from '../../engine/settings';
import { formatCode } from '../../engine/words';
import { Avatar, Btn, HoldButton, Icon, Sheet } from '../ui/kit';
import { QrCode } from '../ui/qr';
import { shareOrCopy, unlockAudio } from '../device/feedback';
import { AccountCard } from './Account';

async function joinInvite(inv: GameInvite) {
  unlockAudio();
  const hub = friendsHub();
  void hub?.markInviteSeen(inv);
  closeInvitePopup();
  try {
    if (app.session) app.endSession(true);
    await app.join(inv.code, { watch: inv.watch });
  } catch {
    app.toast("Couldn't join. Check your connection.", 'bad');
  }
}

function inviteLine(inv: GameInvite) {
  const mins = Math.max(0, Math.round((Date.now() - inv.at) / 60_000));
  return `${inv.watch ? 'Watch' : modeName((inv.mode as any) || 'classic')} · ${mins < 1 ? 'just now' : `${mins} min ago`} · ${formatCode(inv.code)}`;
}

export function FriendsTab() {
  useApp();
  const hub = useFriends();
  const [showCode, setShowCode] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  if (!hub) return <div class="tab-page"><p class="muted center">Loading friends…</p></div>;
  const all = hub.friends();
  const incoming = all.filter((f) => f.status === 'in');
  const outgoing = all.filter((f) => f.status === 'out');
  const friends = all.filter((f) => f.status === 'friend').sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0) || a.name.localeCompare(b.name));
  const invites = hub.invites().sort((a, b) => b.at - a.at);
  const link = myFriendLink();
  const share = async () => {
    const r = await shareOrCopy({ title: 'Tag Quest', text: `Add me as a friend on Tag Quest (${app.profile?.name ?? ''})`, url: link });
    if (r === 'copied') app.toast('Friend link copied', 'good', 2000);
  };
  const sel = open ? hub.friend(open) : undefined;

  return (
    <div class="tab-page friends-page">
      <h2 class="tab-title">Friends</h2>

      {invites.length > 0 && (
        <div class="card invites-card">
          <div class="card-kicker">Game invites</div>
          <ul class="friend-list">
            {invites.map((inv) => (
              <li class="friend-row">
                <Avatar emoji={inv.emoji} color={inv.color} size={38} />
                <span class="grow">
                  <b>{inv.name}</b>
                  <small>{inviteLine(inv)}</small>
                </span>
                <Btn icon={inv.watch ? 'eye' : 'enter'} onClick={() => void joinInvite(inv)}>
                  {inv.watch ? 'Watch' : 'Join'}
                </Btn>
                <button class="icon-btn" aria-label="Dismiss" onClick={() => hub.dismissInvite(inv.id)}>
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div class="card my-friend-card">
        <div class="row gap">
          <span class="grow">
            <div class="card-kicker">Add friends</div>
            <p class="muted small">Friends scan your code with their camera, or open your link. Then you can invite each other into games with one tap.</p>
          </span>
        </div>
        <div class="row gap">
          <Btn icon="qr" onClick={() => setShowCode(true)}>
            My friend code
          </Btn>
          <Btn kind="ghost" icon="share" onClick={share}>
            Share link
          </Btn>
        </div>
        <p class="muted small">In a game, you can also tap a player and add them.</p>
      </div>

      {incoming.length > 0 && (
        <div class="card">
          <div class="card-kicker">Friend requests · {incoming.length}</div>
          <ul class="friend-list">
            {incoming.map((f) => (
              <li class="friend-row">
                <Avatar emoji={f.emoji} color={f.color} size={38} />
                <span class="grow">
                  <b>{f.name}</b>
                  <small>Wants to be friends</small>
                </span>
                <Btn icon="check" onClick={() => void hub.accept(f.pub)}>
                  Accept
                </Btn>
                <button class="icon-btn" aria-label={`Decline ${f.name}`} onClick={() => void hub.decline(f.pub)}>
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div class="card">
        <div class="card-kicker">Your friends · {friends.length}</div>
        {!friends.length && <p class="muted small">No friends yet. Show someone your friend code to get started.</p>}
        <ul class="friend-list">
          {friends.map((f) => (
            <li>
              <button class="friend-row" onClick={() => setOpen(f.pub)}>
                <Avatar emoji={f.emoji} color={f.color} size={38} />
                <span class="grow">
                  <b>{f.name}</b>
                  <small>{lastSeenText(f.lastSeen) || 'Friend'}</small>
                </span>
              </button>
            </li>
          ))}
          {outgoing.map((f) => (
            <li>
              <button class="friend-row" onClick={() => setOpen(f.pub)}>
                <Avatar emoji={f.emoji} color={f.color} size={38} />
                <span class="grow">
                  <b>{f.name}</b>
                  <small>Request sent. Waiting for them to accept.</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <AccountCard />

      <p class="muted small center">
        <Icon name="eye" size={14} /> Friend messages are end-to-end encrypted. Friends never see your location outside a game.
      </p>

      {showCode && (
        <Sheet title="My friend code" onClose={() => setShowCode(false)}>
          <div class="invite">
            <QrCode text={link} size={230} />
            <p class="muted small">Friends point their phone camera at this, or open your link, to add you.</p>
            <Btn icon="share" onClick={share}>
              Share link
            </Btn>
          </div>
        </Sheet>
      )}

      {sel && (
        <Sheet
          title={
            <span class="row gap-s">
              <Avatar emoji={sel.emoji} color={sel.color} size={30} /> {sel.name}
            </span>
          }
          onClose={() => setOpen(null)}
        >
          <p class="muted small">{sel.status === 'out' ? "They haven't accepted yet." : `Friends since ${new Date(sel.since).toLocaleDateString()}.`}</p>
          {sel.status === 'friend' && app.session?.view?.phase === 'lobby' && (
            <Btn
              icon="mail"
              onClick={() => {
                void hub.invite([sel.pub], { code: app.session!.code, mode: app.session!.view!.settings.mode });
                app.toast(`Invite sent to ${sel.name}`, 'good');
                setOpen(null);
              }}
            >
              Invite to my game
            </Btn>
          )}
          <div class="sheet-actions">
            <HoldButton
              icon="trash"
              ms={700}
              onHold={() => {
                void hub.remove(sel.pub);
                setOpen(null);
              }}
            >
              {sel.status === 'out' ? 'Hold to cancel the request' : 'Hold to remove friend'}
            </HoldButton>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** Pop-ups that can appear on any screen: a friend link was opened, or a friend invited you into a game. */
export function FriendPrompts() {
  useApp();
  const hub = useFriends();
  if (!hub) return null;
  if (pendingFriend) {
    const f = pendingFriend;
    const known = hub.friend(f.pub);
    const self = f.pub === hub.pub;
    return (
      <Sheet title="Add a friend" onClose={clearPendingFriend}>
        {self ? (
          <p class="muted">That's your own friend link. Send it to a friend instead!</p>
        ) : known?.status === 'friend' ? (
          <p class="muted">You and {known.name} are already friends.</p>
        ) : (
          <>
            <p>
              Add <b>{known?.name || f.name || 'this player'}</b> as a friend? They'll get a request, and once they accept you can invite each other into games.
            </p>
            <Btn
              big
              block
              icon="addfriend"
              onClick={async () => {
                const r = await hub.add(f.pub, f.name);
                clearPendingFriend();
                app.toast(r === 'accepted' ? "You're friends now" : r === 'full' ? 'Your friends list is full' : 'Friend request sent', r === 'full' ? 'bad' : 'good');
              }}
            >
              Add friend
            </Btn>
          </>
        )}
        <Btn kind="ghost" block onClick={clearPendingFriend}>
          {self || known?.status === 'friend' ? 'OK' : 'Not now'}
        </Btn>
      </Sheet>
    );
  }
  const inv = invitePopup;
  if (inv && app.session?.code !== inv.code) {
    const inGame = !!app.session && app.session.view?.phase !== 'over';
    return (
      <Sheet title="Game invite" onClose={closeInvitePopup}>
        <div class="row gap">
          <Avatar emoji={inv.emoji} color={inv.color} size={48} />
          <p class="grow">
            <b>{inv.name}</b> invited you to {inv.watch ? 'watch' : 'play'} {inv.watch ? 'their game' : modeName((inv.mode as any) || 'classic')}.
          </p>
        </div>
        {inGame && <p class="muted small">Joining leaves the game you're in now.</p>}
        <Btn big block icon={inv.watch ? 'eye' : 'enter'} onClick={() => void joinInvite(inv)}>
          {inv.watch ? 'Watch' : 'Join'}
        </Btn>
        <Btn kind="ghost" block onClick={closeInvitePopup}>
          Not now
        </Btn>
      </Sheet>
    );
  }
  return null;
}

/** In the lobby: invite friends straight into this game. */
export function InviteFriendsSheet({ code, mode, onClose }: { code: string; mode: string; onClose: () => void }) {
  const hub = useFriends();
  const [sent, setSent] = useState<Set<string>>(new Set());
  const friends = (hub?.friends() ?? []).filter((f) => f.status === 'friend').sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0));
  const send = (pubs: string[]) => {
    if (!hub || !pubs.length) return;
    void hub.invite(pubs, { code, mode });
    setSent(new Set([...sent, ...pubs]));
  };
  return (
    <Sheet title="Invite friends" onClose={onClose} tall>
      {!friends.length ? (
        <p class="muted">No friends yet. Add friends in Home → Friends, or tap a player in the lobby to add them.</p>
      ) : (
        <>
          <Btn block icon="mail" onClick={() => send(friends.filter((f) => !sent.has(f.pub)).map((f) => f.pub))} disabled={friends.every((f) => sent.has(f.pub))}>
            Invite everyone
          </Btn>
          <ul class="friend-list">
            {friends.map((f) => {
              const seen = hub!.inviteSeen(f.pub, code);
              return (
                <li class="friend-row">
                  <Avatar emoji={f.emoji} color={f.color} size={38} />
                  <span class="grow">
                    <b>{f.name}</b>
                    <small>{seen ? 'Opened your invite' : sent.has(f.pub) ? 'Invite sent' : lastSeenText(f.lastSeen) || 'Friend'}</small>
                  </span>
                  <Btn kind={sent.has(f.pub) ? 'ghost' : 'primary'} icon={sent.has(f.pub) ? 'check' : 'mail'} onClick={() => send([f.pub])}>
                    {sent.has(f.pub) ? 'Again' : 'Invite'}
                  </Btn>
                </li>
              );
            })}
          </ul>
          <p class="muted small">Friends get a pop-up with a Join button if Tag Quest is open, or see the invite next time they open it (for 2 hours).</p>
        </>
      )}
    </Sheet>
  );
}

/** A player in your game: add them as a friend. */
export function AddPlayerFriend({ fpub, name }: { fpub?: string; name: string }) {
  const hub = useFriends();
  if (!hub || !fpub || fpub === hub.pub) return null;
  const f = hub.friend(fpub);
  if (f?.status === 'friend') return <p class="muted small">You and {name} are friends.</p>;
  if (f?.status === 'out') return <p class="muted small">Friend request sent to {name}.</p>;
  return (
    <Btn
      kind="ghost"
      icon="addfriend"
      onClick={async () => {
        const r = await hub.add(fpub, name);
        app.toast(r === 'accepted' ? `You and ${name} are friends` : `Friend request sent to ${name}`, 'good');
      }}
    >
      {f?.status === 'in' ? 'Accept friend request' : 'Add friend'}
    </Btn>
  );
}
