// The videos in the app, apart from their player (ui/Videos.tsx): how to play, with its chapters, and the 30-second
// promos, which each have a page of their own to send to people (src/promo/page.ts).
import { HOWTO_VIDEO } from './howtoVideo';
import { PROMO_VIDEOS } from './promoVideos';

export const HOWTO_ID = 'how-to-play';

export interface Clip {
  id: string;
  title: string;
  file: string;
  cover: string;
  seconds: number;
  chapters?: [number, string][];
  /** The link to send to someone. */
  link: () => string;
  /** What goes with the link. */
  hook: string;
  /** What it's called when it's saved (only the promos can be). */
  saveAs?: string;
}

const home = () => `${location.origin}${location.pathname}`;
/** Opens the how-to-play video straight away: handy to send to someone before their first game. */
export const videoLink = () => `${home()}#/${HOWTO_ID}`;

export function clip(id: string): Clip | null {
  if (id === HOWTO_ID) {
    const V = HOWTO_VIDEO;
    return { id, title: 'How to play', file: `${V.file}?v=${V.v}`, cover: `${V.poster}?v=${V.v}`, seconds: V.seconds, chapters: V.chapters, link: videoLink, hook: 'How to play Tag Quest' };
  }
  const v = PROMO_VIDEOS.find((p) => p.id === id);
  if (!v) return null;
  return { id, title: v.title, file: `${v.file}?v=${v.v}`, cover: `${v.cover}?v=${v.v}`, seconds: v.seconds, link: () => new URL(v.id, home()).href, hook: v.hook, saveAs: `tag-quest-${v.id}.mp4` };
}

/** The video a link opens in the app: #/how-to-play, or #/video/night-chase (a promo's page, opened inside the app). */
export function videoInLink(hash: string): string | null {
  if (/^#\/how-to-play\/?$/.test(hash)) return HOWTO_ID;
  const id = /^#\/video\/([a-z-]+)\/?$/.exec(hash)?.[1];
  return id && clip(id) ? id : null;
}

/** The chapter playing `t` seconds in. */
export function chapterAt(t: number, chapters: [number, string][] = HOWTO_VIDEO.chapters): number {
  let i = 0;
  while (i + 1 < chapters.length && chapters[i + 1][0] <= t + 0.05) i++;
  return i;
}
