// The unbuilt edition uses system fonts and standard browser modules.
if (import.meta.env) {
  import("@fontsource-variable/geist");
  import("@fontsource-variable/geist-mono");
}
import { onboarding } from "./onboarding.js";
import { preferences, memoryPanel } from "./preferences.js";
import { shelfPanel } from "./knowledge.js";
import { $, act, clock, download, esc, field, heading, icon, link, options, panel, path } from "./ui.js";
import { loadPlayer } from "./playback.js";
import { cutKeys, mountStrip, stopThrough } from "./cutdesk.js";
import { api, drafts } from "./workspace.js";
import { library, ref, resolve } from "./library.js";
import { showRange, archiveFilm, browse, chatRows, home, log, results, slate } from "./browse.js";
import { controls, editor, monitor, updateMatches } from "./editor.js";
import { readyScreen, screening, versionRows } from "./screening.js";
import { actions, importFiles, pollJob } from "./actions.js";

import { discover, leadRows, pictureTools } from "./discover.js";

const views = {
  home: ["Home", "dashboard"], library: ["Library", "layers"], discover: ["Discover", "search"], log: ["Field log", "missions"],
  notebook: ["Notebook", "stories"], films: ["Films", "film"], screening: ["Screening room", "video"],
  start: ["Get started", "file"], settings: ["Settings", "style"],
};
const c = {
  view: "home", index: 0, limit: 60, kind: "", query: "", mode: "Script",
  refresh, go, draw, warn, refreshMonitor, close: () => $("#sheet").close(),
};
function warn(message = "") {
  $("#notice").hidden = !message;
  $("#notice").textContent = message;
}
function handle(error) {
  if ($("#sheet").open) {
    const el = $("#sheet .error");
    if (el) { el.textContent = error.message; return; }
  }
  warn(error.message);
}
function saving() {
  const pending = c.store.pending;
  const failed = [...pending].find(([, p]) => p.error);
  $("#saving").innerHTML = failed ? `Not saved · ${esc(failed[1].error.message)}
    ${act("Retry", "retry", failed[0], "sm")} ${act("Download draft", "backup", failed[0], "sm")}
    ${["note", "film"].includes(c.store.get(failed[0]).kind) ? act("Save copy", "fork", failed[0], "sm") : ""}` :
    pending.size ? "Saving…" : "Saved";
}
function nav() {
  const item = ([k, [label, shape]]) => `<a href="#${k}" ${k === c.view ? 'aria-current="page"' : ""} title="${label}">${icon(shape)}<span class="label">${label}</span></a>`;
  $(".sidebar").innerHTML = `<a class="brand" href="#home" aria-label="Ashfall home"><span class="mark" aria-hidden="true"></span><span class="label">Ashfall</span></a>
    <nav class="nav">${Object.entries(views).slice(0, -2).map(item).join("")}</nav>
    <nav class="nav nav-foot">${c.archive ? `<a href="${esc(c.lib.home)}" title="Back to archive">${icon("left")}<span class="label">Back to archive</span></a>` : ""}
    ${c.archive ? "" : item(["start", views.start])}${item(["settings", views.settings])}</nav>`;
  const badge = c.sample ? '<span class="tag accent sample-badge">Sample project</span>' : "";
  $(".crumbs").innerHTML = link(c.settings.title || "My workspace", "#home", "plain") +
    badge + `<span class="sep">/</span><span>${views[c.view][0]}</span>`;
  document.title = views[c.view][0] + " · Ashfall";
}

function settings() {
  c.doc = c.settings;
  return heading("Settings") + `<div class="double"><div class="stack">
    ${panel("Workspace", field("Name", "title", c.settings.title, 0, "My workspace") +
      field("Default location", "place", c.settings.place, 0, "Optional") +
      `<p class="meta">${c.archive ? "Connected to the existing archive. Studio drafts are saved separately." : "Files and edits stay in this workspace."}</p>`)}
    ${panel("Shot finder", field("Related words", "aliases", c.settings.aliases, 5, "heating warmth heater\nvan minibus car") +
      '<p class="meta">Group words that mean the same thing in your footage. Use one line per group. Suggestions use these words when you next open a film.</p>' +
      field("Picture cues", "cues", c.settings.cues, 3, "supplies = hands unloading bags from a truck") +
      '<p class="meta">For Match frames, pair a phrase with a picture to look for. Use one pair per line.</p>')}
    </div><div class="stack">
    ${panel("New films", `<label class="field"><span class="field-label">Frame</span><select data-edit="ratio">${options(["16:9","4:5","9:16","1:1"], c.settings.ratio)}</select></label>
      <label class="field"><span class="field-label">Export size</span>
      <select data-edit="quality">${options([["preview","Preview · 720"],["full","Full size · 1080"]], c.settings.quality)}</select></label>
      <label class="field"><span class="field-label">Suggested shot length in seconds</span>
      <select data-edit="shotLength">${options([3, 5, 8, 12, 20], c.settings.shotLength || 5)}</select></label>` +
      field("Default brief", "brief", c.settings.brief, 4, "Audience, tone and purpose"))}
    ${memoryPanel(c)}
    ${shelfPanel(c)}
    ${panel("Local director", c.director ?
      '<p>Ready. Discover can propose cuts from pictures. Screening room can review an export.</p>' :
      '<p>Optional. Connect a local vision model to suggest edits from picture sequences. See the setup guide in the README.</p>')}
    ${pictureTools(c)}
    ${panel("Local tools", `<p>${c.ffmpeg ? "FFmpeg and FFprobe are available." : "Install FFmpeg and FFprobe to import media and export films."}</p>` +
      act("Download workspace notes", "exportNotes", "", "sm"))}
    </div></div>`;
}

async function refresh() {
  c.data = await api("catalog");
  [c.pictures, c.knowledge] = await Promise.all(["pictures", "knowledge"].map(key => api(key).catch(() => null)));
  for (const shot of c.data.shots) shot.frameInfo = c.pictures?.frames?.[ref(shot)];
  c.results = null;
  // The archive's display names apply only to material read through the bridge.
  if (c.archive) {
    const { displayArchive } = await import("./profile.js");
    displayArchive(c.data);
  }
  c.lib = library(c.data, c.store);
}

function refreshMonitor() {
  if (!$("#monitor")) return;
  $("#monitor").innerHTML = monitor(c);
  if ($("#move-shot")) $("#move-shot").outerHTML = controls(c);
  document.querySelectorAll(".script-line").forEach((el, i) => el.classList.toggle("active", i === c.index));
  updateMatches(c);
  loadPlayer(c.lib, c.trial || c.doc?.scenes?.[c.index]);
}

function draw(reset = false) {
  stopThrough();
  const old = $(".desk").scrollTop;
  const rail = $("#matches .rail")?.scrollTop || 0;
  c.doc = null;
  c.shot = null;
  $("#player")?.pause();
  const doc = c.store.get(c.params.id);
  const f = c.lib.films.find(s => s.id === c.params.story);
  const views = { home, start: onboarding, library: browse, discover, log, settings, screening };
  let html;
  if (c.view === "discover" && c.params.story && c.lead?.film?.id !== c.params.story) {
    c.lead = c.results = c.plan = null;
    c.leadQuery = "";
  }
  if (views[c.view]) html = views[c.view](c);
  else if (f) html = archiveFilm(c, f);
  else if (doc && doc.kind === (c.view === "films" ? "film" : "note")) {
    c.doc = doc;
    html = editor(c);
  } else html = slate(c);
  nav();
  $(".desk").innerHTML = `<div class="page-body">${html}</div>`;
  $(".desk").setAttribute("aria-busy", "false");
  $(".desk").scrollTop = reset ? 0 : old;
  if ($("#matches .rail")) $("#matches .rail").scrollTop = reset ? 0 : rail;
  if (c.mode === "Cut" && c.doc?.kind === "film") {
    const row = $(".rail .fs-row.current");
    if (row) {
      const rail = row.closest(".rail");
      const top = row.getBoundingClientRect().top - rail.getBoundingClientRect().top;
      if (top + row.offsetHeight > rail.clientHeight) rail.scrollTop = top - (rail.clientHeight - row.offsetHeight) / 2;
    }
  }
  if (c.queryShots === null) updateMatches(c);
  loadPlayer(c.lib, c.trial || c.doc?.scenes?.[c.index]);
  mountStrip(c);
  showRange(c);
  readyScreen(c);
}

let sequence = 0;
async function route() {
  const ticket = ++sequence;
  const [key, query] = location.hash.slice(1).split("?");
  const prev = c.view;
  if (prev === "notebook") c.noteRevision = Symbol();
  c.view = Object.hasOwn(views, key) && !(key === "start" && c.archive) ? key : "home";
  c.params = Object.fromEntries(new URLSearchParams(query));
  c.index = Math.max(0, parseInt(c.params.i, 10) || 0);
  c.mode = ["Script", "Storyboard", "Cut"].includes(c.params.mode) ? c.params.mode : "Script";
  c.trial = c.queryShots = c.candidate = undefined;
  if (prev !== c.view) c.range = null;
  if (c.view === "library") {
    c.kind = c.params.kind || "";
    c.query = c.params.q || "";
    c.limit = 60;
  }
  if (c.view === "settings") c.memory = await preferences(c);
  if (prev === "settings" || c.view === "log") c.lib = library(c.data, c.store);
  $("#sheet").close();
  warn();
  if (c.view === "screening") {
    c.versions = await api("versions");
    $("#job a")?.remove();
  }
  if (ticket === sequence) draw(true);
}

function go(view, props) {
  const hash = path(view, props);
  if (location.hash === hash) return route().catch(handle);
  location.hash = hash;
}

let defer;
function input(e) {
  const el = e.target;
  const { edit, script, scene } = el.dataset;
  if (el.id === "search" || el.id === "kind") {
    c.query = $("#search").value;
    c.kind = $("#kind").value;
    c.limit = 60;
    history.replaceState(null, "", path("library", { q: c.query, kind: c.kind, shot: c.shot.id }));
    $("#matches").innerHTML = results(c);
    return;
  }
  if (el.id === "lead-query") {
    c.leadQuery = el.value;
    c.leadLimit = 40;
    $("#leads").innerHTML = leadRows(c);
    $("#leads").scrollTop = 0;
    return;
  }
  if (el.id === "chatQuery") {
    const q = el.value.toLowerCase().trim();
    $("#messages").innerHTML = chatRows(q ? [...c.lib.messages.values()].filter(m =>
      [m.text, m.english, m.from, m.chat, m.place, m.date].join(" ").toLowerCase().includes(q)) :
      c.group.messages.filter(m => m.english || m.text));
    return;
  }
  if (el.id === "find") {
    c.queryShots = el.value;
    c.candidate = undefined;
    updateMatches(c);
    return;
  }
  if (el.id === "version-filter") { $("#versions").innerHTML = versionRows(c, el.value); return; }
  if (!c.doc || el.closest("dialog")) return;
  if (script !== undefined) {
    c.doc.scenes[Number(script)].line = el.value;
    c.queryShots = undefined;
    $("#find").value = "";
  } else if (edit?.startsWith("cue.")) {
    const here = c.doc.scenes[c.index];
    here.cues[Number(edit.slice(4))][2] = el.value;
    $("#player")?.dispatchEvent(new Event("timeupdate"));
  } else if (edit?.startsWith("scene.")) {
    const k = edit.slice(6);
    c.doc.scenes[c.index][k] = el.value;
    const overlay = $(`[data-overlay="${k}"]`);
    if (overlay) overlay.textContent = el.value;
  } else if (edit) {
    c.doc[edit] = edit === "shotLength" ? Number(el.value) : el.value;
    if (edit === "memory") preferences(c).then(m => {
      if (c.view === "settings") { c.memory = m; draw(); }
    });
    if (edit === "ratio" && c.doc.kind === "film") draw();
  } else if (scene === "crop") {
    c.doc.scenes[c.index].crop = Number(el.value);
    const p = $("#player");
    if (p) p.style.objectPosition = `${el.value * 100}% ${el.value * 100}%`;
  } else return;
  c.store.edit(c.doc);
  clearTimeout(defer);
  if (script !== undefined || c.doc.kind === "note") defer = setTimeout(() => {
    if ($("#candidates")) updateMatches(c);
  }, 180);
}

async function start() {
  const info = await api("workspace");
  c.store = drafts(info.docs, saving);
  c.archive = info.archive;
  c.sample = info.sample;
  c.projectUrl = info.projectUrl;
  c.projectDirectory = info.projectDirectory;
  c.ffmpeg = info.ffmpeg;
  c.director = info.director;
  c.selects = c.store.get("selects") || { kind: "selects", id: "selects", scenes: [] };
  c.settings = c.store.get("settings") || { kind: "settings", id: "settings", ratio: "16:9", title: c.archive ? "Archive" : "" };
  $("#sidebar").innerHTML = icon("menu");
  $("#sidebar").onclick = () => {
    const closed = $("#studio").classList.toggle("sidebar-closed");
    $("#sidebar").setAttribute("aria-expanded", String(!closed));
  };
  $("#import").onclick = () => importFiles(c);
  await refresh();
  window.addEventListener("hashchange", () => route().catch(handle));
  window.addEventListener("beforeunload", e => {
    if (c.store.pending.size) { e.preventDefault(); e.returnValue = ""; }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) for (const [id, p] of c.store.pending) if (!p.error) c.store.flush(id).catch(() => {});
  });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    warn();
    actions(c, b.dataset.act, b.dataset.id, b).catch(handle);
  });
  document.addEventListener("submit", e => {
    if (e.target.id !== "picture-search") return;
    e.preventDefault();
    actions(c, "findPictures").catch(handle);
  });
  document.addEventListener("input", input);
  document.addEventListener("keydown", e => cutKeys(c, e, (action, id) => actions(c, action, id).catch(handle)));
  document.addEventListener("change", e => {
    if (e.target.id === "plan-ratio") c.plan.ratio = e.target.value;
    if (e.target.id === "day") go("log", { date: e.target.value });
    if (e.target.dataset.scene && e.target.dataset.scene !== "crop")
      actions(c, "changeScene", e.target.dataset.scene, e.target).catch(handle);
  });
  document.addEventListener("focusin", e => {
    if (e.target.dataset.script === undefined || c.index === Number(e.target.dataset.script)) return;
    c.index = Number(e.target.dataset.script);
    c.candidate = c.trial = c.queryShots = undefined;
    $("#find").value = "";
    refreshMonitor();
  });
  document.addEventListener("error", e => {
    if (e.target.tagName === "IMG") e.target.replaceWith(Object.assign(document.createElement("span"), { className: "blank", title: "Frame unavailable" }));
  }, true);
  await route();
  if (!c.sample && c.view === "home" && c.params.import === "1") {
    history.replaceState(null, "", "#home");
    importFiles(c);
  }
  if (info.job.state === "rendering") pollJob(c);
}
start().catch(e => { $(".desk").setAttribute("aria-busy", "false"); $(".desk").innerHTML = `<div class="state">${esc(e.message)} ${link("Try again", location.pathname, "button")}</div>`; });
