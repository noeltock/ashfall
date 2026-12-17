"""Photo metadata, photo orientation and hidden-file handling in the media import."""
import contextlib
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from ashfall.field_import import ingest
from ashfall.field_store import Workspace
from ashfall.field_studio import main


def jpeg(path, size=(40, 20), orientation=None, taken=None, offset=None):
    exif = Image.Exif()
    if orientation:
        exif[0x0112] = orientation
    if taken:
        inner = exif.get_ifd(0x8769)
        inner[0x9003] = taken
        if offset:
            inner[0x9011] = offset
    Image.new('RGB', size, 'red').save(path, exif=exif)


@unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'requires FFmpeg')
class ImportSources(unittest.TestCase):
    def test_photo_exif_time_gives_the_filming_day(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'IMG_0001.jpg'
            jpeg(source, taken='2026:12:16 15:02:15', offset='+02:00')
            row = ingest(Workspace(Path(folder) / 'workspace'), source)
            self.assertEqual(row['date'], '2026-12-16')
            self.assertEqual(row['dateBasis'], 'camera')
            self.assertEqual(row['filmedAt'], '2026-12-16T15:02:15+02:00')

    def test_photo_without_exif_stays_undated(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'plain.jpg'
            Image.new('RGB', (40, 20)).save(source)
            row = ingest(Workspace(Path(folder) / 'workspace'), source)
            self.assertEqual((row['date'], row['dateBasis']), ('', 'unknown'))

    def test_rotated_photo_imports_upright_and_source_is_untouched(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'IMG_0002.jpg'
            jpeg(source, orientation=6)
            before = source.read_bytes()
            work = Workspace(Path(folder) / 'workspace')
            row = ingest(work, source)
            movie = work.root / 'media' / Path(row['video']).name
            size = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0',
                '-show_entries', 'stream=width,height', '-of', 'json', str(movie)]))['streams'][0]
            self.assertLess(size['width'], size['height'])
            self.assertEqual(source.read_bytes(), before)
            self.assertEqual({p.name for p in (work.root / 'media').iterdir()}, {row['id'] + '.mp4', row['id'] + '.jpg'})

    def test_folder_scan_skips_appledouble_files(self):
        with tempfile.TemporaryDirectory() as folder:
            media = Path(folder) / 'card'
            media.mkdir()
            subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-f', 'lavfi', '-i',
                            'color=blue:size=160x90:rate=24:duration=1', '-c:v', 'libx264',
                            str(media / 'clip.mp4')], check=True)
            (media / '._clip.mp4').write_bytes(b'\x00\x05\x16\x07junk')
            out = io.StringIO()
            argv = ['ashfall', 'import', '--dry-run', '--workspace', str(Path(folder) / 'workspace'),
                    '--import-media', str(media)]
            with mock.patch.object(sys, 'argv', argv), contextlib.redirect_stdout(out):
                main()
            self.assertEqual(json.loads(out.getvalue())['files'], 1)


if __name__ == '__main__':
    unittest.main()
