# The how-to-play video

Makes `public/video/how-to-play.mp4`, the video players watch from **How to play** in the app (or straight from
`#/how-to-play`). It's about six minutes: a full example game with six players, told in 15 chapters. It cuts between the
players in real life, the app in their hands, and the app and the park on their own.

The phones in it run the real app, wired to one `GameRoom` that plays the example game, so every ping, tag, shrink and point
is what the engine really does. That goes for the phones in people's hands too: the running app is put on the blank screen
in the footage, behind the fingers. When the app's screens or rules change, film it again and the video matches.

The real-life shots are stock footage: six friends who play Maya, Kai, Ava, Leo, Zara and Sam all the way through, and hands
with blank phones. Their faces, clothes and what they do are left as filmed; they get a crop, some colour and a name tag.

| File | What it does |
| --- | --- |
| `script.mjs` | The words, chapter by chapter, with cues for the pictures |
| `voice.py`, `g2p.mjs` | Speak the script (Kokoro, a free voice model) and note when each word is said |
| `voice-model.py`, `voice-symbols.json` | Fetch the voice model and get it ready |
| `routes.json`, `trees.json` | Where everyone walks in Battersea Park, and where its trees stand |
| `sim.ts` | The example game: who is where, and what they press |
| `scenes.ts` | What each chapter shows. **Most changes happen here** |
| `clips.json` | The stock clips, where they come from, and who plays whom |
| `shots.py` | The real-life shots: which clip, from when, framed how, whose hand holds the phone |
| `live.py`, `hands.py` | Make those shots: cut out hands and phones, follow screens, heads and the ground |
| `live.ts` | Puts the shots on the set, with the app in the phones and the names over the heads |
| `stage.ts`, `world.ts`, `art.tsx` | The set: phones, the bird's-eye park, captions, chapter cards |
| `phone.ts`, `public/phone-clock.js` | The app on a phone, on a clock the stage controls |
| `film.mjs` | Photographs every frame in a headless browser |
| `mix.py` | Voice, music and sounds. The music is made here, so there's nothing to license |
| `edit.mjs` | Cuts it together, in the size the site serves and a full-size copy |

## Making it again

You need `ffmpeg`, Playwright and Python with `numpy`, `scipy` and `opencv-python-headless` (`onnx` and `onnxruntime` as well
to make the voice again). Map tiles come from the site's branch by themselves: run `git fetch origin gh-pages` first.

```sh
export VOICE_DIR=/tmp/tq-howto/voice BUILD_DIR=/tmp/tq-howto/stage OUT_DIR=/tmp/tq-howto/film LIVE_DIR=/tmp/tq-howto/live
cd tools/howto-video
python3 voice-model.py --out /tmp/tq-howto/models      # once: fetches the voice model
python3 voice.py --models /tmp/tq-howto/models --out $VOICE_DIR   # --only pings,tag when just those change

# The real-life shots, about 25 minutes on 4 cores (--only t-scan,l-win for some; --sheet x.jpg for a quick look)
python3 ../promo-video/fetch.py --clips clips.json --out /tmp/tq-howto/clips
curl -Lo /tmp/tq-howto/clips/tracker.onnx https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/object_tracking_vittrack/object_tracking_vittrack_2023sep.onnx
python3 live.py --clips /tmp/tq-howto/clips --out $LIVE_DIR

npx vite build --config vite.config.mjs
node film.mjs --stills "tag:4.5,12;final:19"           # look at a few moments first
node film.mjs                                          # every chapter (--only tag for one)
node film.mjs --stills poster:1

# Recorded footsteps and woods (CC0), then the sound and the cut
mkdir -p /tmp/tq-howto/sounds && curl -s $(npm view game-sound-effects dist.tarball) | tar xz -C /tmp/tq-howto/sounds
python3 mix.py --voice $VOICE_DIR --film $OUT_DIR --sounds /tmp/tq-howto/sounds/package --out /tmp/tq-howto/mix.wav
node edit.mjs --sound /tmp/tq-howto/mix.wav --poster $OUT_DIR/poster-00001.jpg --master how-to-play.mp4
```

Never commit the stock clips: their licence (Pexels) lets the video use them, not pass them on. And nothing may suggest that
the people in them play Tag Quest or said anything about it.

Every rule the voice says is a number from the engine, so check `script.mjs` when `RULES` in `src/engine/room.ts` changes.
`edit.mjs` makes the served file fit 36 MB (`--mb`), and a test keeps it under 37: GitHub Pages allows 1 GB for the whole site,
and the map tiles use most of it.
