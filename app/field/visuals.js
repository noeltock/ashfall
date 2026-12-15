import { duration, ref } from "./library.js";
import { cutaway } from "./speech.js";
import { editedSource, moment } from "./assembly.js";
import { api } from "./workspace.js";

const ask = /\b(?:please give|donate|subscribe|contribute|visit us|asking you|click|sign up|join us|support us)\b|https?:|www\./i;
const self = /\b(?:my name is|I'm [A-Z]\p{Ll}+|I started)\b/u;

// Translate abstract narration into things a camera can see. The first matching
// creator cue wins. Everything else can still use the actual words on the page.
const cues = [
  [/\b(?:generators?)\b/i, "portable power generator, motor and fuel tank"],
  [/\b(?:chains?|chained|tied)\b.*\b(?:snow|winter|ice)\b/i, "animal outside in deep white snow by a kennel in winter"],
  [/\b(?:on a chain|chained|their chains?|tied (?:up|to))\b/i, "animal tethered by a chain outdoors at a house"],
  [/\b(?:fed|feeding)\b/i, "eating from a bowl of food outside"],
  [/\b(?:stays? warm|keep\w* warm|heating|heated|warmth|warm and)\b/i, "resting indoors in a warm bed, blankets"],
  [/\b(?:fuel|diesel)\b/i, "portable power generator, motor and fuel tank"],
  [/\b(?:blackout|power (?:is |was )?(?:out|went out|goes|cuts?|failed)|no electricity)\b/i, "power outage at night, dark building lit by flashlight"],
  [/\b(?:operating|surgery|surgeon)\b/i, "surgery under a lamp, hands treating a patient on a table"],
  [/\b(?:medical|clinic|doctor|hospital|vet|treatment|treated)\b/i, "medical examination, hands giving care at a clinic"],
  [/\b(?:food|supplies|rations|flour|rice)\b/i, "bags of food and supplies being unloaded from a truck"],
  [/\b(?:adopted|rehomed|new family|reunited)\b/i, "a person holding a pet, being welcomed by family in a living room"],
  [/\b(?:shelter|kennels?)\b/i, "a row of enclosures at a shelter"],
  [/\b(?:left|leave|stayed) behind\b/i, "waiting alone outside a deserted house"],
  [/\b(?:volunteer|volunteered|volunteers|team)\b/i, "volunteers working together on location"],
  [/\b(?:villages?|towns?|places like|cities)\b/i, "wide view along the street, houses and buildings"],
  [/\b(?:snow|winter|freezing|cold)\b/i, "outdoors in deep snow on a cold winter day"],
  [/\b(?:flood|flooded|flooding)\b/i, "water covering roads and houses"],
  [/\b(?:finding|found|trapped)\b/i, "searching on the ground among debris"],
  [/\b(?:journey|travelling|travelled|trip)\b/i, "road ahead through a vehicle window"],
];

function cue(text, subject, overrides, end) {
  const custom = overrides.find(([term]) => text.toLowerCase().includes(term.toLowerCase()));
  if (custom) return custom[1];
  if (end) return "a heartwarming portrait of " + subject + " outdoors looking up at the camera with a person, natural light";
  const literal = text.replace(/[$€£][\d,.]+/g, "").replace(/\b\d+(?:,\d+)*\b/g, "").replace(/\s+/g, " ").trim();
  const hint = cues.find(([pattern]) => pattern.test(text))?.[1];
  if (hint) return (/\b(?:food|power|generators?|fuel|diesel|village|town|city|places like)\b/i.test(text) ? "" : subject + ", ") + hint;
  if (self.test(text) || literal.length < 10) return subject + ", candid portrait on location";
  return literal;
}

export function scriptLines(film, custom = "") {
  const script = film.scenes.map(s => s.line || "").join(" ");
  const subject = script.match(/\b(?:dogs?|puppies|cats?|kittens?|horses?|families|children|farmers|patients|volunteers)\b/i)?.[0] || "people";
  const overrides = custom.split("\n").map(s => s.split("=").map(t => t.trim())).filter(([term, prompt]) => term && prompt);
  const closing = film.scenes.findIndex((s, i) => i >= film.scenes.length / 2 && ask.test(s.line));
  const hold = closing < 0 ? 0 : Math.min(24, film.scenes.slice(closing).reduce((n, s) => n + duration(s), 0));
  const lines = film.scenes.flatMap((s, i) => {
    const text = s.line?.trim();
    const over = film.speaker && s.shot === film.speaker && !s.voice && !s.mute;
    if (!text || s.locked || (s.shot && !over)) return [];
    const end = !!over && closing >= 0 && i >= closing;
    if (over && !film.voiceover && (duration(s) < 1.65 || end || ask.test(text) || self.test(text))) return [];
    const prompt = cue(text, subject, overrides, end).slice(0, 480);
    return prompt ? [{ i, over, prompt, end, hold: end ? hold : 0 }] : [];
  });
  // Short clauses belong to their sentence. Keep the voice segments separate
  // for subtitle timing, but search for one picture that can cover both.
  for (let j=0; j<lines.length-1; j++) {
    const a=lines[j], b=lines[j+1];
    if (!a.over || !b.over || a.end || b.end || b.i!==a.i+1) continue;
    const prev=film.scenes[a.i], next=film.scenes[b.i];
    const sentence = !/[.!?]$/.test(prev.line.trim());
    const continuation = /^(?:on |in |at |with |more than |and |or |from )/i.test(next.line.trim());
    const small = duration(prev)<1.65 || duration(next)<1.65;
    if ((!small && !(sentence && continuation && (a.prompt===b.prompt || duration(prev)<2))) ||
        duration(prev)+duration(next)>7.5 || (!self.test(prev.line) && !sentence)) continue;
    if (overrides.some(([word])=>[prev,next].some(s=>s.line.toLowerCase().includes(word.toLowerCase())))) continue;
    const phrase = prev.line+" "+next.line;
    const prompt = self.test(prev.line) && /^(?:I'm |I am |my name is )/i.test(prev.line) ?
      "volunteers and animals working together outdoors on a rescue" : cue(phrase,subject,overrides,false);
    a.prompt=b.prompt=prompt.slice(0,480);
    a.phrase=b.phrase=phrase;
    a.hold=b.hold=duration(prev)+duration(next);
    a.pair=b.pair=a.i+1;
    j++;
  }
  return lines;
}

function alternatives(lib, film, entry, hits, used, span) {
  const here = film.scenes[entry.i];
  const options = [];
  for (const hit of hits) {
    const shot = lib.shots.get(hit.id);
    if (!shot || ref(shot) !== hit.source || hit.source === here.source || hit.score < .215) continue;
    const range = moment(shot, hit.at, span);
    if (duration(range) < (entry.over ? span - .001 : Math.min(span, 1))) continue;
    const same = used.filter(t => t.source === hit.source);
    if (same.some(t => t.in < range.out + .4 && range.in < t.out + .4)) continue;
    const score = hit.score - .012 * same.length - (shot.music ? .012 : 0) - (editedSource(shot) ? .055 : 0);
    options.push({ shot, hit, range, score });
  }
  return options.sort((a, b) => b.score - a.score);
}

export function pictureChoices(lib, film, lines, groups, seconds = 5) {
  const used = film.scenes.filter(s => s.shot);
  const result = [];
  let hold, link;
  for (const [index, entry] of lines.entries()) {
    const { i, over, end } = entry;
    const here = film.scenes[i];
    const span = over ? duration(here) : seconds;
    // A closing ask works better on one uninterrupted image. Keep the underlying
    // word timings and captions separate even when the same shot spans several lines.
    const key = end ? "closing" : entry.pair;
    if (link!==key) hold=null;
    link=key;
    if (entry.pair && lines[index+1]?.pair===entry.pair) {
      const total = span+duration(film.scenes[i+1]);
      const candidates = alternatives(lib,film,entry,groups[index],used,total);
      if (candidates.length) hold=candidates;
    }
    if (end && !hold) {
      const rest = lines.slice(index);
      const total = rest.reduce((n, t) => n + duration(film.scenes[t.i]), 0);
      if (total <= 24 && rest.every((t, j) => t.end && t.i === i + j)) {
        const candidates = alternatives(lib, film, entry, groups[index], used, total);
        if (candidates.length) hold = candidates;
      }
    }
    const options = hold || alternatives(lib, film, entry, groups[index], used, span);
    const sources = new Set();
    const choices = [];
    for (const choice of options) {
      const { shot, hit, range } = choice;
      if (sources.has(hit.source)) continue;
      const scene = over ? cutaway(here, range, shot) : { ...here, ...range, line: here.line };
      if (!scene) continue;
      sources.add(hit.source);
      choices.push({ i, scene, poster: hit.poster, at: hit.at, score: choice.score,
        reason: editedSource(shot) ? "May contain an earlier edit" : hold ? (end ? "Continuous closing shot" : "Across two phrases") : hit.reason || "Picture match" });
      if (hold) choice.range = { ...range, in: scene.out };
      if (choices.length >= 4) break;
    }
    if (!choices.length) continue;
    result.push({ ...choices[0], choices, linked: hold ? link : null });
    used.push(choices[0].scene);
  }
  return result;
}

// Descriptions can distinguish a specific action or place from a similar-looking
// picture. Never use the current talk's own board as an independent match.
const generic = new Set("dog dogs cat cats people person man woman day time thing hand eye face close view team year family".split(" "));

export function withNotes(lib, doc, entry, frames, eligible) {
  if (entry.end) return frames;
  const here = doc.scenes[entry.i];
  const current = lib.shots.get(doc.speaker)?.story;
  const text = entry.phrase || here.line;
  const hits = lib.suggestions(text + " " + entry.prompt);
  const combined = frames.map(h => ({ ...h }));
  // A self-introduction calls for a picture tied to the actual name.
  // A caption about the location alone can otherwise outrank the speaker.
  const intro = text.match(/\b(?:[Mm]y name is|I['’]m|I am)\s+(\p{Lu}\p{Ll}{2,})\b/u)?.[1]?.toLowerCase();
  const counted = new Set();
  for (const { shot, pictureHits } of hits) {
    const source = ref(shot);
    if (!eligible.has(source) || counted.has(source) || (current && shot.story === current)) continue;
    const words = pictureHits.filter(w => w.length > 2 && !generic.has(w) && !/^\d+$/.test(w));
    if (!words.length) continue;
    const len = entry.hold || (entry.over ? duration(here) : 1);
    if (shot.out - shot.in < len - .001) continue;
    const description = [shot.title, shot.description].join(" ");
    if (intro && description.toLowerCase().match(/[\p{L}]+/gu)?.includes(intro) &&
        /\b(?:portrait|selfie|camera|close[ -]?up|interview)\b/i.test(description)) {
      combined.push({ id: shot.id, source, at: (shot.in + shot.out) / 2,
        score: /\bselfie\b/i.test(description) ? .48 : .46, poster: shot.poster, reason: "Name and portrait in shot notes" });
      counted.add(source);
      continue;
    }
    const match = combined.find(h => h.source === source && h.at >= shot.in && h.at < shot.out);
    const evidence = Math.min(3, words.length);
    if (match) {
      match.score += .013 + .009 * evidence;
      match.reason = "Picture and shot notes";
    } else {
      if (evidence < 2 && words[0].length < 6) continue;
      const at = (shot.in + shot.out) / 2;
      combined.push({ id: shot.id, source, at, score: .24 + .022 * evidence, poster: shot.poster,
        reason: "Shot notes" });
    }
    counted.add(source);
    if (counted.size >= 16) break;
  }
  return combined.sort((a, b) => b.score - a.score);
}

export async function visualSuggestions(c, doc) {
  const lines = scriptLines(doc, c.settings.cues);
  const scope = doc.readyOnly ? (await api("pictures?playable=1")).sources : c.pictures.sources;
  const eligible = new Set(scope);
  const queries = [...new Set(lines.map(s => s.prompt))];
  const groups = new Map();
  for (let i = 0; i < queries.length; i += 32) {
    const batch = queries.slice(i, i + 32);
    const holds = batch.map(q => Math.max(...lines.filter(t => t.prompt===q).map(t=>t.hold)));
    const result = await api("find", { queries: batch, holds, scope });
    batch.forEach((q, j) => groups.set(q, result.groups[j]));
  }
  const ranked = lines.map(s => withNotes(c.lib, doc, s, groups.get(s.prompt), eligible));
  return pictureChoices(c.lib, doc, lines, ranked, c.settings.shotLength);
}
