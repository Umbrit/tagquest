# The how-to-play video

Makes `public/video/how-to-play.mp4`, the video players watch from **How to play** in the app (or straight from
`#/how-to-play`). It's about six minutes: a full example game with six players, told in 15 chapters.

Nothing in it is mocked up. The phones on screen run the real app, wired to one `GameRoom` that plays the example game,
so every ping, tag, shrink and point is what the engine really does. When the app's screens or rules change, film it again
and the video matches.

| File | What it does |
| --- | --- |
| `script.mjs` | The words, chapter by chapter, with cues for the pictures |
| `voice.py`, `g2p.mjs` | Speak the script (Kokoro, a free voice model) and note when each word is said |
| `voice-model.py`, `voice-symbols.json` | Fetch the voice model and get it ready |
| `routes.json`, `trees.json` | Where everyone walks in Battersea Park, and where its trees stand |
| `sim.ts` | The example game: who is where, and what they press |
| `scenes.ts` | What each chapter shows. **Most changes happen here** |
| `stage.ts`, `world.ts`, `art.tsx` | The set: phones, the bird's-eye park, captions, chapter cards |
| `phone.ts`, `public/phone-clock.js` | The app on a phone, on a clock the stage controls |
| `film.mjs` | Photographs every frame in a headless browser |
| `mix.py` | Voice, music and sounds. The music is made here, so there's nothing to license |
| `edit.mjs` | Cuts it together, in the size the site serves and a full-size copy |

## Making it again

You need `ffmpeg`, Python with `numpy`, Playwright, a copy of the live site's `tiles/` folder (the map) and the voice.
`voice.py` makes the voice, with Python's `onnx` and `onnxruntime`.

```sh
export VOICE_DIR=/tmp/tq-howto/voice BUILD_DIR=/tmp/tq-howto/stage OUT_DIR=/tmp/tq-howto/film TILES_DIR=…/tiles
cd tools/howto-video
python3 voice-model.py --out /tmp/tq-howto/models      # once: fetches the voice model
python3 voice.py --models /tmp/tq-howto/models --out $VOICE_DIR   # --only pings,tag when just those change
npx vite build --config vite.config.mjs
node film.mjs --stills "tag:4.5,12;final:19"           # look at a few moments first
node film.mjs                                          # every chapter, about 40 minutes on 4 cores (--only tag for one)
node film.mjs --stills poster:1
python3 mix.py --voice $VOICE_DIR --film $OUT_DIR --out /tmp/tq-howto/mix.wav
node edit.mjs --sound /tmp/tq-howto/mix.wav --poster $OUT_DIR/poster-00001.jpg --master how-to-play.mp4
```

Every rule the voice says is a number from the engine, so check `script.mjs` when `RULES` in `src/engine/room.ts` changes.
Keep the served file under 30 MB: GitHub Pages allows 1 GB for the whole site, and the map tiles use most of it.
