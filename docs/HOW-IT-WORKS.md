# How Tag Quest works

Tag Quest is a static web app (no backend). It has three layers:

| Layer | Folder | What it does |
|---|---|---|
| **Engine** | `src/engine` | The rules of the game as pure TypeScript: lobby, teams, head start, pings, zones, tags, quests, huddles, scoring. No browser or network code, so it runs the same in tests and on phones. |
| **Network** | `src/net` | Encryption, relay connections, and the two kinds of session: the host (referee) and a joined player. |
| **Client** | `src/client` | The Preact UI, the map, GPS, sounds, vibration, wake lock and local history. |

## The referee

One phone in every game is the referee: the host's. It runs a `GameRoom` (`src/engine/room.ts`), which:

- takes **commands** from players (set my preference, start, I got tagged, enter tag code, radio message, use power, vote...) and accepts or refuses each one with a human-readable reason;
- takes **location fixes** from players during the round (fixes with poor accuracy or impossible speeds don't count towards routes, distance or top speed);
- runs the **clock** about once a second: head start → hunt → time up, ping schedule (with the endgame rush), zone shrink or surge stages with warnings, out-of-zone grace → exposed → caught, quest drops, Undercover quests and huddles;
- builds a **personal view** for each player (`viewFor`). This is where the information rules live: you see your own team live; taggers see runners only as pings (snapshots with an age) or when a runner is exposed for being out of the zone; Undercover agents are secret; spectators and caught players see everyone. A phone is only ever sent its own view, so a modified app can't reveal more than its player is allowed to see (except on the refereeing phone and its backups, which hold the whole game).

The room is deterministic (seeded random numbers, time passed in) and serialisable, which is how the host's phone can save the game and pick it up again after a reload.

The game clock is real time minus pauses (SOS or host pause), so a round keeps running in the real world even if the host's screen goes off for a moment; when the host's phone wakes up it catches up (and sends one ping, not a burst of missed ones). If it stays quiet, a backup takes over (see below).

## Multiplayer without a server

Phones talk through **public [Nostr](https://nostr.com) relays**, which are free, open message relays. Tag Quest only uses *ephemeral* events: relays pass them to whoever is listening at that moment and do not store them.

- **Which relays:** every game uses 4 relays (3 from a primary list, 1 from a secondary list), chosen from the game's topic by rendezvous hashing, so every phone in a game picks the same 4 without asking anyone. Messages go to all 4 and duplicates are dropped, so a game survives a relay going down. The lists are in `src/net/nostr.ts`; a live check (`npm run test:live`, also run in CI) confirms they accept and forward events.
- **Finding the game:** the 6-character code (about a billion combinations, from a crypto-random source) is turned into a topic id with SHA-256 and into a join key with HKDF. Relays see only the topic id.
- **Joining:** the new phone makes a fresh P-256 key pair and sends a join request sealed with the join key. The host answers with its own public key; both sides derive a **pairwise AES-GCM key** (ECDH). From then on, commands and views between that phone and the host are sealed with the pairwise key. The host also hands back a resume secret so the phone can rejoin its seat after a reload.
- **Views:** the host sends each phone its personal view, sealed for that phone only and batched into one relay event per update (at most one every 1.2 s). Important changes (an alert, a phase change, a reply to a command) go out straight away, smaller changes every few seconds, and a heartbeat every 20 s.
- **Team live positions:** teammates' dots need to move smoothly, so players publish their own positions directly, sealed with a **team key** that the host gives only to the people allowed to read them (runners' positions are readable by runners and spectators, never by taggers; in Undercover, ghosts can watch the living but not the other way round). When teams change (an Infection switch, a kick) the host rotates the key to a new epoch.
- **Voice clips** on the radio are sealed with the team key the same way.
- **Leaving:** the host's "end game" sends a sealed goodbye, so every phone shows that the game is over.

Each phone signs its relay events with a throwaway key made for that game, and the host's player id is new for every game, so relays can't link one game to the next.

The message format is in `src/net/protocol.ts`; a browser test checks that every event the relays receive contains only the allowed envelope fields, random ids and ciphertext (no names, coordinates or chat text).

## The backup host

The referee's phone keeps two other phones ready to replace it (`electBackups` in `src/net/host.ts`): reachable ones, the Android app first because it runs with the screen off, then by battery. Each gets a **copy** of the game whenever something happens (a tag, a message, a new phase, a command) and at least every 20 seconds, plus the thinned routes every 45 seconds, sealed for that phone. The copy goes out before the players are told, so nothing they've seen is lost.

- **Taking over:** after 15 seconds of silence in a round (25 in the lobby) the first backup starts refereeing from its copy; the second waits twice as long. Before that it asks the host for an answer and the relays for proof that they still work, so a phone that lost its own signal doesn't take over. The copy holds the game's keys and the referee clock, so every other phone just carries on, and commands sent into the silence are answered by the new referee.
- **Two referees:** each takeover raises the game's **term**, which is inside every frame. Phones ignore frames from a lower term. A phone that slept for a while, or reopens a saved game, first calls out and listens for 3 seconds; if another phone has a higher term it steps down and carries on as a player in its own seat.
- **The host's controls** belong to a player, not to the refereeing phone. If the host is away for a minute the refereeing player stands in as host; when the host comes back the controls return to them, while the other phone keeps refereeing.
- **Leaving:** when the refereeing player leaves, or the host removes them, their phone hands the game over straight away. When the host ends the game, it ends for everyone.
- **Trust:** the referee's phone, and so the backups' phones, hold the whole game, everyone's positions included. The app never shows it, but someone who took their own phone's app apart could read it.

`src/net/game.ts` wraps the two kinds of session so the screens don't notice a phone changing jobs.

## Friends without a server

Every phone makes a lasting **friend key** (ECDH P-256) the first time it opens Tag Quest. Its **inbox** is a topic made from that key (SHA-256), so relays see only a random-looking topic, never the key or a name.

- **Adding a friend:** your friend QR code and link carry your public friend key (`#/friend/<key>/<name>`). Players in a game also see each other's friend keys (inside the encrypted views), so "Add friend" works from the lobby. A request goes to the other phone's inbox; they accept or decline. Two requests crossing count as a yes.
- **Messages** (`src/net/friends.ts`): request, accept, decline, remove, game invite and "invite opened", each sealed with AES-GCM under a key only the two friends can derive (ECDH between their friend keys). The sender's public friend key travels in the clear so the other phone can derive that key.
- **Delivery:** each message is published twice to a fixed set of 4 relays: as an ephemeral event (instant, if the friend's phone is open) and as a stored, expiring app-data event (NIP-78 kind 30078 with a NIP-40 expiration: 2 hours for invites, 14 days for requests), so a friend who opens the app later still gets it. Messages are handled once (their ids are remembered).
- **Invites** carry the game code; the friend's phone shows a pop-up with **Join** (or **Watch**), so nobody types a code.

## After a round: replay and rematch

When a round ends, the host's phone sends every phone a **replay** once, in its own sealed frame: each player's route (thinned to at most 1,500 points in all), where and when each tag happened, and the zone stages. The replay screen plays it back on the map with a scrubber. The host's **Rematch** goes back to the lobby and starts the next round with the same players and rules in one step.

## Watching, battery and no-go areas

- **Watchers** (from a watch link `#/watch/CODE`, or "Just watching" in the lobby) never get a team and see every player live, like a refereeing host.
- **Battery:** where the browser offers the Battery Status API (Android), each phone tells the referee its level when it changes by 5 points or crosses 15% or 5%; the host gets one alert at 15% and one at 5% per player (again after a recharge). Only the host's view carries other players' battery levels.
- **No-go areas** are part of the house rules (up to 12 circles). Each phone checks its own position against them and buzzes on the way in.

## Accounts (optional)

Accounts use Supabase (email and password). When `src/client/account-config.ts` has a project URL and key, the Friends tab offers sign up and sign in, and one row per player (`players`: id, data, updated_at, protected by row level security so only that player can read or change it) holds their profile, settings, round history, friends list and friend key, so everything follows them to a new phone. Games never go through it. With the config empty, accounts are switched off and nothing else changes.

Leaderboards (`supabase/leaderboards.sql`, run once in the SQL editor) add two tables: `lb_players` (the name, character and colour shown on the boards, the friend key so friends can find each other, and a shown flag) and `lb_rounds` (one row per counted round: when it ended and the points). Both are own-row only; a trigger refuses rounds from the future, from before December 2026 and more than 40 a day, and points are capped at 200 a round. Boards are read only through the `leaderboard(period, friends, lim)` function: This week (from Monday 00:00 UK time) or All time, for everyone (top 100) or a list of friend keys, always with the caller's own row. It returns names and points, never ids or friend keys, and other players' rounds reach the Everyone boards an hour after they end. Signed-in phones send new counted rounds after each save to the account (`src/client/leaderboard.ts`).

## Privacy and data

- **Location** is shared only during a round (head start, hunt, huddles), only with the players the rules allow, and only through encrypted messages that relays don't keep.
- **The host's phone** saves the running game in its own browser storage so a reload doesn't end it. It's deleted when the host ends the game, or after 6 hours idle.
- **Your history** (rounds, stats, route sketches, badges, season points) is stored only on your phone. *You → Hold to delete all my Tag Quest data* wipes it.
- **Accounts are optional; no analytics, no ads.** Without an account, the only outside services are the relays (encrypted messages) and OpenFreeMap (map tiles, which reveal roughly which area you're looking at, like any web map). With an account, your profile, history and friends list are also kept in your Supabase account row.
- **Safety:** the SOS button calls 999 / 112, shows your coordinates and Plus Code, and can alert everyone (pausing the round and sharing your location with the whole game). Sign-up asks players to confirm they're 13 or older (younger players with a parent or carer) and to accept the safety rules: never chase into roads, stay out of private property, railways and water, play in public places and stick to lit areas after dark.

## The map

The launch map is the UK, in Tag Quest's own minimal style (`src/client/map/style.ts`):

- **Data:** OpenStreetMap, as vector tiles from [OpenFreeMap](https://openfreemap.org) (OpenMapTiles schema; free, no API key).
- **What's drawn:** land, water and rivers, parks and woods, building outlines, streets and paths (by importance), railways (marked as hazards), street names and town names. That's 10 of the tile layers; everything else (shops, icons, house numbers, boundaries, POIs, 3D) is left out, so the map is fast and readable while running.
- **Day and night palettes**, switched automatically from the sun's position (night when the sun is more than 2° below the horizon), or chosen in the menu.
- **Limited to the UK:** the map can't be panned or zoomed out beyond the UK (with a margin for coastal zones), and zones are drawn on top as Tag Quest layers.

To move to fully self-hosted maps later, a UK-only extract can be built with [Planetiler](https://github.com/onthegomap/planetiler) into a single PMTiles file and served from any static host; the style already points at one TileJSON URL (`?tiles=` overrides it for testing).

## The how-to-play video

A six-minute video at the top of **How to play**, in a slim row on Home until a player has watched it or played a round, in the lobby for the same new players, and at `#/how-to-play` to send to a friend. It shows a whole example game, filmed from the app's own screens with the real referee deciding everything, so it can be filmed again when the rules or screens change: [tools/howto-video](../tools/howto-video/README.md).

- The site serves `public/video/how-to-play.mp4` (under 30 MB, H.264). It streams, so phones fetch what they watch, and the service worker doesn't keep a copy.
- The player is in `src/client/ui/Videos.tsx`: the page's own buttons over a plain `<video>`, with chapters from `src/client/howtoVideo.ts`. It closes itself when a round starts, so nobody misses their role.
- The voice is a free voice model and the music is written by code, so there's nothing to license.

## The 30-second videos

Three upright videos for someone who has never heard of Tag Quest, as cards on the first screen and at the bottom of Home. They play in the same player, which can also save them (the gallery in the Android app, the share sheet on an iPhone, otherwise a download).

- Each has a page of its own to send to people: `/your-phones-the-ref`, `/why-are-you-hiding` and `/night-chase`. It plays the video without loading the game, and gives chat apps a picture and a title. `src/promo/page.ts` writes them at build time.
- How they're made, and what the footage and voices may be used for: [tools/promo-video](../tools/promo-video/README.md).

## Testing

| Command | What it checks |
|---|---|
| `npm test` | 84 unit and multiplayer tests: every rule in the engine (pings, zones, shrink/surge, out-of-zone, tags and codes, infection, undercover, huddles, powers, scoring, saved games), full encrypted games between phones over a local relay, and the guide for AI assistants (covers every mode, power, character and badge, quotes the game's real numbers, and makes valid llms.txt, Markdown, HTML, JSON-LD and sitemap). |
| `npm run e2e` | Real Chromium "phones" with fake GPS play complete games on a synthetic map: onboarding, joining by code and invite link, rules, zone drawing, a Classic round to a sweep, Infection, SOS pause, radio isolation between teams, Undercover with a secret tag and a huddle vote, checks that the map has no credit button and there's no practice mode, the encrypted-envelope privacy check, and the AI guide (the built llms.txt, llms-full.txt, index.md, robots.txt and sitemap, the page without JavaScript, and the head links and JSON-LD). Screenshots go to `e2e/out/`. |
| `node e2e/features.mjs` | Browser phones try the Dec 14 features: adding a friend from a link, inviting a friend into a game with no code, a watch link, a low-battery alert on the host, a no-go area and its warning, saved presets, the replay and rematch, the install button, the how-to-play video (plays, chapters, back button, its link), and the 30-second videos (play, save, share, their own pages). |
| `npm run test:live` | From the internet: each public relay accepts and forwards events, a full game runs over the real relays, and the map tiles, layers and fonts load. |

CI (`.github/workflows/ci.yml`) runs all of these on every push. Pushing to `main` also deploys the site to GitHub Pages (`.github/workflows/deploy.yml`).

## The guide for AI assistants and search engines

Tag Quest is a single-page app, and many AI assistants and crawlers don't run JavaScript, so on their own they would see an empty page. `src/ai/guide.ts` writes a guide to the whole game from the game's own data (settings and presets, modes, powers, the `RULES` and `POINTS` tables in `src/engine/room.ts`, characters, badges, quick messages), so when a rule changes, the guide changes with it. A small Vite plugin in `vite.config.ts` turns it into `llms.txt`, `llms-full.txt` and `index.md` (Markdown), `robots.txt` and `sitemap.xml`, and fills three slots in `index.html`: the JSON-LD, the guide as HTML inside `<noscript>`, and the site address (`{{SITE}}`) in the canonical, link-preview and `<link rel="describedby">`/`rel="alternate"` tags. The dev server serves the same files.

The content is the same for everyone: browsers with JavaScript show the app, and anything without it (people included) gets the guide. Nothing is shown only to bots, which search engines treat as cloaking. The service worker only answers navigations to the app itself, so opening the text files never replaces the cached app.

## Limits of the web version, and what a native app would add

- **Background:** browsers pause web pages when the screen locks, so players keep Tag Quest open (it holds a screen wake lock; pocket mode dims it). A native wrapper (e.g. Capacitor) would add background location and push alerts.
- **iPhone vibration:** Safari doesn't support vibration for web apps; Tag Quest plays sounds instead.
- **The host is the referee:** if the host's phone is off for a long time, the game waits for it. A future optional server could take the referee role.
- **Public leaderboards** need a backend; the current Ranks tab is a season board of the people you've played with, stored on your phone.
