<p align="center"><img src="media/icon.png" width="128" alt="Agents Window Bridge for Claude icon"></p>

# Agents Window Bridge for Claude

Use your **Claude subscription** (Pro, Max, Team, Enterprise) in the VS Code **Agents window**:
one-click sign-in, Claude Code–style **effort** and **Ultracode** controls, and a button that opens
the Agents window on your current folder with its Claude Code sessions.

*Not affiliated with or endorsed by Anthropic or Microsoft. Claude is a trademark of Anthropic.*

## Download

Get the latest `.vsix` from **[Releases](https://github.com/KhumamAlzagim/agents-window-claude-bridge/releases/latest)**,
then install it:

```powershell
code --install-extension agents-window-claude-bridge-<version>.vsix
```

Or in VS Code: **Extensions** view → **…** menu → **Install from VSIX…**.

Requires VS Code 1.149 or later.

## Sign in (once)

Click **Agents ⚠** in the status bar, then **Sign In to Claude**. Claude's sign-in page opens in your
browser; sign in. Nothing to copy or paste, no restart. Your Claude models (Opus, Fable, Sonnet,
Haiku) then appear in the Agents window when you pick the **Claude** harness.

Behind the scenes the extension runs Claude Code's own `claude setup-token` in an invisible console
(VS Code's bundled terminal library), saves the resulting long-lived token as
`CLAUDE_CODE_OAUTH_TOKEN` in the `env` block of `~/.claude/settings.json` (the workaround from
[microsoft/vscode#350538](https://github.com/microsoft/vscode/issues/350538)), and restarts VS Code's
local agent host so the Claude harness picks it up.

## Model, effort and Ultracode

* **Model and effort:** pick them in the Agents window itself: model name next to the send button →
  **Anthropic** tab → the model, and its **High ›** submenu for effort.
* **Ultracode:** run **Claude: Toggle Ultracode for New Claude Sessions** from the Command Palette.
  It sets `"ultracode": true` in `~/.claude/settings.json`, so it also applies to other Claude Code
  apps on this PC.

Why not inside the Anthropic tab? The Agents window's model menu only draws effort and context-size
options; anything else a harness offers is dropped, and that UI is part of VS Code's own
(checksummed) code. A slider-style effort control and an Ultracode row there need a change in VS Code.

## Open the Agents window on this folder

Click **Agents (N)** in the status bar or press `Ctrl+Alt+Shift+A`. N is the number of this folder's
Claude Code sessions from the last 30 days (the most the Agents window shows); they appear in its
*External* section. If some are older than 7 days, the extension offers to set
`chat.agentSessions.showExternal` to `last30Days`.

## Things to know

* The token is stored in plain text in `~/.claude/settings.json` and is valid for a year.
  **Sign Out of Claude** removes it; you can also revoke it at claude.ai. Before its first change,
  the extension saves a backup next to the file (`settings.json.before-claude-agents-launcher`).
* Using a subscription token with VS Code's Claude harness isn't documented by VS Code or Anthropic;
  a VS Code update could change it. Usage counts against your plan's limits.
* Sign-in is tested on Windows.

## Build

No Node.js needed:

```powershell
powershell -ExecutionPolicy Bypass -File build-vsix.ps1
code --install-extension agents-window-claude-bridge-<version>.vsix
```

`media/make-icon.ps1` redraws the icon. See [CONTRIBUTING.md](CONTRIBUTING.md) to contribute.
