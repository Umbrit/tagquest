# Tag Quest for Android

An installable Android app (APK) for Tag Quest. It is a thin native shell around the **live website**
(https://umbrit.github.io/tagquest/), so:

- **Always in sync.** Every website update reaches the app the moment it's published. App players and browser
  players run exactly the same code and join the same games (same codes, same encrypted relays).
- **No app update needed for game changes.** A new APK is only needed when this native shell changes.

## What the app adds

| | Browser | App |
|---|---|---|
| Round keeps going with the screen off / another app open | No (screen must stay on) | Yes: a "game on" notification (location foreground service) keeps GPS, network and the page running, also in Doze |
| Host phone keeps refereeing with the screen off | No | Yes |
| GPS | Browser geolocation | Android's location providers (fused + GPS + network, no Google Play services needed) |
| Vibration | Android browsers only | Yes |
| Keep screen on | Wake Lock API / silent video | Android window flag |
| Team voice chat | Screen on only | Keeps going with the screen off (1.1.0+: the game service adds the microphone type while you're in a call); plays on the loudspeaker, or a headset when one is connected |
| Game alerts (tags, pings, messages to everyone) | Pop-ups in the open page | Also a pop-up notification while the app is off screen (1.1.0+). 1.3.0+: shown in full on the lock screen, one channel each for tags, pings, zone/no-go, round start/end and messages (each with its own buzz you can feel in a pocket, and tunable in Android's settings), and the "game on" notification counts down to the end of the head start or round |
| QR code tagging | Camera via the browser | Camera permission (1.3.0+; the PIN keypad is the fallback) |
| Invite links | Opens the site | `tagquest://join/CODE` opens the app; web links too once allowed in Settings > Apps > Tag Quest > Open by default |

The microphone is only used while you're in a team voice call or the host is recording a broadcast (Android asks
the first time). Apps older than 1.1.0 can't use the microphone, and older than 1.3.0 the camera; the site asks those
players to update. From 1.4.0 the site asks through the plugin (`requestMedia`), so it knows when Android no longer
shows the prompt and offers the app's settings instead. Prompts go one at a time (`appPrompt` in `native.ts`): Android
silently drops a second one.

Location is only used while you're in a game: the app asks for "while using the app" location, never
"all the time". The notification shows whenever it's in use.

## How it works

- `capacitor.config.json`: Capacitor with `server.url` set to the live site, so the WebView loads it and Capacitor
  injects its bridge (`window.Capacitor`). `www/offline.html` shows if the site can't be reached.
- `android/app/src/main/java/com/umbrit/tagquest/`
  - `TagQuestPlugin.java`: what the site can call (`window.Capacitor.Plugins.TagQuest`): `info`, `requestLocation`, `requestMedia`,
    `startLocation`/`stopLocation` (+ `location` events), `startGame`/`updateGame`/`stopGame`, `requestNotifications`,
    `keepAwake`, `vibrate`, `openSettings`.
  - `GameService.java`: the location foreground service with its notification, a partial wake lock and a Wi-Fi lock.
  - `TagQuestWebView.java`: keeps the page "visible" (full-speed timers) while a game runs off screen.
  - `LocationTracker.java`: platform location providers.
  - `MainActivity.java`: registers the plugin, invite links, Back puts a running game behind instead of quitting.
- The website side: `src/client/device/native.ts` (bridge), used by `locator.ts`, `feedback.ts`, `Game.tsx`; the
  download card / invite pop-up / update banner / status card are in `src/client/ui/AndroidApp.tsx`.

An invite link (`#/join/CODE`) opened in an Android browser shows a pop-up before joining: download the APK, open the
game in the app (`tagquest://join/CODE`) or join in the browser. Choosing the browser keeps it away for a week.

If the site ever needs something only a newer app has, raise `MIN_APP_VERSION` in `src/client/device/native.ts`:
older apps then show an "Update the app" banner (games keep working).

## Releasing

`.github/workflows/android.yml` builds on every push, runs the emulator test (`e2e/android-emulator.mjs`: the app
hosts and joins games with a browser player, with the app in the background, screen off and in Doze) and the
browser test (`e2e/android-web.mjs`), then publishes `TagQuest.apk` as the GitHub Release `android-v<version>` when
`package.json`'s version has no release yet. The download link
`https://github.com/Umbrit/tagquest/releases/latest/download/TagQuest.apk` always points at the newest one.

To release a new app version: bump `"version"` in `android-app/package.json` (1.2.3 becomes version code 10203)
and push.

### Signing

Release APKs are signed with the Tag Quest key, so new versions install over old ones. The workflow reads two
repository secrets (Settings > Secrets and variables > Actions):

- `TQ_KEYSTORE_B64`: the keystore (`tagquest-release.jks`), base64-encoded
- `TQ_KEYSTORE_PASSWORD`: its password (also the key's password; key alias `tagquest`)

Keep a backup of the keystore: an app signed with a different key can't update the installed one (players would
have to uninstall first).

## Building locally

Needs Node 24+, JDK 21 and the Android SDK.

```sh
cd android-app
npm ci
npx cap sync android
cd android && ./gradlew assembleDebug   # app/build/outputs/apk/debug/
```

The debug build is called "Tag Quest (test)" (`com.umbrit.tagquest.debug`) and can sit next to the real app.
App icons come from the Crest logo: `node tools/android-icons.mjs` (from the repo root) regenerates them.
