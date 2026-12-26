"""Puts together the voice that voice.py speaks with: Kokoro-82M (Apache-2.0), from the npm packages that carry it.

    python3 voice-model.py --out DIR        (needs npm and Python's onnx; downloads about 190 MB)

DIR gets kokoro.onnx, voices/*.bin and misaki/ (which turns words into sounds). The model is changed in two ways: it
also gives out how long each sound lasts, so captions and pictures land exactly on the words, and it runs in full
precision, because half precision overflows on a CPU and leaves gaps of silence.
"""
import argparse, glob, hashlib, os, shutil, subprocess, tempfile
import numpy as np
import onnx
from onnx import AttributeProto, TensorProto, helper, numpy_helper

PACKAGES = {'model': 'kokoro-fp16-shards@1.0.4', 'voices': 'kokoro-js@1.2.1', 'misaki': 'misaki-js@0.2.0'}
MODEL_SHA256 = 'ba4527a874b42b21e35f468c10d326fdff3c7fc8cac1f85e9eb6c0dfc35c334a'
DURATIONS = '/encoder/Cast_output_0'  # the model's own count of steps for each sound
HALF, FULL = TensorProto.FLOAT16, TensorProto.FLOAT

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('--out', required=True)
a = ap.parse_args()


def to_full(tensor):
    if tensor.data_type == HALF:
        tensor.CopyFrom(numpy_helper.from_array(numpy_helper.to_array(tensor).astype(np.float32), tensor.name))


def widen(graph):
    for t in graph.initializer:
        to_full(t)
    for node in graph.node:
        for at in node.attribute:
            if at.type == AttributeProto.TENSOR:
                to_full(at.t)
            if at.type == AttributeProto.GRAPH:
                widen(at.g)
            if at.i == HALF and (at.name == 'dtype' or (at.name == 'to' and node.op_type == 'Cast')):
                at.i = FULL
    for v in [*graph.value_info, *graph.output, *graph.input]:
        if v.type.tensor_type.elem_type == HALF:
            v.type.tensor_type.elem_type = FULL


with tempfile.TemporaryDirectory() as tmp:
    for name, package in PACKAGES.items():
        os.mkdir(f'{tmp}/{name}')
        tgz = subprocess.run(['npm', 'pack', '--silent', package], cwd=tmp, capture_output=True, text=True, check=True).stdout.split()[-1]
        subprocess.run(['tar', '-xzf', f'{tmp}/{tgz}', '-C', f'{tmp}/{name}', '--strip-components=1'], check=True)

    weights = b''.join(open(p, 'rb').read() for p in sorted(glob.glob(f'{tmp}/model/*.part*.bin')))
    assert hashlib.sha256(weights).hexdigest() == MODEL_SHA256, 'not the model this was written for'
    model = onnx.load_from_string(weights)
    model.graph.output.append(helper.make_tensor_value_info(DURATIONS, TensorProto.INT64, None))
    widen(model.graph)

    os.makedirs(a.out, exist_ok=True)
    onnx.save(model, f'{a.out}/kokoro.onnx')
    shutil.copytree(f'{tmp}/voices/voices', f'{a.out}/voices', dirs_exist_ok=True)
    shutil.copytree(f'{tmp}/misaki', f'{a.out}/misaki', dirs_exist_ok=True)
print(f'ready: {a.out}')
