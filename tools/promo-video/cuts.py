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
    "night": dict(contrast=1.08, colour=0.95, shadow=(0.012, 0.0, 0.004), fall=0.25),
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


def code():
    b = io.BytesIO()
    segno.make(SITE, error="m").save(b, kind="svg", border=0, xmldecl=False, svgns=True, dark="#071233", scale=10, omitsize=True)
    return b.getvalue().decode()


def end_card(t, to, text="Free. No download.", under=""):
    return dict(t=t, to=to, style="end", text=text, sub=SITE.split("//")[1].strip("/") + under, qr=code())


def make(name, work):
    return {"hiding": hiding, "explainer": explainer, "chase": chase}[name](work)


# ------------------------------------------------------------------ two mates, one of them hiding
def hiding(work):
    out = dict(place="far", pan=0.12)
    near = dict(place="near", pan=-0.06)
    v = Voice("hiding", work, [
        ("why", {**out, "gap": 0.0}), ("shh", {**near, "gap": 0.02}), ("what", {**out, "gap": 0.04}), ("tag", {**near, "gap": 0.06}), ("two", {**near, "gap": 0.12}),
        ("until", {**out, "gap": 0.02}), ("that", {**near, "place": "outside", "gap": 0.62}), ("running", {**out, "gap": 0.3}), ("zone", {**near, "place": "outside", "gap": 0.02}),
        ("catch", {**out, "gap": 0.06}), ("out", {**near, "place": "outside", "gap": 0.04}), ("need", {**out, "gap": 0.1}), ("phone", {**near, "place": "outside", "gap": 0.05}),
    ])
    buzz = v.at("that") - 0.42
    run = v.word("that", -1)
    end = v.end + 1.5
    shots = [
        dict(to=v.at("shh"), clip="duo-hide-a", src=1.0, view=[(0, 0.5, 0.5, 1.0), (2.2, 0.5, 0.5, 1.06)], sway=1),
        dict(to=v.at("tag"), clip="duo-hide-a", src=4.0, view=[(0, 0.5, 0.45, 1.35), (3, 0.5, 0.45, 1.4)], sway=1),
        dict(to=v.at("two"), clip="green-park", src=0.5, view=[(0, 0.5, 0.5, 1.1)], sway=0.6, screen=dict(app="headstart")),
        dict(to=v.word("two", 5), clip="forest-look", src=2.0, view=[(0, 0.5, 0.5, 1.0), (0.5, 0.5, 0.5, 1.5)], sway=1.4),
        dict(to=buzz, clip="duo-hide-b", src=2.0, view=[(0, 0.5, 0.5, 1.1), (3, 0.5, 0.5, 1.2)], sway=1),
        dict(to=run - 0.06, clip="green-park", src=3.0, view=[(0, 0.5, 0.5, 1.2), (0.3, 0.5, 0.5, 1.3)], sway=1.2, screen=dict(app="pinged", src=1.9)),
        dict(to=v.at("running"), clip="underpass-a", src=1.0, speed=1.2, sway=1, flash=True),
        dict(to=v.at("zone"), clip="duo-run", src=8.0, speed=1.2, sway=1),
        dict(to=v.out("zone"), clip="duo-run", src=20.0, speed=1.2, sway=1, phone=dict(app="shrink", src=0.9, slide=True, at=[(0, 560, 980, 520, -4), (3, 560, 960, 540, -2)])),
        dict(to=v.out("catch", 0.1), clip="park-chase", src=1.0, speed=1.2, sway=0.6),
        dict(to=v.word("out", 2), clip="park-chase", src=4.0, speed=1.2),
        dict(to=v.at("need"), clip="duo-run", src=24.0, sway=0.6, blur=14, dim=0.2, say_y=300, phone=dict(app="win", src=2.9, slide=True, at=[(0, 540, 1070, 590, 2), (3, 540, 1050, 610, 0)])),
        dict(to=v.word("phone", 3, -0.06), clip="duo-tired", src=2.0, sway=1),
        dict(to=end, clip="forest-walk", src=3.0, sway=0.6, blur=26, dim=0.45, say_y=262),
    ]
    sounds = [
        dict(do="air", name="opengameart/forest-3", t=0, to=end, gain=-15),
        dict(do="hit", name="opengameart/leaves-2", t=0.1, gain=-10),
        dict(do="hit", name="freesound/gasp-1", t=v.at("shh", -0.25), gain=-12),
        dict(do="hit", name="opengameart/heartbeat-2", t=v.at("two"), gain=-4),
        dict(do="hit", name="opengameart/heartbeat-2", t=v.at("two", 1.45), gain=-2),
        dict(do="hit", name="opengameart/heartbeat-2", t=v.at("until"), gain=0),
        dict(do="hit", name="buzz", t=buzz, gain=2),
        dict(do="hit", name="app/pinged", t=buzz, gain=-3),
        dict(do="hit", name="opengameart/leaves-1", t=run - 0.1, gain=-3),
        dict(do="steps", t=run, to=v.at("need"), on="concrete", people=2, pace=2.95, gain=-4),
        dict(do="hit", name="opengameart/breath-3", t=v.out("zone"), gain=-9),
        dict(do="hit", name="opengameart/breath-3", t=v.at("need", -0.3), gain=-9),
        dict(do="hit", name="app/zone", t=v.at("zone", 0.9), gain=-8),
        dict(do="hit", name="app/win", t=v.word("out", -1), gain=-6),
    ]
    music = [
        dict(track="hush", t=0.0, to=run, level=[(0, -12), (v.at("two"), -5), (run, 0)]),
        dict(track="chase", t=run, to=end, how=dict(stop=v.at("phone") - run), level=[(run, -3), (v.at("need"), -6)]),
    ]
    return dict(voice="hiding", lines=v.lines, look="day", grade="day", shots=shots, sounds=sounds, music=music, duck=8, say_y=1330, texts=[end_card(v.word("phone", 3, -0.06), end)])


# ------------------------------------------------------------------ one mate explaining it
def explainer(work):
    v = Voice("explainer", work, [("hook", 0), ("ref", 0.1), ("join", 0.14), ("roles", 0.1), ("hide", 0.12), ("until", 0.12), ("ping", 0.14), ("zone", 0.1), ("win", 0.12), ("name", 0.16), ("ask", 0.1)], start=0.12)
    end = v.end + 1.3
    shots = [
        dict(to=v.at("ref"), clip="underpass-a", src=2.0, speed=1.2, sway=0.6),
        dict(to=v.word("ref", 9), clip="road-b", src=2.0, speed=1.2, sway=0.6),
        dict(to=v.at("join"), clip="green-park", src=1.0, sway=0.7, screen=dict(app="headstart", src=0)),
        dict(to=v.at("roles"), clip="friends-phone-a", src=2.0, sway=0.8, phone=dict(app="lobby", src=0.6, speed=1.3, slide=True, at=[(0, 560, 1010, 560, 3), (3, 560, 990, 580, 1)])),
        dict(to=v.word("roles", 4), app="reveal-tagger", src=0.14, say_y=560, view=[(0, 0.5, 0.42, 1.0), (1.4, 0.5, 0.42, 1.05)]),
        dict(to=v.word("roles", -1), app="reveal-runner", src=0.14, say_y=560, view=[(0, 0.5, 0.42, 1.0), (1.4, 0.5, 0.42, 1.05)]),
        dict(to=v.at("hide"), clip="underpass-b", src=3.0, speed=1.2, sway=0.6),
        dict(to=v.at("until"), clip="duo-hide-a", src=3.0, sway=0.8),
        dict(to=v.word("until", 4), clip="tree-hide", src=1.0, sway=0.8),
        dict(to=v.word("ping", 3), clip="green-park", src=4.0, sway=0.8, screen=dict(app="ping", src=2.6)),
        dict(to=v.word("ping", -3), app="ping", src=3.4, say_y=1500, view=[(0, 0.5, 0.45, 1.0), (1.8, 0.5, 0.45, 1.08)]),
        dict(to=v.at("zone"), clip="road-a", src=3.0, speed=1.2, sway=0.6),
        dict(to=v.word("zone", 6), clip="green-park", src=6.0, sway=0.8, screen=dict(app="shrink", src=1.0)),
        dict(to=v.at("win"), clip="duo-hide-c", src=10.0, sway=0.8),
        dict(to=v.word("win", 4), clip="park-chase", src=3.0, speed=1.2, sway=0.5),
        dict(to=v.at("name"), clip="duo-tired", src=6.0, sway=0.6, blur=14, dim=0.2, say_y=300, phone=dict(app="win", src=2.5, slide=True, at=[(0, 540, 1070, 590, 2), (3, 540, 1050, 610, 0)])),
        dict(to=v.at("ask", -0.1), clip="forest-walk", src=4.0, sway=0.6),
        dict(to=end, clip="underpass-group", src=4.0, sway=0.6, blur=26, dim=0.45, say_y=262),
    ]
    sounds = [
        dict(do="air", name="freesound/traffic-2", t=0, to=end, gain=-20),
        dict(do="steps", t=0, to=v.word("ref", 9), people=4, gain=-8, echo=0.25),
        dict(do="hit", name="app/start", t=v.at("roles", 0.1), gain=-7),
        dict(do="steps", t=v.word("roles", -1), to=v.at("hide"), people=4, gain=-5, echo=0.25),
        dict(do="hit", name="buzz", t=v.word("until", -1), gain=-1),
        dict(do="hit", name="app/ping", t=v.word("until", -1, 0.05), gain=-3),
        dict(do="steps", t=v.word("ping", -3), to=v.at("zone"), people=4, gain=-7),
        dict(do="hit", name="app/zone", t=v.word("zone", 4), gain=-8),
        dict(do="steps", t=v.at("win"), to=v.word("win", 4), people=2, gain=-5),
        dict(do="hit", name="app/win", t=v.word("win", -2), gain=-9),
    ]
    music = [dict(track="garage", t=0.0, to=end, how=dict(full=0.0, stop=end - 0.5), level=[(0, -6), (v.at("ask"), -6), (v.end, -2)])]
    return dict(voice="explainer", lines=v.lines, look="day", grade="day", shots=shots, sounds=sounds, music=music, duck=6, say_y=1330, texts=[end_card(v.at("ask", -0.1), end)])


# ------------------------------------------------------------------ captions only, cut to the music
def chase(work):
    bar = 4 * 60 / 174
    b = lambda n: n * bar
    say = lambda a, z, text, y=560, pop=True: dict(t=b(a), to=b(z), text=text, style="text", y=y, pop=pop)
    end = b(22)
    shots = [
        dict(to=b(1), clip="pov-feet", src=1.0, speed=1.25, sway=1),
        dict(to=b(2), clip="underpass-c", src=2.0, speed=1.2, sway=0.8),
        dict(to=b(4), clip="friends-phone-b", src=1.0, sway=0.8, phone=dict(app="lobby", src=0.6, speed=1.5, slide=True, at=[(0, 560, 1120, 560, -3), (3, 560, 1100, 580, -1)])),
        dict(to=b(5), app="reveal-tagger", src=0.14, view=[(0, 0.5, 0.45, 1.0), (1.4, 0.5, 0.45, 1.08)]),
        dict(to=b(6), app="reveal-runner", src=0.14, view=[(0, 0.5, 0.45, 1.0), (1.4, 0.5, 0.45, 1.08)]),
        dict(to=b(7), clip="underpass-a", src=3.0, speed=1.2, sway=0.8, flash=True),
        dict(to=b(8), clip="road-c", src=2.0, speed=1.2, sway=0.8),
        dict(to=b(9), clip="duo-hide-c", src=12.0, sway=0.8),
        dict(to=b(11), clip="green-park", src=2.0, sway=0.8, screen=dict(app="pinged", src=1.2)),
        dict(to=b(12), clip="duo-run", src=12.0, speed=1.2, sway=0.8),
        dict(to=b(13), clip="underpass-b", src=3.0, speed=1.2, sway=0.8),
        dict(to=b(14), clip="road-b", src=3.0, speed=1.2, sway=0.8),
        dict(to=b(16), clip="green-park", src=5.0, sway=0.8, screen=dict(app="shrink", src=0.8)),
        dict(to=b(17), clip="park-chase", src=2.0, speed=1.2, sway=0.6),
        dict(to=b(18), app="caught", src=1.2, view=[(0, 0.5, 0.45, 1.0), (1.4, 0.5, 0.45, 1.08)]),
        dict(to=b(20), clip="duo-tired", src=6.0, sway=0.6, blur=14, dim=0.2, phone=dict(app="win", src=2.9, slide=True, at=[(0, 540, 1070, 590, 2), (3, 540, 1050, 610, 0)])),
        dict(to=end, clip="underpass-group", src=6.0, sway=0.6, blur=26, dim=0.45),
    ]
    texts = [
        dict(t=0.0, to=b(2), text="POV: your mates are hunting you", style="box", y=560),
        say(2, 4, "1. everyone joins|with a code", y=390),
        say(4, 6, "2. it picks the ~taggers~"),
        say(6, 9, "3. you get 2 minutes|to hide"),
        say(9, 12, "4. every 4 minutes it|^pings^ where you are 😳"),
        say(12, 14, "5. so you can't|stay still"),
        say(14, 16, "6. and the zone|keeps shrinking"),
        say(16, 17, "7. get ~tagged~|= you're out"),
        say(17, 18, "7. get ~tagged~|= you're out", y=1535, pop=False),
        say(18, 20, "8. last till the end|= ^you win^", y=300),
        end_card(b(20), end, "Who would you tag first?", "|Free. No download."),
    ]
    sounds = [
        dict(do="air", name="freesound/traffic-2", t=0, to=end, gain=-20),
        dict(do="steps", t=0, to=b(2), people=2, gain=-3, echo=0.2),
        dict(do="steps", t=b(6), to=b(8), people=4, gain=-4, echo=0.2),
        dict(do="hit", name="freesound/gasp-1", t=b(8), gain=-6),
        dict(do="hit", name="buzz", t=b(9) + 0.8, gain=3),
        dict(do="hit", name="app/pinged", t=b(9) + 0.8, gain=-1),
        dict(do="steps", t=b(11), to=b(14), people=4, gain=-4, echo=0.2),
        dict(do="hit", name="app/zone", t=b(14) + 1.2, gain=-3),
        dict(do="steps", t=b(16), to=b(17), people=2, gain=-3),
        dict(do="hit", name="app/tag", t=b(17) + 0.3, gain=-3),
        dict(do="hit", name="app/win", t=b(18) + 0.7, gain=-4),
    ]
    music = [dict(track="chase", t=0.0, to=end, how=dict(drop=b(2), stop=end - 0.25, half=[(b(9) - 0.01, b(11) - 0.02)]), level=[(0, 0)])]
    return dict(voice=None, lines=[], look="day", grade="day", shots=shots, sounds=sounds, music=music, texts=texts)
