"""Read-only editorial guidance. Suggestions never alter source or saved captions."""
from functools import lru_cache
import json
import re

from .paths import ROOT

BUNDLED = ROOT / 'knowledge'
LIMITS = {'opening': (1, 10), 'ending': (1, 15), 'words': (3, 20), 'characters': (20, 150),
          'readingSpeed': (8, 30), 'turn': (.2, .8), 'longShot': (3, 20)}


def read_json(path):
    try:
        if path.is_file() and not path.is_symlink() and path.stat().st_size < 65536:
            value = json.loads(path.read_text(encoding='utf-8'))
            return value if isinstance(value, dict) else {}
    except (OSError, ValueError, UnicodeError):
        pass
    return {}


def configuration(root):
    if root.is_symlink():
        return {}
    data = read_json(root / 'profile.json')
    return {k: data[k] for k, (lo, hi) in LIMITS.items()
            if type(data.get(k)) in (float, int) and lo <= data[k] <= hi}


def catalogue():
    """Only application-owned manifests determine bundled resource paths."""
    packs = []
    folder = BUNDLED / 'terminology'
    if folder.is_dir() and not folder.is_symlink():
        for path in sorted(folder.glob('*/manifest.json')):
            if path.parent.is_symlink():
                continue
            data = read_json(path)
            if (data.get('id') == path.parent.name and isinstance(data.get('label'), str)
                    and isinstance(data.get('version'), str) and data.get('licence') == 'CC-BY-4.0'):
                packs.append({k: data[k] for k in ('id', 'label', 'version', 'languages', 'licence') if k in data})
    return packs


@lru_cache(maxsize=384)
def sections(path, stamp, size, include):
    if size > 2_000_000 or path.suffix.lower() != '.md' or path.is_symlink():
        return ()
    body = path.read_text(encoding='utf-8')
    body = re.sub(r'\A---\n.*?\n---\n|```.*?```', '', body, flags=re.S)
    body = re.sub(r'!?\[([^\]]+)\]\([^)]+\)', r'\1', body)
    body = re.sub(r'(?<!\w)/(?:Users|Volumes|home)/[^\n]+', '', body)
    title, lines, result = path.stem, [], []
    keep = not include

    def finish():
        text = ' '.join(lines)
        if text:
            result.append((title, text[:3600]))

    for line in body.splitlines():
        if match := re.match(r'^(#{1,5})\s+(.+)', line):
            finish()
            title, lines = match[2], []
            if include and len(match[1]) <= 2:
                keep = title.split('.')[0] in include
        elif keep:
            line = re.sub(r'[*`]|^[- >]+', '', line).strip()
            if line and not line.startswith(('|', 'http')):
                lines.append(line)
    finish()
    return tuple(result)


def project_configuration(studio, root):
    settings = next((d for d in studio.work.docs() if d.get('id') == 'settings'), {})
    data = settings.get('knowledge', {})
    data = dict(data) if isinstance(data, dict) else {}
    # An organization can supply a starting configuration. This project's
    # explicit values take precedence, including an empty pack selection.
    if root.is_symlink():
        return data
    organization = read_json(root / 'organization.json')
    merged = {**organization, **data, **read_json(root / 'profile.json')}
    return merged


def shelf(studio, query='', story='', *, general_only=False):
    root = studio.work.root / 'knowledge'
    config = project_configuration(studio, root)
    available = catalogue()
    selection = config.get('packs', {})
    selection = {k: v for k, v in selection.items() if isinstance(v, str)} if isinstance(selection, dict) else {}
    files, profile = [], {}
    if studio.bridge and hasattr(studio.bridge, 'reading_list'):
        inherited, profile = studio.bridge.reading_list()
        files.extend((p, subject, include, 'workspace', '', '') for p, subject, include in inherited)
    folder = BUNDLED / 'handbook'
    if folder.is_dir() and not folder.is_symlink():
        files.extend((p, '', (), 'handbook', '', '') for p in sorted(folder.glob('*.md')))
    for pack in available:
        if pack['id'] in selection:
            files.append((BUNDLED / 'terminology' / pack['id'] / 'entries.md', '', (),
                          'terminology', pack['id'], pack['version']))
    if root.is_dir() and not root.is_symlink():
        files.extend((p, '', (), 'workspace', '', '') for p in sorted(root.glob('*.md'))
                     if not p.name.startswith('.'))
        craft = root / 'handbook'
        if craft.is_dir() and not craft.is_symlink():
            files.extend((p, '', (), 'handbook', '', '') for p in sorted(craft.glob('*.md')))
        profile.update(configuration(root))
    configured_profile = config.get('profile', {})
    if isinstance(configured_profile, dict):
        profile.update({k: v for k, v in configured_profile.items()
                        if k in LIMITS and type(v) in (float, int) and LIMITS[k][0] <= v <= LIMITS[k][1]})
    # Legacy numeric keys in the private profile remain the final word.
    profile.update(configuration(root))
    overrides = config.get('terminology', {})
    overrides = overrides if isinstance(overrides, dict) else {}
    words = set(re.findall(r'\w{3,}', query[:250].casefold()))
    count, skipped, results = 0, 0, []
    for path, subject, include, category, pack_id, version in files:
        if general_only and (category != 'handbook' or subject):
            continue
        try:
            info = path.stat()
            entries = sections(path, info.st_mtime_ns, info.st_size, tuple(include))
        except (OSError, ValueError, UnicodeError):
            entries = ()
        if not entries:
            skipped += 1
            continue
        count += 1
        if not query and not story:
            continue
        if subject and story and story != subject:
            continue
        for title, line in entries:
            key = title.split(' · ', 1)[0]
            override = overrides.get(key) if category == 'terminology' else None
            override = override.strip() if isinstance(override, str) else ''
            if override:
                line = override.strip()[:2400] + '\nPack context for comparison. ' + line
            head = (path.stem + ' ' + title).casefold()
            relevance = sum(3 * (w in head) + (w in line.casefold()) for w in words)
            if story and subject == story:
                relevance += 12
            if relevance:
                # Local advice comes first without erasing a conflicting reading.
                priority = 2 if override else 1 if root in path.parents else 0
                results.append((priority, relevance, {'book': pack_id or path.stem, 'section': title,
                    'text': line, 'category': category, 'key': key,
                    'pack': pack_id, 'version': version, 'draft': True,
                    'override': bool(override), 'origin': 'project' if root in path.parents or override else 'bundled'}))
    packs = [dict(p, enabled=p['id'] in selection,
                  selectedVersion=selection.get(p['id'], ''),
                  updateAvailable=p['id'] in selection and selection[p['id']] != p['version']) for p in available]
    return {'count': count, 'skipped': skipped, 'profile': profile, 'packs': packs,
            'packsEditable': root.is_symlink() or 'packs' not in read_json(root / 'profile.json'),
            'draft': True, 'matches': [r for _, _, r in sorted(results, key=lambda t: (-t[0], -t[1]))[:12]]}
