"""Guidance is contextual and read-only across project preference layers."""
import json
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace

from ashfall.field_knowledge import catalogue, shelf
from ashfall.field_store import Workspace


class Knowledge(unittest.TestCase):
    def studio(self, folder, knowledge=None):
        work = Workspace(folder)
        if knowledge is not None:
            work.save({'kind': 'settings', 'id': 'settings', 'knowledge': knowledge})
        return SimpleNamespace(work=work, bridge=None)

    def test_handbook_is_available_offline_and_results_are_sections(self):
        with tempfile.TemporaryDirectory() as folder:
            studio = self.studio(folder)
            data = shelf(studio, 'opening ending')
            self.assertGreaterEqual(data['count'], 6)
            self.assertFalse(any(p['enabled'] for p in data['packs']))
            matches = data['matches']
            self.assertTrue(matches)
            self.assertTrue(all(m['category'] == 'handbook' for m in matches))
            self.assertGreater(len([m for m in matches if m['book'] == '02-openings-and-endings']), 1)
            self.assertEqual(studio.work.docs(), [])

    def test_independent_packs_and_removal_leave_captions_unchanged(self):
        with tempfile.TemporaryDirectory() as folder:
            packs = {p['id']: p['version'] for p in catalogue()}
            studio = self.studio(folder, {'packs': packs})
            cut = studio.work.save({'kind': 'film', 'id': 'cut', 'scenes': [{'line': 'My typed caption'}]})
            before = studio.work.docs()
            results = shelf(studio, 'cells flight collar unblocking')['matches']
            self.assertEqual({m['pack'] for m in results if m['pack']}, set(packs))
            self.assertEqual(studio.work.docs(), before)
            self.assertTrue(any('Counterexample' in m['text'] for m in results))
            settings = next(d for d in before if d['id'] == 'settings')
            studio.work.save(dict(settings, knowledge={'packs': {}}))
            self.assertFalse(any(m['category'] == 'terminology' for m in shelf(studio, 'cells flight')['matches']))
            self.assertEqual(studio.work.document('cut', cut['rev']), cut)

    def test_local_preference_wins_and_other_reading_remains_visible(self):
        with tempfile.TemporaryDirectory() as folder:
            studio = self.studio(folder, {'packs': {}, 'profile': {'opening': 5}})
            root = Path(folder) / 'knowledge'
            root.mkdir()
            (root / 'organization.json').write_text(json.dumps({'profile': {'opening': 3},
                'packs': {'animal-rescue-and-care': '1.0.0'}}))
            self.assertFalse(any(p['enabled'] for p in shelf(studio)['packs']))
            (root / 'profile.json').write_text(json.dumps({'opening': 7, 'words': False,
                'packs': {'animal-rescue-and-care': '0.9.0'},
                'terminology': {'rescue-crate': 'Use travel crate in our draft when cells refers to an enclosure.'}}))
            data = shelf(studio, 'cells')
            self.assertEqual(data['profile']['opening'], 7)
            self.assertNotIn('words', data['profile'])
            first = data['matches'][0]
            self.assertEqual(first['key'], 'rescue-crate')
            self.assertTrue(first['override'])
            self.assertIn('Pack context for comparison', first['text'])
            self.assertIn('laboratory', first['text'])
            pack = next(p for p in data['packs'] if p['id'] == 'animal-rescue-and-care')
            self.assertTrue(pack['updateAvailable'])
            self.assertFalse(data['packsEditable'])

    def test_picture_review_uses_craft_without_project_anecdotes_or_terms(self):
        with tempfile.TemporaryDirectory() as folder:
            studio = self.studio(folder, {'packs': {'animal-rescue-and-care': '1.0.0'}})
            root = Path(folder) / 'knowledge'
            root.mkdir()
            (root / 'private-film.md').write_text('# Opening\nA previous film ended with a different subject leaving the building.')
            (root / 'handbook').mkdir()
            (root / 'handbook' / 'local-craft.md').write_text('# Opening\nTry a longer opening when the new action takes time to become clear.')
            data = shelf(studio, 'opening crate', general_only=True)
            self.assertTrue(all(m['category'] == 'handbook' for m in data['matches']))
            self.assertEqual(data['matches'][0]['book'], 'local-craft')
            self.assertNotIn('private-film', [m['book'] for m in data['matches']])

    def test_invalid_settings_and_symlink_notes_do_not_break_search(self):
        with tempfile.TemporaryDirectory() as folder:
            studio = self.studio(folder, {'packs': [], 'profile': 'invalid'})
            root = Path(folder) / 'knowledge'
            root.mkdir()
            (root / 'profile.json').write_text('[]')
            (root / 'secret.md').symlink_to(Path(folder) / 'studio.sqlite3')
            data = shelf(studio, 'opening')
            self.assertTrue(data['matches'])
            self.assertEqual(data['skipped'], 1)
            self.assertFalse(any(p['enabled'] for p in data['packs']))
