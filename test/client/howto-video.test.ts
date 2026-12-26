// The how-to-play video: the files the site serves, and the chapter list that goes with them.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HOWTO_VIDEO as V } from '../../src/client/howtoVideo';
import { chapterAt, isVideoLink } from '../../src/client/video';

const pub = (f: string) => readFileSync(new URL(`../../public/${f}`, import.meta.url));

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

describe('the how-to-play video', () => {
  const mp4 = pub(V.file);

  it('starts playing before it has all arrived, and leaves the site room for its map', () => {
    const order = boxes(mp4);
    expect(order[0]).toBe('ftyp');
    expect(order.indexOf('moov')).toBeLessThan(order.indexOf('mdat'));
    expect(mp4.length).toBeLessThan(30e6);
    expect(pub(V.poster).length).toBeLessThan(300e3);
  });

  it('gets a new address whenever it changes', () => {
    expect(createHash('sha256').update(mp4).digest('hex').slice(0, 8)).toBe(V.v);
  });

  it('has its chapters in order, inside the video', () => {
    expect(V.chapters[0][0]).toBe(0);
    expect(V.chapters.length).toBeGreaterThan(9);
    V.chapters.forEach(([at, title], i) => {
      expect(title).toBeTruthy();
      expect(at).toBeLessThan(V.seconds);
      if (i) expect(at).toBeGreaterThan(V.chapters[i - 1][0]);
    });
  });

  it('knows which chapter is playing', () => {
    const c: [number, string][] = [[0, 'a'], [10, 'b'], [20.5, 'c']];
    expect([0, 9.9, 10, 20.4, 20.5, 99].map((t) => c[chapterAt(t, c)][1])).toEqual(['a', 'a', 'b', 'b', 'c', 'c']);
  });

  it('opens from its own link only', () => {
    expect(isVideoLink('#/how-to-play')).toBe(true);
    expect(isVideoLink('#/how-to-play/')).toBe(true);
    for (const h of ['', '#/join/K7Q2MX', '#/watch/K7Q2MX', '#/how-to-play-more']) expect(isVideoLink(h)).toBe(false);
  });
});
