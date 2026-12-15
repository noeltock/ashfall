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

## Components and states

Use a filled secondary button for ordinary actions and one gold primary action per area. Icon buttons need an accessible name. Selected navigation uses `aria-current`. Sidebar disclosure exposes `aria-expanded`. All keyboard controls retain a visible focus ring.

Show instructions directly under a heading. Avoid accordions.

A panel has a heading, body and optional action footer. Avoid nested panels. Field labels sit above their input. Related controls share a cluster and wrap together.

The initial workspace uses the shared skeleton primitive with a spoken loading status and `aria-busy`. Keep the placeholders close to the eventual layout. Honour reduced motion. Empty states explain the next useful step and provide its action. Errors offer a recovery action. Save and job states stay in the top bar without displacing navigation.

## Verification

Use fresh practice and empty workspaces. Check Home, Library, Field log, Notebook, Films, Screening room and Settings at each desktop width. Open a film and exercise Script, Storyboard and Cut. Check sidebar expansion, keyboard focus, loading, missing media and long text. Play the practice film with browser audio muted. Close browsers and stop task-owned servers when finished.

A screenshot proves appearance. Browser measurements prove the checked layout. A successful build proves neither playback nor the export.
