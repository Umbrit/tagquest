"""Reading, framing and colouring footage, and putting the app on a green phone screen."""
import json
import os
import subprocess

import cv2
import numpy as np

W, H, FPS = 1080, 1920, 30


def probe(path):
    """Width, height, pictures per second and length of a video."""
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,avg_frame_rate:stream_side_data=rotation:format=duration", "-of", "json", path],
        capture_output=True, text=True, check=True,
    ).stdout
    d = json.loads(out)
    s = d["streams"][0]
    a, b = map(int, s["avg_frame_rate"].split("/"))
    w, h = s["width"], s["height"]
    if any(abs(int(x.get("rotation", 0))) % 180 == 90 for x in s.get("side_data_list", [])):
        w, h = h, w
    return w, h, a / b, float(d["format"]["duration"])


def read(path, start, count, size=None):
    """Yields `count` pictures (BGR) from `start` seconds on; the last one repeats if the clip runs out."""
    w, h, fps, _ = probe(path)
    if size:
        w, h = size
    vf = f"scale={w}:{h}:flags=area:in_color_matrix=bt709:out_range=pc,format=bgr24"
    p = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-threads", "2", "-ss", f"{max(0, start):.4f}", "-i", path, "-an", "-frames:v", str(count), "-vf", vf, "-fps_mode", "passthrough", "-f", "rawvideo", "-"],
        stdout=subprocess.PIPE,
    )
    last = None
    try:
        for _ in range(count):
            buf = p.stdout.read(w * h * 3)
            if len(buf) == w * h * 3:
                last = np.frombuffer(buf, np.uint8).reshape(h, w, 3)
            if last is None:
                raise SystemExit(f"{path} has no picture at {start} s")
            yield last
    finally:
        p.stdout.close()
        p.terminate()
        p.wait()


def sampled(path, start, n, speed):
    """n pictures for the edit (30 a second) from a clip played at `speed`, skipping or repeating as needed."""
    fps = probe(path)[2]
    at = [int(round(i * speed * fps / FPS)) for i in range(n)]
    src = read(path, start, at[-1] + 1)
    k, pic = -1, None
    for i in at:
        while k < i:
            pic = next(src)
            k += 1
        yield pic
    src.close()


# ------------------------------------------------------------------ framing
def ease(u):
    u = min(1.0, max(0.0, u))
    return u * u * (3 - 2 * u)


def between(keys, t, smooth=True):
    """Keys are (seconds, value, value, …); the values at time t."""
    if t <= keys[0][0]:
        return keys[0][1:]
    for a, b in zip(keys, keys[1:]):
        if t <= b[0]:
            u = (t - a[0]) / max(1e-6, b[0] - a[0])
            u = ease(u) if smooth else u
            return tuple(x + (y - x) * u for x, y in zip(a[1:], b[1:]))
    return keys[-1][1:]


def sway(t, seed, amount):
    """The small drift of a phone held in a hand: pixels across, pixels down, degrees."""
    r = np.random.default_rng(seed)
    f = r.uniform(0.25, 1.9, (3, 5))
    p = r.uniform(0, 2 * np.pi, (3, 5))
    a = 1 / (0.6 + f) / 2.2
    v = (np.sin(2 * np.pi * f * t + p) * a).sum(1)
    return v[0] * 9 * amount, v[1] * 11 * amount, v[2] * 0.42 * amount


def framing(sw, sh, cx, cy, zoom, turn=0.0, dx=0.0, dy=0.0, flip=False):
    """Source pixels -> picture pixels. (cx, cy) is the middle of the crop, 0..1; zoom 1 is the widest upright crop."""
    s = max(W / sw, H / sh) * zoom
    hw, hh = W / 2 / s, H / 2 / s
    # Stay inside the clip, whatever the hand does.
    x = min(max(cx * sw, hw), sw - hw)
    y = min(max(cy * sh, hh), sh - hh)
    a = np.deg2rad(turn)
    c, n = np.cos(a) * s, np.sin(a) * s
    m = np.array([[c, -n, W / 2 + dx - c * x + n * y], [n, c, H / 2 + dy - n * x - c * y], [0, 0, 1]])
    if flip:
        m = np.array([[-1, 0, W], [0, 1, 0], [0, 0, 1]], float) @ m
    return m


def place(pic, m):
    shrink = np.sqrt(abs(np.linalg.det(m[:2, :2])))
    if shrink < 0.62:
        # Make it smaller first, so fine detail doesn't shimmer.
        k = 0.5 if shrink > 0.3 else 0.25
        pic = cv2.resize(pic, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
        m = m @ np.diag([1 / k, 1 / k, 1])
    return cv2.warpAffine(pic, m[:2], (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


# ------------------------------------------------------------------ colour
LUMA = np.array([0.0722, 0.7152, 0.2126], np.float32)


def grade(pic, look):
    """look: light (stops), contrast, colour (1 = as filmed), warm (+ orange, - blue), lift (greyer blacks), fall (darker edges)."""
    x = pic.astype(np.float32) / 255
    if look.get("light"):
        x = x * 2 ** look["light"]
        x = np.where(x > 0.8, 0.8 + 0.2 * (1 - np.exp(-(x - 0.8) / 0.2)), x)
    c = look.get("contrast", 1.0)
    if c != 1:
        mid = look.get("mid", 0.42)
        x = np.clip(x, 0, 1)
        x = np.where(x < mid, mid * (x / mid) ** c, 1 - (1 - mid) * ((1 - x) / (1 - mid)) ** c)
    y = (x @ LUMA)[..., None]
    s = look.get("colour", 1.0)
    if s != 1:
        x = y + (x - y) * s
    w = look.get("warm", 0.0)
    if w:
        x = x * np.array([1 - w, 1.0, 1 + w], np.float32)
    if look.get("tint"):  # takes a colour cast off: how much of blue, green and red to keep
        x = x * np.array(look["tint"], np.float32)
    sh = look.get("shadow")  # a tint for the dark parts: (b, g, r), small numbers
    if sh:
        x = x + np.array(sh, np.float32) * (1 - np.clip(y * 2.2, 0, 1))
    if look.get("lift"):
        x = look["lift"] + x * (1 - look["lift"])
    if look.get("fall"):
        x = x * edge(look["fall"])
    return np.clip(x, 0, 1)


_edge = {}


def edge(amount):
    if amount not in _edge:
        gx, gy = np.meshgrid(np.linspace(-1, 1, W, dtype=np.float32), np.linspace(-1, 1, H, dtype=np.float32))
        _edge[amount] = (1 - amount * np.clip((gx**2 * 0.55 + gy**2 * 0.75) - 0.25, 0, 1))[..., None]
    return _edge[amount]


_grain = None


def finish(x, frame, grain=0.01):
    """Camera noise, so footage and screens sit together, then back to whole numbers."""
    global _grain
    if _grain is None:
        r = np.random.default_rng(4)
        n = r.standard_normal((6, H + 64, W + 64)).astype(np.float32)
        _grain = np.stack([cv2.GaussianBlur(a, (0, 0), 0.75) for a in n])
        _grain /= _grain.std()
    if grain:
        r = np.random.default_rng(frame)
        k, a, b = r.integers(0, 6), *r.integers(0, 64, 2)
        y = (x @ LUMA)[..., None]
        x = x + _grain[k, a : a + H, b : b + W, None] * grain * (0.35 + 1.3 * np.sqrt(np.clip(y, 0, 1)) * (1 - np.clip(y, 0, 1)))
    return (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)


# ------------------------------------------------------------------ the app on a green phone screen
def greenness(pic):
    f = pic.astype(np.float32) / 255
    return f[..., 1] - np.maximum(f[..., 0], f[..., 2])


def corners(pic, near=None):
    """The four corners of the green screen (top left, top right, bottom right, bottom left), or None."""
    sh, sw = pic.shape[:2]
    k = greenness(pic)
    top = np.percentile(k, 99.5)
    if top < 0.18:
        return None
    m = (k > max(0.14, top * 0.52)).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    if n < 2:
        return None
    i = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
    if st[i, cv2.CC_STAT_AREA] < sw * sh * 0.004:
        return None
    blob = (lab == i).astype(np.uint8)
    cs, _ = cv2.findContours(blob, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    hull = cv2.convexHull(max(cs, key=cv2.contourArea)).reshape(-1, 2).astype(np.float64)
    box = near if near is not None else order(cv2.boxPoints(cv2.minAreaRect(hull.astype(np.float32))).astype(np.float64))
    # Points all along the outline of the hull: a thumb over the edge only dents the blob, not the hull.
    nxt = np.roll(hull, -1, 0)
    seg = np.linalg.norm(nxt - hull, axis=1)
    pts = np.concatenate([a + (b - a) * np.linspace(0, 1, max(2, int(d)))[:, None] for a, b, d in zip(hull, nxt, seg) if d > 0])
    for _ in range(3):
        sides = []
        for j in range(4):
            a, b = box[j], box[(j + 1) % 4]
            d = (b - a) / np.linalg.norm(b - a)
            q = pts - a
            along = q @ d / np.linalg.norm(b - a)
            off = np.abs(q @ np.array([-d[1], d[0]]))
            use = pts[(along > 0.16) & (along < 0.84) & (off < max(6, 0.035 * np.linalg.norm(box[2] - box[0])))]
            if len(use) < 8:
                use = np.stack([a + (b - a) * u for u in np.linspace(0.2, 0.8, 9)])
            vx, vy, x0, y0 = cv2.fitLine(use.astype(np.float32), cv2.DIST_HUBER, 0, 0.01, 0.01).ravel()
            sides.append((np.array([x0, y0], float), np.array([vx, vy], float)))
        new = []
        for j in range(4):
            (p, u), (q, v) = sides[j - 1], sides[j]
            new.append(p + u * np.linalg.solve(np.stack([u, -v], 1), q - p)[0])
        box = np.array(new)
    return box


def order(q):
    """Top left first, then clockwise, for a phone held more or less upright."""
    c = q.mean(0)
    q = q[np.argsort(np.arctan2(q[:, 1] - c[1], q[:, 0] - c[0]))]
    d = [np.linalg.norm(q[i] - q[(i + 1) % 4]) for i in range(4)]
    # The short sides are the top and the bottom.
    pairs = [0, 2] if d[0] + d[2] < d[1] + d[3] else [1, 3]
    i = min(pairs, key=lambda j: q[j][1] + q[(j + 1) % 4][1])
    return np.roll(q, -i, 0)


def track(path, start, count, step=1):
    """The screen's corners in every picture, steadied."""
    out, last = [], None
    for i, pic in enumerate(read(path, start, count)):
        c = corners(pic, last) if last is not None else corners(pic)
        if c is not None and last is not None and np.abs(c - last).max() > 0.12 * np.linalg.norm(last[2] - last[0]):
            c = corners(pic)
        out.append(c if c is not None else last)
        last = out[-1]
    first = next((c for c in out if c is not None), None)
    if first is None:
        raise SystemExit(f"no green screen in {path} at {start} s")
    a = np.array([first if c is None else c for c in out])
    if len(a) >= 7:
        from scipy.signal import medfilt, savgol_filter

        a = savgol_filter(np.apply_along_axis(lambda v: medfilt(v, 3), 0, a), 7, 2, axis=0, mode="nearest")
    return a


def steady(v, n):
    """The slow part of a movement."""
    n = max(3, min(len(v) // 2 * 2 - 1, n | 1))
    if len(v) < 5:
        return v
    w = np.hanning(n + 2)[1:-1]
    w /= w.sum()
    k = n // 2
    return np.stack([np.convolve(np.r_[np.full(k, c[0]), c, np.full(k, c[-1])], w, "valid") for c in np.asarray(v).T], 1)


# The phones in these clips have a notch. The camera pill in the app's own recordings would show under it, like a second one.
NOTCH = {"green-park"}


def no_pill(app):
    """Paints over the camera pill of a screen recording with what is above and below it."""
    k = app.shape[1] / 780
    x0, x1, y0, y1 = (int(round(v * k)) for v in (266, 514, 20, 94))
    u = np.linspace(0, 1, y1 - y0)[:, None, None]
    app = app.copy()
    app[y0:y1, x0:x1] = (app[y0, x0:x1] * (1 - u) + app[y1, x0:x1] * u).astype(np.uint8)
    return app


def put_screen(x, pic, m, quad, app, shine=0.35, light=0.96, soft=0.8, glow=0.0):
    """x: the graded, framed picture (0..1); pic: the same one as filmed; m: its framing; quad: corners in the clip; app: the app's picture.
    glow: how far a lit screen bleeds into the dark around it."""
    k = place(np.clip(greenness(pic) * 255, 0, 255).astype(np.uint8), m).astype(np.float32) / 255
    q = (np.c_[quad, np.ones(4)] @ m.T)[:, :2].astype(np.float32)
    ah, aw = app.shape[:2]
    size = max(np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[3]))
    s = size / aw
    if s < 0.8:
        app = cv2.resize(app, (max(8, int(aw * s * 1.15)), max(8, int(ah * s * 1.15))), interpolation=cv2.INTER_AREA)
        ah, aw = app.shape[:2]
    src = np.array([[0, 0], [aw, 0], [aw, ah], [0, ah]], np.float32)
    scr = cv2.warpPerspective(app, cv2.getPerspectiveTransform(src, q), (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype(np.float32) / 255
    if soft:
        scr = cv2.GaussianBlur(scr, (0, 0), soft)
    poly = np.zeros((H, W), np.uint8)
    grow = q.mean(0) + (q - q.mean(0)) * (1 + 10 / max(60, size))
    cv2.fillConvexPoly(poly, np.round(grow * 8).astype(np.int32), 255, cv2.LINE_AA, 3)
    full = np.percentile(k[poly > 0], 75) if (poly > 0).any() else 1
    a = np.clip((k / max(full, 1e-3) - 0.16) / 0.5, 0, 1) * (poly.astype(np.float32) / 255)
    # Only the screen itself: not the leaves and the grass that show past its round corners.
    n, lab, st, _ = cv2.connectedComponentsWithStats((a > 0.75).astype(np.uint8))
    own = (lab == 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))).astype(np.uint8) if n > 1 else (a > 2).astype(np.uint8)
    a = a * cv2.GaussianBlur(cv2.dilate(own, np.ones((9, 9), np.uint8)).astype(np.float32), (0, 0), 1.2)
    a = cv2.GaussianBlur(a, (0, 0), 0.9)[..., None]
    # How evenly the green was lit tells where the glass shines.
    lit = cv2.GaussianBlur(np.where(a[..., 0] > 0.9, k, full), (0, 0), 24)[..., None] / max(full, 1e-3)
    scr = scr * light * (1 + (np.clip(lit, 0.6, 1.25) - 1) * shine * 2)
    # No green on the fingers and the frame.
    top = np.maximum(x[..., 0], x[..., 2])
    near = cv2.dilate(own, np.ones((21, 21), np.uint8)) > 0
    clean = x.copy()
    clean[..., 1] = np.where(near, np.minimum(x[..., 1], top * 1.02), x[..., 1])
    out = clean * (1 - a) + scr * a
    if glow:
        lit = cv2.resize(scr * a, (W // 8, H // 8), interpolation=cv2.INTER_AREA)
        out = out + cv2.resize(cv2.GaussianBlur(lit, (0, 0), 9) * 0.6 + cv2.GaussianBlur(lit, (0, 0), 24) * 0.4, (W, H)) * glow * (1 - 0.7 * a)
    return out
