# Extending Ashfall

Keep a team's own code in its own repository. A useful first integration is a small converter that accepts an existing field log and writes the dated messages Ashfall already understands.

## A field log in three commands

The [example adapter](../examples/field_log.py) runs with Python 3.10 or later. It reads [one fictional CSV row](../examples/crossing.csv) and creates a new JSON file. Run this from a source checkout after setup.

```sh
uv run --locked ashfall demo --prepare-only --workspace ~/Ashfall/Adapter
uv run --locked python examples/field_log.py examples/crossing.csv ~/Ashfall/Adapter/crossing.json
uv run --locked ashfall open --workspace ~/Ashfall/Adapter --chat ~/Ashfall/Adapter/crossing.json
```

Open **Field log**. The clip was filmed on 8 June and logged on 9 June. Look for the matching attachment. Keep the export name, posting time and entry ID stable on updates. A renamed log describes a separate conversation. The importer reads the attachment name as a clue. Supply the actual media separately.

## Choose a boundary

| Your change | What to exchange | Where to start |
| --- | --- | --- |
| Different chat or dispatch log | UTF-8 JSON, dated messages and optional attachment names | [Field days](FIELD-DAYS.md) |
| Translation or second reading | Timed SRT or VTT, or the local request and response files | [Speech](SPEECH.md) |
| House style or vocabulary | Workspace Markdown, organization defaults and local preferences | [Editing notes](KNOWLEDGE.md) |
| Detector | Timed rectangles or an explicitly chosen, trusted Python callable | [Protect](PROTECT.md) |
| Speaker or team extractor | Timecoded tracks, model IDs and compatible vectors | [People](PEOPLE.md) |
| Separate editor or archive | A selected revision and its prepared media in a versioned folder | [Project interchange](AGENT-CLI.md) |

The interchange format carries a snapshot. Send a new version for a new edit. Live links to original drives stay with the sender. A copy cannot inherit later changes to protection masks. Never give an external provider direct write access to an active workspace database. Provider code runs with your local permissions. Ashfall does not discover or run code found in a project folder.

## Inside the application

```mermaid
flowchart LR
  UI[Desktop browser] --> HTTP[Loopback HTTP]
  Mac[Mac launcher] --> HTTP
  HTTP --> Studio[Workspace services]
  CLI[CLI and agent commands] --> Studio
  Studio --> DB[(SQLite revisions)]
  Studio --> Media[Prepared media]
  Studio --> Knowledge[Handbook and local notes]
  Media --> Render[FFmpeg render]
  Render --> Review[Screening and export checks]
```

* The installed `ashfall` command and browser routes live in `src/ashfall/field_studio.py` and `field_http.py`. The launcher owns a child process, listens only on loopback and waits for active jobs before stopping.
* `field_store.py` assigns new revisions and rejects stale saves. `field_jobs.py` resolves media IDs and checks protected versions. One editor server holds the project lock. Short CLI operations use SQLite directly through the same services. Finish a large import or export before starting another from a separate process.
* `field_import.py` prepares media. `field_days.py` weighs date clues. `field_vision.py`, `field_find.py` and `field_director.py` keep optional model work separate from basic playback. `field_render.py` encodes a saved revision and `field_screen.py` measures the result.
* The browser under `app/field/` shares [design tokens and layout conventions](DESIGN.md). The internal `field` route and existing document keys are retained for workspace compatibility. Browser internals and SQLite tables can change between alpha releases. Prefer files and named commands for external integrations.

Set `ASHFALL_PROJECTS` to change the default projects directory or `ASHFALL_HOME` for separate tool installations. The application tree can be read-only. Keep the live workspace on a local filesystem. Copy it with the editor stopped for a complete backup.
