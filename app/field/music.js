import { length } from "./library.js";
import { options, esc } from "./ui.js";

export function tracks(lib) {
  return [...(lib.tracks || []), ...lib.all.filter(s => s.localImport && s.kind === "Audio")
    .map(s => ({ id: s.id, name: s.title, video: s.video, seconds: s.duration }))];
}

export function soundtrack(lib, id, scenes, level) {
  const track = tracks(lib).find(t => t.id === id);
  if (!track) return null;
  const total = length(scenes);
  const turn = scenes.findIndex((s,i) => i > 0 && s.beat === "Home");
  const anchor = turn > 0 ? length(scenes.slice(0, turn)) : total * .6;
  const lift = track.lifts?.filter(l => l.t >= anchor && l.t - anchor + total <= track.seconds)
    .sort((a,b) => b.by - a.by)[0];
  return { id, level: level ?? (scenes.every(s => s.mute) ? -18 : -25), offset: lift ? +(lift.t - anchor).toFixed(3) : 0 };
}

export function musicFields(lib, doc) {
  const choices = tracks(lib);
  return `<label class="field">Track<select data-edit="track">
    ${options([["","No music"],...choices.map(t => [t.id, t.name])], doc.bed?.id || "")}</select></label>
    <label class="field">Level<select data-edit="volume">
    ${options([["-29","Low"],["-25","Under speech"],["-21","Medium"],["-18","Music only"]], String(doc.bed?.level || -25))}</select></label>
    <p class="meta">${choices.length ? "The track fades in and out. A short track repeats to the end." : "Import an audio file to use it under the film."}</p>
    ${doc.bed?.offset ? `<p class="meta">Starts ${esc(doc.bed.offset)}s into the track to bring the music up at the turn.</p>` : ""}`;
}

export function bedPlayer(lib, film, total) {
  if (!film.bed) return;
  const track = tracks(lib).find(t => t.id === film.bed.id);
  if (!track) return;
  const bed = new Audio(track.video);
  const gain = Math.min(1, 10 ** ((film.bed.level - (track.lufs ?? -16)) / 20));
  bed.loop = true;
  return (at, playing) => {
    if (!playing) return bed.pause();
    const target = (at + film.bed.offset) % track.seconds;
    if (Math.abs(bed.currentTime - target) > .14) bed.currentTime = target;
    bed.volume = gain * Math.max(0, Math.min(1, at / .4, (total - at) / Math.min(total / 4, 2)));
    if (bed.paused && !bed.error) bed.play().catch(() => {});
  };
}
