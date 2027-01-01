# The 30-second promo videos

Three short upright videos that explain Tag Quest to someone who has never heard of it:

| Video | What it is |
| --- | --- |
| `hiding` | Someone finds their mate behind a wall and asks what they're doing. Two voices |
| `explainer` | One mate explains the game over footage of it. One voice |
| `chase` | Captions only, cut to fast music, so you can put your own sound on it |

The people are in free stock footage and the phones show the real app, playing the how-to-play video's example game
(`../howto-video/`). The people are not Tag Quest players and the voices are made by a computer, so nothing here may sound
like a review.

| File | What it does |
| --- | --- |
| `script.json` | The spoken lines, how the captions split them, and what each voice sounds like |
| `clips.json`, `fetch.py` | Which stock clips are used, and the script that downloads them |
| `say.py` | Speaks the script (Qwen3-TTS, a free voice model) and notes when each word is said |
| `rig.*`, `shots.ts`, `film-phone.mjs`, `serve.mjs`, `vite.config.mjs` | Film the app's screens, like a screen recording |
| `cuts.py` | The cuts: what is seen, read and heard, and when |
| `footage.py`, `captions.mjs`, `edit.py` | Make the picture: framing, colour, the app on a green phone screen, captions |
| `beats.py`, `sound.py` | Make the soundtrack: voices, recorded footsteps and breath, the app's own sounds, music |

## Making them again

You need `ffmpeg`, Playwright, Python with `numpy`, `scipy`, `opencv-python-headless`, `soundfile` and `segno`, and two npm
packages unpacked somewhere (`npm pack <name>`): `@fontsource/tiktok-sans` (the caption lettering, OFL) and
`game-sound-effects` (the recorded sounds, CC0).

```sh
export WORK=/tmp/promo/work FONT_DIR=…/fontsource-tiktok-sans/files

# 1. The app's screens, in the day and the night look (about 4 minutes each)
BUILD_DIR=/tmp/promo/stage npx vite build --config tools/promo-video/vite.config.mjs
cd tools/promo-video
OUT_DIR=$WORK/phone node film-phone.mjs --look day

# 2. The clips and the voices (both need the open internet)
python3 fetch.py --out $WORK/footage
python3 say.py --video hiding --who jay --out takes    # then pick a take and split it into $WORK/voice/hiding/

# 3. Cut and mix
python3 edit.py hiding --work $WORK --sheet 1 --out check.jpg     # a picture a second, to check the cut
python3 edit.py hiding --work $WORK --out hiding-silent.mp4
python3 sound.py hiding --work $WORK --sounds …/game-sound-effects --out hiding.wav
ffmpeg -i hiding-silent.mp4 -i hiding.wav -c:v copy -c:a aac -b:a 192k -movflags +faststart hiding.mp4
```

`film-phone.mjs` fetches the map tiles it needs from the `gh-pages` branch. Never commit the stock clips: their licence
allows using them in a video, not passing them on.

## With your own clips

Put a clip in `$WORK/footage/`, name it in `cuts.py` in place of a stock one, and set where it starts. A phone filmed with a
plain green picture on its screen gets the app put on it.
