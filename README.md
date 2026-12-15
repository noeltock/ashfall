# Ashfall

**An open-source filmmaking studio for humanitarian teams.** Find the moment a story turns, cut it to a voice and take a watchable film back to your team. Work on your computer, with or without an agent.

![Illustration of a rescue dog on a ferry at dusk above four shots from the crossing](docs/art/crossing.jpg)

A message arrives the morning after the last ferry. The camera clock is wrong. Three people filmed the same crossing. Ashfall helps you put the day back together and decide where the film should begin.

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/art/log.jpg" alt="Ferry landing with a message from the next morning" />
<br><br><strong>Rebuild the day</strong><br>
Bring together camera times, places and exported Telegram messages. Correct a clock or follow a late upload back to the shoot.
</td>
<td width="50%" valign="top">
<img src="docs/art/dialogue.jpg" alt="A rescuer waits while a dog steps forward, beside timed dialogue" />
<br><br><strong>Find the line</strong><br>
Search a transcript and play the reply in context. Keep the voice running while you cut away to what happened.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/art/board.jpg" alt="Three storyboard frames follow a dog across the river" />
<br><br><strong>Shape the story</strong><br>
Collect seconds from long recordings. Try a short rescue story or fit pictures to a narrated appeal. Lock the moments you want to keep.
</td>
<td width="50%" valign="top">
<img src="docs/art/versions.jpg" alt="A wide shot of the landing and a close shot of the first step as alternate openings" />
<br><br><strong>Watch two openings</strong><br>
Compare exports at the same moment. Leave a note, return to the shot and try the next edit in a copy.
</td>
</tr>
</table>

*The ferry story above uses fictional AI illustrations and simplified controls. The editor below shows the actual practice film.*

## Try a film

This is a **source alpha** for desktop browsers. Start with [uv](https://docs.astral.sh/uv/getting-started/installation/), Git and [FFmpeg](https://ffmpeg.org/download.html) with FFprobe, libx264 and AAC. The first setup installs Python dependencies. Basic editing runs locally without an account, model download, Node or container.

```sh
git clone https://github.com/noeltock/ashfall.git
cd ashfall
uv sync --locked
uv run --locked ashfall doctor
uv run --locked ashfall demo
```

Open [Ashfall on this computer](http://127.0.0.1:8779/field/). Under **Films**, open **The last crossing** and select **Cut → Play cut**. Select the last shot, try it as the opening and export a version. Watch it in **Screening room**. The exercise is generated locally and has no recorded dialogue.

![Ashfall running the three-shot practice film in Cut view](docs/art/practice.png)

Press Control-C to stop the server. Run the same command to return to your practice film. For your own footage, start with `uv run --locked ashfall open`. The two workspaces live separately under `~/Ashfall`. The [filmmaker’s guide](FIELD.md) covers pip installation, folder imports, captions, narration, music and recovery.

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

> Find the moment she steps onto the ferry. Try it as the first shot of a 30-second film. Keep the original cut. Give me an editable alternative and tell me where the pictures stop supporting the story.

The [agent commands](docs/AGENT-CLI.md) use the same project revisions as the browser. An agent can search, duplicate a saved revision, transfer a project, render and inspect the result. Editorial decisions stay in editable drafts.

## Build with us

[Contributing](CONTRIBUTING.md) · [Report a security issue](SECURITY.md) · [Source release checks](docs/RELEASE.md)

Start with the [field log adapter](docs/ARCHITECTURE.md), [design guide](docs/DESIGN.md), [editing handbook](knowledge/README.md) and [Apple silicon prototype notes](docs/DESKTOP.md). The local launcher is experimental and has no Developer ID signature or notarization.

Code is licensed under [Apache 2.0](LICENSE). Original written guides and terminology use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See [third-party notices](THIRD_PARTY_NOTICES.md).
