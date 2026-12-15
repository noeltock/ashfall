"""Optional speech drafts and explicit timed-reading exchange, without workspace writes."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import unicodedata


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise ValueError(message)


STAMP = r'(?:\d{2,}:)?[0-5]\d:[0-5]\d[.,]\d{3}'
TIMING = re.compile(r'^(' + STAMP + r')\s+-->\s+(' + STAMP + r')(?:\s+.*)?$')


def seconds(stamp):
    parts = stamp.replace(',', '.').split(':')
    return sum(float(value) * 60 ** i for i, value in enumerate(reversed(parts)))


def validate_cues(value):
    if not isinstance(value, list) or not value:
        raise ValueError('Provide at least one timed cue.')
    result = []
    for i, cue in enumerate(value):
        if not isinstance(cue, dict):
            raise ValueError('Each cue needs start, end and text fields.')
        start, end, text = (cue.get(k) for k in ('start', 'end', 'text'))
        if (type(start) not in (int, float) or type(end) not in (int, float)
                or not math.isfinite(start) or not math.isfinite(end)
                or not 0 <= start < end or not isinstance(text, str) or not text.strip()):
            raise ValueError('Cue timing must be finite and increasing, with nonempty text.')
        result.append({'id': i + 1, 'start': start, 'end': end, 'text': text.strip(), 'draft': True})
    return result


def read_cues(file):
    path = Path(file).expanduser()
    if path.suffix.lower() not in ('.srt', '.vtt'):
        raise ValueError('Use a timed SRT or VTT reading.')
    text = path.read_text(encoding='utf-8-sig').replace('\r\n', '\n').replace('\r', '\n')
    blocks = re.split(r'\n\s*\n', text.strip())
    cues = []
    for block in blocks:
        lines = block.splitlines()
        if not lines:
            continue
        if lines[0].strip() == 'WEBVTT' or lines[0].startswith('WEBVTT '):
            if any('-->' in line for line in lines):
                raise ValueError('Separate the WebVTT header from its first cue with a blank line.')
            continue
        if lines[0] in ('STYLE', 'REGION') or re.match(r'^NOTE(?:\s|$)', lines[0]):
            continue
        index = 0 if '-->' in lines[0] else 1
        if index >= len(lines) or not (match := TIMING.fullmatch(lines[index].strip())):
            raise ValueError('Malformed subtitle block. No cues were imported.')
        cues.append({'start': seconds(match[1]), 'end': seconds(match[2]),
                     'text': '\n'.join(lines[index + 1:])})
    return validate_cues(cues)


def digest(file):
    value = hashlib.sha256()
    with Path(file).expanduser().open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(chunk)
    return value.hexdigest()


def write_json(file, value):
    # Exclusive creation also protects a symlink, a racing writer and a hand-edited report.
    with Path(file).expanduser().open('x', encoding='utf-8') as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2, allow_nan=False)
        stream.write('\n')


def normalized(text):
    return ' '.join(unicodedata.normalize('NFKC', text).casefold().split())


def align(primary, second, translations):
    rows, used_second, used_translation = [], set(), set()
    for cue in primary:
        matched = [c for c in second if min(c['end'], cue['end']) > max(c['start'], cue['start'])]
        english = [c for c in translations if min(c['end'], cue['end']) > max(c['start'], cue['start'])]
        used_second.update(c['id'] for c in matched)
        used_translation.update(c['id'] for c in english)
        same = normalized(cue['text']) == normalized(' '.join(c['text'] for c in matched))
        rows.append({'primary': cue, 'second': matched, 'english_suggestions': english,
                     'status': ('agreement' if same else 'disagreement') if matched else 'missing_second',
                     'draft': True})
    return {'rows': rows, 'unmatched_second': [c for c in second if c['id'] not in used_second],
            'unmatched_english': [c for c in translations if c['id'] not in used_translation]}


def compare(args):
    primary = read_cues(args.primary)
    second = read_cues(args.second) if args.second else []
    translations = read_cues(args.english) if args.english else []
    runner = None
    if args.response:
        response = json.loads(Path(args.response).expanduser().read_text(encoding='utf-8'))
        if (response.get('schema') != 'ashfall.speech.response.v1'
                or response.get('primary_sha256') != digest(args.primary)):
            raise ValueError('Response does not match this primary reading and exchange schema.')
        runner = response.get('runner')
        if not isinstance(runner, str) or not runner.strip():
            raise ValueError('Name the independent runner and model in the response.')
        second = validate_cues(response.get('second_reading'))
        if response.get('english_suggestions'):
            if response.get('translation_language') != 'en':
                raise ValueError('English suggestions must declare translation_language as en.')
            translations = validate_cues(response['english_suggestions'])
    hints = []
    if args.terms:
        terms = json.loads(Path(args.terms).expanduser().read_text(encoding='utf-8'))
        if not isinstance(terms, dict) or any(not isinstance(k, str) or not isinstance(v, str) for k, v in terms.items()):
            raise ValueError('Terminology hints must be a JSON object of phrases and hints.')
        for cue in primary:
            for phrase, hint in terms.items():
                if phrase and re.search(r'(?<!\w)' + re.escape(normalized(phrase)) + r'(?!\w)', normalized(cue['text'])):
                    hints.append({'primary_id': cue['id'], 'phrase': phrase, 'hint': hint, 'draft': True})
    report = {'schema': 'ashfall.speech.comparison.v1', 'draft': True,
              'primary_sha256': digest(args.primary), 'runner': runner,
              'warnings': ['Text agreement does not prove accuracy. Listen in context.',
                           'English language and translation accuracy have not been verified.',
                           'Time overlap is an alignment suggestion, not a word correspondence.'],
              **align(primary, second, translations), 'terminology_hints': hints}
    write_json(args.output, report)
    return {'output': str(args.output), 'draft': True, 'cues': len(primary),
            'disagreements': sum(row['status'] == 'disagreement' for row in report['rows'])}


def request(args):
    primary = read_cues(args.primary)
    audio = Path(args.audio).expanduser()
    if not audio.is_file():
        raise ValueError('Choose a readable audio file for an independent second pass.')
    payload = {'schema': 'ashfall.speech.request.v1', 'draft': True,
               'primary_sha256': digest(args.primary), 'primary_reading': primary,
               'audio': {'name': audio.name, 'sha256': digest(audio)},
               'source_language': args.language, 'target_language': 'en',
               'instructions': ['Listen to the supplied audio independently before comparing the first reading.',
                                'Return timed original-language cues and draft English suggestions.',
                                'Keep uncertainty visible. Do not treat the primary reading as ground truth.',
                                'Return ashfall.speech.response.v1 with this primary_sha256, runner name and model,',
                                'second_reading cues, translation_language en and english_suggestions cues.',
                                'Every cue needs numeric start and end seconds and nonempty text.'],
               'response_example': {'schema': 'ashfall.speech.response.v1',
                                    'primary_sha256': digest(args.primary), 'runner': 'independent model and revision',
                                    'translation_language': 'en', 'draft': True,
                                    'second_reading': [{'start': 0, 'end': 1, 'text': 'Original words'}],
                                    'english_suggestions': [{'start': 0, 'end': 1, 'text': 'English draft'}]}}
    write_json(args.output, payload)
    return {'output': str(args.output), 'draft': True,
            'next': 'Give this request and its matching audio to your chosen runner. Nothing was sent.'}


def whisper(args):
    audio, model = Path(args.audio).expanduser().resolve(), Path(args.model).expanduser().resolve()
    executable = shutil.which(args.executable)
    if not executable or not audio.is_file() or not model.is_file():
        raise ValueError('Provide an installed whisper-cli, readable audio and an existing local model.')
    if not 1 <= args.threads <= 32 or args.timeout <= 0:
        raise ValueError('Use 1 to 32 threads and a positive timeout.')
    folder = Path(args.output).expanduser().resolve()
    folder.mkdir(exist_ok=False)
    base = folder / 'reading.draft'
    command = [executable, '-m', str(model), '-f', str(audio), '-l', args.language,
               '-ng', '-t', str(args.threads), '-osrt', '-of', str(base)]
    if args.translate:
        command.append('-tr')
    if shutil.which('nice'):
        command = ['nice', '-n', '19', *command]
    # Preserve partial artifacts and the log on failure. Never use the input basename as output.
    with (folder / 'runner.log').open('x', encoding='utf-8') as log:
        process = subprocess.run(command, stdout=log, stderr=log, timeout=args.timeout, check=False)
    if process.returncode:
        raise ValueError('whisper-cli failed. Its partial draft and runner.log are preserved in the output folder.')
    subtitle = folder / 'reading.draft.srt'
    cues = read_cues(subtitle)
    write_json(folder / 'receipt.json', {'draft': True, 'runner': 'whisper.cpp',
               'task': 'english_translation' if args.translate else 'transcription',
               'model_sha256': digest(model), 'audio_sha256': digest(audio), 'cues': len(cues)})
    return {'draft': True, 'output': str(subtitle), 'cues': len(cues)}


def dispatch(argv):
    parser = Parser(prog='ashfall speech', description='Compare optional speech drafts without changing saved captions.')
    subs = parser.add_subparsers(dest='action', required=True, parser_class=Parser)
    p = subs.add_parser('compare', help='Align timed readings and English draft suggestions')
    p.add_argument('--primary', required=True)
    other = p.add_mutually_exclusive_group()
    other.add_argument('--second')
    other.add_argument('--response')
    p.add_argument('--english')
    p.add_argument('--terms')
    p.add_argument('--output', required=True)
    p = subs.add_parser('request', help='Prepare a file exchange for an independent runner')
    p.add_argument('--primary', required=True)
    p.add_argument('--audio', required=True)
    p.add_argument('--language', default='auto')
    p.add_argument('--output', required=True)
    p = subs.add_parser('whisper', help='Run an already installed local whisper.cpp model')
    p.add_argument('--audio', required=True)
    p.add_argument('--model', required=True)
    p.add_argument('--executable', default='whisper-cli')
    p.add_argument('--language', default='auto')
    p.add_argument('--translate', action='store_true')
    p.add_argument('--threads', type=int, default=2)
    p.add_argument('--timeout', type=int, default=3600)
    p.add_argument('--output', required=True, help='A new directory for drafts and runner log')
    try:
        if not argv or argv[0] != 'speech':
            raise ValueError('Expected the speech command.')
        args = parser.parse_args(argv[1:])
        if args.action == 'compare' and args.response:
            if args.english:
                raise ValueError('Use response English suggestions or a separate English reading, not both.')
        result = {'compare': compare, 'request': request, 'whisper': whisper}[args.action](args)
        print(json.dumps({'ok': True, **result}, ensure_ascii=False))
        return 0
    except SystemExit as exc:
        return int(exc.code)
    except (ValueError, OSError, TypeError, AttributeError, subprocess.SubprocessError) as exc:
        print(json.dumps({'ok': False, 'draft': True, 'error': str(exc)}, ensure_ascii=False))
        return 1
