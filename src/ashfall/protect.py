"""Offline timed privacy masks and content-addressed protected-copy receipts."""
import argparse
import hashlib
from functools import lru_cache
import json
import math
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

POLICY = 'ashfall-protect-v1'
KINDS = ('face', 'phone', 'plate')


def digest(path):
    value = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def run(argv):
    result = subprocess.run(argv, capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError(result.stderr.strip()[-2000:] or 'Media tool failed.')
    return result.stdout


def probe(source):
    source = Path(source).expanduser().resolve(strict=True)
    if not source.is_file():
        raise ValueError('Choose a local video file.')
    data = json.loads(run(['ffprobe', '-v', 'error', '-protocol_whitelist', 'file,pipe',
                          '-show_streams', '-show_format', '-of', 'json', str(source)]))
    video = next((s for s in data['streams'] if s['codec_type'] == 'video'), None)
    if not video:
        raise ValueError('No video stream found.')
    rotation = float(video.get('tags', {}).get('rotate', 0))
    rotations = [float(s.get('rotation', 0)) for s in video.get('side_data_list', [])]
    if rotation % 360 or any(r % 360 for r in rotations):
        raise ValueError('Normalize video rotation before defining privacy boxes.')
    duration = float(video.get('duration') or data['format'].get('duration') or 0)
    width, height = int(video['width']), int(video['height'])
    if not math.isfinite(duration) or duration <= 0 or width < 2 or height < 2:
        raise ValueError('Cannot determine video dimensions and duration.')
    return source, dict(width=width, height=height, duration=duration)


def number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError('Mask coordinates and times must be finite numbers.')
    return value


def normalize(plan, media):
    """Validate explicit hold intervals in coded pixels and source-relative seconds."""
    if not isinstance(plan, dict) or type(plan.get('version')) is not int or plan['version'] != 1:
        raise ValueError('Use privacy sidecar version 1.')
    masks = plan.get('masks')
    if not isinstance(masks, list) or not masks or len(masks) > 2000:
        raise ValueError('Provide between 1 and 2000 explicit privacy masks.')
    clean = []
    for mask in masks:
        if not isinstance(mask, dict):
            raise ValueError('Each mask must be an object.')
        kind = mask['kind']
        if kind not in KINDS:
            raise ValueError('Mask kind must be face, phone or plate.')
        start, end = number(mask['start']), number(mask['end'])
        if not 0 <= start < end <= media['duration'] + .001:
            raise ValueError('Mask interval must be inside the video.')
        box = mask['box']
        if not isinstance(box, list) or len(box) != 4:
            raise ValueError('Each box needs x, y, width and height.')
        x, y, w, h = [number(v) for v in box]
        if x < 0 or y < 0 or w <= 0 or h <= 0 or x + w > media['width'] or y + h > media['height']:
            raise ValueError('Mask box must fit inside the coded video dimensions.')
        # Expand fractional boxes outward, then align outward for chroma sampling.
        left, top = int(x) // 2 * 2, int(y) // 2 * 2
        right = min(media['width'], math.ceil((x + w) / 2) * 2)
        bottom = min(media['height'], math.ceil((y + h) / 2) * 2)
        if right - left < 2 or bottom - top < 2:
            raise ValueError('Mask box must cover at least two pixels per axis.')
        clean.append(dict(kind=kind, start=start, end=end,
                          box=[left, top, right - left, bottom - top]))
    result = dict(version=1, masks=clean)
    if 'provider' in plan:
        provider = plan['provider']
        if not isinstance(provider, dict):
            raise ValueError('Provider provenance must be an object.')
        model_hash = provider.get('model_sha256')
        if model_hash is not None and (not isinstance(model_hash, str) or len(model_hash) != 64 or any(c not in '0123456789abcdef' for c in model_hash)):
            raise ValueError('Invalid provider model digest.')
        result['provider'] = dict(name=str(provider['name']), draft=True, model_sha256=model_hash)
    return result


def read_plan(tracks, media):
    plan = tracks if isinstance(tracks, dict) else json.loads(Path(tracks).read_text())
    return normalize(plan, media)


def generation(source, plan, media):
    """No absolute paths enter the digest or the portable receipt."""
    value = dict(policy=POLICY, source_sha256=digest(source), plan=plan, media=media,
                 ffmpeg=run(['ffmpeg', '-version']).splitlines()[0])
    return dict(value, generation=hashlib.sha256(canonical(value)).hexdigest())


def filtergraph(plan):
    chains = ['[0:v:0]setpts=PTS-STARTPTS,format=yuv444p[v0]']
    for i, mask in enumerate(plan['masks']):
        x, y, w, h = mask['box']
        effect = (f'scale={max(1, w // 16)}:{max(1, h // 16)}:flags=area,'
                  f'scale={w}:{h}:flags=neighbor' if mask['kind'] == 'face'
                  else 'gblur=sigma=' + ('16' if mask['kind'] == 'plate' else '10'))
        chains.extend([f'[v{i}]split=2[base{i}][region{i}]',
                       f'[region{i}]crop={w}:{h}:{x}:{y}:exact=1,{effect}[mask{i}]',
                       f"[base{i}][mask{i}]overlay={x}:{y}:format=yuv444:enable='gte(t,{mask['start']})*lt(t,{mask['end']})'[v{i+1}]"])
    return ';'.join(chains), f'[v{len(plan["masks"])}]'


def receipt_path(output):
    return Path(str(output) + '.protect.json')


def protect(source, tracks, output):
    source, media = probe(source)
    plan = read_plan(tracks, media)
    output = Path(output).expanduser().resolve()
    receipt = receipt_path(output)
    if output.suffix.lower() != '.mp4':
        raise ValueError('Choose a new MP4 output file.')
    if output == source or output.exists() or receipt.exists():
        raise ValueError('Output and receipt must be new files. Originals are never overwritten.')
    expected = generation(source, plan, media)
    graph, label = filtergraph(plan)
    # Stage beside the destination, then publish with exclusive hard links.
    # Neither a render failure nor a concurrent writer can replace an original.
    with TemporaryDirectory(prefix='.ashfall-protect-', dir=output.parent) as folder:
        movie, metadata = Path(folder, 'protected.mp4'), Path(folder, 'receipt.json')
        run(['ffmpeg', '-nostdin', '-v', 'error', '-n', '-protocol_whitelist', 'file,pipe',
             '-noautorotate', '-i', str(source), '-filter_complex_threads', '1',
             '-filter_complex', graph, '-map', label, '-map', '0:a?',
             '-map_metadata', '-1', '-map_chapters', '-1', '-c:v', 'libx264',
             '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
             '-c:a', 'aac', '-af', 'asetpts=PTS-STARTPTS', '-movflags', '+faststart', str(movie)])
        _, rendered = probe(movie)
        if (rendered['width'], rendered['height']) != (media['width'], media['height']):
            raise RuntimeError('Protected dimensions changed unexpectedly.')
        if abs(rendered['duration'] - media['duration']) > .2:
            raise RuntimeError('Protected duration changed unexpectedly.')
        if digest(source) != expected['source_sha256']:
            raise RuntimeError('Source changed during protection. No copy published.')
        data = dict(expected, output_sha256=digest(movie))
        metadata.write_bytes(canonical(data) + b'\n')
        os.link(movie, output)
        os.link(metadata, receipt)
    return dict(output=str(output), receipt=str(receipt), generation=data['generation'])


def verify_protected(source, tracks, output):
    """Raise on missing or stale copies. Callers must never catch and use raw video."""
    source, media = probe(source)
    plan = read_plan(tracks, media)
    expected = generation(source, plan, media)
    output = Path(output).expanduser().resolve(strict=True)
    if output == source:
        raise ValueError('An original is not a protected copy.')
    data = json.loads(receipt_path(output).read_text())
    for key, value in expected.items():
        if data.get(key) != value:
            raise ValueError('Protected copy is stale. Render a new copy before use.')
    if data.get('output_sha256') != digest(output):
        raise ValueError('Protected output changed. Render a new copy before use.')
    return dict(output=str(output), generation=expected['generation'], current=True)


def bind(work, source, tracks, output):
    """Prepare only verified pixels. Keep external paths out of the public shot row."""
    from .field_import import ingest
    paths = [str(Path(p).expanduser().resolve(strict=True)) for p in (source, tracks, output)]
    check = verify_protected(*paths)
    binding = dict(paths=paths, generation=check['generation'])
    return ingest(work, Path(paths[2]), protection=binding)


def signature(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError('Protected media is offline.')
    stat = path.stat()
    return (stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns)


@lru_cache(maxsize=256)
def checked(paths, generation_id, files, stamps):
    # Browser range requests reuse this only while every file identity is unchanged.
    return (verify_protected(*paths)['generation'] == generation_id and
            all(digest(path) == expected for path, expected in files))


def available(work, shot):
    if not shot.get('protected'):
        return True
    try:
        entry = work.source('protections', shot['id'])
        paths = tuple(Path(p) for p in entry['paths'])
        files = tuple((work.root / 'media' / (shot['id'] + suffix), checksum)
                      for suffix, checksum in entry['files'].items())
        stamps = tuple(signature(p) for p in (*paths, receipt_path(paths[2]), *(p for p, _ in files)))
        return bool(files) and checked(paths, entry['generation'], files, stamps)
    except (OSError, ValueError, TypeError, IndexError, KeyError, RuntimeError):
        return False


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise ValueError(message)


def dispatch(argv):
    parser = Parser(prog='ashfall protect')
    parser.add_argument('--source', required=True)
    parser.add_argument('--tracks')
    parser.add_argument('--output', required=True)
    parser.add_argument('--verify', action='store_true')
    parser.add_argument('--workspace', help='Import this protected copy with live verification')
    parser.add_argument('--provider', help='Explicit trusted local module and callable')
    parser.add_argument('--model', help='User-supplied local provider model')
    try:
        if not argv or argv[0] != 'protect':
            raise ValueError('Expected the protect command.')
        args = parser.parse_args(argv[1:])
        if bool(args.tracks) == bool(args.provider) or args.verify and not args.tracks:
            raise ValueError('Choose tracks or a provider. Verification requires saved tracks.')
        if args.provider:
            from .protect_providers import detect
            plan = detect(args.provider, args.source, args.model)
            destination = Path(args.output)
            # Provider results stay editable and can be used for later verification.
            tracks = Path(str(destination) + '.tracks.json')
            with tracks.open('x') as stream:
                json.dump(plan, stream, indent=2, allow_nan=False)
            args.tracks = tracks
        operation = verify_protected if args.verify else protect
        result = operation(args.source, args.tracks, args.output)
        if args.workspace:
            from .field_store import Workspace
            result['shot'] = bind(Workspace(args.workspace), args.source, args.tracks, args.output)['id']
        print(json.dumps(dict(ok=True, command='protect', **result)))
        return 0
    except (ValueError, OSError, RuntimeError, KeyError, TypeError, ImportError) as error:
        print(json.dumps(dict(ok=False, command='protect', error=dict(code='protection_failed', message=str(error)))))
        return 1
