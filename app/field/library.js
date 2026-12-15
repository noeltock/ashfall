import { exactFirst, queryTerms } from "../shared/query.js";

// A searchable moment retains its source identity even if a film trims it or uses it twice.
const lower = text => String(text || "").normalize("NFKC").toLowerCase();
const words = text => lower(text).match(/[\p{L}\p{N}]+/gu) || [];
const common = new Set("a an the is it in of her his we you their our its for from they them who with and or by on into at into one to that this he she there go goes get got then through under over near during around again now back here still later last next while but can as are after was were have been has out i my me show find us up when do see s t re ve ll m your yours all may some any these those so if many more than about often other most very much time few know take taking just also would could should done like every really same will how what where which did whom enough look".split(" "));
const stem = w => w.length > 4 ? w.replace(/ies$/, "y").replace(/(ing|ed|s)$/, "") : w;
const terms = text => new Set(words(text).filter(w => !common.has(w)).map(stem));
const fields = value => Array.isArray(value) ? value.map(fields).join(" ") :
  value && typeof value === "object" ? Object.keys(value).join(" ") : value || "";
export const dayOf = shot => shot.fieldDate || shot.manualDate || shot.recorded || shot.suggested || shot.date || "";
export const ref = shot => shot.source || shot.id;
export const duration = scene => scene?.shot ? Math.max(0, scene.out - scene.in) : 0;
export const length = scenes => scenes.reduce((total, s) => total + duration(s), 0);

export function select(shot, at, end) {
  const start = at ?? shot.in;
  return { shot: shot.id, source: ref(shot), mute: !!shot.music, in: start, out: end ?? shot.out, line: "", label: shot.title };
}

export function library(data, store) {
  const shots = new Map();
  const messages = new Map(data.messages.map(m => [m.id, m]));
  const notes = new Map(store.list("annotation").map(d => [d.shot, d]));
  const files = new Map();
  const attachmentCounts = new Map();
  const sources = new Map();
  for (const shot of data.shots) {
    if (!shot.file) continue;
    const key = lower(shot.file);
    if (!sources.has(key)) sources.set(key, new Set());
    sources.get(key).add(ref(shot));
  }
  for (const m of data.messages) {
    m.terms = terms([m.english, m.text, m.place].join(" "));
    if (m.file) {
      const name = lower(m.file);
      attachmentCounts.set(name, (attachmentCounts.get(name) || 0) + 1);
      files.set(name, files.has(name) ? null : m);
    }
  }
  const aliases = (store.get("settings")?.aliases || "").split("\n").map(terms).filter(g => g.size > 1);
  const counts = new Map();
  const days = new Map();
  const messageDays = new Map();
  function day(date) {
    if (!days.has(date)) days.set(date, { date, shots: [], messages: [], places: new Set() });
    return days.get(date);
  }
  for (const original of data.shots) {
    const anno = notes.get(original.id);
    const item = { ...original };
    if (Number.isFinite(item.posterAt) && item.posterAt >= item.in && item.posterAt < item.out)
      item.poster = frameAt(item, item.posterAt);
    if (anno) {
      item.title = anno.title || item.title;
      item.place = anno.place ?? item.place;
      item.description = anno.description ?? item.description;
      item.fieldDate = anno.date;
    }
    // An explicit attachment wins. Guess from a name only if both sides are unique.
    const name = lower(item.file);
    const msg = messages.get(item.message) || (sources.get(name)?.size === 1 ? files.get(name) : null);
    if (!item.message || original.dateBasis) item.recorded = original.date;
    item.dayEvidence = [...(original.dateEvidence || [])];
    item.dayAmbiguous = !!original.dateAmbiguous;
    if (anno?.date) item.dayEvidence.unshift("Corrected filming day · " + anno.date);
    const ambiguousAttachment = !item.message && name &&
      ((sources.get(name)?.size || 0) > 1 || (attachmentCounts.get(name) || 0) > 1);
    if (ambiguousAttachment) {
      item.dayAmbiguous = true;
      item.dayEvidence.push("Repeated attachment filename · no automatic chat link");
    }
    if (msg) {
      item.message = msg.id;
      item.posted = msg.date;
      item.postedAt = msg.posted || msg.date;
      if (!item.date) item.date = msg.date;
      if (!item.place) item.place = msg.place;
      item.suggested = msg.suggested;
      item.reason = msg.reason;
      if (msg.suggested) item.dayEvidence.push((msg.reason || "Caption filming day") + " · " + msg.suggested);
      if (msg.date) item.dayEvidence.push("Posted · " + msg.date);
      if (item.recorded && msg.suggested && item.recorded !== msg.suggested) {
        item.dayAmbiguous = true;
        item.dayEvidence.push("Camera and caption dates disagree · filming day retained");
      }
    }
    item.dayEvidence = [...new Set(item.dayEvidence)];
    const visual = [item.title, item.line, item.description, item.place, fields(item.tags), item.storyTitle].join(" ");
    const transcript = (item.lines || []).map(l => l[1]).join(" ");
    item.text = lower([visual, item.file, dayOf(item), item.date, transcript, msg?.text, msg?.english].join("\n"));
    // Chat descriptions often describe a whole story, even when only one
    // picture is attached. Keep them searchable without treating them as shot notes.
    item.visual = terms(item.kind === "Chat" && !anno ? "" : [item.title, item.description].join(" "));
    item.terms = terms(item.text);
    for (const w of item.terms) counts.set(w, (counts.get(w) || 0) + 1);
    const group = day(dayOf(item));
    if (item.message) {
      if (!messageDays.has(item.message)) messageDays.set(item.message, new Set());
      messageDays.get(item.message).add(dayOf(item));
    }
    group.shots.push(item);
    if (item.place) group.places.add(item.place);
    shots.set(item.id, item);
  }
  for (const m of data.messages) {
    // A late upload is available beside its matched footage and on its posting day.
    const dates = new Set([m.suggested || m.date, m.date]);
    for (const date of messageDays.get(m.id) || []) dates.add(date);
    for (const date of dates) {
      const group = day(date);
      group.messages.push(m);
      if (m.place) group.places.add(m.place);
    }
  }
  for (const item of store.list("log")) day(item.date);
  const all = [...shots.values()].sort((a, b) => dayOf(b).localeCompare(dayOf(a)));
  function search(query, kind = "") {
    const q = lower(query);
    const tests = queryTerms(q);
    const found = all.filter(s => (!kind || s.kind === kind) && tests.every(matches => matches(s.text)));
    return exactFirst(found, q, s => s.text);
  }

  // Rare visual terms outrank incidental dialogue. Give small boosts to hand selections and
  // previous scenes' dates. Return actual ranges for transcript hits, never invented footage.
  function suggestions(text, scenes = [], picks = []) {
    const wanted = terms(text);
    const direct = new Set(wanted);
    for (const group of aliases) {
      if ([...group].some(w => direct.has(w))) for (const w of group) wanted.add(w);
    }
    const selected = new Set(picks.map(s => s.shot));
    const used = new Set(scenes.map(s => s.shot));
    const context = scenes.map(s => shots.get(s.shot)).filter(Boolean);
    const dates = new Set(context.map(dayOf).filter(Boolean));
    const stories = new Set(context.map(s => s.story).filter(Boolean));
    const sources = new Set(context.map(ref));
    const matches = [];
    for (const s of all) {
      const hits = [...wanted].filter(w => s.terms.has(w));
      if (!hits.length && !selected.has(s.id)) continue;
      const pictureHits = hits.filter(w => s.visual.has(w));
      const continuity = sources.has(ref(s)) ? 6 : stories.has(s.story) ? 2 : 0;
      const score = hits.reduce((n, w) =>
        n + Math.log(1 + all.length / counts.get(w)) * (s.visual.has(w) ? 3 : 1) * (direct.has(w) ? 1 : 0.65), 0)
        + (pictureHits.length ? continuity : 0) + (selected.has(s.id) ? 3 : 0) + (dates.has(dayOf(s)) ? 1 : 0)
        + (s.kind === "Highlight" ? 1 : 0) + (s.rating || 0) / 5 - (used.has(s.id) ? 2 : 0);
      matches.push({ shot: s, hits, score, continuity, pictureHits });
    }
    return matches.sort((a, b) => b.score - a.score);
  }
  return { ...data, all, shots, messages, days, notes, search, suggestions };
}

// Let editors return to a changed source instead of silently swapping a saved picture.
export function resolve(lib, scene) {
  const item = lib.shots.get(scene?.shot);
  return item && (!scene.source || scene.source === ref(item)) ? item : null;
}

export function bestRange(shot, text, seconds = 5) {
  if (shot.kind === "Highlight" || (shot.kind === "Story" && shot.out - shot.in <= 30))
    return select(shot);
  const wanted = terms(text);
  const matches = (shot.lines || []).map(line => ({
    line, count: [...terms(line[1])].filter(w => wanted.has(w)).length,
  })).sort((a, b) => b.count - a.count);
  const match = matches[0]?.count ? matches[0].line : null;
  if (!match && shot.cuts?.length) {
    const edges = [shot.in, ...shot.cuts.filter(t => t > shot.in && t < shot.out), shot.out];
    let first = 0;
    for (let i = 1; i < edges.length; i++) {
      if (edges[i] - edges[i-1] > edges[first+1] - edges[first]) first = i - 1;
      if (edges[i] - edges[i-1] >= seconds) { first = i - 1; break; }
    }
    return select(shot, edges[first], Math.min(edges[first+1], edges[first] + seconds));
  }
  const start = match ? Math.max(shot.in, Math.min(match[0] - 0.35, shot.out - 1)) : shot.in;
  return select(shot, start, Math.min(shot.out, Math.max(start + seconds, match?.[2] || 0)));
}

// Suggest pictures in script order, reserving each range once. Existing choices win.
export function pictureDraft(lib, scenes, picks, seconds) {
  const used = scenes.filter(s => s.shot);
  const result = [];
  for (const [i, s] of scenes.entries()) {
    if (s.shot || !s.line.trim()) continue;
    const hits = lib.suggestions(s.line, used, picks);
    const count = terms(s.line).size;
    for (const hit of hits) {
      if (!hit.hits.length || hit.score < 2 || hit.shot.kind === "Audio") continue;
      // A shared tag, a date or one weak word can help a manual search. Alone they
      // aren't enough to choose a picture for a new line of the script.
      const spoken = hit.shot.lines?.some(line => {
        const words = terms(line[1]);
        return hit.hits.filter(w => words.has(w)).length >= Math.min(2, count);
      });
      if (!hit.pictureHits.length && !spoken) continue;
      if (count > 1 && hit.hits.length < 2 && !hit.continuity) continue;
      if (count > 3 && hit.hits.length < 2) continue;
      const item = hit.shot;
      const pick = picks.find(t => t.shot === item.id && resolve(lib, t));
      const range = pick || bestRange(item, s.line, seconds);
      if (used.some(t => (t.source || t.shot) === ref(item) && t.in < range.out && range.in < t.out)) continue;
      const scene = { ...range, line: s.line, mute: item.kind === "Story" || !!item.music };
      result.push({ i, scene });
      used.push(scene);
      break;
    }
  }
  return result;
}

export function relatedMaterial(lib, text, shot, limit = 4) {
  const query = terms(text);
  const here = dayOf(shot || {});
  const location = lower(shot?.place);
  const matches = [];
  for (const m of lib.messages.values()) {
    const body = m.english || m.text;
    if (!body) continue;
    const labels = [];
    const when = m.suggested || m.date;
    const sameDay = here && here === when;
    const samePlace = location && (lower(m.place) === location || lower(body).includes(location));
    const nearby = m.id === shot?.message || m.id === lib.messages.get(shot?.message)?.context;
    const matching = [...query].filter(w => m.terms.has(w)).length;
    if (nearby) labels.push("Shared with this footage");
    else if (sameDay) labels.push("Same day");
    if (samePlace) labels.push("Same place");
    // The field day already holds the full conversation. During writing, a
    // shared date alone is too weak to interrupt the editor with logistics.
    if (!nearby && !samePlace && (!matching || (!sameDay && matching < Math.min(2, query.size)))) continue;
    matches.push({ m, body, labels, score: 8 * nearby + 2 * Number(!!sameDay) + 2 * Number(!!samePlace) + matching });
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function frameAt(shot, at) {
  if (shot.kind === "Photo") return shot.poster;
  return "/api/field/frame?" + new URLSearchParams({ id: shot.id, at: +at.toFixed(4) });
}

// A file's poster can show the wrong scene when a film reuses the file.
export function shotAt(lib, scene, at) {
  const shot = resolve(lib, scene);
  if (!shot || shot.kind === "Audio" || shot.kind === "Photo") return shot;
  if (at == null && Number.isFinite(shot.posterAt) && shot.posterAt >= scene.in && shot.posterAt < scene.out)
    return shot;
  const t = at ?? scene.in + duration(scene) * .4;
  const poster = shot.rec ? shot.stillAt?.(t) || shot.poster : frameAt(shot, t);
  return { ...shot, poster, posterY: undefined };
}
