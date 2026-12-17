import { $, act, esc, heading, icon, link } from "./ui.js";

export function onboarding(c) {
  const base = c.projectUrl || location.href;
  const guide = new URL("/field/start.md", base).href;
  const prompt = `Read ${guide} and help me make a first cut in Ashfall. Ask me where my footage is and what story I want to tell.`;
  return heading("Get started with your footage", c.view === "start" ? link("Back to Home", "#home", "plain") : "") +
    `<div class="start-guide stack">
      <section class="panel">
        <div class="panel-h"><h2>Start with your agent</h2></div>
        <div class="panel-b stack">
          <p class="copy">Paste this into Codex, Claude Code or another agent on this computer. Keep Ashfall open.</p>
          <div class="prompt-box"><p id="agent-prompt">${esc(prompt)}</p>
            ${act("Copy prompt", "copyPrompt", "", "primary", "copy")}</div>
          <p class="meta" role="status" id="copy-result">Your agent will ask about the shoot and bring back a cut you can edit.</p>
        </div>
      </section>
      <section class="preparation stack">
        <h2>Prepare your material</h2>
        <dl>
          <dt>Footage</dt>
          <dd>Keep videos in one folder, with any subfolders by camera or filming day intact.</dd>
          <dt>Telegram chats</dt>
          <dd>If you use Telegram, export chats as JSON into a separate folder. Give each chat its own subfolder with <code>result.json</code> and its media.</dd>
          <dt>Original files</dt>
          <dd>Leave filenames and metadata intact. Filenames help match clips to messages. Camera timestamps and GPS data can tell Ashfall when and where you filmed.</dd>
        </dl>
      </section>
    </div>`;
}

export async function copyPrompt(button) {
  const commands = button.dataset.id === "commands";
  const setup = button.dataset.id === "setup";
  const text = $(commands ? "#setup-commands" : setup ? "#setup-prompt" : "#agent-prompt");
  const result = $(commands ? "#commands-result" : setup ? "#setup-result" : "#copy-result");
  try {
    await navigator.clipboard.writeText(text.textContent);
    if (!button.isConnected) return;
    if (commands || setup) {
      const other = $(commands ? "#setup-result" : "#commands-result");
      if (other) {
        other.textContent = "";
        other.previousElementSibling.innerHTML = icon("copy") + (commands ? "Copy prompt" : "Copy commands");
      }
    }
    button.innerHTML = icon("check") + "Copied";
    result.textContent = commands ? "Paste into a terminal in the Ashfall folder." : "Paste into your agent to start the conversation.";
  } catch {
    if (!text.isConnected) return;
    const range = document.createRange();
    range.selectNodeContents(text);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    result.textContent = (commands ? "Commands" : "Prompt") + " selected. Press ⌘C or Ctrl+C to copy.";
  }
}
