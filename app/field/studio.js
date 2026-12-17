// The unbuilt edition uses system fonts and standard browser modules.
if (import.meta.env) {
  import("@fontsource-variable/geist");
  import("@fontsource-variable/geist-mono");
}
import { onboarding } from "./onboarding.js";
import { preferences } from "./preferences.js";
import { editRule, ruleAction, settings, showSetup, updateSetting } from "./settings.js";
import { $, act, clock, download, esc, icon, link, path, switchTab } from "./ui.js";
import { loadPlayer } from "./playback.js";
import { cutKeys, disposeCut, mountCut, pauseCut } from "./cutroom.js";
import { api, drafts } from "./workspace.js";
import { library, ref, resolve } from "./library.js";
import { showRange, archiveFilm, browse, chatRows, home, log, results, slate } from "./browse.js";
import { controls, editor, monitor, updateMatches } from "./editor.js";
import { readyScreen, screening, versionRows } from "./screening.js";
import { actions, importFiles, pollJob } from "./actions.js";

import { discover, leadRows } from "./discover.js";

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
  $("#saving").textContent = failed ? "" : pending.size ? "Saving…" : "Saved";
  const error = $("#save-error");
  error.hidden = !failed;
  if (!failed) {
    error.replaceChildren();
    return;
  }
  const [id, entry] = failed;
  const doc = c.store.get(id);
  if (error.dataset.id === id && error.querySelector(".reason")?.textContent === entry.error.message) return;
  error.dataset.id = id;
  error.innerHTML = `<div class="grow"><strong>Changes not saved${doc.title ? " · " + esc(doc.title) : ""}</strong>
    <div class="reason">${esc(entry.error.message)}</div></div>
    <div class="cluster">${act("Retry", "retry", id, "sm")}
    ${act("Download draft", "backup", id, "sm")}
    ${["note", "film"].includes(doc.kind) ? act("Save copy", "fork", id, "sm") : ""}</div>`;
}
function nav() {
  const item = ([k, [label, shape]]) => `<a href="#${k}" ${k === c.view ? 'aria-current="page"' : ""} title="${label}">${icon(shape)}<span class="label">${label}</span></a>`;
  $(".sidebar").innerHTML = `<a class="brand" href="#home" aria-label="Ashfall home"><span class="mark" aria-hidden="true"></span><span class="label">Ashfall</span></a>
    <nav class="nav">${Object.entries(views).slice(0, -2).map(item).join("")}</nav>
    <nav class="nav nav-foot">${c.archive ? `<a href="${esc(c.lib.home)}" title="Back to archive">${icon("left")}<span class="label">Back to archive</span></a>` : ""}
    ${c.archive ? "" : item(["start", views.start])}${item(["settings", views.settings])}</nav>`;
  const badge = c.sample ? '<span class="tag accent sample-badge">Sample project</span>' : "";
  $(".crumbs").innerHTML = link(c.settings.title || "My workspace", "#home", "plain") +
    badge + '<span class="sep">/</span>' + (c.doc?.kind === "film" ? link("Films", "#films", "plain") :
      `<span>${views[c.view][0]}</span>`);
  document.title = views[c.view][0] + " · Ashfall";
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
  disposeCut();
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
  if (!mountCut(c)) loadPlayer(c.lib, c.trial || c.doc?.scenes?.[c.index]);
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
  if (prev !== c.view) {
    const sameSource = [prev, c.view].every(v => ["library","log"].includes(v)) && c.params.shot === c.range?.shot;
    if (!sameSource) c.range = null;
    c.sourceTool = "footage";
  }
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
  if (el.closest(".rule-row")) return editRule(c, el);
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
  } else if (edit === "destination" && c.doc.kind === "film") {
    const d = (c.destinations || []).find(x => x.id === el.value);
    if (d) Object.assign(c.doc, { destination: d.id, ratio: d.ratio, quality: "full" });
    else if (el.value === "draft") c.doc.quality = "preview";
    draw();
  } else if (edit) {
    c.doc[edit] = edit === "shotLength" ? Number(el.value) :
      edit === "memory" ? (el.checked ? "on" : "off") : el.value;
    if (c.doc.kind === "settings") updateSetting(c, edit);
    if (edit === "ratio" && c.doc.kind === "film") {
      if (c.destinations?.find(d => d.id === c.doc.destination)?.ratio !== c.doc.ratio) delete c.doc.destination;
      draw();
    }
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
  c.destinations = info.destinations || [];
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
  function filmMenu(open, focus = false) {
    const button = $("#film-options");
    if (!button) return;
    if (open) pauseCut();
    button.setAttribute("aria-expanded", String(open));
    $("#film-menu").hidden = !open;
    if (focus) button.focus();
  }
  document.addEventListener("focusin", e => {
    if (!e.target.closest(".film-actions")) filmMenu(false);
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && $("#film-options[aria-expanded=true]")) filmMenu(false, true);
  });
  function viewChange(e) {
    const tab = switchTab(e);
    if (tab?.id === "source-tools") c.sourceTool = tab.key;
    if (tab?.id === "inspector") c.inspector = tab.key;
    if (tab?.id === "preferences") {
      c.params.tab = tab.key;
      history.replaceState(null, "", path("settings", c.params));
    }
  }
  document.addEventListener("keydown", viewChange);
  document.addEventListener("click", viewChange);
  document.addEventListener("click", e => {
    if (e.target.closest("#film-options")) return filmMenu($("#film-menu").hidden);
    if (!e.target.closest("#film-menu label")) filmMenu(false);
    const rule = e.target.closest("[data-rule]");
    if (rule) return ruleAction(c, rule);
    const setup = e.target.closest("[data-setup]");
    if (setup) return showSetup(setup.dataset.setup);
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
  document.addEventListener("load", e => {
    if (e.target.matches?.(".brief-frames img")) e.target.classList.add("loaded");
  }, true);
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
