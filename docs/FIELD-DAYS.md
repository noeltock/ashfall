# Filming days and late uploads

Field log groups footage by its filming day. A chat attachment keeps its posting day separately. A unique attachment filename links the two. Repeated filenames on either side stay unlinked rather than choosing a recording arbitrarily. Existing explicit links keep their source identity.

## Correct a camera clock

Pass an integer number of seconds to the import command. Positive values move the camera clock forward. Negative values move it back. For a camera running two hours ahead, use the following command.

```sh
python3 -m ashfall --workspace local/first-film \
  --import-media /path/to/shoot --camera-offset -7200 --prepare-only
```

Apply the offset only to the folder from that camera. An offset applies to embedded camera timestamps, including a change across midnight. It does not shift dates written in filenames, folder names, messages or manual corrections. The timestamp keeps its embedded timezone. No timezone is inferred from GPS or the computer running the import.

The Python importer accepts the same adjustment.

```python
from pathlib import Path
from ashfall.field_import import ingest
from ashfall.field_store import Workspace

work = Workspace('local/first-film')
shot = ingest(work, Path('/path/to/recording.mov'), camera_offset=-7200)
```

Reimport the same original with a different offset to correct the inference. Content hashing keeps the shot ID stable, so existing cuts and annotations still refer to the same source. Supply the offset again when repeating that import. An omitted offset means zero.

## Which date wins

1. A filming day corrected in the library annotation
2. An explicit import date supplied with `--date`, including a previously supplied date
3. The embedded camera timestamp after adjustment
4. A date in the filename, then its immediate parent folder
5. A caption date from a uniquely matched chat attachment, then its posting day

Imports made before camera evidence was recorded keep their saved date because its original basis is unknown. Changing an import offset never changes a saved annotation. Filmmakers can correct a day and keep cutting even when other evidence disagrees.

## Read the evidence

Day links expose the camera, filename, folder, caption and posting dates when available. Disagreeing dates and repeated attachment names are marked as uncertain. A late posting date alone is normal and does not mark a conflict. A matched message appears on the filming day as well as the posting day. A caption date remains a suggestion and cannot silently move footage that already has a filming date.

Embedded decimal ISO 6709 GPS tags are retained locally as coordinates with their metadata basis. Coordinates are available on demand, with no online map or reverse geocoding. Missing or malformed metadata leaves the rest of the import usable. The importer does not read filesystem modification dates as filming evidence, invent places from coordinates, or extract camera telemetry tracks or photo EXIF GPS.

The original timestamp, applied seconds, candidate dates and selected basis stay with the source row. Original media stays untouched. GPS, chat messages and project data remain in the local workspace.
