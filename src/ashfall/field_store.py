"""Local workspace. Each save appends a revision, isolated from source material and archive edits."""
import json
import math
import re
import sqlite3
import time
from contextlib import closing
from pathlib import Path

KEY = re.compile(r'[a-zA-Z0-9_-]{1,80}')
RATIOS = ('16:9', '4:5', '9:16', '1:1')


class Conflict(ValueError):
    pass


def encode(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(',', ':'))


def check_doc(doc):
    if not isinstance(doc, dict) or not isinstance(doc.get('id'), str) or not KEY.fullmatch(doc['id']):
        raise ValueError('Give the draft a valid ID.')
    kind = doc.get('kind')
    if kind not in ('settings', 'note', 'film', 'review', 'selects', 'log', 'annotation'):
        raise ValueError('Unknown workspace item.')
    if doc.get('ratio', '16:9') not in RATIOS:
        raise ValueError('Choose a supported frame size.')
    if kind in ('note', 'film', 'selects'):
        if not isinstance(doc.get('scenes'), list) or len(doc['scenes']) > 1000:
            raise ValueError('Keep a sequence under 1,000 shots.')
        for scene in doc['scenes']:
            if not isinstance(scene, dict) or not isinstance(scene.get('line', ''), str):
                raise ValueError('Check the script line.')
            if not scene.get('shot'):
                continue  # A script can start without footage.
            cues = scene.get('cues', [])
            if not isinstance(cues, list) or len(cues) > 32 or any(
                    not isinstance(c, list) or len(c) != 3 or
                    not all(type(t) in (int, float) and math.isfinite(t) for t in c[:2]) or
                    not 0 <= c[0] < c[1] or not isinstance(c[2], str) or len(c[2]) > 5000 for c in cues):
                raise ValueError('Use up to 32 timed captions per shot, with start and end times.')
            voice = scene.get('voice')
            if voice is not None:
                if not isinstance(voice, dict) or not isinstance(voice.get('shot'), str):
                    raise ValueError('Choose a recording for the voice.')
                if any(type(voice.get(k)) not in (int, float) or not math.isfinite(voice[k]) for k in ('in', 'out')):
                    raise ValueError('Check the voice timing.')
                if voice['in'] < 0 or voice['out'] <= voice['in']:
                    raise ValueError('Choose a longer voice segment.')
            if not isinstance(scene['shot'], str):
                raise ValueError('Choose a shot from the library.')
            for key in ('in', 'out', 'crop'):
                value = scene.get(key, 0.5 if key == 'crop' else None)
                if type(value) not in (int, float) or not math.isfinite(value):
                    raise ValueError('Enter times in seconds.')
            if not 0 <= scene['in'] < scene['out'] or not 0 <= scene.get('crop', 0.5) <= 1:
                raise ValueError('The end of the shot must follow its start.')


class Workspace:
    def __init__(self, folder):
        self.root = Path(folder).expanduser().resolve()
        self.root.mkdir(exist_ok=True, parents=True)
        self.db = self.root / 'studio.sqlite3'
        with closing(self.connect()) as db:
            db.executescript('''
                CREATE TABLE IF NOT EXISTS revisions (
                    id TEXT, rev INTEGER, saved REAL, data TEXT, PRIMARY KEY (id, rev));
                CREATE TABLE IF NOT EXISTS sources (
                    kind TEXT, id TEXT, data TEXT, PRIMARY KEY (kind, id));
                CREATE TABLE IF NOT EXISTS exports (
                    id TEXT PRIMARY KEY, data TEXT);
            ''')

    def connect(self):
        return sqlite3.connect(self.db, timeout=10)

    def save(self, doc):
        check_doc(doc)
        key, now = doc['id'], time.time()
        with closing(self.connect()) as db, db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT rev,data FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 1', (key,)).fetchone()
            rev = row[0] if row else 0
            if rev != doc.get('rev', 0) or (row and json.loads(row[1])['kind'] != doc['kind']):
                raise Conflict('This changed in another window. Save a copy to keep your edits.')
            value = dict(doc, rev=rev + 1, saved=now)
            db.execute('INSERT INTO revisions VALUES (?,?,?,?)', (key, rev + 1, now, encode(value)))
        return value

    def docs(self):
        with closing(self.connect()) as db:
            return [json.loads(row[0]) for row in db.execute('''
                SELECT data FROM revisions JOIN
                (SELECT id, MAX(rev) rev FROM revisions GROUP BY id) USING(id,rev) ORDER BY saved DESC''')]

    def document(self, key, rev):
        with closing(self.connect()) as db:
            row = db.execute('SELECT data FROM revisions WHERE id=? AND rev=?', (key, rev)).fetchone()
            if not row:
                raise ValueError('Save the film before exporting.')
            return json.loads(row[0])

    def earlier(self, key, before, limit=20):
        """Small pages of previews. Opening one always creates a separate draft."""
        with closing(self.connect()) as db:
            rows = db.execute('SELECT data FROM revisions WHERE id=? AND rev<=? ORDER BY rev DESC LIMIT ?',
                              (key, before, limit + 1))
            current = next(rows, None)
            if not current:
                return []
            newer = json.loads(current[0])
            items = []
            for data, in rows:
                doc = json.loads(data)
                if doc['kind'] not in ('note', 'film'):
                    continue
                scenes = doc['scenes']
                changed = next((i for i, s in enumerate(scenes)
                                if i >= len(newer['scenes']) or s != newer['scenes'][i]), None)
                first = scenes[changed] if changed is not None else next((s for s in scenes if s.get('shot')), {})
                text = doc.get('brief') or ''
                if changed is not None:
                    line = first.get('caption') or first.get('title') or first.get('line') or first.get('label')
                    text = f'Shot {changed + 1} · {line or "No picture yet"}'
                newer = doc
                items.append({'rev': doc['rev'], 'saved': doc['saved'], 'title': doc.get('title'),
                              'shot': first.get('shot'), 'text': (text or doc.get('brief') or '')[:160],
                              'shots': sum(bool(s.get('shot')) for s in scenes)})
            return items

    def add_sources(self, kind, items):
        with closing(self.connect()) as db, db:
            db.executemany('INSERT OR REPLACE INTO sources VALUES (?,?,?)',
                           ((kind, item['id'], encode(item)) for item in items))

    def source(self, kind, key):
        with closing(self.connect()) as db:
            row = db.execute('SELECT data FROM sources WHERE kind=? AND id=?', (kind, key)).fetchone()
            return json.loads(row[0]) if row else None

    def sources(self, kind):
        with closing(self.connect()) as db:
            return [json.loads(row[0]) for row in db.execute('SELECT data FROM sources WHERE kind=?', (kind,))]

    def record_export(self, value):
        with closing(self.connect()) as db, db:
            db.execute('INSERT INTO exports VALUES (?,?)', (value['id'], encode(value)))

    def exports(self):
        with closing(self.connect()) as db:
            return [json.loads(row[0]) for row in db.execute('SELECT data FROM exports ORDER BY rowid DESC')]
