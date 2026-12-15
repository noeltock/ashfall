"""A silent practice edit. Dates, places and crew messages are illustrative."""
import json

from .field_import import digest, ingest, messages
from .paths import ROOT

PRACTICE = ROOT / 'practice'


def sample(work, *, quiet=False):
    if work.docs() or work.sources('shots') or work.sources('messages'):
        if not quiet:
            print('Keeping the existing workspace. Use an empty folder for the practice film.')
        return

    # Verify the complete set before importing. Never look for missing files in a user's archive.
    checksums = json.loads((PRACTICE / 'checksums.json').read_text(encoding='utf-8'))
    sources = [
        ('shelter.mp4', 'Nari at the shelter', '2025-05-12', 'Shelter'),
        ('grass.mp4', 'Nari in the grass · Wide', '2025-06-08', 'Garden'),
        ('ring.mp4', 'Nari in the grass · Purple ring', '2025-06-08', 'Garden'),
        ('courtyard.mp4', 'By the blue door', '2025-05-02', 'Courtyard'),
    ]
    for file, *_ in sources:
        path = PRACTICE / file
        if not path.is_file() or digest(path, full=True) != checksums.get(file):
            raise ValueError('The practice clips are missing or have changed. Reinstall Ashfall and try again.')

    shelter, wide, ring, yard = [
        ingest(work, PRACTICE / file, name=title + '.mp4', date=date, place=place,
               prepared_sha256=checksums[file])
        for file, title, date, place in sources
    ]
    # Keep the first look and the ring visible in the library and the opening cut.
    work.add_sources('shots', [dict(shelter, posterAt=1.45, posterY=.31), dict(ring, posterAt=6.85, posterY=.87)])
    work.add_sources('messages', messages([
        {'date': '2025-05-02T11:30', 'from': 'Camera', 'file': yard['file'],
         'text': 'Keep the blue door in frame as they walk past the steps.'},
        {'date': '2025-05-12T12:15', 'from': 'Camera', 'file': shelter['file'],
         'text': 'Nari came right up to the lens. That could be our opening.'},
        {'date': '2025-06-09T07:15', 'from': 'Editor', 'file': wide['file'],
         'text': 'Two takes from 8.6.2025. This one shows the whole roll.'},
        {'date': '2025-06-09T07:16', 'from': 'Editor', 'file': ring['file'],
         'text': 'Garden, 8.6.2025. Watch the purple ring by her paws. Hold until she looks up.'},
    ], 'Practice notes'))

    def shot(source, start, end, line):
        return {'shot': source['id'], 'in': start, 'out': end, 'line': line,
                'label': source['title'], 'fit': 'fill'}

    scenes = [
        shot(shelter, .8, 4.6, 'Nari walks up to the camera.'),
        shot(wide, .2, 3.2, 'A wide shot of her rolling in the grass.'),
        shot(ring, 6, 12, 'Hold on the ring until Nari looks up.'),
    ]
    work.save({'id': 'sample_note', 'kind': 'note', 'title': 'Which roll tells the story?',
               'brief': 'Compare the two garden clips. In the closer one, what changes when Nari looks up?',
               'date': '2025-06-08', 'scenes': scenes[1:]})
    work.save({'id': 'selects', 'kind': 'selects', 'scenes': [scenes[2]]})
    work.save({'id': 'sample_film', 'kind': 'film', 'title': 'The purple ring', 'ratio': '4:5',
               'brief': 'What changes if we meet Nari in the grass first? Try the last shot as the opening in a copy.',
               'scenes': scenes})
