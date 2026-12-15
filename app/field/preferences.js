import { esc, options, panel } from "./ui.js";
import { resolve, shotAt } from "./library.js";
import { plansFor, recut, retainLocks } from "./adaptive.js";
import { api } from "./workspace.js";

export const personal = "My edits";
const touches = (a,b) => (a.source || a.shot) === (b.source || b.shot) &&
  (Math.min(a.out,b.out) > Math.max(a.in,b.in) || (a.order != null && a.order === b.order));

export async function preferences(c) {
  if (c.settings.memory === "off") return null;
  try {
    return await api("preferences");
  } catch {
    return null; // A missing history never holds up a first cut.
  }
}

export function memoryPanel(c) {
  const m = c.memory;
  const rhythm = m?.rhythm;
  const usage = c.settings.memory === "off" ? "New cuts use the workspace settings." :
    !m ? "No editing history available." :
    rhythm.opening ? `${m.count} edits · Typical holds of ${rhythm.opening}s at the start, ${rhythm.middle}s in the middle and ${rhythm.ending}s at the end.` :
    "Three retimed cuts are enough to suggest a rhythm.";
  return panel("Editing preferences", `<select aria-label="Learn from edits" data-edit="memory">${options([
    ["on","Offer a cut based on my edits"], ["off","Ignore earlier edits"]], c.settings.memory || "on")}</select>
    <p class="copy" id="memory-summary">${esc(usage)}</p>
    <p class="meta">Timing can carry across films. Shot choices and wording stay with the same story. Undoing an edit removes its influence.</p>`);
}

// Only the latest changed version of this story can suggest words or footage.
// Never transfer words by visual similarity, or edits across unrelated imports.
export function recall(lib, items, signal) {
  if (!signal) return items;
  const edited = [];
  for (const item of items) {
    if (signal.removed.some(old => touches(old,item.scene))) continue;
    const pick = signal.picked.find(s => touches(s,item.scene));
    const shot = pick && resolve(lib,pick);
    if (!shot || pick.out > shot.duration + .05) { edited.push(item); continue; }
    edited.push({ ...item, scene:structuredClone(pick), retained:true });
  }
  const opening = signal.opening;
  if (opening && resolve(lib,opening)) {
    const i = edited.findIndex(t => touches(t.scene,opening));
    if (i >= 0) {
      const item = edited.splice(i,1)[0];
      edited.unshift({...item,scene:structuredClone(opening),retained:true});
    }
  }
  const kept = [];
  for (const item of [...edited].sort((a,b)=>Number(!!b.retained)-Number(!!a.retained))) {
    if (!kept.some(t=>touches(t.scene,item.scene))) kept.push(item);
  }
  return edited.filter(t=>kept.includes(t)).map((item,i)=>({...item,
    role:!i ? "Opening" : i === kept.length-1 ? "Ending" : item.scene.beat || "Scene",
    hit:{...item.hit,poster:shotAt(lib,item.scene)?.poster}}));
}

export function withPreferences(c, lead, hits, target, rules, history) {
  const plans = plansFor(c.lib, lead, hits, target, rules);
  if (!history) return plans;
  const signal = lead.film && history.edits.find(e => e.origin === lead.film.id);
  const { middle, ...rhythm } = history.rhythm;
  if (!signal && !middle) return plans;
  const style = { ...rules, ...rhythm, middle };
  const base = plansFor(c.lib, lead, hits, target, style).Emotional;
  const result = recall(c.lib, base, signal);
  if (result.length) plans[personal] = result;
  return plans;
}

export function rememberRebuild(lib, doc, items, history, target, rules) {
  const signal = history?.edits.find(e => e.id === doc.id);
  const updated = recall(lib,items,signal);
  const protectedItems = new Set(updated.filter(t => t.retained && !t.scene.locked).map(t=>t.scene));
  const combined = retainLocks(doc.scenes, updated.map(t=>t.scene));
  const fresh = combined.map(s=>protectedItems.has(s) ? {...s, locked:true,softLock:true} : s);
  return recut(lib, fresh, target, rules).map(s=>{
    if (!s.softLock) return s;
    const {locked,softLock,...scene}=s;
    return scene;
  });
}
