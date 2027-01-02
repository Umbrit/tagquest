"""The soundtrack of a promo video: the voices, real recorded footsteps, breath and night air, the app's own sounds, music.

    python3 sound.py hiding --work DIR --sounds DIR --out hiding.wav

--sounds is the unpacked npm package game-sound-effects (every recording in it is CC0). What is heard when is in cuts.py.
"""
import argparse
import os
import subprocess
import sys

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

import beats
from beats import SR, Track, band, fade, high, low

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../howto-video"))
import mix as app_sounds  # noqa: E402

rng = np.random.default_rng(21)
db = lambda x: 10 ** (x / 20)


def load(path):
    x, r = sf.read(path, always_2d=True, dtype="float64")
    x = x.mean(1)
    if r != SR:
        g = np.gcd(int(r), SR)
        x = resample_poly(x, SR // g, int(r) // g)
    return x


def loud(x):
    """How loud it is while it's making a sound."""
    n = 960
    p = np.sqrt((x[: len(x) // n * n].reshape(-1, n) ** 2).mean(1) + 1e-12) if len(x) >= n else np.array([np.sqrt((x**2).mean())])
    return np.sqrt((p[p > p.max() * 0.1] ** 2).mean())


def follow(x, attack, release, hop=48):
    """The level of a signal, smoothed."""
    n = len(x) // hop + 1
    y = np.zeros(n * hop)
    y[: len(x)] = np.abs(x)
    p = y.reshape(n, hop).max(1)
    a, r = np.exp(-hop / SR / attack), np.exp(-hop / SR / release)
    out, v = np.zeros(n), 0.0
    for i, q in enumerate(p):
        k = a if q > v else r
        v = k * v + (1 - k) * q
        out[i] = v
    return np.interp(np.arange(len(x)), np.arange(n) * hop + hop / 2, out)


# ------------------------------------------------------------------ voices
def voice(x, place):
    """Sounds like a phone's microphone: not a studio. `place`: 'room' (a voice-over at home), 'outside', 'near' (hushed, close), 'far'."""
    x = high(x, 90, 2)
    x = x / loud(x) * 0.12
    e = follow(x, 0.004, 0.09)
    x = x * np.minimum(1, (np.maximum(e, 1e-4) / 0.16) ** -0.45)  # evens out the loud words
    x = x + 0.3 * band(x, 2400, 5200, 1)  # words stay clear on a small speaker
    x = np.tanh(x * 1.6) / 1.6
    x = low(x, {"room": 12_500, "outside": 11_000, "near": 12_000, "far": 8_500}[place], 1)
    x = np.r_[x, np.zeros(int(0.35 * SR))]
    if place in ("room", "near", "outside", "far"):
        # First echoes off the nearest walls, or off the one they hide behind.
        wet = {"room": 0.3, "near": 0.12, "outside": 0.09, "far": 0.2}[place]
        ir = np.zeros(int(0.3 * SR))
        r = np.random.default_rng(5)
        size = {"room": 1.0, "near": 1.4, "outside": 2.2, "far": 2.4}[place]
        for ms, g in ((3.1, 0.5), (5.3, -0.42), (8.7, 0.36), (12.9, 0.3), (17.1, -0.24), (23.7, 0.18)):
            ir[int(ms * size / 1000 * SR)] += g
        t = np.arange(len(ir)) / SR
        ir += low(r.standard_normal(len(ir)), 5000) * np.exp(-t / 0.035) * (t > 0.006) * (0.05 if place == "room" else 0.02)
        n = 1 << int(np.ceil(np.log2(len(x) + len(ir))))
        x = x + wet * np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(ir, n), n)[: len(x)]
    return x


# ------------------------------------------------------------------ recorded sounds
class Bank:
    def __init__(self, folder):
        self.dir = os.path.join(folder, "public", "sounds")
        self.app = {k: v for k, v in app_sounds.sounds().items()}
        self.kept = {}

    def get(self, name):
        if name not in self.kept:
            if name.startswith("app/"):
                x = np.interp(np.arange(0, len(self.app[name[4:]]), app_sounds.SR / SR), np.arange(len(self.app[name[4:]])), self.app[name[4:]])
            elif name == "buzz":
                x = buzz()
            elif name == "boom":
                x = beats.boom()
            elif name == "rise":
                x = beats.rise(1.2)
            else:
                x = load(os.path.join(self.dir, f"{name}.mp3"))
            self.kept[name] = x / max(1e-6, loud(x)) * 0.1
        return self.kept[name]


def buzz(pattern=(0.19, 0.09, 0.19)):
    """A phone buzzing in a hand."""
    parts = []
    for i, d in enumerate(pattern):
        t = np.arange(int(d * SR)) / SR
        if i % 2:
            parts.append(np.zeros(len(t)))
            continue
        f = 168 + 10 * np.minimum(1, t / 0.05)
        ph = 2 * np.pi * np.cumsum(f) / SR
        x = np.sin(ph) + 0.45 * np.sin(2 * ph + 0.6) + 0.3 * np.sin(3 * ph + 1.1) + 0.16 * np.sin(5 * ph) + 0.1 * np.sin(8 * ph)
        x += high(rng.standard_normal(len(t)), 1800) * 0.05 * (0.6 + 0.4 * np.sin(ph))
        parts.append(x * np.minimum(1, t / 0.025) * np.minimum(1, (d - t) / 0.04))
    return np.concatenate(parts)


SURFACE = {
    "concrete": [(f"impact-sounds/footstep_concrete_00{i}", 0) for i in range(5)],
    "grass": [(f"impact-sounds/footstep_grass_00{i}", 0) for i in range(5)],
    "path": [(f"impact-sounds/footstep_snow_00{i}", 0) for i in range(5)],
}


def steps(bank, to, kind="concrete", pace=2.9, people=1):
    """Running feet, every step a different recording, never quite in time."""
    bed = Track(to)
    for p in range(people):
        t = rng.uniform(0, 0.3)
        own = pace * rng.uniform(0.92, 1.08)
        pan, gain = rng.uniform(-0.55, 0.55), db(rng.uniform(-5, 0))
        side = 0
        while t < to:
            name, _ = SURFACE[kind][rng.integers(0, 5)]
            s = bank.get(name)
            k = rng.uniform(0.9, 1.1)
            s = np.interp(np.arange(0, len(s) - 1, k), np.arange(len(s)), s)
            if kind == "concrete":
                # The scuff of a trainer on top of the thud.
                n = int(0.07 * SR)
                u = np.arange(n) / SR
                scuff = band(rng.standard_normal(n), 1800, 7500) * np.exp(-u * 60) * np.minimum(1, u / 0.004) * 0.05
                s = np.r_[s, np.zeros(max(0, n - len(s)))]
                s[:n] += scuff * rng.uniform(0.5, 1.2)
            bed.add(t, s, gain * (1 if side else 0.86) * db(rng.uniform(-2.5, 1)), np.clip(pan + (0.08 if side else -0.08), -1, 1))
            side ^= 1
            t += 1 / own * rng.uniform(0.95, 1.05)
    return bed.x[:, : int((to + 0.4) * SR)]


def loop(x, d):
    """Makes a recording last, without a seam."""
    f = int(0.8 * SR)
    if len(x) < 3 * f:
        raise SystemExit("too short to loop")
    out = x.copy()
    u = np.linspace(0, np.pi / 2, f)
    while len(out) < d * SR:
        out = np.r_[out[:-f], out[-f:] * np.cos(u) + x[:f] * np.sin(u), x[f:]]
    return out[: int(d * SR)]


def wide(x):
    """A mono recording of a place, spread to both ears."""
    d = int(0.013 * SR)
    side = np.r_[np.zeros(d), x[:-d]] * 0.5
    return np.stack([x + side, x - side]) * 0.9


# ------------------------------------------------------------------ all of it
def build(cut, work, sounds):
    dur = cut["frames"] / 30
    bank = Bank(sounds)
    talk, fx, air = Track(dur), Track(dur), Track(dur)
    for l in cut["lines"]:
        x = voice(load(os.path.join(work, "voice", cut["voice"], f"{l['id']}.wav")), l.get("place", "room"))
        talk.add(l["at"], x, db(l.get("gain", 0)), l.get("pan", 0))
    for s in cut["sounds"]:
        kind = s["do"]
        if kind == "hit":
            x = bank.get(s["name"])
            if s.get("rate"):
                x = np.interp(np.arange(0, len(x) - 1, s["rate"]), np.arange(len(x)), x)
            if s.get("from") or s.get("for"):
                a = int(s.get("from", 0) * SR)
                x = fade(x[a : a + int(s.get("for", 99) * SR)], 0.01, min(0.15, s.get("for", 1) / 3))
            fx.add(s["t"], x, db(s.get("gain", 0)), s.get("pan", 0))
        elif kind == "steps":
            d = s["to"] - s["t"]
            x = steps(bank, d, s.get("on", "concrete"), s.get("pace", 2.9), s.get("people", 1))
            n = x.shape[1]
            t = np.arange(n) / SR
            x = x * np.clip(t / 0.06, 0, 1) * np.clip((d + 0.12 - t) / 0.12, 0, 1)
            if s.get("grow"):
                x = x * db(s["grow"] * np.clip(t / d, 0, 1))
            if s.get("echo"):
                x = x + beats.room(x, 1.5, 3800) * s["echo"]
            fx.add(s["t"], x, db(s.get("gain", 0)))
        elif kind == "air":
            d = s["to"] - s["t"]
            x = wide(loop(bank.get(s["name"]), d))
            t = np.arange(x.shape[1]) / SR
            air.add(s["t"], x * np.clip(t / s.get("in", 0.4), 0, 1) * np.clip((d - t) / s.get("out", 0.4), 0, 1), db(s.get("gain", 0)))
    n = int(dur * SR)
    t = np.arange(n) / SR
    music = np.zeros((2, n))
    for m in cut.get("music", []):
        x = getattr(beats, m["track"])(m["to"] - m["t"], **m.get("how", {}))
        g = np.interp(np.arange(x.shape[1]) / SR, *zip(*[(a - m["t"], b) for a, b in m.get("level", [(m["t"], 0)])]))
        i = int(m["t"] * SR)
        k = min(x.shape[1], n - i)
        music[:, i : i + k] += x[:, :k] * db(g[:k])
    v, e, a = talk.x[:, :n], fx.x[:, :n], air.x[:, :n]
    lev = follow(v.mean(0), 0.02, 0.32)
    busy = np.clip(lev / 0.06, 0, 1)
    duck = cut.get("duck", 7)
    # The music steps back while someone talks, most of all where the words are.
    words = np.stack([band(c, 700, 4200, 1) for c in music])
    music = (music - 0.35 * words * busy) * db(-duck * busy)
    total = v * 1.0 + e * db(-1.5 * busy) + a + music
    # Level: about -14 LUFS, as phones expect, and never over -1 dB.
    total = np.stack([high(c, 32) for c in total])
    p = follow(np.abs(total).max(0), 0.002, 0.12)
    total = total * np.minimum(1, (0.5 / np.maximum(p, 1e-6)) ** 0.55)
    f = np.clip((dur - t) / 0.06, 0, 1) * np.clip(t / 0.01, 0, 1)
    parts = {"voice": v, "effects": e, "air": a, "music": music}
    return total * f, parts


def master(x, path):
    """Sets the loudness, measured the way the video apps do."""
    raw = path + ".raw.wav"
    sf.write(raw, x.T, SR, subtype="FLOAT")
    out = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", raw, "-af", "loudnorm=I=-14:TP=-1.2:LRA=9:print_format=summary", "-f", "null", "-"], capture_output=True, text=True).stderr
    got = float(next(l for l in out.splitlines() if "Input Integrated" in l).split()[-2])
    y = x * db(-14 - got)
    # Catch the peaks: look ahead a little, turn down, never clip.
    lim = db(-1.5)
    need = np.minimum(1, lim / np.maximum(np.abs(y).max(0), 1e-9))
    hop = 48
    m = need[: len(need) // hop * hop].reshape(-1, hop).min(1)
    k = 6
    m = np.minimum.reduce([np.r_[m[i:], np.ones(i)] for i in range(k)] + [np.r_[np.ones(i), m[: len(m) - i]] for i in range(1, k)])
    m = np.convolve(np.r_[np.full(k, m[0]), m, np.full(k, m[-1])], np.hanning(2 * k + 1) / np.hanning(2 * k + 1).sum(), "valid")
    y = y * np.interp(np.arange(y.shape[1]), np.arange(len(m)) * hop + hop / 2, m)
    sf.write(path, np.clip(y, -db(-1), db(-1)).T, SR, subtype="PCM_24")
    os.remove(raw)
    return got


def main():
    import edit

    ap = argparse.ArgumentParser()
    ap.add_argument("name")
    ap.add_argument("--work", required=True)
    ap.add_argument("--sounds", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--parts", help="a folder for the voice, effects and music on their own")
    a = ap.parse_args()
    cut = edit.plan(a.name, a.work)
    x, parts = build(cut, a.work, a.sounds)
    master(x, a.out)
    for k, p in parts.items():
        if a.parts:
            sf.write(os.path.join(a.parts, f"{a.name}-{k}.wav"), p.T, SR)
    print(f"{a.out}: {x.shape[1] / SR:.2f} s; " + ", ".join(f"{k} {20 * np.log10(loud(p.mean(0)) + 1e-9):.1f} dB" for k, p in parts.items()))


if __name__ == "__main__":
    main()
