"""Fictional camera and late-upload cases for the local field log."""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from ashfall.field_days import camera_metadata, coordinates, filming_day
from ashfall.field_import import ingest
from ashfall.field_store import Workspace


class FieldDays(unittest.TestCase):
    def test_offset_crosses_midnight_and_keeps_disagreeing_evidence(self):
        metadata = camera_metadata({'format': {'tags': {
            'creation_time': '2025-06-09T00:30:00Z', 'location': '+00.0000+000.0000/'}}})
        day = filming_day(metadata, '2025-06-09', camera_offset=-7200)
        self.assertEqual(day['date'], '2025-06-08')
        self.assertEqual(day['filmedAt'], '2025-06-08T22:30:00+00:00')
        self.assertEqual(day['cameraTime'], '2025-06-09T00:30:00+00:00')
        self.assertTrue(day['dateAmbiguous'])
        self.assertEqual(day['gps']['latitude'], 0)
        self.assertIsNone(coordinates('+91.0000+000.0000/'))
        self.assertIsNone(coordinates('not a coordinate'))

    def test_timezone_is_retained_and_multiple_camera_dates_remain_visible(self):
        metadata = camera_metadata({'format': {'tags': {
            'creation_time': '2025-06-08T22:30:00Z',
            'com.apple.quicktime.creationdate': '2025-06-09T00:30:00+02:00'}},
            'streams': [{'tags': {'location': '+00.0000+000.0000/'}}]})
        day = filming_day(metadata)
        self.assertEqual(day['date'], '2025-06-09')
        self.assertEqual(day['cameraTime'], '2025-06-09T00:30:00+02:00')
        self.assertTrue(day['dateAmbiguous'])
        self.assertTrue(any('2025-06-08T22:30:00+00:00' in evidence for evidence in day['dateEvidence']))
        self.assertEqual(day['gps']['longitude'], 0)

    def test_manual_and_legacy_dates_survive_reimport(self):
        metadata = {'times': ['2025-06-09T00:30:00+00:00']}
        manual = filming_day(metadata, manual='2025-06-07', camera_offset=-7200)
        self.assertEqual(filming_day(metadata, previous=manual)['date'], '2025-06-07')
        self.assertEqual(filming_day(metadata, previous={'date': '2025-06-06'})['date'], '2025-06-06')
        for value in (1.5, True, '10'):
            with self.assertRaises(ValueError):
                filming_day(metadata, camera_offset=value)
        with self.assertRaises(ValueError):
            filming_day(metadata, manual='2025-02-30')

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'requires FFmpeg')
    def test_reimport_updates_clock_without_changing_identity_or_saved_work(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'camera.mov'
            subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-f', 'lavfi', '-i',
                            'color=blue:size=160x90:rate=24:duration=1', '-metadata',
                            'creation_time=2025-06-09T00:30:00Z', '-c:v', 'libx264', str(source)], check=True)
            work = Workspace(Path(folder) / 'workspace')
            first = ingest(work, source)
            annotation = work.save({'id': 'day-edit', 'kind': 'annotation', 'shot': first['id'], 'date': '2025-06-07'})
            cut = work.save({'id': 'film', 'kind': 'film', 'scenes': [
                {'shot': first['id'], 'source': first['id'], 'in': .1, 'out': .8, 'line': 'Typed line'}]})
            second = ingest(work, source, camera_offset=-7200)
            self.assertEqual(first['id'], second['id'])
            self.assertEqual(first['date'], '2025-06-09')
            self.assertEqual(second['date'], '2025-06-08')
            self.assertEqual(work.document('day-edit', 1), annotation)
            self.assertEqual(work.document('film', 1), cut)
            self.assertEqual(len(work.sources('shots')), 1)
            self.assertTrue(source.is_file())

    @unittest.skipUnless(shutil.which('node'), 'requires Node')
    def test_library_late_upload_conflicts_duplicates_and_manual_correction(self):
        root = Path(__file__).resolve().parents[1]
        module = (root / 'app/field/library.js').as_uri()
        script = r'''
import assert from 'node:assert/strict';
const {library, dayOf} = await import(MODULE);
const store = {get: () => null, list: kind => kind === 'annotation' ?
  [{shot:'corrected', date:'2025-06-07'}] : []};
const data = {shots:[
  {id:'camera', file:'one.mov', date:'2025-06-08', dateBasis:'camera'},
  {id:'corrected', file:'two.mov', date:'2025-06-08', manualDate:'2025-06-06'},
  {id:'duplicate-a', file:'repeat.mov', date:'2025-06-08'},
  {id:'duplicate-b', file:'repeat.mov', date:'2025-06-08'},
  {id:'duplicate-chat', file:'many.mov', date:'2025-06-08'}
], messages:[
  {id:'late', file:'one.mov', date:'2025-06-11', suggested:'2025-06-09', text:'Crossing'},
  {id:'repeat', file:'repeat.mov', date:'2025-06-11'},
  {id:'many-a', file:'many.mov', date:'2025-06-11'},
  {id:'many-b', file:'many.mov', date:'2025-06-11'}
]};
const lib = library(data, store);
assert.equal(dayOf(lib.shots.get('camera')), '2025-06-08');
assert.equal(lib.shots.get('camera').posted, '2025-06-11');
assert.ok(lib.shots.get('camera').dayAmbiguous);
assert.equal(dayOf(lib.shots.get('corrected')), '2025-06-07');
assert.ok(lib.days.get('2025-06-08').messages.some(m => m.id === 'late'));
assert.ok(lib.days.get('2025-06-11').messages.some(m => m.id === 'late'));
for (const id of ['duplicate-a','duplicate-b','duplicate-chat']) {
  assert.equal(lib.shots.get(id).message, undefined);
  assert.ok(lib.shots.get(id).dayAmbiguous);
}
assert.equal(data.shots[0].message, undefined);
'''.replace('MODULE', json.dumps(module))
        subprocess.run(['node', '--input-type=module', '-e', script], check=True)
