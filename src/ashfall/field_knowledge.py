"""Local editorial reference shelf. The API accepts search terms, never filenames."""
from functools import lru_cache
import json
from pathlib import Path
import re

LIMITS = {'opening': (1, 10), 'ending': (1, 15), 'words': (3, 20), 'characters': (20, 150),
          'readingSpeed': (8, 30), 'turn': (.2, .8), 'longShot': (3, 20)}


def configuration(root):
    try:
        path = root / 'profile.json'
        if path.is_file() and not path.is_symlink() and path.stat().st_size < 65536:
            data = json.loads(path.read_text())
            return {k: data[k] for k, (lo, hi) in LIMITS.items()
                    if type(data.get(k)) in (float, int) and lo <= data[k] <= hi}
    except (OSError, ValueError, AttributeError):
        pass
    return {}


@lru_cache(maxsize=384)
def sections(path, stamp, size, include):
    if size > 2_000_000 or path.suffix.lower() != '.md' or path.is_symlink():
        return ()
    body = path.read_text()
    body = re.sub(r'\A---\n.*?\n---\n|```.*?```', '', body, flags=re.S)
    body = re.sub(r'!?\[([^\]]+)\]\([^)]+\)', r'\1', body)
    body = re.sub(r'(?<!\w)/(?:Users|Volumes|home)/[^\n]+', '', body)
    title = path.stem
    result = []
    keep = not include
    for line in body.splitlines():
        if match := re.match(r'^(#{1,5})\s+(.+)', line):
            title = match[2]
            if include and len(match[1]) <= 2:
                keep = title.split('.')[0] in include
        elif keep:
            line = re.sub(r'[*`]|^[- >]+', '', line).strip()
            if len(line) >= 24 and not line.startswith(('|', 'http')):
                result.append((title, line[:900]))
    return tuple(result)


def shelf(studio, query='', story='', *, general_only=False):
    root = studio.work.root / 'knowledge'
    files, profile = [], {}
    if studio.bridge and hasattr(studio.bridge, 'reading_list'):
        files, profile = studio.bridge.reading_list()
    if root.is_dir() and not root.is_symlink():
        files.extend((p, '', ()) for p in sorted(root.glob('*.md')) if not p.name.startswith('.'))
        profile.update(configuration(root))
    words = set(re.findall(r'\w{3,}', query[:250].casefold()))
    count, skipped, results = 0, 0, []
    for path, subject, include in files:
        try:
            info = path.stat()
            entries = sections(path, info.st_mtime_ns, info.st_size, include)
        except (OSError, ValueError):
            entries = ()
        if not entries:
            skipped += 1
            continue
        count += 1
        if not query and not story:
            continue
        if subject and (general_only or (story and story != subject)):
            continue
        best = None
        for title, line in entries:
            head = (path.stem + ' ' + title).casefold()
            text = line.casefold()
            relevance = sum(3 * (w in head) + (w in text) for w in words)
            if story and subject == story:
                relevance += 12
            if relevance and (not best or relevance > best[0]):
                best = (relevance, {'book': path.stem, 'section': title, 'text': line})
        if best:
            results.append(best)
    return {'count': count, 'skipped': skipped, 'profile': profile,
            'matches': [r for _, r in sorted(results, key=lambda t: -t[0])[:8]]}
