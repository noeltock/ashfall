import { $, act, countLabel, esc, field, link, tabs } from "./ui.js";
import { dialog } from "./dialogs.js";
import { shelfPanel } from "./knowledge.js";
import { memorySummary, preferences } from "./preferences.js";

// Short edge in preview pixels, as in field_render.SIZES.
const frames = { "16:9": [1280,720], "4:5": [720,900], "9:16": [720,1280], "1:1": [720,720] };

function dimensions(s) {
  const scale = s.quality === "full" ? 1.5 : 1;
  return (frames[s.ratio] || frames["16:9"]).map(n => n * scale).join(" × ") + " px";
}

function band(title, help, body) {
  return `<section class="setting-band"><div><h2>${title}</h2><p class="meta">${help}</p></div>
    <div class="stack">${body}</div></section>`;
}

function choices(title, key, values, current, extra = "") {
  const items = Object.entries(values).map(([value, name]) => {
    let shape = "";
    if (key === "ratio") {
      const [w,h] = frames[value], scale = Math.min(44/w, 32/h);
      shape = `<span aria-hidden="true"><i style="width:${w*scale}px;height:${h*scale}px"></i></span>`;
    }
    return `<label><input type="radio" name="${key}" data-edit="${key}" value="${value}"${String(current) === value ? " checked" : ""}>${shape}${name}</label>`;
  });
  return `<fieldset class="value-group"><legend>${title}</legend><div class="cluster">
    <div class="value-options choices-${key}">${items.join("")}</div>${extra}</div></fieldset>`;
}

function editing(c) {
  const s = c.settings;
  return band("New films", "Existing films keep their frame, export size and brief.",
    choices("Frame", "ratio", Object.fromEntries(Object.keys(frames).map(r => [r,r])), s.ratio || "16:9") +
    choices("Export size", "quality", { preview: "Preview", full: "Full size" }, s.quality || "preview",
      `<output class="mono" id="dimensions">${dimensions(s)}</output>`) +
    field("Default brief", "brief", s.brief, 2, "Who is the film for, and what should they take away?")) +
    band("Shot suggestions", "Used when Ashfall finds footage or suggests a cut.",
      choices("Suggested shot length", "shotLength", { 3:"3 s", 5:"5 s", 8:"8 s", 12:"12 s", 20:"20 s" }, s.shotLength || 5) +
      `<div class="memory-row"><div><label for="past-edits">Use my past edits</label>
        <p id="memory-summary" class="meta">${esc(memorySummary(c))}</p></div>
        <span class="preference-switch"><input id="past-edits" type="checkbox" role="switch" data-edit="memory"
          aria-describedby="memory-summary" ${s.memory === "off" ? "" : "checked"}><i></i></span></div>`);
}

function workspace(c) {
  const s = c.settings;
  return band("Workspace", c.archive ? "Studio drafts stay separate from the connected archive." : "Files and edits stay in this workspace.",
    field("Workspace name", "title", s.title, 0, "My workspace") +
    `<div>${field("Default location", "place", s.place, 0, "Town or region")}<p class="meta">Fills in the location when you import footage.</p></div>`) +
    band("Editing notes", "Keep project notes with your films.", shelfPanel(c) +
      `<div>${act("Download workspace notes", "exportNotes", "", "sm")}</div>`);
}

// Keep untouched rows byte-for-byte, including older notes and spacing.
function ruleRow(key, text) {
  const cue = key === "cues";
  const parts = cue ? text.match(/^([^=]*)=([^=]*)$/) : null;
  const input = (name, value, hint) => `<input aria-label="${name}" placeholder="${hint}" value="${esc(value)}">`;
  const fields = !cue ? input("Related words", text, "shelter kennel refuge") :
    parts || !text ? input("Script phrase", parts?.[1].trim(), "supplies") +
      input("Picture to find", parts?.[2].trim(), "Hands unloading bags from a truck") :
      input("Original picture cue", text, "Phrase = picture");
  return `<div class="rule-row" data-original="${esc(text)}">${fields}
    <button type="button" class="button sm ghost" data-rule="remove" aria-label="Remove ${cue ? "cue" : "group"}">×</button></div>`;
}

function rules(s, key) {
  const cue = key === "cues";
  const rows = (s[key] || "").split("\n").map(line => ruleRow(key, line)).join("");
  return `<div class="rules stack" data-rules="${key}">
    <div class="rule-head">${cue ? "<span>Script phrase</span><span>Picture to find</span>" : "<span>Words in this group</span>"}</div>
    <div class="rule-list">${rows}</div>
    <div class="cluster"><button class="button sm" data-rule="add">+ Add ${cue ? "cue" : "group"}</button>
      <button class="button sm ghost" data-rule="bulk">Edit as text</button></div></div>`;
}

function finder(s) {
  return band("Related words", "Group words with similar meanings. Suggestions change when you next open a film.", rules(s, "aliases")) +
    band("Picture cues", "Tell Match frames what to look for when a phrase appears in your script.", rules(s, "cues"));
}

function saveRules(c, root) {
  c.settings[root.dataset.rules] = [...root.querySelectorAll(".rule-row")].map(row => row.dataset.original).join("\n");
  c.store.edit(c.settings);
}

export function editRule(c, el) {
  const row = el.closest(".rule-row");
  row.dataset.original = [...row.querySelectorAll("input")].map(input => input.value).join(" = ");
  saveRules(c, el.closest(".rules"));
}

export function ruleAction(c, button) {
  const root = button.closest(".rules"), key = root.dataset.rules, list = root.querySelector(".rule-list");
  if (button.dataset.rule === "bulk") {
    const cue = key === "cues";
    dialog(cue ? "Edit picture cues" : "Edit related words",
      field(cue ? "One pair per line, e.g. supplies = hands unloading bags" : "One group per line, e.g. shelter kennel refuge",
        "lines", c.settings[key], 10), "Apply changes", () => {
        const value = $("#sheet textarea").value;
        if (value !== (c.settings[key] || "")) {
          root.querySelector(".restore-rule")?.remove();
          c.settings[key] = value;
          c.store.edit(c.settings);
          list.innerHTML = value.split("\n").map(line => ruleRow(key, line)).join("");
        }
      });
    return;
  }
  if (button.dataset.rule === "add") {
    list.insertAdjacentHTML("beforeend", ruleRow(key, ""));
    list.lastElementChild.querySelector("input").focus();
    return;
  }
  const row = button.closest(".rule-row");
  const previous = row.previousElementSibling;
  row.remove();
  saveRules(c, root);
  const add = root.querySelector('[data-rule="add"]');
  add.focus();
  root.querySelector(".restore-rule")?.remove();
  const undo = document.createElement("button");
  undo.className = "button sm restore-rule";
  undo.textContent = "Undo removal";
  undo.onclick = () => {
    if (previous?.isConnected) previous.after(row);
    else list.prepend(row);
    saveRules(c, root);
    row.querySelector("input").focus();
    undo.remove();
  };
  add.parentElement.append(undo);
}
const setup = {
  pictures: ["Picture search", "Set up Ashfall’s local picture search for this installation. Check the Python environment and available storage first. Ask before downloading models. Verify it works and show me how to index my imports."],
  director: ["Local director", "Check my Ashfall installation for local director support. Find any compatible local vision models already available. Help me connect one and verify it. Ask before downloading anything."],
  media: ["FFmpeg and FFprobe", "Check whether Ashfall can run FFmpeg and FFprobe in this environment. Help me make both available and verify importing and exporting. Ask before installing anything."]
};

function capability(key, status, description, ready, actions = "") {
  return `<div><div class="cluster"><strong>${setup[key][0]}</strong><span class="meta push">${ready ? "✓ " : ""}${status}</span></div>
    <p class="meta">${description}</p>${ready ? actions : `<button type="button" class="button sm" data-setup="${key}">View setup instructions</button>`}</div>`;
}

function computer(c) {
  const info = c.pictures;
  return band("Media tools", "Used for imports and exports.", capability("media", c.ffmpeg ? "Ready" : "Unavailable",
    "Read media details and convert files for editing.", c.ffmpeg)) +
    band("Optional tools", "These run locally. You can keep editing without them.",
      capability("pictures", !info ? "Status unavailable" : info.installed ? countLabel(info.sources.length, "source") + " indexed" : "Not installed",
        "Find a shot by what’s in the frame, even without captions.", info?.installed,
        `<div class="cluster">${act("Index imports","indexPictures","","sm")}${link("Discover →","#discover","plain")}</div>`) +
      capability("director", c.director ? "Ready" : "Not connected",
        "Suggest cuts from picture sequences and review exports.", c.director));
}

export function settings(c) {
  c.doc = c.settings;
  return `<div class="settings"><h1>Settings</h1>${tabs("preferences", "Settings", {
    editing: ["Editing", editing(c)], workspace: ["Workspace", workspace(c)],
    finder: ["Shot finder", finder(c.settings)], tools: ["This computer", computer(c)]
  }, c.params.tab)}</div>`;
}

export function showSetup(key) {
  const [name, prompt] = setup[key];
  dialog(name, `<p>Paste this into your agent to check this computer.</p>
    <pre class="commands" id="setup-prompt">${esc(prompt)}</pre>
    <div class="cluster">${act("Copy prompt","copyPrompt","setup","sm","copy")}<span role="status" class="meta" id="setup-result"></span></div>` +
    (key === "pictures" ? `<p>If you use uv, run these commands in the Ashfall folder to download the model. Reload Settings and choose Index imports.</p>
      <pre class="commands" id="setup-commands">python3 -m venv ~/.ashfall/tools/venv
~/.ashfall/tools/venv/bin/python -m pip install -r requirements-vision.txt
uv run --locked python -m ashfall.field_vision --install</pre>
      <div class="cluster">${act("Copy commands","copyPrompt","commands","sm","copy")}<span role="status" class="meta" id="commands-result"></span></div>` : ""));
}

export function updateSetting(c, key) {
  if (key === "quality" || key === "ratio") $("#dimensions").textContent = dimensions(c.settings);
  if (key === "title") $(".crumbs a").textContent = c.settings.title || "My workspace";
  if (key !== "memory") return;
  const summary = $("#memory-summary");
  summary.textContent = memorySummary(c);
  preferences(c).then(data => {
    if (!summary.isConnected || c.settings.memory === "off") return;
    c.memory = data;
    summary.textContent = memorySummary(c);
  });
}
