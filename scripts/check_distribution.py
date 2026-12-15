"""Check source and wheel contents before testing a clean install."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import sys
import tarfile
import zipfile


def check(folder):
    manifest = Path(__file__).resolve().parents[1] / 'practice' / 'checksums.json'
    approved = json.loads(manifest.read_text(encoding='utf-8'))
    if set(approved) != {'shelter.mp4', 'grass.mp4', 'ring.mp4', 'courtyard.mp4'}:
        raise ValueError('Unexpected practice set')
    approved['checksums.json'] = hashlib.sha256(manifest.read_bytes()).hexdigest()
    for suffix in ('.whl', '.tar.gz'):
        package, = folder.glob('*' + suffix)
        wheel = suffix == '.whl'
        with (zipfile.ZipFile(package) if wheel else tarfile.open(package)) as archive:
            if wheel:
                files = archive.namelist()
            else:
                if any(not (member.isfile() or member.isdir()) for member in archive):
                    raise ValueError('Unexpected link or special file.')
                files = [entry.name for entry in archive if entry.isfile()]
            prefix = 'ashfall/practice/' if wheel else package.name[:-7] + '/practice/'
            expected = {prefix + name: checksum for name, checksum in approved.items()}
            for name in files:
                if name.startswith(prefix):
                    data = archive.read(name) if wheel else archive.extractfile(name).read()
                    if hashlib.sha256(data).hexdigest() != expected.pop(name, None):
                        raise ValueError(f'Unreviewed practice asset {name}')
                    continue
                path = PurePosixPath(name)
                if (path.is_absolute() or set(path.parts) & {'..', '.venv', 'local', 'node_modules',
                                                             '__pycache__', 'projects', 'models', '.git'}
                        or path.name.startswith('.env') or path.suffix.lower() in {
                            '.sqlite3', '.sqlite', '.db', '.mp4', '.mov', '.wav', '.pem',
                            '.srt', '.vtt', '.safetensors', '.onnx', '.bin', '.pyc'}):
                    raise ValueError(f'Unexpected package file {name}')
                if path.suffix.lower() in {'.png', '.jpg', '.jpeg', '.webp'} and (
                        path.parts[-3:-1] != ('docs', 'art') or path.name not in {
                            'afterprint.png', 'rescue.webp', 'words.webp', 'privacy.webp', 'day.webp',
                            'board.webp', 'edit.webp', 'day-app.webp', 'board-app.webp', 'practice-app.webp',
                            'practice.png'}):
                    raise ValueError(f'Unreviewed picture {name}')
            if expected:
                raise ValueError(f'Missing practice assets {sorted(expected)}')
            for required in ('/app/field/index.html', '/app/field/start.md', '/knowledge/handbook/01-finding-the-story.md',
                             '/ashfall/field_studio.py', '/LICENSE', '/THIRD_PARTY_NOTICES.md'):
                if not any(('/' + name).endswith(required) for name in files):
                    raise ValueError(f'Missing {required}')
            print(hashlib.sha256(package.read_bytes()).hexdigest(), package.name, sep='  ')


if __name__ == '__main__':
    check(Path(sys.argv[1]))
