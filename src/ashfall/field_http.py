"""Shared byte-range serving and the local studio API. No user-supplied filesystem paths."""
import gzip
import json
import re
import shutil
import subprocess
import uuid
from http.server import SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .field_import import ingest, messages, subtitles, MEDIA
from .field_store import Conflict, encode

from .paths import PROJECTS, ROOT
LOOPBACK = ('127.0.0.1', 'localhost')


def loopback(value):
    try:
        return urlsplit('//' + value).hostname in LOOPBACK
    except ValueError:
        return False


class StudioHandler(SimpleHTTPRequestHandler):
    standalone = True
    # The local agent guide should also open as readable text in a browser.
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.md': 'text/plain; charset=utf-8'}

    def parse_request(self):
        if not super().parse_request():
            return False
        if not loopback(self.headers.get('Host', '')):
            self.send_error(403, 'Host must be 127.0.0.1 or localhost')
            return False
        return True

    @property
    def studio(self):
        return self.server.studio

    def translate_path(self, path):
        route = urlsplit(path).path
        if self.standalone and route == '/field/start.md':
            return str(ROOT / 'app/field/start.md')
        if self.standalone and not (ROOT / 'dist/field/index.html').is_file():
            # Browser-native modules let a filmmaker start without a Node toolchain.
            if route in ('/field/', '/field/index.html'):
                return str(ROOT / 'app/field/index.html')
            if re.fullmatch(r'/field/[a-z]+\.(?:css|js)', route) or route in (
                    '/shared/shell.css', '/shared/tokens.css', '/shared/components.css',
                    '/shared/afterprint.svg', '/shared/favicon.svg',
                    '/shared/icons.js', '/shared/time.js', '/shared/query.js'):
                file = ROOT / 'app' / route[1:]
                if file.is_file() and not file.is_symlink():
                    return str(file)
        if route in ('/', '/field/', '/field/index.html'):
            return str(ROOT / 'dist/field/index.html')
        if re.fullmatch(r'/assets/[\w.-]+\.(?:js|css|woff2|svg)', route):
            return str(ROOT / 'dist' / route[1:])
        return str(self.studio.media(route) or ROOT / 'dist/__missing__')

    def do_GET(self):
        if self.path == '/field' or (self.path == '/' and self.standalone):
            self.send_response(302)
            self.send_header('Location', '/field/')
            self.end_headers()
            return
        if self.path.startswith('/api/field/'):
            return self.field_api(False)
        return super().do_GET()

    def do_POST(self):
        if not self.path.startswith('/api/field/'):
            return self.send_error(404)
        self.field_api(True)

    def reply(self, data, status=200):
        body = encode(data).encode()
        self.send_response(status)
        if len(body) > 65536 and 'gzip' in self.headers.get('Accept-Encoding', ''):
            body = gzip.compress(body, compresslevel=2)
            self.send_header('Content-Encoding', 'gzip')
            self.send_header('Vary', 'Accept-Encoding')
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def field_api(self, write):
        try:
            route = urlsplit(self.path)
            query = {k: v[0] for k, v in parse_qs(route.query).items()}
            action = route.path.removeprefix('/api/field/')
            studio = self.studio
            sample = self.standalone and getattr(self.server, 'sample', False)
            if write:
                origin = self.headers.get('Origin')
                if (origin and origin != 'http://' + self.headers.get('Host', '')) or self.headers.get('X-Studio') != '1':
                    return self.reply({'error': 'Open the studio on this computer.'}, 403)
                length = int(self.headers.get('Content-Length', '0'))
                if action == 'import':
                    with studio.import_lock:
                        return self.reply(self.receive_file(query, length))
                if not 0 < length <= 4 * 1024 * 1024 or self.headers.get_content_type() != 'application/json':
                    raise ValueError('Expected a JSON draft of up to 4 MB.')
                data = json.loads(self.rfile.read(length))
                if not isinstance(data, dict):
                    raise ValueError('Expected a draft.')
                if action == 'new-project' and sample:
                    return self.reply({'url': self.server.start_project(data.get('name'))})
                if action == 'direct':
                    from .field_director import direct
                    return self.reply(direct(studio, data))
                if action == 'inspect':
                    from .field_screen import inspect
                    return self.reply(inspect(studio, data['id']))
                if action == 'index-pictures':
                    return self.reply(studio.index_imports())
                if action == 'find':
                    return self.reply(studio.find(data))
                if action == 'save':
                    return self.reply(studio.work.save(data))
                if action == 'export':
                    return self.reply(studio.export(data['id'], data['rev']))
                if action == 'preview':
                    return self.reply(studio.preview(data['id'], True))
            elif action == 'voiceover':
                return self.reply({'suggested': studio.voiceover(query['id'])})
            elif action in ('frame', 'export-frame'):
                if action == 'export-frame':
                    from .field_director import screening, stamp, thumbnail
                    path, _ = screening(studio, query['id'])
                    at = float(query['at'])
                    if not 0 <= at <= 86400:
                        raise ValueError('Choose a frame in the film.')
                    image = thumbnail(path, round(at, 4), stamp(path))
                else:
                    image = studio.frame(query['id'], float(query['at']))
                self.send_response(200)
                self.send_header('Content-Type', 'image/jpeg')
                self.send_header('Content-Length', str(len(image)))
                self.send_header('Cache-Control', 'private, no-store' if action == 'export-frame' or studio.archive_shots.get(query['id'], {}).get('rec')
                                 else 'private, max-age=60')
                self.end_headers()
                self.wfile.write(image)
                return
            elif action == 'wave':
                return self.reply(studio.wave(query['id']))
            elif action == 'picture-job':
                return self.reply(studio.picture_job)
            elif action == 'pictures':
                from . import field_vision
                sources = studio.picture_indexes()
                if query.get('playable') and studio.bridge:
                    sources = {folder: list(studio.bridge.playable_pictures(group)) for folder, group in sources.items()}
                info = {key: value for folder, allowed in sources.items()
                        for key, value in field_vision.properties(folder).items() if key in allowed}
                return self.reply({'installed': field_vision.installed(), 'frames': info,
                                   'sources': [key for group in sources.values() for key in group]})
            elif action == 'preferences':
                from .field_preferences import preferences
                return self.reply(preferences(studio))
            elif action == 'knowledge':
                from .field_knowledge import shelf
                return self.reply(shelf(studio, query.get('q', '').strip(), query.get('story', '').strip()))
            elif action == 'workspace':
                from .field_director import weights
                from .field_render import destinations
                project = self.server.project if sample else None
                return self.reply({'docs': studio.work.docs(), 'archive': bool(studio.bridge), 'director': bool(weights()),
                                   'sample': sample, 'projectUrl': project.url if project else '',
                                   'projectDirectory': str(PROJECTS) if sample else '',
                                   'ffmpeg': bool(shutil.which('ffmpeg') and shutil.which('ffprobe')), 'job': studio.job,
                                   'destinations': destinations()})
            elif action == 'catalog':
                return self.reply(studio.catalog())
            elif action == 'versions':
                return self.reply(studio.versions())
            elif action == 'job':
                return self.reply(studio.job)
            elif action == 'preview':
                return self.reply(studio.preview(query['id']))
            elif action == 'earlier':
                return self.reply(studio.work.earlier(query['id'], int(query['before'])))
            elif action == 'revision':
                return self.reply(studio.work.document(query['id'], int(query['rev'])))
            return self.reply({'error': 'Unknown studio action.'}, 404)
        except Conflict as exc:
            self.reply({'error': str(exc)}, 409)
        except (KeyError, TypeError, ValueError, OverflowError) as exc:
            self.reply({'error': str(exc) or 'Check this file and try again.'}, 400)
        except (OSError, RuntimeError, subprocess.SubprocessError) as exc:
            self.reply({'error': str(exc)[:250]}, 503)

    def receive_file(self, query, length):
        work = self.studio.work
        name = Path(query['name']).name
        ext = Path(name).suffix.lower()
        if not 0 < length <= 32 * 1024 ** 3:
            raise ValueError('Choose a nonempty file up to 32 GB.')
        if ext in ('.json', '.srt', '.vtt'):
            if length > 64 * 1024 ** 2:
                raise ValueError('Choose a chat or transcript under 64 MB.')
            text = self.rfile.read(length).decode('utf-8-sig')
            if ext == '.json':
                items = messages(json.loads(text), Path(name).stem)
                work.add_sources('messages', items)
                return {'messages': len(items)}
            shots = [s for s in work.sources('shots') if Path(s['file']).stem == Path(name).stem]
            if len(shots) != 1:
                raise ValueError('Match the subtitle filename to exactly one recording in the library.')
            work.add_sources('shots', [dict(shots[0], lines=subtitles(text))])
            return {'id': shots[0]['id']}
        if ext not in MEDIA:
            raise ValueError('Choose media, chat JSON or a matching SRT or VTT file.')
        incoming = work.root / 'imports'
        incoming.mkdir(exist_ok=True)
        path = incoming / (uuid.uuid4().hex + ext)
        with path.open('xb') as out:
            while length:
                block = self.rfile.read(min(length, 1024 * 1024))
                if not block:
                    raise ValueError('The file transfer stopped. Please retry.')
                out.write(block)
                length -= len(block)
        return ingest(work, path, name, query.get('date', ''), query.get('place', ''))

    def list_directory(self, path):
        self.send_error(404)
        return None

    def send_head(self):
        self.remaining = None
        path = Path(self.translate_path(self.path))
        value = self.headers.get('Range')
        if value and path.is_file():
            match = re.fullmatch(r'bytes=(\d*)-(\d*)', value)
            size = path.stat().st_size
            if not match or not any(match.groups()) or not size:
                self.send_error(416)
                return None
            start = int(match[1]) if match[1] else max(0, size - int(match[2]))
            end = min(size - 1, int(match[2])) if match[1] and match[2] else size - 1
            if start >= size or end < start:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{size}')
                self.end_headers()
                return None
            stream = path.open('rb')
            stream.seek(start)
            self.remaining = end - start + 1
            self.send_response(206)
            self.send_header('Content-Type', self.guess_type(str(path)))
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
            self.send_header('Content-Length', str(self.remaining))
            self.end_headers()
            return stream
        return super().send_head()

    def end_headers(self):
        self.send_header('Accept-Ranges', 'bytes')
        # Local edits and transcript corrections should appear after reload.
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def copyfile(self, source, outputfile):
        left = self.remaining
        while left is None or left > 0:
            block = source.read(65536 if left is None else min(left, 65536))
            if not block:
                break
            try:
                outputfile.write(block)
            except (BrokenPipeError, ConnectionResetError):
                return  # the browser abandoned the file on a seek or preview change
            if left is not None:
                left -= len(block)
