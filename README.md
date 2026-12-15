# Ashfall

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

Already in Ashfall? Choose **Get started** for a prompt linked to your open studio. [Prepare your material](FIELD.md#prepare-your-material) or [explore a sample film](#try-a-film).

![A rescue team carries a dog to a waiting crate in Ukraine. One team member’s face is pixelated.](docs/art/cover.jpg)

Ashfall grew out of filming dog rescues in Ukraine. In the [practice film](#try-a-film), you get to choose where Nari’s story starts. Do we meet her at the shelter gate or in the grass with a purple ring?

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/art/log.jpg" alt="Field log player and filmstrip showing a rescuer carrying a dog past a blue door" />
<br><br><strong>Rebuild the day</strong><br>
Bring camera times, places and Telegram messages together. Follow a clip shared the next morning back to the day it was filmed.
</td>
<td width="50%" valign="top">
<img src="docs/art/library.jpg" alt="A search for grass finds two takes. The closer shot shows the purple ring." />
<br><br><strong>Find the moment</strong><br>
Search footage, transcripts and notes. Compare two takes, mark the seconds you want and keep them for the cut.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/art/board.jpg" alt="Three storyboard frames of Nari with the six-second closing shot selected" />
<br><br><strong>Shape the story</strong><br>
Pair each line of a script with a shot. Try a different opening in a copy, or cut away to the action while a voice continues.
</td>
<td width="50%" valign="top">
<img src="docs/art/versions.jpg" alt="Two versions in the screening room and a note at the moment Nari looks up" />
<br><br><strong>Watch the difference</strong><br>
Switch between exports at the same second. Leave a note on a frame and go straight back to that shot in the edit.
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

![Ashfall running the three-shot practice film in Cut view](docs/art/practice.png)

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
