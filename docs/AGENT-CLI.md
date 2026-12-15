# Agent workflow

Choose one workspace folder. All commands print one JSON object. A successful command has `ok` set to `true`. Failures have `ok` set to `false`, an `error` object with `code` and `message`, and a nonzero process status. IDs and revisions come from the workspace services used by the browser. Never edit the database directly.

```sh
ashfall projects --workspace ~/Ashfall/Practice
ashfall search --workspace ~/Ashfall/Practice --query grass
ashfall search --workspace ~/Ashfall/Practice --query 'a dog rolling in the grass' --mode pictures
ashfall draft --workspace ~/Ashfall/Practice --id FILM_ID --rev 1 --title 'Another opening'
ashfall export --workspace ~/Ashfall/Practice --id FILM_ID --rev 1
ashfall inspect-export --workspace ~/Ashfall/Practice --id EXPORT_ID
```

`projects` lists saved films, notebooks and selects with their latest revisions, plus local exports. It examines the selected workspace only. Text search needs no model and returns shot, speech, message and document matches with IDs and available timings. Picture search uses the optional model and existing picture indexes. Text search accepts `--limit` from 1 to 200. Picture search can reduce the engine result with the same flag.

`draft` makes an editable copy of the current revision. It preserves scenes, their order, locks, typed captions, narration and soundtrack. A stale revision returns `revision_conflict`. Refresh the project list before making another copy. Export accepts an explicitly selected saved revision, including a historical revision, and waits until the movie is ready. Its receipt includes the export ID, revision, duration and local path. Inspection decodes the export and measures sound and picture events. These measurements do not replace watching and listening to the movie.

## Try a different opening

Run `ashfall guide` to read this page from an installed copy. For a first exercise, use a fresh folder. Run `ashfall demo --prepare-only --workspace ~/Ashfall/Practice` and then try this command.

```sh
ashfall draft --workspace ~/Ashfall/Practice --id sample_film --rev 1 --opening 3 --title 'Start on the grass'
```

Shot numbers begin at 1. Only the duplicate changes. The complete shot moves with its audio, cues and framing. Moves across a locked shot or a narration track are refused. Make a plain draft and choose cutaways in the editor for those cases. Pass the returned document ID to `export` with revision 1.

## Move a chosen version

```sh
ashfall project-export --workspace ~/Ashfall/Practice --id FILM_ID --rev 1 --destination ./film-copy
ashfall project-import --workspace ./another-workspace --source ./film-copy
```

The destination must be new. A version 1 `ashfall-project` folder contains `project.json`, the selected prepared MP4 files and a reference movie if that exact version was already exported. Media entries have unique `id` and `source` identities, a relative `file`, its SHA-256 and selected source metadata including available word timings. The `document` retains the chosen scene ranges, captions, framing, locks and audio settings. No account or original-source resolver is used.

Import validates the format, all referenced media, relative paths and checksums before preparing media through the usual importer. Every import creates a new document ID and revision 1. It remaps scene pictures, separate narration, caption source identities, the speaker and the soundtrack. Repeating an import reuses content-addressed prepared media. It preserves the original revision and source workspace. Ashfall marks prepared MP4s for direct transfer. The receiving editor checks the streams, makes an independent copy and verifies its SHA-256. Compatible H.264 movies keep their encoded picture and sound. Older packets or incompatible media use the normal preparation path. Keep camera originals for full-resolution finishing.

Only media and text attached to that version travel. Workspace notes, conversations, history and other films do not. The reference movie is preserved in the receiving workspace's `references` folder. Unsupported graphics, grades and effects are listed in `unsupported` and are not promised to render. Missing media or an unsafe path produces an error without substituting another shot. Use already protected prepared footage when protection is required.

The command runs locally and never publishes. Keep workspaces and handoff folders outside the source checkout. Stop a server you started before copying a whole workspace as a backup. A project interchange is a selected editable version, not a complete workspace backup.
