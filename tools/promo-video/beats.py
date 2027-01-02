"""The music for the promo videos, played note by note, so there is nothing to license and no copyright claims.

    garage(seconds)   an easy two-step groove, for the video where someone explains the game
    chase(seconds)    fast drum and bass, for running
    hush(seconds)     a low, nervous hum, for hiding
"""
import numpy as np
from scipy.signal import butter, sosfilt, sosfilt_zi

SR = 48_000
rng = np.random.default_rng(11)
midi = lambda n: 440 * 2 ** ((n - 69) / 12)


def axis(d):
    return np.arange(int(d * SR)) / SR


def low(x, f, order=2):
    return sosfilt(butter(order, min(f, SR * 0.45), "low", fs=SR, output="sos"), x)


def high(x, f, order=2):
    return sosfilt(butter(order, f, "high", fs=SR, output="sos"), x)


def band(x, a, b, order=2):
    return sosfilt(butter(order, [a, min(b, SR * 0.45)], "band", fs=SR, output="sos"), x)


def sweep(x, cut, order=2, hop=240):
    """A low-pass whose corner moves: cut is a function of seconds."""
    out = np.empty_like(x)
    zi = None
    for i in range(0, len(x), hop):
        sos = butter(order, float(np.clip(cut(i / SR), 30, SR * 0.45)), "low", fs=SR, output="sos")
        if zi is None:
            zi = sosfilt_zi(sos) * x[0]
        out[i : i + hop], zi = sosfilt(sos, x[i : i + hop], zi=zi)
    return out


def saw(f, d, cents=0.0, phase=None):
    """A saw without the harsh top: harmonics only up to 15 kHz."""
    t = axis(d)
    f = f * 2 ** (cents / 1200)
    p = rng.uniform(0, 2 * np.pi) if phase is None else phase
    n = int(min(60, 15_000 / f))
    k = np.arange(1, n + 1)[:, None]
    return (np.sin(k * (2 * np.pi * f * t + p)) / k).sum(0) * 0.6


def fade(x, a=0.003, r=0.01):
    n, m = min(len(x), max(1, int(a * SR))), min(len(x), max(1, int(r * SR)))
    x = x.copy()
    x[:n] *= np.linspace(0, 1, n)
    x[-m:] *= np.linspace(1, 0, m)
    return x


class Track:
    def __init__(self, d):
        self.x = np.zeros((2, int(d * SR) + 4 * SR))

    def add(self, t, s, g=1.0, pan=0.0):
        i = int(round(t * SR))
        if s.ndim == 1:
            a = (pan + 1) * np.pi / 4
            s = np.stack([s * np.cos(a), s * np.sin(a)]) * np.sqrt(2)
        if i < 0:
            s, i = s[:, -i:], 0
        n = min(s.shape[1], self.x.shape[1] - i)
        if n > 0:
            self.x[:, i : i + n] += s[:, :n] * g


# ------------------------------------------------------------------ drums
def kick(d=0.32, deep=47, punch=1.0):
    t = axis(d)
    f = deep + 130 * np.exp(-t * 42) + 420 * np.exp(-t * 260)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9.5)
    x += high(rng.standard_normal(len(t)), 2500) * np.exp(-t * 420) * 0.22 * punch
    return fade(np.tanh(x * 1.7) / 1.25, 0.0008, 0.03)


def snare(d=0.26, tone=188, crack=1.0):
    t = axis(d)
    body = np.sin(2 * np.pi * (tone * t + 5 * (1 - np.exp(-t * 60)))) * np.exp(-t * 24) + 0.5 * np.sin(2 * np.pi * tone * 1.74 * t) * np.exp(-t * 34)
    n = rng.standard_normal(len(t))
    fizz = band(n, 1400, 10_500) * np.exp(-t * 19) * 0.62 + high(n, 5200) * np.exp(-t * 55) * 0.5 * crack
    return fade(np.tanh((body * 0.72 + fizz) * 1.35) * 0.8, 0.0006, 0.04)


def clap(d=0.24):
    t = axis(d)
    e = sum(np.where(t >= a, np.exp(-(t - a) * 230), 0) for a in (0, 0.011, 0.021)) * 0.55 + np.where(t >= 0.031, np.exp(-(t - 0.031) * 24), 0)
    return fade(band(rng.standard_normal(len(t)), 950, 7800) * e * 0.62, 0.0006, 0.04)


METAL = (2053, 3044, 3696, 5227, 5400, 8002)


def hat(d=0.05, decay=75):
    t = axis(max(0.03, d))
    m = sum(np.sign(np.sin(2 * np.pi * f * t + i)) for i, f in enumerate(METAL)) / 6
    x = high(m * 0.45 + rng.standard_normal(len(t)) * 0.55, 7600, 3)
    return fade(x * np.exp(-t * decay) * 0.5, 0.0006, 0.008)


def shaker(d=0.09):
    t = axis(d)
    return band(rng.standard_normal(len(t)), 4200, 11_000) * np.exp(-(((t - 0.028) / 0.02) ** 2)) * 0.3


def rim():
    t = axis(0.06)
    return fade((np.sin(2 * np.pi * 1720 * t) * np.exp(-t * 95) + np.sin(2 * np.pi * 455 * t) * np.exp(-t * 70)) * 0.34, 0.0006, 0.01)


def rise(d, top=9000):
    """Builds up to the next part."""
    t = axis(d)
    u = t / d
    x = sweep(rng.standard_normal(len(t)), lambda s: 300 + top * (s / d) ** 2.2) * u**1.8 * 0.5
    f = 180 * 2 ** (1.6 * u)
    x += high(np.sin(2 * np.pi * np.cumsum(f) / SR) * u**2 * 0.18, 150)
    return fade(x, 0.02, 0.012)


def boom(d=1.5, f=41):
    t = axis(d)
    x = np.sin(2 * np.pi * (f * t + 3.2 * (1 - np.exp(-t * 15)))) * np.exp(-t * 3.1)
    x += low(rng.standard_normal(len(t)), 1900) * np.exp(-t * 7) * 0.35
    return fade(np.tanh(x * 1.5) * 0.75, 0.0008, 0.2)


def room(x, secs=1.1, damp=5200, seed=3, early=0.008):
    """A soft room for the claps and chords."""
    r = np.random.default_rng(seed)
    t = axis(secs)
    out = np.zeros_like(x)
    n = 1 << int(np.ceil(np.log2(x.shape[1] + len(t))))
    for c in (0, 1):
        ir = high(low(r.standard_normal(len(t)) * np.exp(-t * 6.9 / secs), damp), 220)
        ir[: int(early * SR)] = 0
        ir /= np.sqrt((ir**2).sum())
        out[c] = np.fft.irfft(np.fft.rfft(x[c], n) * np.fft.rfft(ir, n), n)[: x.shape[1]]
    return out


def pump(n, kicks, depth=0.55, back=0.16):
    """Makes room for the kick, every time it hits."""
    g = np.ones(n)
    t = axis(back * 3)
    dip = 1 - depth * np.exp(-t / back * 1.6) * np.minimum(1, t / 0.004)
    for k in kicks:
        i = int(k * SR)
        m = min(len(dip), n - i)
        if m > 0:
            g[i : i + m] = np.minimum(g[i : i + m], dip[:m])
    return g


def sub(n, d):
    f = midi(n)
    t = axis(d)
    x = np.sin(2 * np.pi * f * t) + 0.16 * np.sin(4 * np.pi * f * t) + 0.05 * np.sin(6 * np.pi * f * t)
    return fade(np.tanh(x * 1.2) * 0.72, 0.006, 0.03)


def level(x, db):
    """Sets a part's loudness where it plays."""
    p = np.sqrt((x**2).mean(0))
    on = p > p.max() * 0.02
    return x * 10 ** (db / 20) / np.sqrt((x[:, on] ** 2).mean() + 1e-12)


def glue(x, drive=1.15):
    return np.tanh(x * drive) / drive


# ------------------------------------------------------------------ the tracks
def stab(notes, d, bright=2600):
    """A short, warm chord."""
    t = axis(d)
    l, r = (sum(saw(midi(n), d, c) + 0.6 * saw(midi(n), d, -c - 3) for n in notes) for c in (6, -7))
    e = np.exp(-t * 7.5)
    return np.stack([fade(sweep(v, lambda s: 260 + bright * np.exp(-s * 15)) * e, 0.002, 0.03) for v in (l, r)]) * 0.16


def garage(dur, bpm=131, start=0.0, full=None, stop=None):
    """Two-step: kick on one and just before three and a half, clap on two and four, everything else leaning back a little."""
    beat = 60 / bpm
    six = beat / 4
    swing = 0.17 * six
    at = lambda bar, s: start + bar * 4 * beat + s * six + (swing if s % 2 else 0)
    bars = int(np.ceil((dur - start) / (4 * beat))) + 1
    full = start if full is None else full
    drums, tops, bass, chords, send = (Track(dur) for _ in range(5))
    k, c, r, h, o, sh = kick(0.28, 50), clap(), rim(), hat(0.05, 85), hat(0.22, 17), shaker()
    sn = snare(0.2, 205, 0.7)
    # F minor: Fm9, Fm9, Dbmaj9, Cm7.
    prog = [(29, [56, 60, 63, 67]), (29, [56, 60, 63, 67]), (25, [56, 60, 63, 65]), (24, [55, 58, 63, 67])]
    kicks = []
    for b in range(bars):
        root, notes = prog[b % 4]
        on = at(b, 0) >= full - 0.01
        if on:
            for s, g in ((0, 1.0), (10, 0.92)) + (((7, 0.5),) if b % 4 == 3 else ()):
                drums.add(at(b, s), k, g)
                kicks.append(at(b, s))
        for s in (4, 12):
            drums.add(at(b, s), c, 0.85 if on else 0.4, 0.04)
            send.add(at(b, s), c, 0.5)
            if on:
                drums.add(at(b, s), sn, 0.42)
        for s in (2, 6, 10, 14):
            tops.add(at(b, s), h, 0.9, 0.2)
        for s in (3, 9, 13, 15):
            tops.add(at(b, s), h, 0.34, -0.25)
        if on:
            tops.add(at(b, 14), o, 0.42, 0.15)
            for s in range(16):
                tops.add(at(b, s), sh, (0.5, 0.26, 0.4, 0.28)[s % 4], -0.35)
            for s, g in ((7, 0.34), (15, 0.28)):
                drums.add(at(b, s), r, g, -0.15)
        line = {0: [(0, 2.6, 0), (3, 1.6, 0), (6, 2.2, 12), (10, 1.4, 0), (13, 2.4, 7)], 1: [(0, 2.6, 0), (3, 1.6, 0), (6, 1.4, 10), (8, 1.4, 12), (11, 1.4, 7), (14, 1.6, 3)]}[b % 2]
        if on:
            for s, d, up in line:
                bass.add(at(b, s), sub(root + up, d * six), 0.9 if up < 12 else 0.66)
        for s, d, g in ((0, 0.3, 1.0), (3, 0.24, 0.72), (9, 0.22, 0.6)) if b % 2 == 0 else ((2, 0.26, 0.85), (8, 0.24, 0.7), (11, 0.2, 0.5)):
            x = stab(notes, d, 2600 if on else 900)
            chords.add(at(b, s), x, g)
            send.add(at(b, s), x, g * 0.9)
    n = drums.x.shape[1]
    duck = pump(n, kicks, 0.5)
    wet = room(send.x, 1.2)
    mix = level(drums.x, -17) + level(tops.x, -31) + level(bass.x * duck, -19) + level(chords.x * (0.35 + 0.65 * duck), -25) + level(wet, -31)
    return ending(glue(mix), dur, stop)


def reese(n, d, move):
    f = midi(n)
    l = saw(f, d, -9) + saw(f, d, 7) + 0.7 * saw(f * 2, d, 12)
    r = saw(f, d, 9) + saw(f, d, -6) + 0.7 * saw(f * 2, d, -11)
    return np.stack([fade(np.tanh(sweep(v, move) * 0.9), 0.006, 0.02) for v in (l, r)]) * 0.4


def chase(dur, bpm=174, start=0.0, drop=None, stop=None, half=()):
    """Drum and bass. Before `drop` only the tops and a build-up; from there on everything."""
    beat = 60 / bpm
    six = beat / 4
    at = lambda bar, s: start + bar * 4 * beat + s * six
    bars = int(np.ceil((dur - start) / (4 * beat))) + 1
    drop = start if drop is None else drop
    drums, tops, bass, low_, air, send = (Track(dur) for _ in range(6))
    k, s1, h, h2, sh = kick(0.22, 52, 1.2), snare(0.24, 196), hat(0.045, 95), hat(0.16, 24), shaker(0.07)
    ghost = snare(0.12, 220, 0.5)
    # F minor, two bars a step: F, F, Db, Eb.
    roots = [29, 29, 29, 29, 25, 25, 27, 27]
    kicks = []
    for b in range(bars):
        root = roots[b % 8]
        on = at(b, 0) >= drop - 0.01
        slow = any(x <= at(b, 0) + 0.01 < y for x, y in half)
        if on and not slow:
            hits = ((0, 1.0), (10, 0.95)) if b % 4 != 3 else ((0, 1.0), (6, 0.8), (10, 0.95))
            for s, g in hits:
                drums.add(at(b, s), k, g)
                kicks.append(at(b, s))
            for s in (4, 12):
                drums.add(at(b, s), s1, 1.0)
                send.add(at(b, s), s1, 0.35)
            for s, g in ((7, 0.2), (9, 0.16), (15, 0.24)) + (((14, 0.3), (13, 0.18)) if b % 4 == 3 else ()):
                drums.add(at(b, s) + 0.004, ghost, g, 0.1)
        elif on:
            drums.add(at(b, 0), k, 1.0)
            kicks.append(at(b, 0))
            drums.add(at(b, 8), s1, 0.9)
            send.add(at(b, 8), s1, 0.5)
        for s in range(0, 16, 2):
            tops.add(at(b, s), h, (1.0, 0.62)[s // 2 % 2] * (1 if on else 0.6), 0.18)
        for s in range(16):
            tops.add(at(b, s) + (0.006 if s % 2 else 0), sh, (0.5, 0.3, 0.42, 0.34)[s % 4] * (1 if on else 0.5), -0.3)
        if on:
            tops.add(at(b, 2), h2, 0.5, -0.1)
            tops.add(at(b, 10), h2, 0.4, 0.2)
            parts = [(0, 5.6, 0), (6, 3.6, 0), (10, 5.8, 3 if b % 2 else 0)] if not slow else [(0, 15.5, 0)]
            for s, d, up in parts:
                low_.add(at(b, s), sub(root + up, d * six), 1)
                wob = 420 if b % 2 else 260
                bass.add(at(b, s), reese(root + 12 + up, d * six, lambda q, w=wob, e=d * six: 240 + w * (1 + np.sin(2 * np.pi * q / (beat * 1.5) - 1.2)) + 500 * np.exp(-q * 18)), 1)
        # A thin, worried note over the top.
        for s, n in ((0, 72), (6, 75), (12, 74 if b % 4 != 3 else 79)):
            t = axis(0.5)
            x = (np.sin(2 * np.pi * midi(n) * t) + 0.3 * np.sin(2 * np.pi * midi(n) * 3 * t) * np.exp(-t * 12)) * np.exp(-t * 7) * np.minimum(1, t / 0.003)
            for e, g in ((0, 1), (3 * six, 0.42), (6 * six, 0.18)):
                air.add(at(b, s) + e, x, g * (0.9 if on else 0.7), 0.35 if e else -0.2)
            send.add(at(b, s), x, 0.35)
    n = drums.x.shape[1]
    duck = pump(n, kicks, 0.5, 0.12)
    mix = level(drums.x, -16.5) + level(tops.x, -30.5) + level(low_.x * duck, -19.5) + level(np.stack([high(c, 110) for c in bass.x]) * duck, -24) + level(air.x, -32) + level(room(send.x, 1.3), -32)
    if drop > start + 0.5:
        up = min(2.0, drop - start)
        extra = Track(dur)
        extra.add(drop - up, rise(up), 1)
        extra.add(drop, boom(), 1)
        mix += level(extra.x, -24)
    return ending(glue(mix), dur, stop)


def hush(dur, stop=None):
    """Holding your breath: a low hum with a slow pulse in it, and hardly any tune."""
    t = axis(dur + 4)
    out = np.zeros((2, len(t)))
    for n, g in ((26, 1.0), (33, 0.5), (38, 0.34), (41, 0.16), (45, 0.1)):
        for c, cents in ((0, -6), (1, 6), (0, 3), (1, -2)):
            f = midi(n) * 2 ** (cents / 1200)
            ph = rng.uniform(0, 6.28)
            out[c] += g * sum(np.sin(2 * np.pi * f * k * t + ph * k) / k**1.5 for k in (1, 2, 3, 4)) * (0.8 + 0.2 * np.sin(2 * np.pi * 0.13 * t + n))
    pulse = 0.55 + 0.45 * np.maximum(0, np.sin(2 * np.pi * t / 1.25)) ** 3
    return ending(level(out * pulse, -27), dur, stop)


def ending(x, dur, stop):
    """Cuts off at `stop` (or the end) with a short tail."""
    e = dur if stop is None else stop
    t = np.arange(x.shape[1]) / SR
    return (x * np.clip((e - t) / 0.05 + 1, 0, 1))[:, : int(dur * SR)]


if __name__ == "__main__":
    import sys

    import soundfile as sf

    for name, x in (("garage", garage(16, full=3.7)), ("chase", chase(14, drop=2.76)), ("hush", hush(8))):
        sf.write(f"{sys.argv[1]}/{name}.wav", x.T, SR)
        print(name, x.shape, f"peak {np.abs(x).max():.2f}")
