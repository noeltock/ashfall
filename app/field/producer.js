import { dayOf, ref, select, shotAt } from "./library.js";
import { act, clock, date, esc, icon, link, path, row, thumb } from "./ui.js";
import { moment } from "./assembly.js";

const prose = m => (m?.english || m?.text || "").trim();
const unique = items => [...new Set(items.filter(Boolean))];
const plain = text => (text || "").replaceAll("*", "");

// Keep inferred groups available separately. A shared source does not establish
// that two stories concern the same subject.
export function boardLeads(lib) {
  return lib.films.flatMap(f => {
    if (f.type !== "Story" || !f.board?.moments.length) return [];
    const shots = unique(f.board.moments.map(r => lib.shots.get(r.shot)));
    if (!shots.length) return [];
    const messages = f.board.messages.map(k => lib.messages.get(k)).filter(prose);
    return [{ title: f.title, shots, messages, dates: unique(shots.map(dayOf)).sort(),
      reason: "From the storyboard", film: f }];
  }).sort((a, b) => Number(b.film.board.tier === "ready") - Number(a.film.board.tier === "ready"));
}

export function producer(lib, lead) {
  const f = lead.film;
  const board = f?.board;
  const ordered = [...lead.shots].sort((a,b) => dayOf(a).localeCompare(dayOf(b)));
  const material = board?.moments.filter(r => lib.shots.has(r.shot)) || [];
  const opening = material.find(r => r.priority === "open") || material[0];
  const ending = material.find(r => r.priority === "ending") || material.at(-1);
  const turn = material.find(r => r.priority === "moment" && r !== ending) ||
    material.find(r => r.role === "Turn" && r !== opening);
  const notes = ordered.map(s => lib.notes.get(s.id)?.description).filter(Boolean);
  const field = lead.messages.map(prose).filter(Boolean);
  const angle = f?.brief || notes[0] || field.find(t => t.length >= 30)?.split(/\n/)[0].slice(0, 360) || lead.title;
  const gaps = board?.gaps.map(g => g.text) || [];
  if (!board && ordered.length === 1) gaps.push("Look for a second view or a follow-up from another day.");
  if (!board && !notes.length && !field.length) gaps.push("The pictures have no field account yet. Start with what is visible.");
  if (board && !material.some(m => /^(Home|Outro|Ending)$/.test(m.role) || m.priority === "ending"))
    gaps.push("No closing scene is marked. End on the last visible action.");
  const outline = [];
  for (const [label, r] of [["Opening", opening], ["Turn", turn], ["Ending", ending]]) {
    if (!r || outline.some(o => o.item === r)) continue;
    const shot = lib.shots.get(r.shot);
    outline.push({ label, shot, item: r, scene: moment({ ...shot, in: r.lo, out: r.hi }, r.at, 5),
      text: plain(r.line) || r.description || shot.title });
  }
  if (!outline.length) {
    for (const [label, s] of [["First recording", ordered[0]], ["Latest recording", ordered.at(-1)]]) {
      if (outline.some(o => o.shot === s)) continue;
      outline.push({ label, shot: s, scene: moment(s, s.in + Math.min(2, (s.out - s.in) / 2), 5),
        text: s.description || s.lines?.[0]?.[1] || s.title });
    }
  }
  const lines = [angle, ...outline.map(o => o.label + " — " + o.text), ...gaps.map(g => "Missing — " + g)];
  return { angle, outline, gaps, lines };
}

export function referenceSet(c) {
  const choices = producer(c.lib, c.lead).outline;
  const indexed = new Set(c.pictures?.sources);
  const refs = choices.filter(t => indexed.has(ref(t.shot))).map(t =>
    ({ source: ref(t.shot), at: t.item?.at ?? (t.scene.in + t.scene.out) / 2 }));
  if (!refs.length) return null;
  return { ...refs[0], others: refs.slice(1), across: true };
}

export function briefPanel(c, lead, actions) {
  const { angle, outline, gaps } = producer(c.lib, lead);
  const f = lead.film;
  const play = outline.map(({ shot, label, scene, text, item }, i) =>
    `<button class="tile" data-act="briefShot" data-id="${i}" title="${esc(text)}">
      <span class="tile-picture">${thumb(shotAt(c.lib, scene, item?.at))}<span class="beat-label">${icon("play")}${esc(label)}</span></span>
      <span class="row-title">${esc(text)}</span><span class="row-meta">${date(dayOf(shot))} · ${clock(scene.in)}</span></button>`).join("");
  const places = unique([f?.board.place, ...lead.shots.map(s => s.place)]).slice(0, 4).join(" · ");
  const related = followUps(c.lib, lead);
  const tools = (referenceSet(c) ? act("Find related footage", "follow", "", "sm") : "") +
    (f?.notebook ? link("Edit idea", path("notebook", {id:f.id}), "plain") : f ? link("Storyboard", path("films", { story: f.id }), "plain") : "") +
    (c.knowledge?.count ? act("Editing notes", "leadNotes", "", "sm") : "");
  return `<div class="stack">
    <div class="brief-frames">${play}</div>
    <div class="cluster brief-actions">${actions}</div>
    ${places ? `<p class="meta">${esc(places)}</p>` : ""}
    ${angle !== lead.title ? `<p class="copy">${esc(angle)}</p>` : ""}
    ${gaps.length ? `<section class="inline-group"><h3>What’s missing (${gaps.length})</h3>
      ${gaps.map(t => `<p class="copy">${esc(t)}</p>`).join("")}</section>` : ""}
    ${related.length ? `<section><h3>Other footage to try</h3>
      ${related.map(({shot, text}) => row(shot, "relatedPick", shot.id, false, shot.title, text, date(dayOf(shot)))).join("")}</section>` : ""}
    <div class="cluster">${tools}</div></div>`;
}

// A storyboard can use separate moments from one file. Copy ranges and their
// editing notes into the idea, never the whole recording in their place.
function attachedShots(lib, lead) {
  const board = lead.film?.board;
  if (!board) return lead.shots.map(s => select(s));
  return board.moments.flatMap(r => {
    const shot = lib.shots.get(r.shot);
    if (!shot || r.source !== ref(shot) || !(r.hi > r.lo)) return [];
    const item = select(shot, r.lo, r.hi);
    const beat = ({ open: "Hook", moment: "Turn", ending: "Ending" })[r.priority] ||
      (r.role === "Hook" || r.role === "Turn" ? r.role : "Scene");
    item.boardMark = { beat, role: r.role, priority: r.priority, at: r.at, fixed: r.fixed };
    item.beat = beat;
    item.label = r.description || shot.title;
    item.line = plain(r.line);
    item.mute ||= !!r.mute;
    if (r.pan !== 50 && !r.fit) Object.assign(item, { fit: "fill", crop: r.pan / 100 });
    if (r.cues?.length) Object.assign(item, { cues: structuredClone(r.cues), cueSource: item.source });
    return [item];
  });
}

export function briefIdea(c) {
  const l = c.lead;
  const brief = producer(c.lib, l);
  return { title: l.title, origin: l.film?.id || "", story: l.film?.origin || l.film?.id,
    brief: l.film?.notebook ? l.film.brief : [...brief.lines,
    ...l.messages.map(m => [m.from, m.date, m.english && "English draft", prose(m)].filter(Boolean).join(" · "))].join("\n\n"),
    messages: l.messages.map(m => m.id), scenes: attachedShots(c.lib, l) };
}


// A creator's own notebook is a small, ordered storyboard. Keep each attached
// range separate even when several come from the same long recording.
export function notebookLeads(lib, notes) {
  return notes.flatMap(note => {
    const moments = [], shots = [];
    const explicit = new Set(note.scenes.map(s => s.beat));
    const edited = note.scenes.some(s => !s.boardMark || s.boardMark.beat !== s.beat);
    for (const [order, s] of note.scenes.entries()) {
      const shot = lib.shots.get(s.shot);
      if (!shot || shot.kind === "Audio" || (s.source && s.source !== ref(shot)) || !(s.out > s.in)) continue;
      if (shot.kind === "Photo" && order !== note.scenes.length - 1) continue;
      const mark = s.boardMark;
      const original = mark && mark.beat === s.beat;
      const role = original ? mark.role : s.beat || (!order && !explicit.has("Hook") ? "Hook" : order === note.scenes.length - 1 && !explicit.has("Ending") ? "Ending" : "Scene");
      const priority = original ? mark.priority : ({ Hook: "open", Turn: "moment", Ending: "ending" })[role];
      moments.push({ shot: shot.id, source: ref(shot), role, order, priority, lo: s.in, hi: s.out, edited,
        at: mark?.at >= s.in && mark.at < s.out ? mark.at : s.in + (s.out - s.in) * .4,
        description: s.label || shot.description, fixed: mark?.fixed,
        cues: s.cueSource === ref(shot) ? s.cues : [],
        line: s.line || "", mute: s.mute, pan: (s.crop ?? .5) * 100, fit: s.fit !== "fill" });
      if (!shots.includes(shot)) shots.push(shot);
    }
    if (!shots.length) return [];
    const source = note.origin && lib.films.find(f => f.id === note.origin);
    const f = { id: note.id, origin: note.origin, track: source?.track, title: note.title || "Untitled idea", brief: note.brief, notebook: true,
      board: { moments, gaps: [], omitted: source?.board?.omitted, messages: note.messages || [] } };
    const messages = unique([note.message, ...f.board.messages, ...shots.map(s => s.message)])
      .map(k => lib.messages.get(k)).filter(prose);
    return [{ title: f.title, film: f, reason: "From your notebook", shots, messages,
      dates: unique(shots.map(dayOf)).sort() }];
  });
}

// Use direct description matches first. A reused date or place alone can
// suggest footage to look at, never an event or a subject identity.
export function followUps(lib, lead) {
  const used = new Set(lead.shots.map(ref));
  const elsewhere = new Set(lead.film?.board.omitted || []);
  const places = new Set(lead.shots.map(s => s.place).filter(Boolean));
  const query = [lead.title, lead.film?.brief, ...lead.messages.map(prose)].filter(Boolean).join(" ").slice(0,650);
  const results = [];
  for (const {shot, pictureHits} of lib.suggestions(query)) {
    if (used.has(ref(shot)) || elsewhere.has(ref(shot)) || ["Interview","Graphic","Audio"].includes(shot.kind)) continue;
    const words = pictureHits.filter(t => t.length >= 4 && !/^\d+$/.test(t));
    const samePlace = places.has(shot.place);
    const sameDay = lead.dates.includes(dayOf(shot));
    if (!(words.length >= 2 || (words.length && (samePlace || sameDay)))) continue;
    results.push({ shot, text: [samePlace && shot.place, sameDay && "Same day", words.slice(0,3).join(", ")].filter(Boolean).join(" · ") });
    used.add(ref(shot));
    if (results.length === 3) break;
  }
  return results;
}
