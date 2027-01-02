"""The real-life shots of the how-to-play video: which clip, from when, framed how, and whose hand holds the phone.

view:   [(seconds into the shot, across, down, zoom[, turn]), …]; across and down are shares of the clip (0.5 = the middle),
        zoom 1 is the widest upright crop.
who:    {player: (seconds into the shot, left, top, right, bottom of a box round the head, in shares of the picture)}, for name tags.
phone:  [(seconds, x, y, width, tilt), …] of the phone's screen on the picture.
ground: (seconds into the shot, four corners in shares of the picture) of a square lying on the ground, followed from there on:
        the zone is drawn on it.
soft:   how far the players are out of focus behind a phone.
"""

GRADES = {
    "wood": dict(light=0.16, contrast=1.1, mid=0.4, colour=1.16, warm=0.018),
    "deep": dict(light=0.34, contrast=1.08, mid=0.38, colour=1.14, warm=0.022),  # the darker clips, under the trees
    "face": dict(light=0.1, contrast=1.06, mid=0.42, colour=1.1, warm=0.015),
    "plain": dict(contrast=1.04, colour=1.05),
    "air": dict(light=0.14, contrast=1.04, mid=0.4, colour=1.12),
}
# The hands were filmed in a studio: a little darker and crisper, so they sit in the daylight of the woods.
LOOK = dict(light=-0.06, contrast=1.06, mid=0.45, colour=1.04)

HANDS = {
    "j1": dict(kind="white", empty=(14.9, 15.9), seed=(0.54, 0.5), rim=True, look=dict(light=0.42, contrast=1.04, warm=0.03)),
    "j2": dict(kind="white", seed=(0.5, 0.52), look=dict(light=0.2)),
    "j6": dict(kind="white", seed=(0.47, 0.45), rim=True, fresh=True, tall=2.164, case=(0.098, 0.105, 0.105, 0.085, 0.185), look=dict(light=-0.12)),
    "j8": dict(kind="white", seed=(0.5, 0.45), rim=True, mend=34, case=(0.1, 0.1, 0.098, 0.098, 0.185), look=dict(light=-0.12)),
    "touch": dict(clip="q-touch2", kind="white", seed=(0.5, 0.5), rim=True),
    "g3": dict(kind="green", empty=(18, 21), seed=(0.66, 0.5)),
    "g4": dict(kind="green", empty=(0, 0.3), seed=(0.66, 0.5)),
}

# The players behind a phone: a moment of the footage, out of focus.
def behind(clip, at, x, y, zoom, soft=4.5, speed=1.0, grade="wood", **k):
    return dict(clip=clip, at=at, view=[(0, x, y, zoom)], soft=soft, speed=speed, grade=grade, **k)


PHONES = {
    "w-hand": dict(hand="g3", hand_at=2.0, dur=2.6, phone=[(0, 590, 930, 520, 3), (2.6, 560, 900, 600, 1)], sway=1.3, behind=behind("road-c", 4.3, 0.42, 0.5, 1.0, 3.5)),
    "q-ping": dict(clip="g30", at=0.6, dur=3.3, speed=1.0, screen=(0.44, 0.45), phone=[(0, 540, 850, 500), (3.3, 540, 870, 590)], grade="plain"),
    "q-home": dict(hand="j1", hand_at=1.0, dur=3.3, phone=[(0, 560, 980, 560, -3), (3.3, 550, 900, 640, -1)], behind=behind("d-walk", 3.0, 0.55, 0.68, 1.5)),
    "s-host": dict(hand="j1", hand_at=5.0, dur=2.1, phone=[(0, 560, 900, 590, 2), (2.1, 550, 905, 660, 1)], behind=behind("m1", 0.3, 0.3, 0.5, 1.2, grade="face")),
    "s-join": dict(hand="j2", hand_at=3.6, dur=2.5, phone=[(0, 540, 900, 600, -2), (2.5, 540, 930, 660, -1)], behind=behind("f-talk", 23.6, 0.5, 0.5, 1.0, grade="deep")),
    "s-qr": dict(hand="j1", hand_at=11.0, dur=2.4, phone=[(0, 555, 930, 520, 5), (2.4, 545, 900, 620, 2)], sway=1.4, behind=behind("m2", 12.0, 0.16, 0.5, 1.2, 3, grade="face")),
    "s-lobby": dict(hand="j1", hand_at=2.0, dur=5.0, phone=[(0, 550, 920, 560, 2), (5, 540, 900, 620, 1)], behind=behind("d-walk", 8.0, 0.55, 0.68, 1.5)),
    "s-nogo": dict(hand="j2", hand_at=9.3, dur=2.9, phone=[(0, 550, 920, 570, 3), (2.9, 540, 900, 620, 2)], behind=behind("f-help", 0.4, 0.45, 0.5, 1.1, grade="deep")),
    "s-start": dict(hand="touch", hand_at=0.74, dur=2.1, phone=[(0, 500, 850, 600, -1), (0.7, 500, 780, 680, 0), (2.1, 500, 760, 720, 0)], behind=behind("m1", 5.0, 0.3, 0.5, 1.2, grade="face")),
    "r-maya": dict(hand="j1", hand_at=8.0, dur=1.1, phone=[(0, 560, 940, 600, -3), (1.1, 550, 900, 650, -2)], behind=behind("m1", 3.0, 0.3, 0.5, 1.2, grade="face")),
    "r-kai": dict(clip="g13", at=0.5, dur=2.0, speed=1.0, screen=(0.45, 0.46), phone=[(0, 540, 850, 520), (2.0, 540, 870, 600)], grade="plain"),
    "c-hold": dict(hand="j1", hand_at=3.0, dur=4.0, phone=[(0, 560, 940, 560, 3), (4, 545, 900, 640, 1)], behind=behind("r-walk2", 0.0, 0.5, 0.55, 1.2)),
    "p-map": dict(clip="g12", at=1.0, dur=3.6, speed=1.0, screen=(0.39, 0.5), phone=[(0, 540, 880, 560), (3.6, 540, 880, 640)], grade="plain"),
    "b-leo": dict(hand="j2", hand_at=12.3, dur=0.7, phone=[(0, 560, 900, 620, -4), (0.7, 560, 900, 640, -4)], sway=1.5, behind=behind("f-stare", 1.0, 0.5, 0.5, 1.0, grade="deep")),
    "b-maya": dict(hand="j1", hand_at=6.0, dur=0.7, phone=[(0, 540, 900, 620, 5), (0.7, 540, 900, 640, 5)], sway=1.5, behind=behind("m5", 0.2, 0.5, 0.5, 1.0, grade="deep")),
    "b-zara": dict(hand="g4", hand_at=4.0, dur=0.7, flip=True, phone=[(0, 520, 900, 620, -3), (0.7, 520, 900, 640, -3)], sway=1.5, behind=behind("r-walk2", 0.3, 0.5, 0.5, 1.2)),
    "p-seen": dict(hand="g3", hand_at=6.0, dur=1.6, phone=[(0, 570, 920, 600, 2), (1.6, 550, 890, 680, 1)], sway=1.0, behind=behind("road-c", 9.0, 0.4, 0.5, 1.0)),
    "t-show": dict(clip="g12", at=7.2, dur=2.1, speed=1.0, screen=(0.39, 0.5), phone=[(0, 540, 880, 560), (2.1, 540, 870, 620)], grade="plain"),
    "t-cam": dict(clip="g13", at=4.0, dur=3.4, speed=1.0, screen=(0.45, 0.46), phone=[(0, 540, 960, 560), (3.4, 540, 960, 600)], grade="plain"),
    "t-scan": dict(hand="j6", hand_at=0.0, dur=3.1, phone=[(0, 550, 920, 600, -2), (3.1, 540, 880, 680, -1)], behind=behind("road-e", 9.0, 0.7, 0.66, 2.0, 6)),
    "t-watch": dict(hand="j8", hand_at=9.3, dur=3.4, phone=[(0, 545, 930, 620, 3), (3.4, 540, 900, 680, 1)], behind=behind("f-three", 4.8, 0.55, 0.57, 1.6, grade="deep")),
    "a-safe": dict(hand="j1", hand_at=9.0, dur=4.1, phone=[(0, 400, 980, 540, -4), (4.1, 420, 930, 600, -3)], behind=behind("f-stare", 4.2, 0.215, 0.72, 1.7, 3, grade="deep")),
    "a-seen": dict(hand="g3", hand_at=9.0, dur=3.6, phone=[(0, 570, 920, 570, 2), (3.6, 550, 890, 660, 1)], behind=behind("road-d", 0.5, 0.5, 0.5, 1.2)),
    "d-map": dict(hand="j2", hand_at=14.2, dur=3.2, phone=[(0, 560, 920, 580, 3), (3.2, 545, 890, 660, 1)], behind=behind("f-stare", 5.0, 0.88, 0.5, 1.3, 4, grade="deep")),
    "z-warn": dict(hand="g4", hand_at=3.0, dur=3.7, flip=True, phone=[(0, 520, 930, 560, -3), (3.7, 530, 890, 660, -1)], behind=behind("r-walk2", 0.0, 0.45, 0.55, 1.2)),
    "z-live": dict(hand="g3", hand_at=11.0, dur=3.1, phone=[(0, 570, 920, 570, 3), (3.1, 550, 890, 660, 1)], sway=1.2, behind=behind("road-a", 0.5, 0.5, 0.5, 1.2)),
    "z-two": dict(hand="g4", hand_at=7.0, dur=3.0, flip=True, phone=[(0, 520, 920, 600, -5), (3, 530, 890, 670, -3)], sway=1.8, behind=behind("road-c", 6.0, 0.4, 0.5, 1.0)),
    "o-run": dict(hand="g3", hand_at=3.5, dur=2.4, phone=[(0, 590, 920, 560, 5), (2.4, 560, 890, 620, 3)], sway=2.2, behind=behind("road-c", 5.5, 0.45, 0.5, 1.1, 3, 1.2)),
    "l-hud": dict(hand="j1", hand_at=10.0, dur=2.7, phone=[(0, 560, 930, 560, 4), (2.7, 545, 890, 660, 2)], sway=1.0, behind=behind("m5", 0.3, 0.5, 0.5, 1.0, grade="deep")),
    "l-clock": dict(hand="j1", hand_at=3.0, dur=1.6, phone=[(0, 560, 930, 610, -4), (1.6, 545, 900, 690, -3)], sway=2.0, behind=behind("road-c", 7.0, 0.4, 0.5, 1.0)),
    "l-over": dict(hand="j1", hand_at=7.0, dur=2.6, phone=[(0, 560, 930, 580, 3), (2.6, 545, 890, 640, 1)], behind=behind("f-talk", 0.3, 0.5, 0.5, 1.0, grade="deep")),
    "m-vote": dict(hand="touch", hand_at=10.46, hand_speed=[(0, 1), (1.6, 1), (1.9, 0.55), (3.4, 0.55)], dur=3.4, phone=[(0, 520, 900, 560, -2), (3.4, 520, 880, 640, 0)], behind=behind("forest-look", 1.5, 0.5, 0.55, 1.2, 6, grade="deep")),
    "y-on": dict(clip="green-park", at=1.0, dur=2.4, speed=1.0, screen=(0.41, 0.5), phone=[(0, 540, 880, 540), (2.4, 540, 870, 620)], grade="plain"),
}


SHOTS = {
    # ---------------------------------------------------------------- welcome
    "in-run": dict(clip="road-a", at=3.55, dur=2.8, view=[(0, 0.5, 0.5, 1.12), (2.8, 0.5, 0.5, 1.0)]),
    "in-sprint": dict(clip="road-d", at=2.05, dur=3.5, speed=1.0, view=[(0, 0.5, 0.5, 1.5), (1.45, 0.58, 0.48, 1.3), (2.9, 0.5, 0.5, 1.25), (3.5, 0.5, 0.5, 1.2)]),
    "face-maya": dict(clip="m2", at=13.6, dur=1.0, speed=1.0, view=[(0, 0.57, 0.5, 1.0), (1, 0.565, 0.5, 1.06)], grade="face"),
    "face-leo": dict(clip="d-walk", at=30.6, dur=1.0, speed=1.0, view=[(0, 0.46, 0.62, 1.6), (1, 0.55, 0.62, 1.55)]),
    "face-zara": dict(clip="road-e", at=14.85, dur=1.0, speed=0.7, view=[(0, 0.72, 0.64, 2.9), (1, 0.79, 0.63, 2.7)]),
    "face-sam": dict(clip="d-walk", at=25.5, dur=1.0, speed=1.0, view=[(0, 0.27, 0.62, 1.6), (1, 0.45, 0.62, 1.6)]),
    "face-kai": dict(clip="f-talk", at=25.05, dur=1.0, speed=1.0, view=[(0, 0.28, 0.45, 1.25), (1, 0.27, 0.45, 1.25)], grade="deep"),
    "face-ava": dict(clip="f-talk", at=1.0, dur=1.0, speed=1.0, view=[(0, 0.64, 0.45, 1.15)], grade="deep"),
    "in-back": dict(clip="forest-walk-back", at=8.6, dur=1.5, speed=1.2, view=[(0, 0.55, 0.6, 1.25), (1.5, 0.55, 0.58, 1.15)], grade="deep"),
    # ---------------------------------------------------------------- the whole game, fast
    "q-group": dict(clip="d-walk", at=1.2, dur=7.1, speed=1.25, view=[(0, 0.57, 0.71, 2.1), (4, 0.52, 0.69, 1.9), (7.1, 0.5, 0.68, 1.68)], who=dict(ava=(4.5, .05, .375, .125, .43), maya=(4.5, .245, .39, .315, .45), zara=(4.5, .35, .39, .42, .45), kai=(4.5, .575, .375, .645, .435), sam=(4.5, .77, .40, .845, .455), leo=(4.5, .85, .39, .925, .45))),
    "q-run": dict(clip="road-c", at=5.2, dur=3.25, view=[(0, 0.662, 0.5, 1.0), (0.5, 0.678, 0.5, 1.0), (0.9, 0.672, 0.5, 1.0), (2.3, 0.573, 0.5, 1.0), (3.25, 0.56, 0.5, 1.0)], grade="deep"),
    "q-hunt": dict(clip="f-stare", at=2.0, dur=2.5, speed=1.0, view=[(0, 0.297, 0.72, 1.7), (0.9, 0.285, 0.7, 1.6), (1.6, 0.63, 0.5, 1.02), (2.5, 0.625, 0.5, 1.1)], grade="deep", who=dict(ava=(0.4, .36, .325, .56, .50))),
    "q-catch": dict(clip="road-e", at=10.35, dur=2.6, view=[(0, 0.76, 0.655, 2.1), (1.4, 0.74, 0.67, 2.0), (2.6, 0.66, 0.7, 1.75)], who=dict(sam=(1.3, .60, .255, .74, .36))),
    "q-lift": dict(clip="d-walk", at=16.4, dur=2.6, speed=1.1, view=[(0, 0.68, 0.74, 1.8), (2.6, 0.68, 0.74, 1.7)]),
    "q-maya": dict(clip="road-a", at=6.2, dur=2.9, speed=0.34, view=[(0, 0.47, 0.5, 1.45), (1.6, 0.49, 0.52, 1.25), (2.9, 0.58, 0.5, 1.05)]),
    "q-win": dict(clip="m2", at=0.5, dur=2.2, speed=1.0, view=[(0, 0.55, 0.45, 1.05), (2.2, 0.56, 0.45, 1.15)], grade="face"),
    # ---------------------------------------------------------------- start a game
    "s-maya": dict(clip="m1", at=0.2, dur=4.75, speed=1.0, view=[(0, 0.36, 0.5, 1.15), (0.9, 0.37, 0.5, 1.12), (1.9, 0.62, 0.5, 1.0), (3.2, 0.62, 0.48, 1.08), (4.75, 0.625, 0.47, 1.14)], grade="face"),
    "s-random": dict(clip="d-walk", at=8.9, dur=1.85, speed=0.8, view=[(0, 0.5, 0.68, 1.42), (1.16, 0.5, 0.68, 1.45), (1.85, 0.505, 0.68, 1.47)], who=dict(ava=(1.16, .185, .385, .25, .44), maya=(1.16, .275, .41, .345, .46), zara=(1.16, .41, .408, .488, .452), kai=(1.16, .65, .402, .708, .44), sam=(1.16, .754, .414, .808, .449), leo=(1.16, .85, .40, .904, .44))),
    "s-park": dict(clip="park-air", at=9.2, dur=2.4, speed=0.6, view=[(0, 0.8, 0.44, 1.2), (2.4, 0.8, 0.555, 1.2)], grade="air", ground=(0.1, [(0.125, 0.285), (0.815, 0.285), (0.865, 0.655), (0.075, 0.655)])),
    "s-ready": dict(clip="f-talk", at=0.5, dur=1.4, speed=1.0, view=[(0, 0.5, 0.5, 1.0)], grade="deep"),
    # ---------------------------------------------------------------- roles
    "r-look": dict(clip="m4", at=5.9, dur=3.95, speed=1.0, view=[(0, 0.36, 0.5, 1.0), (2.5, 0.425, 0.5, 1.0), (3.95, 0.465, 0.5, 1.0)], grade="face"),
    "r-run": dict(clip="road-c", at=3.75, dur=3.2, view=[(0, 0.79, 0.46, 1.12), (2.4, 0.735, 0.47, 1.2), (3.2, 0.69, 0.47, 1.2)], grade="deep", who=dict(zara=(1.2, .37, .125, .585, .26), leo=(1.2, .265, .19, .385, .275))),
    "r-ava": dict(clip="f-pair", at=4.2, dur=3.5, speed=0.9, view=[(0, 0.37, 0.74, 1.9), (3.5, 0.375, 0.74, 2.15)], grade="deep", who=dict(ava=(1.44, .50, .155, .74, .35))),
    # ---------------------------------------------------------------- the screen
    "c-park": dict(clip="park-air", at=10.9, dur=2.1, speed=0.6, view=[(0, 0.8, 0.49, 1.3), (2.1, 0.8, 0.58, 1.3)], grade="air", ground=(0.1, [(0.10, 0.31), (0.80, 0.31), (0.85, 0.69), (0.05, 0.69)])),
    "c-team": dict(clip="f-three", at=10.0, dur=1.5, speed=1.0, view=[(0, 0.5, 0.6, 1.3), (1.5, 0.5, 0.585, 1.38)], grade="deep", who=dict(sam=(0.3, .10, .255, .24, .34), maya=(0.3, .455, .28, .59, .385), leo=(0.3, .67, .22, .825, .33))),
    "c-turn": dict(clip="f-pair", at=1.1, dur=2.6, speed=[(0, 1.0), (0.8, 1.0), (1.1, 2.4), (1.6, 2.0), (2.0, 1.0)], view=[(0, 0.64, 0.5, 1.05), (0.8, 0.63, 0.5, 1.0), (1.1, 0.61, 0.5, 1.02), (1.7, 0.365, 0.66, 1.5), (2.6, 0.368, 0.7, 1.8)], grade="deep", who=dict(ava=(2.2, .39, .30, .62, .45))),
    # ---------------------------------------------------------------- pings
    "p-kai": dict(clip="road-e", at=12.9, dur=2.3, speed=0.7, view=[(0, 0.62, 0.69, 2.3), (1.2, 0.66, 0.68, 2.2), (2.3, 0.82, 0.66, 1.9)], who=dict(kai=(0.9, .47, .235, .63, .38))),
    "p-go": dict(clip="road-a", at=4.35, dur=2.3, speed=0.8, view=[(0, 0.54, 0.5, 1.6), (1.3, 0.56, 0.52, 1.3), (2.3, 0.72, 0.5, 1.0)], who=dict(leo=(0.5, .41, .245, .60, .40))),
    "p-ava": dict(clip="road-a", at=4.85, dur=2.45, speed=0.8, view=[(0, 0.385, 0.55, 2.0), (1.2, 0.315, 0.55, 1.6), (2.4, 0.2, 0.5, 1.05)], who=dict(ava=(0.3, .37, .245, .57, .37))),
    "p-gone": dict(clip="m5", at=0.1, dur=2.5, speed=0.8, view=[(0, 0.5, 0.5, 1.0), (2.5, 0.5, 0.5, 1.08)], grade="deep"),
    # ---------------------------------------------------------------- tagging
    "t-sam": dict(clip="r-walk3", at=23.0, dur=1.4, speed=1.0, view=[(0, 0.5, 0.56, 1.5), (1.4, 0.6, 0.56, 1.5)], who=dict(sam=(0.7, .25, .15, .49, .29))),
    "t-chase": dict(clip="road-e", at=7.6, dur=2.1, view=[(0, 0.8, 0.645, 3.0), (2.1, 0.8, 0.65, 2.4)], who=dict(sam=(0.9, .31, .33, .40, .41), kai=(0.9, .62, .315, .71, .40))),
    "t-touch": dict(clip="road-e", at=10.7, dur=2.6, speed=0.6, view=[(0, 0.8, 0.645, 2.5), (2.6, 0.78, 0.66, 2.4)]),
    "t-laugh": dict(clip="d-walk", at=22.5, dur=3.55, speed=1.1, view=[(0, 0.5, 0.68, 1.5), (2.6, 0.39, 0.66, 1.4), (3.55, 0.45, 0.65, 1.3)]),
    "t-out": dict(clip="f-three", at=4.2, dur=1.5, speed=1.0, view=[(0, 0.3, 0.57, 2.2), (1.5, 0.3, 0.57, 2.35)], grade="deep", who=dict(sam=(0.7, .35, .15, .60, .31))),
    # ---------------------------------------------------------------- safe zones
    "a-close": dict(clip="road-c", at=8.4, dur=3.75, speed=1.0, view=[(0, 0.28, 0.5, 1.2), (3.1, 0.42, 0.5, 1.3), (3.75, 0.44, 0.5, 1.3)], who=dict(maya=(2.1, .52, .205, .71, .33))),
    "a-plan": dict(clip="m2", at=0.7, dur=2.55, speed=1.0, view=[(0, 0.56, 0.44, 1.2), (1.7, 0.57, 0.44, 1.3), (2.55, 0.57, 0.44, 1.34)], grade="face"),
    "a-go": dict(clip="f-walk4", at=2.4, dur=1.35, speed=1.0, view=[(0, 0.65, 0.68, 1.95), (1.35, 0.705, 0.68, 2.05)], grade="deep", who=dict(maya=(0.6, .25, .15, .57, .33))),
    # ---------------------------------------------------------------- quest drops
    "d-leo": dict(clip="f-boycu", at=13.0, dur=2.3, speed=1.0, view=[(0, 0.5, 0.5, 1.0), (2.3, 0.5, 0.5, 1.07)], grade="face"),
    "d-stand": dict(clip="f-lookup", at=1.5, dur=3.2, speed=1.0, view=[(0, 0.48, 0.5, 1.0), (3.2, 0.5, 0.5, 1.1)], grade="wood"),
    "d-ghost": dict(clip="f-curly", at=3.4, dur=2.35, speed=1.0, view=[(0, 0.5, 0.5, 1.0), (1.7, 0.49, 0.5, 1.08), (2.35, 0.485, 0.5, 1.1)], grade="face"),
    "d-kai": dict(clip="r-walk3", at=17.3, dur=1.1, speed=0.85, view=[(0, 0.235, 0.57, 2.15), (0.4, 0.242, 0.57, 2.12), (1.1, 0.3, 0.57, 2.0)], who=dict(kai=(0.4, .32, .146, .50, .271))),
    "d-ava": dict(clip="f-walk4", at=15.6, dur=1.55, speed=0.75, view=[(0, 0.69, 0.62, 2.5), (1.55, 0.715, 0.63, 2.5)], grade="deep", who=dict(ava=(0.0, .375, .146, .575, .331))),
    "d-near": dict(clip="f-lean", at=0.6, dur=2.75, speed=1.0, view=[(0, 0.45, 0.6, 1.25), (2.75, 0.46, 0.59, 1.35)], grade="wood", who=dict(ava=(0.7, .165, .455, .285, .555), leo=(0.7, .655, .235, .95, .45))),
    # ---------------------------------------------------------------- the zone
    "z-late": dict(clip="road-e", at=14.35, dur=1.5, speed=0.85, view=[(0, 0.62, 0.66, 2.3), (1.5, 0.84, 0.68, 2.0)], who=dict(zara=(0.6, .40, .215, .58, .34))),
    "z-back": dict(clip="f-walk4", at=0.0, dur=1.4, speed=1.0, view=[(0, 0.8, 0.66, 1.9), (1.4, 0.86, 0.66, 1.8)], grade="deep", who=dict(zara=(0.4, .66, .235, .90, .40))),
    "z-stare": dict(clip="f-stare", at=1.55, dur=2.5, speed=0.8, view=[(0, 0.304, 0.74, 1.95), (2.5, 0.273, 0.732, 2.5)], grade="deep", who=dict(ava=(1.42, .29, .2, .58, .43))),
    # ---------------------------------------------------------------- the radio
    "o-team": dict(clip="m1", at=2.7, dur=1.9, speed=1.0, view=[(0, 0.4, 0.5, 1.6), (1.9, 0.41, 0.5, 1.75)], grade="face"),
    # ---------------------------------------------------------------- the last five minutes
    "l-maya": dict(clip="m1", at=9.3, dur=1.8, speed=1.0, view=[(0, 0.53, 0.5, 1.0), (1.8, 0.55, 0.5, 1.08)], grade="face"),
    "l-leo": dict(clip="f-stare", at=6.8, dur=1.5, speed=1.0, view=[(0, 0.57, 0.5, 1.0), (1.5, 0.58, 0.48, 1.15)], grade="deep"),
    "l-kai": dict(clip="road-a", at=4.1, dur=1.3, speed=1.0, view=[(0, 0.24, 0.45, 1.6), (1.3, 0.16, 0.5, 1.2)], who=dict(kai=(0.6, .45, .34, .61, .47))),
    "l-got": dict(clip="f-boycu", at=0.0, dur=2.1, speed=1.0, view=[(0, 0.54, 0.5, 1.0), (2.1, 0.55, 0.5, 1.08)], grade="face"),
    "l-down": dict(clip="m3", at=21.6, dur=2.6, speed=1.0, view=[(0, 0.47, 0.5, 1.0), (2.6, 0.47, 0.5, 1.1)], grade="face"),
    "l-chase": dict(clip="road-e", at=13.0, dur=1.5, speed=0.9, view=[(0, 0.62, 0.68, 2.6), (1.5, 0.84, 0.66, 2.2)], who=dict(kai=(0.5, .37, .215, .53, .38))),
    "l-run": dict(clip="road-e", at=14.6, dur=3.9, speed=0.8, view=[(0, 0.42, 0.66, 2.4), (2.2, 0.41, 0.66, 2.0), (3.1, 0.55, 0.64, 1.75), (3.9, 0.74, 0.62, 1.5)], who=dict(maya=(1.3, .36, .19, .53, .32))),
    "l-win": dict(clip="m2", at=13.0, dur=2.9, speed=1.0, view=[(0, 0.57, 0.5, 1.0), (2.9, 0.565, 0.5, 1.12)], grade="face"),
    # ---------------------------------------------------------------- the other modes
    "m-names": dict(clip="r-walk3", at=14.0, dur=3.7, speed=1.0, view=[(0, 0.5, 0.6, 1.2)], soft=5),
    "m-infect": dict(clip="r-walk3", at=0.0, dur=5.6, speed=1.0, view=[(0, 0.5, 0.63, 1.2), (5.6, 0.55, 0.63, 1.2)], who=dict(sam=(0.3, .04, .49, .14, .56), zara=(0.3, .16, .505, .245, .57), leo=(0.3, .41, .49, .48, .56), kai=(0.3, .53, .48, .61, .56), maya=(0.3, .82, .50, .94, .58))),
    "m-suspect": dict(clip="forest-look", at=0.2, dur=3.1, speed=1.0, view=[(0, 0.25, 0.62, 1.5), (3.1, 0.74, 0.62, 1.5)], grade="deep", who=dict(ava=(0.15, .36, .13, .72, .40), sam=(0.9, .56, .02, .93, .29), leo=(1.9, .50, .04, .86, .32), zara=(1.9, .50, .27, 1.0, .60), kai=(2.9, .10, .05, .50, .31), maya=(2.9, .40, .31, 1.0, .65))),
    # ---------------------------------------------------------------- play safe
    "y-help": dict(clip="f-help", at=3.0, dur=1.7, speed=1.0, view=[(0, 0.4, 0.52, 1.25), (1.7, 0.42, 0.52, 1.3)], grade="deep"),
    # ---------------------------------------------------------------- bye
    "b-walk": dict(clip="forest-walk-back", at=11.5, dur=8.7, speed=1.45, view=[(0, 0.56, 0.6, 1.1), (8.7, 0.58, 0.6, 1.2)], grade="deep"),
}

# ---------------------------------------------------------------- the safety chapter's two warnings
SHOTS["y-road"] = dict(clip="tr-g", at=0.25, dur=4.2, speed=1.0, view=[(0, 0.72, 0.5, 1.0), (1.9, 0.56, 0.5, 1.0), (3.3, 0.5, 0.5, 1.0)], grade="plain")
SHOTS["y-land"] = dict(clip="ga-d", at=0.4, dur=2.6, speed=1.0, view=[(0, 0.8, 0.5, 1.0), (2.6, 0.78, 0.5, 1.08)], grade="plain")
SHOTS.update(PHONES)


def longer(shot, dur):
    """The same moment over more time: what was filmed plays slower, and every point in it moves along. A hand holding a phone
    keeps its own speed, so that a tap stays when it was."""
    k = dur / shot["dur"]
    at = lambda q: (q[0] * k, *q[1:])
    new = {**shot, "dur": dur}
    for key in ("view", "phone"):
        if key in shot:
            new[key] = [at(q) for q in shot[key]]
    if "ground" in shot:
        new["ground"] = at(shot["ground"])
    if "who" in shot:
        new["who"] = {p: at(q) if isinstance(q[0], (int, float)) else [at(r) for r in q] for p, q in shot["who"].items()}
    if "clip" in shot and "screen" not in shot:
        v = shot.get("speed", 1.2)
        new["speed"] = v / k if isinstance(v, (int, float)) else [(t * k, x / k) for t, x in v]
    return new


# As long as the narrator takes over them.
LASTS = {
    "in-run": 3.45, "q-group": 7.4, "q-maya": 3.7, "s-join": 2.85, "s-random": 2.1, "s-park": 2.8, "r-kai": 2.5, "p-ava": 3.0,
    "t-chase": 2.4, "t-touch": 3.1, "t-show": 2.35, "t-watch": 4.9, "a-safe": 4.6, "a-seen": 4.7, "d-stand": 3.4, "z-warn": 4.5, "z-live": 3.5,
    "z-two": 3.2, "z-back": 1.9, "z-stare": 2.7, "l-down": 2.95, "m-names": 4.6, "m-infect": 6.2, "b-walk": 9.95,
}
for name, dur in LASTS.items():
    SHOTS[name] = longer(SHOTS[name], dur)
