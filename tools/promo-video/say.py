"""Makes up the voices in script.json and speaks the lines in them. Two free models do it, both Apache-2.0 and both run here
on a plain processor: Maya1 makes a voice up from a description, so nobody real is copied, and Qwen3-TTS says the lines in
that made-up voice, which keeps the accent and the pace of someone chatting.

    pip install torch transformers snac qwen-tts faster-whisper librosa soundfile

    python3 say.py invent hiding --out takes --seed 1      every voice says its `chat`, and the lines it has to act itself
    python3 say.py speak hiding --out takes --seed 1       the lines, in those voices
    python3 say.py check takes                             what is heard in each take, how quick and how lively it is
    python3 say.py use hiding --out takes --work $WORK     cuts the `picks` into $WORK/voice/hiding/<line>.wav and timing.json

Another seed gives other takes. Listen, then put the ones to use in `picks` in script.json.
"""
import argparse
import difflib
import glob
import json
import os
import re
import sys
import time

import numpy as np
import soundfile as sf

HERE = os.path.dirname(os.path.abspath(__file__))
norm = lambda s: re.sub(r"[^a-z0-9' ]", "", re.sub(r"<[^>]+>", "", s).lower().replace("’", "'")).split()
plain = lambda s: re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s)).strip()


def save(out, name, x, sr, text):
    path = os.path.join(out, name)
    sf.write(path + ".wav", x, sr)
    json.dump(dict(text=plain(text), seconds=round(len(x) / sr, 2)), open(path + ".json", "w"))


# ------------------------------------------------------------------ Maya1: a voice out of nothing
SOH, BOS, EOT, EOH, SOA, SOS, EOS, CODES = 128259, 128000, 128009, 128260, 128261, 128257, 128258, 128266


def invent(jobs, out, seed, batch=6):
    """jobs: (name, what the voice is like, what it says). The text may say how: <whisper>, <excited>, <laugh>."""
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer

    torch.jit.script = getattr(torch.jit, "script", lambda f: f)  # snac still asks for it
    from snac import SNAC

    tok = AutoTokenizer.from_pretrained("maya-research/maya1")
    model = AutoModelForCausalLM.from_pretrained("maya-research/maya1", torch_dtype=torch.bfloat16).eval()
    speaker = SNAC.from_pretrained("hubertsiuzdak/snac_24khz").eval()
    for i in range(0, len(jobs), batch):
        part = jobs[i : i + batch]
        torch.manual_seed(seed * 1000 + i)
        ids = [[SOH, BOS] + tok.encode(f'<description="{look}"> {text}', add_special_tokens=False) + [EOT, EOH, SOA, SOS] for _, look, text in part]
        n = max(map(len, ids))
        x = torch.tensor([[EOS] * (n - len(a)) + a for a in ids])
        mask = torch.tensor([[0] * (n - len(a)) + [1] * len(a) for a in ids])
        words = max(len(norm(text)) for *_, text in part)
        with torch.inference_mode():
            y = model.generate(x, attention_mask=mask, max_new_tokens=int(84 * (1.5 + words / 2.1)), min_new_tokens=28, do_sample=True, temperature=0.55, top_p=0.9, repetition_penalty=1.1, eos_token_id=EOS, pad_token_id=EOS)[:, n:]
        for (name, _, text), s in zip(part, y.tolist()):
            s = [v - CODES for v in (s[: s.index(EOS)] if EOS in s else s) if CODES <= v < CODES + 7 * 4096]
            s = [v % 4096 for v in s[: len(s) // 7 * 7]]
            if not s:
                continue
            layers = [s[0::7], [v for k in range(0, len(s), 7) for v in (s[k + 1], s[k + 4])], [v for k in range(0, len(s), 7) for v in (s[k + 2], s[k + 3], s[k + 5], s[k + 6])]]
            with torch.inference_mode():
                wave = speaker.decode([torch.tensor([c]) for c in layers])[0, 0].float().numpy()[2048:]
            save(out, f"{name}-s{seed}", wave, 24_000, text)
            print(f"{name}-s{seed}: {len(wave) / 24_000:.1f} s", flush=True)


# ------------------------------------------------------------------ Qwen3-TTS: the lines, in that voice
def speak(jobs, out, seed, batch=6):
    """jobs: (name, the take whose voice it is, what it says)."""
    import torch
    from qwen_tts import Qwen3TTSModel

    model = Qwen3TTSModel.from_pretrained("Qwen/Qwen3-TTS-12Hz-1.7B-Base", device_map="cpu", dtype=torch.bfloat16)
    voices = {}
    for _, ref, _ in jobs:
        if ref not in voices:
            path = os.path.join(out, ref)
            voices[ref] = model.create_voice_clone_prompt(ref_audio=path + ".wav", ref_text=json.load(open(path + ".json"))["text"])[0]
    jobs = sorted(jobs, key=lambda j: len(j[2]))  # a batch takes as long as its longest line
    for i in range(0, len(jobs), batch):
        part = jobs[i : i + batch]
        torch.manual_seed(seed * 1000 + i)
        room = max(int(45 + 12.5 * 1.35 * len(text.split()) / 2.4) for *_, text in part)  # a take that fills this has run away
        waves, sr = model.generate_voice_clone(text=[t for *_, t in part], language=["English"] * len(part), voice_clone_prompt=[voices[r] for _, r, _ in part], max_new_tokens=room)
        for (name, _, text), x in zip(part, waves):
            save(out, f"{name}-s{seed}", x, sr, text)
            print(f"{name}-s{seed}: {len(x) / sr:.1f} s", flush=True)


# ------------------------------------------------------------------ what came out
SAME = {"2": "two", "4": "four", "gotta": "got", "til": "till", "daggers": "taggers"}  # a whispered t sounds like a d
heard = lambda words: [(SAME.get(w, w), a, b) for w, a, b in ((n, h["t0"], h["t1"]) for h in words for n in norm(h["w"])[:1])]


def check(folder):
    """Listens to every new take: the words with their times, the pace, the pitch, and how far it moves (a flat reading is under 2)."""
    import librosa
    from faster_whisper import WhisperModel

    ears = WhisperModel("small.en", device="cpu", compute_type="int8")
    for path in sorted(p[:-4] for p in glob.glob(os.path.join(folder, "*.wav"))):
        if os.path.exists(path + ".heard.json"):
            continue
        x, sr = sf.read(path + ".wav", dtype="float32")
        x = librosa.resample(x, orig_sr=sr, target_sr=16_000)
        parts, _ = ears.transcribe(x, word_timestamps=True, beam_size=5, language="en", condition_on_previous_text=False)
        words = [dict(w=w.word.strip(), t0=round(w.start, 3), t1=round(w.end, 3)) for p in parts for w in p.words]
        json.dump(words, open(path + ".heard.json", "w"))
        want, got = norm(json.load(open(path + ".json"))["text"]), [w for w, *_ in heard(words)]
        wrong = [f"{' '.join(want[a:b])} → {' '.join(got[c:d])}" for how, a, b, c, d in difflib.SequenceMatcher(None, want, got, autojunk=False).get_opcodes() if how != "equal"]
        f0, ok, _ = librosa.pyin(x, fmin=65, fmax=420, sr=16_000, frame_length=1024, hop_length=320)
        f0 = f0[ok & np.isfinite(f0)]
        pitch = np.median(f0) if len(f0) else 0
        lively = (12 * np.log2(f0 / pitch)).std() if len(f0) else 0
        pace = len(got) / max(0.1, words[-1]["t1"] - words[0]["t0"]) if words else 0
        print(f"{os.path.basename(path):24s} {len(x) / 16_000:5.1f} s  {pace:.1f} words a second  {pitch:3.0f} Hz  moves {lively:.1f}  {'; '.join(wrong) or 'every word right'}", flush=True)


def times(say, words, dur):
    """When each word of the script is said: the recogniser's times, with its mishearings filled in."""
    want = [SAME.get(n, n) for w in say.split() for n in norm(w)[:1]]
    got = heard(words)
    at = [None] * len(want)
    for how, a, b, c, d in difflib.SequenceMatcher(None, want, [g[0] for g in got], autojunk=False).get_opcodes():
        if how == "equal":
            at[a:b] = [list(g[1:]) for g in got[c:d]]
        elif b > a:
            t0 = got[c][1] if d > c else at[a - 1][1] if a else 0.0
            t1 = got[d - 1][2] if d > c else got[c][1] if c < len(got) else dur
            edge = np.interp(np.arange(b - a + 1), [0, b - a], [t0, max(t1, t0 + 0.05)])
            at[a:b] = [list(p) for p in zip(edge, edge[1:])]
    return at


def level(x, sr):
    """How loud it is, 200 times a second."""
    n = int(0.01 * sr)
    return np.sqrt(np.convolve(x**2, np.ones(n) / n, "same")[:: int(0.005 * sr)] + 1e-12)


def tighten(x, sr, words, quiet, longest=0.3):
    """No pause inside a line is longer than that: the middle of it goes."""
    hop = int(0.005 * sr)
    off = np.r_[False, level(x, sr) < quiet, False]
    spans = list(zip(np.flatnonzero(off[1:] & ~off[:-1]), np.flatnonzero(off[:-1] & ~off[1:])))
    for a, b in spans[::-1]:
        if a == 0 or b >= len(off) - 2 or (b - a) * hop <= longest * sr:
            continue
        a, b = a * hop + int(longest / 2 * sr), b * hop - int(longest / 2 * sr)
        n = min(int(0.01 * sr), (b - a) // 2)
        u = np.linspace(0, 1, n)
        x = np.r_[x[:a], x[a : a + n] * (1 - u) + x[b : b + n] * u, x[b + n :]]
        words = [[t - (b - a) / sr if t > (a + b) / 2 / sr else min(t, a / sr) for t in w] for w in words]
    return x, words


def use(script, out, folder):
    """Cuts the picked takes into lines. Each starts right on its first sound and ends after its last one."""
    lines = {l["id"]: l for l in script["lines"]}
    os.makedirs(folder, exist_ok=True)
    made = {}
    for p in script["picks"]:
        path = os.path.join(out, p["take"])
        x, sr = sf.read(path + ".wav")
        words = json.load(open(path + ".heard.json"))
        ids = p["lines"]
        at = times(" ".join(lines[i]["say"] for i in ids), words, len(x) / sr)
        hop = int(0.005 * sr)
        loud = level(x, sr)
        quiet = np.percentile(loud, 95) * 10 ** (-32 / 20)
        on = loud > quiet
        smooth = np.convolve(loud, np.ones(7) / 7, "same")
        ends = np.cumsum([len(norm(lines[i]["say"])) for i in ids])
        cut = [0]
        for k in ends[:-1]:
            # The quietest place between two lines.
            a = max(at[k - 1][1] - 0.12, at[k - 1][0] + 0.05)
            b = max(at[k][0] + 0.1, a + 0.03)
            a, b = int(a * sr / hop), int(b * sr / hop) + 1
            cut.append(a + int(np.argmin(smooth[a:b])))
        cut.append(len(loud))
        for i, k0, k1, c0, c1 in zip(ids, [0, *ends], ends, cut, cut[1:]):
            hit = np.flatnonzero(on[c0:c1]) + c0
            t0, t1 = hit[0] * hop / sr, (hit[-1] + 1) * hop / sr
            a, b = max(c0 * hop / sr, t0 - 0.03), min(c1 * hop / sr, t1 + 0.07)
            y = x[int(a * sr) : int(b * sr)].copy()
            n, m = int(0.008 * sr), int(0.03 * sr)
            y[:n] *= np.linspace(0, 1, n)
            y[-m:] *= np.linspace(1, 0, m)
            w = [[max(0, u - a), min(b - a, v - a)] for u, v in at[k0:k1]]
            w[0][0], w[-1][1] = t0 - a, t1 - a
            for q, r in zip(w, w[1:]):
                r[0] = max(r[0], q[0] + 0.04)
                q[1] = min(q[1], r[0])
            y, w = tighten(y, sr, w, quiet)
            sf.write(os.path.join(folder, f"{i}.wav"), y, sr)
            made[i] = dict(id=i, who=lines[i]["who"], say=lines[i]["say"], dur=round(len(y) / sr, 3), words=[[round(u, 3), round(v, 3)] for u, v in w], take=p["take"])
            print(f"{i:8s} {len(y) / sr:.2f} s from {p['take']}")
    json.dump([made[i] for i in lines], open(os.path.join(folder, "timing.json"), "w"), indent=1)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("do", choices=["invent", "speak", "check", "use"])
    ap.add_argument("what", help="hiding or explainer; for `check`, the folder of takes")
    ap.add_argument("--out", default="takes")
    ap.add_argument("--work")
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    if a.do == "check":
        return check(a.what)
    script = json.load(open(os.path.join(HERE, "script.json")))[a.what]
    os.makedirs(a.out, exist_ok=True)
    say = {l["id"]: l["say"] for l in script["lines"]}
    whole = lambda t: " ".join(say[i] for i in t["lines"])
    t0 = time.time()
    if a.do == "use":
        return use(script, a.out, os.path.join(a.work, "voice", a.what))
    if a.do == "invent":
        invent([(n, v["like"], v["chat"]) for n, v in script["voices"].items()], a.out, a.seed)
    else:
        speak([(n, t["voice"], whole(t)) for n, t in script["takes"].items()], a.out, a.seed)
    print(f"{time.time() - t0:.0f} s")


if __name__ == "__main__":
    sys.exit(main())
