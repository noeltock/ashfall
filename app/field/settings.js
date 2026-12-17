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

function finder(s) {
  return band("Related words", "Group words with similar meanings. Suggestions change when you next open a film.",
    field("One group per line", "aliases", s.aliases, 5, "shelter kennel refuge\nvan minibus car")) +
    band("Picture cues", "Tell Match frames what to look for when a phrase appears in your script.",
      field("Phrase = picture to find", "cues", s.cues, 3, "supplies = hands unloading bags from a truck"));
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
    <pre class="commands" id="agent-prompt">${esc(prompt)}</pre>
    <div class="cluster">${act("Copy prompt","copyPrompt","","sm","copy")}<span role="status" class="meta" id="copy-result"></span></div>` +
    (key === "pictures" ? `<p>For a source checkout, run these commands from the Ashfall folder. Reload Settings and choose Index imports.</p>
      <pre class="commands">python3 -m venv ~/.ashfall/tools/venv
~/.ashfall/tools/venv/bin/python -m pip install -r requirements-vision.txt
python3 -m ashfall.field_vision --install</pre>` : ""));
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
