// The how-to-play video, apart from its player (ui/HowToVideo.tsx): its link and its chapters.
import { HOWTO_VIDEO } from './howtoVideo';

/** Opens the video straight away: handy to send to someone before their first game. */
export const videoLink = () => `${location.origin}${location.pathname}#/how-to-play`;
export const isVideoLink = (hash: string) => /^#\/how-to-play\/?$/.test(hash);

/** The chapter playing `t` seconds in. */
export function chapterAt(t: number, chapters: [number, string][] = HOWTO_VIDEO.chapters): number {
  let i = 0;
  while (i + 1 < chapters.length && chapters[i + 1][0] <= t + 0.05) i++;
  return i;
}
