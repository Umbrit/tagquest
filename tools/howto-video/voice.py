"""The voice-over: script.mjs -> one WAV per chapter, and timing.json with when every word and cue is said.

    python3 voice.py --models DIR --out DIR [--voice bf_emma:0.7+af_heart:0.3] [--speed 1.0]

DIR holds what README.md lists: kokoro.onnx (with the durations as a second output), vocab.json, voices/*.bin and
misaki/. The word times come from the voice model itself, so captions and pictures land exactly on the words.
"""
import argparse, json, os, re, subprocess, wave
import numpy as np
import onnxruntime as ort

HERE = os.path.dirname(os.path.abspath(__file__))
SR = 24000
STEP = 600 / SR  # one step of the model's durations, in seconds
LEAD, TAIL, GAP = 0.55, 0.55, 0.42  # quiet before a chapter's first word, after its last, and between lines

ap = argparse.ArgumentParser()
ap.add_argument('--models', required=True)
ap.add_argument('--out', required=True)
ap.add_argument('--voice', default='bf_emma:0.7+af_heart:0.3')
ap.add_argument('--speed', type=float, default=1.0)
ap.add_argument('--only', help='comma-separated chapter ids')
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)

chapters = json.loads(subprocess.run(['node', '--input-type=module', '-e', f"import {{ CHAPTERS }} from {json.dumps('file://' + HERE + '/script.mjs')}; console.log(JSON.stringify(CHAPTERS))"], capture_output=True, text=True, check=True).stdout)
vocab = json.load(open(f'{a.models}/vocab.json'))
opts = ort.SessionOptions()
opts.intra_op_num_threads = os.cpu_count() or 4
model = ort.InferenceSession(f'{a.models}/kokoro.onnx', opts, providers=['CPUExecutionProvider'])
style = None
for part in a.voice.split('+'):
    name, _, w = part.partition(':')
    v = np.fromfile(f'{a.models}/voices/{name}.bin', dtype=np.float32).reshape(-1, 256) * float(w or 1)
    style = v if style is None else style + v


def parse(line):
    """'[[cue]]Take {thirty|30} seconds.' -> spoken words, shown words (index of the spoken word each one starts at), cues."""
    spoken, shown, cues = [], [], {}
    for tok in re.findall(r'\[\[\w+\]\]|\{[^}]*\}[^\s\[]*|[^\s\[{]+(?:\{[^}]*\}[^\s\[]*)?', line):
        m = re.fullmatch(r'\[\[(\w+)\]\]', tok)
        if m:
            cues[m[1]] = len(spoken)
            continue
        m = re.fullmatch(r'\{([^|}]*)\|([^}]*)\}(\S*)', tok)
        say, show = (m[1] + m[3], m[2] + m[3]) if m else (tok, tok)
        shown.append((show, len(spoken)))
        spoken += say.split()
    return spoken, shown, cues


def speak(ph):
    """Phonemes -> audio, and the start and end of each space-separated word."""
    chars = [c for c in ph if c in vocab]
    lost = [c for c in ph if c not in vocab]
    assert not lost, f'the voice has no sound for {lost} in {ph}'
    assert len(chars) <= 508, f'line too long for one breath ({len(chars)} sounds)'
    ids = np.array([[0, *(vocab[c] for c in chars), 0]], dtype=np.int64)
    wav, dur = model.run(None, {'input_ids': ids, 'style': style[len(chars)][None].astype(np.float32), 'speed': np.array([a.speed], dtype=np.float32)})
    wav, dur = np.asarray(wav, np.float32).reshape(-1), np.asarray(dur).reshape(-1)
    assert np.isfinite(wav).all(), 'the voice broke up'
    t = np.concatenate([[0], np.cumsum(dur)]) * STEP
    words, start = [], None
    for i, c in enumerate(chars):
        if c == ' ':
            if start is not None:
                words.append((start, t[i + 1]))
            start = None
        elif start is None:
            start = t[i + 1]
    if start is not None:
        words.append((start, t[len(chars) + 1]))
    return wav, words


jobs = [(c, l if isinstance(l, dict) else {'text': l}) for c in chapters for l in c['lines']]
texts = [{'text': ' '.join(parse(l['text'])[0])} for _, l in jobs]
phon = json.loads(subprocess.run(['node', f'{HERE}/g2p.mjs', f'{a.models}/misaki'], input=json.dumps(texts), capture_output=True, text=True, check=True).stdout)

only = set(a.only.split(',')) if a.only else None
timing = json.load(open(f'{a.out}/timing.json')) if only and os.path.exists(f'{a.out}/timing.json') else {'chapters': []}
done = {c['id']: c for c in timing['chapters']}
by_chapter = {}
for (c, l), p in zip(jobs, phon):
    by_chapter.setdefault(c['id'], []).append((l, p['ph']))

out = []
for c in chapters:
    if only and c['id'] not in only:
        out.append(done[c['id']])
        continue
    pos = c.get('lead', LEAD)
    parts, words, cues, lines = [np.zeros(int(pos * SR), np.float32)], [], {}, []
    for l, ph in by_chapter[c['id']]:
        spoken, shown, marks = parse(l['text'])
        wav, times = speak(ph)
        assert len(times) == len(spoken), f"{c['id']}: {len(spoken)} words but {len(times)} sounds\n  {' '.join(spoken)}\n  {ph}"
        # Trim the silence the model leaves around a line; the gaps are ours.
        cut0 = max(0.0, times[0][0] - 0.1)
        cut1 = min(len(wav) / SR, times[-1][1] + 0.16)
        clip = wav[int(cut0 * SR):int(cut1 * SR)].copy()
        fade = int(0.012 * SR)
        clip[:fade] *= np.linspace(0, 1, fade)
        clip[-4 * fade:] *= np.linspace(1, 0, 4 * fade)
        at = lambda t: round(pos + t - cut0, 3)
        for k, (show, i) in enumerate(shown):
            j = (shown[k + 1][1] if k + 1 < len(shown) else len(spoken)) - 1
            words.append({'w': show, 't0': at(times[i][0]), 't1': at(times[j][1])})
        for name, i in marks.items():
            cues[name] = at(times[i][0]) if i < len(times) else at(times[-1][1])
        lines.append(len(words))
        gap = np.zeros(int(l.get('gap', GAP) * SR), np.float32)
        parts += [clip, gap]
        pos += (len(clip) + len(gap)) / SR
    parts[-1] = np.zeros(int(c.get('tail', TAIL) * SR), np.float32)
    pcm = np.concatenate(parts)
    pcm = np.clip(pcm * 0.9 / max(0.9, float(np.abs(pcm).max())), -1, 1)
    with wave.open(f"{a.out}/{c['id']}.wav", 'wb') as f:
        f.setnchannels(1), f.setsampwidth(2), f.setframerate(SR)
        f.writeframes((pcm * 32767).astype('<i2').tobytes())
    out.append({'id': c['id'], 'title': c['title'], 'dur': round(len(pcm) / SR, 3), 'words': words, 'lines': lines, 'cues': cues})
    print(f"{c['id']:8s} {out[-1]['dur']:6.1f} s  {len(words)} words")

json.dump({'voice': a.voice, 'speed': a.speed, 'chapters': out}, open(f'{a.out}/timing.json', 'w'), indent=1)
print(f"total {sum(c['dur'] for c in out):.1f} s")
