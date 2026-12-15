import { $, act, esc, heading, icon, link } from "./ui.js";

export function onboarding(c) {
  const base = c.projectUrl || location.href;
  const guide = new URL("/field/start.md", base).href;
  const prompt = `Read ${guide} and help me make a first cut in Ashfall. Ask me where my footage is and what story I want to tell.`;
  const manual = c.projectUrl ? link("Open your project", c.projectUrl) :
    c.sample ? act("Create project", "newProject") : act("Import files", "import");
  return heading("Get started with your footage", c.view === "start" ? link("Back to Home", "#home", "plain") : "") +
    `<div class="start-guide stack">
      <section class="panel">
        <div class="panel-h"><h2>Use an agent</h2><span class="tag accent">Recommended</span></div>
        <div class="panel-b stack">
          <p class="copy">Paste this into Codex, Claude Code or another agent on this computer. Keep Ashfall open.</p>
          <div class="prompt-box"><p id="agent-prompt">${esc(prompt)}</p>
            ${act("Copy prompt", "copyPrompt", "", "primary", "copy")}</div>
          <p class="meta" role="status" id="copy-result">Your agent will ask about the shoot and bring back a cut you can edit.</p>
        </div>
      </section>
      <section class="manual-start stack">
        <h2>Edit without an agent</h2>
        <ol class="copy">
          ${c.sample ? `<li>${c.projectUrl ? "Open your project." : "Create a project to keep your footage separate from the sample."}</li>` : ""}
          <li>Import your clips. You can include subtitles or a Telegram export.</li>
          <li>In <strong>Library</strong>, mark a moment and choose <strong>Keep</strong>. Repeat for each shot.</li>
          <li>Choose <strong>Cut from selects</strong> to assemble your first cut.</li>
        </ol>
        <div class="cluster">${manual}${c.sample ? "" : act("Start a script", "newFilm")}</div>
      </section>
    </div>`;
}

export async function copyPrompt(button) {
  const text = $("#agent-prompt");
  const result = $("#copy-result");
  try {
    await navigator.clipboard.writeText(text.textContent);
    button.innerHTML = icon("check") + "Copied";
    result.textContent = "Paste into your agent to start the conversation.";
  } catch {
    if (!text.isConnected) return;
    const range = document.createRange();
    range.selectNodeContents(text);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    result.textContent = "Prompt selected. Press ⌘C or Ctrl+C to copy.";
  }
}
