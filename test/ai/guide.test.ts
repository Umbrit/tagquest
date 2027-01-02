// The guide for AI assistants and search engines (src/ai/guide.ts): it has to cover every part of the game,
// quote the game's real numbers, and come out as valid llms.txt, Markdown, HTML, JSON-LD and sitemap.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ANDROID_APK_URL, ANDROID_MIN, ANDROID_RELEASES_URL, aiFiles, guideHtml, guideMarkdown, guideSections, inline, jsonLd, llmsTxt, robotsTxt, sectionsMarkdown, sitemapXml, SITE_URL, SUMMARY, VIDEO_URL } from '../../src/ai/guide';
import { MAX_PLAYERS_RELAY, MIN_PLAYERS, MODES, PRESETS, defaultSettings } from '../../src/engine/settings';
import { POINTS, POWER_INFO, RULES, RUNNER_POWERS, TAGGER_POWERS } from '../../src/engine/room';
import { AVATARS, AVATAR_NAMES, QUICK_CHIPS } from '../../src/engine/words';
import { BADGES } from '../../src/client/badges';
import { HOWTO_VIDEO } from '../../src/client/howtoVideo';
import { videoInLink } from '../../src/client/video';

const BUILT = new Date('2026-12-12T12:00:00Z');
const md = guideMarkdown(BUILT);
const html = guideHtml(BUILT);
const files = aiFiles(BUILT);
const S = defaultSettings();
/** The Markdown of one section, by id. */
const section = (id: string) => {
  const s = guideSections().find((x) => x.id === id);
  if (!s) throw new Error(`no section ${id}`);
  return sectionsMarkdown([s]);
};
/** A time the way the guide writes it: "45 seconds", "1 minute", "2 minutes". */
const dur = (sec: number) => (sec >= 60 && sec % 60 === 0 ? `${sec / 60} minute${sec === 60 ? '' : 's'}` : `${sec} seconds`);

describe('AI guide: covers the whole game', () => {
  it('names every mode with its tagline and rules', () => {
    for (const m of MODES) {
      expect(md).toContain(`### ${m.name}: ${m.tagline}`);
      expect(md).toContain(m.rules);
    }
  });

  it('describes every power-up the game can drop, and none it cannot', () => {
    for (const id of [...RUNNER_POWERS, ...TAGGER_POWERS]) {
      expect(section('drops')).toContain(`**${POWER_INFO[id].name}**`);
    }
    for (const id of Object.keys(POWER_INFO) as (keyof typeof POWER_INFO)[]) {
      if (![...RUNNER_POWERS, ...TAGGER_POWERS].includes(id)) expect(md).not.toContain(`**${POWER_INFO[id].name}**`);
    }
    expect(md).not.toMatch(/unused/i);
  });

  it('lists every character, badge, preset and quick message', () => {
    for (const id of AVATARS) expect(section('characters')).toContain(AVATAR_NAMES[id]);
    for (const b of BADGES) expect(section('ranks')).toContain(`**${b.name}**: ${b.desc}.`);
    for (const p of PRESETS) expect(section('hosting')).toContain(`**${p.name}**`);
    for (const chip of [...QUICK_CHIPS.runner, ...QUICK_CHIPS.tagger, ...QUICK_CHIPS.spec]) expect(section('radio')).toContain(`"${chip}"`);
  });

  it('has the sections an assistant needs, each with content and a unique id', () => {
    const sections = guideSections();
    const ids = sections.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const want of ['what', 'facts', 'how-to-play', 'roles', 'modes', 'pings', 'zone', 'tagging', 'drops', 'radio', 'safety', 'characters', 'results', 'ranks', 'map', 'hosting', 'privacy', 'needs', 'install', 'android', 'faq', 'for-ai']) {
      expect(ids).toContain(want);
    }
    for (const s of sections) {
      expect(s.id).toMatch(/^[a-z][a-z-]*$/);
      expect(s.blocks.length).toBeGreaterThan(0);
      for (const b of s.blocks) {
        const texts = Object.values(b).flat(2) as string[];
        expect(texts.length).toBeGreaterThan(0);
        for (const t of texts) expect(t.trim()).not.toBe('');
      }
    }
    expect(guideSections().find((s) => s.id === 'faq')!.blocks.filter((b) => 'h3' in b).length).toBeGreaterThanOrEqual(15);
  });
});

describe('AI guide: the Android app', () => {
  it('says what the app adds, who can use it, and where to get it', () => {
    const a = section('android');
    expect(a).toContain(`${ANDROID_MIN} or newer`);
    expect(a).toContain(`[TagQuest.apk](${ANDROID_APK_URL})`);
    expect(a).toContain(`[releases](${ANDROID_RELEASES_URL})`);
    expect(a).toMatch(/screen off/);
    expect(a).toContain('"while using the app", never "all the time"');
    expect(a).toMatch(/no iPhone app yet/);
    expect(ANDROID_APK_URL).toMatch(/^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/latest\/download\/TagQuest\.apk$/);
  });

  it('keeps the limits and the FAQ true for both the browser and the app', () => {
    expect(section('needs')).toMatch(/In a browser, keep Tag Quest open with the screen on/);
    expect(section('needs')).toMatch(/The Android app lifts this limit/);
    expect(section('faq')).toContain('### Is there an iPhone app?');
    expect(section('faq')).toMatch(/Can I lock my phone during a round\?\n\nIn the Android app, yes/);
    expect(section('privacy')).toMatch(/asks GitHub once per visit/);
    expect(llmsTxt(BUILT)).toContain(`- [Tag Quest for Android](${ANDROID_APK_URL}): `);
    expect(SUMMARY).toMatch(/Android phones can also use the free Tag Quest app/);
  });
});

describe('AI guide: quotes the numbers the game uses', () => {
  it('player counts, round length and the default rules', () => {
    expect(SUMMARY).toContain(`For ${MIN_PLAYERS} to ${MAX_PLAYERS_RELAY} players`);
    expect(section('facts')).toContain(`${MIN_PLAYERS} to ${MAX_PLAYERS_RELAY} per game`);
    expect(section('hosting')).toContain(`Default ${S.roundMin} minutes.`);
    expect(section('hosting')).toContain(`Default ${S.headStartMin} minutes.`);
    expect(section('hosting')).toContain(`Default every ${S.pingMin} minutes`);
    expect(section('pings')).toContain(`Every ${S.pingMin} minutes by default`);
    expect(section('pings')).toContain(`The last ${RULES.pingsShownPerRunner} pings`);
    expect(section('zone')).toContain(`After ${dur(S.outExposeSec)} outside, they show up live`);
    expect(section('zone')).toContain(`After ${dur(S.outCatchSec)} outside, they count as caught`);
    expect(section('zone')).toContain(`down to ${S.shrink.finalPct}%`);
    expect(section('modes')).toContain(`keeping ${S.surge.keepPct}% of its size`);
  });

  it('power-up and quest timings', () => {
    expect(section('drops')).toContain(`stand within ${RULES.dropRadiusM} m of it for ${dur(RULES.dropHoldSec)}`);
    expect(section('drops')).toContain(`You can hold ${RULES.maxPowers} powers at once`);
    expect(section('modes')).toContain(`stand within ${RULES.questRadiusM} m of it for ${dur(RULES.questHoldSec)}`);
    expect(section('tagging')).toContain(`${RULES.codeTries} wrong codes in a row lock code entry for ${dur(RULES.codeLockSec)}`);
  });

  it('points', () => {
    const r = section('results');
    expect(r).toContain(`${POINTS.runnerPer5Min} points for every 5 minutes free (up to ${POINTS.runnerTimeCap})`);
    expect(r).toContain(`plus ${POINTS.runnerSurvived} for still being free`);
    expect(r).toContain(`Taggers: ${POINTS.taggerSweep} for catching every runner`);
    expect(r).toContain(`${POINTS.perTag} for each tag, and ${POINTS.perDrop} for each quest drop`);
    expect(r).toContain(`agents get ${POINTS.agentPerTag} for each tag and ${POINTS.agentsWin} if the agents win`);
    expect(r).toContain(`crew get ${POINTS.crewPerQuest} for each quest and ${POINTS.crewWin} if the crew win`);
  });

  it('reads as finished English: no template leftovers or number slips', () => {
    for (const [name, text] of Object.entries(files)) {
      expect(text, name).not.toMatch(/undefined|NaN|\[object Object\]|\$\{|Infinity/);
      expect(text, name).not.toMatch(/\b1 (minutes|seconds|points|hours|wrong codes|huddles)\b/);
      expect(text, name).not.toMatch(/\ba (8|11|18)\d*\b/);
      expect(text, name).not.toMatch(/\S {2,}\S/);
    }
    expect(html).not.toMatch(/undefined|NaN|\[object Object\]/);
  });
});

describe('AI guide: formats', () => {
  it('llms.txt follows llmstxt.org: H1, summary, then link lists', () => {
    const t = llmsTxt(BUILT);
    const lines = t.split('\n');
    expect(lines[0]).toBe('# Tag Quest');
    expect(lines[2]).toBe(`> ${SUMMARY}`);
    expect(t).toContain(`Base URL: ${SITE_URL}`);
    expect(t.match(/^# /gm)).toHaveLength(1);
    const links = [...t.matchAll(/^- \[([^\]]+)\]\(([^)]+)\)(: .+)?$/gm)];
    expect(links.length).toBeGreaterThanOrEqual(3);
    for (const [, , href] of links) {
      // every link goes to the game or to a file the build writes
      if (href.startsWith('http')) expect(href.startsWith(SITE_URL) || href === ANDROID_APK_URL).toBe(true);
      else expect(Object.keys(files)).toContain(href);
    }
    expect(t.length).toBeLessThan(4000);
  });

  it('the full guide is one Markdown document with an H1, a summary and H2 sections', () => {
    expect(md.startsWith('# Tag Quest: real-world tag, refereed by your phone\n\n> ')).toBe(true);
    expect(md.match(/^# /gm)).toHaveLength(1);
    expect(md.match(/^## /gm)!.length).toBe(guideSections().length);
    expect(md).toContain('Updated 12 December 2026');
    expect(files['llms-full.txt']).toBe(md);
    expect(files['index.md']).toBe(md);
  });

  it('HTML turns the Markdown into tags and escapes the rest', () => {
    expect(inline('a < b & "c" **bold** [link](https://x.example/)')).toBe('a &lt; b &amp; &quot;c&quot; <strong>bold</strong> <a href="https://x.example/">link</a>');
    expect(html.startsWith('<article class="guide">')).toBe(true);
    expect(html.trimEnd().endsWith('</article>')).toBe(true);
    expect(html).not.toContain('**');
    expect(html).not.toMatch(/\]\(/);
    expect(html.match(/<section id="/g)!.length).toBe(guideSections().length);
    expect(html.match(/<h1>/g)).toHaveLength(1);
    // tags open and close in pairs
    for (const tag of ['section', 'p', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'h2', 'h3', 'strong', 'a']) {
      const open = html.match(new RegExp(`<${tag}[ >]`, 'g'))?.length ?? 0;
      const close = html.match(new RegExp(`</${tag}>`, 'g'))?.length ?? 0;
      expect(close, tag).toBe(open);
    }
  });

  it('JSON-LD describes the site and the game, with no made-up ratings', () => {
    const ld = jsonLd() as { '@context': string; '@graph': Record<string, unknown>[] };
    expect(JSON.parse(JSON.stringify(ld))).toEqual(ld);
    expect(ld['@context']).toBe('https://schema.org');
    const [site, game, android] = ld['@graph'];
    expect(site['@type']).toBe('WebSite');
    expect(game['@type']).toEqual(['WebApplication', 'VideoGame']);
    expect(game.url).toBe(SITE_URL);
    expect(game.numberOfPlayers).toMatchObject({ minValue: MIN_PLAYERS, maxValue: MAX_PLAYERS_RELAY });
    expect(game.offers).toMatchObject({ price: '0' });
    expect(android['@type']).toBe('MobileApplication');
    expect(android.downloadUrl).toBe(ANDROID_APK_URL);
    expect(android.operatingSystem).toBe(`${ANDROID_MIN} or newer`);
    expect(JSON.stringify(ld)).not.toMatch(/aggregateRating|review/i);
  });

  it('points to the how-to-play video, with its real length', () => {
    expect(videoInLink(new URL(VIDEO_URL).hash)).toBe('how-to-play');
    expect(section('how-to-play')).toContain(`[watch how to play](${VIDEO_URL})`);
    expect(llmsTxt(BUILT)).toContain(`](${VIDEO_URL}): `);
    const video = (jsonLd() as { '@graph': Record<string, string>[] })['@graph'].find((x) => x['@type'] === 'VideoObject')!;
    expect(video.contentUrl).toBe(SITE_URL + HOWTO_VIDEO.file);
    expect(video.thumbnailUrl).toBe(SITE_URL + HOWTO_VIDEO.poster);
    expect(video.uploadDate).toMatch(/^20\d\d-\d\d-\d\d$/);
    const [, m, s] = video.duration.match(/^PT(\d+)M(\d+)S$/)!;
    expect(Math.abs(Number(m) * 60 + Number(s) - HOWTO_VIDEO.seconds)).toBeLessThan(1);
  });

  it('robots.txt and the sitemap point at the real site', () => {
    expect(robotsTxt()).toContain(`Sitemap: ${SITE_URL}sitemap.xml`);
    expect(robotsTxt()).toMatch(/^User-agent: \*\nAllow: \/$/m);
    const xml = sitemapXml(BUILT);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')).toBe(true);
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toContain(SITE_URL);
    for (const f of ['llms.txt', 'llms-full.txt', 'index.md']) expect(locs).toContain(SITE_URL + f);
    expect(xml).toContain('<lastmod>2026-12-12</lastmod>');
  });

  it('the site address is a full https URL ending in a slash', () => {
    expect(SITE_URL).toMatch(/^https:\/\/[^/]+\/(.+\/)?$/);
  });

  it('index.html has the slots the build fills in', () => {
    const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(page).toContain('<!-- ai:jsonld -->');
    expect(page).toContain('<!-- ai:guide -->');
    expect(page).toContain('<link rel="describedby" href="{{SITE}}llms.txt"');
    expect(page).toContain('<link rel="alternate" type="text/markdown" href="{{SITE}}index.md"');
    // the guide sits in <noscript>: what JavaScript-free readers get, and the same text players can read there
    expect(page.indexOf('<!-- ai:guide -->')).toBeGreaterThan(page.indexOf('<body>'));
    expect(page.slice(page.lastIndexOf('<noscript>'), page.lastIndexOf('</noscript>'))).toContain('<!-- ai:guide -->');
  });
});
