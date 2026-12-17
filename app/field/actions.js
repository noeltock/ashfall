import { copyPrompt } from "./onboarding.js";
import { approaches } from "./assembly.js";
import { findDialogue, pitch } from "./pitches.js";
import { framing } from "./framing.js";
import { musicFields, soundtrack } from "./music.js";
import { openReview, steadier } from "./review.js";
import { producer, referenceSet } from "./producer.js";
import { lengths, recut } from "./adaptive.js";
import { guidance, research } from "./knowledge.js";
import { $, act, clock, download, esc, field, link, path } from "./ui.js";
import { loadPlayer, playCut, playRange } from "./playback.js";
import { playThrough, stopThrough } from "./cutdesk.js";
import { pictureDraft, relatedMaterial, resolve, select } from "./library.js";
import { api, uid } from "./workspace.js";
import { suggestCutaways, takes, changeEdge, cutaway, splitAt } from "./speech.js";
import { narration, earlier, pictureOptions, relatedDialog, cleanTakes, annotate, brief, dialog, film, idea, importFiles, useIn } from "./dialogs.js";
import { chooseMoment, findPictures, leadIdea, leadRows, proposedFilm, regenerate, resizePlan, tryCuts } from "./discover.js";
import { results, showRange } from "./browse.js";
import { asSubtitles, atTime, shotList } from "./timeline.js";
import { updateMatches } from "./editor.js";
import { visualSuggestions } from "./visuals.js";
import { critique, inspectExport, reviewRows } from "./screening.js";
export { importFiles };

const save = c => { c.store.edit(c.doc); c.draw(); };
// Undo steps back through this film's edits in the session, newest first.
export function remember(c) {
  if (c.undo?.id === c.doc.id) c.undos = [...(c.undos || []), c.undo].slice(-50);
  else c.undos = [];
  c.undo = { id: c.doc.id, scenes: structuredClone(c.doc.scenes), index: c.index };
}
function validRange(c, s, key, n) {
  const dur = resolve(c.lib, s)?.duration;
  if (!Number.isFinite(n) || n < 0 || n > dur + 0.05 || (!s.voice && (key === "in" ? n >= s.out : n <= s.in)))
    throw new Error("Choose a time inside the recording, with the end after the start.");
}
function open(c, shot) {
  c.range = null;
  const props = c.view === "log" ? { date: c.group.date, shot } : { shot, q: c.query, kind: c.kind };
  c.params = props;
  history.replaceState(null, "", path(c.view, props));
  c.draw();
}

export async function pollJob(c) {
  const status = $("#job");
  try {
    const job = await api("job");
    if (job.state === "rendering") {
      status.textContent = `Exporting ${Math.round(job.progress * 100)}%`;
      setTimeout(() => pollJob(c), 900);
    } else if (job.state === "error") {
      status.textContent = "";
      c.warn(job.error);
    } else if (job.state === "done") {
      status.innerHTML = link("Watch export →", path("screening", { id: job.id }), "button sm");
    }
  } catch (e) {
    status.innerHTML = act("Check export", "poll", "", "sm");
  }
}

async function exportFilm(c, doc) {
  await c.store.flush(doc.id);
  const job = await api("export", { id: doc.id, rev: doc.rev });
  if (job.id) pollJob(c);
}

export async function actions(c, action, id, button) {
  const { store, lib, doc, index, shot, selects, go, draw } = c;
  const list = doc?.scenes, here = list?.[index], p = $("#player");
  const name = doc?.title || "Untitled";
  switch (action) {
    case "knowledge": return research(c, id, button.dataset.story || "");
    case "relatedPick": return go("library", { shot: id });
    case "briefShot": {
      const part = producer(lib, c.lead).outline[+id];
      return playCut(c, { title: part.text, ratio: c.settings.ratio, scenes: [part.scene] });
    }
    case "leadNotes": return research(c, c.lead.title.split(",")[0] + " opening", c.lead.film?.origin || c.lead.film?.id);
    case "music": return dialog("Soundtrack", musicFields(lib, doc), "Apply", ({track, volume}) => {
      doc.bed = soundtrack(lib, track, list, Number(volume));
      save(c);
    });
    case "critique": return critique(c,button);
    case "applyCritique": {
      const attempt = c.experiment;
      if (attempt?.version!==c.version || c.version.id!==id || !attempt.edits.length) return;
      const old = attempt.film;
      return film(c,{ ...old,id:uid(),rev:0,title:old.title+" · Screening edit",parent:old.parent || old.id },
        "Cut",attempt.edits[0].i);
    }
    case "inspect": return inspectExport(c, button);
    case "inspectJump":
      $("#screen").currentTime = Math.max(0, +id - .25);
      $("#screen").scrollIntoView({block:"nearest"});
      return;
    case "steady": {
      const { scenes, changes } = steadier(lib, doc);
      if (!changes.length) return;
      c.close();
      return film(c, { ...doc, id: uid(), rev: 0, scenes, parent: doc.parent || doc.id,
        title: name + " · Steadier" }, "Cut", changes[0].i);
    }
    case "framing": return framing(c);
    case "reviewCut": return openReview(c);
    case "reviewNotes": return research(c, id, doc.story || doc.origin);
    case "reviewPlay":
      c.close();
      return playCut(c);
    case "jumpReview":
      c.close();
      c.index = +id;
      c.trial = undefined;
      return draw(true);
    case "duration": return resizePlan(c, +id);
    case "lock":
      remember(c);
      here.locked = !here.locked;
      return save(c);
    case "recut": {
      const pins = list.filter(s => s.locked).length;
      const choices = doc.pool?.length ? Object.keys(approaches).map(k =>
        `<option value="${k}">Rebuild from sources · ${k}</option>`).join("") : "";
      return dialog("Make another cut", `<p class="copy">${pins ? pins + " locked · " : ""}Keep locked shots and their trims in a new copy.${choices ? " Rebuilding can replace unlocked shots and text." : ""}</p>
      <label class="field">Target length<select data-edit="target">${lengths.map(n => `<option value="${n}" ${n === 30 ? "selected" : ""}>${n} seconds</option>`).join("")}</select></label>
      <label class="field">Starting point<select data-edit="opening"><option>Keep the order</option><option>Try another opening</option>${choices}</select></label>`,
      "Create a copy", async ({target, opening}) => {
        const rebuild = Object.hasOwn(approaches, opening);
        const scenes = rebuild ? await regenerate(c, doc, +target, opening) :
          recut(lib, list, +target, guidance(c), opening === "Try another opening");
        if (!$("#sheet").open || c.doc !== doc) return;
        const {id, rev, saved, ...props} = doc;
        const bed = doc.bed && soundtrack(lib, doc.bed.id, scenes, doc.bed.level);
        const title = name.replace(/ · \d+s$/, "");
        const base = rebuild && title.endsWith(" · " + doc.approach) ?
          title.slice(0, -doc.approach.length) + opening : title;
        film(c, { ...props, scenes, bed, approach: rebuild ? opening : doc.approach,
          draftSpeech: doc.draftSpeech || scenes.some(s => s.cues?.length),
          parent: doc.parent || id, target: +target, title: base + " · " + target + "s" }, "Cut");
      });
    }
    case "dialogue": return findDialogue(c,button);
    case "moreDialogue":
      c.producing.limit += 3;
      return draw();
    case "produce":
    case "pitch":
      if (c.producing && !c.producing.done) return;
      return pitch(c, action === "produce" ? c.prospects : [c.lead], guidance(c), action === "produce");
    case "stopPitches":
      c.producing.stopped = true;
      button.textContent = "Finishing this idea…";
      button.disabled = true;
      return;
    case "clearPitches":
      c.producing = null;
      return draw();
    case "playPitch": return playCut(c, c.producing.ideas[+id].draft);
    case "playPitchShot": {
      const [a,b] = id.split("-").map(Number);
      const draft = c.producing.ideas[a].draft;
      return playCut(c, { ...draft, scenes:[draft.scenes[b]] });
    }
    case "editPitch": return film(c, c.producing.ideas[+id].draft, "Cut");
    case "notePitch": {
      const draft = c.producing.ideas[+id].draft;
      return idea(c, { ...draft, scenes: draft.scenes.map(s => ({ ...s, label:s.line, line:s.title || "" })) });
    }
    case "tryCuts": return tryCuts(c, button);
    case "approach":
      c.style = id;
      return draw();
    case "watchPlan": return playCut(c, proposedFilm(c), Number(id));
    case "editPlan": return film(c, proposedFilm(c), "Cut");
    case "hidePlan":
      c.plan = null;
      return draw();
    case "moreLeads":
      c.leadLimit = (c.leadLimit || 40) + 40;
      $("#leads").innerHTML = leadRows(c);
      return;
    case "lead":
      if (c.producing?.done) c.producing = null;
      c.lead = c.leads[id];
      history.replaceState(null, "", path("discover", c.lead.film ? { story: c.lead.film.id } : {}));
      c.plan = null;
      return draw();
    case "keepLead": return idea(c, leadIdea(c));
    case "moment": return chooseMoment(c, +id);
    case "follow": return findPictures(c, referenceSet(c));
    case "similar": return findPictures(c, { source: shot.source || shot.id, at: p.readyState ? p.currentTime : Number(p.dataset.start) });
    case "findPictures": return findPictures(c);
    case "clearPictures":
      c.pictureRequest = c.results = c.range = null;
      c.pictureText = "";
      return draw(true);
    case "indexPictures": {
      button.disabled = true;
      button.textContent = "Indexing…";
      try {
        let job = await api("index-pictures", {});
        while (job.running) {
          await new Promise(done => setTimeout(done, 1500));
          job = await api("picture-job");
        }
        await c.refresh();
        if (c.view === "settings") draw();
        if (job.error || job.failed) c.warn(job.error || job.failed + " files could not be indexed.");
      } finally {
        button.disabled = false;
        button.textContent = "Index imports";
      }
      return;
    }
    case "close": return c.close();
    case "import": return importFiles(c);
    case "copyPrompt": return copyPrompt(button);
    case "newProject":
      return dialog("Create a project", `
        <p class="copy">Create an empty project. Your sample clips and edits will stay here.</p>
        <label class="field"><span class="field-label">Project name</span>
          <input data-edit="name" required maxlength="120" placeholder="My film" autocomplete="off"></label>
        <p class="meta project-folder">Ashfall will create a new folder in ${esc(c.projectDirectory)}.</p>`,
      "Create project", async ({ name }) => {
        await Promise.all([...c.store.pending.keys()].map(id => c.store.flush(id)));
        const project = await api("new-project", { name });
        location.assign(project.url + "#home?import=1");
      });
    case "prepare":
      button.disabled = true;
      if (button.closest(".cinema")) {
        if (c.view === "discover") {
          const scene = proposedFilm(c).scenes[Number(id)];
          try {
            await api("preview", { id: scene.shot });
            if (!button.isConnected || !$("#sheet").open) return;
            c.close();
            return playCut(c, proposedFilm(c), Number(id));
          } finally {
            button.disabled = false;
          }
        }
        const scene = list.filter(t => t.shot)[Number(id)];
        c.close();
        c.index = list.indexOf(scene);
        draw();
        await loadPlayer(lib, scene, true);
        return;
      }
      await loadPlayer(lib, c.trial || here, true);
      return;
    case "reloadPreview": return draw();
    case "retry": return store.flush(id);
    case "backup": return download("draft.json", JSON.stringify(store.get(id), null, 2));
    case "fork": {
      const copy = await store.fork(id);
      return go(copy.kind === "film" ? "films" : "notebook", { id: copy.id });
    }
    case "exportNotes": return download("workspace.json", JSON.stringify([...store.docs.values()], null, 2));
    case "newNote": return idea(c);
    case "newFilm": return brief(c);
    case "openNote": return go("notebook", { id });
    case "openShot": return go("library", { shot: id });
    case "annotate": return annotate(c);
    case "coordinates": {
      const gps = shot.gps;
      return dialog("Recorded coordinates", `<p class="mono">${esc(gps.latitude)}, ${esc(gps.longitude)}</p>
        ${gps.basis ? `<p class="meta">${esc(gps.basis)}</p>` : ""}`);
    }
    case "more": {
      const top = $("#matches .rail").scrollTop;
      c.limit += 60;
      $("#matches").innerHTML = results(c);
      $("#matches .rail").scrollTop = top;
      return;
    }
    case "pick": return open(c, id);
    case "pickSelect": {
      const saved = selects.scenes[id];
      if (!resolve(lib, saved)) throw new Error("This source is unavailable.");
      c.range = { ...saved };
      c.params.shot = saved.shot;
      return draw();
    }
    case "unkeep":
      selects.scenes.splice(Number(id), 1);
      store.edit(selects);
      return draw();
    case "frame":
      p.currentTime = Number(id);
      return;
    case "isolate": {
      const at = p.currentTime;
      const start = shot.cuts.filter(t => t <= at).at(-1) || 0;
      const end = shot.cuts.find(t => t > at) || shot.duration;
      c.range = select(shot, start, end);
      p.currentTime = start;
      break;
    }
    case "passage": {
      const line = shot.lines[id];
      const end = line[2] || shot.lines[Number(id) + 1]?.[0] || line[0] + 5;
      c.range = select(shot, line[0], Math.min(shot.duration, end));
      c.range.line = line[1];
      p.currentTime = line[0];
      break;
    }
    case "markIn":
    case "markOut": {
      const key = action === "markIn" ? "in" : "out";
      const n = +p.currentTime.toFixed(3);
      const test = { ...c.range };
      if (key === "in" && n >= test.out) test.out = Math.min(shot.duration, n + (c.settings.shotLength || 5));
      if (key === "out" && n <= test.in) test.in = Math.max(0, n - (c.settings.shotLength || 5));
      validRange(c, test, key, n);
      c.range = { ...test, [key]: n };
      break;
    }
    case "range": return playRange(c);
    case "keep": {
      if (!selects.scenes.some(t => t.shot === shot.id && t.in === c.range.in && t.out === c.range.out)) {
        selects.scenes.push({ ...c.range });
        store.edit(selects);
      }
      button.textContent = "In selects";
      if (c.view === "library") {
        $("#select-tools").innerHTML = act("Cut from selects", "stringout", "", "primary", "film");
        if (c.kind === "Selects") $("#matches").innerHTML = results(c);
      }
      return;
    }
    case "stringout": return film(c, { title: "Selects", scenes: selects.scenes }, "Cut");
    case "pool": {
      const pool = lib.pools[id];
      const shots = pool.shots.map(k => lib.shots.get(k)).filter(Boolean);
      return idea(c, { title: pool.title, brief: pool.brief, scenes: shots.map(s => select(s)) });
    }
    case "use": return useIn(c);
    case "withIdea": return idea(c, { title: shot.title, scenes: [{ ...c.range }] });
    case "withFilm": return film(c, { title: shot.title, scenes: [c.range] });
    case "toDoc": {
      const target = store.get(id);
      target.scenes.push({ ...c.range });
      store.edit(target);
      return go(target.kind === "film" ? "films" : "notebook", { id, i: target.scenes.length - 1 });
    }
    case "newDay":
      return dialog("New field entry", '<label class="field">Date<input required type="date" data-edit="date"></label>', "Open day", ({ date }) => {
        if (!store.list("log").some(d => d.date === date)) store.edit({ id: "log_" + date, date, kind: "log" });
        go("log", { date });
      });
    case "dayIdea": return idea(c, { title: doc.title || "", brief: doc.brief || "", date: doc.date, scenes: shot ? [{ ...c.range }] : [] });
    case "hide": {
      const hidden = c.settings.hidden ||= [];
      c.settings.hidden = hidden.includes(id) ? hidden.filter(k => k !== id) : [...hidden, id];
      store.edit(c.settings);
      return draw();
    }
    case "quote": {
      const m = lib.messages.get(id);
      const match = lib.all.find(s => s.message === id);
      return idea(c, { title: [m.from, m.suggested || m.date].filter(Boolean).join(" · "), message: id,
        date: m.suggested || m.date, brief: m.english || m.text, scenes: match ? [select(match)] : [] });
    }
    case "narrate": return narration(c, id ? lib.films.find(f => f.id === id) : doc, !!id);
    case "takes": {
      const source = lib.shots.get(id);
      const info = await api("voiceover?id=" + encodeURIComponent(id)).catch(() => ({}));
      if (button.isConnected) return cleanTakes(c, source, takes(source), info.suggested || source.kind === "Audio");
      return;
    }
    case "copyBoard": {
      const f = lib.films.find(f => f.id === id);
      const shots = f.shots.map(k => lib.shots.get(k)).filter(Boolean);
      return film(c, { title: f.title, brief: f.brief, scenes: shots.map(s => ({ ...select(s), line: s.line || s.description, mute: true })) }, "Storyboard");
    }
    case "makeFilm": return film(c, { title: doc.title, brief: doc.brief, scenes: list, idea: doc.id,
      draftSpeech: list.some(s => s.cues?.length), story: doc.origin, messages: doc.messages });
    case "brief": return brief(c, doc);
    case "tab": return go("films", { id: doc.id, mode: id, i: index });
    case "line":
      c.index = Number(id);
      c.trial = c.candidate = c.queryShots = undefined;
      return draw();
    case "related": {
      const query = doc.kind === "film" ? here?.line || doc.brief : doc.brief || doc.title;
      return relatedDialog(c, relatedMaterial(lib, query, resolve(lib, c.trial || here)));
    }
    case "attachMessage": {
      const m = lib.messages.get(id);
      const text = [m.from, m.date, m.english && "English draft"].filter(Boolean).join(" · ") + "\n" + (m.english || m.text);
      doc.brief = [doc.brief, text].filter(Boolean).join("\n\n");
      doc.messages = [...new Set([...(doc.messages || []), id])];
      c.close();
      save(c);
      if (doc.kind === "film") brief(c, doc);
      return;
    }
    case "visuals":
    case "cutaways":
    case "suggest": {
      const cutaways = action === "cutaways" || (action === "visuals" && !!doc.speaker);
      let options;
      if (action === "visuals") {
        const before = JSON.stringify(list);
        button.disabled = true;
        button.textContent = "Searching…";
        try {
          options = await visualSuggestions(c, doc);
        } finally {
          button.disabled = false;
          button.textContent = "Match frames";
        }
        if (c.doc !== doc || !button.isConnected) return;
        if (before !== JSON.stringify(list)) throw new Error("The script changed. Run the search again.");
      } else {
        options = cutaways ? suggestCutaways(lib, doc, store.list("film"), c.selects.scenes) :
          pictureDraft(lib, list, c.selects.scenes, c.settings.shotLength || 5);
      }
      return pictureOptions(c, options, picked => {
        remember(c);
        for (const { i, scene } of picked) list[i] = scene;
        c.index = picked[0].i;
        c.trial = c.queryShots = undefined;
        save(c);
      }, cutaways);
    }
    case "opening": {
      const scenes = [here, ...list.filter((_, i) => i !== index)];
      return dialog("Try a different opening", "<p>Move this shot and its sound to the start of a new version. Keep the current cut as it is.</p>" +
        field("Version name", "title", name + " · Opening " + (index + 1)), "Create version", ({ title }) =>
        film(c, { ...doc, id: uid(), rev: 0, title, scenes, parent: doc.parent || doc.id }, "Cut"));
    }
    case "browseShots":
      c.queryShots = "";
      return updateMatches(c);
    case "findSelects":
      c.queryShots = null;
      c.candidate = undefined;
      $("#find").value = "";
      return updateMatches(c);
    case "audition":
      c.candidate = Number(id);
      c.trial = { ...c.matches[id] };
      return c.refreshMonitor();
    case "cancelTrial":
      c.trial = c.candidate = undefined;
      return c.refreshMonitor();
    case "cover": {
      const shot = cutaway(here, c.trial, resolve(lib, c.trial));
      if (!shot) throw new Error("Choose a picture at least as long as this line.");
      remember(c);
      list[index] = shot;
      c.trial = c.candidate = c.queryShots = undefined;
      return save(c);
    }
    case "uncover": {
      remember(c);
      const { voice, ...picture } = here;
      list[index] = { ...picture, ...voice };
      return save(c);
    }
    case "replace":
    case "appendTrial":
      remember(c);
      if (action === "replace") {
        const { shot, source, label, in: start, out } = c.trial;
        delete here.voice;
        Object.assign(here, { shot, source, label, in: start, out, mute: !!c.trial.mute });
      } else {
        list.push({ ...c.trial });
        c.index = list.length - 1;
      }
      c.trial = c.candidate = c.queryShots = undefined;
      return save(c);
    case "addLine":
      remember(c);
      c.index = list.push({ line: "" }) - 1;
      c.trial = c.queryShots = undefined;
      save(c);
      $(`[data-script="${c.index}"]`)?.focus();
      return;
    case "pasteScript":
      return dialog("Add script lines", field("One shot per line", "script", "", 10), "Add lines", ({ script }) => {
        if (!script) throw new Error("Paste a line first.");
        remember(c);
        if (list.length === 1 && !here.shot && !here.line) list.pop();
        c.index = list.length;
        list.push(...script.split("\n").filter(t => t.trim()).map(line => ({ line })));
        save(c);
      });
    case "earlier":
    case "later":
    case "duplicate":
    case "remove": {
      remember(c);
      if (action === "remove") list.splice(index, 1);
      else if (action === "duplicate") list.splice(++c.index, 0, structuredClone(here));
      else {
        c.index += action === "earlier" ? -1 : 1;
        [list[index], list[c.index]] = [list[c.index], here];
      }
      c.trial = undefined;
      return save(c);
    }
    case "undo":
      doc.scenes = c.undo.scenes;
      c.index = c.undo.index;
      c.undo = c.undos?.pop() || null;
      return save(c);
    case "captionLine":
      remember(c);
      here.caption = here.line || "";
      return save(c);
    case "split": {
      const at = +p.currentTime.toFixed(3);
      if (at <= here.in + .04 || at >= here.out - .04) throw new Error("Move the playhead inside this shot to split it.");
      remember(c);
      list.splice(index, 1, ...splitAt(here, at));
      c.index++;
      return save(c);
    }
    case "setEdge":
    case "changeScene": {
      let n = action === "setEdge" ? +p.currentTime.toFixed(3) : button.type === "checkbox" ? button.checked : button.value;
      if (id === "in" || id === "out") {
        n = n === "" ? NaN : Number(n);
        try { validRange(c, here, id, n); } catch (e) { draw(); throw e; }
      }
      if (id === "in" || id === "out") {
        const next = changeEdge(here, id, n);
        if (next.in < 0 || next.out > resolve(lib, here).duration + .05) {
          draw();
          throw new Error("The picture must cover the full voice segment.");
        }
        remember(c);
        list[index] = next;
      } else {
        remember(c);
        here[id] = n;
      }
      return save(c);
    }
    case "playCut": stopThrough(); return playCut(c);
    case "playThrough": return playThrough(c);
    case "scriptFile": return download(name + ".txt", [name, doc.brief, ...list.map(s => s.line)].join("\n\n"));
    case "handoff":
      return dialog("Download files", `<p>Share the edit on paper or take captions into another editor.</p>
        <div class="cluster">${act("Shot list · CSV", "csv")}${act("Script · TXT", "scriptFile")}${act("Subtitles · SRT", "srt")}</div>
        <p class="meta">The shot list follows the export at 30 frames per second. The draft keeps all script lines and workspace references, without media.</p>
        <div>${act("Save draft · JSON", "cutList", "", "sm")}</div>`);
    case "csv": return download(name + ".csv", shotList(lib, list), "text/csv;charset=utf-8");
    case "cutList": return download(name + ".json", JSON.stringify(doc, null, 2), "application/json");
    case "srt": {
      const text = asSubtitles(list);
      if (!text) throw new Error("Add a caption in the cut first.");
      return download(name + ".srt", text);
    }
    case "export": {
      const missing = list.filter(s => !s.shot).length;
      if (missing) return dialog("Export placed shots", `<p>${missing} script lines have no picture. The export will skip them.</p>`, "Export placed shots", () => exportFilm(c, doc));
      return exportFilm(c, doc);
    }
    case "poll": return pollJob(c);
    case "earlierPage": return earlier(c, id);
    case "copyEdit": {
      const old = await api("revision?" + new URLSearchParams({ id: doc.id, rev: id }));
      if (doc !== c.doc || !$("#sheet").open) return;
      const copy = { ...old, id: uid(), rev: 0, title: (old.title || "Untitled") + " · Edit " + id };
      if (old.kind === "note") return idea(c, copy);
      return film(c, { ...copy, parent: old.parent || old.id }, c.mode);
    }
    case "clone":
    case "fromVersion": {
      const version = c.version;
      const time = $("#screen")?.currentTime;
      if (action === "fromVersion") {
        const current = store.get(version.film);
        if (current?.rev === version.rev && !store.pending.has(current.id))
          return go("films", { id: current.id, mode: "Cut", i: atTime(current.scenes, time)?.index || 0 });
      }
      const old = action === "clone" ? doc : await api("revision?" + new URLSearchParams({ id: version.film, rev: version.rev }));
      if (doc !== c.doc) return;
      const i = action === "clone" ? index : atTime(old.scenes, time)?.index || 0;
      return film(c, { ...old, id: uid(), rev: 0, title: old.title + " · Copy", parent: old.parent || old.id }, "Cut", i);
    }
    case "watch": c.other = null; return go("screening", { id });
    case "switch":
      c.seek = $("#screen").currentTime;
      c.other = c.version.id;
      return go("screening", { id: $("#compare").value });
    case "ending":
      $("#screen").currentTime = Math.max(0, $("#screen").duration - 5);
      return;
    case "review":
      if (!$("#comment").value.trim()) return;
      doc.notes.push({ text: $("#comment").value.trim(), at: $("#screen").currentTime });
      doc.draft = "";
      store.edit(doc);
      $("#review-notes").innerHTML = reviewRows(doc);
      $("#comment").value = "";
      return;
    case "reviewSeek":
      $("#screen").currentTime = doc.notes[id].at;
      return;
    default: return;
  }
  showRange(c);
  $("#in").textContent = clock(c.range.in);
  $("#out").textContent = clock(c.range.out);
  $('[data-act="keep"]').textContent = "Keep";
}
