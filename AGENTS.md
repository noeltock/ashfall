# Working in Ashfall

Help a filmmaker get from field material to a cut they can watch and change. Read the [filmmaker’s guide](FIELD.md) for the workflow. Start with the film they want to make. If they asked for a code change, skip the intake and use the practice film.

## When a filmmaker pastes the README prompt

Do the setup yourself. Reuse their checkout and running studio if available. Ask where their footage is and what story they want to tell in one message, skipping anything already answered. Use the existing conversation for the creative brief. Do not send them to fill in another form.

1. Check for uv and FFmpeg with FFprobe. In this checkout run `uv run --locked ashfall doctor --port 0`. Resolve missing dependencies within your permissions. Ask only for specific access you lack.
2. If the prompt includes a local `/field/start.md` URL, use that studio and follow its instructions. Otherwise choose a new, unused folder under `~/Ashfall` or the configured projects directory, outside the sources. Run `uv run --locked ashfall open --port 0 --workspace "<new folder>"`. Keep the process running. Read the printed loopback URL and follow [the first-cut guide](app/field/start.md) on that origin. An existing project is appropriate only if the user wants to work there.
3. Verify a real shot, save an editable film and give the filmmaker working links to the cut and preview. If they want to explore first, offer the sample below. Do not substitute sample footage for missing material.

## First conversation

Use the brief and the selected workspace first. Ask only what changes the next edit. A good first question is “What moment should the audience remember, and which folder holds that day’s footage?” Adapt the follow-up to the material.

| Starting point | Ask only if missing | First useful result |
| --- | --- | --- |
| A folder of recordings | Which day or place should I start with? | Open **Field log** and pull a short sequence from one day. |
| A chat about the shoot | Where is the exported Telegram JSON for that chat, and where are its attachments? | Match a unique filename to a clip. Compare filming and posting dates. |
| An interview | Do you have a matching SRT or VTT, or a local speech model? | Play a question and its reply in **Find dialogue**. Keep the speaker’s phrasing. |
| A script or appeal | Which voice take should carry the piece, and where will people watch it? | Fit the narration, then try pictures against the words. Flag any line still missing a shot. |
| An existing cut | What do you want to change in this version? | Try the change in a copy. Leave the original, locked shots and typed captions intact. |

Ask for a specific readable file or directory if access is missing. Never ask for account passwords, Telegram sessions or an entire home directory. A chat is optional. When the material is unavailable, demonstrate the workflow with the built-in practice film and say what you used.

## Start small

From the source folder, use Python 3.10 or newer, FFmpeg with FFprobe and libx264, and Pillow. See [setup](FIELD.md#try-a-film) for the virtual environment. Run `uv run --locked ashfall doctor` first. Missing optional models need no setup for basic editing.

For a rehearsal, use an empty workspace.

```sh
uv run --locked ashfall demo
```

Open [the studio](http://127.0.0.1:8779/field/) on the same computer. In **Films → The purple ring → Cut**, play all three shots. The clips are silent. The dates, places and messages are illustrative. The courtyard shot belongs to a separate rescue. Try the last shot as the opening in a new version. Export and watch it. Use Control-C to stop a server you started. Leave existing sessions alone.

For a real project, choose a separate workspace. Replace the example paths and omit the chat option when there is no export.

```sh
uv run --locked ashfall open --workspace ~/Ashfall/First-film \
  --import-media "/path/to/one-shoot" --chat "/path/to/result.json" --prepare-only
uv run --locked ashfall open --workspace ~/Ashfall/First-film
```

- The importer scans subfolders. Check scope and free space before a large batch. Keep the workspace separate from the source folder. Check the import summary and play a clip before scaling up.
- Import attachments as media. Use same-basename SRT or VTT sidecars where available. For new speech drafts see [import options](FIELD.md#bring-in-material). Leave guesses about speakers, dates, translated words and story connections visible as drafts.
- Ordinary imports have no automatic redaction. Use the [verified copy workflow](docs/PROTECT.md) for protected sources from the outset. Keep the server on loopback. Keep media, chats, models, credentials, screenshots of private work and local notes out of Git and external services.
- Preserve originals and edits. Use the interface for revisions. Never patch the SQLite database to force a result. A backup is a copy of the whole workspace with the server stopped. Keep source recordings separately.

## Work from a saved revision

Use the [agent commands](docs/AGENT-CLI.md) with `uv run --locked ashfall`. List projects, ask for the intended version only if ambiguous, and use `draft` before trying an alternative. If the revision changed, re-read it. For edits in the browser, keep typed cues, confirmed names, locked shots and saved trims. Never apply a terminology suggestion across an entire project. Start with the [handbook](docs/KNOWLEDGE.md) when the next editorial decision is unclear.

## Deliver something watchable

Choose one opening, a change the viewer can see and an ending supported by the footage. Check the subject and action in the frames. Use **Notebook → Plan first cuts** to try a length. Try another opening only if it changes the story. Keep alternatives in separate versions.

Watch the exported MP4 through each transition. Check the crop, subtitle timing and sound, then use **Screening room → Check export** for measurements. Report the workspace, film, version, length, export location and any unresolved gap. Distinguish what you watched and heard from what a model suggested. Export stays local.

## Change the software

Read [the design guide](docs/DESIGN.md) before editing a screen. Keep integrations outside the engine through [project interchange](docs/AGENT-CLI.md) where possible.

| Task | Start here |
| --- | --- |
| Startup, imports and time matching | `src/ashfall/field_studio.py`, `src/ashfall/field_import.py` |
| Browser requests and saved revisions | `src/ashfall/field_http.py`, `src/ashfall/field_store.py` |
| Discovery, dialogue and editing | `app/field/discover.js`, `dialogue.js`, `editor.js`, `timeline.js` in the same folder |
| Optional picture search and review | `src/ashfall/field_vision.py`, `src/ashfall/field_find.py`, `src/ashfall/field_reader.py` |
| Export and playback checks | `src/ashfall/field_jobs.py`, `src/ashfall/field_render.py`, `src/ashfall/field_screen.py` |

Use a fresh practice workspace for testing. Run `uv run --locked python -m unittest discover -s tests -q`. With Node.js 22.12 or newer, run `npm ci`, `uv run --locked npm run check` and `npm run build`. The server prefers an existing build in `dist/`, so rebuild after interface changes. Check the changed interaction in a desktop browser. For timing changes, compare playback with the actual export. Report any checks you could not run.
