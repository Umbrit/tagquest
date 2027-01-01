"""Makes the real-life pictures of the how-to-play video: footage of the players, and hands holding phones in front of it.

    python3 live.py --clips DIR --out DIR                every shot in shots.py
    python3 live.py --clips DIR --out DIR --only a,b     just these
    python3 live.py --clips DIR --out DIR --sheet x.jpg --only a,b [--each 6]     a quick look: a few pictures of each

A shot becomes a folder of pictures and a list: where the phone's screen is in each one (the stage puts the running app
there, behind the fingers), and where the players' heads are (for their name tags).
"""
import argparse
import json
import os
import shutil
import sys
import time
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../promo-video"))
import footage as F  # noqa: E402
import hands as H  # noqa: E402
import shots as S  # noqa: E402
from footage import FPS  # noqa: E402

W, HH = F.W, F.H
CLIPS = CACHE = MODEL = ""


def clip(name):
    return os.path.join(CLIPS, f"{name}.mp4")


# ------------------------------------------------------------------ pictures at the right moments
def between(a, b, u, flow):
    """The picture a share u of the way from a to b, with everything moved along instead of faded."""
    h, w = a.shape[:2]
    k = 2 if max(h, w) > 1500 else 1
    ga, gb = (cv2.cvtColor(cv2.resize(p, (w // k, h // k), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY) for p in (a, b))
    f = flow.calc(ga, gb, None)
    r = flow.calc(gb, ga, None)
    f, r = (cv2.resize(x, (w, h), interpolation=cv2.INTER_LINEAR) * k for x in (f, r))
    gy, gx = np.mgrid[0:h, 0:w].astype(np.float32)
    x = cv2.remap(a, gx - f[..., 0] * u, gy - f[..., 1] * u, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    y = cv2.remap(b, gx - r[..., 0] * (1 - u), gy - r[..., 1] * (1 - u), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return cv2.addWeighted(x, 1 - u, y, u, 0)


def moments(n, speed, fps):
    """Which picture of the clip (with decimals) is on screen in each picture of the edit. speed: a number or [(t, speed), …]."""
    if isinstance(speed, (int, float)):
        return np.arange(n) * speed * fps / FPS
    t = np.arange(n) / FPS
    v = np.interp(t, *zip(*speed)) * fps / FPS
    return np.r_[0, np.cumsum(v)[:-1]]


def pictures(name, start, n, speed=1.0, smooth=None, want=None):
    """n pictures of a clip for the edit, 30 a second (None for the ones nobody wants)."""
    path = clip(name)
    fps = F.probe(path)[2]
    at = moments(n, speed, fps)
    steps = np.diff(at) if n > 1 else np.ones(1)
    if smooth is None:  # slower than it was filmed: make the pictures in between
        smooth = bool(np.median(steps) < 0.97)
    flow = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_FAST) if smooth else None
    src = F.read(path, start, int(np.ceil(at[-1])) + 2)
    a, b, k = next(src), None, 0
    for j, x in enumerate(at):
        i = int(np.floor(x + 1e-6)) if smooth else int(round(x))
        u = float(x - i) if smooth else 0.0
        while k < i:
            a, b, k = b if b is not None else next(src), None, k + 1
        if want is not None and j not in want:
            yield i, None
            continue
        if smooth and u > 0.04 and u < 0.96:
            if b is None:
                b = next(src)
            yield i, between(a, b, u, flow)
        elif smooth and u >= 0.96:
            if b is None:
                b = next(src)
            yield i + 1, b
        else:
            yield i, a
    src.close()


# ------------------------------------------------------------------ the players
def view(spec, t, sw, sh, seed):
    """Source pixels -> picture pixels at time t of a shot."""
    v = F.between(spec["view"], t)
    cx, cy, zoom = v[:3]
    turn = v[3] if len(v) > 3 else 0.0
    dx, dy, tw = F.sway(t, seed, spec.get("shake", 0.0)) if spec.get("shake") else (0, 0, 0)
    return F.framing(sw, sh, cx, cy, zoom, turn + tw, dx, dy, spec.get("flip", False))


def heads(spec, n, seed):
    """Where the players are in each picture of a shot, in the clip's pixels: {player: [x, y of the top of the head, its height]}.

    spec["who"]: {player: (seconds into the shot, x0, y0, x1, y1)}, a box round the head at one moment, in shares of the
    finished picture; a list of them where the head is lost on the way. Four numbers (seconds, x, y of the top, height)
    put the tag there by hand."""
    path = clip(spec["clip"])
    sw, sh, fps, _ = F.probe(path)
    at = np.round(moments(n, spec.get("speed", 1.2), fps)).astype(int)
    last = at[-1]
    k = max(1, max(sw, sh) // 1100)
    pics = None
    out = {}

    def on_clip(t, x, y):
        m = np.linalg.inv(view(spec, t, sw, sh, seed))
        return (m @ np.array([x * W, y * HH, 1]))[:2]

    for pid, keys in spec["who"].items():
        keys = [keys] if isinstance(keys[0], (int, float)) else keys
        if len(keys[0]) == 4:
            rows = []
            for t, x, y, h in keys:
                a, b = on_clip(t, x, y), on_clip(t, x, y + h)
                rows.append((*a, np.linalg.norm(b - a)))
            ts = np.arange(n) / FPS
            out[pid] = np.stack([np.interp(ts, [q[0] for q in keys], [r[c] for r in rows]) for c in range(3)], 1)
            continue
        if pics is None:
            pics = [cv2.resize(p, (sw // k, sh // k), interpolation=cv2.INTER_AREA) for p in F.read(path, spec["at"], last + 1)]
        rows = np.full((last + 1, 3), np.nan)
        for j, (t0, x0, y0, x1, y1) in enumerate(keys):
            i0 = min(last, int(at[min(n - 1, int(round(t0 * FPS)))]))
            a, b = on_clip(t0, x0, y0) / k, on_clip(t0, x1, y1) / k
            a, b = np.minimum(a, b), np.maximum(a, b)
            box = np.array([*a, *(b - a)])
            lo = 0 if j == 0 else i0
            hi = last if j == len(keys) - 1 else min(last, int(at[min(n - 1, int(round(keys[j + 1][0] * FPS)))]) - 1)
            for way, stop in ((1, hi), (-1, lo)):
                p = cv2.TrackerVit_Params()
                p.net = MODEL
                tr = cv2.TrackerVit_create(p)
                tr.init(pics[i0], tuple(int(round(v)) for v in box))
                rows[i0] = (box[0] + box[2] / 2, box[1], box[3])
                for i in range(i0 + way, stop + way, way):
                    ok, q = tr.update(pics[i])
                    if ok and tr.getTrackingScore() > 0.25:
                        rows[i] = (q[0] + q[2] / 2, q[1], q[3])
        good = np.where(~np.isnan(rows[:, 0]))[0]
        rows = np.stack([np.interp(np.arange(last + 1), good, rows[good, c]) for c in range(3)], 1) * k
        if len(rows) > 7:
            rows = F.steady(rows, 9)
        out[pid] = rows[at]
    return out


def ground(spec, n, seed):
    """A square lying on the ground, seen from a drone: its corners in each picture of a shot, in the clip's pixels.

    spec["ground"]: (seconds into the shot, its four corners in shares of the finished picture)."""
    path = clip(spec["clip"])
    sw, sh, fps, _ = F.probe(path)
    at = np.round(moments(n, spec.get("speed", 1.2), fps)).astype(int)
    k = max(1, max(sw, sh) // 1100)
    t0, corners = spec["ground"]
    i0 = int(at[min(n - 1, int(round(t0 * FPS)))])
    m = np.linalg.inv(view(spec, t0, sw, sh, seed))
    q = np.array([(m @ np.array([x * W, y * HH, 1]))[:2] for x, y in corners]) / k
    grey = [cv2.cvtColor(cv2.resize(p, (sw // k, sh // k), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY) for p in F.read(path, spec["at"], at[-1] + 1)]
    out = {i0: q}
    for way, stop in ((1, len(grey) - 1), (-1, 0)):
        c = q.astype(np.float32).reshape(-1, 1, 2)
        for i in range(i0 + way, stop + way, way):
            p = cv2.goodFeaturesToTrack(grey[i - way], 900, 0.01, 9)
            r, ok, _ = cv2.calcOpticalFlowPyrLK(grey[i - way], grey[i], p, None, winSize=(25, 25), maxLevel=4)
            ok = ok.ravel() == 1
            h, _ = cv2.findHomography(p[ok], r[ok], cv2.RANSAC, 1.5)
            c = cv2.perspectiveTransform(c, h.astype(np.float32))
            out[i] = c.reshape(4, 2)
    return np.stack([out[i] for i in at]) * k


def lens(x, r):
    """Out of focus, the way a lens does it: bright spots turn into little discs."""
    if r < 0.6:
        return x
    k = 2 if r > 7 else 1
    y = cv2.resize(x, (x.shape[1] // k, x.shape[0] // k), interpolation=cv2.INTER_AREA) if k > 1 else x
    q = r / k
    n = int(np.ceil(q))
    gy, gx = np.mgrid[-n : n + 1, -n : n + 1]
    d = np.clip(q + 0.5 - np.hypot(gx, gy), 0, 1).astype(np.float32)
    y = cv2.filter2D(np.clip(y, 0, 1) ** 2.2, -1, d / d.sum(), borderType=cv2.BORDER_REFLECT)
    y = np.clip(y, 0, 1) ** (1 / 2.2)
    return cv2.resize(y, (x.shape[1], x.shape[0]), interpolation=cv2.INTER_LINEAR) if k > 1 else y


def players(spec, n, seed, want=None):
    """The footage of a shot, framed and coloured: pictures 0..1."""
    sw, sh, _, _ = F.probe(clip(spec["clip"]))
    for j, (i, pic) in enumerate(pictures(spec["clip"], spec["at"], n, spec.get("speed", 1.2), spec.get("smooth"), want)):
        t = j / FPS
        m = view(spec, t, sw, sh, seed)
        if pic is None:
            yield m, None, None
            continue
        x = F.grade(F.place(pic, m), S.GRADES[spec.get("grade", "wood")])
        r = spec.get("soft", 0)
        r = r if isinstance(r, (int, float)) else F.between(r, t)[0]
        yield m, pic, lens(x.astype(np.float32), r)


# ------------------------------------------------------------------ a shot
def turn_of(q):
    up = (q[0] + q[1]) / 2 - (q[2] + q[3]) / 2
    return np.rad2deg(np.arctan2(up[0], -up[1]))


def screens(hand, start, n, speed):
    """The blank screen's corners for every picture of the shot."""
    spec = S.HANDS[hand]
    path = clip(spec.get("clip", hand))
    fps = F.probe(path)[2]
    at = np.round(moments(n, speed, fps)).astype(int)
    key = os.path.join(CACHE, f"{hand}-{start:.2f}-{at[-1]}.npz")
    if not os.path.exists(key):
        q, seen = H.Screen(spec["kind"], spec["seed"], spec.get("fresh", False)).follow(F.read(path, start, at[-1] + 1))
        np.savez(key, q=q, seen=seen)
    q = np.load(key)["q"][at]
    if "tall" in spec:  # thumbs hide the lower edge: it follows from the phone's shape
        side = lambda a, b: np.linalg.norm(q[:, a] - q[:, b], axis=1)
        k = ((side(0, 1) + side(3, 2)) * spec["tall"] / (side(0, 3) + side(1, 2)))[:, None]
        q[:, 2], q[:, 3] = q[:, 1] + (q[:, 2] - q[:, 1]) * k, q[:, 0] + (q[:, 3] - q[:, 0]) * k
    return q


def back_of(hand):
    spec = S.HANDS[hand]
    key = os.path.join(CACHE, f"{hand}-wall.npy")
    if not os.path.exists(key):
        np.save(key, H.wall(clip(spec.get("clip", hand)), spec.get("empty")).astype(np.float32))
    return np.load(key)


def save(path, x, clear=None):
    x8 = (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)
    if clear is None:
        cv2.imwrite(path + ".jpg", x8, [cv2.IMWRITE_JPEG_QUALITY, 93])
    else:
        a = ((1 - np.clip(clear, 0, 1)) * 255 + 0.5).astype(np.uint8)
        cv2.imwrite(path + ".webp", np.dstack([x8, a]), [cv2.IMWRITE_WEBP_QUALITY, 92])


def shoot(job):
    name, out, some = job
    spec = S.SHOTS[name]
    n = int(round(spec["dur"] * FPS))
    seed = sum(map(ord, name))
    want = set(range(n)) if not some else {int(round(v)) for v in np.linspace(0, n - 1, some)}
    t0 = time.time()
    folder = os.path.join(out, name)
    if not some:
        shutil.rmtree(folder, ignore_errors=True)
        os.makedirs(folder)
    info = {"n": n, "ext": "jpg"}
    seen = []
    hole = "hand" in spec or "screen" in spec
    if "hand" in spec:
        gen = held(spec, n, seed, want, info)
    else:
        gen = filmed(spec, n, seed, want, info)
    for j, x, clear in gen:
        x = F.finish(x, j, 0.006) / 255.0
        if some:
            if clear is not None:
                x = x * (1 - clear[..., None]) + np.float32((0.5, 0.25, 0.08)) * clear[..., None]
            p = (np.clip(x, 0, 1) * 255).astype(np.uint8)
            for k, q in info.get("who", {}).items():
                cv2.circle(p, tuple(int(v) for v in q[j][:2]), 9, (60, 220, 255), -1)
                cv2.putText(p, k, (int(q[j][0]) + 12, int(q[j][1])), 0, 1.3, (60, 220, 255), 3)
            if "quad" in info:
                cv2.polylines(p, [np.round(info["quad"][j]).astype(np.int32)], True, (0, 255, 255), 2)
            cv2.putText(p, f"{name} {j / FPS:.2f}", (24, 60), 0, 1.5, (0, 0, 0), 9)
            cv2.putText(p, f"{name} {j / FPS:.2f}", (24, 60), 0, 1.5, (0, 255, 255), 3)
            seen.append(cv2.resize(p, (270, 480), interpolation=cv2.INTER_AREA))
        else:
            save(os.path.join(folder, f"{j:04d}"), x, clear)
    if not some:
        if hole:
            info["ext"] = "webp"
        for k in ("quad", "who"):
            if k in info:
                v = info[k]
                info[k] = {p: np.round(q, 1).tolist() for p, q in v.items()} if isinstance(v, dict) else np.round(np.asarray(v), 2).tolist()
        json.dump(info, open(folder + ".json", "w"))
    return name, seen, time.time() - t0


def follow(quads, spec, n, sw, sh):
    """Framing that keeps a phone in the footage at spec["phone"] = [(t, x, y, width), …] on the picture, calmly."""
    from scipy.ndimage import gaussian_filter1d

    c = gaussian_filter1d(quads.mean(1), 14, axis=0, mode="nearest")
    w = gaussian_filter1d((np.linalg.norm(quads[:, 1] - quads[:, 0], axis=1) + np.linalg.norm(quads[:, 2] - quads[:, 3], axis=1)) / 2, 20, mode="nearest")
    base = max(W / sw, HH / sh)
    out = []
    for j in range(n):
        x, y, width = F.between(spec["phone"], j / FPS)[:3]
        zoom = max(1.0, width / w[j] / base)
        s = zoom * base
        out.append((j / FPS, (c[j, 0] + (W / 2 - x) / s) / sw, (c[j, 1] + (HH / 2 - y) / s) / sh, zoom))
    return out


def filmed(spec, n, seed, want, info):
    """Footage as it was shot; `screen`: there is a phone with a green screen in it."""
    who = heads(spec, n, seed) if spec.get("who") else {}
    info["who"] = {k: np.zeros((n, 3)) for k in who}
    quads = None
    land = ground(spec, n, seed) if "ground" in spec else None
    if land is not None:
        info["quad"] = np.zeros((n, 4, 2))
    if "screen" in spec:
        S.HANDS.setdefault(spec["clip"], dict(kind="green", seed=spec["screen"]))
        quads = screens(spec["clip"], spec["at"], n, spec.get("speed", 1.0))
        info["quad"] = np.zeros((n, 4, 2))
    sw, sh, _, _ = F.probe(clip(spec["clip"]))
    lv = None
    if quads is not None and "phone" in spec:
        spec = {**spec, "view": follow(quads, spec, n, sw, sh)}
    for j, (m, pic, x) in enumerate(players(spec, n, seed, want)):
        for k, q in who.items():
            p = m @ np.array([q[j][0], q[j][1], 1])
            info["who"][k][j] = (p[0], p[1], q[j][2] * np.sqrt(abs(np.linalg.det(m[:2, :2]))))
        if land is not None:
            info["quad"][j] = (np.c_[land[j], np.ones(4)] @ m.T)[:, :2]
        clear = None
        if quads is not None:
            q = (np.c_[quads[j], np.ones(4)] @ m.T)[:, :2]
            info["quad"][j] = q if not spec.get("flip") else q[[1, 0, 3, 2]]
            if j in want:
                f = pic.astype(np.float32)
                lv = lv or float(np.percentile(F.greenness(pic), 98.5))
                c = H.see_through(f, quads[j], "green", lv)
                clear = F.place((c * 255).astype(np.uint8), m).astype(np.float32) / 255
                near = cv2.dilate((clear > 0.02).astype(np.uint8), np.ones((15, 15), np.uint8)) > 0
                x[..., 1] = np.where(near, np.minimum(x[..., 1], np.maximum(x[..., 0], x[..., 2]) * 1.02), x[..., 1])
        if j in want:
            yield j, x, clear


def held(spec, n, seed, want, info):
    """A hand with a phone, in front of the players."""
    hand = S.HANDS[spec["hand"]]
    path = spec["hand"]
    speed = spec.get("hand_speed", 1.0)
    quads = screens(path, spec["hand_at"], n, speed)
    wall = back_of(path)
    mid = np.median(quads, 0)
    w0 = np.mean([np.linalg.norm(q[1] - q[0]) + np.linalg.norm(q[2] - q[3]) for q in quads]) / 2
    a0 = np.median([turn_of(q) for q in quads])
    c0 = mid.mean(0)
    flip = spec.get("flip", False)
    info["quad"] = np.zeros((n, 4, 2))
    lv = None
    bg = players(spec["behind"], n, seed + 1, want)
    who = heads(spec["behind"], n, seed + 1) if spec["behind"].get("who") else {}
    info["who"] = {k: np.zeros((n, 3)) for k in who}
    hp = pictures(hand.get("clip", path), spec["hand_at"], n, speed, False, want)
    for j in range(n):
        t = j / FPS
        mb, _, back = next(bg)
        for k, q in who.items():
            p = mb @ np.array([q[j][0], q[j][1], 1])
            info["who"][k][j] = (p[0], p[1], q[j][2] * np.sqrt(abs(np.linalg.det(mb[:2, :2]))))
        _, pic = next(hp)
        X, Y, width, turn = F.between(spec["phone"], t)
        dx, dy, tw = F.sway(t, seed, spec.get("sway", 0.5))
        r = np.deg2rad(turn + tw - (-a0 if flip else a0))
        s = width / w0
        c, v = np.cos(r) * s, np.sin(r) * s
        m = np.array([[c, -v, 0], [v, c, 0], [0, 0, 1]])
        if flip:
            m = m @ np.diag([-1.0, 1, 1])
        m[:2, 2] = np.array([X + dx, Y + dy]) - m[:2, :2] @ c0
        q = (np.c_[quads[j], np.ones(4)] @ m.T)[:, :2]
        info["quad"][j] = q[[1, 0, 3, 2]] if flip else q
        if j not in want:
            continue
        # Only the part of the clip that is in the picture.
        box = (np.c_[[[-20, -20], [W + 20, -20], [W + 20, HH + 20], [-20, HH + 20]], np.ones(4)] @ np.linalg.inv(m).T)[:, :2]
        sh, sw = pic.shape[:2]
        x0, y0 = np.maximum(0, np.floor(box.min(0)).astype(int) - 24)
        x1, y1 = np.minimum((sw, sh), np.ceil(box.max(0)).astype(int) + 24)
        if x1 - x0 < 40 or y1 - y0 < 40:
            yield j, back, np.zeros((HH, W), np.float32)
            continue
        f = pic[y0:y1, x0:x1].astype(np.float32)
        a, sure = H.solid(f, wall[y0:y1, x0:x1], **hand.get("key", {}))
        g = quads[j] - (x0, y0)
        if hand.get("case"):
            c = H.case_of(a.shape, g, *hand["case"])
            a, sure = np.maximum(a, c), np.maximum(sure, (c > 0.5).astype(np.uint8))
        if hand.get("mend"):  # a pale sleeve has holes where it is as pale as the wall: the arm runs out of the picture to the right
            y = int(g[2:, 1].max() + 0.13 * w0)
            if 0 < y < a.shape[0] - 9:
                k = cv2.morphologyEx(np.pad(sure[y:], 60, mode="edge"), cv2.MORPH_CLOSE, H.disc(hand["mend"]))[60:-60, 60:-60]
                # Its left edge goes on down in a line, also where nothing of it can be told from the wall.
                far = np.where(k.any(1), k.argmax(1), k.shape[1]).astype(float)
                for i in range(1, len(far)):
                    if far[i] > far[i - 1] + 20:
                        far[i] = far[i - 1] + 0.75
                k = np.maximum(k, (np.arange(k.shape[1]) >= far[:, None]).astype(np.uint8))
                a[y:] = np.maximum(a[y:], cv2.GaussianBlur(k.astype(np.float32), (0, 0), 1.2) * k)
                sure[y:] = np.maximum(sure[y:], k)
        lv = lv or (float(np.percentile(pic.min(2), 99)) / 255 if hand["kind"] == "white" else float(np.percentile(F.greenness(pic), 98)))
        clear = H.see_through(f, g, hand["kind"], lv)
        col = H.own_colour(f, a * (1 - clear))
        if hand.get("rim"):
            col = H.rim(col, a, sure)
        if hand["kind"] == "green":
            col[..., 1] = np.minimum(col[..., 1], np.maximum(col[..., 0], col[..., 2]) * 1.02)
        look = {**S.LOOK, **hand.get("look", {}), **spec.get("look", {})}
        col = F.grade(np.clip(col, 0, 255), look).astype(np.float32)
        k = a * (1 - clear)
        more = int(np.clip(box.max(0)[1] + 8 - sh, 0, 240)) if y1 == sh else 0
        if more:  # the clip ends before the picture does: the sleeve carries on
            col = np.pad(col, ((0, more), (0, 0), (0, 0)), mode="edge")
            k, a, clear = (np.pad(q, ((0, more), (0, 0)), mode="edge") for q in (k, a, clear))
        mm = m.copy()
        mm[:2, 2] += m[:2, :2] @ np.array([x0, y0], float)
        warp = lambda p: cv2.warpAffine(p, mm[:2], (W, HH), flags=cv2.INTER_CUBIC if s > 0.8 else cv2.INTER_AREA, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        fore, al, cl = np.clip(warp(col * k[..., None]), 0, 1), np.clip(warp(k), 0, 1), np.clip(warp(clear * a), 0, 1)
        # A little of the daylight behind creeps round the edges.
        glow = cv2.resize(cv2.GaussianBlur(cv2.resize(back, (W // 8, HH // 8), interpolation=cv2.INTER_AREA), (0, 0), 5), (W, HH))
        full = np.clip(al + cl, 0, 1)
        wrap = np.clip(cv2.GaussianBlur(1 - full, (0, 0), 7) * full, 0, 1)[..., None] * 0.3
        out = fore * (1 - wrap) + glow * wrap * al[..., None] + back * (1 - full[..., None])
        # Colours behind the clear part, in case the edge of the screen is not quite covered.
        out = np.where(cl[..., None] > 0.02, out / np.maximum(1 - cl[..., None], 0.08), out)
        yield j, out.astype(np.float32), cl


def main():
    global CLIPS, CACHE, MODEL
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--clips", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--tracker", default="", help="object_tracking_vittrack_2023sep.onnx, from OpenCV's model zoo")
    ap.add_argument("--only")
    ap.add_argument("--sheet")
    ap.add_argument("--each", type=int, default=6)
    ap.add_argument("--jobs", type=int, default=os.cpu_count())
    a = ap.parse_args()
    CLIPS, CACHE = a.clips, os.path.join(a.out, "cache")
    MODEL = a.tracker or os.path.join(a.clips, "tracker.onnx")
    os.makedirs(CACHE, exist_ok=True)
    names = a.only.split(",") if a.only else list(S.SHOTS)
    jobs = [(k, a.out, a.each if a.sheet else 0) for k in sorted(names, key=lambda k: -S.SHOTS[k]["dur"] * (4 if "hand" in S.SHOTS[k] else 1))]
    cv2.setNumThreads(1)
    got = {}
    with ProcessPoolExecutor(a.jobs) as ex:
        for name, seen, took in ex.map(shoot, jobs):
            got[name] = seen
            print(f"{name}: {S.SHOTS[name]['dur']:.2f} s of film in {took:.0f} s", flush=True)
    if a.sheet:
        rows = [np.hstack(got[k]) for k in names]
        two = [np.hstack(rows[i : i + 2] + [np.zeros_like(rows[0])] * (2 - len(rows[i : i + 2]))) for i in range(0, len(rows), 2)] if a.each <= 4 else rows
        cv2.imwrite(a.sheet, np.vstack(two), [cv2.IMWRITE_JPEG_QUALITY, 86])


if __name__ == "__main__":
    main()
