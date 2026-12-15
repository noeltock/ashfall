"""Synthetic vectors and fictional team members only."""
import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from ashfall.field_store import Workspace
from ashfall.people import People, dispatch


class PeopleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.work = Workspace(self.root)
        self.work.add_sources('shots', [{'id': 'shot-a', 'duration': 12}])
        self.people = People(self.work)

    def ingest(self, rows):
        source = self.root / 'tracks.json'
        source.write_text(json.dumps({'tracks': rows}))
        return self.people.import_tracks(source)

    def track(self, key, values=None, **changes):
        row = {'id': key, 'shot': 'shot-a', 'start': 0, 'end': 2, 'kind': 'voice'}
        if values is not None:
            row.update(vector=values, model='synthetic-v1')
        return dict(row, **changes)

    def seed(self):
        self.people.configure(True)
        self.ingest([self.track('ref', [1, 0]), self.track('match', [.99, .01]),
                     self.track('unknown', [0, 1]), self.track('timed-only')])
        self.people.enroll('mira', 'Mira', 'ref', consenting_team=True, confirmed=True)

    def test_opt_in_and_controlled_enrollment(self):
        with self.assertRaises(ValueError):
            self.ingest([self.track('ref', [1, 0])])
        self.people.configure(True)
        self.ingest([self.track('ref', [1, 0])])
        for consent, confirm in ((False, True), (True, False)):
            with self.assertRaises(ValueError):
                self.people.enroll('mira', 'Mira', 'ref', consent, confirm)
        with self.assertRaises(ValueError):
            self.people.review('ref', 'outsider', confirmed=True)

    def test_suggestions_are_unnamed_until_review(self):
        self.seed()
        lanes = {r['id']: r for r in self.people.match()['lanes']}
        self.assertEqual(lanes['match']['suggestion']['person'], 'mira')
        self.assertGreater(lanes['match']['suggestion']['scores'][0]['score'], .99)
        self.assertIsNone(lanes['match']['name'])
        self.assertFalse(lanes['match']['confirmed'])
        self.assertIsNone(lanes['unknown']['suggestion']['person'])
        self.assertIsNone(lanes['timed-only']['suggestion']['person'])
        self.people.review('match', 'mira', confirmed=True)
        self.people.review('unknown', confirmed=True)
        lanes = {r['id']: r for r in self.people.match(threshold=0)['lanes']}
        self.assertEqual(lanes['match']['name'], 'Mira')
        self.assertIsNone(lanes['unknown']['name'])
        self.assertEqual(self.work.source('people_team', 'mira')['references'], ['ref'])
        self.assertNotIn('vector', lanes['ref'])

    def test_ambiguity_model_and_modality(self):
        self.seed()
        self.ingest([self.track('second', [1, 0]), self.track('face', [1, 0], kind='face'),
                     self.track('other-model', [1, 0], model='synthetic-v2')])
        self.people.enroll('tavi', 'Tavi', 'second', True, True)
        lanes = {r['id']: r for r in self.people.match()['lanes']}
        self.assertIsNone(lanes['match']['suggestion']['person'])
        self.assertEqual(len(lanes['match']['suggestion']['scores']), 2)
        self.assertEqual(lanes['face']['suggestion']['scores'], [])
        self.assertEqual(lanes['other-model']['suggestion']['scores'], [])

    def test_face_and_off_camera_voice_lanes(self):
        self.seed()
        self.ingest([self.track('face-ref', [0, 1], kind='face'),
                     self.track('face-match', [.01, .99], kind='face')])
        self.people.enroll('mira', 'Mira', 'face-ref', True, True)
        rows = {r['id']: r for r in self.people.match()['lanes']}
        self.assertEqual(rows['face-match']['suggestion']['person'], 'mira')
        self.assertEqual(rows['match']['suggestion']['person'], 'mira')

    def test_reimport_preserves_review_and_refuses_replacement(self):
        self.seed()
        self.people.review('match', 'mira', confirmed=True)
        self.ingest([self.track('match', [.99, .01])])
        self.assertEqual(self.work.source('people_tracks', 'match')['review']['person'], 'mira')
        with self.assertRaises(ValueError):
            self.ingest([self.track('new'), self.track('match', [0, 1])])
        self.assertIsNone(self.work.source('people_tracks', 'new'))
        with self.assertRaises(ValueError):
            self.people.enroll('tavi', 'Tavi', 'ref', True, True)

    def test_rejects_outside_references_and_invalid_tracks(self):
        self.people.configure(True)
        with tempfile.TemporaryDirectory() as outside:
            path = Path(outside) / 'outside.json'
            path.write_text('{"tracks": []}')
            with self.assertRaises(ValueError):
                self.people.import_tracks(path)
            link = self.root / 'link.json'
            link.symlink_to(path)
            with self.assertRaises(ValueError):
                self.people.import_tracks(link)
        invalid = [self.track('bad', [0, 0]), self.track('bad', [float('nan'), 1]),
                   self.track('bad', [1, 0], reference='/outside/person.jpg'),
                   self.track('bad', [1, 0], shot='outside'),
                   self.track('bad', [1, 0], end=13)]
        for row in invalid:
            with self.subTest(row=row), self.assertRaises(ValueError):
                self.ingest([row])

    def test_disable_preserves_edits_and_can_reopen(self):
        self.seed()
        doc = self.work.save({'id': 'film', 'kind': 'film', 'scenes': []})
        self.people.configure(False)
        self.assertEqual(self.people.lanes(), {'enabled': False, 'lanes': []})
        self.assertEqual(self.work.document('film', 1), doc)
        with self.assertRaises(ValueError):
            self.people.match()
        self.people.configure(True)
        self.assertEqual(len(self.people.lanes()['lanes']), 4)

    def test_cli_and_missing_workspace(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            code = dispatch(['people', 'enable', '--workspace', str(self.root)])
        self.assertEqual(code, 0)
        self.assertTrue(json.loads(output.getvalue())['enabled'])
        for argv in (['people', 'import', '--workspace', str(self.root)],
                     ['people', 'review', '--workspace', str(self.root), '--track', 'missing'],
                     ['people', 'status', '--workspace', str(self.root / 'absent')]):
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(dispatch(argv), 1)
        self.assertFalse((self.root / 'absent').exists())


if __name__ == '__main__':
    unittest.main()
