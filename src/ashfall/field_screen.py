"""Check the encoded file, including its actual audio mix. No sidecar writes."""
from functools import lru_cache
import re
import subprocess
import threading

from .paths import background
reader = threading.BoundedSemaphore()


def inspect(studio, key):
    if not isinstance(key, str) or not re.fullmatch('[0-9a-f]{32}', key):
        raise ValueError('Choose a workspace export.')
    path = studio.media(f'/field/exports/{key}.mp4')
    if not path:
        raise ValueError('This version is unavailable. Refresh the screening room.')
    info = path.stat()
    with reader:
        return measure(path, info.st_mtime_ns, info.st_size)


@lru_cache(maxsize=32)
def measure(path, modified, size):
    # A small central crop avoids letterboxing, titles and subtitles. These
    # readings can also find intentional stills and blackouts. Leave them intact.
    result = subprocess.run([
        *background(), 'ffmpeg', '-hide_banner', '-nostdin', '-nostats', '-xerror',
        '-threads', '1', '-i', str(path), '-filter_threads', '1',
        '-vf', 'fps=8,scale=160:-2,crop=iw*0.75:ih*0.5,'
               'blackdetect=d=0.5:pix_th=0.05:pic_th=0.97,freezedetect=n=-48dB:d=1.4',
        '-af', 'silencedetect=n=-46dB:d=1.4,ebur128=peak=true:framelog=verbose', '-f', 'null', '-'],
        capture_output=True, timeout=240)
    if result.returncode:
        raise ValueError('Could not decode the whole export. Check the file and your FFmpeg installation.')
    text = result.stderr.decode(errors='replace')
    ranges = []
    for code, label in [('freeze', 'Still picture'), ('black', 'Near black'), ('silence', 'Quiet sound')]:
        active = None
        for event, value in re.findall(code + r'_(start|end):\s*(-?[\d.]+)', text):
            if event == 'start':
                active = max(0, float(value))
            elif active is not None:
                ranges.append(dict(at=active, label=label, end=float(value)))
                active = None
        if active is not None:
            ranges.append(dict(at=active, label=label))

    def number(pattern):
        entries = re.findall(pattern, text)
        return float(entries[-1]) if entries else None
    return dict(loudness=number(r'\bI:\s*(-?[\d.]+) LUFS'), peak=number(r'Peak:\s*(-?[\d.]+) dBFS'),
                ranges=sorted(ranges, key=lambda r: r['at']))
