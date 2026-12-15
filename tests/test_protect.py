"""Synthetic pixel checks for timed privacy masks and fail-closed receipts."""
import contextlib
import copy
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image, ImageChops, ImageStat

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from ashfall.protect import (digest, dispatch, normalize, protect, receipt_path,
                             verify_protected)


class PlanTests(unittest.TestCase):
    def test_rejects_invalid_geometry_and_times(self):
        media = dict(width=160, height=96, duration=2)
        base = dict(version=1, masks=[dict(kind='face', start=.5, end=1.5, box=[2, 2, 30, 30])])
        for field, value in [('start', True), ('start', float('nan')), ('end', 3),
                             ('kind', 'unknown'), ('box', [-1, 0, 30, 30]),
                             ('box', [140, 0, 30, 30]), ('box', [0, 0, 0, 30])]:
            plan = copy.deepcopy(base)
            plan['masks'][0][field] = value
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                normalize(plan, media)
        with self.assertRaises(ValueError):
            normalize(dict(version=1, masks=[]), media)
        base['masks'][0]['box'] = [3.5, 3.5, 20, 20]
        self.assertEqual(normalize(base, media)['masks'][0]['box'], [2, 2, 22, 22])

    def test_cli_error_has_no_raw_fallback(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            status = dispatch(['protect', '--source', 'missing.mp4', '--output', 'new.mp4'])
        self.assertEqual(status, 1)
        self.assertFalse(json.loads(out.getvalue())['ok'])


@unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'requires FFmpeg')
class ProtectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory(prefix='ashfall-protect-test-')
        cls.root = Path(cls.folder.name)
        picture = Image.new('RGB', (160, 96))
        # Fine texture with a broad gradient tests blur and opaque coarse mosaic.
        picture.putdata([(((x * 3 + y * 2 + ((x + y) % 4 < 2) * 100) % 256),) * 3
                         for y in range(96) for x in range(160)])
        image = cls.root / 'pattern.png'
        picture.save(image)
        cls.source = cls.root / 'source.mp4'
        subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-loop', '1', '-i', str(image),
                        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-t', '2', '-r', '10',
                        '-c:v', 'libx264', '-crf', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
                        str(cls.source)], check=True)
        cls.plan = dict(version=1, masks=[dict(kind=kind, start=.5, end=1.5, box=[x, 0, 32, 32])
                                        for kind, x in [('face', 0), ('phone', 48), ('plate', 96)]])
        cls.tracks = cls.root / 'tracks.json'
        cls.tracks.write_text(json.dumps(cls.plan))
        cls.output = cls.root / 'protected.mp4'
        cls.original_hash = digest(cls.source)
        cls.result = protect(cls.source, cls.tracks, cls.output)

    @classmethod
    def tearDownClass(cls):
        cls.folder.cleanup()

    def test_editor_rejects_stale_protected_sources_and_versions(self):
        from ashfall.protect import bind
        from ashfall.field_store import Workspace
        from ashfall.field_jobs import Studio
        tracks = self.root / 'working.json'
        tracks.write_text(json.dumps(self.plan))
        studio = Studio(Workspace(self.root / 'editor'))
        row = bind(studio.work, self.source, tracks, self.output)
        scene = {'shot': row['id']}
        self.assertTrue(studio.source(scene, {}).is_file())
        self.assertNotIn(str(self.source), json.dumps(studio.catalog()))
        tracks.write_text('{}')
        self.assertFalse(studio.media(row['video']))
        self.assertFalse(studio.media(row['poster']))
        self.assertFalse(studio.current({'protected': [row['id']]}))
        with self.assertRaises(ValueError):
            studio.source(scene, {})

    def frame(self, path, at):
        raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-nostdin', '-ss', str(at),
                                       '-i', str(path), '-frames:v', '1', '-f', 'rawvideo',
                                       '-pix_fmt', 'rgb24', 'pipe:1'])
        return Image.frombytes('RGB', (160, 96), raw)

    def difference(self, a, b):
        return sum(ImageStat.Stat(ImageChops.difference(a, b)).mean) / 3

    def test_timed_pixels_audio_and_original_survive(self):
        original = self.frame(self.source, .8)
        masked = self.frame(self.output, .8)
        for x in (0, 48, 96):
            box = (x + 2, 2, x + 30, 30)
            self.assertGreater(self.difference(original.crop(box), masked.crop(box)), 25)
            source_contrast = sum(ImageStat.Stat(original.crop(box)).stddev)
            masked_contrast = sum(ImageStat.Stat(masked.crop(box)).stddev)
            self.assertLess(masked_contrast, source_contrast * .65)
        self.assertLess(max(ImageStat.Stat(masked.crop((4, 4, 12, 12))).stddev), 3)
        self.assertLess(self.difference(original.crop((0, 50, 160, 96)),
                                        masked.crop((0, 50, 160, 96))), 5)
        for at in (.4, 1.5):
            self.assertLess(self.difference(self.frame(self.source, at), self.frame(self.output, at)), 5)
        streams = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams',
                                                     '-of', 'json', str(self.output)]))['streams']
        self.assertTrue(any(s['codec_type'] == 'audio' for s in streams))
        self.assertEqual(digest(self.source), self.original_hash)
        self.assertTrue(verify_protected(self.source, self.tracks, self.output)['current'])

    def test_missing_stale_tampered_copies_and_no_overwrite(self):
        changed = copy.deepcopy(self.plan)
        changed['masks'][0]['end'] = 1.6
        with self.assertRaises(ValueError):
            verify_protected(self.source, changed, self.output)
        with self.assertRaises(FileNotFoundError):
            verify_protected(self.source, self.tracks, self.root / 'missing.mp4')
        for target in (self.source, self.output):
            before = digest(target)
            with self.assertRaises(ValueError):
                protect(self.source, self.tracks, target)
            self.assertEqual(digest(target), before)
        tampered = self.root / 'tampered.mp4'
        tampered.write_bytes(self.output.read_bytes() + b'changed')
        receipt_path(tampered).write_bytes(receipt_path(self.output).read_bytes())
        with self.assertRaises(ValueError):
            verify_protected(self.source, self.tracks, tampered)
        changed_source = self.root / 'changed-source.mp4'
        changed_source.write_bytes(self.source.read_bytes() + b'changed')
        with self.assertRaises(ValueError):
            verify_protected(changed_source, self.tracks, self.output)
        receipt = json.loads(receipt_path(self.output).read_text())
        self.assertNotIn(str(self.root), json.dumps(receipt))

    def test_failed_encoder_publishes_no_copy(self):
        from ashfall import protect as module
        original = module.run
        def fail_encoder(argv):
            if argv[0] == 'ffmpeg' and '-i' in argv:
                raise RuntimeError('Synthetic encoder failure')
            return original(argv)
        target = self.root / 'failed.mp4'
        with patch.object(module, 'run', side_effect=fail_encoder), self.assertRaises(RuntimeError):
            protect(self.source, self.tracks, target)
        self.assertFalse(target.exists())
        self.assertFalse(receipt_path(target).exists())

    def test_optional_provider_and_cli_verification(self):
        from ashfall.protect_providers import detect
        fake = type('Provider', (), {'boxes': staticmethod(lambda **kwargs: self.plan)})
        with patch('ashfall.protect_providers.importlib.import_module', return_value=fake):
            plan = detect('example:boxes', self.source)
        self.assertTrue(plan['provider']['draft'])
        with self.assertRaises(ValueError):
            detect('opencv-cascade', self.source)
        result = io.StringIO()
        with contextlib.redirect_stdout(result):
            code = dispatch(['protect', '--source', str(self.source), '--tracks', str(self.tracks),
                             '--output', str(self.output), '--verify'])
        self.assertEqual(code, 0)
        self.assertTrue(json.loads(result.getvalue())['current'])


if __name__ == '__main__':
    unittest.main()
