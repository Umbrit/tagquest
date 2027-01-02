"""Downloads the clips in clips.json, and makes a small copy and a contact sheet of each to choose from (in DIR/small).

    python3 fetch.py --out DIR [--only underpass-a,road-b] [--part 1/4]
"""
import argparse
import json
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
SIZES = ["uhd_2732_1440_25fps", "uhd_2560_1440_25fps", "uhd_1440_2732_25fps", "uhd_1440_2560_25fps", "hd_1920_1080_25fps", "hd_1080_1920_25fps", "uhd_2560_1440_24fps", "uhd_2560_1440_30fps", "hd_1920_1080_30fps"]


def get(clip, out):
    path = os.path.join(out, f"{clip['id']}.mp4")
    small = os.path.join(out, "small")
    os.makedirs(small, exist_ok=True)
    n = clip["pexels"]
    urls = [clip["url"]] if clip.get("url") else [f"https://videos.pexels.com/video-files/{n}/{n}-{s}.mp4" for s in SIZES]
    u = "kept from before"
    if not (os.path.exists(path) and os.path.getsize(path) > 50_000):
        for u in urls:
            r = subprocess.run(["curl", "-sS", "-L", "--fail", "--retry", "2", "--max-time", "240", "-o", path, u], capture_output=True, text=True)
            if r.returncode == 0 and os.path.getsize(path) > 50_000:
                break
        else:
            return f"{clip['id']}: not downloaded ({r.stderr.strip()[:120]})"
    d = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,avg_frame_rate:format=duration", "-of", "json", path], capture_output=True, text=True).stdout)
    w, h, dur = d["streams"][0]["width"], d["streams"][0]["height"], float(d["format"]["duration"])
    tall = h > w
    grid = "8x2" if tall else "4x4"
    scale = "scale=-2:420" if tall else "scale=-2:270"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path, "-vf", f"fps=16/{dur:.3f},{scale},tile={grid}", "-frames:v", "1", "-q:v", "4", os.path.join(small, f"{clip['id']}.jpg")])
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path, "-an", "-vf", "fps=12.5,scale=-2:360" if not tall else "fps=12.5,scale=-2:640", "-c:v", "libx264", "-preset", "medium", "-crf", "30", os.path.join(small, f"{clip['id']}.mp4")])
    return f"{clip['id']}: {w}x{h} {dur:.1f} s {os.path.getsize(path) / 1e6:.0f} MB {u.rsplit('/', 1)[-1]}"


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--clips", default=os.path.join(HERE, "clips.json"), help="another list, such as ../howto-video/clips.json")
    ap.add_argument("--only")
    ap.add_argument("--part", default="1/1", help="2/4: the second quarter of the list, to share it between machines")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    clips = [c for c in json.load(open(a.clips))["clips"] if not a.only or c["id"] in a.only.split(",")]
    part, parts = map(int, a.part.split("/"))
    clips = clips[part - 1 :: parts]
    with ThreadPoolExecutor(4) as ex:
        lines = []
        for line in ex.map(lambda c: get(c, a.out), clips):
            print(line, flush=True)
            lines.append(line)
    open(os.path.join(a.out, "small", "clips.txt"), "w").write("\n".join(lines) + "\n")
