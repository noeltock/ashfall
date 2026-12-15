"""Low-resolution motion, exposure and sound readings for an optional picture index."""
import re
import subprocess


def measure_shot(row):
    import numpy as np
    # Keep at most 7,200 samples, even on a long interview. Only prepared media
    # enters this worker. The archive's protected stills have no motion track.
    step = max(.25, round(row['duration'] / 7200, 3))
    command = ['ffmpeg', '-nostdin', '-hide_banner', '-nostats', '-threads', '1', '-i', row['path'],
               '-map', '0:v:0', '-vf', f'fps=1/{step},scale=80:48:flags=area,format=gray',
               '-frames:v', '7200', '-threads', '1', '-f', 'rawvideo', '-',
               '-map', '0:a:0?', '-map', '0:v:0', '-c:v', 'copy', '-af',
               'silencedetect=n=-42dB:d=0.65,volumedetect', '-f', 'null', '-']
    result = subprocess.run(command, capture_output=True, timeout=480)
    if result.returncode or not result.stdout:
        return {}
    log = result.stderr.decode(errors='replace')
    sound = re.search(r'mean_volume: (-?[\d.]+) dB', log)
    raw = np.frombuffer(result.stdout, dtype=np.uint8).reshape(-1, 48, 80)
    # Work in batches to bound memory. Luma change is a motion proxy, not
    # a camera shake or subject classifier.
    readings = []
    previous = raw[0].astype('f')
    for i in range(0, len(raw), 200):
        batch = raw[i:i+200].astype('f')
        delta = np.abs(np.diff(batch, axis=0, prepend=previous[None, :, :]))
        edges = (np.abs(np.diff(batch, axis=1)).mean((1, 2)) +
                 np.abs(np.diff(batch, axis=2)).mean((1, 2)))
        readings.extend(np.column_stack((batch.mean((1, 2)), edges, delta.mean((1, 2)),
                                         (delta > 42).mean((1, 2)) * 100)).round().astype(int).tolist())
        previous = batch[-1]
    silence = []
    for kind, at in re.findall(r'silence_(start|end): ([\d.]+)', log):
        if kind == 'start':
            silence.append([round(float(at), 2), row['duration']])
        elif silence:
            silence[-1][1] = round(float(at), 2)
    return {'step': step, 'motion': readings, 'silence': silence,
            'level': float(sound[1]) if sound else None}
