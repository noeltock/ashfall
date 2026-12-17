import { icon } from "../shared/icons.js";
import { clock, mmss } from "../shared/time.js";
import { dayOf, duration, resolve, shotAt } from "./library.js";


export { icon, clock, mmss };
export const $ = selector => document.querySelector(selector);
export const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const countLabel = (n, noun) => n.toLocaleString("en") + " " + noun + (n === 1 ? "" : "s");
export const date = d => /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + "T12:00").toLocaleDateString("en-GB",
  { day: "numeric", month: "short", year: "numeric" }) : "Undated";
export const saved = d => d.saved ? new Date(d.saved * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
export const path = (view, props = {}) => "#" + view + (Object.keys(props).length ? "?" + new URLSearchParams(props) : "");
export const link = (label, href, kind = "button") => `<a class="${kind}" href="${esc(href)}">${esc(label)}</a>`;
export const act = (label, action, value = "", cls = "", glyph = "") =>
  `<button type="button" class="button ${cls}" data-act="${action}" data-id="${esc(value)}">${glyph ? icon(glyph) : ""}${esc(label)}</button>`;
export const tool = (label, action, value, glyph) =>
  `<button class="icon-button" type="button" title="${esc(label)}" aria-label="${esc(label)}" data-act="${action}" data-id="${esc(value)}">${icon(glyph)}</button>`;
export const panel = (title, html, side = "", pad = true) =>
  `<section class="panel"><div class="panel-h"><h2>${esc(title)}</h2><div class="meta">${side}</div></div>
  ${pad ? `<div class="panel-b stack">${html}</div>` : html}</section>`;
export const heading = (name, tools = "", sub = "") => `<div class="page-head fs-head"><div><h1>${esc(name)}</h1>
  ${sub ? `<p class="meta">${esc(sub)}</p>` : ""}</div><div class="cluster">${tools}</div></div>`;
export const empty = (title, body, actions = "") => `<div class="state"><h3>${esc(title)}</h3><p>${esc(body)}</p><div class="cluster">${actions}</div></div>`;
export const field = (label, key, value, rows = 0, hint = "") => {
  const attrs = `data-edit="${key}" aria-label="${esc(label)}" placeholder="${esc(hint)}"`;
  return `<label class="field"><span class="field-label">${esc(label)}</span>${rows ?
    `<textarea rows="${rows}" ${attrs}>${esc(value)}</textarea>` : `<input ${attrs} value="${esc(value)}">`}</label>`;
};
export const options = (items, current) => items.map(i => {
  const [value, label] = Array.isArray(i) ? i : [i, i];
  return `<option value="${esc(value)}" ${value === current ? "selected" : ""}>${esc(label)}</option>`;
}).join("");
const focus = shot => Number.isFinite(shot.posterY) ? ` style="object-position:50% ${shot.posterY * 100}%"` : "";
export const thumb = shot => shot?.poster ? `<img loading="lazy" src="${esc(shot.poster)}" alt=""${focus(shot)}>` :
  `<span class="blank">${icon(shot?.kind === "Audio" ? "voice" : "film")}</span>`;
export function row(s, action, id, active, label, meta, end) {
  return `<button class="list-row fs-row ${active ? "current" : ""}" data-act="${action}" data-id="${esc(id)}">
    ${thumb(s)}<span class="row-main"><span class="row-title">${esc(label || s?.title || "Choose a shot")}</span>
    <span class="row-meta">${esc(meta ?? (s ? [date(dayOf(s)), s.kind, s.place].filter(Boolean).join(" · ") : "No picture yet"))}</span></span>
    <span class="row-end">${esc(end ?? (s ? mmss(s.out - s.in) : ""))}</span></button>`;
}
export function scenes(lib, items, action, active) {
  return items.map((s, i) => row(action === "line" ? shotAt(lib, s) : resolve(lib, s), action, i, i === active, s.line || s.label,
    s.shot ? `${clock(s.in)} – ${clock(s.out)}` : "", s.shot ? clock(duration(s)) : "")).join("");
}
export const tile = (s, label, href, meta = "") => `<a class="tile" href="${esc(href)}"><div class="tile-picture">${thumb(s)}</div>
  <span class="row-title">${esc(label)}</span><span class="row-meta">${esc(meta)}</span></a>`;
export function framing(scene) {
  const fit = scene?.fit === "fill" ? "cover" : "contain";
  const pos = Math.max(0, Math.min(1, scene?.crop ?? 0.5)) * 100;
  return `object-fit:${fit};object-position:${pos}% ${pos}%`;
}
export function sceneFrame(lib, scene, ratio) {
  const shot = shotAt(lib, scene);
  return `<span class="tile-picture scene-frame" data-ratio="${esc(ratio)}">${shot?.poster ?
    `<img loading="lazy" src="${esc(shot.poster)}" alt="" style="${framing(scene)}">` : thumb(shot)}</span>`;
}
export function preview(shot, scene = null, ratio = "") {
  if (!shot) return empty("No picture yet", "Choose a shot from the library.");
  return `<div class="viewer ${ratio ? "framed" : ""}"><div class="picture" aria-busy="true" style="--aspect:${esc(ratio.replace(":", "/") || "16/9")}">
    <video playsinline preload="auto" id="player" data-shot="${esc(shot.id)}" data-start="${scene?.in ?? shot.in}"
      style="${framing(scene)}"></video>
    <span class="overline" data-overlay="title">${esc(scene?.title)}</span>
    <span class="subtitle" data-overlay="caption">${esc(scene?.caption)}</span>
    </div></div><div class="media-info" role="status"></div>`;
}
export function download(name, body, type = "text/plain") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Small, preloaded peer views. Switching keeps the player and form nodes alive. */
export function tabs(id, label, items, current) {
  const active = Object.hasOwn(items, current) ? current : Object.keys(items)[0];
  const buttons = [], panels = [];
  for (const [key, [name, body]] of Object.entries(items)) {
    const prefix = id + "-" + key, on = key === active;
    buttons.push(`<button type="button" role="tab" id="${prefix}-tab" data-tab="${key}"
      aria-controls="${prefix}" aria-selected="${on}" tabindex="${on ? 0 : -1}">${esc(name)}</button>`);
    panels.push(`<div id="${prefix}" role="tabpanel" aria-labelledby="${prefix}-tab"${on ? "" : " hidden"}>${body}</div>`);
  }
  return `<div class="view-tabs" id="${id}"><div role="tablist" aria-label="${esc(label)}">${buttons.join("")}</div>${panels.join("")}</div>`;
}

export function switchTab(event) {
  const target = event.target.closest(".view-tabs [role=tab]");
  if (!target) return;
  const list = target.parentElement, buttons = [...list.children];
  let next = target;
  if (event.type === "keydown") {
    const i = buttons.indexOf(target), n = buttons.length;
    const index = { ArrowRight: (i+1)%n, ArrowLeft: (i+n-1)%n, Home: 0, End: n-1 }[event.key];
    if (index == null) return;
    event.preventDefault();
    next = buttons[index];
  }
  for (const b of buttons) {
    b.setAttribute("aria-selected", String(b === next));
    b.tabIndex = b === next ? 0 : -1;
    document.getElementById(b.getAttribute("aria-controls")).hidden = b !== next;
  }
  next.focus({ preventScroll: true });
  return { id: list.parentElement.id, key: next.dataset.tab };
}
