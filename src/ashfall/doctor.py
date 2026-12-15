"""Exercise the media path with a local fixture before importing a shoot."""
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory


def check(workspace, port):
    results = []

    def probe(label, operation):
        try:
            detail = operation()
        except (ImportError, OSError, RuntimeError, ValueError, subprocess.SubprocessError) as error:
            results.append(dict(name=label, ok=False, detail=str(error)))
        else:
            results.append(dict(name=label, ok=True, detail=detail))

    def storage():
        path = workspace.expanduser().resolve()
        while not path.exists():
            path = path.parent
        if not path.is_dir():
            raise ValueError('The workspace must be a directory.')
        if not os.access(path, os.W_OK):
            raise ValueError('Choose a writable workspace.')
        with TemporaryDirectory(prefix='.ashfall-probe-', dir=path) as folder:
            Path(folder, 'test').write_bytes(b'OK')
        free = shutil.disk_usage(path).free
        if free < 100 * 1024 ** 2:
            raise ValueError('Under 100 MiB free. Choose a larger workspace.')
        removable = ' · back up removable media before editing' if str(path).startswith('/Volumes/') else ''
        return f'{free / 1024 ** 3:.1f} GiB available{removable}'

    def port_check():
        if not 0 <= port <= 65535:
            raise ValueError('Use a port in the range 0 to 65535.')
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', port))
            return f'Local port {sock.getsockname()[1]} available'

    def executable(name):
        path = shutil.which(name)
        if not path:
            raise ValueError(f'Install {name} or add its directory to PATH.')
        return path

    def draw():
        from PIL import Image, ImageDraw, __version__
        from .field_render import _font
        image = Image.new('L', (240, 80))
        pen = ImageDraw.Draw(image)
        font = _font(21)
        pen.text((8, 8), 'Пором · Ferry', font=font, fill=255)
        if not image.getbbox():
            raise ValueError('Could not draw a title.')
        return 'Pillow ' + __version__ + ' · rendered a sample title'

    def run(args):
        proc = subprocess.run(args, capture_output=True, text=True, timeout=30)
        if proc.returncode:
            raise RuntimeError(proc.stderr.strip()[-400:] or 'Could not run the media tool.')
        return proc.stdout

    def media():
        with TemporaryDirectory(prefix='ashfall-doctor-') as folder:
            movie = str(Path(folder, 'sample.mp4'))
            run(['ffmpeg', '-nostdin', '-v', 'error', '-f', 'lavfi', '-i',
                 'color=c=blue:size=320x180:rate=30:duration=1', '-f', 'lavfi',
                 '-i', 'sine=duration=1', '-vf', 'scdet', '-af',
                 'highpass=f=100,afftdn=nr=8:nf=-35,loudnorm=I=-16:TP=-1:LRA=11,aresample=48000',
                 '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', movie])
            info = json.loads(run(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_name',
                                   '-of', 'json', movie]))
            if {s.get('codec_name') for s in info.get('streams', [])} != {'h264', 'aac'}:
                raise ValueError('Expected H.264 and AAC. Check your FFmpeg build.')
            return 'H.264, AAC, scene detection, audio cleanup and loudness'

    probe('Python', lambda: sys.version.split()[0])
    probe('Storage', storage)
    probe('Loopback', port_check)
    for name in ('ffmpeg', 'ffprobe'):
        probe(name, lambda n=name: executable(n))
    probe('Captions', draw)
    probe('Media', media)
    return dict(ok=all(r['ok'] for r in results), checks=results,
                optional={'whisper': bool(shutil.which('whisper-cli'))})


def report(workspace, port, as_json):
    data = check(workspace, port)
    if as_json:
        print(json.dumps(data, ensure_ascii=False))
    else:
        for row in data['checks']:
            print('✓' if row['ok'] else '×', row['name'], '·', row['detail'])
        print('Speech drafts ·', 'whisper-cli found' if data['optional']['whisper'] else 'optional, SRT and VTT work without it')
    return int(not data['ok'])
