import { dayOf, duration, length, resolve } from "./library.js";
import { reading } from "./motion.js";
import { captions, timeline, fps } from "./timeline.js";
import { act, clock, countLabel, esc } from "./ui.js";
import { dialog } from "./dialogs.js";
import { guidance } from "./knowledge.js";

const repeated = (a,b) => a.source === b.source && a.in < b.out - .08 && b.in < a.out - .08;

// These are listening and viewing prompts, never reasons to stop an edit.
export function review(lib, doc, profile) {
  const issues = [], scenes = doc.scenes;
  const times = timeline(scenes);
  const total = length(scenes);
  let measured = 0, previous, earlier, muted = 0;
  for (const [i,s] of scenes.entries()) {
    const shot = resolve(lib, s);
    const at = (times.find(t => t.index >= i)?.start ?? Math.round(total * fps)) / fps;
    const add = (kind, text, priority = 1) => issues.push({ i, at, kind, text, priority });
    if (!shot) {
      add("Picture", s.shot ? "This source is offline." : "This line has no picture yet.", 3);
      continue;
    }
    const hint = shot.subjectMatch;
    const expected = hint?.expected?.[doc.story || doc.origin];
    if (expected?.length && !expected.includes(hint.name) && hint.score > .7)
      add("Continuity", "A visual comparison suggests " + hint.name + ". Check this subject against the earlier shots.");
    const span = duration(s);
    const r = reading(shot, s.in, s.out);
    if (r) measured++;
    if (doc.voiceover && s.shot === doc.speaker && !s.voice) add("Picture", "Cover this part of the voiceover with a picture.", 3);
    if (s.approximate) add("Words", "The wording changed. Check where this picture starts.");
    if (s.basis === "Picture suggestion") add("Picture", "This is a visual match. Does it show what the speaker means?");
    if (s.out > shot.duration + .05 || s.in < 0) add("Picture", "This trim runs outside the source.", 3);
    if (r?.flat > .35) add("Picture", "Very little detail. Try a brighter moment unless the darkness matters.", 2);
    else if (shot.kind !== "Photo" && r?.frozen >= 1.5) add("Picture", "The picture holds still for " + r.frozen.toFixed(1) + "s.");
    else if (r?.fast > .35) add("Picture", "Most of this shot moves quickly. Look for a steadier hold.");
    if (shot.frameInfo?.captions && (s.title || captions(s).length))
      add("Text", "This source may already have lettering. Check for text on top of text.");
    if (shot.cuts?.some(t => t > s.in + .12 && t < s.out - .12))
      add("Continuity", "There’s an edit inside this shot. Try ending before the change.", 2);
    const duplicate = scenes.slice(0,i).findIndex(t => t.shot && repeated(s,t));
    if (duplicate >= 0) add("Continuity", "Repeats footage from shot " + (duplicate + 1) + ". Keep it if it’s a callback.", 2);
    if (i && previous) {
      const a = previous.voice || previous, b = s.voice || s;
      if (doc.speaker && a.shot === doc.speaker && b.shot === doc.speaker && Math.abs(a.out - b.in) > .08)
        add("Sound", "The voice jumps here. Listen across the cut.");
      if (!doc.speaker && i > 1 && previous.order != null && s.order < previous.order)
        add("Order", "The cut returns to an earlier beat. Check the transition.", 2);
      if (!doc.speaker && s.order == null && earlier && dayOf(shot) && dayOf(shot) < earlier)
        add("Order", "The source date moves back. Check whether the audience can follow.");
      if (previous.source === s.source && s.in - previous.out > .1 && s.in - previous.out < .65)
        add("Continuity", "A short skip in the same shot can look like a jump.");
    }
    if (s.mute) muted++;
    else if (!s.voice && shot.music) add("Sound", "Music is already in the source. Try muting this shot.", 3);
    else if (!s.voice && r && (r.quiet >= span * .92 || r.level === null || r.level < -48))
      add("Sound", "Little or no location sound. Listen to the transition.");
    if (s.voice && (!resolve(lib, s.voice) || Math.abs(duration(s.voice) - span) > .05))
      add("Sound", "The voice and picture cover different ranges.", 3);
    if (s.cues?.length && s.cueSource !== (s.voice || s).source) add("Words", "These draft cues belong to a different recording.", 2);
    if (span < .85) add("Pace", "This shot lasts under a second.");
    else if (span > profile.longShot + .4 && !s.cues?.length && !s.voice)
      add("Pace", "Try a shorter hold here and compare the rhythm.");
    if (i === 0 && s.title && (s.title.split(/\s+/).length > profile.words || s.title.length > profile.characters))
      add("Opening", "Try a shorter first line. Aim for " + profile.words + " words or fewer.", 2);
    if (s.title && s.title.length / span > profile.readingSpeed) add("Text", "The title may disappear before it can be read.", 2);
    if (captions(s).some(([a,b,t]) => t.length / (b - a) > profile.readingSpeed + 1))
      add("Words", "The captions run fast. Trim the wording or give the line more time.");
    if (i === scenes.length - 1 && span < 2 && total > 10) add("Ending", "The last image is brief. Give it a little more room.");
    previous = s;
    earlier = dayOf(shot);
  }
  if (!doc.bed && muted === times.length && muted > 0)
    issues.push({ i: 0, at: 0, kind: "Sound", text: "The whole cut is muted. Leave room for a sound bed.", priority: 2 });
  return { total, measured, issues: issues.sort((a,b) => b.priority - a.priority || a.i - b.i) };
}

export function openReview(c) {
  const { doc } = c;
  const { total, measured, issues } = review(c.lib, doc, guidance(c));
  const notes = issues.map(({ i, at, kind, text }) => `<button type="button" class="passage" data-act="jumpReview" data-id="${i}">
    <span class="mono">${clock(at)}</span><span><b>${esc(kind)} · Shot ${i+1}</b><br>${esc(text)}</span></button>`).join("");
  const alternative = steadier(c.lib, doc);
  const summary = [clock(total), doc.target && doc.target + "s target", measured ?
    "Motion readings on " + measured + " of " + countLabel(doc.scenes.length, "shot") : "Timeline only"].filter(Boolean);
  const topics = [...new Set(issues.map(x => x.kind.toLowerCase()))].slice(0,3);
  dialog("Review cut", `<p class="meta">${esc(summary.join(" · "))}</p>
    <div class="rail">${notes || "<p>No obvious timing issues. Play the cut to judge the pictures and sound together.</p>"}</div>
    ${alternative.changes.length ? `<div class="stack"><p class="copy">Try a steadier passage from the same recording, including its location sound. The rest of the timeline stays in place.</p>
      ${alternative.changes.map(({i,scene}) => `<span class="meta">Shot ${i+1} · ${clock(doc.scenes[i].in)} → ${clock(scene.in)}</span>`).join("")}
      <div>${act("Try in a copy","steady","","sm primary")}</div></div>` : ""}
    <div class="cluster">${act("Play cut", "reviewPlay", "", "sm")}
    ${doc.scenes.some(s => s.shot && resolve(c.lib, s)?.kind !== "Audio") ? act("Check framing", "framing", "", "sm") : ""}
    ${!doc.speaker && doc.scenes.length >= 2 ? act("Make another cut", "recut", "", "sm") : ""}
    ${c.knowledge?.count ? act("Editing notes", "reviewNotes", topics.join(" ") || "pacing", "sm") : ""}</div>`);
}


// Try the same duration inside the same uninterrupted passage. Stay inside
// the board's range and leave spoken dialogue, text and other shots alone.
export function steadier(lib, doc) {
  const moments = lib.films.find(f => f.id === doc.origin)?.board?.moments || [];
  const changes = [];
  const scenes = doc.scenes.map((s, i) => {
    const shot = resolve(lib, s);
    if (!shot || s.locked || s.cues?.length || s.caption || shot.kind === "Photo" || s.voice || s.clean) return s;
    const r = reading(shot, s.in, s.out);
    if (!r || (r.fast < .25 && r.flat < .3 && r.frozen < 1.4)) return s;
    const part = moments.find(m => m.order === s.order && m.source === s.source);
    if (part?.fixed) return s;
    const cuts = shot.cuts || [];
    const lo = Math.max(part?.lo ?? shot.in, s.in - 12, ...cuts.filter(t => t <= s.in));
    const hi = Math.min(part?.hi ?? shot.out, s.out + 12, ...cuts.filter(t => t >= s.out));
    if (cuts.some(t => t > s.in && t < s.out)) return s;
    let best = r.penalty - .32, pick;
    for (let a = lo; a + duration(s) <= hi; a += Math.max(.25, shot.frameInfo.step)) {
      const candidate = { ...s, in: +a.toFixed(3), out: +(a + duration(s)).toFixed(3) };
      if (!s.mute && shot.lines?.some(([a,,b]) => a < candidate.out && b > candidate.in)) continue;
      if (doc.scenes.some((other, j) => i !== j && repeated(other, candidate))) continue;
      if (changes.some(change => repeated(change.scene, candidate))) continue;
      const score = reading(shot, candidate.in, candidate.out)?.penalty + Math.abs(a - s.in) * .018;
      if (score < best) { pick = candidate; best = score; }
    }
    if (!pick) return s;
    changes.push({ i, scene: pick });
    return pick;
  });
  return { scenes, changes };
}
