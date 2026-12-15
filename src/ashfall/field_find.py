"""Retrieve moments by their pictures. The server needs only the standard library."""
from contextlib import closing
import json
import math
from pathlib import Path
import sqlite3
import subprocess
import sys
import threading

if not __package__:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    __package__ = 'ashfall'

from .paths import background
from . import field_vision as vision

# Serialize model use, including when a second browser tab is open.
WORKER = threading.Lock()


def search(indexes, queries=None, seed=None, scope=None, limit=24, coverage=False, holds=None):
    if not vision.installed():
        raise ValueError('Set up picture search in Settings first.')
    if seed is not None:
        def anchor(point):
            if (not isinstance(point, dict) or not isinstance(point.get('source'), str)
                    or type(point.get('at')) not in (int, float) or not math.isfinite(point['at'])):
                raise ValueError('Choose a frame in the library.')
            return {'source': point['source'], 'at': point['at']}
        first = anchor(seed)
        others = seed.get('others', [])
        if not isinstance(others, list) or len(others) > 5:
            raise ValueError('Choose up to six reference pictures.')
        seed = dict(first, others=[anchor(p) for p in others], across=seed.get('across') is True)
        queries = []
    elif (not isinstance(queries, list) or not 1 <= len(queries) <= 48 or
          any(not isinstance(q, str) or not 0 < len(q.strip()) <= 500 for q in queries)):
        raise ValueError('Describe the picture in a few words.')
    if holds is not None:
        if (not isinstance(holds, list) or len(holds) != len(queries) or
                any(type(n) not in (int, float) or not 0 <= n <= 24 for n in holds)):
            raise ValueError('Check the shot lengths.')
    if scope is not None:
        if not isinstance(scope, list) or not all(isinstance(s, str) for s in scope):
            raise ValueError('Choose footage from the library.')
        scope = set(scope)
    allowed = {str(folder): {k: v for k, v in keys.items() if scope is None or k in scope}
               for folder, keys in indexes.items() if vision.database(folder).is_file()}
    if not any(allowed.values()):
        raise ValueError('No pictures indexed here yet. See Settings to add footage.')
    with WORKER:
        result = subprocess.run([*background(), str(vision.environment()), str(Path(__file__).resolve())],
                                input=json.dumps(dict(indexes=allowed, queries=queries, seed=seed, limit=limit, coverage=coverage, holds=holds)),
                                text=True, capture_output=True, timeout=90)
    if result.returncode:
        raise ValueError('Could not search the pictures. Check the local model and index in Settings.')
    data = json.loads(result.stdout)
    if 'error' in data:
        raise ValueError(data['error'])
    return data


def vectors(indexes):
    import numpy as np
    frames, blocks = [], []
    for folder, allowed in indexes.items():
        if not allowed:
            continue
        with closing(sqlite3.connect(vision.database(folder).as_uri() + '?mode=ro', uri=True)) as db:
            for key, stamp, times, block in db.execute('SELECT * FROM pictures ORDER BY source'):
                if allowed.get(key) != stamp:
                    continue
                frames.extend((key, *row) for row in json.loads(times))
                blocks.append(np.frombuffer(block, dtype='<f2').reshape(-1, 512))
    return frames, np.vstack(blocks).astype('f') if blocks else None


# Check the entire hold. A single moving close-up can be a procedure, a title
# or an accidental crop even when one frame reads like a portrait.
DISTRACTIONS = [
    "a medical procedure with instruments, surgery, a wound or injury",
    "an extreme macro close-up of an eye, skin or a body part",
    "an empty patch of ground, a blurry wall or an empty screen",
    "a screenshot with captions, large letters or a watermark",
]


def sustained(frames, matrix, scores, span, distractions):
    import numpy as np
    # Normalize each distractor separately. Absolute CLIP cosines differ by token.
    z = (distractions - distractions.mean(axis=1, keepdims=True)) / np.maximum(
        .01, distractions.std(axis=1, keepdims=True))
    adjusted = scores - np.maximum(0, z.max(axis=0) - 1.25) * .026
    result = np.full_like(scores, -1)
    by_source = {}
    for i, (source, *_rest) in enumerate(frames):
        by_source.setdefault(source, []).append(i)
    # Start with the strongest frames. Looking ahead in time is only useful where
    # we already have a plausible subject, and keeps long archives responsive.
    for i in np.argsort(-adjusted)[:450]:
        key, at, *_ = frames[i]
        indices = by_source[key]
        first, last = frames[indices[0]][1], frames[indices[-1]][1]
        if last - first < span * .65:
            continue
        start = max(0, min(last - span, at - span * .4))
        window = [j for j in indices if start <= frames[j][1] <= start + span]
        if len(window) < 2:
            continue
        shots = matrix[window]
        similarity = np.sum(shots[:-1] * shots[1:], axis=1).mean()
        # Reward continuity, but avoid a frozen slide or a dissolve between stills.
        motion = .02 if similarity > .99 else max(0, .83 - similarity) * .07
        values = adjusted[window]
        sparse = max(0, 1 - len(window) * 3 / span) * .02
        result[i] = .25 * adjusted[i] + .55 * values.mean() + .2 * values.min() - motion - sparse
    return result



def rank(frames, matrix, queries, seed=None, limit=24, coverage=False, holds=None):
    import numpy as np
    if not frames:
        raise ValueError('No matching footage in the picture index.')
    if seed:
        references = [seed, *seed.get('others', [])]
        origins = {p['source'] for p in references}
        anchors = []
        for point in references:
            eligible = [i for i, row in enumerate(frames) if row[0] == point['source']]
            if not eligible:
                continue
            i = min(eligible, key=lambda i: abs(frames[i][1] - point['at']))
            if i not in anchors:
                anchors.append(i)
        if not anchors:
            raise ValueError('Those shots have not been indexed yet.')
        prompts = matrix[anchors]
    else:
        prompts = vision.text_vectors(queries + (DISTRACTIONS if holds and any(holds) else []))
    scores = prompts @ matrix.T
    # Keep dark scenes, but demote fades, flat colours and very soft frames.
    penalty = np.array([.08 if light < .04 or light > .97 or detail < .006 else
                        max(0, .035 - detail) * .4 for _, _, light, detail in frames])
    across = seed and seed.get('across')
    if across:
        # A match across several views is stronger than a shared background
        # in a single frame. Reward passages that also last into the next sample.
        consensus = .45 * scores.max(axis=0) + .55 * scores.mean(axis=0)
        neighbours = consensus.copy()
        for i, (source, at, *_) in enumerate(frames):
            adjacent = [consensus[j] for j in (i-1, i+1) if 0 <= j < len(frames)
                        and frames[j][0] == source and abs(frames[j][1] - at) <= 3]
            if adjacent:
                neighbours[i] = max(adjacent)
        scores = (.7 * consensus + .3 * neighbours)[None, :]
    if coverage:
        # Compare the role of each frame relative to this pool of footage.
        # Common subject words can otherwise make one picture win every beat.
        contrast = scores - scores.mean(axis=0, keepdims=True) * .65
        z = (contrast - contrast.mean(axis=1, keepdims=True)) / np.maximum(
            .008, contrast.std(axis=1, keepdims=True))
        z -= penalty * 40
        # Keep a spread through time as well as the strongest examples of each role.
        indices = set(range(0, len(frames), max(1, math.ceil(len(frames) / 600))))
        for row in z:
            indices.update(np.argsort(-row, kind='stable')[:32])
        return [[dict(source=frames[j][0], at=frames[j][1],
                      roles=[round(float(v), 3) for v in z[:, j]])
                 for j in sorted(indices) if penalty[j] < .08]]
    groups = []
    for n, values in enumerate(scores[:1 if seed else len(queries)]):
        if holds and holds[n] >= 5:
            values = sustained(frames, matrix, values, holds[n], scores[len(queries):])
        seen, hits = {}, []
        for idx in np.argsort(penalty - values, kind='stable'):
            source, at, *_ = frames[idx]
            if across and (source in origins or source in seen):
                continue
            if seed and seed['source'] == source and abs(at - seed['at']) < 15:
                continue
            used = seen.setdefault(source, [])
            if len(used) >= max(3, limit // 6) or any(abs(at - t) < 6 for t in used):
                continue
            if values[idx] < (.5 if seed else .17):
                continue
            # Near-identical frames from adjacent files rarely offer another edit.
            if any(matrix[idx] @ matrix[j] > .974 for j in hits):
                continue
            hits.append(int(idx))
            used.append(at)
            if len(hits) >= limit:
                break
        groups.append([dict(source=frames[j][0], at=frames[j][1], score=round(float(values[j]), 4)) for j in hits])
    return groups


if __name__ == '__main__':
    params = json.load(sys.stdin)
    try:
        rows, matrix = vectors(params.pop('indexes'))
        print(json.dumps({'groups': rank(rows, matrix, **params), 'count': len(rows)}))
    except ValueError as exc:
        print(json.dumps({'error': str(exc)}))
