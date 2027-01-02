"""Makes the soundtrack of the how-to-play video: the voice, the music and every sound.

    python mix.py --voice DIR --film DIR --sounds DIR --out mix.wav [--stems DIR]

--voice   what voice.py wrote (timing.json and one WAV per chapter)
--film    what film.mjs wrote (one JSON per chapter, with the moments a sound is heard and the real-life shots)
--sounds  the unpacked npm package game-sound-effects: recorded footsteps and the air of the woods (all CC0)

The music is played here, note by note, so there is nothing to license. The phone sounds are the app's own recipes
(src/client/device/feedback.ts).
"""
import argparse
import json
import os
import sys
import wave

import numpy as np

SR = 48_000
FPS = 30
rng = np.random.default_rng(7)


# ------------------------------------------------------------------ helpers
def t_axis(dur):
    return np.arange(int(dur * SR)) / SR


def env(n, attack, release, hold=None):
    """Up in `attack` seconds, down over the last `release`."""
    a, r = max(1, int(attack * SR)), max(1, int(release * SR))
    e = np.ones(n)
    e[: min(a, n)] = np.linspace(0, 1, min(a, n))
    e[-min(r, n) :] *= np.linspace(1, 0, min(r, n)) ** 1.6
    return e


def eq(x, curve):
    """Shape the spectrum: curve(frequencies) gives the gain for each."""
    n = len(x)
    f = np.fft.rfftfreq(n, 1 / SR)
    return np.fft.irfft(np.fft.rfft(x) * curve(f), n)


def low(fc, order=2):
    return lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * order))


def high(fc, order=2):
    return lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 1e-3)) ** (2 * order))


def bell(fc, db, width=0.7):
    return lambda f: 10 ** (db / 20 * np.exp(-((np.log2(np.maximum(f, 1) / fc) / width) ** 2)))


def follow(x, attack=0.012, release=0.28, hop=240):
    """How loud a signal is over time, smoothed (every `hop` samples)."""
    n = len(x) // hop
    p = np.sqrt((x[: n * hop].reshape(n, hop) ** 2).mean(1) + 1e-12)
    out = np.zeros(n)
    a, r = np.exp(-hop / SR / attack), np.exp(-hop / SR / release)
    v = 0.0
    for i in range(n):
        k = a if p[i] > v else r
        v = k * v + (1 - k) * p[i]
        out[i] = v
    return np.interp(np.arange(len(x)), np.arange(n) * hop + hop / 2, out)


class Bed:
    """A stereo track you drop sounds on."""

    def __init__(self, dur):
        self.x = np.zeros((2, int(dur * SR) + SR * 6))

    def add(self, t, snd, gain=1.0, pan=0.0):
        i = int(round(t * SR))
        if i < 0 or i >= self.x.shape[1]:
            return
        if snd.ndim == 1:
            th = (pan + 1) * np.pi / 4
            snd = np.stack([snd * np.cos(th), snd * np.sin(th)]) * np.sqrt(2)
        n = min(snd.shape[1], self.x.shape[1] - i)
        self.x[:, i : i + n] += snd[:, :n] * gain


# ------------------------------------------------------------------ the phone's own sounds
def tone(freq, dur, kind="sine", gain=0.18):
    t = t_axis(dur + 0.03)
    ph = 2 * np.pi * freq * t
    if kind == "sine":
        w = np.sin(ph)
    else:  # a few harmonics instead of raw edges, so nothing buzzes on a small speaker
        w = np.zeros_like(t)
        for k in range(1, 16):
            if k * freq > 14_000:
                break
            if kind == "square" and k % 2:
                w += np.sin(ph * k) / k * 1.27
            if kind == "sawtooth":
                w += np.sin(ph * k) / k * 0.64 * (-1) ** (k + 1)
            if kind == "triangle" and k % 2:
                w += np.sin(ph * k) / k**2 * 0.81 * (-1) ** ((k - 1) // 2)
    up = np.minimum(1, t / 0.02)
    down = np.where(t > 0.02, np.exp(-(t - 0.02) / max(0.02, dur - 0.02) * 6.4), 1)
    return w * up * down * gain


def seq(*parts):
    """Several tones, each with its own start."""
    n = max(int((at + len(s) / SR) * SR) + 1 for at, s in parts)
    out = np.zeros(n)
    for at, s in parts:
        i = int(at * SR)
        out[i : i + len(s)] += s
    return out


def noise(dur, curve):
    return eq(rng.standard_normal(int(dur * SR)), curve)


def bells(notes, step, dur=0.9, gain=0.12):
    def one(f):
        t = t_axis(dur)
        return (np.sin(2 * np.pi * f * t) * np.exp(-t * 5) + 0.4 * np.sin(2 * np.pi * f * 2.0 * t) * np.exp(-t * 8) + 0.16 * np.sin(2 * np.pi * f * 5.4 * t) * np.exp(-t * 22)) * np.minimum(1, t / 0.004)

    return seq(*[(i * step, one(f) * gain) for i, f in enumerate(notes)])


def sounds():
    s = {
        "ping": seq((0, tone(880, 0.12)), (0.14, tone(1320, 0.18))),
        "pinged": seq((0, tone(660, 0.12, "square", 0.1)), (0.18, tone(660, 0.12, "square", 0.1)), (0.36, tone(990, 0.2, "square", 0.1))),
        "tag": seq((0, tone(220, 0.3, "sawtooth", 0.14)), (0.3, tone(165, 0.4, "sawtooth", 0.14))),
        "zone": seq(*[(i * 0.15, tone(740, 0.1, "triangle", 0.2)) for i in range(3)]),
        "start": seq((0, tone(523, 0.12)), (0.12, tone(659, 0.12)), (0.24, tone(784, 0.12)), (0.36, tone(1047, 0.3))),
        "good": seq((0, tone(784, 0.1)), (0.1, tone(1047, 0.2))),
        "urgent": seq((0, tone(988, 0.15, "square", 0.08)), (0.18, tone(784, 0.15, "square", 0.08)), (0.36, tone(988, 0.15, "square", 0.08))),
        "msg": tone(1046, 0.08, "sine", 0.1),
        "shout": seq((0, tone(1046, 0.1, "triangle", 0.16)), (0.12, tone(1318, 0.16, "triangle", 0.16))),
    }
    t = t_axis(0.09)
    s["tap"] = np.sin(2 * np.pi * (1500 - 5200 * t) * t) * np.exp(-t * 85) * 0.16 + np.sin(2 * np.pi * 210 * t) * np.exp(-t * 60) * 0.14
    t = t_axis(0.05)
    s["key"] = np.sin(2 * np.pi * 2100 * t) * np.exp(-t * 150) * 0.1 + noise(0.05, high(2500)) * np.exp(-t * 180) * 0.03
    t = t_axis(0.11)
    s["pop"] = np.sin(2 * np.pi * (420 * t + 3200 * t**2)) * np.exp(-t * 34) * np.minimum(1, t / 0.003) * 0.17
    t = t_axis(0.62)
    shape = np.exp(-(((t - 0.27) / 0.115) ** 2))
    s["whoosh"] = (noise(0.62, lambda f: low(1500)(f) * high(260)(f)) * shape * 0.5 + noise(0.62, lambda f: low(5200)(f) * high(1500)(f)) * np.exp(-(((t - 0.31) / 0.08) ** 2)) * 0.22) * 0.34
    t = t_axis(0.5)
    s["hit"] = np.sin(2 * np.pi * (58 * t + 9 * (1 - np.exp(-t * 26)))) * np.exp(-t * 11) * 0.5 + noise(0.5, lambda f: low(3800)(f) * high(300)(f)) * np.exp(-t * 48) * 0.3
    s["hit"] = seq((0, s["hit"]), (0.03, bells([1175, 1568], 0.06, 0.6, 0.07)))
    t = t_axis(0.07)
    s["tick"] = np.sin(2 * np.pi * 1250 * t) * np.exp(-t * 95) * 0.17 + np.sin(2 * np.pi * 2480 * t) * np.exp(-t * 130) * 0.06
    s["blip"] = tone(880, 0.1, "sine", 0.1)
    s["blip2"] = tone(1320, 0.08, "sine", 0.1)
    s["win2"] = bells([1047, 1319, 1568, 2093], 0.075, 0.9, 0.1)
    # The buzz of a phone on a table.
    t = t_axis(0.72)
    on = ((t < 0.2) | ((t > 0.28) & (t < 0.48)) | (t > 0.56)).astype(float)
    on = np.convolve(on, np.ones(300) / 300, "same")
    s["buzz"] = eq(np.sign(np.sin(2 * np.pi * 164 * t)) * (0.7 + 0.3 * np.sin(2 * np.pi * 41 * t)), lambda f: low(900)(f) * high(120)(f)) * on * 0.13
    # The win: a little fanfare and the pop of the confetti.
    t = t_axis(0.5)
    brass = [(0, 349.2, 0.16), (0.16, 440, 0.16), (0.32, 523.3, 0.16), (0.48, 698.5, 0.9)]
    parts = [(at, sum(tone(f * m, d * 1.5, "sawtooth", g) for m, g in ((1, 0.1), (1.003, 0.08), (0.5, 0.05)))) for at, f, d in brass]
    parts += [(0.48, tone(f, 1.3, "sawtooth", 0.05)) for f in (440, 523.3, 880)]
    s["win"] = eq(seq(*parts), low(3600, 1)) + 0
    s["win"] = seq((0, s["win"]), (0.02, noise(0.5, lambda f: low(7000)(f) * high(700)(f)) * np.exp(-t * 26) * 0.24), (0.62, bells([1397, 1760, 2093, 2794], 0.07, 1.1, 0.07)))
    return s


LEVEL = {"tap": 0.9, "key": 0.8, "whoosh": 0.85, "pop": 0.85, "tick": 1.0, "hit": 0.9, "win": 1.0, "buzz": 1.0, "blip": 0.9, "blip2": 0.9, "ping": 0.95, "pinged": 0.8, "urgent": 0.7, "tag": 0.8, "zone": 0.8, "good": 0.75, "start": 0.85, "msg": 0.8, "shout": 0.8, "win2": 0.9}

# ------------------------------------------------------------------ the music
BPM = 104
BEAT = 60 / BPM
BAR = BEAT * 4
midi = lambda n: 440 * 2 ** ((n - 69) / 12)
# D minor 7, B flat major 7, F, C: works for running and for resting.
CHORDS = [
    dict(bass=38, pad=[57, 60, 65, 69], arp=[62, 65, 69, 72, 74, 72, 69, 65]),
    dict(bass=34, pad=[58, 62, 65, 69], arp=[62, 65, 70, 74, 77, 74, 70, 65]),
    dict(bass=41, pad=[57, 60, 65, 67], arp=[60, 65, 69, 72, 77, 72, 69, 65]),
    dict(bass=36, pad=[55, 60, 64, 67], arp=[60, 64, 67, 72, 76, 72, 67, 64]),
]


def pad_chord(notes, dur):
    t = t_axis(dur)
    out = np.zeros((2, len(t)))
    for n in notes:
        f = midi(n)
        for side, cents in ((0, -5), (1, 5), (0, 2), (1, -2)):
            ff = f * 2 ** (cents / 1200)
            ph = rng.uniform(0, 2 * np.pi)
            for k in range(1, 7):
                out[side] += np.sin(2 * np.pi * ff * k * t + ph * k) / k * np.exp(-(k - 1) * 0.55)
    return out * env(len(t), 0.5, 0.9) * 0.02


def pluck(n, bright=1.0):
    f = midi(n)
    t = t_axis(0.62)
    w = np.sin(2 * np.pi * f * t) * np.exp(-t * 7.5) + 0.32 * bright * np.sin(2 * np.pi * f * 4 * t) * np.exp(-t * 22) + 0.1 * bright * np.sin(2 * np.pi * f * 9.2 * t) * np.exp(-t * 60)
    return w * np.minimum(1, t / 0.003) * 0.1


def chug(n):
    """A short, muted synth note for the chases."""
    f = midi(n)
    t = t_axis(0.2)
    w = sum(np.sin(2 * np.pi * f * k * t) / k * np.exp(-t * (9 + 6 * k)) for k in range(1, 9))
    return w * np.minimum(1, t / 0.003) * 0.075


def bass_note(n, dur):
    f = midi(n)
    t = t_axis(dur)
    return (np.sin(2 * np.pi * f * t) + 0.42 * np.sin(4 * np.pi * f * t) + 0.16 * np.sin(6 * np.pi * f * t)) * env(len(t), 0.008, 0.09) * np.exp(-t * 1.6) * 0.17


def drums():
    t = t_axis(0.34)
    kick = np.sin(2 * np.pi * (46 * t + 3.4 * (1 - np.exp(-t * 32)))) * np.exp(-t * 11) * 0.42
    t = t_axis(0.2)
    clap = noise(0.2, lambda f: low(5200)(f) * high(900)(f)) * (np.exp(-t * 30) + 0.5 * np.exp(-(((t - 0.012) / 0.004) ** 2))) * 0.11
    t = t_axis(0.07)
    hat = noise(0.07, high(7000, 3)) * np.exp(-t * 75) * 0.06
    t = t_axis(0.12)
    shake = noise(0.12, lambda f: high(4500)(f) * low(9000)(f)) * np.exp(-(((t - 0.03) / 0.022) ** 2)) * 0.05
    return kick, clap, hat, shake


def reverb(x, secs=1.6, seed=3):
    """A small, soft room."""
    r = np.random.default_rng(seed)
    n = int(secs * SR)
    t = np.arange(n) / SR
    m = 1
    while m < x.shape[1] + n:
        m *= 2
    out = np.zeros_like(x)
    for c in (0, 1):
        ir = eq(r.standard_normal(n) * np.exp(-t * 4.6), lambda f: low(4200, 1)(f) * high(240, 1)(f))
        ir[: int(0.012 * SR)] = 0
        ir /= np.sqrt((ir**2).sum())
        out[c] = np.fft.irfft(np.fft.rfft(x[c], m) * np.fft.rfft(ir, m), m)[: x.shape[1]]
    return out


def at_home(v, wet=0.12):
    """The first echoes of a small room, a little different in each ear. Without them a voice seems to come from nowhere."""
    n = int(0.16 * SR)
    t = np.arange(n) / SR
    r = np.random.default_rng(11)
    m = 1 << int(np.ceil(np.log2(len(v) + n)))
    V = np.fft.rfft(v, m)
    out = []
    for size in (1.0, 1.13):
        ir = eq(r.standard_normal(n), low(4500, 1)) * np.exp(-t / 0.035) * (t > 0.008) * 0.035
        for ms, g in ((4.3, 0.5), (7.1, -0.42), (11.6, 0.33), (17.2, -0.26), (23.9, 0.2), (31.0, -0.14)):
            ir[int(ms * size / 1000 * SR)] += g
        out.append(v + wet * np.fft.irfft(V * np.fft.rfft(eq(ir, low(6000, 1)), m), m)[: len(v)])
    return np.stack(out)


def automation(points, n):
    """Straight lines between (seconds, level) points."""
    p = sorted(points)
    return np.interp(np.arange(0, n, 480) / SR, [a for a, _ in p], [b for _, b in p]).repeat(480)[:n]


def music(dur, moods, stops):
    """moods: [(seconds, {layer: level})]; stops: [(from, to)] where the band holds its breath."""
    layers = {k: Bed(dur) for k in ("pad", "pluck", "bass", "beat", "hats", "chase")}
    kick, clap, hat, shake = drums()
    pads = [pad_chord(c["pad"], BAR + 0.9) for c in CHORDS]
    plucks: dict = {}
    chugs: dict = {}
    bar = 0
    while bar * BAR < dur + 1:
        c = CHORDS[bar % 4]
        t0 = bar * BAR
        layers["pad"].add(t0 - 0.05 if bar else 0, pads[bar % 4])
        turn = bar // 4 % 4
        # The melody rests now and then, so it doesn't nag.
        steps = {0: [0, 3, 4, 6], 1: [0, 2, 3, 5, 6], 2: [0, 3, 6], 3: [0, 1, 3, 4, 6, 7]}[turn]
        for i in steps:
            n = c["arp"][(i + turn) % 8] + 12
            plucks.setdefault(n, pluck(n))
            v = 0.95 if i == 0 else 0.72
            for k, (d, g) in enumerate(((0, 1), (0.75 * BEAT, 0.34), (1.5 * BEAT, 0.15))):
                layers["pluck"].add(t0 + i * BEAT / 2 + d, plucks[n], v * g, (-0.25 if i % 2 else 0.25) * (1 if k == 0 else -2.4))
        for b, d in ((0, 0.9), (1.5, 0.4), (2.5, 0.42), (3.5, 0.3)):
            layers["bass"].add(t0 + b * BEAT, bass_note(c["bass"] + (12 if b == 3.5 else 0), d * BEAT * 1.25))
        for b in range(4):
            layers["beat"].add(t0 + b * BEAT, kick, 1 if b % 2 == 0 else 0.86)
            if b % 2:
                layers["beat"].add(t0 + b * BEAT, clap, 1, 0.1)
            layers["hats"].add(t0 + (b + 0.5) * BEAT, hat, 1, 0.25)
            for q in range(4):
                layers["hats"].add(t0 + (b + q / 4) * BEAT, shake, 0.9 if q % 2 == 0 else 0.55, -0.3)
        for q in range(16):
            n = c["bass"] + 24 + (0, 0, 12, 0, 7, 0, 12, 0, 0, 0, 12, 0, 7, 10, 12, 7)[q]
            chugs.setdefault(n, chug(n))
            layers["chase"].add(t0 + q * BEAT / 4, chugs[n], 1 if q % 4 == 0 else 0.7, 0.35 if q % 2 else -0.35)
        bar += 1
    n = layers["pad"].x.shape[1]
    out = np.zeros((2, n))
    wet = np.zeros((2, n))
    for k, b in layers.items():
        pts = []
        last = 0.0
        for t, m in moods:
            pts += [(t - 0.5, last), (t + 0.5, m.get(k, 0.0))]
            last = m.get(k, 0.0)
        a = automation(pts or [(0, 0)], n)
        x = b.x * a
        out += x
        wet += x * {"pad": 0.35, "pluck": 0.4, "chase": 0.18, "beat": 0.05, "hats": 0.08, "bass": 0.0}[k]
    out += reverb(wet) * 0.55
    gate = np.ones(n)
    for a, b in stops:
        t = np.arange(n) / SR
        gate *= 1 - np.clip(np.minimum((t - a) / 0.04, (b - t) / 0.35), 0, 1)
    return out * gate


# ------------------------------------------------------------------ real life
# What is heard in the footage besides the air of the woods. feet: how many people, on what, steps a second, how loud
# (dB); extra: [(seconds into the shot, recording, dB)].
RUN = dict(on="concrete", pace=2.9)
WALK = dict(on="path", pace=1.75)
REAL = {
    "in-run": dict(feet=dict(RUN, people=4, gain=-3)),
    "in-sprint": dict(feet=dict(RUN, people=3, gain=-4)),
    "in-back": dict(feet=dict(WALK, people=4, gain=-9)),
    "w-hand": dict(feet=dict(RUN, people=3, gain=-9)),
    "q-group": dict(feet=dict(WALK, people=5, gain=-9)),
    "q-run": dict(feet=dict(RUN, people=3, gain=-3)),
    "q-hunt": dict(extra=[(0.1, "opengameart/twig_snap-1", -9), (1.5, "opengameart/leaves-2", -11)]),
    "q-catch": dict(feet=dict(RUN, people=3, gain=-3)),
    "q-lift": dict(feet=dict(WALK, people=3, gain=-10)),
    "q-maya": dict(feet=dict(RUN, people=2, gain=-9, pace=1.5)),
    "s-random": dict(feet=dict(WALK, people=5, gain=-9)),
    "r-run": dict(feet=dict(RUN, people=2, gain=-3)),
    "r-ava": dict(extra=[(1.4, "opengameart/twig_snap-2", -12)]),
    "c-turn": dict(extra=[(0.55, "opengameart/twig_snap-1", -4)]),
    "p-kai": dict(feet=dict(RUN, people=2, gain=-5)),
    "p-go": dict(feet=dict(RUN, people=2, gain=-3)),
    "p-ava": dict(feet=dict(RUN, people=2, gain=-3)),
    "p-gone": dict(extra=[(0.1, "opengameart/wind-2", -12)]),
    "t-sam": dict(feet=dict(WALK, people=2, gain=-8)),
    "t-chase": dict(feet=dict(RUN, people=3, gain=-3)),
    "t-touch": dict(feet=dict(RUN, people=3, gain=-6, pace=2.0)),
    "t-laugh": dict(feet=dict(WALK, people=3, gain=-10)),
    "t-out": dict(feet=dict(WALK, people=1, gain=-10, on="grass")),
    "a-close": dict(feet=dict(RUN, people=2, gain=-3)),
    "a-go": dict(feet=dict(WALK, people=1, gain=-5, on="grass")),
    "d-kai": dict(feet=dict(WALK, people=1, gain=-3)),
    "d-ava": dict(feet=dict(WALK, people=1, gain=-3, on="grass")),
    "d-near": dict(extra=[(0.3, "opengameart/leaves-2", -14)]),
    "z-late": dict(feet=dict(RUN, people=1, gain=-4)),
    "z-back": dict(feet=dict(RUN, people=1, gain=-5, on="grass")),
    "z-stare": dict(extra=[(0.1, "opengameart/twig_snap-1", -6)]),
    "o-run": dict(feet=dict(RUN, people=1, gain=-3)),
    "l-kai": dict(feet=dict(RUN, people=2, gain=-3)),
    "l-clock": dict(feet=dict(RUN, people=1, gain=-5)),
    "l-chase": dict(feet=dict(RUN, people=2, gain=-3)),
    "l-run": dict(feet=dict(RUN, people=2, gain=-3)),
    "m-names": dict(feet=dict(WALK, people=4, gain=-12)),
    "m-infect": dict(feet=dict(WALK, people=5, gain=-9)),
    "b-walk": dict(feet=dict(WALK, people=4, gain=-10)),
}
# These weren't filmed in the woods.
STREET = {"y-road"}


def lorry(d):
    """A lorry going past: a low rumble and the hiss of wet tyres that come and go."""
    t = t_axis(d)
    near = np.exp(-(((t - 1.25) / 0.85) ** 2))
    motor = sum(np.sin(2 * np.pi * (46 * k * t + 0.5 * k * np.sin(2 * np.pi * 0.35 * t)) + k) / k for k in range(1, 7)) * 0.07
    tyres = noise(d, lambda f: low(2600)(f) * high(300)(f)) * 0.1 + noise(d, lambda f: low(260)(f) * high(45)(f)) * 0.55
    town = noise(d, lambda f: low(700)(f) * high(70)(f)) * 0.05
    return (motor + tyres) * near + town


def real_life(bed, shots, folder):
    """The sound of the footage: shots is [(name, from, to)] in the whole film's time."""
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../promo-video"))
    import sound as P  # the promo's recorded footsteps

    bank = P.Bank(folder)
    db = lambda x: 10 ** (x / 20)
    woods = [(a, b) for n, a, b in shots if n not in STREET]
    joined = []
    for a, b in sorted(woods):
        if joined and a - joined[-1][1] < 0.3:
            joined[-1][1] = max(b, joined[-1][1])
        else:
            joined.append([a, b])
    air = P.wide(P.loop(bank.get("opengameart/forest-3"), max([b - a for a, b in joined] + [3]) + 1)) * db(-15)
    for a, b in joined:
        n = int((b - a + 0.5) * SR)
        bed.add(max(0, a - 0.1), air[:, :n] * env(n, 0.12, 0.5))
    for name, a, b in shots:
        d = b - a
        what = REAL.get(name, {})
        if "feet" in what:
            f = dict(what["feet"])
            g = db(f.pop("gain"))
            x = P.steps(bank, d, f["on"], f["pace"], f["people"])
            n = min(x.shape[1], int((d + 0.12) * SR))
            bed.add(a, x[:, :n] * env(n, 0.04, 0.14), g * 0.8)
        for at, rec, gain in what.get("extra", []):
            x = bank.get(rec)[: int((d - at + 0.3) * SR)]
            bed.add(a + at, x * env(len(x), 0.004, 0.25), db(gain))
        if name in STREET:
            x = lorry(d + 0.3)
            bed.add(a - 0.05, x * env(len(x), 0.1, 0.35), 0.8)


# ------------------------------------------------------------------ putting it together
def read_wav(path):
    with wave.open(path) as w:
        assert w.getsampwidth() == 2 and w.getnchannels() == 1
        x = np.frombuffer(w.readframes(w.getnframes()), np.int16) / 32768
        r = w.getframerate()
    # 24 kHz to 48 kHz, through the spectrum: exact, and no hiss from cheap interpolation.
    assert SR % r == 0
    k = SR // r
    X = np.fft.rfft(x)
    return np.fft.irfft(np.concatenate([X, np.zeros(len(x) * k // 2 + 1 - len(X))]), len(x) * k) * k


def write_wav(path, x):
    y = (np.clip(x, -1, 1).T * 32767).round().astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(y.tobytes())


CALM = dict(pad=1.0, pluck=0.55)
LIGHT = dict(pad=0.8, pluck=0.85, bass=0.6, hats=0.5)
FULL = dict(pad=0.75, pluck=1.0, bass=0.95, beat=0.85, hats=0.8)
TENSE = dict(pad=1.0, bass=0.8, hats=0.7, chase=0.45)
CHASE = dict(pad=0.7, bass=1.0, beat=0.9, hats=0.9, chase=1.0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice", required=True)
    ap.add_argument("--film", required=True)
    ap.add_argument("--sounds", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--stems")
    a = ap.parse_args()
    chapters = json.load(open(os.path.join(a.voice, "timing.json")))["chapters"]
    starts, at = {}, 0.0
    for c in chapters:
        starts[c["id"]] = at
        at += round(c["dur"] * FPS) / FPS
    dur = at
    cue = lambda ch, name, d=0.0: starts[ch] + next(c for c in chapters if c["id"] == ch)["cues"][name] + d

    voice, fx = Bed(dur), Bed(dur)
    for c in chapters:
        voice.add(starts[c["id"]], np.tile(read_wav(os.path.join(a.voice, f"{c['id']}.wav")), (2, 1)))
    bank = sounds()
    pans = [0.0, 0.12, -0.12]
    shots = []
    for c in chapters:
        film = json.load(open(os.path.join(a.film, f"{c['id']}.json")))
        shots += [(x["shot"], starts[c["id"]] + x["t0"], starts[c["id"]] + min(x["t1"], c["dur"])) for x in film.get("live", [])]
        for i, s in enumerate(film["sounds"]):
            if s["name"] not in bank:
                raise SystemExit(f"no recipe for the sound {s['name']!r} in {c['id']}")
            fx.add(starts[c["id"]] + s["t"], bank[s["name"]], LEVEL.get(s["name"], 0.8) * s.get("gain", 1), pans[i % 3])

    outside = Bed(dur)
    real_life(outside, shots, a.sounds)

    S = lambda ch: starts[ch]
    win = cue("final", "time", 0.15)
    moods = [
        (0.5, CALM), (cue("welcome", "six"), LIGHT),
        (S("quick"), FULL), (cue("quick", "zone"), CHASE), (cue("quick", "win2", 2.85), FULL),
        (S("setup"), LIGHT), (cue("setup", "lobby"), CALM), (cue("setup", "zone"), LIGHT), (cue("setup", "start"), FULL),
        (S("roles"), TENSE), (cue("roles", "run"), CHASE),
        (S("screen"), CALM), (cue("screen", "mates"), LIGHT),
        (S("pings"), TENSE), (cue("pings", "move"), CHASE), (cue("pings", "every"), LIGHT),
        (S("tag"), CHASE), (cue("tag", "touch", 1.2), LIGHT), (cue("tag", "pin"), CALM), (cue("tag", "out"), LIGHT),
        (S("safe"), CHASE), (cue("safe", "in", 0.4), LIGHT), (cue("safe", "lobby"), CALM),
        (S("drops"), LIGHT), (cue("drops", "decoy"), dict(LIGHT, beat=0.45)), (cue("drops", "switch"), CALM),
        (S("zone"), TENSE), (cue("zone", "shrink"), CHASE), (cue("zone", "live"), TENSE), (cue("zone", "back"), CHASE),
        (S("radio"), LIGHT),
        (S("final"), TENSE), (cue("final", "leo"), CHASE), (cue("final", "maya"), dict(pad=1.0, hats=0.6)), (cue("final", "chase"), dict(CHASE, chase=1.25)), (win, FULL), (cue("final", "awards"), LIGHT),
        (S("modes"), FULL), (cue("modes", "und"), TENSE),
        (S("safety"), CALM),
        (S("outro"), FULL),
    ]
    band = music(dur, moods, [(win - 0.02, win + 1.5), (cue("tag", "touch", 0.08), cue("tag", "touch", 0.87)), (dur - 1.9, dur + 9)])
    # The last note.
    end = Bed(dur)
    for n, d in ((41, 0), (53, 0), (65, 0.02), (69, 0.05), (72, 0.08), (77, 0.12)):
        end.add(dur - 1.9 + d, np.tile(pluck(n, 0.7), (2, 1)), 1.4)
    end.add(dur - 1.95, pad_chord([53, 57, 60, 65], 1.9), 1.6)
    end.x += reverb(end.x) * 0.4

    # Voice: no rumble, as bright as a voice close to a microphone (the model's are a bit muffled), and evened out.
    v = voice.x[0]
    v = eq(v, lambda f: high(80, 2)(f) * bell(1000, -1.5, 0.6)(f) * bell(4200, 6.5, 0.8)(f) * bell(10_500, 4, 0.5)(f))
    loud = follow(v, 0.006, 0.16)
    ref = np.sqrt((v[loud > 0.02] ** 2).mean())
    v *= np.clip((np.maximum(loud, 1e-4) / ref) ** -0.32, 0.6, 1.6)
    v *= 0.118 / np.sqrt((v[loud > 0.02] ** 2).mean())
    talk = np.clip(follow(v, 0.03, 0.42) / 0.05, 0, 1)
    n = voice.x.shape[1]
    vo = at_home(v)
    duck = 1 - 0.56 * talk
    mus = (band[:, :n] * duck + end.x) * 1.0
    # A dip where the voice lives, so the words stay clear.
    mus = np.stack([eq(c, bell(1900, -3.5, 1.2)) for c in mus])
    eff = fx.x * (1 - 0.18 * talk) * 0.72
    woods = outside.x * (1 - 0.3 * talk) * 1.05
    total = vo + mus * 0.62 + eff + woods
    # Catch the few peaks that go over.
    peak = follow(np.abs(total).max(0), 0.001, 0.08, 48) * 1.0
    total *= np.minimum(1, 0.62 / np.maximum(peak, 1e-6)) ** 0.6
    total = np.tanh(total * 1.05) / 1.05
    m = int(dur * SR)
    write_wav(a.out, total[:, :m] * 0.97)
    if a.stems:
        os.makedirs(a.stems, exist_ok=True)
        for name, x in (("voice", vo), ("music", mus * 0.62), ("sounds", eff), ("outside", woods)):
            write_wav(os.path.join(a.stems, f"{name}.wav"), x[:, :m])
    print(f"{dur:.2f} s, peak {np.abs(total[:, :m]).max():.2f}")


if __name__ == "__main__":
    main()
