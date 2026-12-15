// Times, written one way per context (docs/DESIGN.md, "Writing"):
//   mmss      0:05      lengths, list rows, transcript and chat timestamps, anything read at a glance
//   clock     0:05.3    the cut page: where a scene starts or ends, to a tenth
//   timecode  00:05.12  frame-accurate editing (Inbox highlights, Studio): seconds and the frame within the second
const pad = (n) => String(n).padStart(2, "0");

export function mmss(t) {
  const s = Math.max(0, Math.round(t || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

export function clock(t) {
  const d = Math.max(0, Math.round((t || 0) * 10));
  return `${Math.floor(d / 600)}:${pad(Math.floor(d / 10) % 60)}.${d % 10}`;
}

export function timecode(t, fps) {
  const n = Math.round(Math.max(0, t || 0) * fps);
  const s = Math.floor(n / fps);
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}.${pad(n - s * fps)}`;
}
