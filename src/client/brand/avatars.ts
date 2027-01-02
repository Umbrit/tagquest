// The avatar characters (built by tools/brand/avatars.mjs). Each file is small, so the build inlines it.
import type { AvatarId } from '../../engine/words';

const files = import.meta.glob<string>('./avatars/*.svg', { eager: true, query: '?url', import: 'default' });

export const AVATAR_URL = Object.fromEntries(Object.entries(files).map(([path, url]) => [path.slice('./avatars/'.length, -'.svg'.length), url])) as Record<AvatarId, string>;
