# Protect local footage

Protect renders timed boxes into a new MP4. Faces receive a fully opaque coarse mosaic. Phones and plates receive Gaussian blur, with stronger blur for plates. No model, account or network connection is needed when boxes are supplied. Use the workspace option below to keep the editor linked to the current masks and protected copy.

## Edit a verified copy

```sh
ashfall protect --source recording.mp4 --tracks masks.json --output safe.mp4 --workspace ./film
```

Keep all four files together and available. These are the original, masks, protected movie and receipt. Use `--verify` with the same options to import an existing copy. The editor prepares its media, poster and filmstrip from the verified movie only. Changes to those prepared files or the inputs make the linked shot and dependent exports unavailable. Generate a new copy and replace the affected shots in a new edit. Each protected import creates a separate shot.

An ordinary file import has no live protection check. Avoid importing a folder containing the originals. A project handoff copies prepared pixels as an independent snapshot without the linked private paths. Changes in the sending workspace cannot revoke copies already handed off.

## Supply boxes

Use source-relative seconds and coded video pixels. Each box holds its position for its entire interval, including its start and excluding its end. Split a moving track into overlapping intervals and cover the whole head, including entries and exits. The command does not interpolate between boxes or infer identity. Include every required box before treating footage as protected.

```json
{
  "version": 1,
  "masks": [
    {"kind": "face", "start": 0, "end": 2.5, "box": [40, 20, 160, 180]},
    {"kind": "phone", "start": 1, "end": 3, "box": [320, 240, 80, 120]},
    {"kind": "plate", "start": 0, "end": 3, "box": [600, 400, 140, 60]}
  ]
}
```

```sh
ashfall protect --source recording.mp4 --tracks masks.json --output protected.mp4
ashfall protect --source recording.mp4 --tracks masks.json --output protected.mp4 --verify
```

Output and receipt must both be new files. A failed render never returns the source as a substitute. A changed plan needs a new output filename. Empty plans, invalid coordinates and intervals outside the video fail explicitly. Fractional coordinates expand outward and align outward to chroma pixels. Up to 2000 boxes are supported per render. Split longer material into separately prepared clips rather than building an unbounded filter graph.

The output retains the first video stream and audio streams. It drops source metadata, chapters, attachments, subtitles and other video streams. It encodes H.264 and AAC using system FFmpeg and FFprobe. Captions should be applied above the protected video during the final edit. Videos with rotation metadata must first be normalized to upright pixels, with boxes defined against that normalized copy. HDR and variable frame rate footage need separate visual and timing trials. This first implementation has hard rectangle edges and no tracking or feathering.

## Check provenance before every use

The adjacent `protected.mp4.protect.json` receipt records the SHA-256 of the source, normalized boxes and protected output, the masking policy, video dimensions and duration, and the installed FFmpeg version. Its generation digest changes when an input, model provenance, policy or tool version changes. Maintainers must increment `POLICY` whenever rendering behavior changes. Receipts contain no absolute source or output paths. These are integrity receipts for local workflows, not signed attestations against a malicious editor.

```python
from ashfall.protect import protect, verify_protected

result = protect("recording.mp4", "masks.json", "protected.mp4")
current = verify_protected("recording.mp4", "masks.json", "protected.mp4")
media_path = current["output"]
```

`protect` and `verify_protected` return dictionaries or raise. The command dispatcher accepts a list beginning with `protect`, emits one JSON result and returns zero on success or one on failure. The verifier reads and hashes the full files. Missing files, changed source bytes, changed masks, changed FFmpeg or policy, and altered protected bytes fail. Callers must stop or regenerate on verification failure. They must never use the unredacted source as a fallback. Keep the verified file stable while a preview or export reads it. Verification and use are separate operations, so callers must prevent concurrent file replacement.

A matching receipt proves that the same mask plan produced the current copy. It cannot prove that a detector found every face or that the boxes cover all sensitive content. Watch the whole protected clip at its intended size before using it. No detector quality or real-footage protection claim has been established by the synthetic tests.

## Optional local detectors

A trusted local provider can return the same sidecar format. This is opt-in Python code execution, not a sandbox. A provider may have its own dependencies and behavior. Only load code you trust to run locally. The supplied adapter performs no downloads.

```python
def boxes(*, source, model):
    return {"version": 1, "masks": [
        {"kind": "face", "start": 0, "end": 1, "box": [20, 20, 100, 100]}
    ]}
```

```sh
ashfall protect --source recording.mp4 --provider my_detector:boxes \
  --model local-model.bin --output protected.mp4
```

The provider receives local `Path` objects. The model is optional unless required by that provider. Generated proposals are saved exclusively as `protected.mp4.tracks.json` for inspection and later verification. Provider name and model hash are retained in the receipt. No weights or detector runtime are bundled. Each model and runtime needs its own terms, resource and accuracy review before distribution. Provider exceptions fail the command and never trigger raw fallback.

The experimental `opencv-cascade` provider uses an explicitly supplied local cascade XML file and an independently installed OpenCV Python runtime. It processes every frame on CPU, expands detected face boxes and pads them by a frame on either side. It proposes all detected faces, with no identity selection, and does not detect phones or plates. It misses profiles, occlusions and undetected faces. It is a draft generator, not a complete protection system. No weights are discovered, bundled or downloaded automatically. There has been no detector accuracy trial.

```sh
ashfall protect --source recording.mp4 --provider opencv-cascade \
  --model face-cascade.xml --output draft-protected.mp4
```

For manual verification after a provider run, pass its saved tracks using `--tracks`. Edits to that sidecar invalidate the old receipt and need a new render. With optional detectors disabled, manually supplied tracks continue to work with only the base media toolchain.

## Synthetic proof

```sh
PYTHONPATH=src python3 -m unittest discover -s tests -p test_protect.py -v
```

The fixture contains fine image texture and a generated tone. Pixel checks cover all three mask kinds, active and inactive intervals, unchanged regions, preserved audio presence and unchanged original bytes. Failure checks cover changed masks, changed sources, tampered output, missing output, existing targets and encoder failure. Provider plumbing is tested with a fictional callable. Real detector quality, audio listening and production footage are outside this proof.
