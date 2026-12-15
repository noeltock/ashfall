"""Optional on-device visual search. Only the worker needs the vision dependencies."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import time
from contextlib import closing

if not __package__:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    __package__ = 'ashfall'

from .paths import background
from .paths import TOOLS, interpreter
MODEL = TOOLS / 'clip'
REVISION = '6b7c523703ae26e39be4b03774966f8571c7f523'
FILES = {
    'tokenizer.json': 'f7f3b7af117d467b58374797691a6438d3e6b9e9cef800dfd5dced7f697a90cd',
    'onnx/vision_model_quantized.onnx': '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299',
    'onnx/text_model_quantized.onnx': '73baab855d406190da9faa498cfedf65f15cf309f4cc7385b7b032e6d08e5c3a',
}
VERSION = 'clip32-v1'
FRAMING_VERSION = 3


def install():
    """The only network operation. Pin the model, verify it, never replace a user's file."""
    import urllib.request
    MODEL.mkdir(exist_ok=True, parents=True)
    for name, expected in FILES.items():
        path = MODEL / Path(name).name
        if not path.exists():
            url = f'https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/{REVISION}/{name}'
            print('Downloading', path.name, flush=True)
            with urllib.request.urlopen(url, timeout=120) as response:
                data = response.read()
            if hashlib.sha256(data).hexdigest() != expected:
                raise ValueError(f'Unexpected model checksum for {name}')
            with path.open('xb') as f:
                f.write(data)
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise ValueError(f'Unexpected model checksum for {path}. Move it aside before retrying.')
    print('Verified the local image and text encoders.')


def encoder(kind):
    import onnxruntime as ort
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.inter_op_num_threads = 1
    opts.enable_cpu_mem_arena = False
    return ort.InferenceSession(str(MODEL / f'{kind}_model_quantized.onnx'),
                                sess_options=opts, providers=['CPUExecutionProvider'])


def normalized(vectors):
    import numpy as np
    return vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-9)


def text_vectors(queries):
    import numpy as np
    from tokenizers import Tokenizer
    tokenizer = Tokenizer.from_file(str(MODEL / 'tokenizer.json'))
    tokenizer.enable_truncation(max_length=77)
    tokenizer.enable_padding(pad_id=49407, pad_token='<|endoftext|>')
    model = encoder('text')
    out = []
    for i in range(0, len(queries), 16):
        ids = [x.ids for x in tokenizer.encode_batch(queries[i:i+16])]
        out.extend(model.run(['text_embeds'], {'input_ids': np.asarray(ids, dtype=np.int64)})[0])
    return normalized(np.asarray(out))


def frames(source):
    """Decode only prepared video or stills supplied by the host's protected frame resolver."""
    import numpy as np
    from PIL import Image, ImageOps
    if 'stills' in source:
        for t, path in source['stills']:
            with Image.open(path) as image:
                yield t, np.asarray(ImageOps.fit(image.convert('RGB'), (224, 224), Image.Resampling.BICUBIC))
        return
    duration = source['duration']
    step = max(min(duration, 2), duration / 144)
    cmd = ['ffmpeg', '-nostdin', '-v', 'error', '-threads', '2', '-i', source['path'],
           '-an', '-vf', f'fps=1/{step:.6f}:round=near:eof_action=pass,scale=224:224:force_original_aspect_ratio=increase:flags=bicubic,crop=224:224',
           '-pix_fmt', 'rgb24', '-threads', '1', '-f', 'rawvideo', '-']
    size = 224 * 224 * 3
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as proc:
        i = 0
        while raw := proc.stdout.read(size):
            if len(raw) != size:
                raise ValueError('Incomplete frame')
            at = min((i + .5) * step, max(0, duration - .05))
            yield round(at, 3), np.frombuffer(raw, dtype=np.uint8).reshape(224, 224, 3)
            i += 1
        if proc.wait():
            raise ValueError('Could not decode the prepared recording')


def encode(source):
    import numpy as np
    model = encoder('vision')
    mean = np.array([.48145466, .4578275, .40821073], dtype=np.float32)
    scale = np.array([.26862954, .26130258, .27577711], dtype=np.float32)
    rows, vectors, batch = [], [], []

    def flush():
        x = np.ascontiguousarray(np.stack(batch).transpose(0, 3, 1, 2))
        vectors.extend(model.run(['image_embeds'], {'pixel_values': x})[0])
        batch.clear()

    for at, rgb in frames(source):
        pixels = rgb.astype(np.float32) / 255
        y = pixels.mean(axis=2)
        detail = np.abs(np.diff(y, axis=1)).mean() + np.abs(np.diff(y, axis=0)).mean()
        rows.append([at, round(float(y.mean()), 3), round(float(detail), 4)])
        batch.append((pixels - mean) / scale)
        if len(batch) == 4:
            flush()
    if batch:
        flush()
    if not rows:
        raise ValueError('No pictures found')
    return rows, normalized(np.asarray(vectors)).astype('<f2').tobytes()


def database(folder):
    return Path(folder) / 'visual.sqlite3'


def index_one(source, folder):
    rows, vectors = encode(source)
    with closing(sqlite3.connect(database(folder), timeout=10)) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS pictures (source TEXT PRIMARY KEY, stamp TEXT, frames TEXT, vectors BLOB)')
        db.execute('INSERT OR REPLACE INTO pictures VALUES (?,?,?,?)',
                   (source['source'], source['stamp'], json.dumps(rows), vectors))
    print(len(rows))



def environment():
    return interpreter(TOOLS / 'venv')


def installed():
    return environment().is_file() and all((MODEL / Path(name).name).is_file() for name in FILES)


def stamp(path):
    info = Path(path).stat()
    return f'{VERSION}:{info.st_size}:{info.st_mtime_ns}'


def known(folder):
    if not database(folder).is_file():
        return {}
    with closing(sqlite3.connect(database(folder))) as db:
        return dict(db.execute('SELECT source,stamp FROM pictures'))


def framing(row):
    """Look at the uncropped frame. Embedded players and caption strips can
    disappear completely in the square used by the image encoder."""
    import io
    import numpy as np
    from PIL import Image
    aspect = None
    bars = captions = 0
    for fraction in (.04, .45, .81):
        result = subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-ss',
                                 str(row['duration'] * fraction), '-threads', '1', '-i', row['path'],
                                 '-frames:v', '1', '-vf', 'scale=320:320:force_original_aspect_ratio=decrease',
                                 '-pix_fmt', 'gray', '-f', 'image2pipe', '-c:v', 'png', '-threads', '1', '-'],
                                capture_output=True, timeout=20)
        if not result.stdout:
            continue
        im = np.asarray(Image.open(io.BytesIO(result.stdout)))
        h, w = im.shape
        aspect = round(w / h, 3)
        # Ignore ordinary night scenes. Look for solid borders on opposite edges.
        edge = max(1, int(w * .055))
        top = max(1, int(h * .10))
        if im.mean() > 32 and (
                max(im[:, :edge].mean(), im[:, -edge:].mean()) < 18 or
                max(im[:top].mean(), im[-top:].mean()) < 8):
            bars += 1
        # A strip of black spanning the centre with many light/dark transitions
        # inside is often text already baked into a social edit.
        centre = im[int(h * .04):int(h * .95), int(w * .17):int(w * .83)]
        dark = (centre < 15).mean(axis=1)
        transitions = np.count_nonzero(np.diff(centre > 120, axis=1), axis=1)
        edges = np.flatnonzero(dark > .84)
        if any(np.any(transitions[a+1:b] >= 12) for a, b in zip(edges, edges[1:])
               if 3 <= b - a <= h * .12):
            captions += 1
    return dict(aspect=aspect, bars=bars >= 2, captions=bool(captions), revision=FRAMING_VERSION)


def properties(folder):
    if not database(folder).is_file():
        return {}
    with closing(sqlite3.connect(database(folder))) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='framing'").fetchone():
            return {}
        return {key: json.loads(data) for key, data in db.execute(
            'SELECT source, data FROM framing JOIN pictures USING (source, stamp)')}


def measure(row, folder):
    from .field_motion import measure_shot
    data = {**framing(row), **measure_shot(row)}
    with closing(sqlite3.connect(database(folder))) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS framing (source TEXT PRIMARY KEY, stamp TEXT, data TEXT)')
        db.execute('INSERT OR REPLACE INTO framing VALUES (?,?,?)',
                   (row['source'], row['stamp'], json.dumps(data)))



def index_sources(sources, folder):
    if not installed():
        raise ValueError('Install the optional visual search tools first.')
    folder = Path(folder)
    folder.mkdir(exist_ok=True, parents=True)
    previous = known(folder)
    measured = properties(folder)
    started = time.monotonic()
    changed = failed = skipped = count = 0
    for row in sources:
        key = row['source']
        cached = previous.get(key) == row['stamp']
        if cached and ('path' not in row or measured.get(key, {}).get('revision') == FRAMING_VERSION):
            skipped += 1
            continue
        try:
            result = subprocess.run([*background(), str(environment()), str(Path(__file__).resolve()),
                                     '--measure' if cached else '--encode', str(folder)], input=json.dumps(row), capture_output=True, text=True,
                                    timeout=600)
            if result.returncode:
                raise ValueError(result.stderr.strip()[-400:])
            if cached:
                skipped += 1
                continue
            size = int(result.stdout)
            changed += 1
            count += size
            print(f'{changed} · {key} · {size} frames · {count} total · {time.monotonic()-started:.1f}s', flush=True)
        except (ValueError, subprocess.TimeoutExpired) as exc:
            failed += 1
            print(f'Could not index {key} · {exc}', file=sys.stderr, flush=True)
    print(f'Indexed {changed}, reused {skipped}, failed {failed}.', flush=True)
    return failed


def imported(work):
    from .protect import available
    for shot in work.sources('shots'):
        if shot['kind'] == 'Audio' or not available(work, shot):
            continue
        path = work.root / 'media' / (shot['id'] + '.mp4')
        if path.is_file() and not path.is_symlink():
            yield {'source': shot['id'], 'path': str(path), 'duration': shot['duration'], 'stamp': stamp(path)}



def worker():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--install', action='store_true', help='Fetch the pinned CLIP model only')
    parser.add_argument('--workspace', type=Path, help='Add visual search to imported media')
    parser.add_argument('--encode', type=Path, help=argparse.SUPPRESS)
    parser.add_argument('--measure', type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.install:
        install()
    elif args.workspace:
        from .field_store import Workspace
        if not (args.workspace / 'studio.sqlite3').is_file():
            parser.error('Choose an existing workspace.')
        work = Workspace(args.workspace)
        sys.exit(int(bool(index_sources(imported(work), work.root))))
    elif args.encode:
        row = json.load(sys.stdin)
        index_one(row, args.encode)
        if 'path' in row:
            measure(row, args.encode)
    elif args.measure:
        measure(json.load(sys.stdin), args.measure)
    else:
        parser.print_help()


if __name__ == '__main__':
    worker()
