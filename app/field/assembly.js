import { reading, settle } from "./motion.js";
import { dayOf, duration, ref, select } from "./library.js";

export function editedSource(s) {
  return !!(s.frameInfo?.bars || s.frameInfo?.captions || (s.cuts?.length >= 8 && s.cuts.length / s.duration > .12));
}

export function moment(s, at, length) {
  const cuts = (s.cuts || []).filter(t => s.in < t && t < s.out);
  const lo = Math.max(s.in, ...cuts.filter(t => t <= at));
  const hi = Math.min(s.out, ...cuts.filter(t => t > at));
  const ideal = Math.max(lo, Math.min(hi - length, at - length * .4));
  const start = settle(s, at, lo, hi, ideal, Math.min(hi - lo, length));
  return select(s, +start.toFixed(3), +Math.min(start + length, hi).toFixed(3));
}

const prompts = {
  face: "a compelling close-up portrait, direct eye contact, expressive eyes",
  place: "a wide establishing shot of the landscape, surroundings, houses and road",
  detail: "a close detail of hands at work, objects, texture",
  need: "a vulnerable subject waiting alone in difficult conditions, damaged surroundings",
  move: "people arriving, carrying, lifting and moving together outdoors",
  care: "a person giving practical care, help or medical treatment",
  connection: "an intimate moment of touch, trust and affection, a hug",
  release: "a happy reunion, playing freely outside in a garden",
  quiet: "a quiet moment resting on a sofa indoors, peaceful and safe at home",
  subject: "clearly visible in the foreground, face and body in focus",
  empty: "camera pointed at empty ground, floor, dirt, pavement or blank wall",
  overlay: "social media screenshot, large captions, watermark, text overlay and graphics",
};

// Role, seconds and preferred position in the source material. Roles are directions for
// the editor, never statements about what happened or text burned into the picture.
export const approaches = {
  Emotional: {
    line: "Start close, follow the gesture and let the last look linger.",
    beats: [["face", 3, .18], ["need", 4, .1], ["move", 3, .35], ["detail", 3, .45],
      ["connection", 5, .73], ["quiet", 6, .94]],
  },
  Documentary: {
    line: "Establish the place, then follow the footage in date and source order.",
    beats: [["place", 5, .06], ["face", 4, .2], ["move", 6, .35], ["detail", 4, .49],
      ["care", 6, .61], ["connection", 5, .77], ["quiet", 6, .94]],
  },
  "Outcome first": {
    line: "Open on a later moment, go back to the start, then return to the outcome.",
    beats: [["release", 3, .94], ["place", 3, .04], ["need", 4, .16], ["move", 3, .39],
      ["care", 4, .56], ["connection", 5, .83]],
  },
  Appeal: {
    line: "Show the need and the work. Hold the final portrait for your ask.",
    beats: [["need", 3, .09], ["detail", 2.5, .21], ["move", 3, .34], ["care", 4, .55],
      ["connection", 3, .7], ["release", 3, .88], ["face", 6, .95]],
  },
};

export const directions = {
  face: "Portrait", place: "Set the scene", detail: "Detail", need: "Show the need", move: "Action",
  care: "The work", connection: "Connection", release: "A change of pace", quiet: "Quiet ending",
};

export function coverageRequest(lead) {
  const words = [lead.title, ...lead.messages.map(m => m.english || m.text)].join(" ");
  const topic = words.match(/\b(dogs?|pupp(?:ies|y)|cats?|kittens?|horses?|families|children|farmers|patients|volunteers)\b/i)?.[0];
  const queries = Object.entries(prompts).map(([key, p]) =>
    topic && !["empty", "overlay"].includes(key) ? topic + ", " + p : p);
  return { coverage: true, queries, scope: [...new Set(lead.shots.map(ref))] };
}

function candidates(lib, lead, hits) {
  const files = [...lead.shots].sort((a, b) => dayOf(a).localeCompare(dayOf(b)));
  const order = new Map(files.map((s, i) => [ref(s), i]));
  const frames = hits?.length ? hits : files.flatMap(s => {
    const edges = [s.in, ...(s.cuts || []).filter(t => t > s.in && t < s.out), s.out];
    return edges.slice(0, -1).flatMap((a, i) => {
      const span = edges[i + 1] - a;
      const parts = Math.min(12, Math.ceil(span / 5));
      return Array.from({ length: parts }, (_, n) => ({ id: s.id, at: a + (n + .5) * span / parts, source: ref(s) }));
    });
  });
  // Keep adjacent samples together. A single lucky frame during a pan can be a poor shot.
  const bySource = new Map();
  for (const hit of frames) {
    if (!bySource.has(hit.source)) bySource.set(hit.source, []);
    bySource.get(hit.source).push(hit);
  }
  return frames.flatMap(hit => {
    const s = lib.shots.get(hit.id);
    if (!s || !order.has(hit.source) || ref(s) !== hit.source || hit.at < s.in || hit.at >= s.out) return [];
    const neighbours = bySource.get(hit.source).filter(f => f !== hit && Math.abs(hit.at - f.at) <= 2.6 &&
      !(s.cuts || []).some(t => t > Math.min(hit.at, f.at) && t <= Math.max(hit.at, f.at)));
    const msg = lib.messages.get(s.message);
    const outcome = /\b(went home|back home|new (home|family)|reunited|adopted|recovered|reopened|returned home)\b/i
      .test((msg?.english || msg?.text || "").slice(0, 150));
    return [{ hit, neighbours, s, outcome, pos: (order.get(hit.source) + hit.at / s.duration) / files.length }];
  });
}

const overlaps = (a, b) => a.source === b.source && a.in < b.out + .25 && b.in < a.out + .25;

function strengthOf(hit, role) {
  if (!hit.roles) return 0;
  const score = key => hit.roles[Object.keys(prompts).indexOf(key)] || 0;
  const distraction = Math.max(0, score("empty") - .4, score("overlay") - .6);
  const subject = role === "place" ? 0 : score("subject") * .34;
  const adverse = ["quiet", "release", "connection"].includes(role) ? Math.max(0, score("need")) * .65 : 0;
  return score(role) + subject - distraction * .95 - adverse;
}

// Keep competing sequences so an opening does not consume the only usable ending.
function plan(pool, name, beats) {
  let paths = [{ value: 0, items: [] }];
  for (const [i, [role, seconds, target]] of beats.entries()) {
    const choices = [];
    for (const { hit, neighbours, s, pos, outcome } of pool) {
      if (s.kind === "Photo" && i !== beats.length - 1) continue;
      const scene = moment(s, hit.at, seconds);
      const span = duration(scene);
      if (span < Math.min(1.25, seconds / 2)) continue;
      const nearby = neighbours.filter(f => f.at >= scene.in && f.at <= scene.out);
      const peak = strengthOf(hit, role);
      const average = nearby.reduce((n, t) => n + strengthOf(t, role), peak) / (nearby.length + 1);
      const quality = reading(s, scene.in, scene.out);
      const strength = -(quality?.penalty || 0) + .5 * peak + .5 * average - (s.music ? .75 : 0) - (editedSource(s) ? 1.45 : 0);
      const context = outcome ? (target >= .8 ? 1.9 : target < .5 ? -1.5 : 0) : 0;
      const score = context + Math.max(-2, Math.min(2.6, strength)) + 1.1 * span / seconds -
        Math.abs(target - pos) * (name === "Documentary" || (name === "Outcome first" && i < 2) ? 5 : 2.7);
      choices.push({ scene, score, hit, pos, role });
    }
    choices.sort((a, b) => b.score - a.score);
    const next = [];
    for (const path of paths) {
      next.push({ value: path.value - 3, items: path.items });
      const last = path.items.at(-1);
      let added = 0;
      for (const item of choices) {
        if (name === "Documentary" && last && item.pos <= last.pos) continue;
        if (name === "Outcome first" && i === 1 && last && item.pos >= last.pos) continue;
        if (path.items.some(t => overlaps(t.scene, item.scene))) continue;
        const same = path.items.filter(t => t.scene.source === item.scene.source);
        const jump = last && last.scene.source === item.scene.source && Math.abs(item.hit.at - last.hit.at) < 9;
        const reverse = last && item.pos + .05 < last.pos && !(i === 1 && name !== "Documentary");
        const value = path.value + item.score - .7 * same.length - (jump ? .85 : 0) - (reverse ? .55 : 0);
        next.push({ value, items: [...path.items, item] });
        if (++added >= 12) break;
      }
    }
    paths = next.sort((a, b) => b.value - a.value).slice(0, 24);
  }
  return paths[0].items;
}

function timed(beats, target, profile) {
  if (!target) return beats;
  const body = beats.slice(1, -1);
  const count = Math.max(2, Math.round((target - profile.opening - profile.ending) / (profile.middle || (target <= 30 ? 3.8 : 5.5))));
  const first = Math.min(target * .22, profile.opening);
  const last = Math.min(target * .27, profile.ending);
  const middle = Array.from({length: count}, (_, i) => {
    const [role] = body[Math.floor(i * body.length / count)];
    return [role, (target - first - last) / count, (i+1) / (count+1)];
  });
  return [[beats[0][0], first, beats[0][2]], ...middle, [beats.at(-1)[0], last, beats.at(-1)[2]]];
}

export function assemble(lib, lead, hits, target, profile) {
  const pool = candidates(lib, lead, hits);
  return Object.fromEntries(Object.entries(approaches).map(([name, { beats }]) =>
    [name, plan(pool, name, timed(beats, target, profile)).map(({ scene, hit, role }) => ({ scene, hit, role }))]));
}
