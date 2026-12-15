"""Derive suggestions from completed edits, never from generated alternatives alone."""
import json
from contextlib import closing
from statistics import median


def same(a, b):
    return (a.get('source') or a['shot']) == (b.get('source') or b['shot']) and (
        min(a['out'], b['out']) > max(a['in'], b['in']) or
        (a.get('order') is not None and a['order'] == b.get('order')))


def signals(first, last):
    """Only compare the first and latest revision of one film. Undo cancels the signal."""
    before, after = [[s for s in doc['scenes'] if s.get('shot')] for doc in (first, last)]
    if not before or not after or last.get('speaker') or any(s.get('voice') for s in after):
        return None
    picked, removed, trimmed = [], [], False
    for shot in before:
        matches = [s for s in after if same(shot, s)]
        if not matches:
            removed.append(shot)
        elif len(matches) == 1:
            item = matches[0]
            if any(shot.get(k) != item.get(k) for k in ('in','out','title','caption','crop','fit','mute','cues','locked')):
                picked.append(item)
                if (item['in'], item['out']) != (shot['in'], shot['out']):
                    trimmed = True
    moved = not same(before[0], after[0])
    if not (moved or picked or removed):
        return None
    return dict(id=last['id'], origin=last.get('origin'), parent=last.get('parent'),
                opening=after[0] if moved else None, picked=picked, removed=removed,
                span=sample(after) if moved or trimmed else None)


def sample(scenes):
    if len(scenes) < 3:
        return None
    lengths = [s['out'] - s['in'] for s in scenes]
    return [lengths[0], median(lengths[1:-1]), lengths[-1]]


def preferences(studio):
    # A single recent pass irrespective of revision count. Studio copies
    # start their own history so generating ten drafts adds no votes.
    with closing(studio.work.connect()) as db:
        rows = db.execute("""SELECT a.data, b.data FROM revisions a JOIN revisions b ON a.id=b.id
            WHERE a.rev=1 AND b.rev>1 AND b.rev=(SELECT MAX(rev) FROM revisions WHERE id=b.id)
            ORDER BY b.saved DESC LIMIT 120""")
        edits = []
        for first, last in rows:
            doc = json.loads(last)
            if doc.get('kind') != 'film':
                continue
            signal = signals(json.loads(first), doc)
            if signal:
                edits.append(signal)
    samples = [e['span'] for e in edits if e['span']]
    previous = []
    if studio.bridge and hasattr(studio.bridge, 'edit_samples'):
        previous = studio.bridge.edit_samples()
    samples.extend(previous)
    rhythm = {}
    if len(samples) >= 3:
        for key, column in zip(('opening','middle','ending'), zip(*samples)):
            rhythm[key] = round(min(8, max(1.5, median(column))), 1)
    return dict(rhythm=rhythm, count=len(samples), archive=len(previous), edits=edits)
