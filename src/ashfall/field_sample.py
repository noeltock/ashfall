"""A tiny, fictional exercise generated locally. No example footage to distribute."""
import math
import subprocess
import uuid

from .field_import import ingest, messages


def ferry(path, shot):
    from PIL import Image, ImageDraw
    with subprocess.Popen(['ffmpeg', '-nostdin', '-v', 'error', '-n', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
                           '-s', '800x450', '-r', '24', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
                           '-threads', '2', str(path)], stdin=subprocess.PIPE) as movie:
        for frame in range(120):
            t = frame / 120
            sky, sun, lake = [('#ffd69b', '#fff5da', '#548d93'), ('#f19975', '#ffdfa6', '#40637d'),
                              ('#374368', '#ffd694', '#213453')][shot]
            ink = '#151e33'
            im = Image.new('RGB', (800, 450), sky)
            draw = ImageDraw.Draw(im)
            y = 106 + 65 * shot + 22 * t
            draw.ellipse((510, y - 62, 634, y + 62), fill=sun)
            draw.polygon([(0, 245), (0, 70), (200, 195), (300, 132), (540, 231), (800, 86), (800, 245)], '#666078')
            draw.polygon([(0, 245), (0, 152), (155, 211), (254, 185), (392, 238), (800, 176), (800, 245)], '#373952')
            draw.rectangle((0, 245, 800, 450), lake)
            for j in range(30):
                x = 570 + 19 * math.sin(8 * t + j * 3)
                width = 12 + 38 * (1 + math.sin(j * 2 + t * 6))
                draw.line((x - width, 250 + 6*j, x + width, 250 + 6*j), sun, 2)
            x, y = [(40 + 220*t, 305), (220 + 290*t, 334), (480 + 160*t, 298)][shot]
            y += 3 * math.sin(8*t)
            draw.polygon([(x-90, y), (x+90, y), (x+66, y+24), (x-65, y+24)], ink)
            draw.rectangle((x-52, y-43, x+54, y), ink)
            for i in range(4):
                a = x - 43 + i*23
                draw.rectangle((a, y-35, a+16, y-18), sun)
            draw.line((x, y-43, x, y-80), ink, 4)
            draw.polygon([(x, y-80), (x-32, y-73), (x, y-66)], '#de542c')
            for i in range(5):
                draw.line((x-65-i*19, y+20+i*4, x-20-i*11, y+20+i*4), '#add1ce', 2)
            if shot != 1:
                edge = 0 if shot == 0 else 675
                draw.rectangle((edge, 312, edge+125, 328), ink)
                for i in (15, 110):
                    draw.rectangle((edge+i, 278, edge+i+8, 398), ink)
            movie.stdin.write(im.tobytes())
        movie.stdin.close()
        if movie.wait():
            raise ValueError('Could not generate the practice clips.')


def sample(work, *, quiet=False):
    if work.docs() or work.sources('shots') or work.sources('messages'):
        if not quiet:
            print('Keeping the existing workspace. Use an empty folder for the practice film.')
        return
    folder = work.root / 'practice' / uuid.uuid4().hex
    folder.mkdir(parents=True)
    scenes = []
    for n, title in enumerate(['Leaving the pier', 'Halfway across', 'The lights on shore']):
        path = folder / (title + '.mp4')
        ferry(path, n)
        row = ingest(work, path, date='2025-06-08', place='North landing')
        scenes.append({'shot': row['id'], 'in': .25, 'out': 4.5, 'line': title})
    work.add_sources('messages', messages([{'date': '2025-06-09T07:15', 'from': 'Jo',
        'text': 'Last crossing on 8.6.2025. We reached the north landing just after sunset.',
        'file': 'The lights on shore.mp4'}], 'Ferry crew'))
    work.save({'id': 'sample_note', 'kind': 'note', 'title': 'When do the lights come on?',
               'brief': 'Try opening on the empty pier. Let the last crossing play out in silence.', 'scenes': scenes})
    scenes[0]['title'] = 'The last crossing'
    work.save({'id': 'sample_film', 'kind': 'film', 'title': 'The last crossing', 'ratio': '16:9',
               'brief': 'A fictional exercise in three shots. Try a different opening or shorten the crossing.',
               'scenes': scenes})
