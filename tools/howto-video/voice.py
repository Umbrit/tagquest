"""The voice-over: script.mjs -> one WAV per chapter, and timing.json with when every word and cue is said.

The narrator is made up (voice.json). Maya1 invents her from a description and acts her moods, and Qwen3-TTS says every line
the way she acted that mood. Both are free (Apache-2.0) and run on a plain processor, and nobody real is copied.

    pip install torch torchaudio transformers snac qwen-tts faster-whisper librosa soundfile

    python3 voice.py invent --takes DIR --seed 1   her first words, then each mood, carrying on from them (slow: minutes each)
    python3 voice.py speak --takes DIR --seed 1    every line once; run it with a few seeds (--only pings,tag.3 for some of them)
    python3 voice.py check --takes DIR             what is heard in each take, how quick it is, and how much its tune moves
    python3 voice.py build --takes DIR --out DIR   the liveliest take of every line that has all its words, cut into chapters

Keep the folder of takes: another computer doesn't make the same ones from the same seed. When the pick of a line isn't the
best one, put the better take in `picks` in voice.json.
"""
import argparse
import difflib
import glob
import json
import os
import re
import subprocess
import time
import wave
import zlib

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SR = 24000
LEAD, TAIL, GAP = 0.5, 0.5, 0.36  # quiet before a chapter's first word, after its last, and between lines
LOUD = {"chat": 0, "hype": 1.5, "hush": -1.5, "calm": -0.5}  # how loud each mood is next to a chat, in dB
HOME = {"chat": 225, "hype": 255, "hush": 215, "calm": 230}  # the middle of her voice in each mood, in Hz
VOICE = json.load(open(f"{HERE}/voice.json"))


# ------------------------------------------------------------------ the script
def parse(line):
    """'[[cue]]Take {thirty|30} seconds.' -> spoken words, shown words (index of the spoken word each one starts at), cues."""
    spoken, shown, cues = [], [], {}
    for tok in re.findall(r"\[\[\w+\]\]|\{[^}]*\}[^\s\[]*|[^\s\[{]+(?:\{[^}]*\}[^\s\[]*)?", line):
        m = re.fullmatch(r"\[\[(\w+)\]\]", tok)
        if m:
            cues[m[1]] = len(spoken)
            continue
        m = re.fullmatch(r"\{([^|}]*)\|([^}]*)\}(\S*)", tok)
        say, show = (m[1] + m[3], m[2] + m[3]) if m else (tok, tok)
        shown.append((show, len(spoken)))
        spoken += say.split()
    return spoken, shown, cues


def script():
    js = f"import {{ CHAPTERS }} from {json.dumps('file://' + HERE + '/script.mjs')}; console.log(JSON.stringify(CHAPTERS))"
    chapters = json.loads(subprocess.run(["node", "--input-type=module", "-e", js], capture_output=True, text=True, check=True).stdout)
    for c in chapters:
        for k, l in enumerate(c["lines"]):
            l = l if isinstance(l, dict) else {"text": l}
            spoken, shown, cues = parse(l["text"])
            c["lines"][k] = {"id": f"{c['id']}.{k + 1}", "how": l.get("how", "chat"), "gap": l.get("gap"), "spoken": spoken, "shown": shown, "cues": cues}
    return chapters


def save(path, x, **about):
    import soundfile as sf

    sf.write(path + ".wav", x, SR)
    json.dump({**about, "seconds": round(len(x) / SR, 2)}, open(path + ".json", "w"))


# ------------------------------------------------------------------ Maya1: a voice out of nothing, and its moods
SOH, BOS, EOT, EOH, SOA, SOS, EOS, CODES = 128259, 128000, 128009, 128260, 128261, 128257, 128258, 128266


def invent(takes, seed):
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer

    torch.jit.script = getattr(torch.jit, "script", lambda f: f)  # snac still asks for it
    from snac import SNAC

    tok = AutoTokenizer.from_pretrained("maya-research/maya1")
    model = AutoModelForCausalLM.from_pretrained("maya-research/maya1", dtype=torch.bfloat16).eval()
    speaker = SNAC.from_pretrained("hubertsiuzdak/snac_24khz").eval()

    def act(text, before=None):
        """Says the text, straight after what she said before, so it's the same person."""
        said = f"{before['said']} {text}" if before else text
        codes = before["codes"] if before else []
        ids = [SOH, BOS] + tok.encode(f'<description="{VOICE["like"]}"> {said}', add_special_tokens=False) + [EOT, EOH, SOA, SOS] + [c + CODES for c in codes]
        with torch.inference_mode():
            y = model.generate(torch.tensor([ids]), max_new_tokens=int(84 * (2 + len(text.split()) / 2)), min_new_tokens=28, do_sample=True, temperature=0.6, top_p=0.9, repetition_penalty=1.1, eos_token_id=EOS, pad_token_id=EOS)[0, len(ids) :].tolist()
        new = [v - CODES for v in (y[: y.index(EOS)] if EOS in y else y) if CODES <= v < CODES + 7 * 4096]
        codes = (codes + new)[: (len(codes) + len(new)) // 7 * 7]
        s = [c % 4096 for c in codes]
        layers = [s[0::7], [v for k in range(0, len(s), 7) for v in (s[k + 1], s[k + 4])], [v for k in range(0, len(s), 7) for v in (s[k + 2], s[k + 3], s[k + 5], s[k + 6])]]
        with torch.inference_mode():
            x = speaker.decode([torch.tensor([c]) for c in layers])[0, 0].float().numpy()
        return x[(len(codes) - len(new)) // 7 * 2048 or 2048 :], codes, said

    first = f"{takes}/first"
    if not os.path.exists(first + ".json"):
        torch.manual_seed(seed)
        x, codes, said = act(VOICE["first"])
        save(first, x, text=plain(said), said=said, codes=codes)
    her = json.load(open(first + ".json"))
    for i, (mood, text) in enumerate(VOICE["moods"].items()):
        t = time.time()
        torch.manual_seed(seed * 1000 + i)
        x, _, _ = act(text, her)
        save(f"{takes}/{mood}-s{seed}", x, text=plain(text))
        print(f"{mood}-s{seed}: {len(x) / SR:.1f} s, made in {time.time() - t:.0f} s", flush=True)


plain = lambda s: re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s)).strip()


# ------------------------------------------------------------------ Qwen3-TTS: the lines, in that voice and that mood
def speak(takes, seed, only, batch=8):
    import torch
    from qwen_tts import Qwen3TTSModel

    jobs = [l for c in script() for l in c["lines"] if (not only or c["id"] in only or l["id"] in only) and not os.path.exists(f"{takes}/{l['id']}-s{seed}.wav")]
    model = Qwen3TTSModel.from_pretrained("Qwen/Qwen3-TTS-12Hz-1.7B-Base", device_map="cpu", dtype=torch.bfloat16)
    sample = lambda take: model.create_voice_clone_prompt(ref_audio=f"{takes}/{take}.wav", ref_text=json.load(open(f"{takes}/{take}.json"))["text"])[0]
    her = sample("first").ref_spk_embedding
    turn = lambda refs: refs[(seed - 1) % len(refs)]  # the takes she goes by: seed 1 the first one, seed 2 the second…
    moods = {m: sample(turn(VOICE["refs"][m])) for m in {l["how"] for l in jobs}}
    for m in moods.values():
        m.ref_spk_embedding = her  # whatever her mood, it's her
    jobs.sort(key=lambda l: len(l["spoken"]))  # a batch takes as long as its longest line
    for i in range(0, len(jobs), batch):
        part, t = jobs[i : i + batch], time.time()
        torch.manual_seed(seed * 1000 + i)
        room = int(50 + 12.5 * 1.5 * len(part[-1]["spoken"]) / 2.2)  # a take that fills this has run away
        waves, sr = model.generate_voice_clone(text=[" ".join(l["spoken"]) for l in part], language=["English"] * len(part), voice_clone_prompt=[moods[l["how"]] for l in part], max_new_tokens=room)
        assert sr == SR
        for l, x in zip(part, waves):
            save(f"{takes}/{l['id']}-s{seed}", np.asarray(x, np.float32), text=" ".join(l["spoken"]), how=l["how"])
        print(f"{' '.join(l['id'] for l in part)}: {time.time() - t:.0f} s", flush=True)


# ------------------------------------------------------------------ what came out
SAME = {"1": "one", "2": "two", "3": "three", "4": "four", "5": "five", "6": "six", "20": "twenty", "30": "thirty", "60": "sixty", "okay": "ok", "ooh": "oh", "ye": "yeah", "yeh": "yeah"}
norm = lambda s: [SAME.get(w, w).replace("'", "") for w in re.sub(r"[^a-z0-9' ]", " ", re.sub(r"['’]s\b", "", s.lower())).replace("s o s", "sos").split()]
NAMES = "Tag Quest, runners, taggers, Maya, Kai, Ava, Leo, Zara, Sam, ping, zone, lobby, QR code, PIN, Ghost, Decoy, Radar, Scan, Sonar, Infection, Surge, Undercover, SOS."


def tune(x):
    """How much the pitch moves, in semitones: all in all, and from one phrase to the next. A flat reading is under 2.5 and 0.7."""
    import librosa

    f0, ok, _ = librosa.pyin(x, fmin=65, fmax=600, sr=16_000, frame_length=1024, hop_length=160)
    db = 20 * np.log10(librosa.feature.rms(y=x, frame_length=1024, hop_length=160)[0][: len(f0)] + 1e-6)
    top = np.percentile(db, 95)
    ok = ok & np.isfinite(f0) & (db > top - 30)
    if ok.sum() < 20:
        return 0, 0, 0, 0
    st = 12 * np.log2(np.where(ok, f0, np.median(f0[ok])) / np.median(f0[ok]))
    off = np.flatnonzero(np.diff(np.r_[0, db < top - 28, 0]))
    pauses = [(a, b) for a, b in zip(off[::2], off[1::2]) if b - a > 18 and a > 0 and b < len(db)]
    edges = [0, *(e for p in pauses for e in p), len(db)]
    phrases = [st[a:b][ok[a:b]].mean() for a, b in zip(edges[::2], edges[1::2]) if ok[a:b].sum() > 25]
    return float(np.median(f0[ok])), float(st[ok].std()), float(np.std(phrases)), max([(b - a) / 100 for a, b in pauses], default=0)


def check(takes):
    """Listens to every take it hasn't heard yet and writes down what it heard, next to it."""
    import librosa
    import soundfile as sf
    from faster_whisper import WhisperModel

    ears = WhisperModel("small.en", device="cpu", compute_type="int8")
    for path in sorted(p[:-4] for p in glob.glob(f"{takes}/*.wav")):
        if os.path.exists(path + ".heard.json"):
            continue
        x = librosa.resample(sf.read(path + ".wav", dtype="float32")[0], orig_sr=SR, target_sr=16_000)
        parts, _ = ears.transcribe(x, word_timestamps=True, beam_size=3, language="en", condition_on_previous_text=False, initial_prompt=NAMES)
        words = [w for p in parts for w in p.words]
        want, got = norm(json.load(open(path + ".json"))["text"]), norm(" ".join(w.word for w in words))
        wrong = [f"{' '.join(want[a:b])} -> {' '.join(got[c:d])}" for how, a, b, c, d in difflib.SequenceMatcher(None, want, got, autojunk=False).get_opcodes() if how != "equal"]
        hz, moves, between, pause = tune(x)
        h = {"wrong": wrong, "pace": round(len(got) / max(0.3, words[-1].end - words[0].start), 2) if words else 0, "hz": round(hz), "moves": round(moves, 2), "between": round(between, 2), "pause": pause}
        json.dump(h, open(path + ".heard.json", "w"))
        print(f"{os.path.basename(path):14s} {len(x) / 16_000:5.1f} s  {h['pace']:.1f} words a second  {hz:3.0f} Hz  moves {moves:.1f}, {between:.1f} between phrases  {'; '.join(wrong) or 'every word right'}", flush=True)


# ------------------------------------------------------------------ the best takes, as chapters
def align(x, words, _model=[]):
    """When each of these words is said, in seconds: the sounds of the take, fitted to the letters that we know are in it."""
    import torch
    import torchaudio

    b = torchaudio.pipelines.WAV2VEC2_ASR_BASE_960H
    if not _model:
        _model.append(b.get_model().eval())
    letter = {c: i for i, c in enumerate(b.get_labels())}
    ids, of = [], []
    for k, w in enumerate(words):
        if k:
            ids.append(letter["|"]), of.append(-1)
        for c in re.sub(r"[^A-Z']", "", w.upper().replace("’", "'")):
            ids.append(letter[c]), of.append(k)
    with torch.inference_mode():
        y = torch.tensor(x)[None]
        e = torch.log_softmax(_model[0]((y - y.mean()) / (y.std() + 1e-6))[0], -1)
    path, score = torchaudio.functional.forced_align(e, torch.tensor([ids]), blank=0)
    spans = torchaudio.functional.merge_tokens(path[0], score[0].exp(), blank=0)
    step = len(x) / 16_000 / e.shape[1]
    return [[min(s.start for s, o in zip(spans, of) if o == k) * step, max(s.end for s, o in zip(spans, of) if o == k) * step] for k in range(len(words))]


loud = lambda x, secs: 10 * np.log10(np.convolve(x**2, np.ones(int(secs * SR)) / int(secs * SR), "same") + 1e-10)


def widen(x, t):
    """The letters sit a little inside their word: moves each edge out to where its sound starts, or has died away."""
    db = loud(x, 0.008)
    quiet, hop = max(np.percentile(db, 5) + 6, np.percentile(db, 97) - 36), int(0.004 * SR)
    for k, w in enumerate(t):
        i, stop = int(w[0] * SR), int(max(t[k - 1][1] if k else 0, w[0] - 0.12) * SR)
        while i - hop > stop and db[i - hop] > quiet:
            i -= hop
        j, stop = int(w[1] * SR), int(min(t[k + 1][0] if k + 1 < len(t) else len(x) / SR, w[1] + 0.25) * SR)
        while j + hop < stop and db[j + hop] > quiet:
            j += hop
        w[:] = i / SR, j / SR
    return t


def shorten(x, t, most=0.5):
    """Nobody stops for longer than this in the middle of a line: the middle of the pause goes."""
    for k in range(len(t) - 1, 0, -1):
        a, b = t[k - 1][1], t[k][0]
        if b - a > most:
            i, j, n = int((a + most / 2) * SR), int((b - most / 2) * SR), int(0.012 * SR)
            u = np.linspace(0, 1, n)
            x = np.r_[x[:i], x[i : i + n] * (1 - u) + x[j : j + n] * u, x[j + n :]]
            for w in t[k:]:
                w[:] = [v - (j - i) / SR for v in w]
    return x, t


def line(path, l):
    """A line from her breath before it to just after its last sound, as loud as its mood, and when its words are said."""
    import librosa
    import soundfile as sf

    x = sf.read(path, dtype="float32")[0]
    x, t = shorten(x, widen(x, align(librosa.resample(x, orig_sr=SR, target_sr=16_000), l["spoken"])))
    db, first = loud(x, 0.01), int(t[0][0] * SR)
    lo = max(0, first - int(0.38 * SR))
    breath = np.flatnonzero(db[lo:first] > np.percentile(db, 97) - 48)
    a = max(0, lo + breath[0] - int(0.02 * SR)) if len(breath) > 0.05 * SR else max(0, first - int(0.07 * SR))
    y = x[a : int((t[-1][1] + 0.14) * SR)].copy()
    n, m = int(0.015 * SR), int(0.07 * SR)
    y[:n] *= np.linspace(0, 1, n)
    y[-m:] *= np.linspace(1, 0, m) ** 1.5
    db = loud(y, 0.03)
    y *= 10 ** ((-22 + LOUD[l["how"]] - 10 * np.log10(np.mean(y[db > np.percentile(db, 95) - 22] ** 2))) / 20)
    return y, [[u - a / SR, v - a / SR] for u, v in t]


def worth(h, how):
    """What a take is worth: a tune that moves, up to what a lively person does, at a pace you can follow, and not so much higher
    or lower than she usually talks in that mood that it sounds like someone else."""
    off = abs(12 * np.log2(max(h["hz"], 1) / HOME[how]))
    return min(h["moves"], 5) + min(h["between"], 2) - 2 * max(0, h["pace"] - 3.9) - 2 * max(0, 2.3 - h["pace"]) - 2 * max(0, h["pause"] - 0.8) - max(0, off - 2)


def best(takes, l):
    if l["id"] in VOICE["picks"]:
        return VOICE["picks"][l["id"]]
    heard = {os.path.basename(p)[: -len(".heard.json")]: json.load(open(p)) for p in glob.glob(f"{takes}/{l['id']}-s*.heard.json")}
    right = {take: worth(h, l["how"]) for take, h in heard.items() if not h["wrong"]}
    assert right, f"no take of {l['id']} has every word right: speak it with another seed"
    return max(right, key=right.get)


def build(takes, out, only):
    os.makedirs(out, exist_ok=True)
    old = {c["id"]: c for c in json.load(open(f"{out}/timing.json"))["chapters"]} if only else {}
    made = []
    for c in script():
        if only and c["id"] not in only:
            made.append(old[c["id"]])
            continue
        parts, pos, words, cues, ends = [np.zeros(int(c.get("lead", LEAD) * SR), np.float32)], c.get("lead", LEAD), [], {}, []
        for k, l in enumerate(c["lines"]):
            take = best(takes, l)
            y, t = line(f"{takes}/{take}.wav", l)
            starts = [i for _, i in l["shown"]] + [len(l["spoken"])]
            words += [{"w": w, "t0": round(pos + t[i][0], 3), "t1": round(pos + t[j - 1][1], 3)} for (w, i), j in zip(l["shown"], starts[1:])]
            cues.update({name: round(pos + t[i][0], 3) for name, i in l["cues"].items()})
            ends.append(len(words))
            # Nobody leaves the same gap every time.
            gap = l["gap"] or GAP + (zlib.crc32(l["id"].encode()) % 100 / 100 - 0.5) * 0.18
            parts += [y.astype(np.float32), np.zeros(int((gap if k + 1 < len(c["lines"]) else c.get("tail", TAIL)) * SR), np.float32)]
            pos += (len(parts[-2]) + len(parts[-1])) / SR
            print(f"  {take}")
        pcm = np.clip(np.concatenate(parts), -1, 1)
        with wave.open(f"{out}/{c['id']}.wav", "wb") as f:
            f.setnchannels(1), f.setsampwidth(2), f.setframerate(SR)
            f.writeframes((pcm * 32767).astype("<i2").tobytes())
        made.append({"id": c["id"], "title": c["title"], "dur": round(len(pcm) / SR, 3), "words": words, "lines": ends, "cues": cues})
        print(f"{c['id']:8s} {made[-1]['dur']:6.1f} s  {len(words)} words", flush=True)
    json.dump({"chapters": made}, open(f"{out}/timing.json", "w"), indent=1)
    print(f"total {sum(c['dur'] for c in made):.1f} s")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("do", choices=["invent", "speak", "check", "build"])
    ap.add_argument("--takes", required=True)
    ap.add_argument("--out")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--only", type=lambda s: s.split(","), help="chapters or, for speak, lines: pings,tag.3")
    a = ap.parse_args()
    os.makedirs(a.takes, exist_ok=True)
    {"invent": lambda: invent(a.takes, a.seed), "speak": lambda: speak(a.takes, a.seed, a.only), "check": lambda: check(a.takes), "build": lambda: build(a.takes, a.out, a.only)}[a.do]()


if __name__ == "__main__":
    main()
