// Written by tools/promo-video/publish.mjs whenever a promo is remade. Don't edit it by hand.
export interface PromoVideo {
  /** Its address on the site: <site>/<id>. */
  id: string;
  title: string;
  /** What a shared link says. */
  hook: string;
  file: string;
  cover: string;
  /** Its small upright picture in the app, without captions. */
  card: string;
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
    card: 'video/your-phones-the-ref-card.jpg',
    link: 'video/your-phones-the-ref-link.jpg',
    v: 'cda1480b',
    day: '2027-01-01',
    seconds: 29.27,
  },
  {
    id: 'why-are-you-hiding',
    title: 'Why are you hiding?',
    hook: 'Why are you hiding behind a wall?',
    file: 'video/why-are-you-hiding.mp4',
    cover: 'video/why-are-you-hiding.jpg',
    card: 'video/why-are-you-hiding-card.jpg',
    link: 'video/why-are-you-hiding-link.jpg',
    v: 'da18658b',
    day: '2027-01-01',
    seconds: 30.63,
  },
  {
    id: 'night-chase',
    title: 'Night chase',
    hook: 'POV: your mates are hunting you',
    file: 'video/night-chase.mp4',
    cover: 'video/night-chase.jpg',
    card: 'video/night-chase-card.jpg',
    link: 'video/night-chase-link.jpg',
    v: 'fbd52e72',
    day: '2027-01-01',
    seconds: 30.34,
  },
];
