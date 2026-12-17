import { onboarding } from "./onboarding.js";
import { describeMotion } from "./motion.js";
import { $, act, clock, countLabel, date, empty, esc, field, heading, icon, link, mmss, options, panel, path, preview, row, saved, sceneFrame, tabs, thumb, tile } from "./ui.js";
import { dayOf, duration, length, ref, resolve, select, shotAt } from "./library.js";

const shotsByStory = (c, f) => f.shots.map(id => c.lib.shots.get(id)).filter(Boolean);
const cover = (c, doc) => doc.scenes.map(s => resolve(c.lib, s)).find(Boolean);
function docTile(c, doc) {
  const note = doc.kind === "note";
  const title = doc.title || (note ? "Untitled idea" : "Untitled film");
  const shots = doc.scenes.filter(s => s.shot);
  const picture = shots.find(s => resolve(c.lib, s)?.poster);
  const excerpt = doc.brief || doc.scenes.find(s => s.line)?.line;
  const details = [saved(doc), shots.length ? countLabel(shots.length, "shot") : "",
    !note && shots.length ? clock(length(shots)) : "", !note && doc.ratio].filter(Boolean);
  return `<a class="tile document-tile" href="${esc(path(note ? "notebook" : "films", { id: doc.id }))}">
    ${picture ? `<span class="tile-picture">${thumb(shotAt(c.lib, picture))}</span>` : ""}
    <strong class="row-title" title="${esc(title)}">${esc(title)}</strong>
    ${excerpt ? `<span class="copy">${esc(excerpt)}</span>` : ""}
    <span class="row-meta">${esc(details.join(" · "))}</span></a>`;
}
const archiveTile = (c, f) => tile(shotsByStory(c, f)[0], f.title, path("films", { story: f.id }),
  [f.type, f.saved ? "Working cut" : "Storyboard", saved(f)].filter(Boolean).join(" · "));
const grid = (html, width = 200) => `<div class="grid" data-min="${width}">${html}</div>`;
const section = (title, content, extra = "") =>
  `<section class="stack"><div class="section-h"><h2>${esc(title)}</h2><span class="push">${extra}</span></div>${content}</section>`;

function featuredFilm(c, film) {
  const pictures = film.scenes.filter(s => resolve(c.lib, s)?.poster).slice(0, 3);
  if (pictures.length < 2) return "";
  return `<a class="feature-film" href="${esc(path("films", { id: film.id }))}">
    <span class="feature-frames">${pictures.map(s => sceneFrame(c.lib, s, film.ratio)).join("")}</span>
    <span class="feature-copy"><strong>${esc(film.title || "Untitled film")}</strong>
      <span class="row-meta">${[countLabel(film.scenes.filter(s => s.shot).length, "shot"), clock(length(film.scenes)), esc(film.ratio)].filter(Boolean).join(" · ")}</span>
      ${film.brief ? `<span class="copy">${esc(film.brief)}</span>` : ""}
      <span class="plain">Open film →</span></span></a>`;
}

export function home(c) {
  const { store, lib } = c;
  const docs = store.list("film"), notes = store.list("note");
  const working = lib.films.filter(f => f.saved);
  const days = [...lib.days.values()].filter(g => g.shots.length && g.date).sort((a, b) => b.date.localeCompare(a.date));
  const compact = docs.length + working.length <= 1 && days.length <= 1;
  const feature = !compact && docs.length && featuredFilm(c, docs[0]);
  const recent = docs.slice(feature ? 1 : 0, 4).map(d => docTile(c, d)).join("") +
    working.slice(0, Math.max(0, 4 - docs.length)).map(f => archiveTile(c, f)).join("");
  const picks = c.selects.scenes;
  const latest = days.slice(0, 4).map(g => tile(g.shots[0], date(g.date), path("log", { date: g.date }),
    [countLabel(g.shots.length, "shot"), g.places.size === 1 ? [...g.places][0] : ""].filter(Boolean).join(" · "))).join("");
  const start = c.projectUrl ? link("Return to your project", c.projectUrl, "button primary") :
    link("Get started with your footage", "#start", "button primary");
  const head = heading(c.settings.title || "Your studio", c.sample ? start :
    act("New idea", "newNote", "", "", "pencil") + act("New film", "newFilm", "", "primary", "plus"),
    c.sample ? "Explore the sample clips and edits. Your own project starts empty." : "");
  if (!lib.all.length && !docs.length && !notes.length && !lib.messages.size)
    return !c.archive ? onboarding(c) : head + panel("Get started", empty("What are you working on?", "Bring in footage, a voice memo or a chat export. You can also start with a blank script.",
      act("Import files", "import", "", "primary") + act("Start a script", "newFilm")));
  const work = feature || recent ? section("Continue editing", (feature || "") + (recent ? grid(recent) : ""),
    link("All films →", "#films", "plain")) : "";
  const diary = latest ? section("Recent days", feature ? `<div class="grid recent-days">${latest}</div>` : grid(latest), link("Field log →", "#log", "plain")) : "";
  return head + (compact && work && diary ? `<div class="double compact">${work}${diary}</div>` : work + diary) +
    `<div class="double"><div class="stack">${panel("Notebook", notes.length ? notes.slice(0, 4).map(n =>
      row(cover(c, n), "openNote", n.id, false, n.title || "Untitled idea", n.brief || saved(n), countLabel(n.scenes.length, "shot"))).join("") :
      empty("Keep an idea", "Save a question, a quote or a possible opening.", act("New idea", "newNote")), link("Notebook →", "#notebook", "plain"), false)}</div>
    ${panel("Selects", picks.length ? picks.slice(-5).reverse().map(s => row(resolve(lib, s), "openShot", s.shot, false, s.label, clock(s.in), mmss(duration(s)))).join("") :
      empty("Keep a shot", "Mark a range in the library to bring it back here.", link("Browse footage", "#library")), link("All selects →", "#library?kind=Selects", "plain"), false)}</div>`;
}

export function supporting(c, s) {
  const m = c.lib.messages.get(s.message);
  const msg = c.lib.messages.get(m?.context) || m;
  const hidden = c.settings.hidden || [];
  const fromField = s.suggested && s.suggested !== msg?.date;
  if (!msg?.text && !msg?.english) return "";
  if (hidden.includes(s.id)) return panel("Related chat", act("Show message", "hide", s.id, "sm"));
  return panel("Related chat", `<p class="meta">${esc([msg.chat, msg.from, date(msg.date), msg.english && "English draft"].filter(Boolean).join(" · "))}</p>
    <p class="copy">${esc((msg.english || msg.text).slice(0, 500))}</p>
    ${fromField ? `<p class="meta">${esc(s.reason)} · ${date(s.suggested)}</p>` : ""}
    <div class="cluster">${act("Keep in notebook", "quote", msg.id, "sm") + act("Hide", "hide", s.id, "ghost sm push")}</div>`,
    fromField ? '<span class="tag">Suggested</span>' : "");
}

function usedIn(c, s) {
  const matches = [...c.store.list("film"), ...c.store.list("note")].filter(d =>
    d.scenes.some(t => (t.source || t.shot) === ref(s) && t.in < s.out && t.out > s.in));
  const links = matches.map(d => link(d.title || "Untitled", path(d.kind === "film" ? "films" : "notebook", { id: d.id }), "plain"));
  if (s.story) links.push(link(s.storyTitle, path("films", { story: s.story }), "plain"));
  return links.length ? panel("Used in", links.join("")) : "";
}

function dayDetails(s) {
  const evidence = (s.dayEvidence || []).filter(Boolean);
  const gps = s.gps;
  const hasGps = gps && Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude);
  if (!evidence.length && !hasGps && !s.dayAmbiguous) return "";
  return `<section class="inline-group">
    <div class="cluster"><h3>Day details</h3>${s.dayAmbiguous ? '<span class="tag">Dates differ</span>' : ""}
      ${hasGps ? act("View coordinates", "coordinates", "", "sm ghost") : ""}</div>
    ${evidence.map(line => `<p class="meta">${esc(line)}</p>`).join("")}
  </section>`;
}

function isKept(c, pick) {
  return c.selects.scenes.some(t => t.shot === pick.shot && t.in === pick.in && t.out === pick.out);
}

export function player(c, s, at) {
  const pick = c.range?.shot === s.id ? c.range : select(s);
  c.range = pick;
  const crossLink = c.view === "log" ? link("Open in Library →", path("library", { shot: s.id }), "plain") :
    link(date(dayOf(s)) + " · Field log →", path("log", { date: dayOf(s), shot: s.id }), "plain");
  return `<div class="source-player stack">
    ${preview(s, at == null ? pick : { ...pick, in: at })}
    <div class="range-editor">
      ${filmstrip(s, pick)}
      <div class="mark-bar">
        <div class="cluster">${act("Mark in", "markIn", "", "sm")}<span class="mono" id="in">${clock(pick.in)}</span></div>
        <div class="cluster">${act("Mark out", "markOut", "", "sm")}<span class="mono" id="out">${clock(pick.out)}</span></div>
        ${act("Play range", "range", "", "sm push", "play")}
      </div>
      <div class="cluster range-footer">
        <span class="mono" id="range-length">${duration(pick).toFixed(2)} s selected</span>
        ${act(isKept(c, pick) ? "In selects" : "Keep", "keep", "", "sm push")}
        ${act("Use in…", "use", "", "sm primary")}
      </div>
    </div>
    <div class="cluster"><div class="grow"><h2 class="shot-heading">${esc(s.title)}</h2>
      <p class="meta">${esc([s.place, s.file === s.title || s.file?.startsWith(s.title + ".") ? "" : s.file, s.kind].filter(Boolean).join(" · "))}</p></div>
      ${c.pictures?.installed && c.pictures.sources.includes(ref(s)) ? act("Find similar", "similar", "", "sm") : ""}
      ${act("Edit details", "annotate", s.id, "sm")}</div>
    <p class="meta" id="motion">${esc(describeMotion(s, pick))}</p>
    <div class="cluster">${crossLink}${s.link ? link("Open source ↗", s.link, "plain push") : ""}</div>
    ${c.view === "discover" ? sourceDetails(c,s) + transcript(s) : ""}
  </div>`;
}

function sourceDetails(c, s) {
  return (s.description && s.description !== s.title ? `<p class="copy">${esc(s.description)}</p>` : "") +
    dayDetails(s) + usedIn(c, s);
}

function transcript(s) {
  if (!s?.lines?.length) return "";
  return panel("Transcript", `<div class="rail">${s.lines.map(([t, text], i) =>
    `<button class="passage" data-act="passage" data-id="${i}"><span class="mono">${clock(t)}</span><span>${esc(text)}</span></button>`).join("")}</div>`,
    '<span class="tag">Draft</span> ' + act("Clean takes", "takes", s.id, "sm"), false);
}

function sourceTabs(c, s, entries) {
  if (s?.lines?.length) entries.transcript = ["Transcript", transcript(s)];
  if (Object.keys(entries).length === 1) return Object.values(entries)[0][1];
  return tabs("source-tools", "Source information", entries, c.sourceTool);
}

function matching(c) {
  if (c.kind === "Selects") {
    return c.selects.scenes.map((t, i) => ({ s: resolve(c.lib, t), i, t }))
      .filter(({ s, t }) => (s?.text || t.label || "").toLowerCase().includes(c.query.toLowerCase()));
  }
  return c.lib.search(c.query, c.kind).map(s => ({ s }));
}

export function results(c) {
  const found = matching(c);
  const items = found.slice(0, c.limit).map(({ s, i, t }) => {
    if (!t) return row(s, "pick", s.id, s.id === c.shot?.id);
    return `<div class="picked">${row(s, "pickSelect", i, s?.id === c.shot?.id && t.in === c.range?.in,
      t.label, s ? clock(t.in) + " – " + clock(t.out) : "Source unavailable", mmss(duration(t)))}${act("Remove", "unkeep", i, "sm ghost")}</div>`;
  }).join("");
  return panel(c.kind || "All footage", `<div class="rail">${items || empty("No shots here", c.kind === "Selects" ?
    "Mark a range and choose Keep to save it here." : "Try fewer words or a different source.")}
    ${found.length > c.limit ? act("Show more", "more", "", "ghost") : ""}</div>`, found.length.toLocaleString("en"), false);
}

export function browse(c) {
  if (!c.lib.all.length) return heading("Library") + empty("Bring in your first recording", "Choose a video, a photograph or an audio file.", act("Import files", "import", "", "primary"));
  if (c.params.shot && !c.lib.shots.has(c.params.shot))
    return heading("Library") + empty("This shot is unavailable", "The source may be offline or excluded. Your saved ranges are unchanged.", link("Browse footage", "#library"));
  const found = matching(c);
  const s = c.lib.shots.get(c.params.shot) || found.find(f => f.s)?.s || c.lib.all[0];
  c.shot = s;
  const kinds = [...new Set(c.lib.all.map(s => s.kind))].sort();
  const video = player(c, s);
  const footage = `<div class="cluster"><input type="search" class="grow" id="search" placeholder="Find a shot, place or phrase" aria-label="Search footage" value="${esc(c.query)}">
    <select aria-label="Source" id="kind">${options([["", "All sources"], "Selects", ...kinds], c.kind)}</select></div>
    <div id="matches">${results(c)}</div>
    ${c.lib.pools.length ? panel("Archive pools", c.lib.pools.map((g, i) => act(g.title, "pool", i, "sm")).join("")) : ""}
`;
  const entries = { footage: ["Footage", footage] };
  const details = supporting(c, s) + sourceDetails(c, s);
  if (details) entries.context = ["Context", details];
  return heading("Library", `<span id="select-tools">${c.selects.scenes.length ? act("Cut from selects", "stringout", "", "", "film") : ""}</span>`) +
    `<div class="split source-work"><div>${video}</div><aside class="stack pin-top">${sourceTabs(c,s,entries)}</aside></div>`;
}

export function log(c) {
  const groups = [...c.lib.days.values()].sort((a, b) => b.date.localeCompare(a.date));
  if (!groups.length) return heading("Field log") + empty("Start with a day", "Import a chat or write down what happened while it’s fresh.",
    act("New entry", "newDay", "", "primary") + act("Import files", "import"));
  const g = c.lib.days.get(c.params.date) || groups.find(d => d.shots.length) || groups[0];
  const s = g.shots.find(t => t.id === c.params.shot) || g.shots[0];
  c.shot = s;
  c.group = g;
  c.doc = c.store.list("log").find(d => d.date === g.date) || { kind: "log", id: "log_" + (g.date || "undated"), date: g.date };
  const selected = groups.map(d => [d.date, `${date(d.date)} · ${countLabel(d.shots.length, "shot")}${d.places.size === 1 ? " · " + [...d.places][0].slice(0, 36) : ""}`]);
  const headingText = c.doc.title || date(g.date);
  const days = `<div class="cluster"><select aria-label="Field day" id="day">${options(selected, g.date)}</select>${act("New entry", "newDay", "", "sm", "plus")}</div>`;
  const transcript = g.messages.filter(m => m.text || m.english);
  const buttons = g.shots.map(t => row(t, "pick", t.id, s?.id === t.id, t.title,
    !t.fieldDate && !t.recorded && t.suggested && t.posted !== t.suggested ? "Suggested · Posted " + date(t.posted) : t.kind)).join("");
  const footage = buttons ? panel("Recordings", `<div class="rail short">${buttons}</div>`, g.shots.length, false) : "";
  const notes = panel("Field notes", field("Place or title", "title", c.doc.title, 0, "Optional") +
    field("What happened?", "brief", c.doc.brief, 3, "A moment, a name or a question…"), act("Start an idea", "dayIdea", "", "sm"));
  const messages = panel("Messages", `<input id="chatQuery" type="search" placeholder="Search all days" aria-label="Search all messages">
    <div id="messages" class="rail">${chatRows(transcript)}</div>`, transcript.length);
  const tools = {};
  if (s) tools.footage = ["Footage", footage + supporting(c, s)];
  tools.notes = ["Notes", notes + (s ? sourceDetails(c,s) : "")];
  tools.messages = ["Messages", messages];
  return heading(headingText, days) + `<div class="split source-work">
    <div>${s ? player(c, s) : empty("No recordings for this day", "You can keep working with messages and notes.", act("Import", "import"))}</div>
    <aside class="stack pin-top">${sourceTabs(c, s, tools)}</aside></div>`;
}

export function chatRows(messages) {
  return messages.slice(0, 80).map(m => `<div class="message">
    <div class="meta">${esc([m.from, m.chat, date(m.date), m.english && "Draft"].filter(Boolean).join(" · "))}</div>
    <p class="copy">${esc((m.english || m.text || m.file || "").slice(0, 1200))}</p>
    <div class="cluster">${act("Keep quote", "quote", m.id, "sm")}${link(date(m.suggested || m.date) + " →", path("log", { date: m.suggested || m.date }), "plain")}</div>
    </div>`).join("") || '<p class="meta">No messages for this day.</p>';
}

export function slate(c) {
  const notes = c.view === "notebook";
  const items = c.store.list(notes ? "note" : "film");
  const feature = !notes && items.length && featuredFilm(c, items[0]);
  const rest = items.slice(feature ? 1 : 0);
  const recent = (feature || "") + (rest.length ? grid(rest.map(d => docTile(c, d)).join(""), 280) : "");
  const action = notes ? act("New idea", "newNote", "", "primary", "plus") : act("New film", "newFilm", "", "primary", "plus");
  const existing = notes ? [] : c.lib.films;
  return heading(notes ? "Notebook" : "Films", action) +
    (items.length ? section(notes ? "Ideas" : "In progress", recent) : !existing.length ?
      empty(notes ? "Save a thought for later" : "Start with words or pictures", notes ?
        "Capture a question, a quote or an ending. Attach footage whenever you find it." :
        "Write a script or build a first cut from your selects.", link("Find footage", "#library")) : "") +
    (existing.length ? section("Stories and talks", grid(existing.map(f => archiveTile(c, f)).join(""))) : "");
}

export function archiveFilm(c, f) {
  const shots = shotsByStory(c, f);
  return heading(f.title, link("Original board ↗", f.boardLink) + link("Open working cut ↗", f.cutLink, "button primary"), f.type) +
    `<div class="split reverse"><div class="stack">
    ${panel("Brief", `<p class="copy">${esc(f.brief)}</p>` + (f.voice ? act("Start from the voice", "takes", f.voice, "", "voice") +
      (f.board?.moments.some(m => m.says) ? act("Cut from storyboard", "narrate", f.id, "primary") : "") : f.board?.moments.length ? link("Plan a first cut", path("discover", { story: f.id })) : "") + link("Exports ↗", f.exportsLink, "plain"))}
    ${panel("Script", f.script.map(t => `<p class="copy">${esc(t)}</p>`).join(""))}</div>
    <div class="stack">${panel("Storyboard sources", `<div class="rail">${shots.map(s => row(s, "openShot", s.id)).join("")}</div>`,
      act("Start a separate draft", "copyBoard", f.id, "sm"), false)}
    <p class="meta">A separate draft uses the board’s available video shots. The saved edit, voice track and graphics stay in the original.</p></div></div>`;
}

function filmstrip(s, range) {
  const frames = s.frames || s.previewFrames?.() || [];
  const cuts = s.cuts || [];
  if (!(s.strip || frames.length || s.rec || cuts.length) || !s.duration) return "";
  const src = s.strip ? `<img class="strip-image" src="${esc(s.strip)}" alt="">` :
    frames.map(([t, url]) => `<button title="Go to ${clock(t)}" data-act="frame" data-id="${t}"><img alt="${clock(t)}" src="${esc(url)}"></button>`).join("");
  return `<div class="footage-strip">
    <div class="strip-source">${src}</div>
    <div class="range-track">
      <span id="kept"></span>${cuts.slice(0, 200).map(t => `<span class="change" style="left:${100*t/s.duration}%"></span>`).join("")}
      <input id="source-time" type="range" step="0.01" min="0" max="${s.duration}" value="${range.in}" aria-label="Source playhead">
    </div>
    <div class="cluster"><span class="mono" id="source-clock">${clock(range.in)}</span><span class="mono">/ ${clock(s.duration)}</span>
      ${cuts.length ? act("Select this shot", "isolate", "", "sm push") : ""}</div></div>`;
}

export function showRange(c) {
  const s = c.shot, v = $("#player"), r = c.range;
  if (!s || !r || !$("#range-length")) return;
  $("#range-length").textContent = duration(r).toFixed(2) + " s selected";
  $("#in").textContent = clock(r.in);
  $("#out").textContent = clock(r.out);
  $('[data-act="keep"]').textContent = isKept(c, r) ? "In selects" : "Keep";
  if (!v || !$("#source-time")) return;
  if ($("#motion")) $("#motion").textContent = describeMotion(s, r);
  const slider = $("#source-time"), label = $("#source-clock");
  const band = $("#kept");
  band.style.left = 100 * r.in / s.duration + "%";
  band.style.width = 100 * duration(r) / s.duration + "%";
  slider.oninput = () => { v.currentTime = +slider.value; };
  const strip = $(".strip-image");
  if (strip) strip.onclick = e => {
    const box = strip.getBoundingClientRect();
    v.currentTime = s.duration * (e.clientX - box.left) / box.width;
  };
  v.ontimeupdate = () => {
    slider.value = v.currentTime;
    label.textContent = clock(v.currentTime);
  };
}
