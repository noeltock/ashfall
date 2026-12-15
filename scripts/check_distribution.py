"""Check source and wheel contents before testing a clean install."""
import hashlib
from pathlib import Path, PurePosixPath
import sys
import tarfile
import zipfile


def check(folder):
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
            for name in files:
                path = PurePosixPath(name)
                if (path.is_absolute() or set(path.parts) & {'..', '.venv', 'local', 'node_modules',
                                                             '__pycache__', 'projects', 'models', '.git'}
                        or path.name.startswith('.env') or path.suffix.lower() in {
                            '.sqlite3', '.sqlite', '.db', '.mp4', '.mov', '.wav', '.pem',
                            '.srt', '.vtt', '.safetensors', '.onnx', '.bin', '.pyc'}):
                    raise ValueError(f'Unexpected package file {name}')
                if path.suffix.lower() in {'.png', '.jpg', '.jpeg', '.webp'} and (
                        path.parts[-3:-1] != ('docs', 'art') or path.name not in {
                            'board.jpg', 'crossing.jpg', 'log.jpg', 'dialogue.jpg', 'versions.jpg', 'practice.png'}):
                    raise ValueError(f'Unreviewed picture {name}')
            for required in ('/app/field/index.html', '/knowledge/handbook/01-finding-the-story.md',
                             '/ashfall/field_studio.py', '/LICENSE', '/THIRD_PARTY_NOTICES.md'):
                if not any(('/' + name).endswith(required) for name in files):
                    raise ValueError(f'Missing {required}')
            print(hashlib.sha256(package.read_bytes()).hexdigest(), package.name, sep='  ')


if __name__ == '__main__':
    check(Path(sys.argv[1]))
