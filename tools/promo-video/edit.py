"""Cuts one promo video: real footage, the app's own screens, captions and the end card. No sound yet (see sound.py).

    python3 edit.py hiding --work DIR --out hiding.mp4
    python3 edit.py hiding --work DIR --stills 1.5,8,20 --out check.jpg      single pictures, to check a cut quickly
    python3 edit.py hiding --work DIR --sheet 2 --out check.jpg              one picture every 2 seconds
    python3 edit.py hiding --work DIR --out hiding.mp4 --only 3,7            redo two shots, keep the rest from last time
    python3 edit.py hiding --work DIR --plain 1.1 --out hiding-plain.png     one full-size picture without its captions

DIR holds footage/<clip>.mp4 (see clips.json), phone/<look>/<shot>.mp4 (film-phone.mjs) and voice/<video>/ (the lines
and timing.json). The cuts themselves are in cuts.py.
"""
import argparse
import json
import os
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np

import cuts
import footage as F
from footage import FPS, H, W

HERE = os.path.dirname(os.path.abspath(__file__))


# ------------------------------------------------------------------ captions
def chunks(line, t0):
    """A spoken line, a few words at a time. `show` in the script says how it's split: "You know *tag*,/from school?"."""
    words = line["words"]
    parts = line["show"].split("/")
    out, i = [], 0
    for p in parts:
        n = len([w for w in p.replace("|", " ").split() if any(c.isalnum() for c in w)])
        out.append([t0 + words[i][0], None, p.strip()])
        i += n
    if i != len(words):
        raise SystemExit(f"{line['id']}: the captions have {i} words, the voice {len(words)}")
    for a, b in zip(out, out[1:]):
        a[1] = b[0]
    out[-1][1] = t0 + words[-1][1] + 0.22
    return out


def texts(cut):
    """Every caption of a video: when, what, which style, and where its middle is."""
    out = list(cut.get("texts", []))
    for line in cut["lines"]:
        for a, b, s in chunks(line, line["at"]):
            # Each shot can move the words out of the way of what it shows.
            shot = next((k for k in cut["shots"] if k["to"] > a + 0.1), cut["shots"][-1])
            out.append(dict(t=a - 0.04, to=b - 0.04, text=s, style="say", y=shot.get("say_y", cut["say_y"]), pop=True))
    out.sort(key=lambda c: c["t"])
    says = [c for c in out if c["style"] == "say"]
    for a, b in zip(says, says[1:]):
        # No flicker between two that follow each other, and never two at once.
        a["to"] = b["t"] if b["t"] - a["to"] < 0.3 else min(a["to"], b["t"])
    for i, c in enumerate(out):
        # On whole frames, so the words change with the picture.
        c.update(id=f"c{i:02d}", t=round(c["t"] * FPS) / FPS, to=round(c["to"] * FPS) / FPS)
    return out


def draw_captions(items, folder):
    os.makedirs(folder, exist_ok=True)
    want = [{k: c[k] for k in ("id", "text", "style", "big", "sub", "qr") if k in c} for c in items]
    path = os.path.join(folder, "list.json")
    if not (os.path.exists(path) and json.load(open(path)) == want and os.path.exists(os.path.join(folder, "sizes.json"))):
        json.dump(want, open(path, "w"))
        subprocess.run(["node", os.path.join(HERE, "captions.mjs"), path, folder], check=True)


def lay(x, pic, t, c):
    """Lays one caption (see-through, 0..255) over a picture (0..1)."""
    age, left = t - c["t"], c["to"] - t
    if age < 0 or left <= 0:
        return x
    k = 1.0
    a = 1.0
    if c["style"] == "end":
        a = F.ease(age / 0.25)
    elif c.get("pop"):
        k = 0.9 + 0.1 * F.ease(age / 0.1)
        k += 0.035 * np.sin(np.pi * min(1, age / 0.2))
    elif c.get("slam"):
        k = 1 + 0.5 * (1 - F.ease(age / 0.12))
        a = F.ease(age / 0.06)
    h, w = pic.shape[:2]
    cx, cy = c.get("x", W / 2), c.get("y", H / 2)
    if c["style"] == "end":
        cx, cy = W / 2, H / 2
    if k != 1:
        pic = cv2.resize(pic, None, fx=k, fy=k, interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_LINEAR)
        h, w = pic.shape[:2]
    x0, y0 = int(round(cx - w / 2)), int(round(cy - h / 2))
    a0, b0, a1, b1 = max(0, y0), max(0, x0), min(H, y0 + h), min(W, x0 + w)
    p = pic[a0 - y0 : a1 - y0, b0 - x0 : b1 - x0].astype(np.float32) / 255
    m = p[..., 3:] * a
    x[a0:a1, b0:b1] = x[a0:a1, b0:b1] * (1 - m) + p[..., :3] * m
    return x


# ------------------------------------------------------------------ one shot
def phone_frame(app, width, turn, cx, cy):
    """A phone floating over the footage: the app's picture in a thin black frame. Gives the picture and its alpha."""
    k = width / app.shape[1]
    a = cv2.resize(app, (width, int(app.shape[0] * k)), interpolation=cv2.INTER_AREA)
    b = int(width * 0.028)
    w, h = a.shape[1] + 2 * b, a.shape[0] + 2 * b
    body = np.full((h, w, 3), 10, np.uint8)
    r_in, r_out = int(width * 0.125), int(width * 0.125) + b

    def rounded(ww, hh, r):
        m = np.zeros((hh * 2, ww * 2), np.uint8)
        r *= 2
        cv2.rectangle(m, (r, 0), (ww * 2 - r, hh * 2), 255, -1)
        cv2.rectangle(m, (0, r), (ww * 2, hh * 2 - r), 255, -1)
        for x, y in ((r, r), (ww * 2 - r, r), (r, hh * 2 - r), (ww * 2 - r, hh * 2 - r)):
            cv2.circle(m, (x, y), r, 255, -1)
        return cv2.resize(m, (ww, hh), interpolation=cv2.INTER_AREA).astype(np.float32)[..., None] / 255

    glass = rounded(a.shape[1], a.shape[0], r_in)
    body[b : b + a.shape[0], b : b + a.shape[1]] = (a * glass + 10 * (1 - glass)).astype(np.uint8)
    mask = rounded(w, h, r_out)
    c, s = np.cos(np.deg2rad(turn)), np.sin(np.deg2rad(turn))
    m = np.array([[c, -s, cx - c * w / 2 + s * h / 2], [s, c, cy - s * w / 2 - c * h / 2]])
    pic = cv2.warpAffine(body, m, (W, H), flags=cv2.INTER_CUBIC).astype(np.float32) / 255
    al = cv2.warpAffine(mask[..., 0], m, (W, H), flags=cv2.INTER_LINEAR)[..., None]
    sh = cv2.resize(cv2.GaussianBlur(cv2.resize(al[..., 0], (W // 6, H // 6)), (0, 0), 7), (W, H))[..., None]
    return pic, al, np.roll(sh, 26, 0)


def app_pictures(work, look, spec, n):
    """The app's own pictures for a shot; `hold` keeps the first one still for a moment."""
    return F.sampled(os.path.join(work, "phone", look, f"{spec['app']}.mp4"), spec.get("src", 0), n, spec.get("speed", 1.0))


def shoot(job):
    """Makes the pictures first..last of one shot and hands them to `put(frame number, picture)`."""
    work, cut, s, first, last, put = job["work"], job["cut"], job["shot"], job["first"], job["last"], job["put"]
    n = last - s["f0"]  # from the start of the shot, so a still shows exactly what the film does
    t_of = lambda i: i / FPS
    look = s.get("look", cut.get("look", "day"))
    grade = {**cuts.GRADES[s.get("grade", cut.get("grade", "plain"))], **s.get("tune", {})}
    caps = [(c, cv2.imread(os.path.join(job["caps"], f"{c['id']}.png"), -1)) for c in cut["captions"] if c["t"] < t_of(last) and c["to"] > t_of(first)]
    clip = s.get("clip")
    quad = None
    if clip:
        path = os.path.join(work, "footage", f"{clip}.mp4")
        sw, sh, sfps, _ = F.probe(path)
        pics = F.sampled(path, s.get("src", 0), n, s.get("speed", 1.0))
    if s.get("screen"):
        c0, step = s.get("src", 0), s.get("speed", 1.0) * sfps / FPS
        quad = F.track(path, c0, int(round((n - 1) * step)) + 1)
        # Keeps the phone in the middle as the hand drifts; the view's middle then counts from the phone's.
        follow = F.steady(quad.mean(1) / [sw, sh], int(sfps * 0.7)) if s.get("follow", True) else None
        scr = app_pictures(work, look, s["screen"], n)
    if s.get("app"):
        full = app_pictures(work, look, s, n)
    if s.get("phone"):
        ph = app_pictures(work, look, s["phone"], n)
    keys = s.get("view", [(0, 0.5, 0.5, 1.0)])
    for j in range(n):
        i = s["f0"] + j
        t = t_of(i)
        u = j / FPS
        need = i >= first
        pic = next(pics) if clip else None
        sp = next(scr) if s.get("screen") else None
        if sp is not None and clip in F.NOTCH:
            sp = F.no_pill(sp)
        fp = next(full) if s.get("app") else None
        pp = next(ph) if s.get("phone") else None
        if not need:
            continue
        if clip:
            cx, cy, z = F.between(keys, u, s.get("smooth", True))
            if s.get("screen") and follow is not None:
                at = follow[int(round(j * step))]
                cx, cy = cx - 0.5 + at[0], cy - 0.5 + at[1]
            dx, dy, turn = F.sway(t, s["n"], s.get("sway", 0))
            m = F.framing(sw, sh, cx, cy, z * (1.03 if s.get("sway") else 1), turn + s.get("turn", 0), dx, dy, s.get("flip", False))
            x = F.grade(F.place(pic, m), grade)
            if sp is not None:
                x = F.put_screen(x, pic, m, quad[int(round(j * step))], sp, **s["screen"].get("how", {}))
        else:
            # A screen recording, filling the picture.
            cx, cy, z = F.between(keys, u, s.get("smooth", True))
            m = F.framing(fp.shape[1], fp.shape[0], cx, cy, z)
            x = F.place(fp, m).astype(np.float32) / 255
        if s.get("blur"):
            b = s["blur"]
            x = cv2.resize(cv2.GaussianBlur(cv2.resize(x, (W // 4, H // 4), interpolation=cv2.INTER_AREA), (0, 0), b / 4), (W, H), interpolation=cv2.INTER_CUBIC)
        if s.get("dim"):
            x = x * (1 - s["dim"] * (F.ease(u / 0.3) if s.get("dim_in") else 1))
        if pp is not None:
            p = s["phone"]
            px, py, pw, pt = F.between(p["at"], u)
            go = F.ease(u / 0.22) if p.get("slide") else 1
            pic2, al, shadow = phone_frame(pp, int(pw) // 2 * 2, pt + 0.5 * np.sin(u * 1.7), px, py + (1 - go) * 420)
            x = x * (1 - 0.45 * shadow * go)
            x = x * (1 - al * go) + pic2 * al * go
        x = x.astype(np.float32, copy=True)
        flash = s.get("flash")
        if flash and u < 0.13:
            x = x + (1 - x) * 0.55 * (1 - u / 0.13)
        out = F.finish(x, i, s.get("grain", 0.01 if clip else 0.004)).astype(np.float32) / 255
        for c, img in caps:
            out = lay(out, img, t, c)
        put(i, (np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8))


def film(job):
    """One shot, straight into its own file."""
    cv2.setNumThreads(1)
    path = os.path.join(job["tmp"], f"shot{job['shot']['n']:02d}.mkv")
    enc = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "8", "-threads", "1", path],
        stdin=subprocess.PIPE,
    )
    shoot({**job, "first": job["shot"]["f0"], "last": job["shot"]["f1"], "put": lambda i, p: enc.stdin.write(p.tobytes())})
    enc.stdin.close()
    if enc.wait():
        raise SystemExit(f"ffmpeg stopped on shot {job['shot']['n']}")
    return job["shot"]["n"]


def still(job):
    cv2.setNumThreads(1)
    got = []
    shoot({**job, "put": lambda i, p: got.append(p)})
    return got[-1]


def plan(name, work):
    """The cut with every time worked out."""
    cut = cuts.make(name, work)
    f = 0
    for n, s in enumerate(cut["shots"]):
        s["n"], s["f0"] = n, f
        f = s["f1"] = int(round(s["to"] * FPS))
        if s["f1"] <= s["f0"]:
            raise SystemExit(f"shot {n} ({s.get('clip') or s.get('app')}) has no length")
    cut["frames"] = f
    cut["captions"] = texts(cut)
    return cut


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("name")
    ap.add_argument("--work", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--stills")
    ap.add_argument("--sheet", type=float)
    ap.add_argument("--plain", type=float)
    ap.add_argument("--only", help="the numbers of the shots to redo; the others are kept from the last time")
    ap.add_argument("--jobs", type=int, default=4)
    a = ap.parse_args()
    cut = plan(a.name, a.work)
    tmp = os.path.join(a.work, "cut", a.name)
    caps = os.path.join(tmp, "captions")
    draw_captions(cut["captions"], caps)
    base = dict(work=a.work, cut={k: cut[k] for k in cut if k != "sounds"}, caps=caps, tmp=tmp)
    if a.plain is not None:
        i = min(int(round(a.plain * FPS)), cut["frames"] - 1)
        s = next(s for s in cut["shots"] if s["f0"] <= i < s["f1"])
        cv2.imwrite(a.out, still({**base, "cut": {**base["cut"], "captions": []}, "shot": s, "first": i, "last": i + 1}))
        return
    if a.stills or a.sheet:
        times = [float(x) for x in a.stills.split(",")] if a.stills else list(np.arange(a.sheet / 2, cut["frames"] / FPS, a.sheet))
        jobs = []
        for t in times:
            i = min(int(round(t * FPS)), cut["frames"] - 1)
            s = next(s for s in cut["shots"] if s["f0"] <= i < s["f1"])
            jobs.append({**base, "shot": s, "first": i, "last": i + 1})
        with ProcessPoolExecutor(a.jobs) as ex:
            pics = list(ex.map(still_job, jobs))
        k = 0.5 if len(pics) <= 4 else 0.3
        pics = [cv2.resize(p, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) for p in pics]
        for p, t in zip(pics, times):
            cv2.putText(p, f"{t:.1f}", (8, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 0), 4)
            cv2.putText(p, f"{t:.1f}", (8, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
        per = 6 if len(pics) > 4 else len(pics)
        while len(pics) % per:
            pics.append(np.zeros_like(pics[0]))
        cv2.imwrite(a.out, np.vstack([np.hstack(pics[i : i + per]) for i in range(0, len(pics), per)]), [cv2.IMWRITE_JPEG_QUALITY, 88])
        return
    redo = [int(x) for x in a.only.split(",")] if a.only else range(len(cut["shots"]))
    jobs = sorted(({**base, "shot": s} for s in cut["shots"] if s["n"] in redo), key=lambda j: j["shot"]["f0"] - j["shot"]["f1"])
    with ProcessPoolExecutor(a.jobs) as ex:
        list(ex.map(film, jobs))
    lst = os.path.join(tmp, "shots.txt")
    open(lst, "w").write("".join(f"file '{os.path.join(tmp, f'shot{s['n']:02d}.mkv')}'\n" for s in cut["shots"]))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-maxrate", "9M", "-bufsize", "18M", "-pix_fmt", "yuv420p", "-profile:v", "high", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", a.out], check=True)
    print(f"{a.out}: {cut['frames'] / FPS:.2f} s, {len(cut['shots'])} shots")


def still_job(job):
    return still(job)


if __name__ == "__main__":
    sys.exit(main())
