"""Speech exchange checks with fictional cues and no model execution."""
from contextlib import redirect_stdout
import hashlib
from io import StringIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from ashfall import speech


class SpeechTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.primary = self.root / 'primary.srt'
        self.primary.write_text('1\n00:00:00,000 --> 00:00:02,000\nНе тут.\n\n2\n00:00:04,000 --> 00:00:05,000\nТак.\n')

    def invoke(self, *args):
        stream = StringIO()
        with redirect_stdout(stream):
            code = speech.dispatch(['speech', *map(str, args)])
        return code, json.loads(stream.getvalue())

    def test_alignment_preserves_split_extra_and_disagreement(self):
        second = self.root / 'second.vtt'
        second.write_text('WEBVTT\n\nNOTE synthetic\n\na\n00:00.000 --> 00:01.000 align:start\nНе\n\nb\n00:01.000 --> 00:02.000\nтут.\n\nc\n00:04.000 --> 00:05.000\nНі.\n\nd\n00:08.000 --> 00:09.000\nДалі.\n')
        english = self.root / 'english.srt'
        english.write_text('1\n00:00:00,000 --> 00:00:02,000\nNot here.\n\n2\n00:00:07,000 --> 00:00:08,000\nAn extra suggestion.\n')
        output = self.root / 'comparison.json'
        code, _ = self.invoke('compare', '--primary', self.primary, '--second', second,
                              '--english', english, '--output', output)
        self.assertEqual(code, 0)
        report = json.loads(output.read_text())
        self.assertEqual([r['status'] for r in report['rows']], ['agreement', 'disagreement'])
        self.assertEqual(report['unmatched_second'][0]['text'], 'Далі.')
        self.assertEqual(len(report['unmatched_english']), 1)
        self.assertTrue(report['rows'][0]['english_suggestions'][0]['draft'])
        self.assertEqual(len(report['rows'][0]['second']), 2)

    def test_exchange_and_stale_response(self):
        audio = self.root / 'fictional.wav'
        audio.write_bytes(b'fictional audio placeholder, not a model fixture')
        request = self.root / 'request.json'
        code, _ = self.invoke('request', '--primary', self.primary, '--audio', audio, '--output', request)
        self.assertEqual(code, 0)
        data = json.loads(request.read_text())
        self.assertNotIn(str(self.root), request.read_text())
        self.assertEqual(data['audio']['sha256'], hashlib.sha256(audio.read_bytes()).hexdigest())
        response = self.root / 'response.json'
        response.write_text(json.dumps(data['response_example']))
        code, _ = self.invoke('compare', '--primary', self.primary, '--response', response,
                              '--output', self.root / 'accepted.json')
        self.assertEqual(code, 0)
        self.primary.write_text(self.primary.read_text() + '\n')
        code, _ = self.invoke('compare', '--primary', self.primary, '--response', response,
                              '--output', self.root / 'stale.json')
        self.assertEqual(code, 1)
        self.assertFalse((self.root / 'stale.json').exists())

    def test_existing_file_and_input_are_never_overwritten(self):
        before = self.primary.read_bytes()
        code, _ = self.invoke('compare', '--primary', self.primary, '--output', self.primary)
        self.assertEqual(code, 1)
        self.assertEqual(self.primary.read_bytes(), before)

    def test_malformed_or_invalid_cues_are_rejected(self):
        for text in ('not subtitles', '1\n00:00:05,000 --> 00:00:02,000\nBad',
                     '1\n00:00:00,000 --> 00:00:01,000\nOkay\n\nbroken'):
            with self.subTest(text=text):
                self.primary.write_text(text)
                with self.assertRaises(ValueError):
                    speech.read_cues(self.primary)
        for start in (float('nan'), float('inf'), True, -1):
            with self.assertRaises(ValueError):
                speech.validate_cues([{'start': start, 'end': 3, 'text': 'Draft'}])

    def test_terms_are_hints_and_do_not_replace_caption(self):
        terms = self.root / 'terms.json'
        terms.write_text(json.dumps({'так': 'May mean yes or so depending on context', 'та': 'No substring match'}))
        output = self.root / 'terms-report.json'
        code, _ = self.invoke('compare', '--primary', self.primary, '--terms', terms, '--output', output)
        self.assertEqual(code, 0)
        report = json.loads(output.read_text())
        self.assertEqual(len(report['terminology_hints']), 1)
        self.assertEqual(report['rows'][1]['primary']['text'], 'Так.')
        self.assertEqual(report['rows'][1]['status'], 'missing_second')

    def test_whisper_uses_cpu_only_local_model_and_new_folder(self):
        audio, model = self.root / 'audio.wav', self.root / 'model.bin'
        audio.write_bytes(b'synthetic')
        model.write_bytes(b'not model weights')
        folder = self.root / 'whisper'
        def fake_run(command, **kwargs):
            self.assertIn('-ng', command)
            self.assertIn('-tr', command)
            self.assertNotIn('shell', kwargs)
            (folder / 'reading.draft.srt').write_bytes(self.primary.read_bytes())
            return type('Result', (), {'returncode': 0})()
        with patch.object(speech.shutil, 'which', side_effect=lambda name: name), patch.object(speech.subprocess, 'run', side_effect=fake_run) as run:
            code, _ = self.invoke('whisper', '--audio', audio, '--model', model, '--output', folder, '--translate')
            self.assertEqual(code, 0)
            self.assertTrue(json.loads((folder / 'receipt.json').read_text())['draft'])
            code, _ = self.invoke('whisper', '--audio', audio, '--model', model, '--output', folder)
            self.assertEqual(code, 1)
            self.assertEqual(run.call_count, 1)


if __name__ == '__main__':
    unittest.main()
