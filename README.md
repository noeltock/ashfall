# <img src="docs/art/afterprint.png" width="44" height="44" align="absmiddle" alt="" /> Ashfall

**An open-source, agentic video editor for humanitarian filmmakers.** Tell your agent what you filmed. Get a rough cut you can watch, rearrange and finish on your computer.

## Start with your agent

Paste this into Codex, Claude Code or any agent that can run commands and read files on your computer.

```text
We want to bring all our mission footage into Ashfall, an agentic video
editor. Can you get it running on this computer?

Use our local copy or install it from https://github.com/noeltock/ashfall
and follow AGENTS.md.

Ask us where the footage is and what story we want to tell. Find out
if we have Telegram chats, photos, notes or anything else that might
help you piece together what happened. Then make a first cut we can edit.
```

Already in Ashfall? Choose **Get started** for your studio’s prompt. [Prepare your material](FIELD.md#prepare-your-material) or [explore a sample film](#try-a-film).

## From the field to a first cut

We built Ashfall to edit dog rescue footage from Ukraine. The first three images show that footage in reconstructed editor views. Click the last three to see [The purple ring](#try-a-film) in the editor.

<table>
<tr>
<td width="50%" valign="top">
<a href="docs/art/rescue.webp"><img src="docs/art/rescue.webp" width="100%" alt="A rescuer carries a dog towards a crate, with the playhead at 04:20 in the filmstrip" /></a>
<br><br><strong>Find the moment</strong><br>
Scan the frames around the rescue. Mark where the shot starts and ends, then keep it for the cut.
</td>
<td width="50%" valign="top">
<a href="docs/art/words.webp"><img src="docs/art/words.webp" width="100%" alt="The subtitle “Lift your end a little higher” matches the selected line in the transcript" /></a>
<br><br><strong>Search by what was said</strong><br>
Find a line in the transcript and jump to the recording. Listen back as the team lifts the carrier.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/art/privacy.webp"><img src="docs/art/privacy.webp" width="100%" alt="A pixelated face above the mask track and timed subtitles" /></a>
<br><br><strong>Protect a face</strong><br>
Mark the frames that need a mask. Check the protected copy before you bring it into the edit.
</td>
<td width="50%" valign="top">
<a href="docs/art/day-app.webp"><img src="docs/art/day.webp" width="100%" alt="Nari in the grass beside a Telegram message sent the following day" /></a>
<br><br><strong>Rebuild the day</strong><br>
A clip arrives on Telegram the next morning. Find it alongside the rest of the footage from the day it was filmed.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/art/board-app.webp"><img src="docs/art/board.webp" width="100%" alt="Three shots of Nari in the storyboard with the closing shot selected" /></a>
<br><br><strong>Choose the opening</strong><br>
Do we meet Nari at the shelter gate or playing in the grass? Put the shots in order and write a line for each one.
</td>
<td width="50%" valign="top">
<a href="docs/art/practice-app.webp"><img src="docs/art/edit.webp" width="100%" alt="Nari looks up beside the three shots in the cut" /></a>
<br><br><strong>Try another cut</strong><br>
Open a second cut with the purple ring. Compare both versions at the same second in the screening room.
</td>
</tr>
</table>

## Try a film

This **source alpha** runs in a desktop browser. For manual setup, install [uv](https://docs.astral.sh/uv/getting-started/installation/), Git and [FFmpeg](https://ffmpeg.org/download.html) with FFprobe, libx264 and AAC. From the Ashfall folder, only the last command is needed.

```sh
git clone https://github.com/noeltock/ashfall.git
cd ashfall
uv run --locked ashfall demo --browser
```

The sample opens in your browser. In **Films → The purple ring → Cut**, choose **Play cut**. Export the film, select the last shot and choose **Try as opening**. Export that copy and compare both versions in **Screening room**.

The 12.8-second film uses three silent clips of Nari. The courtyard clip in Field log shows a different rescue. Dates, places and messages are examples. If you already have a practice project, use `uv run --locked ashfall demo --workspace ~/Ashfall/Nari` for a fresh copy.

![The purple ring in Ashfall’s Cut view, with Nari in the player and the three shots in sequence](docs/art/practice-app.webp)

Choose **Get started → Copy prompt**. Tell your agent where your footage is and what story you want to tell. Your agent can create a separate project and leave the sample intact.

Press Control-C to stop the session. To reopen a project named River, run `uv run --locked ashfall open --workspace ~/Ashfall/River`. Run `uv run --locked ashfall demo` to return to the sample. The [filmmaker’s guide](FIELD.md) covers pip installation, folder imports, captions, narration, music and recovery.

## Bring a real story

Start small. Point the importer at one shoot and optionally one exported chat. Leave off `--chat` if you have only recordings. Remove `--dry-run` to prepare playback copies, then open the workspace.

```sh
uv run --locked ashfall import --workspace ~/Ashfall/River --dry-run \
  --import-media "/path/to/shoot" --chat "/path/to/result.json"
uv run --locked ashfall open --workspace ~/Ashfall/River
```

Use a separate source folder. Imports include subfolders. Ordinary imports have no automatic redaction. If the project needs protected footage, start with the [verified copy workflow](docs/PROTECT.md). Keep originals and a separate backup of the workspace.

## Choose the tools you need

| Task | What runs locally |
| --- | --- |
| [Build a field log](docs/FIELD-DAYS.md) | Camera metadata, optional GPS, file and message dates, clock offsets and editable links. |
| [Compare speech](docs/SPEECH.md) | Import SRT or VTT, run an optional whisper.cpp model, or compare a second timed reading from an independent runner. |
| [Find pictures](FIELD.md#find-pictures-without-captions) | Optional CLIP ViT-B/32 search and a separate MLX picture reader for Apple silicon. Model downloads are separate. |
| [Prepare protected copies](docs/PROTECT.md) | Timed face mosaics and plate or screen blurs from supplied boxes. The optional face detector produces proposals. Review coverage yourself. |
| [Review team appearances](docs/PEOPLE.md) | Opt-in matching of supplied voice and face tracks. An external extractor supplies the vectors. |
| [Consult editing notes](docs/KNOWLEDGE.md) | Six handbook chapters, optional animal rescue and Ukraine terminology packs, and your own local notes. |
| [Export a cut](FIELD.md#what-leaves-the-edit) | H.264/AAC MP4 in four frame shapes, SRT, a script, a shot list and editable project transfers. Nothing is published. |

## Work with an agent

Point your agent at [AGENTS.md](AGENTS.md) and the workspace you choose. A brief can be as simple as this.

> Find the shot with the purple ring. Try opening with it and hold until Nari looks up. Keep the original cut and give me an editable copy and an MP4 to compare.

The [first-cut guide](app/field/start.md) works with the running studio. The [agent commands](docs/AGENT-CLI.md) use the same project revisions as the browser. An agent can search, duplicate a saved revision, transfer a project, render and inspect the result. Editorial decisions stay in editable drafts.

## Build with us

[Contributing](CONTRIBUTING.md) · [Report a security issue](SECURITY.md) · [Source release checks](docs/RELEASE.md)

Start with the [field log adapter](docs/ARCHITECTURE.md), [design guide](docs/DESIGN.md), [editing handbook](knowledge/README.md) and [Apple silicon prototype notes](docs/DESKTOP.md). The local launcher is experimental and has no Developer ID signature or notarization.

Code is licensed under [Apache 2.0](LICENSE). Original written guides and terminology use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The footage and stills have [separate terms](THIRD_PARTY_NOTICES.md).
