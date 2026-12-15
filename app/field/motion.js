// Each sample covers one interval, with motion relative to the preceding one.
// Skip the first delta inside a trim. The picture it compares against is off screen.
export function reading(shot, start, end) {
  const { step, motion, level, silence = [] } = shot?.frameInfo || {};
  if (!motion?.length || !step || end <= start) return null;
  const first = Math.max(0, Math.floor(start / step));
  const last = Math.min(motion.length, Math.ceil(end / step));
  let still = 0, frozen = 0, flat = 0, fast = 0, action = 0, jumps = 0;
  for (let i = first; i < last; i++) {
    const [light, edges, change, area] = motion[i];
    if (light < 9 || light > 247 || edges < 3) flat++;
    if (i === first) continue;
    if (change < 1) frozen = Math.max(frozen, ++still);
    else still = 0;
    if (change > 38 && area > 35) fast++;
    if (change > 55 && area > 50) jumps++;
    if (change >= 3 && change <= 28) action++;
  }
  const n = last - first;
  if (n <= 0) return null;
  const quiet = silence.reduce((s, [a,b]) => s + Math.max(0, Math.min(b, end) - Math.max(a, start)), 0);
  const penalty = (flat * 3 + fast * 2 - action * .23) / n + jumps * .35 +
    (shot.kind !== "Photo" && frozen * step >= 1 ? frozen / n * 2 : 0);
  return { flat: flat / n, fast: fast / n, frozen: frozen * step, jumps, penalty, level, quiet };
}

export function describeMotion(shot, scene) {
  const r = reading(shot, scene.in, scene.out);
  if (!r) return "";
  const picture = r.flat > .18 ? "Little visible detail" : r.frozen >= 1.25 ? "Held frame" :
    r.fast > .22 ? "Fast movement" : r.jumps ? "Abrupt picture change" : "Steady passage";
  return [picture, r.level == null ? "No sound measured" : "Clip average " + Math.round(r.level) + " dB",
    r.quiet >= .8 && r.quiet.toFixed(1) + "s quiet"].filter(Boolean).join(" · ");
}

// Search locally around the intended moment. Never drift across an edit,
// lose the selected frame or extend outside an editor's chosen window.
export function settle(shot, at, lo, hi, start, span) {
  const info = shot.frameInfo;
  if (!info?.motion || span < 1) return start;
  const a = Math.max(lo, at - span + .18, start - 2);
  const b = Math.min(hi - span, at - .18, start + 2);
  let best = start, cost = reading(shot, start, start + span)?.penalty ?? Infinity;
  for (let t = a; t <= b + .0001; t += Math.max(info.step, .25)) {
    const score = reading(shot, t, t + span)?.penalty + .075 * Math.abs(t - start);
    if (score < cost - .01) { best = t; cost = score; }
  }
  return best;
}
