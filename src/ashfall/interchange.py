"""Selected editable versions with prepared media and no external source resolver."""
import copy
import hashlib
import json
import math
from pathlib import Path, PurePosixPath
import shutil
import uuid

from .field_import import digest, ingest
from .field_jobs import Studio
from .field_store import check_doc

FORMAT = 'ashfall-project'
VERSION = 1
SOURCE_FIELDS = ('file', 'title', 'duration', 'date', 'fieldDate', 'recorded', 'posted',
                 'place', 'lines', 'words', 'in', 'out', 'kind', 'cuts', 'music', 'description', 'tags')


def checksum(path):
    value = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(chunk)
    return value.hexdigest()


def inside(root, name):
    """Require portable relative files, including after resolving symbolic links."""
    if not isinstance(name, str) or not name or '\\' in name:
        raise ValueError('Use a relative project file name.')
    relative = PurePosixPath(name)
    if relative.is_absolute() or any(p in ('..', '.') or ':' in p for p in relative.parts):
        raise ValueError('Project files must stay inside their folder.')
    path = root.joinpath(*relative.parts).resolve()
    if not path.is_relative_to(root.resolve()) or not path.is_file():
        raise ValueError('A project file is missing or outside its folder.')
    return path


def references(doc):
    result = set()
    for scene in doc.get('scenes', []):
        if scene.get('shot'):
            result.add(scene['shot'])
        if scene.get('voice'):
            result.add(scene['voice']['shot'])
    if doc.get('bed'):
        result.add(doc['bed']['id'])
    if doc.get('speaker'):
        result.add(doc['speaker'])
    return result


def export_project(work, key, rev, destination):
    doc = work.document(key, rev)
    if doc['kind'] not in ('film', 'note', 'selects'):
        raise ValueError('Choose a film, notebook or selects version.')
    studio = Studio(work)
    entries = []
    for key in sorted(references(doc)):
        row = work.source('shots', key)
        if not row:
            raise ValueError('A referenced prepared source is unavailable in this workspace.')
        path = studio.source({'shot': key}, {})
        entries.append((row, path))
    target = Path(destination).expanduser().resolve()
    if target.exists():
        raise ValueError('Choose a new empty destination for the project copy.')
    target.mkdir(parents=True)
    (target / 'media').mkdir()
    media = []
    for row, path in entries:
        filename = 'media/' + row['id'] + '.mp4'
        shutil.copyfile(path, target / filename)
        media.append({'id': row['id'], 'source': row.get('source') or row['id'],
                      'file': filename, 'sha256': checksum(target / filename),
                      'metadata': {k: copy.deepcopy(row[k]) for k in SOURCE_FIELDS if k in row}})
    document = copy.deepcopy(doc)
    document.pop('saved', None)
    manifest = {'format': FORMAT, 'version': VERSION, 'document': document, 'media': media,
                'unsupported': unsupported(doc)}
    versions = [v for v in work.exports() if v['film'] == doc['id'] and v['rev'] == rev]
    if versions:
        movie = studio.media(versions[0]['file'])
        if movie:
            shutil.copyfile(movie, target / 'reference.mp4')
            manifest['reference'] = {'file': 'reference.mp4', 'sha256': checksum(target / 'reference.mp4')}
    (target / 'project.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2, allow_nan=False) + '\n', encoding='utf-8')
    return {'path': str(target), 'id': doc['id'], 'rev': rev, 'media': len(media),
            'unsupported': manifest['unsupported']}


def unsupported(doc):
    fields = ('graphics', 'grade', 'effects')
    return sorted({k for row in [doc, *doc.get('scenes', [])] for k in fields if row.get(k)})


def import_project(work, folder):
    root = Path(folder).expanduser().resolve()
    manifest = json.loads(inside(root, 'project.json').read_text(encoding='utf-8'))
    if not isinstance(manifest, dict):
        raise ValueError('Invalid project manifest.')
    if manifest.get('format') != FORMAT or type(manifest.get('version')) is not int or manifest['version'] != VERSION:
        raise ValueError('Unsupported project interchange version.')
    doc = copy.deepcopy(manifest['document'])
    check_doc(doc)
    if doc['kind'] not in ('film', 'note', 'selects'):
        raise ValueError('Choose an editable project document.')
    entries = manifest['media']
    if not isinstance(entries, list) or len(entries) > 3001:
        raise ValueError('Invalid project media list.')
    checked, ids, tokens = [], set(), set()
    for entry in entries:
        if not isinstance(entry, dict):
            raise ValueError('Invalid project media entry.')
        key, token = entry['id'], entry.get('source') or entry['id']
        if not isinstance(key, str) or not isinstance(token, str) or key in ids or token in tokens:
            raise ValueError('Project source IDs must be unique strings.')
        ids.add(key)
        tokens.add(token)
        path = inside(root, entry['file'])
        if path.suffix.lower() != '.mp4' or checksum(path) != entry['sha256']:
            raise ValueError('Project media does not match its checksum.')
        if not isinstance(entry.get('metadata'), dict):
            raise ValueError('Invalid source metadata.')
        for word in entry['metadata'].get('words') or []:
            if (not isinstance(word, list) or len(word) != 3 or not isinstance(word[2], str)
                    or any(type(value) not in (int, float) or not math.isfinite(value) for value in word[:2])
                    or not 0 <= word[0] < word[1]):
                raise ValueError('Word timing needs a start, an end and text.')
        checked.append((entry, path))
    if not references(doc).issubset(ids):
        raise ValueError('The project is missing a referenced picture, voice or soundtrack.')
    reference = manifest.get('reference')
    reference_path = None
    if reference:
        reference_path = inside(root, reference['file'])
        if reference_path.suffix.lower() != '.mp4' or checksum(reference_path) != reference['sha256']:
            raise ValueError('The reference movie does not match its checksum.')
    mapping, source_map = {}, {}
    for entry, path in checked:
        # Use the normal importer to prepare browser playback and content IDs.
        row = work.source('shots', digest(path))
        if row is None:
            row = ingest(work, path)
            metadata = {k: copy.deepcopy(v) for k, v in entry['metadata'].items() if k in SOURCE_FIELDS}
            row.update(metadata)
            row['source'] = row['id']
            work.add_sources('shots', [row])
        mapping[entry['id']] = row['id']
        source_map[entry.get('source') or entry['id']] = row.get('source') or row['id']
    for scene in doc['scenes']:
        for track in [scene, scene.get('voice')]:
            if track and track.get('shot'):
                track['shot'] = mapping[track['shot']]
                if track.get('source') in source_map:
                    track['source'] = source_map[track['source']]
        if scene.get('cueSource') in source_map:
            scene['cueSource'] = source_map[scene['cueSource']]
    if doc.get('bed'):
        doc['bed']['id'] = mapping[doc['bed']['id']]
    if doc.get('speaker'):
        doc['speaker'] = mapping[doc['speaker']]
    origin = {'id': doc['id'], 'rev': doc.get('rev', 0)}
    doc.update(id=uuid.uuid4().hex, rev=0)
    doc.pop('saved', None)
    # Parent IDs belong to the source workspace and must not join an unrelated film.
    doc.pop('parent', None)
    doc = work.save(doc)
    reference_file = None
    if reference_path:
        target = work.root / 'references' / (doc['id'] + '.mp4')
        target.parent.mkdir(exist_ok=True)
        shutil.copyfile(reference_path, target)
        reference_file = str(target)
    return {'document': doc, 'origin': origin, 'sources': mapping,
            'reference': reference_file, 'unsupported': sorted(set(manifest.get('unsupported', [])) | set(unsupported(doc)))}
