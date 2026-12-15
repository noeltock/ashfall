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
  const enabled = (k.packs || []).filter(pack => pack.enabled);
  return panel("Editing notes", `<p class="copy">Search the editing handbook and your project notes. Optional terminology packs suggest possible readings of speech. Saved captions stay yours.</p>
    <p class="meta">First cuts aim for a ${p.opening}s opener and a ${p.ending}s ending. These are starting points you can ignore.</p>
    <p class="meta">${enabled.length} terminology ${enabled.length === 1 ? "pack" : "packs"} enabled. Add private Markdown notes to your workspace's <code>knowledge</code> folder.</p>
    ${k.skipped ? `<p class="meta">${k.skipped} empty or unavailable</p>` : ""}
    <div>${act("Search notes and choose packs", "knowledge", "opening", "sm")}</div>`, k.count + " documents");
}

export async function research(c, q, story = "") {
  const request = c.research = Symbol();
  const data = await api("knowledge?" + new URLSearchParams({ q, story }));
  if (c.research !== request) return;
  const names = { handbook: "Handbook", terminology: "Terminology", workspace: "Project note" };
  const matches = data.matches.map(m => `<article class="message">
    <p class="meta">${esc(names[m.category] || "Project note")} · ${esc(m.book)}${m.book !== m.section ? " · " + esc(m.section) : ""}${m.version ? " · " + esc(m.version) : ""}${m.override ? " · Project preference first" : ""}</p>
    <p class="copy">${esc(m.text)}</p></article>`).join("");
  const packs = (data.packs || []).map(pack => `<label class="check">
    <input type="checkbox" name="knowledge-pack" value="${esc(pack.id)}" ${pack.enabled ? "checked" : ""} ${data.packsEditable === false ? "disabled" : ""}>
    <span>${esc(pack.label)} · ${esc(pack.version)}${pack.updateAvailable ? " · Updated advice available" : ""}</span></label>`).join("");
  dialog("Editing notes", field("Find guidance", "query", q, 0, "Opening, sound, pacing, a spoken phrase…") +
    `<p class="meta">Draft advice. Compare the context and keep the reading you prefer. Search never rewrites a transcript, caption or cut.</p>
    <details><summary>Terminology packs</summary><div class="stack">${packs}
    <p class="meta">${data.packsEditable === false ? "Pack choices come from your local profile. Change them in the workspace's knowledge/profile.json file." : "Save a choice for this project, including the displayed pack version. Uncheck both to use neither."}</p></div></details>
    <div class="rail">${matches || "<p>No matching notes. Try a shorter phrase.</p>"}</div>`, "Save packs and search", async ({ query }) => {
    if (data.packsEditable !== false) {
      const selected = Object.fromEntries([...document.querySelectorAll('#sheet input[name="knowledge-pack"]:checked')]
        .map(el => [el.value, data.packs.find(pack => pack.id === el.value).version]));
      const before = Object.fromEntries((data.packs || []).filter(pack => pack.enabled).map(pack => [pack.id, pack.selectedVersion]));
      if (JSON.stringify(selected) !== JSON.stringify(before)) {
        c.settings.knowledge = { ...c.settings.knowledge, packs: selected };
        c.store.edit(c.settings);
        await c.store.flush(c.settings.id);
        c.knowledge = await api("knowledge");
        if (c.view === "settings") c.draw();
      }
    }
    await research(c, query, story);
    return false;
  });
  $('#sheet input[data-edit="query"]')?.select();
}
