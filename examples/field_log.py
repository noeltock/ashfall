"""Convert a team CSV into Ashfall messages, using the Python standard library."""
import argparse
import csv
from datetime import datetime
import json
from pathlib import Path


def convert(source):
    rows = []
    seen = set()
    with source.open(encoding='utf-8-sig', newline='') as stream:
        for n, row in enumerate(csv.DictReader(stream), 2):
            try:
                key = row['entry'].strip()
                date = datetime.fromisoformat(row['posted'].replace('Z', '+00:00'))
                text = row['note'].strip()
                if not key or key in seen or not text:
                    raise ValueError('Use a distinct entry ID and a nonempty note.')
            except (AttributeError, KeyError, ValueError) as error:
                raise ValueError(f'Check CSV line {n}. {error}') from error
            seen.add(key)
            rows.append({'id': key, 'date': date.isoformat(), 'text': text,
                         'place': row.get('place') or '', 'file': Path(row.get('clip') or '').name})
    if not rows:
        raise ValueError('Provide a header row and at least one field note.')
    return {'name': source.stem, 'messages': rows}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    result = convert(args.source)
    with args.output.open('x', encoding='utf-8') as output:
        json.dump(result, output, ensure_ascii=False, indent=2)
