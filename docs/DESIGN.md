# Ashfall design guide

Ashfall is a desktop editing workspace. Pictures and words carry the film. The interface gives them a calm, consistent frame.

## Foundations

Use the tokens in `app/shared/tokens.css`. Shared components live in `shell.css` and `components.css`. Screen layout belongs in `app/field/studio.css`. Extend these existing primitives before adding a new component.

| Role | Choice |
| --- | --- |
| Interface type | Geist Sans, with the system sans fallback |
| Times and counts | Geist Mono with tabular numbers |
| Type scale | 13, 14, 16, 20 and 28 px |
| Space scale | 4, 8, 12, 16, 24, 32 and 48 px |
| Default controls | 36 px high |
| Compact controls | 28 px high |
| Panel headings | At least 40 px high |
| Page inset | 32 px, reducing to 24 or 16 px with available space |
| Panel and card gap | 16 px |

Keep body copy at 14 px and secondary labels at 13 px. Page titles use 28 px and section titles use 16 px. Use medium weight for controls and semibold for headings. Use monospace for measurements, technical references and prompts meant to be copied.

## Colour and surfaces

The frame is charcoal, pages are a lighter charcoal and panels use the next surface tone. Use the existing ink and muted tokens for text. Muted text still needs to be readable. Video sits on black.

Volara’s Midas gold (`#F8B205`) marks the main action, current item and keyboard focus. Cyan belongs to selected footage ranges. Error states use the danger tokens and a written explanation. Never convey state through colour alone.

Panels stay flat with a quiet border. Only interactive controls have depth. Avoid decorative gradients, large shadows and additional accent colours.

## Layout

The sidebar, top bar and scrollable desk form one application frame. The desk owns page scrolling. Lists may scroll within a panel, with their actions outside the scrolling body.

Use `.page-body`, `.stack`, `.cluster`, `.double` and `.split`. Grids and inputs must be allowed to shrink with `min-width` set to zero. Split workspaces become one column when the desk has less than 720 px available. This depends on the desk width so collapsing the sidebar gives that space back to the work.

At 1024, 1280 and 1600 px desktop widths, the page must fit without horizontal overflow. Wrap toolbars before clipping controls. Keep media in its aspect ratio and preserve the slot when a picture is missing. Long titles may wrap on cards and truncate in navigation. Full values remain available in the editing fields.

## Choosing a layout

Measure the desk after the sidebar takes its share. Use twelve tracks as alignment guides with 16 px gutters. Give small controls their natural width. Leave room for the picture, writing and precise times.

| Task | Layout | Example |
| --- | --- | --- |
| Set preferences | Four tracks for context, eight for controls. Cap the block at 1024 px. Separate groups with one rule. | Editing defaults and shot suggestions |
| Edit or review | About seven tracks for media or writing and five for the inspector. Reserve enough room for the controls, then stack below 720 px. | Cut, Library, Script and Screening room |
| Browse | Full-width heading, then repeat thumbnail, title and duration on consistent tracks. | Films and Notebook |

Put film actions by the title. The selected shot owns trim, picture, sound and text. Put playback by the monitor, and give the timeline the full width. Keep the player mounted when switching inspector tools. Keep list actions outside the scroll area.

## Choosing controls

- Show a few short, mutually exclusive values as native radios. Use actual frame shapes for aspect ratios. Use a labelled select for longer lists.
- A switch changes a reversible preference immediately. Keep its name stable and display its state. Use checkboxes for independent choices in a set.
- A job needs an explicit verb and progress. Show tool readiness separately from setup instructions. Never start a download from a switch.
- Use tabs for peer views and labelled text fields for writing. Keep bulk paste available for structured lists. Preserve unfamiliar entries until explicitly edited.
- Name the target when two actions sound alike, such as “Duplicate shot” and “Duplicate film”. Explain which films inherit a default. Show units on choices and the resulting dimensions beside export size.
- Check keyboard operation and focus after saving. Use a long title, a missing shot, empty and populated lists and an unavailable tool. Check visible alerts as well as console errors.

## Components and states

Use a filled secondary button for ordinary actions and one gold primary action per area. Icon buttons need an accessible name. Selected navigation uses `aria-current`. Sidebar disclosure exposes `aria-expanded`. All keyboard controls retain a visible focus ring.

Show instructions directly under a heading. Avoid accordions.

A panel has a heading, body and optional action footer. Avoid nested panels. Field labels sit above their input. Related controls share a cluster and wrap together.

The initial workspace uses the shared skeleton primitive with a spoken loading status and `aria-busy`. Keep the placeholders close to the eventual layout. Honour reduced motion. Empty states explain the next useful step and provide its action. Errors offer a recovery action. Routine save and export progress stays in the top bar. A failed save gets a separate row below navigation so Retry, Download draft and Save copy remain reachable.

## Examples in the running studio

Build the interface with `npm run build`. Start a disposable practice project with `uv run --locked ashfall demo --workspace "$(mktemp -d)"`. Use the address the studio prints. The hash routes below start after `/field/`.

| Pattern | Where to look | What to exercise |
| --- | --- | --- |
| Settings groups | `#settings` | Choose 9:16 and Full size. Check for 1080 × 1920 px. Switch tabs with the arrow keys. The existing practice film should still be 4:5. |
| Range selection | `#library` | Mark a range, open its day and return to the recording. Compare the selected times. |
| Collection and detail | `#discover` | Open a story brief, preview a beat and compare it with Footage. Plan first cuts and return to the sources. |
| Long writing | `#films?id=sample_film&mode=Script` | Paste 20 lines with one long paragraph. Focus a line near the end and duplicate it. Check the selection, controls and undo. |
| Timing and framing | `#films?id=sample_film&mode=Cut` | Switch between Picture, Sound and Text. The player and trim range stay still. Lock a shot, zoom the timeline and play across a boundary. Pause to check the selected shot. |
| Review | `#screening` | Export twice. Add a note, switch versions at the playhead and switch back. Only the original version should have that note. |

For the empty state, run `uv run --locked ashfall open --workspace "$(mktemp -d)" --port 0` and check Home. For loading, slow the browser connection and reload. For recovery, block a media request in browser developer tools, open Cut, unblock it and retry. Simulate a failed save by blocking `/api/field/save` in a disposable project. Confirm the draft can be downloaded before unblocking the request and retrying. Never disconnect a real project drive for these checks.

## Verification

Use fresh practice and empty workspaces. Check Home, Library, Field log, Notebook, Films, Screening room and Settings at each desktop width. Open a film and exercise Script, Storyboard and Cut. Check sidebar expansion, keyboard focus, loading, missing media and long text. Play the practice film with browser audio muted. Close browsers and stop task-owned servers when finished.

A screenshot proves appearance. Browser measurements prove the checked layout. A successful build proves neither playback nor the export.
