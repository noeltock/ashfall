import { $, clock, esc, options } from "./ui.js";
import { dialog, film } from "./dialogs.js";
import { duration, resolve, frameAt } from "./library.js";
import { timeline, fps } from "./timeline.js";

export function framing(c) {
  const { id, rev, saved, ...doc } = c.doc;
  const scenes = structuredClone(doc.scenes);
  const rows = timeline(scenes).filter(({scene}) => {
    const shot = resolve(c.lib, scene);
    return shot && shot.kind !== "Audio" && duration(scene) > 0;
  });
  if (!rows.length) throw new Error("Add a picture to check framing.");
  let n = Math.max(0, rows.findIndex(r => r.index === c.index));
  dialog("Check framing", `<div class="cluster">
    <select aria-label="Film frame" id="frame-shape">${options(["16:9","4:5","9:16","1:1"], doc.ratio)}</select>
    <button type="button" class="button sm push" id="back-shot">Previous</button>
    <select aria-label="Shot" id="framed-shot">${options(rows.map(({index,start}, i) =>
      [i, "Shot " + (index + 1) + " · " + clock(start / fps)]), n)}</select>
    <button type="button" class="button sm" id="next-shot">Next</button>
    </div><div class="stack" id="framing"></div>`, "Create a copy", () => {
      const ratio = $("#frame-shape").value;
      film(c, { ...doc, scenes, parent: doc.parent || id, ratio,
        title: (doc.title || "Untitled film") + " · " + ratio }, "Cut", rows[n].index);
    });
  const root = $("#framing"), shape = $("#frame-shape"), picker = $("#framed-shot");
  function show(i) {
    n = i;
    picker.value = String(n);
    $("#back-shot").disabled = n === 0;
    $("#next-shot").disabled = n === rows.length - 1;
    const s = rows[n].scene, shot = resolve(c.lib, s);
    const disabled = s.locked ? "disabled" : "";
    const span = duration(s), edge = Math.min(.12, span * .1);
    const frames = [edge, span / 2, span - edge].map((offset, j) =>
      `<div><div class="composition"><img alt="Preview unavailable" src="${esc(frameAt(shot, s.in + offset))}"></div>
      <span class="meta">${["Start","Middle","End"][j]} · ${clock(rows[n].start / fps + offset)}</span></div>`).join("");
    root.innerHTML = `<p class="copy">${esc(s.line || s.label || shot.title)}</p>
      <div class="triptych">${frames}</div>
      <div class="cluster">
        <select aria-label="Picture fit" id="picture-fit" ${disabled}>${options([["fit","Fit"],["fill","Fill"]], s.fit || "fit")}</select>
        <span class="meta" id="framing-note"></span>
      </div>
      <input aria-label="Position within frame" type="range" min="0" max="1" step=".01" value="${s.crop ?? .5}" ${disabled}>
      <p class="meta">${s.locked ? "This shot is locked. " : ""}The frame applies to the film. Fit and position apply to this shot.</p>`;
    const fit = $("#picture-fit"), slider = $("#framing input");
    function paint() {
      if (!fit.isConnected) return;
      const [w,h] = shape.value.split(":").map(Number);
      const fill = fit.value === "fill";
      const image = root.querySelector("img");
      const aspect = image?.naturalWidth / image?.naturalHeight;
      const loss = Math.round(100 * (1 - Math.min(w/h / aspect, aspect / (w/h))));
      const note = $("#framing-note");
      note.textContent = root.querySelector(".blank") ? "Preview unavailable. Play the shot and try again." :
        !aspect ? "Loading…" : loss < 2 ? "Matches this frame" :
        fill ? `${loss}% cropped · ${aspect > w/h ? "Left to right" : "Top to bottom"}` :
          `Whole picture · Fill would crop ${loss}%`;
      slider.hidden = !fill || !aspect || loss < 2;
      const pos = +slider.value * 100 + "%";
      root.style.setProperty("--shape", w/h);
      root.style.setProperty("--position", pos + " " + pos);
      root.style.setProperty("--sizing", fill ? "cover" : "contain");
    }
    for (const img of root.querySelectorAll("img")) img.onload = img.onerror = paint;
    shape.onchange = paint;
    fit.onchange = () => { s.fit = fit.value; paint(); };
    slider.oninput = () => { s.crop = +slider.value; paint(); };
    paint();
  }
  picker.onchange = () => show(+picker.value);
  $("#back-shot").onclick = () => show(n - 1);
  $("#next-shot").onclick = () => show(n + 1);
  show(n);
}
