# Ashfall

For an agent-led start, copy [the README prompt](README.md#start-with-your-agent) into your usual local agent. If the studio is running, choose **Get started → Copy prompt** instead. Paste it in chat and tell the agent what you filmed. Keep the studio open while you work.

## Prepare your material

- **Footage.** Point your agent to the folder containing your videos. Keep camera and shoot-day subfolders intact. If your footage is already spread across drives, give the agent the paths instead of moving originals.
- **Telegram chats, if you have them.** Export each chat as JSON with its media. Keep a separate chats folder with one subfolder per export so each `result.json` stays alongside its attachments.
- **Filenames and metadata.** Keep the original files. Matching filenames can connect a video to a message, even if it was posted later. Camera timestamps and embedded GPS coordinates can help establish when and where you filmed. See [filming days](docs/FIELD-DAYS.md) for how Ashfall handles conflicting dates.

## Try a film

Use a current desktop browser on the same computer. You need Python 3.10 or newer, FFmpeg with FFprobe and the libx264 encoder, and Pillow for the practice film, titles and captions. From the unpacked folder on macOS or Linux, run

```sh
uv run --locked ashfall demo --browser
```

Ashfall opens a free local port and prints the address in your terminal. Open that address if your browser doesn’t launch. **The purple ring** is a 12.8-second practice film. Three silent clips follow Nari from the shelter to the grass. The courtyard clip shows a different dog and stays outside the cut. We wrote the messages and chose example dates and places for the exercise.

1. Open **Field log** on 8 June and read the message posted on 9 June. Search **Library** for `grass`. Which of the two shots shows the ring?
2. Open **The purple ring** under **Films**. Switch to **Cut**, choose the last shot and select **Try as opening**. You now have two versions to work with.
3. Press Space, or the play button under the picture, to play the whole film. The **Timeline** shows every shot at its length over the film's sound; drag along it to move the playhead. Drag either end of a shot's strip, beside the picture, to trim it, or drag its middle to slide the range. **Export** saves an MP4. Open it in **Screening room**, add a note and choose **Edit this shot**.

In **Cut**, the keyboard edits while you watch. Space or K plays and pauses. J and L step back or forward a second, and the arrow keys step a frame (Shift for a second). I and O set the shot's start and end at the playhead. Up and Down choose the previous or next shot. `[` and `]` move it earlier or later. S splits at the playhead and Delete removes the shot. M mutes the preview. Command-Z or Control-Z undoes, one step at a time. With a strip handle focused, the arrow keys move that edge. A shot that carries someone's voice keeps its length, so any drag slides the picture under the same words. **Play cut** still opens the full-screen player.

The **Sample project** badge stays beside the workspace name while you explore. Choose **Get started → Copy prompt** to work with your own footage. You can also create a separate workspace from **Import → Create project**. Ashfall keeps the sample and your practice edits separate.

Press Control-C in the terminal to stop the session. Reopen your project with `uv run --locked ashfall open --browser --workspace "$HOME/Ashfall/My film"`, substituting your project name. The sample command leaves populated workspaces alone. If you already tried an earlier demo, run `uv run --locked ashfall demo --workspace ~/Ashfall/Nari` to open a fresh copy. To start fresh, use `uv run --locked ashfall open`. This opens a separate workspace under `~/Ashfall/Studio`. Reuse any `--workspace` folder to return to it. Another port, such as `--port 8780`, lets you open a second project.

### Install with pip

If you prefer pip, run these commands instead of the uv setup. Use `ashfall` in place of `uv run --locked ashfall` in the rest of this guide.

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r requirements.txt
python3 -m pip install --no-deps .
ashfall doctor
ashfall demo
```

## Bring in material

**Import** copies your selection into the workspace and makes playback copies. For large collections, the command line reads your folders in place and stores just the prepared media and metadata. This example starts a new workspace and imports a folder and a chat.

```sh
uv run --locked ashfall open --workspace ~/Ashfall/River \
  --import-media "/path/to/recordings" --chat "/path/to/result.json"
```

Use `ashfall import --dry-run` with the same paths to see the scope and free space before importing. The suggested working space allows twice the input bytes and 2 MiB per item. Highly compressed inputs, photos, uploads and multiple exports may need more. Playback media fits within 1920 pixels on either axis. Keep camera files for any full-resolution finish.

Folders are scanned recursively. Originals stay in place. Identical media share a source ID. Use `--date 2025-06-08` and `--place "North landing"` for a batch that belongs together. Otherwise the importer looks in the filename, enclosing folder and recording metadata. **Edit details** lets you adjust a studio entry. Add `--prepare-only` to exit after importing.

- A transcript with the same base name beside the original, such as `ferry.srt` alongside `ferry.mov`, adds timed, searchable speech. WebVTT also works. In the browser, import the transcript with or after its recording.
- For speech drafts, install whisper.cpp separately and supply `--whisper-model "/path/to/model.bin"` during a folder import. This uses the local `whisper-cli` executable. Add `--translate` for English with a multilingual model. No model is bundled.
- Chat accepts Telegram Desktop JSON or a JSON array like the example below. Add attachments as media separately. A unique filename can connect a message to footage. A date in a caption can suggest a day for nearby uploads from the same sender. The recording date takes priority and the message keeps its posting date.

```json
[
  {"date":"2025-06-09T07:15:00","from":"Jo","text":"Last crossing on 8.6.2025","file":"ferry.mov","place":"North landing"}
]
```

## Work in any order

**Library** searches names, places, descriptions and transcripts. Use quotes for a phrase. Click a transcript line or scrub the strip. When the importer finds a scene change, **Select this shot** takes the span around the playhead. Mark in and out, then choose **Keep** for a select or **Use in…** to attach the range to a film or idea.

**Field log** groups recordings, chat and notes by day. Keep a quote or start an idea with a picture. **Notebook** holds those ideas until you want to turn one into a film. **Make a film** leaves the idea intact.

**Films** gives each project a script, storyboard and cut. Write a line per picture. **Suggest pictures** looks at empty lines, leaving chosen shots in place. The finder uses words in descriptions, speech and tags, plus the material already in the cut. It works best with descriptive notes. Group related words in **Settings → Shot finder**. Picture cues pair a script phrase with a description of what to find.

In **Settings → Editing**, choose a frame, export size and brief for new films. Existing films keep their settings. You can also change the suggested shot length. **Workspace** holds the project name, default location and editing notes. **This computer** shows which local tools are ready.

In **Cut**, select a shot in the timeline. Drag the trim handles in the shot panel or focus a handle and use the arrow keys. Choose **Picture** for framing, **Sound** to mute or clean audio and **Text** for titles and captions. The player stays in place as you change tools.

For an interview, select a recording with timed speech and choose **Clean takes**. Earlier repetitions start unchecked. The new draft shortens long pauses. **Suggest cutaways** looks for pictures for the spoken lines. To choose one yourself, preview a shot and use **Keep voice**. You can slide the picture under the words, then return to the speaker at any time.

**Screening room** lets you compare exports at the same point. Pause and choose **Add note** to save a comment at the playhead. Select a note to jump back to that moment. Notes stay with the version you watched. If the working film has changed, **Copy edit at playhead** returns to that earlier cut in a new draft. For earlier drafts, choose **Film actions → Earlier edits** in a film or **Earlier edits** in an idea.

## Find the story

**Discover** groups possible leads from dated recordings, places and conversations. Open a lead to see the field account and play the suggested opening and ending. **Other footage to try** looks for words in shot descriptions and checks for shared days or places. These connections are suggestions.

With timed English speech, choose **Find dialogue**. Try a name or a phrase in the filter. Play the question and its reply, save the exchange in the notebook or open an editable copy. The search uses punctuation and timing. It can miss a conversation if the transcript has no question marks or runs several speakers together.

With the [local director](#read-pictures-with-a-local-model) connected, **Find story ideas** proposes up to three sequences. It looks for footage outside the existing storyboards as well as follow-ups. **Read these shots** works on a single lead. Open **Shot choices and gaps** to see which pictures support the idea. Check that the subject is the same and the proposed ending really happened. Model descriptions stay in the edit notes.

For a story you already have in mind, attach a few ranges to a notebook idea. Choose a shot, assign its role and write a short on-screen line if it needs one. Choose **Plan first cuts**. The studio keeps your idea intact. A shot can be a few seconds from a long recording.

Try a 15, 30, 60 or 90 second target. Each approach uses a different starting point or rhythm. If two approaches produce the same sequence, you see it once. A short supply of pictures can leave a cut under target. Choose **Edit a copy** to start trimming. **Lock** keeps that shot and its text in the next automatic cut. **Film actions → Make another cut** can work from your current edit or revisit the original material for a different length. Rebuilding can change unlocked shots and wording.

**My edits** offers another first cut when the workspace has enough history. Three films with timing changes can supply a typical opening, middle and ending. For a new version of the same story, the studio can also reuse overlapping trims and captions and skip shots you removed. Generated copies alone do not count. Turn this off in **Settings → Editing → Use my past edits**. **Lock** is the way to guarantee a particular shot survives a rebuild.

## Find pictures without captions

Picture search is optional. From the unpacked folder, run

```sh
python3 -m venv ~/.ashfall/tools/venv
~/.ashfall/tools/venv/bin/python -m pip install -r requirements-vision.txt
uv run --locked python -m ashfall.field_vision --install
```

Setup downloads a pinned image and text model and verifies the files. Reload the browser and choose **Settings → This computer → Index imports**. Repeat that step after importing new footage. The index stays on this computer. Processing long recordings can take time.

Describe a visible action in **Discover**. Try “hands unloading supplies” or choose **Find similar** on a frame in the library. **Find related footage** compares several views from a story and searches other recordings. Similar scenes can show different people, places or animals.

The index samples most clips four times per second for light, motion and detail. Long files use wider intervals. It also measures quiet passages. These readings help avoid brief shakes and blank frames. Identifying an event or a person still needs a look at the pictures.

## Read pictures with a local model

This optional feature has been tried on Apple silicon with Python 3.11 and a local four-bit MLX snapshot of Qwen3-VL-4B-Instruct. It needs its own environment. The other tools work without it. From the studio source folder, replace the example path with the absolute path to your existing model directory. It must contain the configuration, tokenizer and weights.

```sh
python3.11 -m venv ~/.ashfall/tools/director
~/.ashfall/tools/director/bin/python -m pip install 'mlx-vlm==0.8.4'
printf '%s\n' '/absolute/path/to/model' > ~/.ashfall/tools/director-model.txt
```

Reload and look for **Local director** in **Settings → This computer**. The reader runs offline, one request at a time per server. It samples the start, middle and end of up to twelve moments in a lead or up to 24 shots in an export. It can overlook a quick gesture, confuse subjects or describe a scene incorrectly. There is no audio input to the picture model. Results are cached in this workspace. The first pass can take a minute or more.

## Keep your own editing notes

Put Markdown files in the `knowledge` folder inside the workspace, such as `~/Ashfall/River/knowledge/structure.md`. Use headings and short paragraphs. **Settings → Workspace → Browse notes and packs** finds passages there. A story brief and **Review cut** can open a search in context. The studio reads local notes as reference material. They do not change the cut on their own.

For subtitle work, keep a separate file for each subject, such as `knowledge/river-crossings.md`. Use the original phrase, spelling variants and likely mistranslation in the heading. Write the context and the proposed subtitle on one line beneath it. Include a clip reference and distinguish a suggestion from a saved edit or a speaker’s correction.

```md
## La última salida · departure · exit
Spanish. The crew are discussing the ferry schedule. “Last departure” fits here. Keep “exit” for a door. Suggested reading · ferry interview at 00:12.
```

Search for a distinctive word of at least three characters. The results show the closest passage from each file. Use the clip to decide which meaning fits before editing a caption.

To adjust first cuts and review suggestions, add `knowledge/profile.json` inside the workspace. All fields are optional. These are the defaults.

```json
{
  "opening": 3,
  "ending": 5,
  "turn": 0.55,
  "longShot": 8,
  "words": 10,
  "characters": 60,
  "readingSpeed": 17
}
```

Opening, ending and long shot values are seconds. The turn is a fraction of the running time. Words and characters apply to the first title. Reading speed is characters per second. Reload after a change. Existing cuts keep their trims.

## Cut to the voice

For a script with pictures, import a recording and its transcript. Choose **Film actions → Fit narration**. The studio looks for the phrases in order and moves the pictures to those words. **Fit new take** repeats this with another recording in a new copy. A word track gives finer timing than subtitle lines. The new recording plays continuously, including any pauses. For a recording with retakes, start with **Clean takes** instead.

Use **Voiceover** when the speaker is off screen. With picture search installed, the studio can suggest footage for gaps. Check the labels in the cut. Uncovered audio may have a blank picture. A typed caption replaces draft cues for that shot until you clear it. Captions follow the voice when you slide the picture.

**Film actions → Music** uses an audio file from your workspace. Pick a level and play the cut. Short tracks repeat. The preview approximates the level. Listen to the export for the final mix.

## Watch and revise

Choose **Review cut** in the Cut view. Select a note to jump to the shot. A shaky passage may have an alternative in the same source. **Try in a copy** keeps the duration and lets you compare the two edits. Feedback never blocks saving or exporting.

In **Review cut**, choose **Check framing**. Compare the start, middle and end of each shot in the film’s frame. **Fit** keeps the entire picture. **Fill** shows how much will be cropped and lets you slide the picture. Step through the shots and choose **Create a copy** to keep your changes. Locked shots keep their fit and position. Changing the film’s aspect ratio affects every shot in the copy.

In **Screening room**, **Check export** reads the actual MP4. It measures loudness and peak level, looks for quiet sound, and samples the middle of the picture for freezes and black frames. Click a reading to jump there. A still photo or a deliberate blackout may be exactly right.

Choose **Review cut** in the screening room for picture notes from the local model. Without the model, **Review timing** still checks the exact edit behind the export. Select a note to return to that moment. If there’s a timing change to try, **Edit a copy** opens it separately. The original export and your current draft both stay available.

To compare drafts outside the app, download their JSON files. With Node.js installed, run `node scripts/field_benchmark.mjs revised.json original.json`. For a batch, use two directories of matching filenames. Compare shot lengths, repeated ranges, narration coverage, fast captions and locked shots. These are editing clues. Watch both films to judge which works better.

## What leaves the edit

- **Export** makes a local H.264/AAC MP4 at 30 fps. Pick where the film is going beside **Export**: Reels, Stories, TikTok and Shorts (1080×1920), an Instagram or Facebook feed or LinkedIn (1080×1350), a square post (1080×1080), or YouTube, a website or a screen (1920×1080). The frame and size follow from the choice. **Quick draft** renders the same frame at 720 for a fast check. Changing the destination changes the frame, so check the framing of each shot afterwards. The renderer works from prepared copies. Check the export for final sound, framing and typography.
- Script lines without pictures stay in the script. Only placed shots play in the cut. Choose **Use script line** for a caption, or edit timed cues individually.
- **Film actions → Download files** gives you a timecoded CSV shot list, a plain text script, SRT captions or a JSON draft. The draft references media IDs within the workspace.

## Storage and recovery

Keep the entire workspace folder together. It contains a SQLite database, playback copies, imports, speech files and exports. Copy the folder while the server is stopped to back it up. **Download workspace notes** saves current documents only. Keep your original recordings separately. Browser uploads, earlier exports and intermediate files beside each render can take substantial disk space.

Ashfall saves a database snapshot under `backups/` on the first reopen each day, rotating seven slots. A separate snapshot precedes a schema upgrade. To recover, stop the server, copy the workspace to a fresh folder, move its database and any SQLite sidecars aside and copy the chosen snapshot there as `studio.sqlite3`. Open the copy and verify the film, cues and media before resuming. The snapshots contain edits and references only. Keep a full backup for media recovery.

The server listens on loopback. There is no publishing step.

## Contributing

The interface lives under `app/field`. The server, importer, workspace, export jobs and renderer are in `src/ashfall/field_*.py`. Run `uv run --locked python -m unittest discover -s tests -q` and try changes on the practice film. For playback work, watch transitions and inspect the rendered result.

The browser runs the source modules directly with system fonts. An optional Vite build bundles the interface with Geist fonts. With Node.js 22.12 or newer, run `npm ci`, `uv run --locked npm run check` and `npm run build`. When `dist/field/index.html` exists the server uses that build, so rebuild after editing the interface. Keep media, chat, models and generated workspaces outside the source tree or under the ignored `local/` folder.
