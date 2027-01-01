"""Speaks script.json with Qwen3-TTS (Apache-2.0). The voices are invented from the descriptions in the script, so nobody
real is copied. Makes several takes, writes down when every word is said, and scores each take so the best can be picked.

    pip install qwen-tts faster-whisper soundfile      (and torch)
    python3 say.py --video hiding --who tash --takes 4 --seed 1 --out DIR
"""
import argparse
import json
import os
import re
import time

import numpy as np
import soundfile as sf
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
ap = argparse.ArgumentParser()
ap.add_argument("--video", required=True)
ap.add_argument("--who", required=True)
ap.add_argument("--takes", type=int, default=4)
ap.add_argument("--seed", type=int, default=1)
ap.add_argument("--how", default="whole", choices=["whole", "lines"], help="whole: all the lines in one breath; lines: a made-up voice, then line by line in that voice")
ap.add_argument("--out", required=True)
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)

script = json.load(open(os.path.join(HERE, "script.json")))[a.video]
lines = [l for l in script["lines"] if l["who"] == a.who]
looks = script["voices"][a.who]
looks = looks if isinstance(looks, list) else [looks]
norm = lambda s: re.sub(r"[^a-z0-9' ]", "", s.lower().replace("’", "'")).split()


def load(kind):
    from qwen_tts import Qwen3TTSModel

    return Qwen3TTSModel.from_pretrained(f"Qwen/Qwen3-TTS-12Hz-1.7B-{kind}", device_map="cpu", dtype=torch.float32)


def words_of(path, prompt):
    global ears
    if "ears" not in globals():
        from faster_whisper import WhisperModel

        ears = WhisperModel("small.en", device="cpu", compute_type="int8")
    segs, _ = ears.transcribe(path, word_timestamps=True, beam_size=5, language="en", condition_on_previous_text=False)
    return [dict(w=w.word.strip(), t0=round(w.start, 3), t1=round(w.end, 3), p=round(w.probability, 3)) for s in segs for w in s.words]


def report(path, want):
    heard = words_of(path, want)
    x, sr = sf.read(path)
    import librosa

    f0, ok, _ = librosa.pyin(x.astype(np.float32), fmin=65, fmax=420, sr=sr, frame_length=2048)
    f = f0[ok & np.isfinite(f0)]
    semi = 12 * np.log2(f / np.median(f)) if len(f) else np.zeros(1)
    got = " ".join(norm(" ".join(w["w"] for w in heard)))
    return dict(file=os.path.basename(path), seconds=round(len(x) / sr, 2), heard=got, want=" ".join(norm(want)), pitch=round(float(np.median(f)), 1) if len(f) else 0, lively=round(float(semi.std()), 2), words=heard)


out = []
# About 2.2 words a second and 12.5 tokens a second, with plenty of room. A take that hits this has run away.
room = lambda text: int(60 + 12.5 * 1.8 * len(text.split()) / 2.2)
keep = lambda: json.dump(out, open(os.path.join(a.out, f"{a.video}-{a.who}-s{a.seed}.json"), "w"), indent=1)
t0 = time.time()
design = load("VoiceDesign")
print(f"loaded in {time.time() - t0:.0f} s", flush=True)
refs = []
for k in range(a.takes):
    look = looks[k % len(looks)]
    torch.manual_seed(a.seed * 100 + k)
    text = " ".join(l["say"] for l in lines)
    t0 = time.time()
    wavs, sr = design.generate_voice_design(text=text, language="English", instruct=look, max_new_tokens=room(text))
    p = os.path.join(a.out, f"{a.video}-{a.who}-s{a.seed}-{k}.wav")
    sf.write(p, wavs[0], sr)
    r = {**report(p, text), "look": look, "took": round(time.time() - t0)}
    out.append(r)
    keep()
    refs.append((p, text))
    print(json.dumps({k2: v for k2, v in r.items() if k2 != "words"}), flush=True)
if a.how == "lines":
    del design
    base = load("Base")
    for k, (p, text) in enumerate(refs):
        prompt = base.create_voice_clone_prompt(ref_audio=p, ref_text=text)
        for l in lines:
            torch.manual_seed(a.seed * 1000 + k)
            wavs, sr = base.generate_voice_clone(text=l["say"], language="English", voice_clone_prompt=prompt, max_new_tokens=room(l["say"]))
            q = os.path.join(a.out, f"{a.video}-{a.who}-s{a.seed}-{k}-{l['id']}.wav")
            sf.write(q, wavs[0], sr)
            out.append({**report(q, l["say"]), "line": l["id"]})
            keep()
