// Written by tools/promo-video/publish.mjs whenever a promo is remade. Don't edit it by hand.
export interface PromoVideo {
  /** Its address on the site: <site>/<id>. */
  id: string;
  title: string;
  /** What a shared link says. */
  hook: string;
  file: string;
  cover: string;
  /** The wide picture a shared link shows. */
  link: string;
  /** Changes with the video, so a phone never plays an old copy. */
  v: string;
  /** The day it was made. */
  day: string;
  seconds: number;
}

export const PROMO_VIDEOS: PromoVideo[] = [
  {
    id: 'your-phones-the-ref',
    title: 'Your phone’s the ref',
    hook: 'It’s tag, but it’s the whole park',
    file: 'video/your-phones-the-ref.mp4',
    cover: 'video/your-phones-the-ref.jpg',
    link: 'video/your-phones-the-ref-link.jpg',
    v: 'bdc8ac91',
    day: '2027-01-01',
    seconds: 29.27,
  },
  {
    id: 'why-are-you-hiding',
    title: 'Why are you hiding?',
    hook: 'Why are you hiding behind a wall?',
    file: 'video/why-are-you-hiding.mp4',
    cover: 'video/why-are-you-hiding.jpg',
    link: 'video/why-are-you-hiding-link.jpg',
    v: '32a7679b',
    day: '2027-01-01',
    seconds: 30.63,
  },
  {
    id: 'night-chase',
    title: 'Night chase',
    hook: 'POV: your mates are hunting you',
    file: 'video/night-chase.mp4',
    cover: 'video/night-chase.jpg',
    link: 'video/night-chase-link.jpg',
    v: '08a99c65',
    day: '2027-01-01',
    seconds: 30.34,
  },
];
