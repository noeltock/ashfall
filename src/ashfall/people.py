"""Optional workspace-local team lanes and reviewed vector suggestions."""
import argparse
import json
import math
import sqlite3
from pathlib import Path

from .field_store import KEY, Workspace


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise ValueError(message)


def identifier(value):
    if not isinstance(value, str) or not KEY.fullmatch(value):
        raise ValueError('Use a valid local ID.')
    return value


def vector(value):
    if (not isinstance(value, list) or not 2 <= len(value) <= 4096 or
            any(type(v) not in (int, float) or not math.isfinite(v) for v in value)):
        raise ValueError('Supply a finite vector with 2 to 4096 values.')
    norm = math.hypot(*value)
    if not math.isfinite(norm) or norm == 0:
        raise ValueError('Supply a nonzero finite vector.')
    return [v / norm for v in value]


class People:
    def __init__(self, work):
        self.work = work

    def enabled(self):
        return bool((self.work.source('people_config', 'settings') or {}).get('enabled'))

    def require_enabled(self):
        if not self.enabled():
            raise ValueError('Enable People explicitly for this workspace first.')

    def configure(self, enabled):
        self.work.add_sources('people_config', [{'id': 'settings', 'enabled': bool(enabled)}])
        return self.status()

    def status(self):
        return {'enabled': self.enabled(), 'team': len(self.work.sources('people_team')),
                'tracks': len(self.work.sources('people_tracks'))}

    def import_tracks(self, source):
        self.require_enabled()
        path = Path(source).expanduser().resolve()
        if not path.is_relative_to(self.work.root) or not path.is_file():
            raise ValueError('Place the supplied track JSON inside this workspace.')
        if path.stat().st_size > 8_000_000:
            raise ValueError('Keep a track import below 8 MB.')
        payload = json.loads(path.read_text(encoding='utf-8'))
        if not isinstance(payload, dict) or set(payload) != {'tracks'}:
            raise ValueError('Supply a tracks object only. Outside references are not accepted.')
        rows = payload['tracks']
        if not isinstance(rows, list) or len(rows) > 1000:
            raise ValueError('Import up to 1000 timecoded tracks at once.')
        prepared, seen = [], set()
        for row in rows:
            if not isinstance(row, dict) or set(row) - {'id', 'shot', 'start', 'end', 'kind', 'vector', 'model'}:
                raise ValueError('Tracks accept timing, local shot IDs and optional supplied vectors only.')
            key = identifier(row.get('id'))
            shot = self.work.source('shots', identifier(row.get('shot')))
            if not shot:
                raise ValueError('Choose an imported workspace shot.')
            start, end = row.get('start'), row.get('end')
            if (any(type(v) not in (int, float) or not math.isfinite(v) for v in (start, end))
                    or not 0 <= start < end <= shot['duration']):
                raise ValueError('Keep track times within the shot duration.')
            if row.get('kind') not in ('face', 'voice'):
                raise ValueError('Choose a face or voice track.')
            item = dict(row)
            if 'vector' in row:
                item['vector'] = vector(row['vector'])
                identifier(row.get('model'))
            elif 'model' in row:
                raise ValueError('A vector model requires a vector.')
            old = self.work.source('people_tracks', key)
            original = {k: v for k, v in (old or {}).items() if k not in ('review', 'suggestion')}
            if key in seen or (old and original != item):
                raise ValueError('Keep existing tracks and reviews. Use a new track ID for changed material.')
            seen.add(key)
            prepared.append(old or item)
        self.work.add_sources('people_tracks', prepared)
        return {'imported': len(prepared)}

    def enroll(self, person, name, track_id, consenting_team=False, confirmed=False):
        self.require_enabled()
        identifier(person)
        if not consenting_team or not confirmed:
            raise ValueError('Enrollment requires a consenting team member and explicit confirmation.')
        if not isinstance(name, str) or not name.strip() or len(name) > 120:
            raise ValueError('Give the consenting team member a short display name.')
        track = self.work.source('people_tracks', identifier(track_id))
        if not track or 'vector' not in track:
            raise ValueError('Enroll from a supplied vector on an imported workspace track.')
        review = track.get('review')
        if review and review.get('person') != person:
            raise ValueError('Resolve the existing track review before enrollment.')
        team = self.work.source('people_team', person)
        if team and team['name'] != name.strip():
            raise ValueError('Keep the enrolled name. Use the same name for another reference.')
        for member in self.work.sources('people_team'):
            if member['id'] != person and track_id in member['references']:
                raise ValueError('This track is already enrolled for another team member.')
        references = list((team or {}).get('references', []))
        if track_id not in references:
            references.append(track_id)
        self.work.add_sources('people_team', [{'id': person, 'name': name.strip(),
                                             'consenting_team': True, 'references': references}])
        return self.review(track_id, person, confirmed=True)

    def review(self, track_id, person=None, confirmed=False):
        self.require_enabled()
        if not confirmed:
            raise ValueError('A review requires explicit confirmation.')
        track = self.work.source('people_tracks', identifier(track_id))
        if not track:
            raise ValueError('Choose an imported track.')
        if person is not None and not self.work.source('people_team', identifier(person)):
            raise ValueError('Only enrolled consenting team members can be named.')
        track['review'] = {'person': person, 'confirmed': True}
        self.work.add_sources('people_tracks', [track])
        return {'track': track_id, 'review': track['review']}

    def match(self, threshold=.85, margin=.05):
        self.require_enabled()
        if not (math.isfinite(threshold) and math.isfinite(margin) and
                0 <= threshold <= 1 and 0 <= margin <= 1):
            raise ValueError('Use a threshold and margin between zero and one.')
        tracks = self.work.sources('people_tracks')
        by_id = {t['id']: t for t in tracks}
        team = self.work.sources('people_team')
        for track in tracks:
            if 'review' in track:
                continue
            scores = []
            for member in team:
                values = []
                for ref_id in member['references']:
                    ref = by_id[ref_id]
                    if ('vector' in track and ref['kind'] == track['kind'] and
                            ref['model'] == track.get('model') and len(ref['vector']) == len(track['vector'])):
                        values.append(max(-1., min(1., sum(a*b for a, b in zip(ref['vector'], track['vector'])))))
                if values:
                    scores.append({'person': member['id'], 'score': max(values)})
            scores.sort(key=lambda row: (-row['score'], row['person']))
            accepted = (scores and scores[0]['score'] >= threshold and
                        (len(scores) == 1 or scores[0]['score'] - scores[1]['score'] >= margin))
            track['suggestion'] = {'person': scores[0]['person'] if accepted else None,
                                   'scores': scores, 'confirmed': False}
        self.work.add_sources('people_tracks', tracks)
        return self.lanes()

    def lanes(self):
        if not self.enabled():
            return {'enabled': False, 'lanes': []}
        names = {p['id']: p['name'] for p in self.work.sources('people_team')}
        result = []
        for track in self.work.sources('people_tracks'):
            review = track.get('review', {})
            person = review.get('person')
            result.append({k: track[k] for k in ('id', 'shot', 'start', 'end', 'kind')})
            result[-1].update(person=person, name=names.get(person),
                              label=names.get(person, 'Unknown person'),
                              confirmed=bool(review.get('confirmed')),
                              suggestion=track.get('suggestion'))
        return {'enabled': True, 'lanes': result}


def dispatch(argv):
    try:
        parser = Parser(prog='ashfall people')
        parser.add_argument('command', choices=('people',))
        parser.add_argument('action', choices=('status', 'enable', 'disable', 'import', 'enroll', 'match', 'review', 'lanes'))
        parser.add_argument('--workspace', required=True)
        parser.add_argument('--source')
        parser.add_argument('--person')
        parser.add_argument('--name')
        parser.add_argument('--track')
        parser.add_argument('--unknown', action='store_true')
        parser.add_argument('--consenting-team', action='store_true')
        parser.add_argument('--confirm', action='store_true')
        parser.add_argument('--threshold', type=float, default=.85)
        parser.add_argument('--margin', type=float, default=.05)
        args = parser.parse_args(argv)
        root = Path(args.workspace).expanduser().resolve()
        if not (root / 'studio.sqlite3').is_file():
            raise ValueError('Open or create a workspace first.')
        people = People(Workspace(root))
        if args.action in ('enable', 'disable'):
            result = people.configure(args.action == 'enable')
        elif args.action == 'import':
            if not args.source:
                raise ValueError('Supply a track file inside the workspace.')
            result = people.import_tracks(args.source)
        elif args.action == 'enroll':
            result = people.enroll(args.person, args.name, args.track, args.consenting_team, args.confirm)
        elif args.action == 'match':
            result = people.match(args.threshold, args.margin)
        elif args.action == 'review':
            if bool(args.person) == args.unknown:
                raise ValueError('Choose an enrolled person or explicitly mark unknown.')
            result = people.review(args.track, None if args.unknown else args.person, args.confirm)
        else:
            result = getattr(people, args.action)()
        print(json.dumps({'ok': True, **result}, ensure_ascii=False, allow_nan=False))
        return 0
    except (ValueError, OSError, sqlite3.Error, TypeError, KeyError) as exc:
        print(json.dumps({'ok': False, 'error': str(exc)}, ensure_ascii=False))
        return 1
