import { captions, fps, timeline } from "./timeline.js";

// Compare observable differences. A repeated shot, a pause or a long take
// can be deliberate. None of these measurements is a verdict on the film.
export function measures(doc, readingSpeed = 17) {
  const rows = timeline(doc.scenes);
  let repeated = 0, gaps = 0, fast = 0, jumps = 0, speech = 0;
  const sources = new Map();
  for (const [i, { scene, frames }] of rows.entries()) {
    const key = scene.source || scene.shot;
    const previous = sources.get(key) || [];
    if (previous.some(s => Math.min(s.out, scene.out) - Math.max(s.in, scene.in) > .08)) repeated++;
    previous.push(scene);
    sources.set(key, previous);
    if (doc.voiceover && scene.shot === doc.speaker && !scene.voice) gaps += frames;
    for (const [a,b,text] of captions(scene)) {
      speech++;
      if (text.length / (b-a) > readingSpeed + 1) fast++;
    }
    const prev = rows[i-1]?.scene;
    if (doc.speaker && prev) {
      const a = prev.voice || prev, b = scene.voice || scene;
      if (a.shot !== doc.speaker || b.shot !== doc.speaker || Math.abs(a.out - b.in) > .08) jumps++;
    }
  }
  return {
    seconds: (rows.at(-1)?.end || 0) / fps, shots: rows.length, sources: sources.size,
    opening: (rows[0]?.frames || 0) / fps, ending: (rows.at(-1)?.frames || 0) / fps,
    repeated, uncovered: gaps / fps, jumps, speech, fast, unplaced: doc.scenes.length - rows.length,
    title: rows[0]?.scene.title || "", locked: rows.filter(r => r.scene.locked).length,
  };
}

export function changes(a, b) {
  const key = s => [s.source || s.shot, s.in, s.out, s.title, s.caption].join("\n");
  const placed = a.scenes.filter(s => s.shot);
  const next = b.scenes.filter(s => s.shot);
  const kept = new Set(next.map(key));
  const held = placed.filter(s => s.locked);
  return { kept: placed.filter(s => kept.has(key(s))).length,
    missingLocks: held.filter(s => !next.some(t => t.locked && key(t) === key(s))).length,
    openingChanged: key(placed[0] || {}) !== key(next[0] || {}),
    endingChanged: key(placed.at(-1) || {}) !== key(next.at(-1) || {}) };
}
