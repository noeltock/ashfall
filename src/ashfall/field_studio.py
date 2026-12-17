#!/usr/bin/env python3
"""Run one local filmmaking workspace without an archive server, external drive or model."""
import argparse
import datetime
import json
import shutil
import sqlite3
from contextlib import nullcontext
import sys
from importlib.util import find_spec
from pathlib import Path

from .field_server import StudioServer
from .paths import PROJECTS
from .field_import import MEDIA, ingest, messages
from .field_jobs import Studio
from .field_store import Workspace, editor_lock
from .doctor import report


def tools():
    return {
        'FFmpeg': bool(shutil.which('ffmpeg')),
        'FFprobe': bool(shutil.which('ffprobe')),
        'Pillow': find_spec('PIL') is not None,
    }


def main():
    if sys.argv[1:2] == ['guide']:
        from .paths import ROOT
        print((ROOT / 'docs/AGENT-CLI.md').read_text(encoding='utf-8'))
        return 0
    if sys.argv[1:2] == ['speech']:
        from .speech import dispatch
        return dispatch(sys.argv[1:])
    if sys.argv[1:2] == ['people']:
        from .people import dispatch
        return dispatch(sys.argv[1:])
    if sys.argv[1:2] == ['protect']:
        from .protect import dispatch
        return dispatch(sys.argv[1:])
    from .commands import COMMANDS, dispatch
    if sys.argv[1:2] and sys.argv[1] in COMMANDS:
        return dispatch(sys.argv[1:])
    parser = argparse.ArgumentParser(prog='ashfall', description=__doc__,
        epilog='Project commands (use COMMAND --help): ' + ', '.join(sorted(COMMANDS | {'guide', 'protect', 'people', 'speech'})))
    parser.add_argument('action', nargs='?', choices=['open', 'demo', 'doctor', 'import'], default='open')
    parser.add_argument('--json', action='store_true', help='Machine-readable results for doctor and import')
    parser.add_argument('--dry-run', action='store_true', help='List the import scope without writing files')
    parser.add_argument('--check', action='store_true', help='Check local tools and exit without opening a workspace')
    parser.add_argument('--workspace', type=Path, help='Folder to open or create')
    parser.add_argument('--port', type=int, help='Local port (8779 by default, a free port with --browser)')
    parser.add_argument('--browser', action='store_true', help='Open the studio in your default browser')
    parser.add_argument('--import-media', type=Path, action='append', default=[], metavar='FILE_OR_FOLDER')
    parser.add_argument('--chat', type=Path, action='append', default=[], help='Telegram JSON or a list of dated messages')
    parser.add_argument('--whisper-model', type=Path, help='Local whisper.cpp model for speech drafts')
    parser.add_argument('--translate', action='store_true', help='Request English speech drafts from whisper.cpp')
    parser.add_argument('--camera-offset', type=int, default=0, metavar='SECONDS',
                        help='Adjust embedded camera timestamps by this many seconds')
    parser.add_argument('--place', default='')
    parser.add_argument('--date', default='', help='Field date (YYYY-MM-DD)')
    parser.add_argument('--sample', action='store_true', help='Create a three-shot practice film in an empty workspace')
    parser.add_argument('--prepare-only', action='store_true', help='Import and exit')
    args = parser.parse_args()
    if args.action == 'demo':
        args.sample = True
    if args.action == 'import':
        args.prepare_only = True
        if not args.import_media and not args.chat:
            parser.error('Choose --import-media or --chat.')
    if args.port is None:
        args.port = 0 if args.browser else 8779
    if not 0 <= args.port <= 65535:
        parser.error('Choose a port between 0 and 65535.')
    if args.workspace is None:
        args.workspace = PROJECTS / ('Practice' if args.sample else 'Studio')
    if args.action == 'doctor' or args.check:
        return report(args.workspace, args.port, args.json)
    if args.dry_run and args.action != 'import':
        parser.error('--dry-run is for import only.')
    missing = [name for name, ready in tools().items() if not ready]
    if args.sample and missing:
        parser.error('The practice film needs ' + ', '.join(missing) + '. See the setup instructions in README.md.')
    if args.date:
        try:
            args.date = datetime.date.fromisoformat(args.date).isoformat()
        except ValueError:
            parser.error('Use --date YYYY-MM-DD.')
    if args.whisper_model and not args.whisper_model.is_file():
        parser.error('Choose an existing local speech model.')
    if args.translate and not args.whisper_model:
        parser.error('--translate needs --whisper-model')
    files = []
    for source in args.import_media:
        source = source.expanduser().resolve()
        if not source.exists():
            parser.error(f'Could not find {source}')
        files.extend(p for p in (sorted(source.rglob('*')) if source.is_dir() else [source])
                     if p.is_file() and not p.is_symlink() and p.suffix.lower() in MEDIA
                     and not p.name.startswith('._') and not (source.is_dir() and p.name.startswith('.'))
                     and not p.resolve().is_relative_to(args.workspace.expanduser().resolve()))
    files = list(dict.fromkeys(files))
    chats = [(file, messages(json.loads(file.read_text(encoding='utf-8-sig')), file.stem)) for file in args.chat]
    summary = dict(ok=True, dry_run=args.dry_run, files=len(files), bytes=sum(f.stat().st_size for f in files),
                   messages=sum(len(rows) for _, rows in chats), prepared=0, errors=[])
    if args.dry_run:
        parent = args.workspace.expanduser().resolve()
        while not parent.exists():
            parent = parent.parent
        # An estimate for planning only. Proxy sizes depend on source bitrate and content.
        estimate = 2 * summary['bytes'] + len(files) * 2 * 1024 ** 2
        free = shutil.disk_usage(parent).free
        summary.update(free_bytes=free, suggested_working_bytes=estimate, space_warning=estimate > free)
        print(json.dumps(summary))
        return 0
    if str(args.workspace.expanduser().resolve()).startswith('/Volumes/'):
        print('Keep a separate backup and leave this drive attached while editing.', file=sys.stderr)
    with nullcontext() if args.prepare_only else editor_lock(args.workspace):
        return open_project(args, summary, files, chats)


def open_project(args, summary, files, chats):
    work = Workspace(args.workspace)
    if args.sample:
        from .field_sample import sample
        sample(work, quiet=args.json)
    for file, rows in chats:
        work.add_sources('messages', rows)
        if not args.json:
            print(f'{len(rows)} messages from {file.name}')
    for file in files:
        try:
            if not args.json:
                print('Preparing', file.name, flush=True)
            ingest(work, file, date=args.date, place=args.place, model=args.whisper_model,
                   translate=args.translate, camera_offset=args.camera_offset)
            summary['prepared'] += 1
        except (ValueError, OSError) as exc:
            if not args.json:
                print(f'{file.name} · {exc}', flush=True)
            summary['errors'].append({'file': file.name, 'error': str(exc)})
    summary['ok'] = not summary['errors']
    if args.prepare_only:
        if args.json:
            print(json.dumps(summary))
        return int(not summary['ok'])
    with StudioServer(Studio(work), args.port) as server:
        print(f'{server.url} · {work.root}', flush=True)
        if args.browser:
            import webbrowser
            from threading import Thread
            Thread(target=webbrowser.open, args=(server.url,), daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


def run():
    try:
        raise SystemExit(main())
    except (OSError, ValueError, sqlite3.Error) as error:
        if '--json' in sys.argv:
            print(json.dumps(dict(ok=False, error=dict(code='startup_failed', message=str(error)))))
            raise SystemExit(1) from None
        print(f'Could not start Ashfall · {error}', file=sys.stderr)
        raise SystemExit(1) from None
