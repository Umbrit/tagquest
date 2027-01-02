// The promo videos: the files the site serves, and the page each one's link opens.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SITE_URL, promoUrl, sitemapXml } from '../../src/ai/guide';
import { PROMO_VIDEOS } from '../../src/client/promoVideos';
import { promoPages } from '../../src/promo/page';

const PUBLIC = new URL('../../public/', import.meta.url);
const pub = (f: string) => readFileSync(new URL(f, PUBLIC));

/** The MP4's top-level boxes, in order. */
function boxes(b: Buffer): string[] {
  const out: string[] = [];
  for (let i = 0; i + 8 <= b.length; ) {
    const size = b.readUInt32BE(i);
    out.push(b.toString('latin1', i + 4, i + 8));
    i += size === 1 ? Number(b.readBigUInt64BE(i + 8)) : size || b.length;
  }
  return out;
}

describe('the promo videos', () => {
  it('start before they have all arrived, and are small enough for mobile data', () => {
    expect(PROMO_VIDEOS.length).toBe(3);
    for (const v of PROMO_VIDEOS) {
      const mp4 = pub(v.file);
      const order = boxes(mp4);
      expect(order[0]).toBe('ftyp');
      expect(order.indexOf('moov')).toBeLessThan(order.indexOf('mdat'));
      expect(mp4.length, v.id).toBeLessThan(13e6);
      expect(v.seconds).toBeGreaterThan(28);
      expect(v.seconds).toBeLessThan(32);
      // WhatsApp leaves out link pictures over 300 KB.
      for (const pic of [v.cover, v.card, v.link]) expect(pub(pic).length, pic).toBeLessThan(300e3);
    }
  });

  it('leave the site room for its map (all the videos together)', () => {
    const dir = new URL('video/', PUBLIC);
    const total = readdirSync(dir).reduce((n, f) => n + statSync(new URL(f, dir)).size, 0);
    expect(total).toBeLessThan(70e6);
  });

  it('get a new address whenever they change', () => {
    for (const v of PROMO_VIDEOS) {
      const sha = createHash('sha256');
      for (const f of [v.file, v.cover, v.card, v.link]) sha.update(pub(f));
      expect(sha.digest('hex').slice(0, 8), v.id).toBe(v.v);
    }
  });
});

describe("a promo's own page", () => {
  const pages = promoPages('assets/inter.woff2');
  const meta = (html: string, key: string) => html.match(new RegExp(`<meta property="${key}" content="([^"]*)"`))?.[1];

  it('is there for every video, at an address the saved app leaves alone', () => {
    expect(Object.keys(pages)).toEqual(PROMO_VIDEOS.map((v) => `${v.id}.html`));
    for (const v of PROMO_VIDEOS) {
      // public/sw.js keeps any page ending in "/" as the app itself; "watch/CODE" and the like belong to games.
      expect(v.id).toMatch(/^[a-z]+(-[a-z]+)+$/);
      expect(existsSync(new URL(v.id, PUBLIC))).toBe(false);
      expect(promoUrl(v)).toBe(`${SITE_URL}${v.id}`);
      expect(sitemapXml()).toContain(`<loc>${promoUrl(v)}</loc>`);
    }
  });

  it('tells chat apps what to show, with full addresses', () => {
    for (const v of PROMO_VIDEOS) {
      const html = pages[`${v.id}.html`];
      expect(meta(html, 'og:title')).toBe(v.hook);
      expect(meta(html, 'og:url')).toBe(promoUrl(v));
      expect(meta(html, 'og:image')).toBe(`${SITE_URL}${v.link}?v=${v.v}`);
      expect(meta(html, 'og:video')).toBe(`${SITE_URL}${v.file}?v=${v.v}`);
      expect(html).toContain(`<link rel="canonical" href="${promoUrl(v)}">`);
      const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1]);
      expect(ld).toMatchObject({ '@type': 'VideoObject', contentUrl: `${SITE_URL}${v.file}`, duration: `PT${Math.round(v.seconds)}S` });
    }
  });

  it('only asks for files the site has, and leads on to the game and the how-to-play video', () => {
    for (const v of PROMO_VIDEOS) {
      const html = pages[`${v.id}.html`];
      const asked = [...html.matchAll(/(?:src|href|poster)="(?!https:|\.\/)([^"?]+)/g)].map((m) => m[1]);
      expect(asked).toContain(v.file);
      for (const f of asked) expect(existsSync(new URL(f, PUBLIC)), f).toBe(true);
      expect(html).toContain('href="./"');
      expect(html).toContain('href="./#/how-to-play"');
      expect(html).toContain(`download="tag-quest-${v.id}.mp4"`);
      expect(html).not.toMatch(/undefined|\[object/);
    }
  });
});
