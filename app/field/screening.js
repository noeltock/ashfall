import { experiment } from "./critic.js";
import { guidance } from "./knowledge.js";
import { api } from "./workspace.js";
import { $, act, clock, countLabel, empty, esc, heading, link, options, panel, path, saved } from "./ui.js";

export const versionName = v => v.title || "Untitled film";
const noteKey = v => v.identity || v.id;
const metadata = v => [v.madeFor, v.ratio, v.quality && (v.quality === "full" ? "1080" : "720"), v.seconds && clock(v.seconds), v.rev && "Edit " + v.rev, saved(v)].filter(Boolean).join(" · ");
export function versionRows(c, q = "") {
  return c.versions.filter(v => versionName(v).toLowerCase().includes(q.toLowerCase())).map(v =>
    `<button class="screen-row ${v.id === c.version.id ? "current" : ""}" data-act="watch" data-id="${esc(v.id)}">
      <span class="row-title">${esc(versionName(v))}</span><span class="row-meta">${esc(metadata(v))}</span></button>`).join("") ||
    empty("No matching versions", "Search by film title.");
}
export function reviewRows(doc) {
  return doc.notes.map((n, i) =>
    `<button class="passage" data-act="reviewSeek" data-id="${i}"><span class="mono">${clock(n.at)}</span><span>${esc(n.text)}</span></button>`).join("");
}
export function screening(c) {
  const v = c.versions.find(v => v.id === c.params.id) || c.versions[0];
  if (!v) return heading("Screening room") + empty("No exports yet", "When you export a film, every version will be here.", link("Open films", "#films"));
  c.version = v;
  c.experiment = null;
  c.doc = c.store.list("review").find(d => d.version === noteKey(v)) || { kind: "review", id: crypto.randomUUID(), version: noteKey(v), notes: [] };
  const related = t => (t.group || t.film) === (v.group || v.film);
  const others = c.versions.filter(t => t.id !== v.id).sort((a, b) => Number(related(b)) - Number(related(a)));
  const target = others.find(t => t.id === c.other) ||
    others.find(t => related(t) && t.id.includes("master") && v.id.includes("master")) || others[0];
  const film = c.store.get(v.film);
  const sameEdit = film && film.rev === v.rev && !c.store.pending.has(film.id);
  const original = c.lib.films.find(f => f.id === v.film);
  const edit = film ? link("Working cut", path("films", { id: v.film, mode: "Cut" })) :
    original ? link("Original exports ↗", original.exportsLink) : "";
  const compare = others.length ? `<div class="stack compare-version"><label for="compare">Compare with</label><select id="compare" class="grow" aria-label="Compare with">
      ${options(others.map(t => [t.id, versionName(t) + " · " + saved(t)]), target.id)}</select>
    ${act("Switch at playhead", "switch", "", "sm")}</div>` : "";
  return heading("Screening room", edit) +
    `<div class="split review-room"><div class="stack">
      <div class="cluster">
        <div class="version-info grow"><h2>${esc(versionName(v))}</h2><span class="meta">${esc(metadata(v))}</span></div>
        <a class="button sm" href="${esc(v.file)}" download="${esc(versionName(v))}.mp4">Download MP4</a>
      </div>
      <video class="screening" controls playsinline preload="metadata" id="screen" src="${esc(v.file)}"></video>
      <div class="media-info" id="export-error" role="status"></div>
      <div class="cluster">
      ${v.rev ? act(c.director ? "Review cut" : "Review timing", "critique", "", "sm primary") + act("Check export", "inspect", "", "sm") : ""}${act("Last 5 seconds", "ending", "", "sm")}${v.rev ? act(sameEdit ? "Edit this shot" : "Copy edit at playhead", "fromVersion", "", "sm") : ""}</div>
      <div id="critique" role="status"></div><div id="readings" role="status"></div>
    </div><aside class="stack">
      ${panel("Versions", `<div class="finder"><input id="version-filter" type="search" placeholder="Find a film" aria-label="Find a film"></div>
      <div class="rail version-list" id="versions">${versionRows(c)}</div>${compare}`, c.versions.length, false)}
      ${panel("Viewing notes", `<textarea id="comment" data-edit="draft" placeholder="What would you change here?" rows="2" aria-label="Viewing note">${esc(c.doc.draft || "")}</textarea>
        <div class="cluster">${act("Add note", "review", "", "sm") + `<span class="mono meta" id="note-time">${clock(0)}</span>`}</div>
        <div id="review-notes" class="rail">${reviewRows(c.doc)}</div>`)}
    </aside></div>`;
}

export function readyScreen(c) {
  const v = $("#screen");
  if (!v) return;
  const time = $("#note-time");
  const updateTime = () => { time.textContent = clock(v.currentTime); };
  v.addEventListener("timeupdate", updateTime);
  v.addEventListener("seeked", updateTime);
  const at = c.seek || 0;
  c.seek = 0;
  const ready = () => {
    if (at) v.currentTime = Math.min(at, Math.max(0, v.duration - 0.05));
    if (at >= v.duration) c.warn("This version is shorter. Showing the last frame.");
  };
  const offline = () => {
    if (!v.isConnected) return;
    v.controls = false;
    $("#export-error").innerHTML = "Export unavailable. Reconnect the drive and try again. " +
      act("Retry export playback", "reloadPreview", "", "sm");
  };
  v.addEventListener("error", offline, { once: true });
  if (v.error) offline();
  if (v.readyState) ready();
  else v.addEventListener("loadedmetadata", ready, { once: true });
  $(".version-list .current")?.scrollIntoView({ block: "nearest" });
}


export async function inspectExport(c, button) {
  const version = c.version;
  button.disabled = true;
  button.textContent = "Checking…";
  try {
    const info = await api("inspect", { id: version.id });
    if (!button.isConnected || version !== c.version) return;
    const mix = [info.loudness != null ? info.loudness + " LUFS" : "No loudness reading",
      info.peak != null && "True peak " + info.peak + " dBFS"].filter(Boolean);
    const jumps = info.ranges.map(({ at, end, label }) => `<button type="button" class="passage" data-act="inspectJump" data-id="${at}">
      <span class="mono">${clock(at)}</span><span>${esc(label)} · ${end == null ? "to the end" : (end-at).toFixed(1) + "s"}</span></button>`).join("");
    $("#readings").innerHTML = panel("Export check", `<p class="meta">${esc(mix.join(" · "))}</p>
      ${info.peak > 0 ? '<p>Listen for clipping at the loudest moments.</p>' : ""}
      ${jumps ? `<div class="rail short">${jumps}</div>` : "<p>No sustained black frames, freezes or silence detected.</p>"}`);
  } finally {
    button.disabled = false;
    button.textContent = "Check export";
  }
}

function readingPanel(v, review, proposal, error) {
  const {before, after, edits} = proposal;
  const timed = edits.map(e => `<button class="passage" data-act="inspectJump" data-id="${e.at}">
    <span class="mono">${clock(e.at)}</span><span>${esc(e.reason)}</span></button>`).join("");
  const count = before.fast ? `${before.fast} fast ${before.fast===1 ? "caption" : "captions"}${after && after.fast!==before.fast ? " → "+after.fast : ""}` : "";
  const summary = [countLabel(before.shots, "shot"), count, before.jumps && countLabel(before.jumps, "voice jump"),
    before.repeated && countLabel(before.repeated, "repeated range"), after && after.seconds!==before.seconds &&
    `${before.seconds.toFixed(1)}s → ${after.seconds.toFixed(1)}s`].filter(Boolean).join(" · ");
  const timing = panel(edits.length ? "Try another edit" : "Timing", `<p class="meta">${esc(summary)}</p>${timed}
    ${edits.length ? '<p class="meta">The working cut and this export stay as they are.</p>' :
      "<p>No timing changes suggested.</p>"}`, edits.length ? act("Edit a copy","applyCritique",v.id,"sm primary") : "");
  if (!review) return (error ? `<p class="copy">${esc(error)}</p>` : "") + timing;
  const notes = review.notes.map(n => {
    const row = review.rows[n.row-1];
    const url = "/api/field/export-frame?"+new URLSearchParams({id:v.id,at:(row.start+row.end)/2});
    return `<button class="frame-note" data-act="inspectJump" data-id="${row.start}">
      <img alt="" src="${esc(url)}"><span><b>${clock(row.start)} · Shot ${row.index+1}</b>
      <span class="copy">${esc(n.picture)}</span><span class="meta">${esc(n.reason)}</span></span></button>`;
  }).join("");
  const thought = (label,line) => line ? `<p class="copy"><b>${label}</b> ${esc(line)}</p>` : "";
  return timing + panel("Picture notes", thought("Keep",review.strength)+thought("Watch again",review.concern)+notes+
    `<p class="meta">Local model draft from three frames per shot. ${review.rows.length} of ${countLabel(before.shots, "shot")} sampled.${review.books.length ? " Notes consulted · "+esc(review.books.join(" · ")) : ""}</p>`,
    "Edit "+v.rev);
}

export async function critique(c, button) {
  const version = c.version;
  const node = $("#critique");
  const current = () => button.isConnected && c.version===version && node===$("#critique");
  button.disabled = true;
  const label = button.textContent;
  try {
    button.textContent = "Checking timing…";
    const old = await api("revision?" + new URLSearchParams({id:version.film,rev:version.rev}));
    if (!current()) return;
    let review, warning;
    if (c.director) {
      button.textContent = "Reading pictures…";
      node.innerHTML = '<p class="meta">Looking at the exported frames. You can keep watching.</p>';
      try { review = await api("direct",{task:"review",id:version.id}); }
      catch (e) { warning = "Picture review unavailable. "+e.message; }
      if (!current()) return;
    }
    const proposal = experiment(c.lib,old,review,guidance(c).readingSpeed);
    c.experiment = {...proposal,version};
    node.innerHTML = readingPanel(version,review,proposal,warning);
    if ($("#screen").paused) node.scrollIntoView({block:"nearest",behavior:"smooth"});
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}
