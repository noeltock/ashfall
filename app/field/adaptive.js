import { duration, length, resolve, shotAt } from "./library.js";
import { approaches, moment, assemble } from "./assembly.js";
import { reading } from "./motion.js";

export const lengths = [15, 30, 60, 90];
const round = n => +n.toFixed(3);
const plain = t => (t || "").replaceAll("*", "").trim();
const overlap = (a,b) => a.source === b.source && a.in < b.out && b.in < a.out;
const weight = r => ({ open: 5, ending: 5, moment: 4 }[r.priority] || 0) +
  (r.line ? 2 : 0) + (r.cues?.length ? 1 : 0) + (r.fixed ? 2 : 0);

// Slide a range to avoid cutting a line in half. A reviewed window or
// source edit always wins. Prefer the whole phrase over a stray last word.
function spokenMoment(source, row, span) {
  const initial = moment(source, row.at, span);
  if (source.music || row.mute || row.fixed || !row.cues?.length) return initial;
  const cuts = source.cuts || [];
  const left = Math.max(source.in, row.at - span + .05, initial.in - 3,
    ...cuts.filter(t => t <= row.at));
  const right = Math.min(source.out - span, row.at, initial.in + 3,
    ...cuts.filter(t => t > row.at).map(t => t - span));
  const starts = [initial.in, left, right, ...row.cues.flatMap(([a,b]) =>
    [a - .08, b + .05, a - span - .05, b - span + .08])];
  const cost = t => row.cues.reduce((n,[a,b]) => {
    const heard = Math.max(0, Math.min(t + span, b) - Math.max(t, a));
    return n + (heard === 0 ? 0 : heard >= b - a - .04 ? -1.5 : 2.5 - heard / (b-a));
  }, .17 * Math.abs(t - initial.in) + (reading(source, t, t + span)?.penalty || 0));
  const choices = starts.filter(t => t >= left && t <= right);
  if (!choices.length) return initial;
  const t = choices.sort((a,b) => cost(a) - cost(b))[0];
  return { ...initial, in: round(t), out: round(t + span) };
}

// A slide alone cannot save a long reply. Before settling on a clipped
// phrase, borrow spare time from uncued shots. Preserve time for titles
// and both bookends. Never expand a reviewed window or the film's budget.
function finishSpeech(slots, spare) {
  const donors = slots.filter(t=>!t.r.fixed && (!t.r.cues?.length || t.r.mute || t.source.music));
  const room = t => Math.max(0,t.span-Math.max(t.min,t.first || t.last ? 3.25 : 0));
  const priority = t => room(t) + (t.first || t.last ? 0 : 10);
  let free = Math.max(0,spare);
  for (const slot of slots) {
    const {r,source,span} = slot;
    if (r.fixed || r.mute || source.music || !r.cues?.length) continue;
    const initial = spokenMoment(source,r,span);
    const heard = s => r.cues.filter(([a,b])=>Math.min(s.out,b)-Math.max(s.in,a)>.04);
    const complete = (s,[a,b]) => a>=s.in-.04 && b<=s.out+.04;
    const lines = heard(initial);
    if (lines.every(c=>complete(initial,c))) continue;
    const capacity = Math.min(2,slot.max-span,free+donors.reduce((n,t)=>n+room(t),0));
    if (capacity<.04) continue;
    const left = Math.min(initial.in,...lines.map(c=>c[0]));
    const right = Math.max(initial.out,...lines.map(c=>c[1]));
    const trials = [right-left-span, right-left-span+.08,capacity];
    for (let x=.1; x<capacity; x+=.1) trials.push(x);
    let best = lines.filter(c=>!complete(initial,c)).length;
    let extra = 0;
    for (const add of trials.sort((a,b)=>a-b)) {
      if (add<=0 || add>capacity+.0001) continue;
      const next = spokenMoment(source,r,span+add);
      if (lines.some(([a,b])=>Math.min(next.out,b)-Math.max(next.in,a) <
          Math.min(initial.out,b)-Math.max(initial.in,a)-.001)) continue;
      const clipped = heard(next).filter(c=>!complete(next,c)).length;
      if (clipped<best) { best=clipped; extra=add; }
      if (!best) break;
    }
    if (!extra) continue;
    slot.span += extra;
    let take = Math.max(0,extra-free);
    free = Math.max(0,free-extra);
    for (const donor of donors.sort((a,b)=>priority(b)-priority(a))) {
      if (take<=.0001) break;
      const trim = Math.min(take,room(donor));
      donor.span -= trim;
      take -= trim;
    }
  }
}

function reviewed(lib, board, name, seconds, profile) {
  const rows = board.moments.filter(r => lib.shots.has(r.shot) && r.hi - r.lo >= .6);
  if (rows[0]?.edited) {
    const move = (key, index) => {
      const i = rows.findIndex(r => r.priority === key);
      if (i >= 0) rows.splice(index, 0, ...rows.splice(i,1));
    };
    move("open", 0);
    move("ending", rows.length);
  }
  if (!rows.length) return [];
  const end = rows.findLast(r => r.priority === "ending") || rows.at(-1);
  const hero = rows.find(r => r.priority === "open");
  const outcome = rows.find(r => r.role === "Home" && r !== end);
  const opener = name === "Outcome first" ? outcome || hero || rows[0] :
    name === "Emotional" ? hero || rows[0] :
    name === "Documentary" && !rows[0].edited ? rows.find(r => r.role !== "Hook") || rows[0] : rows[0];
  const body = rows.filter(r => r !== end && r !== opener &&
    !(hero === opener && r.role === "Hook") &&
    !(name === "Documentary" && !r.edited && r.role === "Hook" && opener.role !== "Hook"));
  const ordered = opener === end ? [...body, end] : [opener, ...body, end];
  const slots = ordered.map((r, i) => {
    const first = !i, last = i === ordered.length - 1;
    const shot = lib.shots.get(r.shot);
    const source = { ...shot, in: r.lo, out: r.hi };
    const range = moment(source, r.at, r.hi - r.lo);
    const max = Math.min(duration(range), r.fixed ? Infinity : (first ? profile.opening + 1 :
      last ? profile.ending + 3 : (profile.middle || profile.longShot) + (seconds >= 60 ? 2 : 0)));
    const min = r.fixed ? max : Math.min(max, Math.max(first || last ? 2.5 : 1.35,
      plain(r.line).length / profile.readingSpeed + .35));
    const score = weight(r) + (first || last ? 100 : 0) + (r.role === "Turn" ? 1 : 0) +
      (name === "Appeal" && ["Rescue","Care"].includes(r.role) ? 2 : 0) -
      (reading(shot, range.in, range.out)?.penalty || 0);
    return { r, source, range, min, max, score, span: min, first, last, i };
  });
  // A hook and a later beat can refer to the same passage. Never run it twice.
  const picked = [], roles = new Set();
  let remaining = seconds;
  while (slots.length) {
    const value = s => s.score + (roles.has(s.r.role) ? 0 : 3);
    slots.sort((a,b) => value(b) - value(a) || a.i - b.i);
    const slot = slots.shift();
    if (slot.max < .6 || picked.some(t => overlap(t.range, slot.range))) continue;
    if (remaining < slot.min && !slot.first && !slot.last) continue;
    picked.push(slot);
    roles.add(slot.r.role);
    remaining -= slot.min;
  }
  picked.sort((a,b) => a.i - b.i);
  // Spend extra time where it changes the story. Never loop a shot to hit a target.
  for (const slot of picked.filter(s => s.first || s.last)) {
    const add = Math.min(remaining, (slot.first ? profile.opening : profile.ending) - slot.span, slot.max - slot.span);
    if (add > 0) { slot.span += add; remaining -= add; }
  }
  const turn = picked.findIndex(s => !s.first && (s.r.role === "Turn" || s.r.priority === "moment" || s.r.role === "Home"));
  while (remaining > .001) {
    const available = picked.filter(s => s.span < s.max - .001);
    if (!available.length) break;
    const early = turn > 0 && picked.slice(0,turn).reduce((n,s) => n + s.span, 0) < seconds * profile.turn;
    const cost = s => s.span / (1 + (s.r.cues?.length ? .4 : 0) +
      (name === "Appeal" && (s.last || s.r.role === "Care") ? .9 : 0) +
      (name === "Documentary" && !s.first && !s.last ? .5 : 0) +
      (turn > 0 && (s.i < picked[turn].i) === early ? .6 : 0));
    const best = available.sort((a,b) => cost(a) - cost(b))[0];
    const add = Math.min(remaining, .2, best.max - best.span);
    best.span += add;
    remaining -= add;
  }
  finishSpeech(picked, remaining);
  return picked.map(({ r, source, span, first, last }) => {
    const scene = spokenMoment(source, r, span);
    const role = first ? "Opening" : last ? "Ending" : r.role;
    const title = plain(r.line);
    scene.line = title || r.description;
    scene.beat = r.role;
    scene.order = r.order;
    scene.label = r.description || source.title;
    scene.mute ||= !!r.mute;
    if (title && title.length / profile.readingSpeed <= duration(scene) + .1) scene.title = title;
    if (!scene.mute && r.cues?.length) {
      scene.cues = r.cues.filter(([a,b]) => Math.min(b, scene.out) - Math.max(a, scene.in) >= .35);
      scene.cueSource = scene.source;
    }
    if (r.pan !== 50 && !r.fit) Object.assign(scene, { fit: "fill", crop: r.pan / 100 });
    return { scene, role, hit: { at: r.at, poster: shotAt(lib, scene, r.at)?.poster } };
  });
}

export function plansFor(lib, lead, hits, seconds, profile) {
  if (!lead.film?.board) return assemble(lib, lead, hits, seconds, profile);
  return Object.fromEntries(Object.keys(approaches).map(name =>
    [name, reviewed(lib, lead.film.board, name, seconds, profile)]));
}

// The editor’s timeline is the starting point. Never write back into the input.
export function recut(lib, scenes, seconds, profile, alternate = false) {
  const slots = scenes.map((s, i) => {
    const shot = resolve(lib, s);
    const fixed = !!(s.locked || !shot || s.voice || s.cues?.length);
    const point = s.in + duration(s) * .45;
    const span = duration(s);
    const floor = Math.min(span, Math.max(1.4, Math.max(plain(s.title).length, plain(s.caption).length) / profile.readingSpeed + .25));
    const penalty = reading(shot, s.in, s.out)?.penalty || 0;
    const score = (i === 0 || i === scenes.length - 1 ? 10 : 0) + (s.title ? 3 : 0) +
      (s.beat === "Turn" ? 4 : 0) + (s.caption ? 3 : 0) - penalty;
    return { s, i, fixed, point, shot, floor, score, span };
  });
  let over = length(scenes) - seconds;
  const flexible = slots.filter(t => !t.fixed).sort((a,b) => a.score - b.score || a.i - b.i);
  for (const item of flexible) {
    if (over <= .001) break;
    const trim = Math.min(over, item.span - item.floor);
    item.span -= trim;
    over -= trim;
  }
  for (const item of flexible) {
    if (over <= .001 || item.i === 0 || item.i === scenes.length - 1) continue;
    over -= item.span;
    item.span = 0;
  }
  if (alternate && !slots[0]?.fixed) {
    const option = flexible.filter(t => t.span && t.i && t.i < scenes.length - 1 && t.i < 5)
      .sort((a,b) => b.score - a.score)[0];
    if (option && !slots.slice(0, option.i).some(s => s.fixed)) slots.unshift(...slots.splice(option.i, 1));
  }
  return slots.filter(t => t.fixed || t.span > 0).map(({ s, span, shot, fixed, point }) => {
    if (fixed || span === duration(s)) return { ...s };
    const range = moment({ ...shot, in: s.in, out: s.out }, point, span);
    return { ...s, in: round(range.in), out: round(range.out) };
  });
}


// A fresh assembly may bring back material that was left out of a shorter
// version. Editor locks win, including a locked opener or ending.
export function retainLocks(current, proposed) {
  const pins = current.map((s,i) => ({s,i})).filter(t => t.s.locked);
  if (!pins.length) return proposed;
  const next = proposed.filter(s => !pins.some(p => overlap(s, p.s) ||
    (s.source === p.s.source && s.order != null && s.order === p.s.order)));
  let floor = 0;
  for (const {s,i} of pins) {
    let place = !i ? 0 : i === current.length - 1 ? next.length :
      next.findIndex((r,k) => k >= floor && r.order != null && r.order > s.order);
    if (place < 0) place = Math.round(i / Math.max(1, current.length - 1) * next.length);
    const index = Math.max(floor, place);
    next.splice(index, 0, structuredClone(s));
    floor = index + 1;
  }
  return next;
}
