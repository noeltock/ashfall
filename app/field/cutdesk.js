// The Cut tab plays the film through from the selected shot and edits it in
// place: drag a shot's edges on its strip, mark in and out while it plays and
// move between shots from the keyboard. The next shot is primed while the
// current one plays, as in the full-screen cut player.
import { $, icon, preview } from "./ui.js";
import { loadPlayer } from "./playback.js";
import { resolve, shotAt } from "./library.js";
import { changeEdge } from "./speech.js";
import { controls, monitor, stripStats, trim } from "./editor.js";
import { remember } from "./actions.js";

const FRAME = 1 / 30, SHORTEST = .2;
let run = null;

const editing = c => c.view === "films" && c.mode === "Cut" && c.doc?.kind === "film" && !c.trial;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = v => +v.toFixed(3);
const typing = el => el.closest?.("input:not([type=checkbox]), select, textarea, [contenteditable]");

function label(playing) {
  const button = $('[data-act="playThrough"]');
  if (button) button.innerHTML = icon(playing ? "pause" : "play") + (playing ? "Pause" : "Play through");
}

export function stopThrough() {
  if (!run) return;
  cancelAnimationFrame(run.frame);
  run.next?.root.querySelectorAll("video,audio").forEach(m => m.pause());
  run.next?.root.remove();
  run = null;
  $("#player")?.pause();
  label(false);
}

function prime(c) {
  const list = c.doc.scenes;
  let i = c.index + 1;
  while (i < list.length && !resolve(c.lib, list[i])) i++;
  run.next = null;
  if (i >= list.length) return;
  const scene = list[i];
  const root = document.createElement("div");
  root.hidden = true;
  root.innerHTML = preview(shotAt(c.lib, scene, scene.in), scene, c.doc.ratio);
  const video = root.querySelector("video");
  if (!video) return;
  video.removeAttribute("id");
  $("#player").closest(".viewer").nextElementSibling.after(root);
  run.next = { root, video, index: i, ready: loadPlayer(c.lib, scene, false, video) };
}

// Bring the panels around the monitor up to date without reloading the picture.
function follow(c) {
  document.querySelectorAll('.rail .fs-row[data-act="line"]').forEach(row => {
    const on = Number(row.dataset.id) === c.index;
    row.classList.toggle("current", on);
    if (on) row.scrollIntoView({ block: "nearest" });
  });
  if ($("#trim")) $("#trim").innerHTML = trim(c);
  if ($("#move-shot")) $("#move-shot").outerHTML = controls(c);
  const fresh = document.createElement("div");
  fresh.innerHTML = monitor(c);
  const info = $("#player")?.closest(".viewer")?.nextElementSibling;
  const extra = fresh.querySelector(".media-info");
  if (info && extra) {
    while (info.nextElementSibling && !info.nextElementSibling.hidden) info.nextElementSibling.remove();
    info.after(...[...fresh.firstElementChild.children].slice([...fresh.firstElementChild.children].indexOf(extra) + 1));
  }
  mountStrip(c);
  label(!!run);
}

function head(at) {
  const strip = $("#strip"), mark = $("#strip-head");
  if (!strip || !mark) return;
  const from = Number(strip.dataset.from), to = Number(strip.dataset.to);
  mark.hidden = at < from || at > to;
  mark.style.left = (((at - from) / (to - from || 1)) * 100).toFixed(3) + "%";
}

function tick(c) {
  if (!run) return;
  const video = $("#player"), scene = c.doc?.scenes[c.index];
  if (!video?.isConnected || !editing(c) || !scene) return stopThrough();
  head(video.currentTime);
  if (video.ended || video.currentTime >= scene.out - .012) return advance(c);
  if (video.paused && !video.seeking && video.readyState >= 2) return stopThrough();
  run.frame = requestAnimationFrame(() => tick(c));
}

async function advance(c) {
  const ticket = run, ahead = run.next;
  if (!ahead) return stopThrough();
  const ok = await ahead.ready;
  if (run !== ticket) return;
  if (!ok) {
    stopThrough();
    return c.warn(`Shot ${ahead.index + 1} has no preview. Prepare it, then play again.`);
  }
  const old = $("#player"), viewer = old.closest(".viewer"), info = viewer.nextElementSibling;
  viewer.querySelectorAll("video,audio").forEach(m => m.pause());
  old.removeAttribute("id");
  viewer.before(...ahead.root.children);
  viewer.remove();
  info.remove();
  ahead.root.remove();
  ahead.video.id = "player";
  ahead.video.controls = true;
  c.index = ahead.index;
  run.next = null;
  follow(c);
  try { await ahead.video.play(); }
  catch (e) { if (run === ticket) { stopThrough(); c.warn(e.message); } return; }
  if (run !== ticket) return;
  prime(c);
  tick(c);
}

export function playThrough(c) {
  if (run) return stopThrough();
  const video = $("#player"), scene = c.doc.scenes[c.index];
  if (!video?.src || !scene?.shot) throw new Error("Choose a playable shot first.");
  if (video.currentTime < scene.in - .05 || video.currentTime >= scene.out - .05) video.currentTime = scene.in;
  run = { next: null, frame: 0 };
  label(true);
  prime(c);
  const ticket = run;
  return video.play().then(() => { if (run === ticket) tick(c); }, e => { stopThrough(); throw e; });
}

function commit(c, next, peek) {
  remember(c);
  c.doc.scenes[c.index] = next;
  c.peek = peek;
  c.store.edit(c.doc);
  c.draw();
}

// Drag either edge to trim, or the middle to slide the kept range. A shot
// carrying someone's voice keeps its length: any drag slides the picture.
export function mountStrip(c) {
  const strip = $("#strip"), keep = $("#keep");
  const scene = c.doc?.scenes[c.index];
  if (!strip || !keep || !editing(c) || !scene) return;
  if (c.focusEdge) { keep.querySelector(`[data-edge="${c.focusEdge}"]`)?.focus(); c.focusEdge = null; }
  const from = Number(strip.dataset.from), to = Number(strip.dataset.to), span = to - from || 1;
  const pct = v => (((v - from) / span) * 100).toFixed(3) + "%";
  const t = { in: scene.in, out: scene.out };
  const place = () => {
    keep.style.left = pct(t.in);
    keep.style.width = (((t.out - t.in) / span) * 100).toFixed(3) + "%";
    strip.querySelector('[data-shade="in"]').style.width = pct(t.in);
    strip.querySelector('[data-shade="out"]').style.left = pct(t.out);
    for (const edge of ["in", "out"]) keep.querySelector(`[data-edge="${edge}"]`).setAttribute("aria-valuenow", t[edge].toFixed(2));
    $("#strip-stats").textContent = stripStats(c, { ...scene, ...t });
  };
  const peek = at => {
    const video = $("#player");
    if (!video?.src) return;
    video.pause();
    video.currentTime = at;
    head(at);
  };
  const shift = (edge, d, a0, b0) => {
    if (edge === "in" && !scene.voice) t.in = clamp(a0 + d, from, t.out - SHORTEST);
    else if (edge === "out" && !scene.voice) t.out = clamp(b0 + d, t.in + SHORTEST, to);
    else {
      t.in = clamp(a0 + d, from, to - (b0 - a0));
      t.out = t.in + (b0 - a0);
    }
    place();
    return edge === "out" && !scene.voice ? t.out - FRAME : t.in;
  };
  const result = () => scene.voice ? changeEdge(scene, "in", round(t.in)) : { ...scene, in: round(t.in), out: round(t.out) };
  keep.onpointerdown = e => {
    if (e.button !== 0) return;
    e.preventDefault();
    stopThrough();
    const edge = e.target.dataset.edge || "both", x0 = e.clientX, width = strip.getBoundingClientRect().width;
    const a0 = t.in, b0 = t.out;
    let at = null;
    keep.setPointerCapture(e.pointerId);
    keep.classList.add("dragging");
    keep.onpointermove = ev => { at = shift(edge, ((ev.clientX - x0) / width) * span, a0, b0); peek(at); };
    keep.onpointerup = keep.onpointercancel = () => {
      keep.onpointermove = keep.onpointerup = keep.onpointercancel = null;
      keep.classList.remove("dragging");
      if (round(t.in) !== scene.in || round(t.out) !== scene.out) commit(c, result(), at);
    };
  };
  keep.onkeydown = e => {
    const edge = e.target.dataset.edge;
    const step = (e.shiftKey ? 1 : FRAME) * (e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0);
    if (!edge || !step) return;
    e.preventDefault();
    e.stopPropagation();
    stopThrough();
    const at = shift(edge, step, t.in, t.out);
    c.focusEdge = edge;
    commit(c, result(), at);
  };
  if (Number.isFinite(c.peek)) {
    const video = $("#player");
    if (video) video.dataset.start = c.peek;
    head(c.peek);
  }
  c.peek = null;
}

// The Cut tab's keyboard, as in a timeline editor. Keys are ignored while
// typing, inside a dialog and away from the Cut tab.
export function cutKeys(c, e, run) {
  if (!editing(c) || $("#sheet")?.open || typing(e.target)) return;
  const key = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && key === "z") {
    if (c.undo?.id !== c.doc.id) return;
    e.preventDefault();
    stopThrough();
    return run("undo");
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const video = $("#player"), list = c.doc.scenes, scene = list[c.index];
  const seek = d => {
    stopThrough();
    if (!video?.src) return;
    const shot = resolve(c.lib, scene);
    video.currentTime = clamp(video.currentTime + d, 0, shot?.duration || video.duration || 0);
    head(video.currentTime);
  };
  if (e.code === "Space" || key === "k") {
    e.preventDefault();
    if (!e.repeat) run("playThrough");
  } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    if (e.target.dataset?.edge) return;
    e.preventDefault();
    seek((e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 1 : FRAME));
  } else if (key === "j" || key === "l") seek(key === "l" ? 1 : -1);
  else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    const next = c.index + (e.key === "ArrowDown" ? 1 : -1);
    e.preventDefault();
    if (next < 0 || next >= list.length) return;
    stopThrough();
    run("line", next);
  } else if (e.repeat) return;
  else if (key === "i" || key === "o") { stopThrough(); run("setEdge", key === "i" ? "in" : "out"); }
  else if (key === "[" && c.index > 0) { stopThrough(); run("earlier"); }
  else if (key === "]" && c.index < list.length - 1) { stopThrough(); run("later"); }
  else if (key === "s") { stopThrough(); run("split"); }
  else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); stopThrough(); run("remove"); }
}
