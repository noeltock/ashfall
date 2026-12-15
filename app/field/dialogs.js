import { $, act, clock, date, link, path, thumb, esc, field, options, row, saved } from "./ui.js";
import { narrate, editMarkers, recording } from "./narration.js";
import { visualSuggestions } from "./visuals.js";
import { phrases } from "./speech.js";
import { api, uid } from "./workspace.js";
import { dayOf, resolve } from "./library.js";

export function dialog(title, body, ok, submit) {
  const el = $("#sheet");
  el.innerHTML = `<form class="stack"><header class="cluster"><h2>${esc(title)}</h2>${act("Close", "close", "", "sm ghost push")}</header>
    ${body}<div class="error" role="alert"></div>${ok ? `<div class="cluster"><button type="submit" class="button primary push">${esc(ok)}</button></div>` : ""}</form>`;
  el.querySelector("form").onsubmit = async e => {
    e.preventDefault();
    if (!submit) return;
    const button = e.target.querySelector('[type="submit"]');
    button.disabled = true;
    const values = Object.fromEntries([...el.querySelectorAll("[data-edit]")].map(x => [x.dataset.edit, x.value.trim()]));
    try {
      if (await submit(values) !== false) el.close();
    } catch (error) {
      el.querySelector(".error").textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
  if (!el.open) el.showModal();
  el.querySelector("input,textarea,select")?.focus();
}

export function importFiles(c) {
  dialog(c.sample ? "Import into the sample project" : "Import into this workspace", `
    ${c.sample ? `<div class="cluster">${c.projectUrl ? link("Return to your project", c.projectUrl, "button") :
      act("Get started with your footage", "startGuide")}</div>` : ""}
    <p class="copy">Choose recordings, photos, audio or a chat export. Add a matching SRT or VTT file to search spoken lines.</p>
    <input type="file" multiple required id="uploads" aria-label="Choose files">
    <div class="double"><label class="field"><span class="field-label">Field date, if known</span><input type="date" data-edit="date"></label>
    ${field("Location", "place", c.settings.place)}</div>
    <p class="meta">Files are copied into the workspace. Chat imports accept Telegram JSON or a list of dated messages.</p>
    <div id="progress" role="status"></div>`, "Import files", async values => {
    const files = [...$("#uploads").files].sort((a, b) => Number(/\.(srt|vtt)$/i.test(a.name)) - Number(/\.(srt|vtt)$/i.test(b.name)));
    const progress = $("#progress"), failed = [];
    let shot;
    for (const [i, file] of files.entries()) {
      progress.textContent = `${i + 1} of ${files.length} · ${file.name}`;
      try {
        const result = await api("import?" + new URLSearchParams({ ...values, name: file.name }), {}, file);
        shot ||= result.id;
      } catch (e) { failed.push(file.name + " · " + e.message); }
    }
    await c.refresh();
    progress.textContent = `${files.length - failed.length} of ${files.length} imported`;
    if (failed.length) {
      c.draw();
      throw new Error(failed.join(" · "));
    }
    if (shot) c.go("library", { shot });
    else c.go("log");
  });
}

export function idea(c, props = {}) {
  const doc = c.store.create("note", props);
  c.go("notebook", { id: doc.id });
}
export function film(c, props = {}, mode = "Script", i = 0) {
  const doc = c.store.create("film", {
    quality: c.settings.quality || "preview", ratio: c.settings.ratio, brief: c.settings.brief || "", type: "Footage", ...props,
    scenes: props.scenes?.length ? structuredClone(props.scenes) : [{ line: "" }],
  });
  c.go("films", { id: doc.id, mode, i });
}

export function brief(c, existing) {
  const doc = existing || { ratio: c.settings.ratio, brief: c.settings.brief, type: "Script" };
  dialog(existing ? "Film brief" : "New film", field("Title", "title", doc.title, 0, "Untitled film") +
    field("Brief", "brief", doc.brief, 4, "Who is watching, and what do you want them to take away?") +
    `<div class="double"><label class="field"><span class="field-label">Starting point</span><select data-edit="type">
      ${options(["Script", "Footage", "Interview", "Theme", "Chronology"], doc.type)}</select></label>
    <label class="field"><span class="field-label">Frame</span><select data-edit="ratio">
      ${options(["16:9", "4:5", "9:16", "1:1"], doc.ratio)}</select></label></div>` +
    (existing ? "" : field("Script, one line per shot", "script", "", 4, "Optional")),
  existing ? "Save brief" : "Create film", values => {
    if (existing) {
      Object.assign(existing, values);
      c.store.edit(existing);
      c.draw();
    } else {
      const { script, ...info } = values;
      const lines = script.split("\n").filter(Boolean).map(line => ({ line }));
      const take = ["Footage", "Chronology"].includes(info.type) && !lines.length;
      const scenes = take ? [...c.selects.scenes] : lines;
      if (info.type === "Chronology" && take)
        scenes.sort((a, b) => dayOf(resolve(c.lib, a) || {}).localeCompare(dayOf(resolve(c.lib, b) || {})) || a.in - b.in);
      film(c, { ...info, scenes }, take && scenes.length ? "Storyboard" : "Script");
    }
  });
}

export function annotate(c) {
  const s = c.shot;
  const saved = c.lib.notes.get(s.id);
  dialog("Shot details", field("Title", "title", s.title) +
    field("What’s in the picture?", "description", s.description, 4) +
    field("Location", "place", s.place) +
    `<label class="field"><span class="field-label">Field date</span><input type="date" data-edit="date" value="${esc(s.fieldDate || "")}"></label>
    <p class="meta">This changes the studio entry only. The source and posting dates stay as they are.</p>`,
  "Save details", async values => {
    const doc = saved || { kind: "annotation", id: uid(), shot: s.id };
    c.store.edit(Object.assign(doc, values));
    await c.store.flush(doc.id);
    await c.refresh();
    c.draw();
  });
}

export function useIn(c) {
  const items = [...c.store.list("note"), ...c.store.list("film")];
  dialog("Use this range", `<div class="cluster">${act("New idea", "withIdea", "", "primary") + act("New film", "withFilm")}</div>
    <div class="rail">${items.map(d => row(resolve(c.lib, d.scenes[0]), "toDoc", d.id, false, d.title || "Untitled",
      d.kind === "film" ? "Add to the end of the film" : "Attach to this idea", "")).join("")}</div>`);
}

export function cleanTakes(c, shot, items, voiceover) {
  const text = items.map((s, i) => `<label class="take">
    <input type="checkbox" name="take" value="${i}" ${s.retake ? "" : "checked"}>
    <span class="mono">${clock(s.in)}</span>
    <span>${esc(s.line)} ${s.retake ? '<span class="tag">Repeated</span>' : ""}</span></label>`).join("");
  if (!items.length) throw new Error("This source has no timed speech.");
  dialog("Start from speech", `<p>Make a separate cut from these lines. Long pauses are shortened. Repeated takes are left out unless you select them.</p>
    <div class="rail">${text}</div>
    <label class="check"><input id="auto-sub" type="checkbox" checked>Use draft speech as captions</label>
    <label class="check"><input id="narration" type="checkbox" ${voiceover ? "checked" : ""}>Voiceover · cover the recording with footage</label>
    ${shot.words?.length ? '<label class="check"><input id="phrases" type="checkbox" checked>Split long lines at spoken phrases</label>' : ""}
    ${c.archive && c.pictures?.sources.length ? '<label class="check"><input id="ready-only" type="checkbox" checked>Match only footage ready to play</label>' : ""}
    <p class="meta">${c.pictures?.sources.length ? "Choose Match frames in the script to try pictures over the voice." : "Choose a shot in the editor and use Keep voice."}</p>`, "Create speech cut", () => {
    const captions = $("#auto-sub").checked;
    const scenes = [...document.querySelectorAll('input[name="take"]:checked')].flatMap(el => {
      const { retake, ...item } = items[el.value];
      const parts = $("#phrases")?.checked ? phrases(shot, item) : [item];
      return parts.map(part => ({ ...part, caption: captions ? part.line : "" }));
    });
    if (!scenes.length) throw new Error("Choose at least one line.");
    film(c, { title: shot.title, type: "Interview", scenes, speaker: shot.id, draftSpeech: captions, voiceover: $("#narration").checked,
      readyOnly: !!$("#ready-only")?.checked,
      ratio: shot.ratio || c.settings.ratio });
  });
}

export function pictureOptions(c, proposals, apply, cutaways = false) {
  const title = cutaways ? "Suggest cutaways" : "Suggest pictures";
  if (!proposals.length) {
    dialog(title, `<p>${cutaways ? "No close match for the remaining speech. Choose a picture manually and use Keep voice." : c.doc.scenes.some(s => !s.shot && s.line.trim()) ?
      "No close matches in this library. Try a specific action, name or place." :
      "Write a line without a picture to get suggestions. Shots already in the script stay in place."}</p>`);
    return;
  }
  const groups = [];
  for (const p of proposals) {
    if (p.linked && groups.at(-1)?.[0].linked===p.linked && groups.at(-1).at(-1).i+1===p.i) groups.at(-1).push(p);
    else groups.push([p]);
  }
  const selected = groups.map(() => 0);
  const describe = k => {
    const group = groups[k];
    const choices = group[0].choices || group;
    const { i, scene, reason, poster } = choices[selected[k]];
    const shot = resolve(c.lib, scene);
    const number = group.length > 1 ? (i + 1) + "–" + (group.at(-1).i + 1) : i + 1;
    const text = group.map(t => t.scene.line).join(" ");
    const label = shot.title.length > 65 ? shot.title.slice(0, 62) + "…" : shot.title;
    const next = choices.length > 1 ? `<button type="button" class="button sm" data-cycle="${k}">Next picture · ${selected[k] + 1}/${choices.length}</button>` : "";
    return `${thumb(poster ? { poster } : shot)}<span><strong>${number}. ${esc(text)}</strong>
      <span class="meta">${reason ? esc(reason) + " · " : ""}${esc(label)} · ${clock(scene.in)}</span>${next}</span>`;
  };
  const rows = groups.map((group, k) => `<div class="proposal"><input aria-label="Use picture for line ${group[0].i + 1}"
    name="proposal" type="checkbox" value="${k}" checked><div class="proposal-detail">${describe(k)}</div></div>`);
  dialog(title, `<p>${cutaways ? "Keep the voice and try these pictures over it. Existing cutaways stay in place." :
    "Only empty lines get suggestions. Uncheck any shot you want to leave out."}</p>
    <div class="rail" id="proposals">${rows.join("")}</div>`, "Use selected pictures", () => {
      const checked = [...document.querySelectorAll('input[name="proposal"]:checked')];
      if (checked.length) apply(checked.flatMap(el => groups[el.value].map(p => p.choices?.[selected[el.value]] || p)));
    });
  $("#proposals").onclick = event => {
    const row = event.target.closest(".proposal");
    if (!row || event.target.matches("input")) return;
    const box = row.querySelector("input");
    const cycle = event.target.closest("[data-cycle]");
    if (!cycle) { box.checked = !box.checked; return; }
    const k = Number(cycle.dataset.cycle);
    selected[k] = (selected[k] + 1) % groups[k][0].choices.length;
    row.querySelector(".proposal-detail").innerHTML = describe(k);
    box.checked = true;
    row.querySelector("[data-cycle]").focus({ preventScroll: true });
  };
}

export function relatedDialog(c, rows) {
  const items = rows.map(({ m, body, labels }) =>
    `<div class="message"><span class="meta">${esc([m.from, date(m.date), m.english && "Draft", ...labels].filter(Boolean).join(" · "))}</span>
      <p>${esc(body.slice(0, 700))}</p><div class="cluster">${act("Attach to notes", "attachMessage", m.id, "sm")}
      ${link("Open day →", path("log", { date: m.suggested || m.date }), "plain")}</div></div>`).join("");
  dialog("Related chat", items ? `<div class="rail">${items}</div>` : "<p>No messages match this line, place or day.</p>");
}

export async function earlier(c, before) {
  const doc = c.doc;
  await c.store.flush(doc.id);
  const records = await api("earlier?" + new URLSearchParams({ id: doc.id, before: before || doc.rev }));
  if (doc !== c.doc) return;
  const rows = records.map(d => row(c.lib.shots.get(d.shot), "copyEdit", d.rev, false,
    [saved(d), d.title, "Edit " + d.rev].filter(Boolean).join(" · "), d.text,
    d.shots === 1 ? "1 shot" : d.shots + " shots")).join("");
  dialog("Earlier edits", rows ? `<p>Choose an edit to open as a copy. This draft stays as it is.</p>
    <div class="rail">${rows}</div>${records.at(-1).rev > 1 ? act("Older edits", "earlierPage", records.at(-1).rev, "sm") : ""}`
    : "<p>This is the first saved edit.</p>");
}


export async function narration(c, doc, archive = false) {
  const markers = archive ? doc.board.moments.filter(m => m.says) : editMarkers(doc);
  const sources = c.lib.all.filter(s => (s.id === doc.voice || s.id === doc.speaker || s.localImport) &&
    recording(s).length && s.kind !== "Photo");
  const primary = sources.find(s => s.id === doc.voice) || sources.find(s => s.id !== doc.speaker) || sources[0];
  if (!primary) throw new Error("Import a recording with an SRT or VTT transcript first.");
  const voice = async id => (await api("voiceover?id=" + encodeURIComponent(id)).catch(() => ({}))).suggested;
  const initial = await voice(primary.id);
  const words = markers.length;
  const title = archive ? "Cut from the storyboard" : doc.speaker ? "Fit a new take" : "Fit narration";
  dialog(title, `<p class="copy">Match ${words} spoken phrases in order. Pictures follow the words in a new copy. The recording plays continuously.</p>
    <label class="field">Recording<select data-edit="recording">${options(sources.map(s => [s.id, s.title]), primary.id)}</select></label>
    <p class="meta">Import a recording and a matching SRT or VTT to use a different take.</p>
    <label class="check"><input id="use-voice" type="checkbox" ${initial ? "checked" : ""}>Voiceover · cover the speaker with pictures</label>
    <label class="check"><input id="use-cues" type="checkbox" checked>Draft captions from the recording</label>
    ${c.pictures?.installed && c.pictures.sources.length ? '<label class="check"><input type="checkbox" id="fill-gaps" checked>Find pictures for uncovered voiceover</label>' : ""}
    <p id="matching-status" class="meta" role="status"></p>`, "Create a copy", async values => {
    const shot = c.lib.shots.get(values.recording);
    const closing = archive ? doc.board.closing : {};
    const draft = narrate(c.lib, shot, markers, { closing, voiceover: $("#use-voice").checked,
      captions: $("#use-cues").checked });
    draft.readyOnly = true;
    const status = $("#matching-status");
    if (draft.voiceover && $("#fill-gaps")?.checked && draft.scenes.some(s => !s.voice)) {
      status.textContent = "Looking for pictures to cover the voice…";
      try {
        const choices = await visualSuggestions(c, draft);
        for (const { i, scene } of choices) draft.scenes[i] = { ...scene, basis: "Picture suggestion" };
      } catch {
        // The recording and any matched moments are still a usable first cut.
        draft.pictureSearchFailed = true;
      }
    }
    if (!status.isConnected || !$("#sheet").open) return;
    film(c, { ...draft, title: archive ? doc.title + " · Storyboard" : (doc.originalTitle || doc.title) + " · " + shot.title,
      originalTitle: doc.originalTitle || doc.title,
      brief: doc.brief, ratio: doc.ratio || shot.ratio || c.settings.ratio,
      ...(archive ? { origin: doc.id } : { parent: doc.parent || doc.id, origin: doc.origin }) }, "Cut");
  });
  const selector = $('#sheet select[data-edit="recording"]');
  selector.onchange = async () => {
    const key = selector.value;
    const suggested = await voice(key);
    if (selector.isConnected && selector.value === key) $("#use-voice").checked = !!suggested;
  };
}
