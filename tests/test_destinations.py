"""A film made for a platform exports at that platform's frame and size."""
import json
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from ashfall.field_jobs import Studio
from ashfall.field_render import destinations
from ashfall.field_store import Workspace


class Destinations(unittest.TestCase):
    def test_each_destination_exports_at_its_size(self):
        expected = {'vertical': (1080, 1920), 'feed': (1080, 1350), 'linkedin': (1080, 1350),
                    'square': (1080, 1080), 'landscape': (1920, 1080)}
        self.assertEqual({d['id']: (d['width'], d['height']) for d in destinations()}, expected)
        with tempfile.TemporaryDirectory() as folder:
            work = Workspace(folder)
            studio = Studio(work)
            shot = 'c' * 32
            (work.root / 'media').mkdir(exist_ok=True)
            subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-f', 'lavfi', '-i',
                            'color=green:size=320x180:rate=30:duration=1', str(work.root / 'media' / (shot + '.mp4'))],
                           check=True)
            work.add_sources('shots', [{'id': shot, 'kind': 'Video'}])
            for d in destinations():
                if d['id'] == 'linkedin':
                    continue  # Same frame as the feed.
                doc = work.save({'kind': 'film', 'id': 'film-' + d['id'], 'ratio': d['ratio'], 'quality': 'full',
                                 'destination': d['id'], 'scenes': [{'shot': shot, 'in': 0, 'out': .5, 'fit': 'fill'}]})
                job = studio.export(doc['id'], doc['rev'])
                deadline = time.monotonic() + 30
                while job['state'] == 'rendering' and time.monotonic() < deadline:
                    time.sleep(.05)
                self.assertEqual(job['state'], 'done', job)
                receipt = next(v for v in work.exports() if v['id'] == job['id'])
                self.assertEqual(receipt['madeFor'], d['name'])
                probe = json.loads(subprocess.run(
                    ['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                     '-of', 'json', str(work.root / 'exports' / (job['id'] + '.mp4'))],
                    check=True, capture_output=True, text=True).stdout)['streams'][0]
                self.assertEqual((probe['width'], probe['height']), expected[d['id']])

    def test_a_destination_must_match_the_frame(self):
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaises(ValueError):
                Workspace(folder).save({'kind': 'film', 'id': 'wrong', 'ratio': '16:9', 'destination': 'vertical',
                                        'scenes': []})


if __name__ == '__main__':
    unittest.main()
