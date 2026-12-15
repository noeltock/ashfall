// A lead is a possible connection. It never changes the date or description of a source.
import { dayOf, ref } from "./library.js";

const copy = m => (m.english || m.text || "").trim();
const lower = s => s.normalize("NFKC").toLowerCase();
const tokens = s => lower(s).match(/[\p{L}\p{N}]+/gu) || [];
const unique = rows => [...new Map(rows.map(s => [ref(s), s])).values()];
const stamp = m => Date.parse(m.posted);
const weak = new Set(("she his her but him and the all you not any our who one can has was its how for are did " +
  "already hello will dogs dog house home animal new best old friends family people this that these those from with " +
  "right now when after here there then they them their what where why today yesterday please thanks photos video " +
  "videos story about content also could name just some other first would during more need team").split(" "));

function subjects(text) {
  const counts = new Map();
  const names = new Set();
  const words = text.match(/\p{L}+/gu) || [];
  for (const word of words) {
    if (word.length < 3 || weak.has(lower(word)) || !/^\p{Lu}/u.test(word)) continue;
    const key = lower(word);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  for (const [key, n] of counts) if (n >= 2) names.add(key);
  const match = text.match(/(?:\bname is |\bnamed |\bcalled |^)(\p{L}{3,})(?=[.!,:]|['’]s story|\s+(?:was|went|in |has )|$)/iu);
  if (match && !weak.has(lower(match[1]))) names.add(lower(match[1]));
  return names;
}

function batches(messages, attached) {
  const latest = new Map(), groups = [];
  for (const m of [...messages].sort((a, b) => stamp(a) - stamp(b))) {
    if (!Number.isFinite(stamp(m))) continue;
    const sender = JSON.stringify([m.chat, m.from]);
    const shots = attached.get(m.id) || [];
    const text = copy(m);
    if (!text && !shots.length) continue;
    let group = latest.get(sender);
    const names = subjects(text);
    const gap = stamp(m) - (group?.end || 0);
    // A new caption can start another story even inside a rapid sequence of uploads.
    const change = group?.shots.length && text.length >= 35 && group.caption &&
      ![...group.names].some(k => tokens(text).includes(k)) &&
      (gap > 65000 || (!shots.length && text.length > 55 && gap > 12000));
    if (!group || gap > 240000 || change || (!m.from && gap > 30000)) {
      group = { chat: m.chat, messages: [], shots: [], names: new Set() };
      latest.set(sender, group);
      groups.push(group);
    }
    group.end = stamp(m);
    group.shots.push(...shots);
    if (!text) continue;
    group.messages.push(m);
    for (const name of names) group.names.add(name);
    if (text.length >= 24) group.caption = true;
  }
  return groups.filter(g => g.shots.length && g.messages.length);
}

function headline(messages) {
  const weight = m => Math.min(130, copy(m).length) + (m.file ? 0 : 35) +
    (subjects(copy(m)).size ? 65 : 0) - (/https?:|^@|#\p{L}/u.test(copy(m)) ? 120 : 0);
  const best = [...messages].sort((a, b) => weight(b) - weight(a))[0];
  const clean = copy(best).replace(/@\S+|https?:\/\/\S+/g, "").trim();
  const line = clean.split("\n").map(s => s.trim()).find(s => s.length > 3) || clean || "Field footage";
  const first = line.split(/(?<=[.!?])\s/)[0];
  const title = first.length < 15 ? line.split(/(?<=[.!?])\s/).slice(0, 2).join(" ") : first;
  return title.length <= 110 ? title : title.slice(0, 107).replace(/\s+\S*$/, "") + "…";
}

export function leads(lib, logs = []) {
  const attached = new Map(), days = new Map(), locations = new Map();
  const add = (map, k, shot) => {
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(shot);
  };
  const raw = lib.all.filter(s => !s.story && !["Audio", "Graphic", "Interview"].includes(s.kind));
  for (const shot of raw) {
    if (shot.message) add(attached, shot.message, shot);
    if (dayOf(shot)) add(days, dayOf(shot), shot);
    if (shot.place) add(locations, lower(shot.place.trim()), shot);
  }
  const groups = batches(lib.messages.values(), attached);
  const list = [], covered = new Set();
  const put = (title, reason, shots, messages = [], priority = 0) => {
    shots = unique(shots);
    const key = shots.map(ref).sort().join("\n");
    if (!shots.length || covered.has(key)) return;
    covered.add(key);
    const dates = [...new Set(shots.map(dayOf).filter(Boolean))].sort();
    list.push({ title, reason, shots, messages, dates, priority });
  };
  for (const g of groups) {
    for (const name of g.names) {
      const parts = groups.filter(h => h.chat === g.chat && h.names.has(name));
      if (parts.length < 2 || parts.length > 4 || parts[0] !== g) continue;
      const matching = parts.flatMap(x => x.messages).filter(m => tokens(copy(m)).includes(name));
      put(headline(matching), `“${name}” appears in ${parts.length} groups of messages`,
        parts.flatMap(x => x.shots), matching, 4);
    }
    const direct = g.shots.length === 1 && g.messages.some(m => m.id === g.shots[0].message);
    const caption = direct && g.messages.find(m => m.id === g.shots[0].message);
    put(headline(direct ? [caption] : g.messages), direct ? "Caption on the recording" : "Posted together in the same conversation",
      g.shots, g.messages, g.names.size ? 3 : 2);
  }
  for (const [date, shots] of days) {
    const log = logs.find(d => d.date === date);
    if (unique(shots).length < 2 && !log?.brief) continue;
    const places = [...new Set(shots.map(s => s.place).filter(Boolean))];
    put(log?.title || log?.brief?.slice(0, 70) || places.slice(0, 2).join(" · ") || date,
      log ? "From your field notes" : "Footage from the same day", shots,
      lib.days.get(date)?.messages.filter(m => copy(m)).slice(0, 8), log ? 5 : 0);
  }
  for (const shots of locations.values()) {
    const dates = new Set(shots.map(dayOf).filter(Boolean));
    if (dates.size > 1) put(shots[0].place, `Return visits across ${dates.size} days`, shots, [], 1);
  }
  // Uploads can arrive without EXIF, a transcript or a chat export.
  const loose = raw.filter(s => s.localImport && !dayOf(s) && !s.message);
  if (loose.length) put("Undated recordings", "Imported without a field date", loose);
  const grouped = new Set(list.flatMap(l=>l.shots.map(ref)));
  for (const shot of raw) {
    if (!grouped.has(ref(shot)) && shot.localImport && shot.lines?.length)
      put(shot.title || shot.file, "Recording with timed speech", [shot]);
  }
  for (const lead of list) {
    if (/^(?:sorry\b|thanks?\b|hello\b|good morning\b|@|i wrote\b|please send\b|can you\b)/i.test(lead.title))
      lead.priority -= 5;
  }
  return list.sort((a, b) => b.priority - a.priority || (b.dates.at(-1) || "").localeCompare(a.dates.at(-1) || ""));
}

const searchable = new WeakMap();
function shotTerms(shot) {
  if (!searchable.has(shot)) searchable.set(shot,new Set(tokens(shot.text || "")));
  return searchable.get(shot);
}

export function matchingLeads(items, query) {
  const words = tokens(query);
  if (!words.length) return items;
  return items.filter(item => {
    const terms = new Set(tokens([item.title, item.film?.brief, ...item.messages.map(copy), ...item.dates,
      ...item.shots.map(s => s.place)].join(" ")));
    return words.every(word => [...terms].some(t => t.startsWith(word)) ||
      item.shots.some(s=>shotTerms(s).has(word)));
  });
}
