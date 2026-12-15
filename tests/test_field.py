"""Boundaries shared by the clean install and the archive bridge."""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from ashfall.field_import import messages, related
from ashfall.field_jobs import Studio
from ashfall.field_render import render
from ashfall.field_store import Workspace, Conflict


class FieldStudio(unittest.TestCase):
    def test_two_tabs_cannot_replace_each_others_edits(self):
        with tempfile.TemporaryDirectory() as folder:
            work = Workspace(folder)
            first = work.save({'id': 'a', 'kind': 'film', 'scenes': [{'line': 'First thought'}]})
            work.save(dict(first, title='A better opening'))
            with self.assertRaises(Conflict):
                Workspace(folder).save(dict(first, title='Older tab'))
            self.assertEqual(work.document('a', 1), first)
            self.assertEqual(work.docs()[0]['title'], 'A better opening')

    def test_caption_only_suggests_a_date_within_the_same_upload_batch(self):
        rows = related(messages([
            {'date': '2025-05-13T08:00', 'from': 'A', 'text': 'Crossing on 10.05.2025', 'file': 'a.mov'},
            {'date': '2025-05-13T08:00:01', 'from': 'A', 'file': 'b.mov'},
            {'date': '2025-05-13T08:00:02', 'from': 'B', 'file': 'c.mov'},
            {'date': '2025-05-13T08:10', 'from': 'A', 'file': 'd.mov'},
        ], 'Crew'))
        self.assertEqual((rows[1]['date'], rows[1]['suggested']), ('2025-05-13', '2025-05-10'))
        self.assertFalse(any(m.get('suggested') for m in rows[2:]))

    def test_media_requires_a_known_source_or_current_export(self):
        with tempfile.TemporaryDirectory() as folder:
            work = Workspace(folder)
            studio = Studio(work)
            key = 'a' * 32
            route = f'/field/exports/{key}.mp4'
            movie = work.root / 'exports' / (key + '.mp4')
            movie.parent.mkdir()
            movie.touch()
            self.assertIsNone(studio.media(route))
            work.record_export({'id': key, 'file': route, 'redactions': {'recording': 'old.mp4'}})
            self.assertIsNone(studio.media(route))
            self.assertIsNone(studio.media('/field/media/../studio.sqlite3'))
            with self.assertRaises(ValueError):
                studio.source({'shot': str(movie), 'path': str(movie)}, {})

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'requires FFmpeg')
    def test_export_keeps_the_last_frame_of_audio(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'silent.mp4'
            subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-f', 'lavfi', '-i',
                            'color=black:size=160x90:rate=24:duration=5', '-c:v', 'libx264', str(source)],
                           check=True)
            movie = render([{'path': source, 'in': .25, 'out': 4.5}], Path(folder) / 'edit.mp4')
            streams = json.loads(subprocess.check_output([
                'ffprobe', '-v', 'error', '-show_entries', 'stream=duration', '-of', 'json', str(movie)]))
            video, audio = streams['streams']
            self.assertAlmostEqual(float(video['duration']), 128 / 30, places=3)
            self.assertAlmostEqual(float(audio['duration']), float(video['duration']), delta=.01)

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'requires FFmpeg')
    def test_uninterrupted_voice_does_not_fade_at_picture_cut(self):
        from array import array
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'tone.mp4'
            subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-f', 'lavfi', '-i',
                            'color=black:size=160x90:rate=30:duration=2', '-f', 'lavfi', '-i',
                            'sine=frequency=1000:sample_rate=48000:duration=2', str(source)], check=True)
            other = Path(folder) / 'other.mp4'
            subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-f', 'lavfi', '-i',
                            'color=blue:size=160x90:rate=30:duration=1', '-colorspace', 'bt470bg',
                            '-color_primaries', 'bt470bg', '-color_trc', 'smpte170m', str(other)], check=True)
            shots = [{'path': path, 'in': 0, 'out': .5, 'voice_path': source, 'voice_in': t}
                     for path, t in ((source, 0), (other, .5))]
            movie = render(shots, Path(folder) / 'edit.mp4')
            frames = json.loads(subprocess.check_output([
                'ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries',
                'frame=color_space,color_range', '-of', 'json', str(movie)]))['frames']
            self.assertEqual(len(frames), 30)
            self.assertEqual({(f['color_space'], f['color_range']) for f in frames}, {('bt709', 'tv')})
            pcm = array('h', subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(movie),
                                                       '-ac', '1', '-ar', '48000', '-f', 's16le', '-']))
            def energy(at):
                return sum(x * x for x in pcm[at - 144:at + 144])
            self.assertGreater(energy(12000), 0)
            self.assertGreater(energy(24000), .75 * energy(12000))

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'requires FFmpeg')
    def test_music_export_returns_to_the_film_and_keeps_the_mix(self):
        import time
        with tempfile.TemporaryDirectory() as folder:
            work = Workspace(folder)
            studio = Studio(work)
            picture, audio = 'a' * 32, 'b' * 32
            (work.root / 'media').mkdir(exist_ok=True)
            source = work.root / 'media' / (picture + '.mp4')
            subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-f', 'lavfi', '-i',
                            'color=blue:size=160x90:rate=30:duration=1', '-f', 'lavfi', '-i',
                            'sine=frequency=500:sample_rate=48000:duration=1', str(source)], check=True)
            shutil.copyfile(source, source.with_name(audio + '.mp4'))
            work.add_sources('shots', [{'id': picture, 'kind': 'Video'}, {'id': audio, 'kind': 'Audio'}])
            doc = work.save({'kind': 'film', 'id': 'draft', 'bed': {'id': audio}, 'ratio': '4:5',
                             'scenes': [{'shot': picture, 'in': 0, 'out': 1, 'mute': True}]})
            job = studio.export(doc['id'], doc['rev'])
            deadline = time.monotonic() + 20
            while job['state'] == 'rendering' and time.monotonic() < deadline:
                time.sleep(.05)
            self.assertEqual(job['state'], 'done', job)
            result, = work.exports()
            self.assertEqual(result['film'], 'draft')
            pcm = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(studio.media(result['file'])),
                                           '-ac', '1', '-f', 's16le', '-'])
            self.assertTrue(any(pcm))
