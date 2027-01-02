"""Cuts a hand holding a phone out of a clip filmed against a plain wall, and finds the phone's screen in every picture.

The screens in these clips are blank (white or green), so that the app can go on them. `Hand.at(i)` gives, for picture i,
the hand and phone without the wall, how solid they are, and where the screen is see-through.
"""
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../promo-video"))
import footage as F  # noqa: E402


def lab(pic):
    return cv2.cvtColor(pic.astype(np.float32) / 255, cv2.COLOR_BGR2Lab)


def spread(x, sigma):
    return cv2.GaussianBlur(x, (0, 0), sigma, borderType=cv2.BORDER_REFLECT)


def fill(x, ok, sigma):
    """Smooths x using only the pixels that are ok, and carries them on underneath the others."""
    w = ok.astype(np.float32)
    top, low = x * w[..., None], w
    out = np.zeros_like(x)
    left = np.ones(ok.shape, np.float32)
    for s in (sigma, sigma * 3, sigma * 9):
        b = spread(low, s)
        a = spread(top, s) / np.maximum(b, 1e-5)[..., None]
        k = np.clip(b / 0.12, 0, 1) * left
        out += a * k[..., None]
        left = left - k
    return out + a * left[..., None]


def wall(path, empty=None, small=4, tries=14):
    """What the wall looks like behind the hand. `empty`: (from, to) seconds when nothing is in the picture, if there are any."""
    w, h, fps, dur = F.probe(path)
    if empty:
        pics = list(F.read(path, empty[0], max(3, int((empty[1] - empty[0]) * fps))))
        pic = np.median(np.stack([cv2.resize(p, (w // small, h // small), interpolation=cv2.INTER_AREA) for p in pics[:: max(1, len(pics) // 9)]]), 0)
        return cv2.resize(spread(pic.astype(np.float32), 5), (w, h), interpolation=cv2.INTER_CUBIC)
    # No empty moment: the wall is smooth, so what is seen around the hand carries on behind it.
    gy, gx = np.mgrid[0 : h // small, 0 : w // small].astype(np.float32)
    gx, gy = gx / (w // small) * 2 - 1, gy / (h // small) * 2 - 1
    terms = np.stack([gx**i * gy**j for i in range(4) for j in range(4 - i)], -1)
    total, seen = None, None
    for k in range(tries):
        p = cv2.resize(next(F.read(path, dur * (k + 0.5) / tries, 1)), (w // small, h // small), interpolation=cv2.INTER_AREA)
        x = lab(p)
        ok = np.zeros(x.shape[:2], bool)
        e = int(0.05 * ok.shape[0])
        ok[:e] = True  # the top edge is always wall
        ok[: ok.shape[0] // 2, :e] = ok[: ok.shape[0] // 2, -e:] = True
        for _ in range(7):
            c, *_ = np.linalg.lstsq(terms[ok], x[ok], rcond=None)
            d = np.linalg.norm((x - terms @ c) * (0.7, 1, 1), axis=2)
            ok = d < 9
            ok = cv2.erode(ok.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
        f = p.astype(np.float32)
        total = f * ok[..., None] if total is None else total + f * ok[..., None]
        seen = ok.astype(np.float32) if seen is None else seen + ok
    have = seen >= max(1, tries * 0.15)
    pic = fill(total / np.maximum(seen, 1)[..., None], have, 6)
    return cv2.resize(pic, (w, h), interpolation=cv2.INTER_CUBIC)


def blend_of(pic, mine, other, sigma=7.0):
    """For pixels between two areas: how much of their colour comes from the first one (0..1).

    mine, other: masks of what surely belongs to either; `other` may also be a whole picture (a wall that is known)."""
    f = near_colour(pic, mine, sigma)
    b = other if other.ndim == 3 else near_colour(pic, other, sigma)
    v = f - b
    return np.clip(((pic - b) * v).sum(2) / np.maximum((v * v).sum(2), 30), 0, 1)


def near_colour(pic, mask, sigma):
    """The colour of the nearest part of an area, for every pixel around it."""
    w = mask.astype(np.float32)
    top = spread(pic * w[..., None], sigma)
    low = spread(w, sigma)
    far_t, far_l = spread(top, sigma * 3), spread(low, sigma * 3)
    k = np.clip(low / 0.02, 0, 1)[..., None]
    return top / np.maximum(low, 1e-5)[..., None] * k + far_t / np.maximum(far_l, 1e-6)[..., None] * (1 - k)


def disc(r):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def solid(pic, back, low=3.2, high=7.5, band=4):
    """How much of each pixel is hand or phone and not wall. pic and back: 0..255, as numbers with decimals."""
    d = np.linalg.norm((lab(pic) - lab(np.clip(back, 0, 255))) * np.float32((0.7, 1, 1)), axis=2)
    d = cv2.GaussianBlur(d, (0, 0), 1.0)
    # Everything a little off the wall's colour, as long as it is joined to something that clearly is.
    n, lb, st, _ = cv2.connectedComponentsWithStats((d > low).astype(np.uint8), connectivity=8)
    strong = np.bincount(lb.ravel(), weights=(d > high).ravel(), minlength=n)
    strong[0] = 0
    keep = strong > max(600, 0.02 * strong.max())
    sure = keep[lb].astype(np.uint8)
    # No pinholes: a real gap shows the wall's own colour over more than a few pixels.
    n, lb, st, _ = cv2.connectedComponentsWithStats(1 - sure, connectivity=4)
    tiny = st[:, cv2.CC_STAT_AREA] < 260
    sure = (sure > 0) | tiny[lb]
    sure = cv2.morphologyEx(sure.astype(np.uint8), cv2.MORPH_OPEN, disc(2))
    inner = cv2.erode(sure, disc(band + 1))
    outer = cv2.dilate(sure, disc(band))
    a = blend_of(pic, inner, back)
    a = np.clip((a - 0.1) / 0.84, 0, 1)
    a = np.where(inner > 0, 1, np.where(outer > 0, a, 0)).astype(np.float32)
    return a, sure


def own_colour(pic, a, r=4.0):
    """The hand's own colour along its edges, with what is behind it taken out (Forte 2021, "blur fusion")."""

    def once(f, b, blur):
        fa, ba = blur(a)[..., None], blur(1 - a)[..., None]
        fh = blur(f * a[..., None]) / np.maximum(fa, 1e-4)
        bh = blur(b * (1 - a)[..., None]) / np.maximum(ba, 1e-4)
        k = a[..., None]
        return np.clip(fh + k * (pic - k * fh - (1 - k) * bh), 0, 255), np.clip(bh, 0, 255)

    h, w = a.shape

    def wide(x):
        s = cv2.resize(x, (w // 8, h // 8), interpolation=cv2.INTER_AREA)
        return cv2.resize(spread(s, 4), (w, h), interpolation=cv2.INTER_LINEAR)

    f, b = once(pic, pic, wide)
    f, _ = once(f, b, lambda x: spread(x, r))
    return f


def rim(col, a, sure, width=9):
    """Takes the coloured light of the wall off the edge of the skin: the tint comes from further in, the brightness stays."""
    far = cv2.distanceTransform(sure, cv2.DIST_L2, 5)
    w = np.clip(1 - (far - 2) / width, 0, 1)
    if not (w > 0).any():
        return col
    x = lab(col)
    deep = (far > width + 3).astype(np.float32)
    tint = near_colour(x, deep, 9.0)
    w = (w * (a > 0))[..., None]
    x[..., 1:] = x[..., 1:] * (1 - w) + tint[..., 1:] * w
    return np.clip(cv2.cvtColor(x, cv2.COLOR_Lab2BGR) * 255, 0, 255)


def see_through(pic, quad, kind, level):
    """1 where the blank screen shows, 0 on fingers and the phone's frame. level: how green the screen is."""
    h, w = pic.shape[:2]
    size = np.linalg.norm(quad[1] - quad[0])
    poly = shape((h, w), quad.mean(0) + (quad - quad.mean(0)) * (1 + 7 / size))
    if kind == "green":
        k = F.greenness(pic)
        a = np.clip((k / level - 0.14) / 0.56, 0, 1)
    else:
        # These screens are one even white, so anything a little darker lies on top of it, even a pale fingernail.
        m = cv2.GaussianBlur(pic.min(2).astype(np.float32), (0, 0), 0.6)
        v = m[shape((h, w), quad.mean(0) + (quad - quad.mean(0)) * 0.9) > 0.5]
        white = float(np.median(v[v > np.percentile(v, 95) - 10]))
        # As far as it is white: the corners can be a pixel or two out. The black frame round it is wider than that.
        wide = cv2.dilate(poly, disc(max(3, int(round(0.016 * size)))))
        lit = (m > white - 6) & (wide > 0)
        # What a thumb leaves of the screen along the frame is small, and a little in its shade.
        edge = (wide > 0) & (cv2.distanceTransform((poly > 0.5).astype(np.uint8), cv2.DIST_L2, 3) < 0.05 * size)
        edge &= case_of((h, w), quad, 0.004, 0.004, 0.004, 0.004, 0.11) > 0.5  # round corners: outside them is the case
        lit |= (m > white - 45) & (pic.max(2) - pic.min(2) < 26) & edge
        lit = cv2.morphologyEx(lit.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        n, lb, st, _ = cv2.connectedComponentsWithStats(lit, connectivity=4)
        big = st[:, cv2.CC_STAT_AREA] > (0.05 * size) ** 2  # not the shine on a nail
        big |= (np.bincount(lb[edge], minlength=n) > 0.8 * st[:, cv2.CC_STAT_AREA]) & (st[:, cv2.CC_STAT_AREA] > 12)
        big[0] = False
        poly = wide
        lit = big[lb].astype(np.uint8)
        near = cv2.dilate(lit, disc(6)) > 0
        a = blend_of(pic, cv2.erode(lit, np.ones((3, 3), np.uint8)) > 0, ~near, 4.0)
        a = np.where(lit > 0, 1, np.where(near, np.clip((a - 0.03) / 0.8, 0, 1), 0)).astype(np.float32)
        # The grey bar at the bottom of these screens goes too; fingers in front of it have colour.
        tall = np.linalg.norm(quad[3] - quad[0]) / size
        t = cv2.getPerspectiveTransform(np.float32([[0, 0], [1, 0], [1, tall], [0, tall]]), np.float32(quad))
        bar = np.float64([[[0.28, 0.967 * tall], [0.72, 0.967 * tall], [0.72, 0.989 * tall], [0.28, 0.989 * tall]]])
        grey = (pic.max(2) - pic.min(2) < 26) & (shape((h, w), cv2.perspectiveTransform(bar, t)[0]) > 0.5)
        a = np.maximum(a, grey.astype(np.float32))
    a = a * poly
    # Specks of light on the glass are part of the screen; the notch and fingers are far bigger.
    n, lb, st, cen = cv2.connectedComponentsWithStats(((a < 0.5) & (poly > 0.5)).astype(np.uint8), connectivity=8)
    far = cv2.distanceTransform((shape((h, w), quad.mean(0) + (quad - quad.mean(0)) * 1.0) > 0.5).astype(np.uint8), cv2.DIST_L2, 3)
    for i in range(1, n):
        x, y, bw, bh, area = st[i]
        speck = area < (0.045 * size) ** 2 and max(bw, bh) < 0.08 * size
        if not speck:
            continue
        own = lb[y : y + bh, x : x + bw] == i
        if far[y : y + bh, x : x + bw][own].min() < 0.012 * size:  # touches the phone's frame
            continue
        box = np.s_[max(0, y - 6) : y + bh + 6, max(0, x - 6) : x + bw + 6]
        a[box] = np.maximum(a[box], cv2.dilate((lb[box] == i).astype(np.uint8), disc(4)))
    # Only the screen itself, not what shines elsewhere.
    n, lb, st, _ = cv2.connectedComponentsWithStats((a > 0.5).astype(np.uint8))
    if n > 1 and kind == "green":
        own = st[:, cv2.CC_STAT_AREA] > 0.01 * st[1:, cv2.CC_STAT_AREA].max()
        own[0] = False
        a = a * cv2.GaussianBlur(cv2.dilate(own[lb].astype(np.uint8), disc(5)).astype(np.float32), (0, 0), 1.0)
    return a


def shape(size, pts):
    """A mask (0..1, smooth edges) of a polygon."""
    m = np.zeros(size, np.uint8)
    cv2.fillPoly(m, [np.round(np.asarray(pts) * 8).astype(np.int32)], 255, cv2.LINE_AA, 3)
    return m.astype(np.float32) / 255


def case_of(size, quad, left, right, top, bottom, r):
    """Where the phone's case is, from where its screen is: how far it sticks out on each side and how round its corners are,
    in screen widths. For a white case against a pale wall, where the colours don't show it."""
    tall = (np.linalg.norm(quad[3] - quad[0]) + np.linalg.norm(quad[2] - quad[1])) / (np.linalg.norm(quad[1] - quad[0]) + np.linalg.norm(quad[2] - quad[3]))
    m = cv2.getPerspectiveTransform(np.float32([[0, 0], [1, 0], [1, tall], [0, tall]]), np.float32(quad))
    t = np.linspace(0, np.pi / 2, 12)
    x0, y0, x1, y1 = -left, -top, 1 + right, tall + bottom
    pts = [(x0 + r - r * np.cos(a), y0 + r - r * np.sin(a)) for a in t]
    pts += [(x1 - r + r * np.sin(a), y0 + r - r * np.cos(a)) for a in t]
    pts += [(x1 - r + r * np.cos(a), y1 - r + r * np.sin(a)) for a in t]
    pts += [(x0 + r - r * np.sin(a), y1 - r + r * np.cos(a)) for a in t]
    return shape(size, cv2.perspectiveTransform(np.float64(pts)[None], m)[0])


class Screen:
    """Follows the blank screen of a phone. `kind`: white or green. `fresh`: look for it anew in every picture (for a
    phone that hardly moves, with thumbs over its edges)."""

    def __init__(self, kind, seed, fresh=False):
        self.kind, self.seed, self.fresh, self.last = kind, seed, fresh, None

    def mask(self, pic):
        if self.kind == "green":
            k = F.greenness(pic)
            m = k > max(0.14, np.percentile(k, 99.5) * 0.52)
        else:
            x = pic.astype(np.int16)
            m = (x.min(2) > 205) & (x.max(2) - x.min(2) < 34)
        m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, np.ones((7, 7), np.uint8))
        n, lb, st, cen = cv2.connectedComponentsWithStats(m, connectivity=4)
        if n < 2:
            return None
        at = self.last.mean(0) if self.last is not None else np.array(self.seed) * (pic.shape[1], pic.shape[0])
        x, y = np.clip(at.astype(int), 0, (pic.shape[1] - 1, pic.shape[0] - 1))
        i = lb[y, x]
        if not i:
            d = np.linalg.norm(cen[1:] - at, axis=1) - np.sqrt(st[1:, cv2.CC_STAT_AREA]) * 0.6
            i = 1 + int(np.argmin(d))
        if st[i, cv2.CC_STAT_AREA] < pic.shape[0] * pic.shape[1] * 0.006:
            return None
        return (lb == i).astype(np.uint8)

    def corners(self, pic):
        m = self.mask(pic)
        if m is None:
            return None
        cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        line = max(cs, key=cv2.contourArea).reshape(-1, 2).astype(np.float64)
        hull = cv2.convexHull(line.astype(np.float32)).reshape(-1, 2).astype(np.float64)
        box = self.last if self.last is not None else F.order(cv2.boxPoints(cv2.minAreaRect(hull.astype(np.float32))).astype(np.float64))
        nxt = np.roll(hull, -1, 0)
        seg = np.linalg.norm(nxt - hull, axis=1)
        pts = np.concatenate([a + (b - a) * np.linspace(0, 1, max(2, int(d)))[:, None] for a, b, d in zip(hull, nxt, seg) if d > 0])
        # Straight stretches of the real outline count too, for when a thumb hides the ends of a side.
        pts = np.concatenate([pts, line[::2]])
        size = np.linalg.norm(box[2] - box[0])
        for turn in range(4):
            sides = []
            for j in range(4):
                a, b = box[j], box[(j + 1) % 4]
                long = np.linalg.norm(b - a)
                d = (b - a) / long
                out = np.array([d[1], -d[0]])  # away from the screen
                q = pts - a
                along, off = q @ d / long, q @ out
                wide = (0.05 if self.last is None else 0.03) * size / (1 + turn)
                use = (along > 0.12) & (along < 0.88) & (np.abs(off) < wide)
                if use.sum() < 12:
                    sides.append((a, d))
                    continue
                # The edge itself is the outermost line; dents from thumbs and the notch lie inside it.
                edge = np.percentile(off[use], 92)
                use &= off > edge - max(2.5, 0.004 * size)
                vx, vy, x0, y0 = cv2.fitLine(pts[use].astype(np.float32), cv2.DIST_HUBER, 0, 0.01, 0.01).ravel()
                v = np.array([vx, vy], float)
                span = np.ptp(along[use])
                if span < 0.25:  # too short a piece to tell its slope
                    v = d
                sides.append((np.array([x0, y0], float), v))
            new = []
            for j in range(4):
                (p, u), (q, v) = sides[j - 1], sides[j]
                new.append(p + u * np.linalg.solve(np.stack([u, -v], 1), q - p)[0])
            box = np.array(new)
        return box

    def follow(self, pics):
        from scipy.signal import medfilt, savgol_filter

        out = []
        for pic in pics:
            if self.fresh:
                self.last = None
            c = self.corners(pic)
            if c is not None and self.last is not None and np.abs(c - self.last).max() > 0.1 * np.linalg.norm(self.last[2] - self.last[0]):
                keep, self.last = self.last, None
                c2 = self.corners(pic)
                self.last = keep
                c = c2 if c2 is not None else c
            out.append(c)
            if c is not None:
                self.last = c
        good = [i for i, c in enumerate(out) if c is not None]
        if not good:
            raise SystemExit("no blank screen found")
        a = np.stack([np.interp(np.arange(len(out)), good, [out[i].ravel()[k] for i in good]) for k in range(8)], 1)
        seen = np.array([c is not None for c in out])
        if len(a) >= 9:
            a = np.apply_along_axis(lambda v: savgol_filter(medfilt(v, 5), 9, 2, mode="nearest"), 0, a)
        return a.reshape(-1, 4, 2), seen
