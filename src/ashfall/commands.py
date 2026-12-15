"""Small JSON command surface over the same workspace services as the editor."""
import argparse
import copy
import json
from pathlib import Path
import sqlite3
import subprocess
import time
import unicodedata
import uuid

from .field_jobs import Studio
from .field_screen import inspect
from .field_store import Conflict, Workspace
from .interchange import export_project, import_project

COMMANDS = frozenset(('projects', 'search', 'draft', 'export', 'inspect-export',
                      'project-export', 'project-import'))


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise ValueError(message)


def parser(command):
    value = Parser(prog='ashfall ' + command)
    value.add_argument('--workspace', required=True)
    if command in ('draft', 'export', 'project-export'):
        value.add_argument('--id', required=True)
        value.add_argument('--rev', type=int, required=True)
    if command == 'draft':
        value.add_argument('--title')
        value.add_argument('--opening', type=int, metavar='SHOT',
                           help='Move a numbered shot and its sound to the front of the copy')
    elif command == 'search':
        value.add_argument('--query', required=True)
        value.add_argument('--mode', choices=('text', 'pictures'), default='text')
        value.add_argument('--limit', type=int, default=24)
    elif command == 'inspect-export':
        value.add_argument('--id', required=True)
    elif command == 'project-export':
        value.add_argument('--destination', required=True)
    elif command == 'project-import':
        value.add_argument('--source', required=True)
    return value


def normalized(value):
    return unicodedata.normalize('NFKC', value).casefold()


def text_search(work, query, limit):
    terms = normalized(query).split()
    if not terms or not 1 <= limit <= 200:
        raise ValueError('Provide a query and a limit between 1 and 200.')
    hits = []
    def matches(text):
        text = normalized(text)
        return all(t in text for t in terms)
    for row in work.sources('shots'):
        summary = ' '.join(str(row.get(k) or '') for k in ('title', 'file', 'place', 'description', 'tags'))
        if matches(summary):
            hits.append({'kind': 'shot', 'id': row['id'], 'at': row.get('in', 0),
                         'end': row.get('out', row['duration']), 'text': summary.strip()})
        for line in row.get('lines', []):
            if len(line) >= 3 and matches(str(line[1])):
                hits.append({'kind': 'speech', 'id': row['id'], 'at': line[0],
                             'end': line[2], 'text': line[1]})
    for row in work.sources('messages'):
        if matches(row.get('text', '')):
            hits.append({'kind': 'message', 'id': row['id'], 'posted': row.get('posted'), 'text': row['text']})
    for doc in work.docs():
        if matches(' '.join(str(doc.get(k) or '') for k in ('title', 'brief'))):
            hits.append({'kind': 'document', 'id': doc['id'], 'rev': doc['rev'], 'text': doc.get('title', '')})
    return {'mode': 'text', 'query': query, 'count': len(hits), 'hits': hits[:limit]}


def execute(command, args, work):
    if command == 'projects':
        return {'projects': [d for d in work.docs() if d['kind'] in ('film', 'note', 'selects')],
                'exports': Studio(work).versions()}
    if command == 'search':
        if args.mode == 'text':
            return text_search(work, args.query, args.limit)
        if not 1 <= args.limit <= 200 or not args.query.strip():
            raise ValueError('Provide a query and a limit between 1 and 200.')
        studio = Studio(work)
        studio.catalog()
        result = studio.find({'queries': [args.query]})
        result['groups'] = [g[:args.limit] for g in result['groups']]
        return dict(result, mode='pictures')
    if command == 'draft':
        original = work.document(args.id, args.rev)
        if original['kind'] not in ('film', 'note', 'selects'):
            raise ValueError('Choose an editable project.')
        latest = next(d for d in work.docs() if d['id'] == args.id)
        if latest['rev'] != args.rev:
            raise Conflict('The project changed. List projects and choose its current revision.')
        doc = copy.deepcopy(original)
        if args.opening is not None:
            index = args.opening - 1
            scenes = doc['scenes']
            if doc['kind'] != 'film' or not 0 <= index < len(scenes) or not scenes[index].get('shot'):
                raise ValueError('Choose an existing film shot, numbered from 1.')
            if index and any(s.get('locked') or s.get('voice') for s in scenes[:index + 1]):
                raise ValueError('This move would disturb a locked shot or narration. Make a plain draft instead.')
            scenes.insert(0, scenes.pop(index))
        doc.update(id=uuid.uuid4().hex, rev=0, parent=original.get('parent') or args.id)
        doc.pop('saved', None)
        doc['title'] = args.title or (original.get('title') or 'Untitled') + ' — draft'
        return {'document': work.save(doc, based_on=(args.id, args.rev)), 'origin': {'id': args.id, 'rev': args.rev}}
    if command == 'export':
        job = Studio(work).export(args.id, args.rev)
        while job['state'] == 'rendering':
            time.sleep(.1)
        if job['state'] != 'done':
            raise ValueError(job.get('error', 'Export failed.'))
        receipt = next(v for v in work.exports() if v['id'] == job['id'])
        return {'export': receipt, 'path': str(work.root / 'exports' / (job['id'] + '.mp4'))}
    if command == 'inspect-export':
        receipt = next((v for v in work.exports() if v['id'] == args.id), None)
        if not receipt:
            raise ValueError('Choose an existing export ID.')
        return {'export': receipt, 'measurement': inspect(Studio(work), args.id)}
    if command == 'project-export':
        return export_project(work, args.id, args.rev, args.destination)
    if command == 'project-import':
        return import_project(work, args.source)
    raise ValueError('Unknown agent command.')


def dispatch(argv):
    command = argv[0] if argv else ''
    try:
        if command not in COMMANDS:
            raise ValueError('Unknown agent command.')
        args = parser(command).parse_args(argv[1:])
        root = Path(args.workspace).expanduser().resolve()
        # Discovery and mistakes must not create a workspace implicitly.
        if command != 'project-import' and not (root / 'studio.sqlite3').is_file():
            raise ValueError('No workspace here. Create or open one first.')
        result = execute(command, args, Workspace(root))
        print(json.dumps({'ok': True, 'command': command, **result}, ensure_ascii=False, allow_nan=False))
        return 0
    except (ValueError, OSError, sqlite3.Error, KeyError, TypeError, AttributeError, IndexError, RuntimeError, subprocess.SubprocessError) as exc:
        code = 'revision_conflict' if isinstance(exc, Conflict) else 'command_failed'
        print(json.dumps({'ok': False, 'command': command,
                          'error': {'code': code, 'message': str(exc)}}, ensure_ascii=False))
        return 1
