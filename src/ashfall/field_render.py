"""Assemble resolved local scenes without changing their sources.

``render(scenes, output, ratio='16:9', progress=None)`` returns the output Path.
Each scene needs ``path``, ``in`` and ``out`` in source seconds. Optional fields
are ``fit`` (fit/fill), ``crop`` (0..1 along the cropped axis), ``mute``,
``clean``, ``title`` and ``caption``. Optional cues are timed relative to the start of the scene.

Requires ffmpeg and ffprobe on PATH. Text additionally requires Pillow. No model,
network or application state is used. Work files remain in a uniquely named
directory beside the export, including on failure, for inspection or recovery.
"""
from __future__ import annotations

import json
import math
import shutil
import subprocess
import uuid
from pathlib import Path

SIZES = {'16:9': (1280, 720), '4:5': (720, 900),
         '9:16': (720, 1280), '1:1': (720, 720)}
# Where a film is going, by the frame each platform's own upload guidance
# recommends. Full size is 1.5 times SIZES: 1080×1920, 1080×1350, 1080×1080, 1920×1080.
DESTINATIONS = {
    'vertical': ('Reels, Stories, TikTok, Shorts', '9:16'),
    'feed': ('Instagram or Facebook feed', '4:5'),
    'linkedin': ('LinkedIn', '4:5'),
    'square': ('Square post', '1:1'),
    'landscape': ('YouTube, website or screen', '16:9'),
}


def destinations():
    """The destination choices with their full-size dimensions, for the studio."""
    return [{'id': key, 'name': name, 'ratio': ratio,
             'width': SIZES[ratio][0] * 3 // 2, 'height': SIZES[ratio][1] * 3 // 2}
            for key, (name, ratio) in DESTINATIONS.items()]
FPS = 30


def _run(command):
    result = subprocess.run([str(x) for x in command], capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError(f'{Path(command[0]).name} failed: {result.stderr[-2400:].strip()}')
    return result.stdout


def _number(value, name):
    if isinstance(value, bool):
        raise ValueError(f'{name} must be a finite number')
    try:
        result = float(value)
    except (ValueError, TypeError):
        raise ValueError(f'{name} must be a finite number') from None
    if not math.isfinite(result):
        raise ValueError(f'{name} must be a finite number')
    return result


def _probe(path):
    try:
        data = json.loads(_run(['ffprobe', '-v', 'error', '-show_streams',
                                '-show_format', '-of', 'json', path]))
    except (ValueError, RuntimeError) as error:
        raise ValueError(f'Cannot read media {path.name}: {error}') from error
    videos = [s for s in data.get('streams', []) if s.get('codec_type') == 'video'
              and not s.get('disposition', {}).get('attached_pic')]
    if not videos:
        raise ValueError(f'{path.name} has no video stream')
    duration = _number(videos[0].get('duration') or data.get('format', {}).get('duration'),
                       f'Duration of {path.name}')
    return duration, any(s.get('codec_type') == 'audio' for s in data['streams']), videos[0]


def _sdr_filter(video):
    """Keep a single colour space across concatenated SDR shots.

    Changing the matrix midstream can restart downstream filters, losing
    frames when an editor combines two exports. Convert pixels as well as
    signalling the output. Leave other formats (including HDR) alone.
    """
    tags = [video.get(key) for key in ('color_space', 'color_primaries', 'color_transfer')]
    if any(tag not in (None, 'unknown', 'bt709', 'bt470bg', 'smpte170m') for tag in tags):
        return ''
    default = 'bt709' if max(video.get('width', 0), video.get('height', 0)) >= 1280 else 'smpte170m'
    space, primaries, transfer = [tag if tag and tag != 'unknown' else default for tag in tags]
    return (f',colorspace=ispace={space}:iprimaries={primaries}:itrc={transfer}'
            ':all=bt709:range=tv:format=yuv420p')


def _font(size):
    from PIL import ImageFont
    from .paths import ROOT as root
    candidates = [root / 'node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2',
                  Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'),
                  Path('/System/Library/Fonts/Supplemental/Arial.ttf'),
                  Path('C:/Windows/Fonts/arial.ttf')]
    for path in candidates:
        if path.is_file():
            try:
                return ImageFont.truetype(str(path), size)
            except OSError:
                continue
    # Pillow's built-in scalable font keeps text available on a minimal install.
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        raise RuntimeError('Install a TrueType font or upgrade Pillow to render captions') from None


def _overlay(scene, path, width, height):
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        raise RuntimeError('Captions and titles need Pillow. Install it with python3 -m pip install Pillow') from None
    image = Image.new('RGBA', (width, height))
    draw = ImageDraw.Draw(image)
    for key, base_size, top in [('title', round(width * .052), True),
                               ('caption', round(width * .039), False)]:
        text = scene.get(key, '').strip()
        if not text:
            continue
        max_width, max_height = width * .86, height * .24
        for size in range(base_size, 11, -1):
            font, lines = _font(size), []
            # Break long words as well as sentences. Respect explicit paragraphs.
            for paragraph in text.splitlines():
                line = ''
                for word in paragraph.split():
                    if line and draw.textlength(line + ' ' + word, font=font) > max_width:
                        lines.append(line)
                        line = ''
                    for letter in ((' ' if line else '') + word):
                        if line and draw.textlength(line + letter, font=font) > max_width:
                            lines.append(line)
                            line = ''
                        line += letter
                lines.append(line)
            spacing = round(size * .3)
            content = '\n'.join(lines)
            bounds = draw.multiline_textbbox((0, 0), content, font=font, spacing=spacing, stroke_width=1)
            if bounds[3] - bounds[1] <= max_height:
                break
        else:
            raise ValueError(f'The {key} is too long for the frame. Split it across scenes')
        block_height = bounds[3] - bounds[1]
        y = height * .10 if top else height * .88 - block_height
        x = width / 2 - (bounds[2] - bounds[0]) / 2
        pad = round(size * .45)
        draw.rounded_rectangle((x - pad, y - pad, width - x + pad, y + block_height + pad),
                               radius=8, fill=(0, 0, 0, 190))
        draw.multiline_text((x - bounds[0], y - bounds[1]), content, font=font,
                            fill='white', stroke_width=1, stroke_fill='black',
                            spacing=spacing, align='center')
    image.save(path)


def frame_count(seconds):
    return math.floor(seconds * FPS + .5)


def continuous_voice(scenes):
    """One take under changing pictures. Respect retakes, mutes and sound edits."""
    if len(scenes) < 2 or not any(s.get('voice_path') for s in scenes):
        return None
    first = scenes[0]
    path = first.get('voice_path') or first['path']
    start = float(first.get('voice_in', first['start']))
    cursor, clock = start, start
    for scene in scenes:
        source = scene.get('voice_path') or scene['path']
        at = float(scene.get('voice_in', scene['start']))
        if (scene.get('mute') or source != path or abs(at - cursor) > .001 or
                bool(scene.get('clean')) != bool(first.get('clean'))):
            return None
        cursor = at + float(scene['out']) - scene['start']
        clock += scene['length']
        if abs(cursor - clock) > .06:
            return None
    return path, start, cursor - start


def audio_filter(length, frames, clean=False):
    cleanup = 'highpass=f=100,afftdn=nr=8:nf=-35,' if clean else ''
    samples = frames * (48000 // FPS)
    # Resample after loudnorm, which internally runs at 192 kHz.
    return (f'atrim=duration={length},asetpts=PTS-STARTPTS,{cleanup}'
            'loudnorm=I=-16:TP=-1:LRA=11,aresample=48000,'
            f'aformat=channel_layouts=stereo,apad,atrim=end_sample={samples},asetpts=N/SR/TB,'
            f'afade=t=in:d=0.015,afade=t=out:st={max(0, frames / FPS - .015)}:d=0.015')


def render(scenes, output: Path, ratio='16:9', *, progress=None, quality='preview', bed=None):
    """Render scenes into a fresh H.264/AAC MP4, reporting completion from 0 to 1.

    Source audio is brought toward -16 LUFS and limited below -1 dBTP. ``clean``
    applies a gentle rumble/hiss filter. Intermediate audio stays PCM, so joins
    never accumulate AAC encoder delay. Exports and work files are never reused.
    """
    if quality not in ('preview', 'full'):
        raise ValueError('Choose a preview or full-size export')
    if ratio not in SIZES:
        raise ValueError('Choose a ratio of 16:9, 4:5, 9:16 or 1:1')
    if not isinstance(scenes, (list, tuple)) or not scenes:
        raise ValueError('Add at least one scene before exporting')
    for tool in ('ffmpeg', 'ffprobe'):
        if not shutil.which(tool):
            raise RuntimeError(f'Install {tool} and make it available on PATH before exporting')
    output = Path(output).expanduser().absolute()
    if output.suffix.lower() != '.mp4':
        raise ValueError('The export must have an .mp4 extension')
    if output.exists():
        raise ValueError(f'Export already exists: {output.name}. Choose a new file name')
    checked = []
    probes = {}

    def probe(path):
        if path not in probes:
            probes[path] = _probe(path)
        return probes[path]

    for index, item in enumerate(scenes):
        if not isinstance(item, dict):
            raise ValueError(f'Scene {index + 1} must be an object')
        try:
            path = Path(item['path']).expanduser().resolve(strict=True)
            start, end = _number(item['in'], 'In'), _number(item['out'], 'Out')
        except KeyError as error:
            raise ValueError(f'Scene {index + 1} needs {error.args[0]}') from None
        except (OSError, TypeError) as error:
            raise ValueError(f'Scene {index + 1} source is unavailable: {error}') from error
        if not path.is_file():
            raise ValueError(f'Scene {index + 1} source must be a file')
        duration, audio, video = probe(path)
        if item.get('voice_path'):
            voice_duration, audio, _ = probe(item['voice_path'])
            offset = _number(item.get('voice_in'), 'Voice start')
            if not audio or offset < 0 or offset + end - start > voice_duration + .05:
                raise ValueError(f'Scene {index + 1} needs a matching voice segment')
        if start < 0 or end <= start or end > duration + .05:
            raise ValueError(f'Scene {index + 1} needs a range within its {duration:.2f} second source')
        frames = frame_count(end - start)
        if frames < 1:
            raise ValueError(f'Scene {index + 1} is shorter than one frame')
        fit, crop = item.get('fit', 'fit'), _number(item.get('crop', .5), 'Crop')
        if fit not in ('fit', 'fill') or not 0 <= crop <= 1:
            raise ValueError('Fit must be fit or fill and crop must be between 0 and 1')
        for name in ('title', 'caption'):
            if name in item and (not isinstance(item[name], str) or len(item[name]) > 5000):
                raise ValueError(f'Scene {index + 1} {name} must be text of at most 5000 characters')
        for name in ('mute', 'clean'):
            if name in item and not isinstance(item[name], bool):
                raise ValueError(f'Scene {index + 1} {name} must be true or false')
        checked.append({**item, 'path': path, 'start': start, 'length': frames / FPS,
                        'frames': frames, 'audio': audio, 'fit': fit, 'crop': crop,
                        'colour': _sdr_filter(video)})
    output.parent.mkdir(parents=True, exist_ok=True)
    work = output.parent / f'.{output.stem}-work-{uuid.uuid4().hex[:12]}'
    work.mkdir()
    width, height = SIZES[ratio]
    if quality == 'full':
        width, height = width * 3 // 2, height * 3 // 2
    voice = continuous_voice(checked)
    total = sum(s['length'] for s in checked)
    done, segments = 0.0, []
    if progress:
        progress(0.0)
    for index, scene in enumerate(checked):
        length = scene['length']
        # Bound the streams independently. Global output limits can drop the
        # last frame of PCM when the source starts between video frames.
        frames = scene['frames']
        segment = work / f'{index:05d}.mov'
        inputs = ['-ss', str(scene['start']), '-i', scene['path']]
        if voice:
            audio_input = None
        elif scene.get('voice_path') and not scene.get('mute'):
            inputs += ['-ss', str(scene['voice_in']), '-i', scene['voice_path']]
            audio_input = '1:a'
        elif not scene['audio'] or scene.get('mute'):
            inputs += ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
            audio_input = '1:a'
        else:
            audio_input = '0:a:0'
        if scene['fit'] == 'fill':
            scale = (f'scale={width}:{height}:force_original_aspect_ratio=increase,'
                     f'crop={width}:{height}:(iw-ow)*{scene["crop"]}:(ih-oh)*{scene["crop"]}')
        else:
            scale = (f'scale={width}:{height}:force_original_aspect_ratio=decrease,'
                     f'pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black')
        filters = [f'[0:v:0]{scale},setsar=1,fps={FPS},setpts=PTS-STARTPTS,'
                   f'tpad=stop_mode=clone:stop_duration=1,trim=end_frame={frames}{scene["colour"]}[base]']
        video_output = 'base'
        layers = []
        if scene.get('title', '').strip() or scene.get('caption', '').strip():
            layers.append((scene, ''))
        for a, b, text in scene.get('cues', []):
            start = max(0, round(_number(a, 'Caption start') * FPS))
            stop = min(frames, round(_number(b, 'Caption end') * FPS))
            if stop > start:
                layers.append(({'caption': text}, f":enable='between(n,{start},{stop - 1})'"))
        overlay_input = 2 if audio_input == '1:a' else 1
        for n, (layer, enable) in enumerate(layers):
            overlay = work / f'{index:05d}-{n}.png'
            _overlay(layer, overlay, width, height)
            inputs += ['-threads', '1', '-i', overlay]
            next_output = f'v{n}'
            filters.append(f'[{video_output}][{overlay_input + n}:v]overlay=repeatlast=1:format=auto'
                           f'{enable},format=yuv420p[{next_output}]')
            video_output = next_output
        audio_args = ['-an']
        if not voice:
            filters.append(f"[{audio_input}]" + audio_filter(length, frames, scene.get('clean')) + '[a]')
            audio_args = ['-map', '[a]', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2']
        _run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-nostdin', '-n',
              '-threads', '2', *inputs, '-filter_complex_threads', '1',
              '-filter_complex', ';'.join(filters), '-map', f'[{video_output}]', *audio_args,
              '-c:v', 'libx264',
              '-preset', 'veryfast', '-crf', '17' if quality == 'full' else '21', '-threads', '2', '-pix_fmt', 'yuv420p',
              '-map_metadata', '-1', segment])
        segments.append(segment)
        done += length
        if progress:
            progress(.90 * done / total)
    listing = work / 'segments.txt'
    # All listed names are generated within work, avoiding source-path escaping.
    # Container durations round to milliseconds. Give concat the frame count's
    # duration so dozens of joins don't shift the picture against the voice.
    listing.write_text(''.join(f"file '{p.name}'\nduration {s['length']:.9f}\n"
                               for p, s in zip(segments, checked)), encoding='utf-8')
    # Decode and normalize continuous speech once, without fades at visual cuts.
    inputs, sound = [], ['-map', '0:a:0']
    if voice:
        path, start, span = voice
        inputs = ['-ss', str(start), '-i', path]
        sound = ['-map', '1:a:0', '-af', audio_filter(span, sum(s['frames'] for s in checked), checked[0].get('clean'))]
    # Leave headroom for AAC and catch inter-sample peaks in the mixed
    # signal. A sample-rate limiter on the individual clips misses both.
    ceiling = 'aresample=192000,alimiter=limit=0.76:level=0:latency=1,aresample=48000'
    if bed:
        n = 2 if voice else 1
        offset = _number(bed['offset'], 'Track start')
        level = _number(bed['level'], 'Track level')
        music_length = _run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration',
                             '-of', 'default=nw=1:nk=1', bed['path']])
        if not 0 <= offset < float(music_length) or not -36 <= level <= -16:
            raise ValueError('Choose a valid soundtrack range and level.')
        inputs += ['-stream_loop', '-1', '-ss', str(offset), '-t', str(total + .1), '-i', bed['path']]
        speech = f'[1:a]{sound[-1]}[voice];' if voice else ''
        fade = min(2, total * .25)
        graph = (speech + f'[{n}:a]atrim=duration={total},asetpts=PTS-STARTPTS,'
                 f'loudnorm=I={level}:TP=-2:LRA=11,aresample=48000,afade=t=in:d=0.4,'
                 f'afade=t=out:st={total - fade}:d={fade}[music];'
                 + ('[voice]' if voice else '[0:a]') + '[music]amix=inputs=2:duration=first:normalize=0,'
                 + ceiling + '[mix]')
        sound = ['-filter_complex', graph, '-map', '[mix]']
    elif voice:
        sound[-1] += ',' + ceiling
    else:
        sound += ['-af', ceiling]
    _run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-nostdin', '-n',
          '-f', 'concat', '-safe', '1', '-i', listing, *inputs, '-map', '0:v:0', *sound,
          '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000',
          '-map_metadata', '-1', '-movflags', '+faststart', output])
    if progress:
        progress(1.0)
    return output
