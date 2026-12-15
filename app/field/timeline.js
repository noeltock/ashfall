import { duration, resolve } from "./library.js";

// Match the renderer. Round each duration once, then accumulate whole frames.
export const fps = 30;
export function timeline(scenes) {
  let cursor = 0;
  const rows = [];
  for (const [index, scene] of scenes.entries()) {
    if (!scene.shot) continue;
    const frames = Math.round(duration(scene) * fps);
    rows.push({ index, scene, start: cursor, end: cursor + frames, frames });
    cursor += frames;
  }
  return rows;
}

export function atTime(scenes, seconds) {
  const frame = Math.floor(seconds * fps);
  return timeline(scenes).findLast(t => t.start <= frame);
}

// Timed cues follow source speech, including under a different picture.
// A typed scene caption takes precedence and clearing it restores the cues.
export function captions(scene) {
  const track = scene.voice || scene;
  if (scene.caption?.trim()) return [[0, duration(scene), scene.caption.trim()]];
  if (scene.cueSource !== track.source) return [];
  return (scene.cues || []).map(([a,b,t]) =>
    [Math.max(0, a - track.in), Math.min(duration(scene), b - track.in), t.trim()])
    .filter(([a,b,t]) => t && b > a);
}

export function asSubtitles(scenes) {
  const stamp = f => new Date(Math.round(f * 1000 / fps)).toISOString().slice(11, 23).replace(".", ",");
  let n = 0, result = "";
  for (const { start, end, scene } of timeline(scenes)) {
    for (const [a,b,t] of captions(scene)) {
      const from = start + Math.round(a * fps), to = Math.min(end, start + Math.round(b * fps));
      if (to > from) result += `${++n}\n${stamp(from)} --> ${stamp(to)}\n${t}\n\n`;
    }
  }
  return result;
}

// A paper edit for a collaborator, including the independent sound track on cutaways.
function cell(value) {
  let text = String(value ?? "");
  if (/^\s*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function timecode(frame) {
  return [Math.floor(frame / 108000), Math.floor(frame / 1800) % 60,
    Math.floor(frame / 30) % 60, frame % 30].map(n => String(n).padStart(2, "0")).join(":");
}

export function shotList(lib, scenes) {
  const table = [["Shot", "Film in (30 fps)", "Film out", "Picture", "Source ID", "Source in (s)", "Source out (s)",
    "Sound", "Sound in (s)", "Script", "Title", "Caption", "Framing", "Crop position"]];
  const name = s => resolve(lib, s)?.file || s.label || s.source || s.shot;
  for (const { index, scene: s, start, end } of timeline(scenes)) {
    const audio = s.voice || s;
    table.push([index + 1, timecode(start), timecode(end), name(s), s.source || s.shot, s.in, s.out,
      s.mute ? "Mute" : name(audio), s.mute ? "" : audio.in, s.line, s.title, captions(s).map(c => c[2]).join("\n"), s.fit || "fit",
      s.fit === "fill" ? s.crop ?? 0.5 : ""]);
  }
  return "\uFEFF" + table.map(line => line.map(cell).join(",")).join("\r\n") + "\r\n";
}
