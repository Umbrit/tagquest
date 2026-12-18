// Name, character and colour.
import { AVATARS, AVATAR_NAMES, PLAYER_COLOURS, avatarId, isProfane } from '../../engine/words';
import type { Profile } from '../state';
import { Avatar } from './kit';

export function ProfileEditor({ value, onChange }: { value: Profile; onChange: (p: Profile) => void }) {
  const bad = value.name.trim() && isProfane(value.name);
  const current = avatarId(value.emoji);
  return (
    <div class="profile-editor">
      <div class="pe-preview" style={{ '--c': value.color }}>
        <Avatar emoji={current} color={value.color} size={104} />
        <span class="pe-name">{AVATAR_NAMES[current]}</span>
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
      <div class="field-label" id="pe-char">
        Character
      </div>
      <div class="avatar-grid" role="radiogroup" aria-labelledby="pe-char">
        {AVATARS.map((id) => (
          <button
            type="button"
            class={`avatar-option ${current === id ? 'on' : ''}`}
            role="radio"
            aria-checked={current === id}
            aria-label={AVATAR_NAMES[id]}
            title={AVATAR_NAMES[id]}
            onClick={() => onChange({ ...value, emoji: id })}
          >
            <Avatar emoji={id} color={value.color} size={48} />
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
