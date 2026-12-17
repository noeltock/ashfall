# Editing knowledge

Ashfall includes a handbook for shaping a film and five optional terminology packs. Search them from **Settings → Editing notes**. Discover and review actions open the same search with an editing question already filled in. The handbook also reads as ordinary Markdown under `knowledge/handbook/` with no model or server running.

## Read the handbook

- [Finding the story](../knowledge/handbook/01-finding-the-story.md) covers visible change, reported accounts, dates and logging ranges.
- [Openings and endings](../knowledge/handbook/02-openings-and-endings.md) covers honest alternatives, readable promises, replies and outcomes.
- [Sequence and continuity](../knowledge/handbook/03-sequence-and-continuity.md) covers identity, transitions, repetition, pacing and crops.
- [Interviews and narration](../knowledge/handbook/04-interviews-and-narration.md) covers the sound story, retakes, cutaways and refitting a voice.
- [Captions and sound](../knowledge/handbook/05-captions-and-sound.md) covers timed thoughts, draft translation, text placement and the exported mix.
- [Appeals and review](../knowledge/handbook/06-appeals-and-review.md) covers the ask, dignity, comparisons, playback and an editable handoff.
- [Checking against official reports](../knowledge/handbook/07-checking-against-official-reports.md) covers attributing figures, rising counts and conflicting reports.
- [Graphic content and platforms](../knowledge/handbook/08-graphic-content-and-platforms.md) covers setting, warning screens, on-screen context, cover frames and separate cuts.
- [Field speech and speech drafts](../knowledge/handbook/09-field-speech-and-speech-drafts.md) covers slang numbers, mixed speech, swearing and phantom phrases.
- [Clocks and dates](../knowledge/handbook/10-clocks-and-dates.md) covers drifting camera clocks, forwarded files and photo times.

Each entry starts from an observable problem, proposes a reversible edit, explains how to compare it and states when the advice may not apply. The exercises are fictional. Timings and performance claims are not universal laws. Guidance never blocks a save or an export.

## Choose terminology packs

Open **Search notes and choose packs**. Under **Terminology packs**, select any of the packs or none, then choose **Save packs and search**. The project records the displayed versions in its normal settings revision. All packs are off by default. Search a phrase or an English misreading to see context, variants, a suggested reading and a counterexample.

A pack offers draft advice only. It does not alter a source transcript or a saved subtitle, identify a person or confirm an event. A typed subtitle wins. Removing a pack leaves captions and edits unchanged. If bundled advice changes, search labels its current version and shows that an update is available. Saving the selection records acceptance of that displayed version. Search can show the current draft advice before that acceptance and identifies the version it used.

Pack IDs are `russian-invasion-of-ukraine-2022-present`, `animal-rescue-and-care`, `emergency-medicine`, `rescue-and-extrication` and `munitions-and-air-threats`. Each folder contains a readable `entries.md` and a `manifest.json` declaring its ID, label, languages, version and licence. Entry keys remain stable as wording improves. Pack folders are application resources and are never written into a project.

## Keep project notes private

Add your own Markdown files to the workspace's `knowledge/` folder. Reload or search again to read changes. Each heading becomes a separate search result with the surrounding passage kept together. Root level project notes are available to the reader, but are excluded from automatic picture review so a film anecdote is not mistaken for general craft. Put reusable private craft guidance under `knowledge/handbook/` if it should be available to picture review.

Search labels bundled material and local project guidance separately. Matching local guidance appears before bundled advice. Different readings remain visible for comparison. These files stay with the workspace and are never copied back into the application handbook.

## Apply organization defaults and project preferences

A team can put its starting configuration in the workspace's `knowledge/organization.json`. No organization profile ships with Ashfall. Project values in the saved `settings` document's `knowledge` object take precedence. An optional `knowledge/profile.json` file is the final local override. A key supplied by a later layer replaces that key from the earlier layer, so an empty `packs` object explicitly disables all packs.

All three layers use the same optional shape. This is a fictional configuration.

```json
{
  "packs": {
    "animal-rescue-and-care": "1.0.0"
  },
  "profile": {
    "opening": 4,
    "ending": 6,
    "readingSpeed": 16
  },
  "terminology": {
    "rescue-crate": "Prefer transport crate for our portable enclosures. Keep cage for a fixed enclosure and cells for biology."
  }
}
```

The pack selector writes only the saved project's pack selection. If `profile.json` contains `packs`, the selector shows it read only and explains where to change it. Organization defaults can be overridden by the selector. Unknown pack IDs are ignored. A version mismatch is shown rather than silently changing the recorded selection.

Local terminology entries use a pack entry's stable key. A matching local reading appears first with the bundled context retained for comparison. Local wording is still advice and never becomes an automatic replacement. For broader context or rules not tied to a pack key, use Markdown notes.

Numeric preferences support `opening`, `ending`, `words`, `characters`, `readingSpeed`, `turn` and `longShot`. Values outside supported ranges are ignored. Existing numeric keys directly in `profile.json` remain supported and win over its nested `profile` object. Preferences guide new suggestions and review flags. They never retime an existing edit or replace a hand caption.

## Maintain the material

Write original guidance with concrete conditions and counterexamples. Keep private stories, identities, incident references, source quotations and research logs out of bundled files. Keep translation ambiguity, approved spellings and unwanted recognition text as separate concerns. Test a positive context and an unrelated sense when changing terminology. Update the pack version when advice changes and preserve stable keys so local preferences still apply.

The original educational material is CC BY 4.0 with attribution to Ashfall contributors. Project media, notes and exported films keep their own rights. The software licence does not grant rights to that material.
