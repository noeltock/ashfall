import { duration, ref, select } from "./library.js";
import { cutaway } from "./speech.js";
import { reading } from "./motion.js";
import { moment } from "./assembly.js";

const normalize = t => t.normalize("NFKC").toLowerCase().replace(/[’']/g, "").match(/[\p{L}\p{N}]+/gu) || [];
const round = t => Math.round(t * 30) / 30;

// Only actual word or subtitle boundaries are eligible. Match in script order,
// allowing a phrase to disappear instead of shifting every later picture by one.
export function align(units, markers) {
  const tokens = units.map(u => normalize(u[2]));
  const positions = new Map();
  tokens.forEach((row, i) => {
    for (const word of new Set(row)) {
      if (!positions.has(word)) positions.set(word, []);
      positions.get(word).push(i);
    }
  });
  let paths = [{ last: -1, matches: [], score: 0 }];
  for (const marker of markers) {
    const words = normalize(marker.says || "").slice(0, 12);
    if (!words.length) continue;
    const starts = new Set([...(positions.get(words[0]) || []), ...(positions.get(words[1]) || [])]);
    const next = [...paths];
    for (const start of starts) {
      const text = tokens.slice(start, start + words.length + 1).flat();
      const exact = words.every((w, j) => w === text[j]);
      let n = 0, j = 0;
      for (const w of words) {
        const k = text.slice(j,j+3).indexOf(w);
        if (k >= 0) { n++; j += k + 1; }
      }
      if (!exact && (n < 3 || n < .7 * words.length)) continue;
      const prev = paths.find(p => p.last < start);
      if (!prev) continue;
      const score = prev.score + (exact ? 2 : .55) + n / words.length;
      next.push({ score, last: start, matches: [...prev.matches, { marker, start, exact }] });
    }
    // Retain a path only if it improves on all earlier finishing paths.
    let high = -1;
    paths = next.sort((a,b) => a.last - b.last || b.score - a.score)
      .filter(p => p.score > high && (high = p.score) >= 0).reverse();
  }
  return paths[0].matches;
}

function lines(words) {
  const result = [];
  let start = 0;
  for (let i = 0; i < words.length; i++) {
    const [a,b,text] = words[i];
    const line = words.slice(start, i+1).map(w => w[2]).join(" ");
    if (i+1 < words.length && (b - words[start][0] < 1.25 ||
        (line.length < 44 && !/[.!?,]$/.test(text) && b - words[start][0] < 3.2))) continue;
    const end = Math.min(words[i+1]?.[0] ?? b + .15, b + .2);
    result.push([words[start][0], end, line]);
    start = i+1;
  }
  return result;
}

export function recording(shot) {
  const units = shot.words?.length ? shot.words :
    (shot.lines || []).map(([a, text, b], i, list) => [a, b ?? list[i+1]?.[0] ?? shot.out, text]);
  return units.filter(([a,b,t]) => a >= shot.in && a < shot.out && b > a && t?.trim());
}

export function editMarkers(doc) {
  return doc.scenes.filter(s => s.line?.trim()).map((s, order) => ({
    order, says: s.line, shot: s.shot !== doc.speaker ? s.shot : null, source: s.source || s.shot,
    lo: s.in, hi: s.out, at: s.in + duration(s) * .4, face: !s.voice, previous: s,
  }));
}

function fillPicture(lib, base, marker) {
  const shot = lib.shots.get(marker.shot);
  if (!shot || marker.source !== ref(shot)) return base;
  const len = duration(base);
  let range = moment({ ...shot, in: marker.lo, out: marker.hi }, marker.at, len);
  // With a new take the hold can grow, but a slip must respect real source edges.
  if (duration(range) < len - .001 && marker.previous)
    range = moment({ ...shot, in: 0, out: shot.duration }, marker.at, len);
  if (duration(range) < len - .001) return base;
  // During a blackout even a single lit window can make the scene legible.
  // Keep the same authored passage, looking only within its cut boundaries.
  if (!marker.previous && reading(shot, range.in, range.out)?.flat > .7) {
    const { motion, step } = shot.frameInfo;
    const edges = (shot.cuts || []).filter(t => t > marker.lo && t < marker.hi);
    const left = Math.max(marker.lo, marker.at - 7, ...edges.filter(t => t <= marker.at));
    const right = Math.min(marker.hi, marker.at + 7, ...edges.filter(t => t > marker.at));
    let best = -Infinity;
    for (let t = left; t <= right - len; t += step) {
      const sample = motion.slice(Math.floor(t / step), Math.ceil((t + len) / step));
      if (!sample.length) continue;
      const score = sample.reduce((n,[l,d]) => n + Math.min(l,20) + 2*d, 0) / sample.length -
        Math.abs(t - marker.at) * .15;
      if (score > best) { best = score; range.in = t; }
    }
  }
  const result = cutaway(base, range, shot);
  if (!result) return base;
  if (marker.previous) Object.assign(result, { fit: marker.previous.fit || "fit", crop: marker.previous.crop ?? .5 });
  return { ...result, basis: marker.previous ? "Earlier picture" : "Storyboard" };
}

export function narrate(lib, shot, markers, { voiceover = false, closing = {}, captions = true } = {}) {
  const units = recording(shot);
  if (!units.length) throw new Error("Choose a recording with timed speech.");
  const matches = align(units, markers);
  if (markers.length && !matches.length) throw new Error("No spoken phrases matched. Start from the new recording to choose different pictures.");
  const start = Math.max(shot.in, round(units[0][0] - .14));
  const end = Math.min(shot.out, round(units.at(-1)[1] + .22));
  const positions = new Map(matches.map(m => [m.start, m]));
  if (!positions.has(0)) positions.set(0, { start: 0, marker: {} });
  const final = closing.clip && lib.all.find(s => ref(s) === closing.clip && s.in <= closing.at && s.out > closing.at);
  // Keep the appeal in the voice. A specified closing image can carry the
  // final line even if the rest of the take is a piece to camera.
  if (final) {
    const boundary = units.findIndex(([a], k) => k > 0 && a >= end - 8 && a <= end - 4 &&
      /[.!?,]$/.test(units[k-1][2]));
    const i = boundary < 0 ? units.findIndex(([a]) => a >= end - 6.5) : boundary;
    if (i > 0 && end - units[i][0] > 2) {
      positions.set(i, { start: i, exact: true, marker: { shot: final.id, source: ref(final),
        at: closing.at, lo: 0, hi: final.duration, closing: true } });
    }
  }
  const points = [...positions.values()].sort((a,b) => a.start - b.start);
  const scenes = [];
  for (const [index, { start: a, marker, exact }] of points.entries()) {
    const z = points[index+1]?.start ?? units.length;
    let i = a;
    while (i < z) {
      const from = i === 0 ? start : round(units[i][0]);
      const limit = z === units.length ? end : round(units[z][0]);
      let j = z;
      // If an authored picture is shorter than the new sentence, keep it
      // for a whole clause and leave the rest open to another suggestion.
      const capacity = marker.shot && !marker.previous ? marker.hi - marker.lo : Infinity;
      const span = Math.min(capacity, !marker.shot && voiceover ? 6.5 : 9);
      if (limit - from > span + .001 && !marker.closing) {
        const split = units.findLastIndex(([t], k) => k > i && k < z && round(t) <= from + span &&
          limit - round(t) >= 1.2 && round(t) - from >= 1.1);
        if (split > i) {
          const phrase = units.findLastIndex(([t], k) => k > i && k <= split &&
            round(t) - from >= 1.6 && /[,;.!?]$/.test(units[k-1][2]));
          j = phrase > i ? phrase : split;
        }
      }
      const to = j === units.length ? end : round(units[j][0]);
      const words = units.slice(i, j);
      if (to - from < 1/30) { i = j; continue; }
      const base = { ...select(shot, from, to), line: words.map(w => w[2]).join(" "), clean: true,
        fit: shot.fit || "fit", basis: voiceover ? "Needs a picture" : "Speaker" };
      if (captions) Object.assign(base, { cues: lines(words), cueSource: ref(shot) });
      if (marker.previous && i === a) {
        if (marker.previous.title) base.title = marker.previous.title;
        if (marker.previous.caption && marker.previous.caption !== marker.previous.line)
          base.caption = marker.previous.caption;
      }
      if (marker.closing) base.title = [...(closing.lines || []), closing.sub].filter(Boolean).join("\n");
      const scene = i === a && marker.shot ? fillPicture(lib, base, marker) : base;
      if (marker.says && i === a) {
        scene.anchor = marker.says;
        scene.approximate = !exact;
      }
      scenes.push(scene);
      i = j;
    }
  }
  return { scenes, speaker: shot.id, voiceover, type: "Interview", draftSpeech: captions,
    alignment: { matched: matches.length, total: markers.length, exact: matches.filter(m => m.exact).length } };
}
