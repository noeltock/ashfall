import { $, act, clock, date, empty, esc, heading, link, panel, row, mmss, options, path, thumb, tile } from "./ui.js";
import { boardLeads, notebookLeads, briefPanel, briefIdea } from "./producer.js";
import { dayOf, length, ref } from "./library.js";
import { player, supporting } from "./browse.js";
import { soundtrack } from "./music.js";
import { lengths, plansFor } from "./adaptive.js";
import { personal, preferences, withPreferences, rememberRebuild } from "./preferences.js";
import { guidance } from "./knowledge.js";
import { approaches, coverageRequest, directions, moment } from "./assembly.js";
import { leads, matchingLeads } from "./leads.js";
import { pitches, prospects } from "./pitches.js";
import { api } from "./workspace.js";

export function pictureTools(c) {
  const info = c.pictures;
  if (!info) return "";
  const summary = info.sources.length.toLocaleString("en") + " sources indexed";
  return panel("Picture search", info.installed ?
    `<p>${summary}. Index new imports after you add footage.</p>
      <div class="cluster">${act("Index imports", "indexPictures", "", "sm")}${link("Discover →", "#discover", "plain")}</div>` :
    `<p>Search by what’s in a frame, even without captions. The optional model runs on this computer.</p>
    <p class="meta">From the studio folder, run these commands once. Then reload this page and choose Index imports.</p>
    <pre class="commands">python3 -m venv ~/.ashfall/tools/venv
~/.ashfall/tools/venv/bin/python -m pip install -r requirements-vision.txt
python3 -m ashfall.field_vision --install</pre>`);
}

export function chooseMoment(c, i) {
  const hit = c.results.groups[0][i];
  const shot = c.lib.shots.get(hit.id);
  c.resultIndex = i;
  c.range = moment(shot, hit.at, c.settings.shotLength || 5);
  c.draw();
}

export async function findPictures(c, seed) {
  const text = seed ? "" : $("#picture-query").value.trim();
  if (!seed && !text) return $("#picture-query").focus();
  const request = c.pictureRequest = Symbol();
  const button = $('[data-act="findPictures"]');
  if (button) button.textContent = "Searching…";
  const origin = location.hash;
  try {
    const results = await api("find", seed ? { seed } : { queries: [text] });
    if (origin !== location.hash || c.pictureRequest !== request) return;
    if (seed?.across) {
      const used = new Set([...c.lead.shots.map(ref), ...(c.lead.film?.board.omitted || [])]);
      const subjectNames = new Set(c.lead.shots.flatMap(s =>
        s.subjectMatch?.expected?.[c.lead.film?.origin || c.lead.film?.id] || []));
      const elsewhere = new Map();
      for (const f of c.lib.films) {
        if (f.type !== "Story") continue;
        for (const m of f.board?.moments || []) elsewhere.set(m.source, f.title);
      }
      results.groups[0] = results.groups[0].filter(h => !used.has(h.source)).map(h => {
        const shot = c.lib.shots.get(h.id);
        const sameDay = c.lead.dates.includes(dayOf(shot));
        const related = elsewhere.get(h.source);
        const hint = shot.subjectMatch;
        const subject = hint && subjectNames.has(hint.name) && hint.score >= .65;
        const evidence = [subject && "Possible " + hint.name + " · " + hint.score.toFixed(2),
          related ? "In " + related : sameDay ? "Same day" : "Similar picture"].filter(Boolean).join(" · ");
        return { ...h, evidence, rank: h.score + (subject ? .075 : 0) + (sameDay ? .06 : 0) - (related ? .04 : 0) };
      }).sort((a,b) => b.rank - a.rank);
    }
    c.results = results;
    c.pictureText = text;
    c.seed = seed;
    c.resultIndex = 0;
    c.range = null;
    if (c.view !== "discover") c.go("discover");
    else c.draw(true);
  } finally {
    if (button?.isConnected && c.pictureRequest === request) button.textContent = "Search";
  }
}

export function discover(c) {
  const ready = c.pictures?.installed && c.pictures.sources.length;
  const hits = c.results?.groups[0];
  const title = heading("Discover", hits ? act("Clear search", "clearPictures") : "",
    ready ? `${ready.toLocaleString("en")} sources indexed · Search by what you see` : "");
  const bar = ready ? `<form class="cluster picture-query" id="picture-search">
    <input class="grow" type="search" id="picture-query" maxlength="500" aria-label="Describe a picture" placeholder="Describe a picture, like hands passing a box through a window" value="${esc(c.pictureText)}">
    ${act("Search", "findPictures", "", "primary", "search")}</form>` :
    empty("Search inside your footage", "Add a local picture index to find moments by description or by example.", link("Set up picture search", "#settings"));
  if (!hits) return title + (ready ? bar : "") + threads(c) + (ready ? "" : bar);
  if (!hits.length) return title + bar + empty("No close matches", "Try a visible detail, a place or an action.");
  const hit = hits[c.resultIndex];
  const s = c.shot = c.lib.shots.get(hit.id);
  if (!s) return title + bar + empty("Source unavailable", "Search again to refresh these pictures.");
  if (!c.range || c.range.shot !== s.id) c.range = moment(s, hit.at, c.settings.shotLength || 5);
  const rows = hits.map((h, i) => {
    const shot = c.lib.shots.get(h.id);
    return shot ? row({ ...shot, poster: h.poster }, "moment", i, i === c.resultIndex, shot.title,
      [h.evidence, date(dayOf(shot)), shot.place].filter(Boolean).join(" · "), clock(h.at)) : "";
  }).join("");
  const context = c.seed?.across ? `<p class="meta">Compared ${1 + c.seed.others.length} views from ${esc(c.lead.title)}. Check the subject before using a match.</p>` : "";
  return title + bar + context + `<div class="split"><div class="stack">
    ${player(c, { ...s, poster: hit.poster }, hit.at)}${supporting(c, s)}</div>
    <aside class="stack pin-top" id="matches">${panel(c.seed ? "Visually similar" : "Matching pictures",
    `<div class="rail">${rows}</div>`, c.results.count.toLocaleString("en") + " frames searched", false)}
    </aside></div>`;
}

function when(lead) {
  const dates = lead.dates;
  return dates.length > 1 ? date(dates[0]) + " – " + date(dates.at(-1)) : date(dates[0]);
}

export function leadRows(c) {
  const matches = matchingLeads(c.leads, c.leadQuery || "");
  return matches.slice(0, c.leadLimit || 40).map(item => row(item.shots[0], "lead", c.leads.indexOf(item),
    item === c.lead, item.title, (item.film?.notebook ? "Idea · " : item.film ? "Board · " : "") + when(item), item.shots.length + (item.shots.length > 1 ? " clips" : " clip"))).join("") +
    (matches.length > (c.leadLimit || 40) ? act("Show more", "moreLeads", "", "sm ghost") : "") ||
    empty("No stories found", "Try part of a name, a location or a date.");
}

function threads(c) {
  if (c.leadLib !== c.lib || c.leadNotes !== c.noteRevision) {
    c.leadNotes = c.noteRevision;
    c.leads = [...notebookLeads(c.lib, c.store.list("note")), ...boardLeads(c.lib), ...leads(c.lib, c.store.list("log"))];
    c.prospects = c.director ? prospects(c.lib, c.leads) : [];
    c.hasDialogue = c.lib.all.some(s=>s.lines?.length>=2 && !s.story && !s.music && s.kind!=="Audio");
    c.leadLib = c.lib;
    c.lead = null;
  }
  if (!c.leads.length) return empty("Look for a story", "Import a chat with its clips, or bring in several recordings from a field day.", act("Import files", "import"));
  const lead = c.lead ||= c.leads.find(l => l.film?.id === c.params.story) || c.leads[0];
  const planned = c.plan?.lead === lead;
  const busy = c.producing && !c.producing.done;
  const tools = (c.director && !busy ? act("Read these shots", "pitch", "", "sm") : "") +
    (lead.film?.notebook ? "" : act("Keep idea", "keepLead", "", "sm", "plus")) +
    (planned ? "" : act("Plan first cuts", "tryCuts", "", "primary sm", "film"));
  const clips = lead.shots.map(s => tile(s, s.title, path("library", { shot: s.id }), date(dayOf(s)) + " · " + mmss(s.duration))).join("");
  const context = lead.messages.map(m => `<div class="message"><p class="meta">${esc([m.from, date(m.date), m.english && "English draft"].filter(Boolean).join(" · "))}</p>
    <p class="copy">${esc((m.english || m.text).slice(0, 1200))}</p>
    <div class="cluster">${act("Keep quote", "quote", m.id, "sm")}${link("Open day →", path("log", { date: m.suggested || m.date }), "plain")}</div></div>`).join("");
  return `<div class="split reverse">
    <aside id="matches" class="stack pin-top">
      ${panel("Story leads", `<input type="search" id="lead-query" placeholder="Name, phrase, place or date" aria-label="Filter story leads" value="${esc(c.leadQuery)}">
        ${!busy && (c.prospects.length || c.hasDialogue) ? `<div class="cluster">
          ${c.prospects.length ? act("Find story ideas","produce","","sm") : ""}
          ${c.hasDialogue ? act("Find dialogue","dialogue","","sm") : ""}</div>` : ""}
        <div class="rail" id="leads">${leadRows(c)}</div>`, c.leads.length)}
    </aside>
    <div class="stack">${pitches(c)}${c.producing?.dialogue && c.producing.lib===c.lib ? "" : `${panel(lead.title, `<p class="meta">${esc(when(lead))} · ${esc(lead.reason)}</p>
      <div class="cluster">${tools}</div>`)}
      ${planned ? variations(c) : briefPanel(c, lead) + panel("Source footage", `<div class="grid board">${clips}</div>`)}
      ${context ? panel("From the field", context) : ""}`}</div></div>`;
}

export const leadIdea = briefIdea;

export async function tryCuts(c, button) {
  const lead = c.lead;
  const indexed = c.pictures?.installed ? c.pictures.sources : [];
  const files = lead.shots.filter(s => indexed.includes(ref(s)));
  let hits;
  if (files.length && !lead.film) {
    button.disabled = true;
    button.textContent = "Looking through frames…";
    try {
      const result = await api("find", coverageRequest(lead));
      hits = result.groups[0];
    } finally {
      button.disabled = false;
      button.textContent = "Plan first cuts";
    }
  }
  const history = await preferences(c);
  if (!button.isConnected || lead !== c.lead) return;
  const target = 30;
  const plans = withPreferences(c, lead, hits, target, guidance(c), history);
  if (!Object.values(plans).some(items => items.length))
    throw new Error("These shots are too short to assemble. Keep the idea and try your own trims.");
  const portrait = files.filter(s => s.frameInfo?.aspect < .74);
  const ratio = c.store.get("settings")?.ratio || (portrait.length > lead.shots.length * .7 ? "9:16" : c.settings.ratio);
  c.plan = { lead, plans, ratio, target, hits, history, indexed: hits?.length ? files.length : 0 };
  c.style = Object.keys(plans).find(k => plans[k].length);
  c.draw(true);
}

export function resizePlan(c, target) {
  const p = c.plan;
  p.target = target;
  p.plans = withPreferences(c, p.lead, p.hits, target, guidance(c), p.history);
  if (!p.plans[c.style]?.length) c.style = Object.keys(p.plans).find(k => p.plans[k].length) || c.style;
  c.draw();
}

export function proposedFilm(c) {
  const lead = c.plan.lead;
  const items = c.plan.plans[c.style];
  const bed = lead.film?.track ? soundtrack(c.lib, lead.film.track, items.map(t => t.scene)) : null;
  return { ...leadIdea(c), bed, title: lead.title.replace(/[.]+$/, "") + " · " + c.style + " · " + c.plan.target + "s", ratio: c.plan.ratio,
    pool: lead.shots.map(s => s.id), target: c.plan.target, approach: c.style, draftSpeech: items.some(t => t.scene.cues?.length),
    scenes: items.map(({ scene, role }) => ({ ...scene, label: (directions[role] || role) + " · " + scene.label })) };
}

function variations(c) {
  const { lead, plans, indexed } = c.plan;
  const items = plans[c.style];
  const seen = new Set();
  const buttons = Object.keys(plans).filter(name => {
    const key = JSON.stringify(plans[name].map(t => [t.scene.shot, t.scene.in, t.scene.out, t.scene.title, t.scene.caption, t.scene.cues, t.scene.fit, t.scene.crop, t.scene.mute]));
    if (!plans[name].length || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(name =>
    act(name, "approach", name, "sm " + (c.style === name ? "primary" : ""))).join("");
  const shots = items.map(({ scene, hit, role }, i) => {
    const s = c.lib.shots.get(scene.shot);
    return `<button class="tile" data-act="watchPlan" data-id="${i}"><div class="tile-picture">${thumb(hit.poster ? hit : s)}</div>
      <span class="row-title">${i + 1}. ${esc(directions[role] || role)}</span><span class="row-meta">${clock(scene.in)} – ${clock(scene.out)}</span></button>`;
  }).join("");
  const len = mmss(length(items.map(t => t.scene)));
  const method = lead.film?.notebook ? "From your selected ranges" : lead.film ? "From the storyboard and edit notes" : indexed ? `Picture matches from ${indexed} of ${lead.shots.length} clips` : "Based on timing and scene changes";
  return panel("First cuts", `<div class="cluster">${buttons}</div>
    <div class="cluster">${lengths.map(n => act(n + "s", "duration", n, "sm " + (c.plan.target === n ? "primary" : "ghost"))).join("")}
    <span class="meta">${length(items.map(t => t.scene)) < c.plan.target - 1 ? "Kept short to avoid repeating footage" : "Target length"}</span></div>
    <p class="copy">${esc(seen.size === 1 ? "One sequence fits the available shots." : c.style === personal ? "Uses your pacing and earlier choices for this story." : approaches[c.style].line)}</p>
    <div class="cluster"><select aria-label="Draft frame" id="plan-ratio">${options(["9:16","4:5","1:1","16:9"], c.plan.ratio)}</select>
    ${act("Play " + len, "watchPlan", 0, "sm", "play")}
    ${act("Edit a copy", "editPlan", "", "sm primary", "film")}
    <span class="meta push">${esc(method)}</span></div>
    <div class="grid board sequence">${shots}</div>`, act("Show sources", "hidePlan", "", "ghost sm"));
}


export async function regenerate(c, doc, target, style) {
  const board = doc.origin && [...boardLeads(c.lib), ...notebookLeads(c.lib, c.store.list("note"))]
    .find(l => l.film.id === doc.origin);
  const shots = (doc.pool || []).map(id => c.lib.shots.get(id)).filter(Boolean);
  const lead = board || { title: doc.title, shots,
    messages: (doc.messages || []).map(id => c.lib.messages.get(id)).filter(Boolean) };
  let hits;
  if (!board && shots.some(s => c.pictures?.sources.includes(ref(s)))) {
    const result = await api("find", coverageRequest(lead));
    hits = result.groups[0];
  }
  const rules = guidance(c);
  const fresh = plansFor(c.lib, lead, hits, target, rules)[style];
  if (!fresh?.length) throw new Error("No fresh sequence fits these sources. Try the current cut.");
  await c.store.flush(doc.id);
  const history = await preferences(c);
  const items = fresh.map(t => ({ ...t, scene:{ ...t.scene,
    label: (directions[t.role] || t.role) + " · " + t.scene.label } }));
  const next = rememberRebuild(c.lib, doc, items, history, target, rules);
  if (!next.length) throw new Error("All selected moments were removed earlier. Try the current cut.");
  return next;
}
