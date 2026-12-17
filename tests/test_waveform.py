"""Display peaks for a shot's sound: loud where the sound is, quiet where it is not, cached."""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from ashfall.field_import import ingest
from ashfall.field_jobs import Studio
from ashfall.field_store import Workspace


class WaveformTest(unittest.TestCase):
    def test_peaks_follow_the_sound_and_are_cached(self):
        with tempfile.TemporaryDirectory() as folder:
            clip = Path(folder) / 'tone.mp4'
            # One second of silence, then one second of a loud tone.
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=64x36:d=2',
                            '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-filter_complex',
                            '[1]adelay=1000,apad=whole_dur=2[a]', '-map', '0', '-map', '[a]', '-shortest',
                            '-c:v', 'libx264', '-c:a', 'aac', str(clip)], check=True)
            work = Workspace(Path(folder) / 'workspace')
            row = ingest(work, clip)
            studio = Studio(work)
            data = studio.wave(row['id'])
            self.assertEqual(data['rate'], 20)
            self.assertGreaterEqual(len(data['peaks']), 38)
            self.assertLess(max(data["peaks"][:15]), 0.01)
            self.assertGreater(max(data["peaks"][25:38]), 0.1)
            self.assertTrue((work.root / 'waves' / (row['id'] + '.json')).exists())
            self.assertEqual(studio.wave(row['id']), data)
            with self.assertRaises(ValueError):
                studio.wave('../etc/passwd')


if __name__ == '__main__':
    unittest.main()
