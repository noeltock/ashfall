"""Only source IDs from the current catalog can become media paths."""
from array import array
from functools import lru_cache
import json
import os
import subprocess
import re
import threading
import time
import uuid

from .protect import available
from .field_render import DESTINATIONS, FPS, frame_count, render

MEDIA_KEY = re.compile(r'[0-9a-f]{32}')


class Studio:
    def __init__(self, work, bridge=None, archive_data=None):
        self.work = work
        self.bridge = bridge
        self.archive_data = archive_data
        self.lock = threading.Lock()
        self.job = {}
        self.import_lock = threading.Lock()
        self.archive_shots = {}
        self.picture_job = {}

    def catalog(self):
        data = self.archive_data() if self.bridge else {'films': [], 'pools': [], 'messages': [], 'shots': []}
        self.archive_shots = {s['id']: s for s in data['shots']}
        from .field_import import related
        for kind in ('shots', 'messages'):
            rows = self.work.sources(kind)
            if kind == 'messages':
                rows = related(rows)
            for row in rows:
                row['localImport'] = True
            data[kind] = rows + data[kind]
        return data

    def current(self, version):
        for key in version.get('protected', []):
            shot = self.work.source('shots', key)
            if not shot or not shot.get('protected') or not available(self.work, shot):
                return False
        refs = version.get('redactions', {})
        if refs and not self.bridge:
            return False
        try:
            return all((path := self.bridge.recording_path(rec)) and path.name == name
                       for rec, name in refs.items())
        except (OSError, RuntimeError, ValueError):
            return False

    def versions(self):
        result = [v for v in self.work.exports() if self.current(v)]
        if self.bridge:
            result.extend(self.bridge.versions())
        return result

    def media(self, route):
        match = re.fullmatch(r'/field/(media|exports)/([0-9a-f]{32})(\.mp4|(?:-strip)?\.jpg)', route)
        if not match:
            return None
        folder, key, suffix = match.groups()
        if folder == 'media':
            shot = self.work.source('shots', key)
            if not shot or not available(self.work, shot):
                return None
        else:
            version = next((v for v in self.work.exports() if v['file'] == route), None)
            if not version or not self.current(version):
                return None
        path = self.work.root / folder / (key + suffix)
        if path.is_file() and not path.is_symlink() and not path.parent.is_symlink():
            return path
        return None

    def preview(self, key, prepare=False):
        row = self.archive_shots.get(key)
        if not row or not row.get('rec'):
            raise ValueError('Refresh the library to find this recording.')
        return {'video': self.bridge.preview(row['rec'], prepare)}

    def source(self, scene, redactions):
        key = scene['shot']
        if MEDIA_KEY.fullmatch(key) and self.work.source('shots', key):
            path = self.media('/field/media/' + key + '.mp4')
            if path:
                return path
        if self.bridge:
            row = self.archive_shots.get(key)
            if row and row.get('source') == scene.get('source'):
                return self.bridge.resolve(row, redactions)
        raise ValueError('A shot has changed or is offline. Choose it again in the cut.')

    def export(self, key, rev):
        film = self.work.document(key, rev)
        if film['kind'] != 'film' or not any(s.get('shot') for s in film['scenes']):
            raise ValueError('Add a shot to the film first.')
        uid = uuid.uuid4().hex
        job = {'id': uid, 'film': key, 'rev': rev, 'progress': 0, 'state': 'rendering'}
        with self.lock:
            if self.job.get('state') == 'rendering':
                raise ValueError('Another version is rendering. Wait for it to finish.')
            self.job = job
        def produce():
            try:
                sources, refs = {}, {}
                scenes = []
                def source(shot):
                    ref = shot['shot'], shot.get('source')
                    if ref not in sources:
                        sources[ref] = self.source(shot, refs)
                    return sources[ref]

                for scene in film['scenes']:
                    if not scene.get('shot'):
                        continue
                    # A document never supplies a filename, including for a cutaway's voice.
                    resolved = {k: scene[k] for k in ('in', 'out', 'fit', 'crop', 'clean', 'mute', 'title', 'caption') if k in scene}
                    resolved['path'] = source(scene)
                    if scene.get('voice'):
                        voice = scene['voice']
                        resolved.update(voice_path=source(voice), voice_in=voice['in'])
                    track = scene.get('voice') or scene
                    if scene.get('cueSource') == track.get('source') and not scene.get('caption', '').strip():
                        resolved['cues'] = [(a - track['in'], b - track['in'], t)
                                            for a, b, t in scene.get('cues', []) if t.strip()]
                    scenes.append(resolved)
                bed = None
                track = film.get('bed')
                if track:
                    music_id = track.get('id')
                    path = None
                    if isinstance(music_id, str) and MEDIA_KEY.fullmatch(music_id):
                        audio = self.work.source('shots', music_id)
                        if audio and audio.get('kind') == 'Audio':
                            path = self.media('/field/media/' + music_id + '.mp4')
                    elif self.bridge:
                        path = self.bridge.music_path(music_id)
                    if not path:
                        raise ValueError('This soundtrack is offline. Choose another or switch it off.')
                    bed = dict(path=path, offset=track.get('offset', 0), level=track.get('level', -25))
                protected = sorted({shot for shot, _ in sources
                                    if (self.work.source('shots', shot) or {}).get('protected')})
                render(scenes, self.work.root / 'exports' / (uid + '.mp4'), film['ratio'],
                       quality=film.get('quality', 'preview'), bed=bed,
                       progress=lambda p: job.update(progress=p))
                value = {'id': uid, 'film': key, 'group': film.get('parent', key), 'rev': rev, 'title': film.get('title') or 'Untitled film', 'ratio': film['ratio'],
                         'quality': film.get('quality', 'preview'), 'madeFor': DESTINATIONS.get(film.get('destination'), ('',))[0], 'saved': time.time(), 'file': '/field/exports/' + uid + '.mp4',
                         'protected': protected, 'redactions': refs, 'seconds': sum(frame_count(s['out'] - s['in']) for s in scenes) / FPS}
                if not self.current(value):
                    raise ValueError('Protection changed during export. Check the source and masks.')
                self.work.record_export(value)
                job.update(state='done')
            except Exception as exc:
                job.update(state='error', error=str(exc)[:450])
        threading.Thread(target=produce, daemon=False, name='film-export').start()
        return job

    def index_imports(self):
        from . import field_vision as vision
        from .field_find import WORKER
        if not vision.installed():
            raise ValueError('Install picture search first.')
        with self.lock:
            if self.picture_job.get('running'):
                return self.picture_job
            job = self.picture_job = {'running': True}

        def build():
            try:
                with WORKER:
                    job['failed'] = vision.index_sources(vision.imported(self.work), self.work.root)
            except Exception as exc:
                job['error'] = str(exc)[:200]
            finally:
                job['running'] = False

        threading.Thread(target=build, name='picture-index', daemon=False).start()
        return job

    def picture_indexes(self):
        from . import field_vision as vision
        current = {s['source']: s['stamp'] for s in vision.imported(self.work)}
        known = vision.known(self.work.root)
        indexes = {self.work.root: {k: v for k, v in current.items() if known.get(k) == v}}
        if self.bridge:
            path, stamps = self.bridge.picture_index(self.archive_shots.values())
            indexes[path] = stamps
        return indexes

    def find(self, data):
        from .field_find import search
        from urllib.parse import urlencode
        indexes = self.picture_indexes()
        result = search(indexes, data.get('queries'), data.get('seed'), data.get('scope'),
                        coverage=data.get('coverage') is True, holds=data.get('holds'))
        shots = {}
        for row in self.archive_shots.values():
            shots.setdefault(row['source'], []).append(row)
        for group in result['groups']:
            for hit in group:
                source, at = hit['source'], hit['at']
                if source in indexes[self.work.root]:
                    hit['id'] = source
                else:
                    options = [s for s in shots[source] if s['in'] <= at < s['out']]
                    if not options:
                        continue
                    row = max(options, key=lambda s: (s['kind'] == 'Chat', s['out'] - s['in']))
                    hit['id'] = row['id']
                    hit['poster'] = self.bridge.picture_url(row, at)
                if not hit.get('poster'):
                    hit['poster'] = '/api/field/frame?' + urlencode(dict(id=hit['id'], at=at))
            group[:] = [h for h in group if 'id' in h]
        return result

    def voiceover(self, key):
        from . import field_vision as vision
        row = self.work.source('shots', key) if MEDIA_KEY.fullmatch(key) else self.archive_shots.get(key)
        if not row or row.get('rec'):
            return False
        if row['kind'] in ('Audio', 'Photo'):
            return True
        path = self.source({'shot': key, 'source': row.get('source')}, {})
        return still_picture(path, row['duration'], vision.stamp(path))

    def frame(self, key, at):
        from . import field_vision as vision
        if MEDIA_KEY.fullmatch(key):
            row = self.work.source('shots', key)
        else:
            row = self.archive_shots.get(key)
        if not row or not 0 <= at < row['duration']:
            raise ValueError('Frame not available.')
        if row.get('rec'):
            # Never trigger a burn from a thumbnail request. Resolve before
            # consulting the JPEG cache so a stale copy cannot be reused.
            path = self.bridge.recording_path(row['rec']) if self.bridge else None
            if not path:
                raise ValueError('Play the shot to prepare its preview first.')
        else:
            path = self.source({'shot': key, 'source': row.get('source')}, {})
        return thumbnail(path, at, vision.stamp(path))

    def wave(self, key):
        """Display peaks of a shot's own sound, 20 a second, cached in the workspace."""
        if not MEDIA_KEY.fullmatch(key) or not (row := self.work.source('shots', key)):
            raise ValueError('Waveform not available.')
        path = self.source({'shot': key, 'source': row.get('source')}, {})
        cache = self.work.root / 'waves' / (key + '.json')
        if cache.exists() and cache.stat().st_mtime >= path.stat().st_mtime:
            return json.loads(cache.read_text())
        with DECODERS:
            raw = subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-i', str(path), '-vn', '-ac', '1', '-ar', '8000',
                                  '-f', 'f32le', '-'], capture_output=True, timeout=600).stdout
        samples = array('f')
        samples.frombytes(raw[:len(raw) // 4 * 4])
        step = 8000 // WAVE_RATE
        peaks = [round(max(map(abs, samples[i:i + step])), 4) for i in range(0, len(samples), step)]
        data = {'rate': WAVE_RATE, 'peaks': peaks}
        cache.parent.mkdir(exist_ok=True)
        temp = cache.with_suffix('.tmp')
        temp.write_text(json.dumps(data, separators=(',', ':')))
        os.replace(temp, cache)
        return data


DECODERS = threading.BoundedSemaphore(2)
WAVE_RATE = 20


@lru_cache(maxsize=128)
def thumbnail(path, at, stamp):
    with DECODERS:
        # Some containers end a fraction of a second after the last video frame.
        for seek in (at, max(0, at - .15)):
            result = subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-ss', str(seek), '-threads', '1',
                                     '-i', str(path), '-an', '-vf', 'scale=420:300:force_original_aspect_ratio=decrease',
                                     '-frames:v', '1', '-threads', '1', '-c:v', 'mjpeg', '-f', 'image2pipe', '-'],
                                    capture_output=True, timeout=15)
            if not result.returncode and result.stdout:
                return result.stdout
    raise ValueError('Frame not available.')


@lru_cache(maxsize=32)
def still_picture(path, duration, stamp):
    """A slate can be a video stream. Check widely separated images before suggesting voiceover."""
    samples = []
    for fraction in (.12, .5, .87):
        with DECODERS:
            result = subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-threads', '1', '-ss',
                                     str(duration * fraction), '-i', str(path), '-frames:v', '1',
                                     '-vf', 'scale=48:27', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'],
                                    capture_output=True, timeout=10)
        if result.returncode or len(result.stdout) != 48 * 27:
            return False
        samples.append(result.stdout)
    return all(sum(abs(a - b) for a, b in zip(samples[0], frame)) < len(frame) for frame in samples[1:])
