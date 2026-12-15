"""Camera evidence for local field days. No filesystem dates or map services."""
import datetime as dt
import math
import re


def timestamp(value):
    try:
        value = dt.datetime.fromisoformat(str(value).strip().replace('Z', '+00:00'))
        return value if value.year > 1970 else None
    except (ValueError, TypeError):
        return None


def coordinates(value):
    """Read decimal ISO 6709 coordinates as emitted by phone and camera tags."""
    match = re.fullmatch(r'([+-]\d{2}(?:\.\d+)?)([+-]\d{3}(?:\.\d+)?)(?:[+-]\d+(?:\.\d+)?)?/?', str(value).strip())
    if not match:
        return None
    lat, lon = map(float, match.groups())
    if math.isfinite(lat) and math.isfinite(lon) and abs(lat) <= 90 and abs(lon) <= 180:
        return {'latitude': lat, 'longitude': lon, 'basis': 'Embedded GPS metadata'}
    return None


def camera_metadata(probe):
    """Keep date and GPS evidence from format and stream tags, in priority order."""
    times, gps = [], None
    for section in [probe.get('format', {}), *probe.get('streams', [])]:
        tags = {key.lower(): value for key, value in section.get('tags', {}).items()}
        # QuickTime's local creation date can retain a timezone that UTC creation_time loses.
        for key in ('com.apple.quicktime.creationdate', 'creation_time'):
            at = timestamp(tags.get(key))
            if at and at.isoformat() not in times:
                times.append(at.isoformat())
        for key, value in tags.items():
            if not gps and key in ('location', 'location-eng', 'com.apple.quicktime.location.iso6709'):
                gps = coordinates(value)
    return {'times': times, 'gps': gps}


def filming_day(metadata, filename_date='', folder_date='', manual='', previous=None, camera_offset=0):
    """Apply seconds to the embedded clock, retaining every disagreeing day as evidence."""
    if type(camera_offset) is not int:
        raise ValueError('Use a whole number of seconds for the camera offset.')
    previous = previous or {}
    manual = manual or previous.get('manualDate', '')
    # Old imports did not distinguish manual dates from automatic guesses. Preserve them.
    if not manual and previous.get('date') and not previous.get('dateBasis'):
        manual = previous['date']
    if manual:
        try:
            dt.date.fromisoformat(manual)
        except ValueError as exc:
            raise ValueError('Use YYYY-MM-DD for the filming date.') from exc
    evidence, candidates, filmed = [], [], ''
    for value in metadata.get('times', []):
        at = timestamp(value)
        if not at:
            continue
        try:
            adjusted = at + dt.timedelta(seconds=camera_offset)
        except OverflowError as exc:
            raise ValueError('The camera offset is outside the supported date range.') from exc
        filmed = filmed or adjusted.isoformat()
        candidates.append(adjusted.date().isoformat())
        evidence.append(f'Embedded camera time · {at.isoformat()}')
        if camera_offset:
            evidence.append(f'Adjusted camera time · {adjusted.isoformat()}')
    camera_day = filmed[:10]
    for value, basis in ((manual, 'Manual filming date'), (camera_day, 'Camera clock'),
                         (filename_date, 'Filename date'), (folder_date, 'Folder date')):
        if value:
            evidence.append(f'{basis} · {value}')
            candidates.append(value)
    if camera_offset:
        evidence.append(f'Camera clock adjustment · {camera_offset:+d} seconds')
    candidates = list(dict.fromkeys(candidates))
    chosen = manual or camera_day or filename_date or folder_date
    basis = ('manual' if manual else 'camera' if camera_day else 'filename' if filename_date
             else 'folder' if folder_date else 'unknown')
    ambiguous = len(candidates) > 1
    if ambiguous:
        evidence.append('Dates disagree · check the filming day')
    result = {'date': chosen, 'dateBasis': basis, 'manualDate': manual,
              'cameraTime': next(iter(metadata.get('times', [])), ''), 'filmedAt': filmed,
              'cameraOffset': camera_offset, 'dateCandidates': candidates,
              'dateEvidence': evidence, 'dateAmbiguous': ambiguous}
    if metadata.get('gps'):
        result['gps'] = metadata['gps']
    return result
