import { $, act, clock, empty, esc, field, heading, link, options, panel, path, preview, row, sceneFrame, scenes, thumb, tool } from "./ui.js";
import { cutaway } from "./speech.js";
import { bestRange, dayOf, duration, length, resolve, select, shotAt } from "./library.js";
import { cutPlayer, cutTimeline } from "./cutroom.js";

// The strip zooms on the kept range with a few seconds either side, so both
// handles have room to move. The same window is used to read a drag back.
export function stripWindow(scene, shot) {
  const whole = shot?.duration || scene.out;
  const pad = Math.max(4, (scene.out - scene.in) * 1.5);
  const from = Math.max(0, scene.in - pad), to = Math.min(whole, scene.out + pad);
  return { from, to, span: to - from || 1 };
}

function strip(c, s) {
  const shot = resolve(c.lib, s);
  if (!shot || shot.kind === "Audio") return "";
  const { from, to, span } = stripWindow(s, shot);
  const pct = v => (((v - from) / span) * 100).toFixed(3) + "%";
  const frames = Array.from({ length: 10 }, (_, n) => {
    const at = +(from + ((n + .5) / 10) * span).toFixed(1);
    const still = shotAt(c.lib, s, Math.min(at, shot.duration - .05));
    return still?.poster ? `<img data-src="${esc(still.poster)}" alt="">` : '<span class="blank"></span>';
  }).join("");
  const handle = (edge, label, now) => `<button class="strip-handle ${edge}" data-edge="${edge}" role="slider" aria-label="${label}"
    aria-valuemin="${from.toFixed(2)}" aria-valuemax="${to.toFixed(2)}" aria-valuenow="${now.toFixed(2)}" aria-valuetext="${clock(now)}"></button>`;
  return `<div class="trim-strip" id="strip" data-index="${c.index}" data-from="${from}" data-to="${to}">
    <div class="strip-frames">${frames}</div><canvas class="strip-wave" id="strip-wave"></canvas>
    <div class="strip-shade" data-shade="in" style="left:0;width:${pct(s.in)}"></div>
    <div class="strip-shade" data-shade="out" style="left:${pct(s.out)};right:0"></div>
    <div class="strip-keep" id="keep" style="left:${pct(s.in)};width:${((duration(s) / span) * 100).toFixed(3)}%"
      title="${s.voice ? "Drag to slide the picture under the same words" : "Drag the middle to slide the range, or an edge to trim"}">
      ${handle("in", "Start of shot", s.in)}${handle("out", "End of shot", s.out)}</div>
    <div class="strip-head" id="strip-head" hidden></div></div>
    <p class="mono meta" id="strip-stats">${stripStats(c, s)}</p>`;
}

export const stripStats = (c, s) =>
  `In ${clock(s.in)} · Out ${clock(s.out)} · Length ${duration(s).toFixed(2)} s · Film ${clock(length(c.doc.scenes) - duration(c.doc.scenes[c.index]) + duration(s))}`;

const frameOptions = ["16:9", "4:5", "9:16", "1:1"];
const tabs = ["Script", "Storyboard", "Cut"];
const movieTabs = c => `<div class="seg">${tabs.map(name =>
  `<button class="segb" data-act="tab" data-id="${name}" aria-pressed="${c.mode === name}">${name}</button>`).join("")}</div>`;

function finder(c, query, all = false) {
  const selected = c.selects.scenes;
  const matched = query && !all ? c.lib.suggestions(query, c.doc.scenes, selected).map(m => m.shot) : c.lib.search(query);
  const found = matched;
  if (!matched.length && !all && query) {
    c.matches = [];
    return empty("No close match", "Search for a different phrase or browse your selects.", act("Browse footage", "browseShots", "", "sm"));
  }
  c.matches = found.slice(0, 60).map(s => {
    const kept = selected.find(t => t.shot === s.id && resolve(c.lib, t));
    return kept ? { ...kept } : bestRange(s, query, c.settings.shotLength || 5);
  });
  return c.matches.map((t, i) => {
    const s = resolve(c.lib, t);
    return row(s, "audition", i, i === c.candidate, s.title,
      [selected.some(p => p.shot === t.shot) ? "Selects" : s.kind, s.place, clock(t.in)].filter(Boolean).join(" · "), clock(duration(t)));
  }).join("") || empty("No matching shots", "Try a different phrase or import more footage.");
}

export function findShots(c) {
  const line = c.doc.kind === "film" ? c.doc.scenes[c.index]?.line : "";
  const text = c.queryShots ?? (line || c.doc.brief || c.doc.title);
  return panel(c.doc.kind === "note" ? "Related footage" : "Find a shot",
    `<div class="finder"><input type="search" aria-label="Find a shot" id="find" value="${esc(c.queryShots ?? "")}" placeholder="${line ? "Matching this line" : "Search the library"}">
      ${act("Selects", "findSelects", "", "sm")}</div><div class="rail short" id="candidates">${finder(c, text, c.queryShots != null)}</div>`,
    c.lib.messages.size ? act("Related chat", "related", "", "sm") : "", false);
}

export function updateMatches(c) {
  const box = $("#candidates");
  if (!box) return;
  if (c.queryShots === null) {
    c.matches = c.selects.scenes.filter(t => resolve(c.lib, t)).map(t => ({ ...t }));
    box.innerHTML = scenes(c.lib, c.matches, "audition", c.candidate) || empty("No selects yet", "Keep a range in the library first.");
  } else {
    const text = c.queryShots ?? ((c.doc.kind === "film" && c.doc.scenes[c.index]?.line) || c.doc.brief || c.doc.title);
    box.innerHTML = finder(c, text, c.queryShots != null);
  }
}

export function monitor(c) {
  const s = c.trial || c.doc.scenes[c.index];
  const shot = shotAt(c.lib, s, s?.in);
  const movie = c.doc.kind === "film";
  const here = c.doc.scenes[c.index];
  const over = movie && cutaway(here, c.trial, shot);
  const buttons = c.trial ? `<div class="cluster">${act("Cancel", "cancelTrial", "", "sm") +
    (movie && c.doc.scenes.length ? act("Replace", "replace", "", "sm push") : "") +
    (over ? act("Keep voice", "cover", "", "primary sm") : "") +
    act(movie ? "Add as shot" : "Attach to idea", "appendTrial", "", movie && c.doc.scenes.length ? "sm" : "primary sm push")}</div>` : "";
  const details = shot ? `<div class="cluster"><span class="grow row-title" title="${esc(shot.title)}">${esc(shot.title)}</span>
    ${act("Play range", "range", "", "sm", "play")}</div>
    <div class="cluster"><span class="mono">${clock(s.in)} – ${clock(s.out)}</span>
      ${link("Source ↗", path("library", { shot: shot.id }), "plain push")}${link("Field log ↗", path("log", { date: dayOf(shot), shot: shot.id }), "plain")}</div>` : "";
  return `<div class="stack">${shot ? preview(shot, s, movie ? c.doc.ratio : "") :
    empty(s?.shot ? "Source unavailable" : "Choose a picture", s?.shot ? "Your trim is saved. Reconnect the source or choose another shot." : "Select a suggestion below to see how it fits.")}
    ${details}${buttons}${over ? '<p class="meta">Choose “Keep voice” to put this picture over the original audio for the length of the line.</p>' : ""}
    ${s?.voice ? `<div class="cluster"><span class="grow meta">Voice · ${esc(s.voice.label)} · ${clock(s.voice.in)}</span>${act("Back to speaker", "uncover", "", "sm")}</div>` : ""}</div>`;
}

function script(c) {
  return panel("Script", c.doc.scenes.map((s, i) => `<div class="script-line ${i === c.index ? "active" : ""}" data-line="${i}">
    <button class="shot-link" data-act="line" data-id="${i}" aria-label="Preview line ${i + 1}">${thumb(shotAt(c.lib, s))}
      <span class="mono">${s.shot ? clock(duration(s)) : "+ Shot"}</span></button>
    <textarea rows="3" aria-label="Line ${i + 1}" data-script="${i}" placeholder="What do we hear or see?">${esc(s.line)}</textarea></div>`).join("") +
    `<div class="panel-f cluster">${act("Add line", "addLine", "", "sm", "plus")}${act("Paste script", "pasteScript", "", "sm")}
    ${act("Download script", "scriptFile", "", "sm ghost push")}</div>`,
    (c.pictures?.installed && c.pictures.sources.length ? act("Match frames", "visuals", "", "sm") : "") +
    (c.doc.speaker ? act("Suggest cutaways", "cutaways", "", "sm") : "") +
      (!c.doc.speaker || c.doc.scenes.some(s => !s.shot) ? act("Suggest pictures", "suggest", "", "sm") : ""), false);
}

function board(c) {
  return `<div class="grid board" data-ratio="${esc(c.doc.ratio)}" data-min="200">${c.doc.scenes.map((s, i) =>
    `<button class="tile ${i === c.index ? "active" : ""}" data-act="line" data-id="${i}">${sceneFrame(c.lib, s, c.doc.ratio)}
    <span class="row-meta">${i + 1} · ${s.shot ? clock(duration(s)) : "Needs a picture"}</span>
    <span class="copy">${esc(s.line || s.label || "Untitled")}</span></button>`).join("")}</div>`;
}

export function controls(c) {
  const here = c.doc.scenes[c.index];
  if (!here) return c.undo?.id === c.doc.id ? act("Undo removal", "undo", "", "sm") : "";
  const id = c.index;
  return `<div class="cluster" id="move-shot">
    ${id ? tool("Move earlier", "earlier", id, "left") : ""}
    <span class="mono">${id + 1} / ${c.doc.scenes.length}</span>
    ${id < c.doc.scenes.length - 1 ? tool("Move later", "later", id, "right") : ""}
    ${here.shot && c.doc.kind === "film" ? act(here.locked ? "Unlock" : "Lock", "lock", id, "sm") : ""}
    ${act(here.shot ? "Duplicate shot" : "Duplicate line", "duplicate", id, "sm")}
    ${id && c.doc.kind === "film" && here.shot ? act("Try as opening", "opening", id, "sm") : ""}
    ${act("Remove", "remove", id, "ghost sm push")}
    ${c.undo?.id === c.doc.id ? act("Undo", "undo", "", "sm") : ""}
  </div>`;
}

export function trim(c) {
  const s = c.doc.scenes[c.index];
  if (!s?.shot) return empty("This line needs a picture", "You can keep writing while you look for one.", act("Find a shot", "tab", "Script"));
  const option = (key, label) => `<label class="check"><input type="checkbox" data-scene="${key}" ${s[key] ? "checked" : ""}>${label}</label>`;
  const edge = (key, label) => `<div class="field"><label class="field-label" for="trim-${key}">${label} · seconds</label>
    <div class="cluster"><input class="grow" id="trim-${key}" type="number" min="0" step="0.05" data-scene="${key}" value="${s[key]}">
    ${act("Set " + key + " here", "setEdge", key, "sm")}</div></div>`;
  const shot = resolve(c.lib, s);
  const source = shot ? `<div class="cluster"><span class="grow row-title" title="${esc(shot.title)}">${esc(shot.title)}</span>
    ${link("Source ↗", path("library", { shot: shot.id }), "plain")}${link("Field log ↗", path("log", { date: dayOf(shot), shot: shot.id }), "plain")}</div>` : "";
  return panel("Shot " + (c.index + 1), `${source}${strip(c, s)}<div class="double trim-times">${edge("in", "In")}${edge("out", "Out")}</div>
    ${s.basis ? `<p class="meta">${esc(s.basis)}${s.anchor ? " · “" + esc(s.anchor) + "”" : ""}${s.approximate ? " · Approximate match" : ""}</p>` : ""}
    ${s.voice ? '<p class="meta">Move either edge to slide the picture under the same words.</p>' : ""}
    <div class="cluster">
    <select data-scene="fit" aria-label="Framing">${options([["fit", "Fit"], ["fill", "Fill"]], s.fit || "fit")}</select>
    ${s.fit === "fill" ? `<input class="grow" aria-label="Crop position" data-scene="crop" type="range" min="0" max="1" step="0.01" value="${s.crop ?? 0.5}">` : ""}
    ${option("mute", "Mute")}${option("clean", "Clean sound")}</div>
    <div class="double">${field("Title", "scene.title", s.title, 2)}${field("Caption", "scene.caption", s.caption, 2)}</div>
    ${s.cues?.length ? `<section class="inline-group"><h3>Timed captions · draft (${s.cues.length})</h3>
      <p class="meta">${s.cueSource !== (s.voice || s).source ? "These cues belong to the previous recording and are hidden." :
        "A scene caption replaces these cues until you clear it."}</p>
      <div class="rail short stack">${s.cues.map(([a,b,t],i) => field(clock(a) + " – " + clock(b), "cue." + i, t)).join("")}</div></section>` : ""}
    <div class="cluster">${act("Use script line", "captionLine", "", "sm")}${act("Split at playhead", "split", "", "sm")}
    ${act("Replace shot", "tab", "Script", "sm ghost push")}</div>`, clock(duration(s)));
}

export function editor(c) {
  const { doc, lib } = c;
  c.index = Math.min(Math.max(0, c.index), Math.max(0, doc.scenes.length - 1));
  if (doc.kind === "note") {
    return heading("Notebook", act("Earlier edits", "earlierPage", "", "sm") + link("All ideas", "#notebook") + (doc.scenes.some(s => s.shot) ? link("Plan first cuts", path("discover", {story:doc.id})) : "") + act("Make a film", "makeFilm", "", "primary", "film")) +
      `<div class="split equal"><div class="stack">${panel("Idea", field("Title", "title", doc.title, 0, "What caught your attention?") +
        field("Notes", "brief", doc.brief, 6, "Write down a question, a quote or a possible ending…") +
        (doc.message ? link("Back to field notes →", path("log", { date: doc.date }), "plain") : ""))}
        ${doc.scenes[c.index]?.shot ? `<div class="double">
        <label class="field">Role in the story<select data-scene="beat">${options([["","From the order"],["Hook","Opening"],["Scene","Scene"],["Turn","Turn"],["Ending","Ending"]], doc.scenes[c.index].beat || "")}</select></label>
        ${field("On-screen line", "scene.line", doc.scenes[c.index].line, 0, "Optional")}</div>` : ""}
        ${doc.scenes.length ? panel("Attached shots", scenes(lib, doc.scenes, "line", c.index), clock(length(doc.scenes)), false) + controls(c) : ""}
      </div><div class="stack pin-top"><div id="monitor">${monitor(c)}</div>${findShots(c)}</div></div>`;
  }
  const filmActions = `<div class="film-actions">
    <button type="button" class="button" id="film-options" aria-expanded="false" aria-controls="film-menu">Film actions <span aria-hidden="true">⌄</span></button>
    <div id="film-menu" hidden>
    <label>Film frame<select aria-label="Film frame" data-edit="ratio">${options(frameOptions, doc.ratio)}</select></label>
    ${act("Edit brief", "brief", "", "sm")}${act("Duplicate film", "clone", "", "sm")}
    ${act(doc.bed ? "Edit music" : "Music", "music", "", "sm")}
    ${doc.scenes.some(s => s.line) ? act(doc.speaker ? "Fit new take" : "Fit narration", "narrate", "", "sm") : ""}
    ${doc.scenes.some(s => s.shot) && !doc.scenes.some(s => s.voice || s.clean) ? act("Make another cut", "recut", "", "sm") : ""}
    ${act("Earlier edits", "earlierPage", "", "sm")}${act("Download files", "handoff", "", "sm")}${link("All films →", "#films", "plain")}</div></div>`;
  const header = heading(doc.title || "Untitled film", movieTabs(c) + filmActions + `<select aria-label="Export size" title="Export size" data-edit="quality">${options([["preview","720"],["full","1080"]], doc.quality)}</select>` + act("Export", "export", "", "primary"),
    [doc.type, doc.draftSpeech && "Draft captions", clock(length(doc.scenes)), doc.scenes.filter(s => !s.shot).length ? doc.scenes.filter(s => !s.shot).length + " without footage" : ""].filter(Boolean).join(" · "));
  if (c.mode === "Cut") {
    return header + `<div class="split equal cut-desk"><div class="stack pin-top">${cutPlayer(c)}</div>
      <div class="stack"><div id="trim">${trim(c)}</div></div></div>
      ${cutTimeline(c)}<div class="stack">
      ${doc.alignment ? `<p class="meta">${doc.alignment.matched} of ${doc.alignment.total} phrases matched · ${doc.scenes.filter(s => s.voice).length} cutaways${doc.voiceover && doc.scenes.some(s => !s.voice) ? " · " + doc.scenes.filter(s => !s.voice).length + " still need pictures" : ""}${doc.pictureSearchFailed ? " · Picture search unavailable" : ""}</p>` : ""}
      ${controls(c)}</div>`;
  }
  return header + `<div class="split equal"><div class="stack">${c.mode === "Script" ? script(c) : board(c)}
    ${controls(c)}</div><div class="stack pin-top"><div id="monitor">${monitor(c)}</div>${findShots(c)}</div></div>`;
}
