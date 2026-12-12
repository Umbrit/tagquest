// Name, avatar and colour.
import { AVATARS, PLAYER_COLOURS, isProfane } from '../../engine/words';
import type { Profile } from '../state';
import { Avatar } from './kit';

export function ProfileEditor({ value, onChange }: { value: Profile; onChange: (p: Profile) => void }) {
  const bad = value.name.trim() && isProfane(value.name);
  return (
    <div class="profile-editor">
      <div class="pe-preview">
        <Avatar emoji={value.emoji} color={value.color} size={72} />
      </div>
      <label class="field">
        <span class="field-label">Your name</span>
        <input
          value={value.name}
          maxLength={16}
          autoComplete="nickname"
          placeholder="What friends call you"
          onInput={(e) => onChange({ ...value, name: (e.target as HTMLInputElement).value.slice(0, 16) })}
        />
      </label>
      {bad && <div class="form-error">Pick a friendlier name.</div>}
      <div class="field-label">Avatar</div>
      <div class="emoji-grid">
        {AVATARS.map((e) => (
          <button class={`emoji ${value.emoji === e ? 'on' : ''}`} aria-label={`Avatar ${e}`} onClick={() => onChange({ ...value, emoji: e })}>
            {e}
          </button>
        ))}
      </div>
      <div class="field-label">Colour</div>
      <div class="colour-grid">
        {PLAYER_COLOURS.map((c) => (
          <button class={`colour ${value.color === c ? 'on' : ''}`} style={{ background: c }} aria-label={`Colour ${c}`} onClick={() => onChange({ ...value, color: c })} />
        ))}
      </div>
    </div>
  );
}

export function profileValid(p: Profile): boolean {
  return !!p.name.trim() && !isProfane(p.name);
}
