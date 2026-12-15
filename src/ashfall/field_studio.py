#!/usr/bin/env python3
"""Run one local filmmaking workspace without an archive server, external drive or model."""
import argparse
import datetime
import json
import shutil
import sys
from importlib.util import find_spec
from http.server import ThreadingHTTPServer
from pathlib import Path

from .field_http import StudioHandler
from .paths import PROJECTS
from .field_import import MEDIA, ingest, messages
from .field_jobs import Studio
from .field_store import Workspace


def tools():
    return {
        'FFmpeg': bool(shutil.which('ffmpeg')),
        'FFprobe': bool(shutil.which('ffprobe')),
        'Pillow': find_spec('PIL') is not None,
    }


def main():
    parser = argparse.ArgumentParser(prog='ashfall', description=__doc__)
    parser.add_argument('--check', action='store_true', help='Check local tools and exit without opening a workspace')
    parser.add_argument('--workspace', type=Path, default=PROJECTS / 'Studio')
    parser.add_argument('--port', type=int, default=8779)
    parser.add_argument('--import-media', type=Path, action='append', default=[], metavar='FILE_OR_FOLDER')
    parser.add_argument('--chat', type=Path, action='append', default=[], help='Telegram JSON or a list of dated messages')
    parser.add_argument('--whisper-model', type=Path, help='Local whisper.cpp model for speech drafts')
    parser.add_argument('--translate', action='store_true', help='Request English speech drafts from whisper.cpp')
    parser.add_argument('--place', default='')
    parser.add_argument('--date', default='', help='Field date (YYYY-MM-DD)')
    parser.add_argument('--sample', action='store_true', help='Create a fictional practice film in an empty workspace')
    parser.add_argument('--prepare-only', action='store_true', help='Import and exit')
    args = parser.parse_args()
    missing = [name for name, ready in tools().items() if not ready]
    if args.check:
        for name, ready in tools().items():
            print(name, 'ready' if ready else 'missing', sep=' · ')
        print('Speech drafts · ' + ('whisper-cli found' if shutil.which('whisper-cli') else 'optional, supply SRT or VTT instead'))
        return int(bool(missing))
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
    work = Workspace(args.workspace)
    if args.sample:
        from .field_sample import sample
        sample(work)
    for file in args.chat:
        rows = messages(json.loads(file.read_text(encoding='utf-8-sig')), file.stem)
        work.add_sources('messages', rows)
        print(f'{len(rows)} messages from {file.name}')
    failures = 0
    for source in args.import_media:
        if not source.exists():
            parser.error(f'Could not find {source}')
        files = sorted(source.rglob('*')) if source.is_dir() else [source]
        for file in files:
            if not file.is_file() or file.suffix.lower() not in MEDIA or file.resolve().is_relative_to(work.root):
                continue
            try:
                print('Preparing', file.name, flush=True)
                ingest(work, file, date=args.date, place=args.place, model=args.whisper_model, translate=args.translate)
            except (ValueError, OSError) as exc:
                print(f'{file.name} · {exc}', flush=True)
                failures += 1
    if args.prepare_only:
        return int(bool(failures))
    with ThreadingHTTPServer(('127.0.0.1', args.port), StudioHandler) as server:
        server.studio = Studio(work)
        print(f'http://127.0.0.1:{server.server_port}/field/ · {work.root}', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


def run():
    try:
        raise SystemExit(main())
    except (OSError, ValueError) as error:
        print(f'Could not start Ashfall · {error}', file=sys.stderr)
        raise SystemExit(1) from None
