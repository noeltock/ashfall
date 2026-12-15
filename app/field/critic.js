import { duration, resolve } from "./library.js";
import { fps, captions, timeline } from "./timeline.js";
import { changes, measures } from "./benchmark.js";

const round = n => Math.round(n*10000)/10000;
const fast = (s, speed) => captions(s).filter(([a,b,t]) => t.length > (b-a)*(speed+1)).length;

function windowFor(lib, doc, s) {
  const shot = resolve(lib,s);
  if (!shot || s.locked || s.fixed || s.caption?.trim()) return null;
  const board = lib.films.find(f=>f.id===doc.origin)?.board;
  const limits = board?.moments.filter(m=>m.source===s.source && m.lo<=s.in+.01 && m.hi>=s.out-.01 &&
    (s.order==null || m.order===s.order));
  if (limits && (!limits.length || limits.some(m=>m.fixed))) return null;
  const cuts = shot.cuts || [];
  const later = doc.scenes.filter(t=>t!==s && t.source===s.source && t.in>=s.out);
  const hi = Math.min(shot.duration, shot.out, ...(limits || []).map(m=>m.hi),
    ...cuts.filter(t=>t>=s.out-.01), ...later.map(t=>t.in));
  return {shot,hi};
}

// A continuous voiceover can borrow a few frames from the next picture.
// Leave the recording and every spoken word in place. Only the cut moves.
function roll(lib, film, i, speed) {
  const a = film.scenes[i], b = film.scenes[i+1];
  if (!film.speaker || !a.voice || !b?.voice || a.voice.source!==b.voice.source ||
      a.voice.shot!==film.speaker || Math.abs(a.voice.out-b.voice.in)>.001 ||
      a.mute!==b.mute || !windowFor(lib,film,b) || b.title) return;
  const limit = windowFor(lib,film,a);
  if (!limit) return;
  for (let frames=1; frames<=8; frames++) {
    const delta = frames/fps;
    if (a.out+delta>limit.hi || duration(b)-delta<1) break;
    const x = {...a,out:round(a.out+delta),voice:{...a.voice,out:a.voice.out+delta}};
    const y = {...b,in:round(b.in+delta),voice:{...b.voice,in:b.voice.in+delta}};
    if (fast(x,speed) >= fast(a,speed) || fast(y,speed)>fast(b,speed) ||
        captions(x).length!==captions(a).length || captions(y).length!==captions(b).length) continue;
    Object.assign(a,x);
    Object.assign(b,y);
    return "Move the picture cut "+frames+" frames later under continuous speech.";
  }
}

function easeCues(lib, film, i, speed) {
  const s = film.scenes[i];
  if (!s.cues?.length || !fast(s,speed)) return;
  const limit = windowFor(lib, film, s);
  if (!limit) return;
  const track = s.voice || s;
  // Complete a clipped last phrase before retiming any of its words.
  const tail = s.cues.at(-1);
  if (!film.speaker && !s.voice && !s.mute && tail[0]<s.out &&
      tail[1]>s.out && tail[1]<=Math.min(limit.hi,s.out+1.5) &&
      !fast({...s,out:tail[1]},speed)) {
    s.out = tail[1];
    return "Let the last spoken phrase finish.";
  }
  const cues = structuredClone(s.cues);
  for (let j=1;j<cues.length;j++) {
    const prev = cues[j-1], cue = cues[j];
    const edge = Math.min(cue[1],track.out)-cue[2].length/speed;
    if (edge>=cue[0] || cue[0]-edge>.25 || edge-Math.max(prev[0],track.in)<prev[2].length/speed) continue;
    prev[1] = Math.min(prev[1], round(edge));
    cue[0] = round(edge);
  }
  if (fast({...s,cues},speed)<fast(s,speed)) {
    s.cues = cues;
    return "Share reading time between adjacent captions.";
  }
  return roll(lib, film, i, speed);
}

function pace(lib, film, i, change, speed) {
  const s = film.scenes[i];
  if (!s || film.speaker || s.voice || s.cues?.length || i===0 || i===film.scenes.length-1) return;
  const limit = windowFor(lib,film,s);
  if (!limit) return;
  const span = duration(s);
  const min = Math.max(1.7, (s.title || "").length/speed+.4);
  const delta = change==="hold" ? Math.min(limit.hi-s.out,.8,span*.22) :
    change==="shorten" ? -Math.min(span-min,.65,span*.18) : 0;
  if ((change==="hold" ? delta : -delta)<.2) return;
  const out = round(s.out+Math.trunc(delta*fps)/fps);
  const { shot } = limit;
  if (!s.mute && (shot.lines || []).some(([a,,b])=>a<Math.max(s.out,out) && b>Math.min(s.out,out))) return;
  s.out = out;
  return (delta>0 ? "Hold for another " : "Trim the end by ")+(Math.abs(Math.trunc(delta*fps))/fps).toFixed(1)+"s.";
}

// The model recommends. Only a small, checked set of reversible timing
// operations can produce a candidate. The exact export stays immutable.
export function experiment(lib, original, reading, speed=17) {
  const film = structuredClone(original);
  const edits = [];
  const rows = timeline(film.scenes);
  const before = measures(original,speed);
  for (const {index:i,start} of rows) {
    const reason = easeCues(lib,film,i,speed);
    if (reason) edits.push({i,at:start/fps,reason});
  }
  for (const note of reading?.notes || []) {
    const at = reading.rows[note.row-1];
    const row = rows.find(r=>r.index===at?.index && Math.abs(at.start-r.start/fps)<.01);
    if (!row || edits.some(e=>e.i===row.index)) continue;
    const reason = pace(lib,film,row.index,note.change,speed);
    if (reason) {
      edits.push({i:row.index,at:at.start,reason});
      break;
    }
  }
  const after = measures(film,speed);
  if (changes(original,film).missingLocks || after.fast>before.fast || after.repeated>before.repeated ||
      after.jumps>before.jumps || after.speech!==before.speech ||
      (film.speaker && (after.uncovered>before.uncovered || after.seconds!==before.seconds)))
    return {edits:[],before};
  return {film,edits,before,after};
}
