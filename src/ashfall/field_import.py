"""Import local sources into a portable workspace. Originals stay where they are."""
import datetime as dt
import hashlib
import json
import math
import re
import shutil
import subprocess
import uuid
from pathlib import Path
from PIL import Image, ImageOps
from .field_days import camera_metadata, filming_day

VIDEO = {'.mp4', '.mov', '.m4v', '.webm', '.mkv', '.mts', '.avi'}
AUDIO = {'.wav', '.mp3', '.m4a', '.ogg', '.opus', '.flac'}
PHOTO = {'.jpg', '.jpeg', '.png', '.webp'}
MEDIA = VIDEO | AUDIO | PHOTO


def digest(file, *, full=False):
    h = hashlib.sha256()
    with file.open('rb') as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b''):
            h.update(chunk)
    return h.hexdigest() if full else h.hexdigest()[:32]


def run(*args):
    try:
        result = subprocess.run(args, capture_output=True, text=True, check=True)
    except FileNotFoundError as exc:
        raise ValueError(f'Install {args[0]} and try again.') from exc
    except subprocess.CalledProcessError as exc:
        raise ValueError(f'{args[0]} could not read this file. Check its format and try again.') from exc
    return result.stdout


def date_in(text):
    for match in re.finditer(r'(?<!\d)(?:(20\d\d)[./_-]?(\d\d)[./_-]?(\d\d)|(\d{1,2})[./-](\d{1,2})[./-](20\d\d))(?!\d)', text):
        y, m, d, day, month, year = match.groups()
        try:
            return dt.date(int(y or year), int(m or month), int(d or day)).isoformat()
        except ValueError:
            continue
    return ''


def messages(data, name):
    """Telegram Desktop JSON or a list of {date, text, from?, place?, file?}."""
    if isinstance(data, dict):
        name = str(data.get('name') or name)
        data = data.get('messages')
    if not isinstance(data, list):
        raise ValueError('Choose a chat export with a messages list.')
    result = []
    for i, item in enumerate(data):
        if not isinstance(item, dict) or item.get('type', 'message') != 'message':
            continue
        text = item.get('text') or ''
        if isinstance(text, list):
            text = ''.join(str(t.get('text', '') if isinstance(t, dict) else t) for t in text)
        posted = str(item.get('date', ''))
        key = f"{name}/{posted}/{item.get('id', i)}"
        result.append({'id': hashlib.sha256(key.encode()).hexdigest()[:24], 'chat': name,
                       'posted': posted, 'date': date_in(posted), 'text': str(text),
                       'from': str(item.get('from') or ''), 'place': str(item.get('place') or ''),
                       'file': Path(str(item.get('file') or item.get('photo') or '')).name})
    if not result:
        raise ValueError('No messages found in the chat export.')
    return result


def related(rows):
    """A date in a caption may explain an upload batch. Keep the posting date independent."""
    last = {}
    for row in sorted(rows, key=lambda m: m['posted']):
        key = (row['chat'], row['from'])
        try:
            at = dt.datetime.fromisoformat(row['posted'].replace('Z', '+00:00')).timestamp()
        except ValueError:
            at = None
        mentioned = date_in(row['text'])
        if mentioned:
            row.update(suggested=mentioned, reason='Date in the message')
            if at and row['file'] and row['from']:
                last[key] = (at, row)
        elif at and row['file'] and key in last:
            when, other = last[key]
            if 0 <= at - when <= 60:
                row.update(suggested=other['suggested'], reason='Caption on a nearby upload from the same sender',
                           context=other['id'])
    return rows


def subtitles(text):
    def seconds(stamp):
        parts = stamp.replace(',', '.').split(':')
        return round(sum(float(p) * 60 ** i for i, p in enumerate(reversed(parts))), 3)
    lines = []
    for block in re.split(r'\n\s*\n', text.replace('\r', '')):
        match = re.search(r'([\d:]+[.,]\d+)\s*-->\s*([\d:]+[.,]\d+)[^\n]*\n(.+)', block, re.S)
        if match:
            a, b = map(seconds, match.groups()[:2])
            if 0 <= a < b:
                lines.append([a, re.sub('<[^>]+>', '', match[3]).strip(), b])
    if not lines:
        raise ValueError('No timed speech found. Use SRT or WebVTT.')
    return lines


def transcribe(work, key, model, translate=False):
    base = work.root / 'speech' / uuid.uuid4().hex
    base.parent.mkdir(exist_ok=True)
    run('ffmpeg', '-v', 'error', '-nostdin', '-i', str(work.root / 'media' / (key + '.mp4')),
        '-vn', '-ar', '16000', '-ac', '1', str(base.with_suffix('.wav')))
    if not shutil.which('whisper-cli'):
        raise ValueError('Install whisper-cli to transcribe recordings, or import them without a model.')
    priority = ['nice', '-n', '19'] if shutil.which('nice') else []
    run(*priority, 'whisper-cli', '-m', str(model), '-l', 'auto', '-osrt', '-of', str(base),
        *(['-tr'] if translate else []), '-f', str(base.with_suffix('.wav')))
    return subtitles(base.with_suffix('.srt').read_text())


def compatible_movie(probe):
    """Only reuse an ordinary browser-ready movie from a prepared handoff."""
    # FFmpeg can retain a camera timecode track and full-range 4:2:0 colour.
    streams = [s for s in probe.get('streams', [])
               if not (s.get('codec_type') == 'data' and s.get('codec_tag_string') == 'tmcd')]
    if len(streams) not in (1, 2) or 'mov' not in probe.get('format', {}).get('format_name', '').split(','):
        return False
    video = streams[0]
    if (video.get('codec_name') != 'h264' or video.get('pix_fmt') not in ('yuv420p', 'yuvj420p')
            or not 0 < video.get('width', 0) <= 1920 or not 0 < video.get('height', 0) <= 1920
            or video.get('sample_aspect_ratio') not in (None, '1:1')
            or video.get('disposition', {}).get('attached_pic')
            or video.get('tags', {}).get('rotate') or any('rotation' in entry for entry in video.get('side_data_list', []))):
        return False
    return len(streams) == 1 or streams[1].get('codec_name') == 'aac'


def photo_time(file):
    """EXIF capture time in the form camera_metadata produces, or '' when there is none."""
    try:
        with Image.open(file) as img:
            exif = img.getexif()
            inner = exif.get_ifd(0x8769)
            stamp = str(inner.get(0x9003) or exif.get(0x0132) or '').strip()
            zone = str(inner.get(0x9011) or '').strip() if inner.get(0x9003) else ''
        match = re.fullmatch(r'(\d{4}):(\d\d):(\d\d)[ T](\d\d:\d\d:\d\d)', stamp)
        if not match:
            return ''
        value = '%s-%s-%sT%s%s' % (*match.groups()[:3], match[4], zone if re.fullmatch(r'[+-]\d\d:\d\d', zone) else '')
        at = dt.datetime.fromisoformat(value)
        return at.isoformat() if at.year > 1970 else ''
    except (OSError, ValueError, TypeError, SyntaxError, Image.DecompressionBombError):
        return ''


def photo_orientation(file):
    try:
        with Image.open(file) as img:
            return img.getexif().get(0x0112) or 1
    except (OSError, ValueError, TypeError, SyntaxError, Image.DecompressionBombError):
        return 1


def ingest(work, file, name=None, date='', place='', model=None, translate=False, *, camera_offset=0, protection=None, prepared_sha256=None):
    if type(camera_offset) is not int:
        raise ValueError('Use a whole number of seconds for the camera offset.')
    name = Path(name or file.name)
    ext = name.suffix.lower()
    if ext not in MEDIA:
        raise ValueError('Choose a recording, photo or audio file.')
    # Never reuse an ordinary import or its thumbnails for a protected binding.
    key = digest(file) if not protection else uuid.uuid4().hex
    folder = work.root / 'media'
    folder.mkdir(exist_ok=True)
    movie = folder / (key + '.mp4')
    poster = folder / (key + '.jpg')
    still, audio = ext in PHOTO, ext in AUDIO
    previous = work.source('shots', key) or {}
    probe = {}
    try:
        fields = (['-format_whitelist', 'mov', '-show_format', '-show_streams'] if prepared_sha256
                  else ['-show_entries', 'format_tags:stream_tags'])
        probe = json.loads(run('ffprobe', '-v', 'error', '-protocol_whitelist', 'file,pipe',
                               *fields, '-of', 'json', str(file)))
        metadata = camera_metadata(probe)
    except (ValueError, TypeError):
        metadata = {'times': [previous['cameraTime']] if previous.get('cameraTime') else [],
                    'gps': previous.get('gps')}
    if still:
        taken = photo_time(file)
        if taken and taken not in metadata['times']:
            metadata['times'].append(taken)
    dates = filming_day(metadata, date_in(name.stem), date_in(file.parent.name),
                        manual=date, previous=previous, camera_offset=camera_offset)
    changes = previous.get('cuts', [])
    if prepared_sha256 and not movie.exists() and compatible_movie(probe):
        # Keep picture and sound bit-for-bit. A separate file survives moving
        # or changing the handoff directory. Never hard-link to an input.
        temp = folder / (uuid.uuid4().hex + '.mp4')
        shutil.copyfile(file, temp)
        if digest(temp, full=True) != prepared_sha256:
            raise ValueError('The project movie changed while it was being copied.')
        temp.replace(movie)
    if not movie.exists():
        temp = folder / (uuid.uuid4().hex + '.mp4')
        cmd = ['ffmpeg', '-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe',
               '-format_whitelist', 'mov,matroska,webm,mpegts,avi,mp3,wav,ogg,flac,aac,image2,jpeg_pipe,png_pipe,webp_pipe']
        upright = None
        if still and photo_orientation(file) != 1:
            # FFmpeg ignores EXIF Orientation for image2 input. Turn a copy, never the source.
            try:
                with Image.open(file) as img:
                    turned = ImageOps.exif_transpose(img)
                    upright = folder / (uuid.uuid4().hex + ext)
                    turned.save(upright, **({'quality': 95} if ext in ('.jpg', '.jpeg') else {}))
            except (OSError, ValueError, SyntaxError):
                if upright:
                    upright.unlink(missing_ok=True)
                upright = None
        if still:
            cmd.extend(['-loop', '1'])
        cmd.extend(['-i', str(upright or file)])
        if audio:
            cmd.extend(['-f', 'lavfi', '-i', 'color=c=0x1f2226:s=1280x720:r=25', '-shortest', '-map', '1:v', '-map', '0:a:0'])
        else:
            cmd.extend(['-map', '0:v:0', '-map', '0:a:0?'])
        if still:
            cmd.extend(['-t', '5'])
        filters = "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1"
        if not audio and not still:
            filters += ',scdet=threshold=11,metadata=mode=print:key=lavfi.scd.time:file=-'
        try:
            report = run(*cmd, '-vf', filters,
                '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-threads', '3', '-pix_fmt', 'yuv420p',
                '-c:a', 'aac', '-movflags', '+faststart', str(temp))
        finally:
            if upright:
                upright.unlink(missing_ok=True)
        changes = [float(t) for t in re.findall(r'lavfi\.scd\.time=([0-9.]+)', report)]
        temp.replace(movie)
    info = json.loads(run('ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'json', str(movie)))
    duration = float(info['format']['duration'])
    if not poster.exists() and not audio:
        run('ffmpeg', '-nostdin', '-v', 'error', '-ss', str(min(1, duration / 4)), '-i', str(movie),
            '-frames:v', '1', '-vf', 'scale=480:-2', str(poster))
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError('Could not determine a duration for this source.')
    strip = folder / (key + '-strip.jpg')
    if not (audio or still or strip.exists()) and duration >= 1:
        # Sample uniformly, including the last twelfth. Each strip is a single request.
        step = duration / 12
        run('ffmpeg', '-v', 'error', '-nostdin', '-threads', '2', '-i', str(movie), '-an',
            '-vf', f'fps=1/{step:.7f},scale=144:82:force_original_aspect_ratio=decrease,'
                   'pad=144:82:(ow-iw)/2:(oh-ih)/2,tile=12x1',
            '-frames:v', '1', str(strip))
    lines = previous.get('lines', [])
    sidecar = next((file.with_suffix(s) for s in ('.srt', '.vtt') if file.with_suffix(s).is_file()), None)
    if sidecar:
        lines = subtitles(sidecar.read_text(encoding='utf-8-sig'))
    elif model and not still and not lines:
        lines = transcribe(work, key, model, translate)
    row = {'id': key, 'file': name.name, 'title': name.stem.replace('_', ' '), 'duration': duration,
           **dates, 'place': place or previous.get('place', ''), 'lines': lines, 'in': 0, 'out': duration,
           'kind': 'Audio' if audio else 'Photo' if still else 'Video',
           'video': '/field/media/' + movie.name, 'poster': '' if audio else '/field/media/' + poster.name}
    if strip.exists():
        row['strip'] = '/field/media/' + strip.name
    row['cuts'] = [t for t in changes if .15 < t < duration - .15]
    if protection:
        from .protect import digest as checksum, verify_protected
        check = verify_protected(*protection['paths'])
        if check['generation'] != protection['generation']:
            raise ValueError('Protection changed during import.')
        hashes = {path.name[len(key):]: checksum(path) for path in (movie, poster, strip) if path.exists()}
        work.add_sources('protections', [dict(protection, id=key, files=hashes)])
        row['protected'] = True
    work.add_sources('shots', [row])
    return row
