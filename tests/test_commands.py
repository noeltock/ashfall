"""Exercise the agent surface with generated footage outside the source tree."""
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

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from ashfall.commands import dispatch
from ashfall.field_import import ingest
from ashfall.field_store import Workspace
from ashfall.interchange import export_project, import_project


@unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'FFmpeg required')
class AgentCommands(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Retained outside the checkout for inspection after a failed trial.
        cls.root = Path(tempfile.mkdtemp(prefix='ashfall-agent-trial-'))
        cls.work = Workspace(cls.root / 'Source film Київ')
        cls.rows = []
        for index, (color, tone) in enumerate((('red', 440), ('blue', 660), ('green', 220))):
            movie = cls.root / ('source-' + str(index) + '.mp4')
            subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-f', 'lavfi', '-i',
                            'color=c=' + color + ':s=320x180:r=25:d=2', '-f', 'lavfi', '-i',
                            'sine=frequency=' + str(tone) + ':duration=2', '-c:v', 'libx264',
                            '-threads', '1', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', str(movie)], check=True)
            cls.rows.append(ingest(cls.work, movie))
        cls.rows[2]['kind'] = 'Audio'
        cls.rows[1]['words'] = [[.2, .5, 'Across'], [.51, .7, 'the'], [.72, 1.4, 'river']]
        cls.rows[0]['lines'] = [[.1, 'A ferry crossing', 1.5]]
        cls.work.add_sources('shots', cls.rows)
        a, b, c = [r['id'] for r in cls.rows]
        cls.film = cls.work.save({'id': 'crossing', 'kind': 'film', 'title': 'The ferry', 'ratio': '16:9',
                                 'speaker': b, 'bed': {'id': c, 'offset': .1, 'level': -30},
                                 'scenes': [{'shot': a, 'source': a, 'in': 0, 'out': 1.6,
                                             'crop': .35, 'fit': 'fit', 'locked': True,
                                             'voice': {'shot': b, 'source': b, 'in': .1, 'out': 1.7},
                                             'cueSource': b, 'cues': [[.2, 1.4, 'Across the river']],
                                             'line': 'Across the river'}]})

    def call(self, command, work=None, *extra):
        stream = io.StringIO()
        with contextlib.redirect_stdout(stream):
            status = dispatch([command, '--workspace', str((work or self.work).root), *extra])
        return status, json.loads(stream.getvalue())

    def test_discovery_draft_and_revision_conflict(self):
        status, result = self.call('projects')
        self.assertEqual(status, 0)
        self.assertIn('crossing', [p['id'] for p in result['projects']])
        status, result = self.call('search', None, '--query', 'ferry crossing')
        self.assertEqual(status, 0)
        self.assertTrue(any(h['kind'] == 'speech' and h['at'] == .1 for h in result['hits']))
        status, result = self.call('draft', None, '--id', 'crossing', '--rev', '1')
        self.assertEqual(status, 0)
        self.assertNotEqual(result['document']['id'], self.film['id'])
        self.assertEqual(result['document']['scenes'], self.film['scenes'])
        status, _ = self.call('draft', None, '--id', 'crossing', '--rev', '1', '--opening', '2')
        self.assertEqual(status, 1)
        separate = Workspace(self.root / 'revision-test')
        original = separate.save(dict(self.film, rev=0))
        separate.save(dict(original, title='New title'))
        status, result = self.call('draft', separate, '--id', 'crossing', '--rev', '1')
        self.assertEqual(status, 1)
        self.assertEqual(result['error']['code'], 'revision_conflict')
        self.assertEqual(len(separate.docs()), 1)

    def test_transfer_references_repeat_and_real_export(self):
        folder = self.root / 'Chosen version'
        export_project(self.work, 'crossing', 1, folder)
        received = Workspace(self.root / 'Receiving workspace')
        result = import_project(received, folder)
        doc, mapping = result['document'], result['sources']
        for entry in json.loads((folder / 'project.json').read_text())['media']:
            before = folder / entry['file']
            after = received.root / 'media' / (mapping[entry['id']] + '.mp4')
            self.assertFalse(before.samefile(after))
            self.assertEqual(before.read_bytes(), after.read_bytes())
        scene = doc['scenes'][0]
        original = self.film['scenes'][0]
        self.assertEqual(scene['shot'], mapping[original['shot']])
        self.assertEqual(scene['voice']['shot'], mapping[original['voice']['shot']])
        self.assertEqual(scene['cueSource'], scene['voice']['source'])
        self.assertEqual(received.source('shots', scene['voice']['shot'])['words'], self.rows[1]['words'])
        self.assertEqual(doc['bed']['id'], mapping[self.film['bed']['id']])
        self.assertEqual(doc['speaker'], mapping[self.film['speaker']])
        self.assertEqual(scene['cues'], original['cues'])
        self.assertEqual(scene['locked'], original['locked'])
        edited = received.source('shots', scene['shot'])
        edited['lines'] = [[0, 'Typed receiving caption', 1]]
        received.add_sources('shots', [edited])
        again = import_project(received, folder)
        self.assertEqual(received.source('shots', scene['shot'])['lines'], edited['lines'])
        self.assertEqual(again['sources'], mapping)
        self.assertNotEqual(again['document']['id'], doc['id'])
        self.assertEqual(len(received.sources('shots')), 3)
        status, exported = self.call('export', received, '--id', doc['id'], '--rev', '1')
        self.assertEqual(status, 0, exported)
        self.assertTrue(Path(exported['path']).is_file())
        probe = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams',
                                                    '-show_format', '-of', 'json', exported['path']]))
        self.assertAlmostEqual(float(probe['format']['duration']), 1.6, delta=.15)
        self.assertIn('audio', [s['codec_type'] for s in probe['streams']])
        status, measured = self.call('inspect-export', received, '--id', exported['export']['id'])
        self.assertEqual(status, 0, measured)
        self.assertIsNotNone(measured['measurement']['loudness'])
        self.assertEqual(self.work.document('crossing', 1), self.film)
        second_folder = self.root / 'With reference'
        export_project(received, doc['id'], 1, second_folder)
        self.assertTrue((second_folder / 'reference.mp4').is_file())
        third = import_project(Workspace(self.root / 'Third workspace'), second_folder)
        self.assertTrue(Path(third['reference']).is_file())

    def test_reject_missing_media_traversal_symlink_and_checksum(self):
        folder = self.root / 'Unsafe copy'
        export_project(self.work, 'crossing', 1, folder)
        original = json.loads((folder / 'project.json').read_text())
        variants = []
        for filename in ('../source-0.mp4', '/etc/passwd', 'media/missing.mp4', 'media\\outside.mp4'):
            data = copy.deepcopy(original)
            data['media'][0]['file'] = filename
            variants.append(data)
        data = copy.deepcopy(original)
        (folder / 'escape.mp4').symlink_to(self.root / 'source-0.mp4')
        data['media'][0]['file'] = 'escape.mp4'
        variants.append(data)
        data = copy.deepcopy(original)
        data['media'][0]['sha256'] = '0' * 64
        variants.append(data)
        data = copy.deepcopy(original)
        data['media'].pop()
        variants.append(data)
        for index, data in enumerate(variants):
            (folder / 'project.json').write_text(json.dumps(data))
            work = Workspace(self.root / ('invalid-' + str(index)))
            status, result = self.call('project-import', work, '--source', str(folder))
            self.assertEqual(status, 1, result)
            self.assertFalse(result['ok'])
            self.assertEqual(work.docs(), [])
            self.assertEqual(work.sources('shots'), [])

    def test_json_errors_do_not_create_workspaces(self):
        stream = io.StringIO()
        absent = self.root / 'Does not exist'
        with contextlib.redirect_stdout(stream):
            status = dispatch(['projects', '--workspace', str(absent), '--bogus'])
        self.assertEqual(status, 1)
        self.assertFalse(json.loads(stream.getvalue())['ok'])
        self.assertFalse(absent.exists())


if __name__ == '__main__':
    unittest.main()
