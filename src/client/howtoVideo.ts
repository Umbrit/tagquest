// Written by tools/howto-video/edit.mjs whenever the how-to-play video is remade. Don't edit it by hand.
export const HOWTO_VIDEO = {
  file: 'video/how-to-play.mp4',
  poster: 'video/how-to-play.jpg',
  /** Changes with the video, so a phone never plays an old copy. */
  v: '12248f97',
  /** The day it was made. */
  day: '2026-12-26',
  seconds: 354.83,
  /** Where each chapter starts, in seconds. */
  chapters: [
    [0, 'Welcome'],
    [14.57, 'The game in 30 seconds'],
    [47.1, 'Start a game'],
    [98.73, 'Runner or tagger?'],
    [109.97, 'What’s on your screen'],
    [135.67, 'Pings'],
    [163.6, 'Tagging'],
    [187.87, 'Safe zones'],
    [209.83, 'Quest drops and powers'],
    [243.2, 'The shrinking zone'],
    [262.73, 'Talk to your team'],
    [271.63, 'The last five minutes'],
    [303.6, 'More ways to play'],
    [326.13, 'Stay safe'],
    [346.23, 'Go and play'],
  ] as [number, string][],
};
