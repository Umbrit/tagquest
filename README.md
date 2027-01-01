# Tag Quest

<p align="center"><img src="public/icons/og.jpg" width="720" alt="Tag Quest: TAG QUEST with the Q drawn as a scope, over the line Real-world tag, refereed by your phone"></p>

**Real-world tag, refereed by your phone.** One person hosts, friends join with a 6-letter code, and the phone runs the game: the head start, the clock, location pings, a shrinking zone, tags, team radio and the scoreboard. Runners hide; taggers hunt using pings that show where runners *were*.

**Play it:** <https://umbrit.github.io/tagquest/> (works in Chrome on Android and Safari on iPhone; add it to your home screen for a full-screen app).

**New to it?** [Watch how to play](https://umbrit.github.io/tagquest/#/how-to-play): a whole example game in six minutes, in the app under **How to play**.

**Android app:** [download TagQuest.apk](https://github.com/Umbrit/tagquest/releases/latest/download/TagQuest.apk). It runs the live site, so it's always on the same version as browser players and joins the same games, and it keeps a round going with the screen off. Details: [android-app/README.md](android-app/README.md).

The launch map covers the UK, drawn in Tag Quest's own minimal style: streets and paths, parks, woods, water, building outlines and railways, with everything else stripped out.

---

## Test it tomorrow (10 minutes)

**With friends (2+ phones)**

1. Open the link on each phone, make a profile, accept the safety rules and allow location.
2. One phone taps **Host a game**. Share the code, the QR code or the invite link.
3. Everyone else taps **Join** and types the code (or opens the link).
4. Host: pick a **Mode**, tap **Edit** on the zone to place a circle or draw a shape, and open **Rules** (try the *Quick test* preset: 10 min, a ping every minute, small zone).
5. Players pick Runner / Either / Tagger. Host taps **Start**.
6. Runners run during the head start. When the hunt starts, taggers see pings. A caught runner holds **"Hold if you got tagged"**, or the tagger types the runner's 3-digit tag code.

**Keep Tag Quest open with the screen on during a round** (it asks the phone to stay awake; use *Pocket mode* in the menu to darken it). Phones pause web apps when the screen locks, and the host's phone is the referee (if it drops out, another player's phone takes over).

---

## What's in it

| | |
|---|---|
| **Modes** | **Classic** (tagged runners are out and spectate live) · **Infection** (tagged runners switch sides) · **Surge** (the zone jumps to a smaller spot inside itself every few minutes) · **Undercover** (secret agents tag from close range; the crew do quests at map spots, call huddles and vote agents out) |
| **The hunt** | Head start countdown, pings with "how old" labels, endgame rush (pings every minute in the last 5), live view of your own team, spectators see everyone |
| **Zone** | Circle or hand-drawn shape (up to 24 corners, 6 km), fixed or shrinking (start, interval, final size, ends in the middle or somewhere random), preview of the next zone, GPS-drift tolerance at the edge, out-of-zone warning → exposed live to taggers → caught |
| **Tagging** | Runner confirms on their own phone, or tagger types the runner's 3-digit code (3 wrong tries and it locks for a moment), or either. Host can rule a runner tagged or undo a tag |
| **Quest drops** | Optional power-ups that land in the zone: stand on one for 5 s. Runners: Ghost (skip a ping), Decoy (fake ping), Radar (see taggers for 20 s). Taggers: Scan (instant ping), Sonar (distance to nearest runner) |
| **Radio** | Team-only channels, quick chips, hold-to-talk voice clips (host chooses off / taggers / everyone), profanity filter |
| **Safety** | SOS button on the map: call 999/112, your coordinates and Plus Code, and "alert everyone" which pauses the round and shows your location to all. Safety promise and 13+ check at sign-up. Host pause / resume / end |
| **Host tools** | Presets, round length, ping interval, head start, number of taggers (or auto), team assignment, kick, host-plays or referee-only |
| **After the round** | Winner and standings, your stats (time free, tags, distance, top speed, points), a shareable round card image with your route, history with route sketches |
| **Ranks** | Monthly season points (balanced across roles), a crew board of people you've played with, 13 badges |
| **Also** | Compass heading-up map, day/night map (automatic from sunset), metric or imperial, invite QR codes, "Plan a game" calendar invites, installable app with offline shell, a plain-text guide to the whole game for AI assistants and search engines ([llms.txt](https://umbrit.github.io/tagquest/llms.txt)) |

## How it works (short version)

- **No game server; accounts are optional.** The host's phone runs the game rules (the referee). Phones talk through public [Nostr](https://nostr.com) relays using short-lived messages. Everything private is encrypted end to end: relays only ever see random ids and ciphertext.
- **Location is shared only during a round**, only with the players the rules allow (your own team live, taggers see runners only in pings or when exposed), and is never stored anywhere but the phones in that game. Your history stays on your phone.
- **The map** is OpenStreetMap data served by [OpenFreeMap](https://openfreemap.org) (free, no keys), drawn with Tag Quest's own minimal style and limited to the UK.

More detail: [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md).

## Known limits of the web version

- The screen must stay on and Tag Quest must stay open (web apps can't run in the background). If the host's phone sleeps or dies, another player's phone takes over after about 15 seconds. The [Android app](android-app/README.md) lifts this: it plays on with the screen off.
- iPhones don't vibrate for web apps (sounds still play). The torch and compass need permission and aren't on every phone.
- Public relays are shared infrastructure: each game uses four of them at once for resilience. Up to 60 players per game.

## Development

```bash
npm install
npm run dev          # app on http://localhost:5173
npm run dev:relay    # optional local relay on ws://localhost:7447 (open the app with ?relays=ws://localhost:7447)
npm test             # 84 unit + multiplayer tests (engine rules, encrypted relay games, the AI guide)
npm run build        # typecheck + production build in dist/
npm run e2e          # browser tests: real Chromium phones play full games (screenshots in e2e/out/)
npm run test:live    # checks the real public relays and map tiles (needs internet)
npm run deploy       # publish dist/ to GitHub Pages (CI does this on every push to main)
```

URL switches for testing: `?relays=wss://a,wss://b` (custom relays), `?tiles=<TileJSON URL>` (custom map tiles).

Code map: `src/engine` (pure game rules, shared by everything and fully tested), `src/net` (encryption, relays, host and player sessions), `src/client` (Preact UI, map, device features), `src/ai` (the guide for AI assistants and search engines), `e2e` (browser tests with a synthetic map), `tools` (local relay, logo builder and icon renderer, deploy, [the how-to-play video](tools/howto-video/README.md) and [the 30-second videos](tools/promo-video/README.md)).

## Logos

Two logos, both in `src/client/brand/` (made by `tools/brand/logos.mjs`; run `npm run icons` after changing it, which also renders the PNG icons and the share image):

| Logo | Use it for |
| --- | --- |
| <img src="src/client/brand/crest.svg" width="180" alt="The crest logo"><br>**Crest** (`crest.svg`, `icon.svg` on its tile, `favicon.svg` for browser tabs) | The main logo: square and portrait spots. App and home-screen icon, welcome screen, round cards, profile pictures. |
| <img src="public/icons/og.jpg" width="260" alt="The banner logo"><br>**Banner** (`banner.svg`, `banner-compact.svg` without the HIDE • HUNT • TAG line) | Landscape and wide spots. Headers, link previews, posters and banners, wide screens. |

The logos are drawn for dark backgrounds (navy `#071233` or the app's blues). Their lettering is stored as shapes, so they need no fonts.

## Characters

<img src="docs/characters.jpg" alt="The 16 Tag Quest characters">

Players pick one of 16 characters drawn for Tag Quest in the logo style: sneaky runners (Fox, Raccoon, Cat, Bunny), hunters (Wolf, Shark, Owl), Undercover types (Ninja, Spy), the Ghost from the quest drops, the Zombie for Infection, and a few from further away (Robot, Alien, Knight, Pirate, Astronaut). Each one sits on the player's colour in a ringed badge. On the map, teammates show as pins with their character ringed in their team's colour (red when they need help), taggers see each runner's character on their latest ping, and you see yourself as your own character. The drawings are in `src/client/brand/avatars/` (made by `tools/brand/avatars.mjs`, also run by `npm run icons`); the list of ids is `AVATARS` in `src/engine/words.ts`. Profiles from older versions that picked an emoji get the closest character.

## For AI assistants and search engines

Many AI assistants and crawlers read pages without running JavaScript, and an app like Tag Quest is all JavaScript. So every build also writes a plain guide to the whole game, made from the game's own rules (`src/ai/guide.ts`), so its numbers are the ones the game uses:

| File | What it is |
| --- | --- |
| [`llms.txt`](https://umbrit.github.io/tagquest/llms.txt) | A short summary and key facts, with links to the rest ([llmstxt.org](https://llmstxt.org) format) |
| [`llms-full.txt`](https://umbrit.github.io/tagquest/llms-full.txt) | The whole guide in one Markdown file: what it is, how to play, roles, modes, pings, the zone, tagging, power-ups, radio, safety, characters, points, ranks and badges, hosting options, privacy, limits, the Android app and an FAQ |
| [`index.md`](https://umbrit.github.io/tagquest/index.md) | The same guide as the Markdown version of the home page |
| `index.html` | The same guide as HTML inside `<noscript>`, plus a meta description, JSON-LD (`WebApplication` + `VideoGame`, `MobileApplication` for the Android app and `VideoObject` for the how-to-play video) and `<link>`s to the files above |
| `robots.txt`, `sitemap.xml` | Crawlers welcome; the sitemap lists the page, the 30-second videos' own pages and the guide |

People and machines get the same content: anyone with JavaScript off sees the guide, and nothing is shown only to bots. `SITE_URL` in `src/ai/guide.ts` is the site's address for all of it (and for the link-preview tags); change it there if the site moves. Crawlers only read `robots.txt` at the root of a domain, so it takes effect once Tag Quest has its own domain; until then the sitemap can be submitted in Google Search Console or Bing Webmaster Tools.

## Credits

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL), tiles by [OpenFreeMap](https://openfreemap.org) using the [OpenMapTiles](https://openmaptiles.org) schema. Rendering by [MapLibre GL JS](https://maplibre.org). Fonts: Unbounded and Inter (SIL Open Font License). Logo lettering drawn from Russo One, Saira Condensed, Black Ops One and Bebas Neue (SIL Open Font License). Tag Quest's name, logos, style and code are original.
