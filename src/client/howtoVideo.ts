// Written by tools/howto-video/edit.mjs whenever the how-to-play video is remade. Don't edit it by hand.
export const HOWTO_VIDEO = {
  file: 'video/how-to-play.mp4',
  poster: 'video/how-to-play.jpg',
  /** Changes with the video, so a phone never plays an old copy. */
  v: '630bfaaa',
  /** The day it was made. */
  day: '2027-01-02',
  seconds: 387.90,
  /** Where each chapter starts, in seconds. */
  chapters: [
    [0, 'Welcome'],
    [15.1, 'The game in 30 seconds'],
    [49.3, 'Start a game'],
    [105.8, 'Runner or tagger?'],
    [119.53, 'What’s on your screen'],
    [145.07, 'Pings'],
    [175.43, 'Tagging'],
    [203.4, 'Safe zones'],
    [228.7, 'Quest drops and powers'],
    [264, 'The shrinking zone'],
    [286.83, 'Talk to your team'],
    [296.73, 'The last five minutes'],
    [329.73, 'More ways to play'],
    [356.13, 'Stay safe'],
    [378.13, 'Go and play'],
  ] as [number, string][],
};
