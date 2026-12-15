import { dayOf, duration, ref, select, shotAt } from "./library.js";
import { dialogue } from "./dialogue.js";
import { moment } from "./assembly.js";
import { reading } from "./motion.js";
import { act, clock, esc, panel, row, thumb } from "./ui.js";
import { api } from "./workspace.js";

const copy = m => (m.english || m.text || "").replace(/@\S+|https?:\/\/\S+/g,"").trim();
const change = /\b(?:before|after|finally|returned|rescued|arrived|first time|found|reopened|lost|adopted|evacuat\w+|together|recovered|reunited|went home|no longer|used to|now|but|until)\b/i;
const housekeeping = /^(?:sorry|thank you|thanks|hello|hi\b|good morning|can you|do you|please send|here.s content|you can always call|i wrote|i searched)/i;

// Rank evidence for a story arc, without asserting that a date or name proves one.
export function prospects(lib, leads, ready = null) {
  const seen = new Set(lib.films.flatMap(f => (f.board?.moments || []).map(r => r.source)));
  const ranked = leads.filter(l => !l.film).map(original => {
    const l = ready ? {...original, shots:original.shots.filter(s=>!s.rec || ready.has(ref(s)))} : original;
    if (!l.shots.length) return null;
    const messages = l.messages.map(copy).filter(Boolean);
    const fresh = l.shots.filter(s => !seen.has(ref(s)));
    const account = messages.join(" ");
    const attached = l.messages.some(m => l.shots.some(s => s.message === m.id));
    const score = (attached ? 4 : 0) + (l.priority >= 2 ? 3 : 0) + Math.min(5, l.shots.length) + (change.test(account) ? 4 : 0) +
      (l.dates.length > 1 && messages.length ? 2 : 0) + (account.length > 80 ? 2 : 0) +
      (l.shots.some(s => s.lines?.length) ? 1 : 0) + (fresh.length === l.shots.length ? 3 : 0) -
      (housekeeping.test(l.title) || !copy({text:l.title}) ? 4 : 0) -
      (l.shots.length > 15 ? 3 : 0) + (l.shots.some(s => s.localImport) ? 4 : 0);
    const unused = new Set(fresh.map(ref)).size;
    return { l, score, unused, newThread:unused >= 2 && unused === l.shots.length && !housekeeping.test(l.title) };
  }).filter(Boolean);
  const used = new Set(), result = [];
  ranked.sort((a,b) => b.score - a.score);
  // Reserve a place for untouched footage, even when a well documented
  // existing story has more written context than every new lead.
  const unseen = ranked.filter(t => t.newThread);
  const different = ranked.filter(t => t.unused >= 2 && !t.newThread);
  const tried = new Set();
  const next = (group, n) => {
    for (const { l } of group) {
      if (result.length >= n) break;
      if (tried.has(l) || l.shots.some(s => used.has(ref(s)))) continue;
      tried.add(l);
      if (pitchInput(lib,l).rows.length < 3) continue;
      result.push(l);
      for (const s of l.shots) used.add(ref(s));
    }
  };
  next(ranked, 1);
  next(unseen, 2);
  next(different, 3);
  next(ranked, 6);
  return result;
}

// A thread may contain two subjects. Only narrow a proposal when multiple
// shots corroborate the named subject and an alternative has its own board.
export function subjectPool(lead) {
  if (lead.film) return lead.shots;
  const words = new Set([lead.title,...lead.messages.map(copy)].join(" ").toLowerCase().match(/[\p{L}\p{N}]+/gu));
  const names = new Map();
  for (const shot of lead.shots) {
    const hint = shot.subjectMatch;
    if (hint?.score >= .7 && words.has(hint.name.toLowerCase()))
      names.set(hint.name,(names.get(hint.name)||0)+1);
  }
  if (names.size !== 1 || Math.max(...names.values()) < 2) return lead.shots;
  return lead.shots.filter(s => {
    const hint = s.subjectMatch;
    return !hint || hint.score < .7 || names.has(hint.name) ||
      !Object.values(hint.expected || {}).flat().includes(hint.name);
  });
}

function windows(shot) {
  if (shot.kind === "Audio") return [];
  const edges = [shot.in, ...(shot.cuts || []).filter(t => t > shot.in && t < shot.out), shot.out];
  return edges.slice(0,-1).flatMap((a,i) => {
    const span = edges[i+1]-a;
    if (span < .8) return [];
    const n = Math.min(20, Math.max(1, Math.ceil(span/8)));
    return Array.from({length:n}, (_,j) => {
      const at = a + (j + .5) * span/n;
      const scene = moment(shot, at, Math.min(8,span/n));
      const r = reading(shot, scene.in, scene.out);
      const speech = shot.lines?.some(([t,,end]) => t >= scene.in && end <= scene.out);
      return { scene, score: Math.min(1,duration(scene)/4) - (r?.penalty || 0) +
        (speech && !shot.music ? .3 : 0) - Math.abs((j+.5)/n - .5)*.04 };
    });
  }).sort((a,b) => b.score - a.score);
}

// A file with many edits should not crowd out the only view from another day.
export function pitchInput(lib, lead) {
  const board = lead.film?.board;
  const pool = board ? board.moments.flatMap(r => {
    const s = lib.shots.get(r.shot);
    return s ? [moment({...s, in:r.lo, out:r.hi},r.at,Math.min(8,r.hi-r.lo))] : [];
  }) : [...subjectPool(lead)].sort((a,b) => dayOf(a).localeCompare(dayOf(b))).map(s => windows(s));
  const rows = [];
  const pick = s => {
    if (s && duration(s) >= .6 && !rows.some(x => x.source === s.source && s.in < x.out && s.out > x.in)) rows.push(s);
  };
  const n = Math.min(12,pool.length);
  for (let j = 0; j < n; j++) {
    const item = pool[Math.round(j*(pool.length-1)/Math.max(1,n-1))];
    pick(board ? item : item[0]?.scene);
  }
  if (!board) {
    for (let i=1; i<12 && rows.length<12; i++)
      for (const group of pool) if (rows.length<12) pick(group[i]?.scene);
    rows.sort((a,b) => dayOf(lib.shots.get(a.shot)).localeCompare(dayOf(lib.shots.get(b.shot))) ||
      lead.shots.findIndex(s=>s.id===a.shot)-lead.shots.findIndex(s=>s.id===b.shot) || a.in-b.in);
  }
  const notes = lead.messages.map(m => [m.suggested || m.date,copy(m)].filter(Boolean).join(" "));
  const spoken = rows.flatMap(s => (lib.shots.get(s.shot)?.lines || []).filter(([t])=>t>=s.in && t<s.out).map(l=>l[1]));
  const account = [lead.film?.brief, ...notes, spoken.join(" ").slice(0,280)].filter(Boolean).join(" ");
  return { task:"pitch", story:lead.film?.origin || lead.film?.id,
    context:account.length > 1400 ? account.slice(0,700)+" … "+account.slice(-690) : account,
    rows:rows.map(s=>({shot:s.shot,in:s.in,out:s.out,source:s.source,day:dayOf(lib.shots.get(s.shot))})) };
}

// Chat upload order is often the reverse of the story. If several distinct
// files identify a single storyboard, use its chronology and closing beat.
function linkedBoard(lib, lead, rows) {
  if (lead.film) return lead.film;
  const files = new Set(rows.map(r=>r.source));
  const matches = lib.films.filter(f => {
    if (f.type !== "Story" || !f.board) return false;
    const count = new Set(f.board.moments.filter(m=>files.has(m.source)).map(m=>m.source)).size;
    return count >= 3 && count >= files.size * .65;
  });
  return matches.length === 1 ? matches[0] : null;
}

function complete(lib, board, scenes, reading, rules) {
  const moments = board.moments;
  const candidates = new Set(reading.rows.map(r=>r.source));
  const ending = moments.find(m=>m.priority === "ending") || moments.at(-1);
  const index = s => moments.findIndex(m=>m.source === s.source && m.hi >= s.out-.05 && m.lo <= s.in+.05);
  const known = scenes.filter(s=>index(s)>=0);
  if (!known.length || !ending || !candidates.has(ending.source)) return;
  const chosen = known.filter((s,i)=>known.findIndex(t=>index(s)===index(t))===i);
  // Keep each chosen picture once, and look for an absent change of scene.
  const start = moments.find(m=>candidates.has(m.source) && (m.role==="Care" || m.role==="Before"));
  const turn = moments.find(m=>m.role === "Turn" && candidates.has(m.source));
  const selected = moments.filter(m=>scenes.some(s=>s.source===m.source));
  for (const m of [chosen.length < 2 && start, ...selected,turn,ending]) {
    if (!m || chosen.some(s=>s.source===m.source)) continue;
    const shot = lib.shots.get(m.shot);
    if (!shot || ref(shot)!==m.source || m.hi > shot.duration+.05) continue;
    const s = m.fixed ? select(shot,m.lo,m.hi) : moment({...shot,in:m.lo,out:m.hi},m.at,m===ending ? rules.ending : rules.opening);
    s.line = m.description || shot.title;
    s.mute ||= !!m.mute;
    s.basis = "Storyboard";
    s.beat = m.role;
    if (m.cues?.length && !s.mute) {
      s.cues = m.cues.filter(([a,b])=>a>=s.in-.03 && b<=s.out+.03);
      s.cueSource = s.source;
    }
    if (index(s) >= 0) chosen.push(s);
  }
  if (chosen.length < 3 || !chosen.some(s=>s.source===ending.source)) return;
  chosen.sort((a,b)=>index(a)-index(b));
  chosen.forEach((s,i)=>{ s.beat = !i ? "Hook" : i===chosen.length-1 ? "Ending" : moments[index(s)].role; });
  scenes.splice(0,scenes.length,...chosen);
}

// Use an existing description only when the selected moment actually
// covers the point reviewed in the notebook. A shared source is not enough.
function reviewedAction(lib, scene) {
  const matches = lib.films.flatMap(f => (f.board?.moments || []).filter(m =>
    m.source === scene.source && m.at >= scene.in && m.at <= scene.out &&
    m.lo <= scene.in + .05 && m.hi >= scene.out - .05 && m.description));
  return matches[0]?.description;
}

// Model text is an edit note. Only an authored title or timed speech can
// become words on the picture. The selected source range remains authoritative.
export function pitchFilm(lib, lead, reading, rules, ratio) {
  const scenes = [];
  for (const [i, part] of reading.shots.entries()) {
    const r = reading.rows[part.row - 1];
    const shot = lib.shots.get(r?.shot);
    if (!shot || ref(shot) !== r.source) continue;
    const point = r.start + (r.end - r.start) * ({ start:.09, middle:.5, end:.91 }[part.focus] ?? .5);
    const item = lead.film?.board.moments.find(m => m.shot === r.shot && m.lo <= point && m.hi >= point);
    const span = !i ? rules.opening : i === reading.shots.length-1 ? rules.ending : 4;
    const s = item?.fixed ? select(shot,item.lo,item.hi) : moment({...shot,in:r.start,out:r.end},point,span);
    if (duration(s)<.6 || scenes.some(t=>t.source===s.source && t.in<s.out && t.out>s.in)) continue;
    s.beat = !i ? "Hook" : i === reading.shots.length-1 ? "Ending" : part.role === "Turn" ? "Turn" : "Scene";
    s.line = item?.description || reviewedAction(lib,s) || part.action;
    s.label = shot.title;
    s.basis = "Picture suggestion";
    s.mute ||= !!item?.mute;
    if (item?.line && item.line.length <= duration(s)*rules.readingSpeed) s.title = item.line.replaceAll("*","");
    if (!s.mute) {
      const cues = item?.cues?.length ? item.cues : shot.localImport ?
        (shot.lines || []).map(([a,t,b]) => [a,b,t]) : [];
      const whole = cues.filter(([a,b]) => a>=s.in-.03 && b<=s.out+.03);
      if (whole.length && whole.length<=32) Object.assign(s,{cues:whole,cueSource:s.source});
    }
    scenes.push(s);
  }
  const linked = linkedBoard(lib,lead,reading.rows);
  if (linked?.board && !lead.film) complete(lib,linked.board,scenes,reading,rules);
  // The pitch can mention action that the actual cut leaves out. Give the
  // editor the two selected bookends, not an invented connection between them.
  const outline = [...new Set([scenes[0]?.line, scenes.at(-1)?.line])].filter(Boolean).join(" → ");
  return { title:linked?.title || reading.title || lead.title, type:"Footage", ratio, scenes, reading:reading.id,
    brief:[outline,reading.missing && "Look for · "+reading.missing].filter(Boolean).join("\n\n"),
    messages:lead.messages.map(m=>m.id), pool:[...new Set(reading.rows.map(s=>s.shot))], origin:linked?.id,
    draftSpeech:scenes.some(s=>s.cues?.length) };
}

export async function pitch(c, leads, rules, batch = false) {
  const session = c.producing = { current:0, total:Math.min(3,leads.length), ideas:[], errors:[], lib:c.lib };
  const draw = () => { if (c.view==="discover" && !c.results && c.producing===session) c.draw(); };
  try {
    if (batch) {
      const ready = c.archive ? new Set((await api("pictures?playable=1")).sources) : new Set();
      leads = prospects(c.lib, c.leads, ready);
      session.total = Math.min(3,leads.length);
      if (!leads.length) session.errors.push("No group has three playable moments. Open a lead and choose Read these shots.");
    }
    for (const lead of leads) {
      if (session.stopped || session.lib !== c.lib) break;
      session.current = session.ideas.length + 1;
      draw();
      try {
        const result = await api("direct",pitchInput(c.lib,lead));
        const portrait = lead.shots.filter(s=>s.frameInfo?.aspect < .74).length > lead.shots.length * .6;
        const draft = pitchFilm(c.lib,lead,result,rules,c.store.get("settings")?.ratio || (portrait ? "9:16" : c.settings.ratio));
        if (batch && draft.scenes.length < 3) {
          session.errors.push(lead.title+" · Fewer than three distinct shots.");
          continue;
        }
        if (!draft.scenes.length) throw new Error("No playable pictures in this selection.");
        session.ideas.push({result,draft,lead});
        if (session.ideas.length >= session.total) break;
      } catch (e) { session.errors.push(lead.title+" · "+e.message); }
    }
  } finally {
    if (session.ideas.length === 3) session.errors = [];
    session.done=true;
    draw();
  }
}

export async function findDialogue(c,button) {
  const lib = c.lib, query = c.leadQuery || "";
  button.disabled = true;
  try {
    const ready = c.archive ? new Set((await api("pictures?playable=1")).sources) : new Set();
    if (c.view!=="discover" || c.lib!==lib || !button.isConnected) return;
    const ideas = dialogue(lib,ready,c.settings.ratio,query);
    c.producing = {lib,ideas,query,dialogue:true,done:true,limit:3,errors:ideas.length ? [] :
      ["No timed exchanges found. Try fewer words or import a recording with subtitles."]};
    c.draw(true);
  } finally {
    button.disabled = false;
  }
}

export function pitches(c) {
  const state = c.producing;
  if (!state || state.lib !== c.lib) return "";
  const progress = state.done ? act("Dismiss", "clearPitches", "", "sm ghost") :
    `<span role="status">Reading pictures · ${state.current} of ${state.total}</span>` +
    (state.current < state.total ? act("Stop after this idea", "stopPitches", "", "sm ghost") : "");
  const drafts = state.ideas.slice(0,state.limit).map(({draft,result,lead},i) => `<article class="stack message">
    <h3>${esc(draft.title)}</h3>
    <div class="pitch-strip">${draft.scenes.map((s,j)=>`<button class="tile" data-act="playPitchShot" data-id="${i}-${j}" title="${esc(s.line)}" aria-label="Play shot ${j+1}">
      <div class="tile-picture">${thumb(shotAt(c.lib,s))}</div></button>`).join("")}</div>
    <p class="copy">${esc(result.dialogue ? draft.brief.replaceAll("\n\n"," … ") : draft.brief.split("\n\n")[0])}</p>
    <p class="meta">${draft.origin ? "Linked storyboard" : esc(lead.title)} · ${result.dialogue ? "Draft transcript" : draft.scenes.length+" shots · Local model draft"}</p>
    ${subjectPool(lead).length !== lead.shots.length ? '<p class="meta">Some clips may show a different subject. They’re still in the source list.</p>' : ""}
    <div class="cluster">${act("Play draft", "playPitch", i, "sm", "play")}${act("Edit a copy","editPitch",i,"sm primary")}
    ${act("Keep idea","notePitch",i,"sm")}</div>
    <section><h4>${result.dialogue ? "Play individual passages" : "Shot choices and gaps"}</h4>
    <div class="rail short">
    ${draft.scenes.map((s,j)=>row(shotAt(c.lib,s),"playPitchShot",i+"-"+j,false,s.line,s.beat,clock(s.in))).join("")}</div>
    ${result.missing ? `<p class="copy">${esc(result.missing)}</p>` : ""}
    ${result.books.length ? `<p class="meta">Notes consulted · ${esc(result.books.join(" · "))}</p>` : ""}</section></article>`).join("");
  const more = state.limit < state.ideas.length ? act("Show more","moreDialogue","","sm") : "";
  const heading = state.dialogue ? "Dialogue"+(state.query ? " · "+state.query : "")+" ("+state.ideas.length+")" : "Story ideas";
  return panel(heading,drafts + more + state.errors.map(t=>`<p class="copy">${esc(t)}</p>`).join(""),progress);
}
