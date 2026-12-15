"""Explicit local detector adapters. No model discovery or downloads."""
import importlib
import math
from pathlib import Path

from .protect import digest, normalize, probe


def detect(provider, source, model=None):
    """A trusted callable receives source and model paths and returns sidecar v1."""
    source, media = probe(source)
    if model is not None:
        model = Path(model).expanduser().resolve(strict=True)
    if provider == 'opencv-cascade':
        plan = cascade(source, model, media)
    else:
        module, separator, name = provider.partition(':')
        if not separator or not module or not name or name.startswith('_'):
            raise ValueError('Use a trusted local module and public callable, separated by a colon.')
        try:
            plan = getattr(importlib.import_module(module), name)(source=source, model=model)
        except Exception as error:
            raise RuntimeError('Local detector provider failed. ' + str(error)) from error
    result = normalize(plan, media)
    result['provider'] = dict(name=provider, draft=True,
                              model_sha256=digest(model) if model else None)
    return result


def cascade(source, model, media):
    """Experimental per-frame face proposals from a user-supplied OpenCV XML model."""
    if not model:
        raise ValueError('The OpenCV adapter requires a local cascade XML model.')
    try:
        import cv2
    except ImportError as error:
        raise ValueError('OpenCV is optional. Install its runtime separately or supply tracks.') from error
    detector = cv2.CascadeClassifier(str(model))
    if detector.empty():
        raise ValueError('Cannot load the supplied OpenCV cascade model.')
    capture = cv2.VideoCapture(str(source))
    try:
        fps = capture.get(cv2.CAP_PROP_FPS)
        if not capture.isOpened() or not math.isfinite(fps) or fps <= 0:
            raise ValueError('Cannot read video with OpenCV.')
        masks, index = [], 0
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            if frame.shape[1] != media['width'] or frame.shape[0] != media['height']:
                raise ValueError('Detector dimensions differ from the video.')
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            for x, y, w, h in detector.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=3):
                # Expand to include more of the head. This is still only a proposal.
                left, top = max(0, int(x - w * .3)), max(0, int(y - h * .4))
                right = min(media['width'], int(x + w * 1.3))
                bottom = min(media['height'], int(y + h * 1.3))
                masks.append(dict(kind='face', start=max(0, (index - 1) / fps),
                                  end=min(media['duration'], (index + 2) / fps),
                                  box=[left, top, right - left, bottom - top]))
            if len(masks) > 2000:
                raise ValueError('Detector exceeded 2000 boxes. Use a shorter clip or consolidate tracks.')
            index += 1
        if abs(index / fps - media['duration']) > max(.2, 2 / fps):
            raise ValueError('Detector did not read the complete video.')
        return dict(version=1, masks=masks)
    finally:
        capture.release()
