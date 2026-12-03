# Contributing

Thanks for helping improve Agents Window Bridge for Claude!

## How to contribute

1. Fork the repository and create a branch from `main`.
2. Make your change. Keep each pull request focused on one thing.
3. Build and try it in VS Code:

   ```powershell
   powershell -ExecutionPolicy Bypass -File build-vsix.ps1
   code --install-extension agents-window-claude-bridge-<version>.vsix --force
   ```

   Then run **Developer: Restart Extension Host** (or reload the window) and check your change.
4. Never commit credentials: no tokens, API keys, `settings.json` files or personal paths.
5. Open a pull request that explains what changed and why.

For bugs or ideas, open an issue first so we can discuss it.

## Commit messages

Commits follow the [Odoo guidelines](https://www.odoo.com/documentation/master/contributing/development/git_guidelines.html):

```
[TAG] module: short summary (about 50 characters)

Longer explanation of what changed and why, wrapped at about
72 characters. Lists are fine:

- first change
- second change
```

Start every message with one of these tags:

| Tag | Use it for |
|---|---|
| `[ADD]` | New features, modules or files |
| `[IMP]` | Improvements or changes to existing behavior |
| `[FIX]` | Bug fixes |

Use `agents_window_bridge` (or a narrower area such as `login` or `sessions`) as the module.
Write the summary in the imperative ("add", "fix", not "added", "fixes").

Examples:

```
[ADD] login: one-click Claude sign-in
[IMP] sessions: show sessions from the last 30 days
[FIX] login: keep the saved token when tests clean up temp dirs
```
