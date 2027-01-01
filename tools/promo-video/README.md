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
| `script.json` | The spoken lines, how the captions split them, what each voice sounds like, and the takes that were picked |
| `clips.json`, `fetch.py` | Which stock clips are used, and the script that downloads them |
| `say.py` | Makes up the voices, speaks the script in them, and notes when each word is said |
| `rig.*`, `shots.ts`, `film-phone.mjs`, `serve.mjs`, `vite.config.mjs` | Film the app's screens, like a screen recording |
| `cuts.py` | The cuts: what is seen, read and heard, and when |
| `footage.py`, `captions.mjs`, `edit.py` | Make the picture: framing, colour, the app on a green phone screen, captions |
| `beats.py`, `sound.py` | Make the soundtrack: voices, recorded footsteps and breath, the app's own sounds, music |
| `publish.mjs` | Gets a finished video ready for the site |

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

# 2. The clips and the voices (both need the open internet; the voices take about a minute for each line or two)
python3 fetch.py --out $WORK/footage
python3 say.py invent hiding --out takes       # makes up the voices in script.json
python3 say.py speak hiding --out takes        # the script, in those voices
python3 say.py check takes                     # what is heard, how quick, how lively
python3 say.py use hiding --out takes --work $WORK    # cuts the picked takes into $WORK/voice/hiding/

# 3. Cut and mix
python3 edit.py hiding --work $WORK --sheet 1 --out check.jpg     # a picture a second, to check the cut
python3 edit.py hiding --work $WORK --out hiding-silent.mp4       # about 3 minutes on 4 cores; --only 3,7 redoes two shots
python3 sound.py hiding --work $WORK --sounds …/game-sound-effects --out hiding.wav
ffmpeg -i hiding-silent.mp4 -i hiding.wav -c:v copy -c:a aac -b:a 192k -movflags +faststart $WORK/hiding.mp4

# 4. Put it on the site. The picture without captions is for its card in the app (`card` in publish.mjs says which second)
python3 edit.py hiding --work $WORK --plain 1.1 --out $WORK/hiding-plain.png
node publish.mjs $WORK hiding
```

A new take of a voice moves the whole cut with it: every cut, caption and sound hangs on the word it belongs to.

Voices: [Maya1](https://huggingface.co/maya-research/maya1) makes up a voice from a description, and
[Qwen3-TTS](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base) says the lines in that made-up voice, which keeps the
British accent and the pace of someone chatting. Both are Apache-2.0, and nobody real is copied. Qwen3-TTS's own "voice
design" model was tried first: every voice came out American.

`film-phone.mjs` fetches the map tiles it needs from the `gh-pages` branch. Never commit the stock clips: their licence
allows using them in a video, not passing them on.

## On the site

They show as three cards on the first screen and on Home, and play in the same player as how to play
(`src/client/ui/Videos.tsx`). Each also has a page of its own to send to people, such as `/night-chase`, which plays it
without loading the game (`src/promo/page.ts`).

`publish.mjs` makes the copies in `public/video/` (about 10 MB each, as the whole site has to stay under 1 GB and the map
takes most of that) and writes `src/client/promoVideos.ts`. Keep a video's `id` once its link has been sent to anyone.

## With your own clips

Put a clip in `$WORK/footage/`, name it in `cuts.py` in place of a stock one, and set where it starts. A phone filmed with a
plain green picture on its screen gets the app put on it.
