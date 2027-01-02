"""The cuts: what is seen, read and heard in each promo video, and when.

Every shot lasts until `to`. Times hang on the spoken words (v.at, v.word), so a new take of a voice moves the cut with it.
Views are (seconds into the shot, middle across, middle down, zoom): the middle is 0..1 of the clip, zoom 1 is the widest
upright crop.
"""
import io
import json
import os

import segno

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = "https://umbrit.github.io/tagquest/"

# How footage is coloured, so clips from different people look like one evening out.
GRADES = {
    "plain": dict(contrast=1.06, colour=0.96),
    "day": dict(contrast=1.1, colour=0.92, warm=0.012, fall=0.18),
    "dusk": dict(light=-0.35, contrast=1.12, colour=0.82, warm=-0.02, shadow=(0.018, 0.004, 0.0), fall=0.35),
    "bush": dict(light=0.25, contrast=1.02, colour=0.85, tint=(1.18, 1.03, 0.92), fall=0.25),
    "tunnel": dict(light=0.35, contrast=1.05, colour=1.05, shadow=(0.016, 0.004, 0.0), fall=0.2),
    "sodium": dict(light=0.45, contrast=1.05, colour=0.6, tint=(1.22, 0.92, 1.0), shadow=(0.02, 0.004, 0.0), fall=0.35),
    "late": dict(light=-1.9, contrast=1.05, colour=0.5, warm=-0.1, shadow=(0.02, 0.006, 0.0), fall=0.4),
}


class Voice:
    """The spoken lines laid end to end, with the gap before each one."""

    def __init__(self, name, work, gaps, start=0.3):
        script = {l["id"]: l for l in json.load(open(os.path.join(HERE, "script.json")))[name]["lines"]}
        timing = {l["id"]: l for l in json.load(open(os.path.join(work, "voice", name, "timing.json")))}
        self.lines, t = [], start
        for i, extra in gaps:
            extra = {"gap": extra} if isinstance(extra, (int, float)) else dict(extra)
            t += extra.pop("gap", 0.1)
            l = {**script[i], **timing[i], "show": script[i]["show"], **extra, "at": round(t, 3)}
            self.lines.append(l)
            t += l["words"][-1][1]
        self.end = t

    def _line(self, i):
        return next(l for l in self.lines if l["id"] == i)

    def at(self, i, d=0.0):
        """When the line starts."""
        return self._line(i)["at"] + d

    def out(self, i, d=0.0):
        """When its last word ends."""
        l = self._line(i)
        return l["at"] + l["words"][-1][1] + d

    def word(self, i, n, d=0.0):
        """When its n-th word starts (0 is the first, -1 the last)."""
        l = self._line(i)
        return l["at"] + l["words"][n][0] + d

    def cut(self, i, n=0):
        """Where the picture changes for that word: together with its caption, a touch before the sound."""
        return self.word(i, n, -0.04)


# When each filmed screen does what the cut waits for, in seconds into its clip (see shots.ts).
MOMENT = {"ping": 3.0, "pinged": 2.0, "shrink": 2.0, "win": 3.6}


def on(app, wait, speed=1.0, **more):
    """An app clip whose moment comes `wait` seconds into its shot."""
    src = MOMENT[app] - wait * speed
    if src < 0:
        raise SystemExit(f"{app}: its moment can't come as late as {wait:.2f} s")
    return dict(app=app, src=round(src, 3), speed=speed, **more)


def code():
    b = io.BytesIO()
    segno.make(SITE, error="m").save(b, kind="svg", border=0, xmldecl=False, svgns=True, dark="#071233", scale=10, omitsize=True)
    return b.getvalue().decode()


def end_card(t, to, text="Free. No download.", under=""):
    return dict(t=t, to=to, style="end", text=text, sub=SITE.split("//")[1].strip("/") + under, qr=code())


def make(name, work):
    return {"hiding": hiding, "explainer": explainer, "chase": chase}[name](work)


# ------------------------------------------------------------------ hiding behind a wall, and someone asks why
def hiding(work):
    # Both voices are behind the camera: the one filming hides too, the other has just walked up. Nobody in the picture speaks.
    asks = dict(place="outside", pan=0.14)
    hush = dict(place="near", pan=-0.08, gain=-2.5)
    loud = dict(place="outside", pan=-0.08, gain=1)
    v = Voice("hiding", work, [
        ("why", {**asks, "gap": 0.0}), ("shh", {**hush, "gap": 0.16}), ("what", {**asks, "gap": 0.1}), ("tag", {**hush, "gap": 0.12}), ("two", {**hush, "gap": 0.2}),
        ("until", {**asks, "gap": 0.1}), ("that", {**loud, "gap": 0.66}), ("running", {**asks, "gap": 0.42}), ("zone", {**loud, "gap": 0.08}),
        ("catch", {**asks, "gap": 0.16}), ("out", {**loud, "gap": 0.14}), ("need", {**asks, "gap": 0.42}), ("phone", {**loud, "gap": 0.12}),
    ])
    buzz = v.at("that") - 0.5
    run = v.word("that", -1)
    still = v.word("out", 2)
    won = v.word("out", 9, 0.16)  # the clock runs out on "up", and the win is there to see while they say it
    free = v.word("phone", 3)
    end = max(v.end + 2.0, free + 2.9)
    shots = [
        dict(to=v.cut("shh"), clip="duo-hide-c", src=60.5, sway=0.5, view=[(0, 0.5, 0.5, 1.0), (2.4, 0.49, 0.5, 1.06)]),
        dict(to=v.cut("what"), clip="duo-hide-b", src=8.9, sway=0.5, view=[(0, 0.345, 0.5, 1.0), (1.1, 0.4, 0.5, 1.02), (2, 0.42, 0.5, 1.02)]),
        dict(to=v.cut("tag"), clip="duo-hide-a", src=17.9, sway=0.5, view=[(0, 0.26, 0.5, 1.0), (1.4, 0.27, 0.5, 1.05)]),
        dict(to=v.cut("two"), clip="green-park", src=0.4, sway=0.5, screen=dict(app="headstart", src=0.0), view=[(0, 0.5, 0.5, 1.0), (3.4, 0.5, 0.5, 1.07)], say_y=1560),
        dict(to=v.cut("until"), clip="duo-hide-b", src=10.95, sway=0.5, view=[(0, 0.53, 0.5, 1.0), (1.5, 0.59, 0.5, 1.0), (3.5, 0.6, 0.5, 1.06)]),
        dict(to=buzz, clip="duo-hide-a", src=19.5, sway=0.5, view=[(0, 0.29, 0.5, 1.02), (1.4, 0.31, 0.5, 1.05)]),
        dict(to=v.cut("that", -1), clip="green-park", src=4.6, sway=0.9, screen=dict(app="pinged", src=1.98), view=[(0, 0.5, 0.5, 1.02), (0.25, 0.5, 0.52, 1.12), (2.2, 0.5, 0.52, 1.16)], say_y=560),
        dict(to=v.cut("running"), clip="duo-hide-b", src=0.0, sway=0.6, flash=True, view=[(0, 0.5, 0.5, 1.0), (0.8, 0.6, 0.5, 1.0), (1.3, 0.62, 0.5, 1.0)]),
        dict(to=v.cut("zone"), clip="duo-hide-c", src=0.7, sway=0.5, view=[(0, 0.56, 0.5, 1.0), (1.2, 0.55, 0.5, 1.0)]),
        dict(to=v.cut("zone", 3), **on("shrink", v.word("zone", 2) - v.cut("zone"), 1.25), view=[(0, 0.5, 0.47, 1.12), (1.4, 0.5, 0.46, 1.3)], say_y=1480),
        dict(to=v.cut("catch"), clip="duo-field", src=9.6, sway=0.5, view=[(0, 0.5, 0.5, 1.0), (2, 0.53, 0.5, 1.0)]),
        dict(to=v.cut("out", 2), clip="duo-run", src=3.0, sway=0.5, view=[(0, 0.5, 0.55, 1.35), (1.2, 0.5, 0.55, 1.25), (2.2, 0.54, 0.55, 1.1), (3.2, 0.6, 0.55, 1.05)]),
        dict(to=v.cut("need"), clip="duo-run", src=75.0, sway=0.6, blur=12, dim=0.15, say_y=300, phone=on("win", won - v.cut("out", 2), slide=True, at=[(0, 540, 1090, 600, 2), (3, 540, 1070, 620, 0)])),
        dict(to=v.cut("phone", 3), clip="duo-hide-b", src=14.52, sway=0.5, view=[(0, 0.5, 0.5, 1.0), (1.0, 0.5, 0.5, 1.0), (1.95, 0.6, 0.5, 1.0), (3.1, 0.645, 0.5, 1.0)]),
        dict(to=end, clip="duo-hide-b", src=23.5, sway=0.6, blur=26, dim=0.45, say_y=262),
    ]
    sounds = [
        dict(do="air", name="opengameart/forest-3", t=0, to=end, gain=-17),
        dict(do="air", name="freesound/traffic-2", t=0, to=end, gain=-26),
        dict(do="hit", name="opengameart/leaves-2", t=0.1, gain=-14),
        dict(do="hit", name="opengameart/heartbeat-2", t=v.at("two"), gain=-5),
        dict(do="hit", name="opengameart/heartbeat-2", t=v.at("two", 1.45), gain=-3),
        dict(do="hit", name="opengameart/heartbeat-2", t=v.at("until"), gain=-1),
        dict(do="hit", name="buzz", t=buzz, gain=2),
        dict(do="hit", name="app/pinged", t=buzz, gain=-3),
        dict(do="steps", t=run, to=v.word("zone", 0), on="grass", people=3, pace=2.95, gain=-3),
        dict(do="steps", t=v.word("zone", 3), to=still, on="path", people=3, pace=2.95, gain=-7),
        dict(do="hit", name="opengameart/breath-3", t=v.out("zone"), gain=-16),
        dict(do="hit", name="app/zone", t=v.word("zone", 2), gain=-8),
        dict(do="hit", name="app/win", t=won, gain=-7),
    ]
    music = [
        dict(track="hush", t=0.0, to=run, level=[(0, -12), (v.at("two"), -6), (run, -1)]),
        dict(track="chase", t=run, to=end, how=dict(stop=end - 0.3), level=[(run, -4), (still, -5), (v.at("need"), -7), (v.end, -4)]),
    ]
    return dict(voice="hiding", lines=v.lines, look="day", grade="day", shots=shots, sounds=sounds, music=music, duck=8, say_y=1330, texts=[end_card(v.cut("phone", 3), end)])


# ------------------------------------------------------------------ one mate explaining it
def explainer(work):
    v = Voice("explainer", work, [("hook", 0), ("ref", 0.16), ("join", 0.2), ("roles", 0.16), ("hide", 0.18), ("until", 0.14), ("ping", 0.2), ("zone", 0.16), ("win", 0.2), ("name", 0.24), ("ask", 0.16)], start=0.14)
    end = v.end + 1.9
    ping = v.word("until", -1)
    won = v.word("win", -2, -0.18)
    wood = dict(sway=0.5)
    shots = [
        dict(to=v.cut("ref"), clip="road-a", src=2.35, **wood, view=[(0, 0.53, 0.58, 1.3), (1.2, 0.56, 0.58, 1.26), (2.4, 0.56, 0.56, 1.18)]),
        dict(to=v.cut("ref", 8), clip="road-c", src=2.35, speed=1.1, **wood),
        dict(to=v.cut("join"), clip="green-park", src=0.4, sway=0.5, screen=dict(app="headstart", src=0.0), view=[(0, 0.5, 0.5, 1.0), (2, 0.5, 0.5, 1.06)], say_y=1560),
        dict(to=v.cut("join", 2), clip="bench-phone", src=4.2, sway=0.6, view=[(0, 0.5, 0.5, 1.0), (1.4, 0.5, 0.5, 1.04)]),
        dict(to=v.cut("roles"), clip="green-upright", src=0.5, sway=0.6, screen=dict(app="lobby", src=0.5, speed=1.25), view=[(0, 0.5, 0.5, 1.28), (2, 0.5, 0.5, 1.4)], say_y=1560),
        dict(to=v.cut("roles", 4), app="reveal-tagger", src=0.14, say_y=520, view=[(0, 0.5, 0.42, 1.0), (1.4, 0.5, 0.42, 1.05)]),
        dict(to=v.cut("roles", -1), app="reveal-runner", src=0.14, say_y=520, view=[(0, 0.5, 0.42, 1.0), (1.4, 0.5, 0.42, 1.05)]),
        dict(to=v.cut("hide"), clip="road-a", src=4.95, **wood, flash=True, view=[(0, 0.55, 0.5, 1.0), (1.2, 0.52, 0.5, 1.0)]),
        dict(to=v.cut("until"), clip="forest-walk-d", src=0.5, **wood, view=[(0, 0.32, 0.5, 1.0), (1.8, 0.375, 0.5, 1.0)]),
        dict(to=v.cut("until", 5), clip="forest-look", src=2.6, **wood, view=[(0, 0.5, 0.45, 1.1), (1.8, 0.5, 0.45, 1.16)], say_y=1500),
        dict(to=v.cut("ping", 3), clip="green-park", src=2.6, sway=0.6, screen=on("ping", ping - v.cut("until", 5)), view=[(0, 0.5, 0.5, 1.02), (2.4, 0.5, 0.52, 1.12)], say_y=1560),
        dict(to=v.cut("ping", 10), app="ping", src=MOMENT["ping"] + v.cut("ping", 3) - ping, say_y=1560, view=[(0, 0.5, 0.46, 1.1), (2.2, 0.5, 0.47, 1.3)]),
        dict(to=v.cut("zone"), clip="road-d", src=2.9, speed=1.05, **wood, view=[(0, 0.5, 0.5, 1.15), (1.6, 0.5, 0.55, 1.15)]),
        dict(to=v.cut("zone", 5), clip="green-park", src=6.6, sway=0.6, screen=on("shrink", v.word("zone", 4) - v.cut("zone"), 1.1), view=[(0, 0.5, 0.5, 1.03), (2, 0.5, 0.5, 1.1)], say_y=1560),
        dict(to=v.cut("win"), clip="forest-people", src=10.6, sway=1.2, grade="bush", view=[(0, 0.5, 0.42, 1.1), (2, 0.5, 0.4, 1.2)]),
        dict(to=v.cut("win", 4), clip="road-e", src=10.75, **wood, view=[(0, 0.63, 0.62, 1.6), (0.8, 0.67, 0.62, 1.62), (1.6, 0.66, 0.64, 1.6)]),
        dict(to=v.cut("name"), clip="forest-walk-back", src=3.0, sway=0.6, blur=12, dim=0.15, say_y=300, phone=on("win", won - v.cut("win", 4), slide=True, at=[(0, 540, 1090, 600, 2), (3, 540, 1070, 620, 0)])),
        dict(to=v.cut("ask"), clip="forest-walk-back", src=15.0, **wood, view=[(0, 0.52, 0.62, 1.5), (3.5, 0.52, 0.62, 1.58)]),
        dict(to=end, clip="road-c", src=8.4, sway=0.6, blur=26, dim=0.45, say_y=262),
    ]
    sounds = [
        dict(do="air", name="opengameart/forest-3", t=0, to=end, gain=-19),
        dict(do="steps", t=0, to=v.word("ref", 8), people=4, gain=-8),
        dict(do="hit", name="app/start", t=v.at("roles", 0.05), gain=-7),
        dict(do="steps", t=v.word("roles", -1), to=v.at("hide"), people=4, gain=-5),
        dict(do="steps", t=v.at("hide"), to=v.at("until"), on="grass", people=2, pace=1.7, gain=-9),
        dict(do="hit", name="buzz", t=ping - 0.05, gain=-1),
        dict(do="hit", name="app/ping", t=ping, gain=-3),
        dict(do="steps", t=v.word("ping", 10), to=v.at("zone"), people=4, gain=-6),
        dict(do="hit", name="app/zone", t=v.word("zone", 3), gain=-8),
        dict(do="hit", name="opengameart/leaves-2", t=v.word("zone", 5), gain=-9),
        dict(do="steps", t=v.at("win"), to=v.word("win", 4), people=3, gain=-5),
        dict(do="hit", name="app/win", t=won, gain=-9),
    ]
    music = [dict(track="garage", t=0.0, to=end, how=dict(full=0.0, stop=end - 0.4), level=[(0, -6), (v.at("ask"), -6), (v.end, -2)])]
    return dict(voice="explainer", lines=v.lines, look="day", grade="day", shots=shots, sounds=sounds, music=music, duck=6, say_y=1330, texts=[end_card(v.cut("ask"), end)])


# ------------------------------------------------------------------ captions only, cut to the music
def chase(work):
    bar = 4 * 60 / 174
    b = lambda n: n * bar
    say = lambda a, z, text, y=1330, pop=True: dict(t=b(a), to=b(z), text=text, style="text", y=y, pop=pop)
    end = b(22)
    # A phone in a hand on a summer path, made into night: the picture goes dark and blue, the screen stays lit.
    late = dict(grade="late", sway=0.8)
    shots = [
        dict(to=b(1), clip="underpass-a", src=4.7, speed=1.15, sway=0.6, view=[(0, 0.5, 0.56, 1.12), (1.4, 0.5, 0.52, 1.0)]),
        dict(to=b(2), clip="underpass-b", src=0.3, speed=1.1, sway=0.4, flash=True),
        dict(to=b(3), clip="friends-phone-a", src=4.2, sway=0.8, view=[(0, 0.6, 0.5, 1.0), (1.4, 0.6, 0.5, 1.05)]),
        dict(to=b(4), clip="friends-phone-a", src=8.2, sway=0.8, view=[(0, 0.62, 0.5, 1.1)], blur=12, dim=0.1, phone=dict(app="lobby", src=0.45, speed=1.75, slide=True, at=[(0, 540, 790, 540, -2), (1.4, 540, 780, 550, -0.5)])),
        dict(to=b(5), app="reveal-tagger", src=0.14, view=[(0, 0.5, 0.42, 1.0), (1.4, 0.5, 0.42, 1.06)]),
        dict(to=b(6), app="reveal-runner", src=0.14, view=[(0, 0.5, 0.42, 1.0), (1.4, 0.5, 0.42, 1.06)]),
        dict(to=b(7), clip="underpass-c", src=0.75, speed=1.15, sway=0.6, flash=True, view=[(0, 0.5, 0.56, 1.1), (1.4, 0.5, 0.56, 1.14)]),
        dict(to=b(9), clip="car-park-night", src=3.5, sway=1, grade="sodium", view=[(0, 0.5, 0.5, 1.2), (2.8, 0.5, 0.48, 1.34)]),
        dict(to=b(11), clip="green-park", src=4.6, **late, view=[(0, 0.5, 0.5, 1.0), (0.8, 0.5, 0.5, 1.0), (1.0, 0.5, 0.5, 1.07)], screen=dict(app="pinged", src=1.15, how=dict(light=0.95, glow=0.3))),
        dict(to=b(12), clip="underpass-d", src=1.3, speed=1.15, sway=0.6, flash=True, view=[(0, 0.52, 0.62, 1.25), (1.4, 0.56, 0.62, 1.2)]),
        dict(to=b(13), clip="underpass-b", src=3.3, speed=1.1, sway=0.4),
        dict(to=b(14), clip="underpass-c", src=3.05, speed=1.15, sway=0.6, view=[(0, 0.52, 0.58, 1.15), (1.4, 0.5, 0.58, 1.2)]),
        dict(to=b(16), clip="green-park", src=0.6, **late, view=[(0, 0.5, 0.5, 1.0), (2.7, 0.5, 0.5, 1.06)], screen=dict(app="shrink", src=0.9, how=dict(light=0.95, glow=0.3))),
        dict(to=b(17), clip="underpass-d", src=5.15, speed=1.1, sway=0.8, flash=True, view=[(0, 0.53, 0.6, 1.1), (1.0, 0.56, 0.5, 1.2)]),
        dict(to=b(18), app="caught", src=1.2, view=[(0, 0.5, 0.42, 1.0), (1.4, 0.5, 0.42, 1.06)]),
        dict(to=b(20), clip="underpass-walk", src=18.6, sway=0.6, blur=10, dim=0.15, phone=dict(app="win", src=2.9, slide=True, at=[(0, 540, 1130, 590, 2), (3, 540, 1110, 610, 0)])),
        dict(to=end, clip="underpass-walk", src=23.5, sway=0.6, blur=26, dim=0.45),
    ]
    texts = [
        dict(t=0.0, to=b(2), text="POV: your mates|are hunting you", style="box", y=420),
        say(2, 4, "1. everyone joins|with a code", y=1500),
        say(4, 6, "2. it picks the ~taggers~", y=500),
        say(6, 9, "3. you get 2 minutes|to hide"),
        say(9, 11, "4. every 4 minutes it|^pings^ where you are 😳", y=642),
        say(11, 12, "4. every 4 minutes it|^pings^ where you are 😳", y=600, pop=False),
        say(12, 14, "5. so you can't|stay still", y=600),
        say(14, 16, "6. and the zone|keeps shrinking", y=668),
        say(16, 17, "7. get ~tagged~|= you're out"),
        say(17, 18, "7. get ~tagged~|= you're out", y=1560, pop=False),
        say(18, 20, "8. last till the end|= ^you win^", y=300),
        end_card(b(20), end, "Who would you tag first?", "|Free. No download."),
    ]
    sounds = [
        dict(do="air", name="freesound/traffic-2", t=0, to=end, gain=-20),
        dict(do="steps", t=0, to=b(2), people=4, gain=2, echo=0.3),
        dict(do="steps", t=b(6), to=b(7), people=4, gain=3, echo=0.3),
        dict(do="hit", name="freesound/gasp-1", t=b(7), gain=-3),
        dict(do="hit", name="buzz", t=b(9) + 0.85, gain=3),
        dict(do="hit", name="app/pinged", t=b(9) + 0.85, gain=-1),
        dict(do="steps", t=b(11), to=b(14), people=4, gain=3, echo=0.3),
        dict(do="hit", name="app/zone", t=b(14) + 1.1, gain=-3),
        dict(do="steps", t=b(16), to=b(17), people=2, gain=4, echo=0.3),
        dict(do="hit", name="app/tag", t=b(17) + 0.05, gain=0),
        dict(do="hit", name="app/win", t=b(18) + 0.7, gain=-2),
    ]
    music = [dict(track="chase", t=0.0, to=end, how=dict(drop=b(2), stop=end - 0.25, half=[(b(9) - 0.01, b(11) - 0.02)]), level=[(0, 7), (b(2) - 0.02, 7), (b(2), 0)])]
    return dict(voice=None, lines=[], look="night", grade="tunnel", shots=shots, sounds=sounds, music=music, texts=texts)
