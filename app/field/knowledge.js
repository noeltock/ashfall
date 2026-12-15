import { $, act, esc, field, panel } from "./ui.js";
import { dialog } from "./dialogs.js";
import { api } from "./workspace.js";

export function guidance(c) {
  return { opening: 3, ending: 5, words: 10, characters: 60, readingSpeed: 17, turn: .55, longShot: 8,
    ...c.knowledge?.profile };
}

export function shelfPanel(c) {
  const k = c.knowledge;
  if (!k) return "";
  const p = guidance(c);
  return panel("Editing notes", `<p class="copy">Add Markdown files to the <code>knowledge</code> folder in your workspace. Reload to include new notes.</p>
    <p class="meta">First cuts aim for a ${p.opening}s opener and a ${p.ending}s ending. Review flags opening lines over ${p.words} words or ${p.characters} characters.</p>
    ${k.skipped ? `<p class="meta">${k.skipped} empty or unavailable</p>` : ""}
    ${k.count ? `<div>${act("Search notes", "knowledge", "opening", "sm")}</div>` : ""}`, k.count + " local documents");
}

export async function research(c, q, story = "") {
  const request = c.research = Symbol();
  const data = await api("knowledge?" + new URLSearchParams({ q, story }));
  if (c.research !== request) return;
  const matches = data.matches.map(m => `<article class="message">
    <p class="meta">${esc(m.book)}${m.book !== m.section ? " · " + esc(m.section) : ""}</p>
    <p class="copy">${esc(m.text)}</p></article>`).join("");
  dialog("Editing notes", field("Find in your notes", "query", q, 0, "Opening, sound, pacing…") +
    `<div class="rail">${matches || "<p>No matching notes. Try a shorter phrase.</p>"}</div>`, "Search", async ({ query }) => {
    await research(c, query);
    return false;
  });
  $('#sheet input')?.select();
}
