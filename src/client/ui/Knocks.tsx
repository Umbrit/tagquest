// After the host removes somebody, new phones wait at the door: the host lets them in or keeps them out.
import { useEffect, useRef } from 'preact/hooks';
import type { PlayerView } from '../../engine/types';
import type { SessionBase } from '../../net/session';
import { cue } from '../device/feedback';
import { nativeAlert } from '../device/native';
import { act } from './actions';
import { Avatar, Btn } from './kit';

/** The people waiting to join (host only). `max` keeps it short over the map; the rest follow as these are answered. */
export function Knocks({ s, v, max = 10 }: { s: SessionBase; v: PlayerView; max?: number }) {
  const list = v.knocks ?? [];
  if (!list.length) return null;
  return (
    <div class="knocks">
      {list.slice(0, max).map((k) => (
        <div class="knock" key={k.id}>
          <Avatar emoji={k.emoji} color={k.color} size={34} />
          <span class="knock-name">
            <b>{k.name}</b>
            <small>
              {k.watch ? 'wants to watch' : 'wants to join'}
              {list.length > max ? ` · ${list.length - max} more` : ''}
            </small>
          </span>
          <Btn kind="ghost" onClick={() => void act(s, { t: 'admit', pid: k.id, ok: false }, false)}>
            Keep out
          </Btn>
          <Btn onClick={() => void act(s, { t: 'admit', pid: k.id, ok: true }, false)}>Let in</Btn>
        </div>
      ))}
    </div>
  );
}

/** Sounds once for each new person at the door, whatever screen the host is on. */
export function KnockAlert({ v }: { v: PlayerView }) {
  const heard = useRef(new Set<string>());
  const ids = (v.knocks ?? []).map((k) => k.id).join();
  useEffect(() => {
    const fresh = (v.knocks ?? []).filter((k) => !heard.current.has(k.id));
    if (!fresh.length) return;
    for (const k of fresh) heard.current.add(k.id);
    cue('msg');
    nativeAlert('Tag Quest', `${fresh[0].name} wants to join your game`, 'msg');
  }, [ids]);
  return null;
}
