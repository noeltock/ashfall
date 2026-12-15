import { bestRange, duration, ref, resolve, select } from "./library.js";

const words = s => s.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

function repeat(before, after) {
  const a = words(before), b = words(after);
  if (a.length < 3 || b.length < 3) return false;
  let same = 0;
  while (same < Math.min(a.length, b.length) && a[same] === b[same]) same++;
  return same >= 3 && (same === a.length || same / Math.max(a.length, b.length) >= 0.8);
}

// Work from timed speech only. A long break keeps a little room on both sides.
// Short gaps meet at a shared boundary so no syllable is heard twice.
export function takes(shot) {
  const lines = shot.lines || [];
  const rows = lines.map(([at, line, end], i) => ({
    start: Math.max(at, shot.in), end: Math.min(shot.out, end ?? lines[i + 1]?.[0] ?? at + 5), line,
  })).filter(t => t.line && t.end - t.start >= 0.1);
  return rows.map((t, i) => {
    const prev = rows[i - 1], next = rows[i + 1];
    const first = !prev || t.start - prev.end > 0.75;
    const last = !next || next.start - t.end > 0.75;
    const start = first ? Math.max(shot.in, t.start - .14) : (prev.end + t.start) / 2;
    const end = last ? Math.min(shot.out, t.end + .22) : (next.start + t.end) / 2;
    const center = (start + end) / 2;
    const framing = shot.framing?.find(f => center >= f.in && center < f.out);
    return {
      ...select(shot, +start.toFixed(3), +end.toFixed(3)), line: t.line, clean: true,
      fit: framing?.fit || shot.fit || "fit", crop: framing?.crop ?? .5,
      retake: !!next && next.start - t.end < 12 && repeat(t.line, next.line),
    };
  }).filter(t => duration(t) > .05);
}

export function cutaway(here, trial, shot) {
  if (!here?.shot || !trial?.shot || !shot) return null;
  const len = duration(here);
  if (shot.duration + 0.001 < len) return null;
  const start = +Math.max(0, Math.min(trial.in, shot.duration - len)).toFixed(4);
  const voice = here.voice || { shot: here.shot, source: here.source, in: here.in, out: here.out, label: here.label,
    fit: here.fit || 'fit', crop: here.crop ?? .5 };
  return { ...here, ...select(shot, start, +(start + len).toFixed(4)),
    line: here.line, voice: { ...voice }, mute: false, fit: "fit", crop: .5 };
}

// A voice-backed shot can slip on the picture track without moving the spoken line.
export function changeEdge(scene, key, value) {
  if (!scene.voice) return { ...scene, [key]: value };
  const start = key === "in" ? value : value - duration(scene);
  return { ...scene, in: +start.toFixed(4), out: +(start + duration(scene)).toFixed(4) };
}

export function splitAt(scene, at) {
  const first = { ...structuredClone(scene), out: at };
  const second = { ...scene, in: at };
  if (scene.voice) {
    const middle = scene.voice.in + at - scene.in;
    first.voice = { ...scene.voice, out: middle };
    second.voice = { ...scene.voice, in: middle };
  }
  return [first, second];
}

// Reuse an exact line from a previous cut if possible. A general visual match
// needs at least two meaningful words in the shot description itself.
export function suggestCutaways(lib, film, otherFilms, picks) {
  const phrase = t => words(t || "").join(" ");
  const earlier = otherFilms.filter(f => f.id !== film.id).flatMap(f => f.scenes.filter(s => s.voice));
  const originals = (lib.references || []).filter(t => t.speaker === film.speaker);
  // If this recording already has a cut, respect where it returns to the speaker.
  const previous = originals.length ? originals : earlier;
  const used = film.scenes.filter(s => s.shot);
  const proposals = [];
  for (const [i, s] of film.scenes.entries()) {
    if (s.shot !== film.speaker || s.voice || !s.line.trim() || s.mute) continue;
    const len = duration(s);
    const reuse = previous.filter(t => phrase(t.line) === phrase(s.line) && Math.abs(duration(t) - len) <= .45 &&
      (!originals.length || Math.abs(s.in - t.start) < .4));
    const add = (range, reason) => {
      const shot = resolve(lib, range);
      if (!shot || ref(shot) === s.source || ["Audio", "Interview", "Graphic"].includes(shot.kind)) return false;
      if (range.in + len > shot.duration + .001 || range.in + len > range.out + .45) return false;
      if (used.some(t => (t.source || t.shot) === ref(shot) && t.in < range.in + len && range.in < t.out)) return false;
      const scene = cutaway(s, range, shot);
      if (!scene) return false;
      if (range.fit) Object.assign(scene, { fit: range.fit, crop: range.crop ?? .5 });
      proposals.push({ i, scene, reason });
      used.push(scene);
      return true;
    };
    if (originals.length) {
      for (const t of reuse) {
        const start = Math.max(0, t.in + s.in - t.start);
        if (add({ ...t, in: start }, "From the saved cut")) break;
      }
      continue;
    }
    if (reuse.some(t => add(t, "Same words in an earlier edit"))) continue;
    if (len < 1.5) continue;
    for (const hit of lib.suggestions(s.line, used, picks)) {
      if (hit.pictureHits.filter(w => w.length > 2 && !/^\d+$/.test(w)).length < 2) continue;
      const pick = picks.find(t => t.shot === hit.shot.id && duration(t) >= len);
      const range = pick || bestRange(hit.shot, s.line, len);
      if (duration(range) >= len && add(range, pick ? "From selects" : "Shot description")) break;
    }
  }
  return proposals;
}


// Start a new speech cut at actual word boundaries. Keep each syllable, including
// the pause before the next phrase. Never infer a time from a character count.
export function phrases(shot, take) {
  const words = (shot.words || []).filter(([a]) => a >= take.in && a < take.out);
  if (words.map(w => w[2]).join(" ") !== take.line || duration(take) < 3.2) return [take];
  let first = 0, start = take.in;
  const parts = [];
  for (let j = 1; j <= words.length; j++) {
    const end = j === words.length ? take.out : words[j][0];
    if (j < words.length) {
      if (end - start < 1.3 || take.out - end < 1.3) continue;
      const punctuation = /[,.?!;:]$/.test(words[j - 1][2]);
      const conjunction = /^(?:and|but|then|while|before|after|when)$/i.test(words[j][2]);
      if (!punctuation && !(conjunction && end - start >= 2)) continue;
    }
    const line = words.slice(first, j).map(w => w[2]).join(" ");
    parts.push({ ...take, in: start, out: end, line });
    first = j;
    start = end;
  }
  return parts;
}
