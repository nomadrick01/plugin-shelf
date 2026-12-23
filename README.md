<div align="center">

<img src="assets/logo.svg" width="84" height="84" alt="Plugin Shelf logo" />

# Plugin Shelf

**Switch Antigravity plugins per project — right inside your side panel.**

Lightweight, local-first, and built as a native Antigravity MCP App. No separate desktop app, no background daemon, no external CDN requests.

![Antigravity](https://img.shields.io/badge/Antigravity-MCP_App-2563eb?style=flat-square)
![Node](https://img.shields.io/badge/Node.js-20%2B-16a34a?style=flat-square)
![License](https://img.shields.io/badge/License-MITNC--1.0-dc2626?style=flat-square)

<br />

<img src="assets/demo.gif" width="800" alt="Plugin Shelf demo showing per-project toggles, plugin inspector, presets, and custom library folders" />

</div>

---

## Why Plugin Shelf?

Antigravity's built-in plugin toggles are global: turning on a video or content plugin activates it in every workspace. **Plugin Shelf** gives you a clean, responsive panel inside Antigravity so each project loads only the plugins it actually needs.

- **Native & lightweight** — Runs as a single-file MCP App UI inside Antigravity's side pane. No Electron wrapper, no extra window, no external programs.
- **True per-project isolation** — Writes each project's native `.agents/plugins.json` (`entries` + `include_only`) while preserving any unrelated entries and `inherits`.
- **Automatic theme sync** — Adapts live between Antigravity's light and dark themes with zero manual configuration.
- **Custom library folders** — Add any local plugin folder alongside the default shelf directory; plugins inside are discovered automatically and grouped cleanly in `.agents/plugins.json`.
- **Native folder picker** — Type a path, paste it, or click the browse button to pick a project folder with your OS file dialog.
- **Reusable presets** — Save, edit, and apply named plugin sets (e.g., *Creator Studio*, *Web App*) across projects in one click.
- **Built-in inspector** — Inspect each plugin's manifest, skills, agents, rules, hooks, and MCP servers with automatic secret redaction (env key names only, never values).
- **Safe by design** — Never reads or modifies `~/.gemini/config/config.json`. Atomic writes, symlink-safe removal, self-protection, and optional `.git/info/exclude` toggling.

---

## Quick Start

```bash
git clone https://github.com/nomadrick01/plugin-shelf.git
cd plugin-shelf
npm install
npm run build
ln -s "$(pwd)" ~/.gemini/config/plugins/plugin-shelf
```

Restart or refresh Antigravity, then open the side pane **`+`** menu and choose **Plugin Shelf**.

> **Tip:** To keep `.agents/plugins.json` untracked in a repository without touching its `.gitignore`, open the project menu in Plugin Shelf and toggle **Hide `.agents/plugins.json` from git** (updates `.git/info/exclude`).

---

## How It Works

1. **Keep global plugins minimal** — Plugins you want to switch per project live in your shelf library (`~/.gemini/plugin-shelf/library` by default) or any custom library folder you add in the **Library** tab.
2. **Add a project** — Use the header dropdown to paste a path or browse with the native folder dialog.
3. **Toggle plugins or apply a preset** — Plugin Shelf atomically updates `<project>/.agents/plugins.json`:

```json
{
  "entries": [
    {
      "path": "~/.gemini/plugin-shelf/library",
      "include_only": ["cheat-on-content", "hyperframes"]
    },
    {
      "path": "~/Workspace/my-plugins",
      "include_only": ["book-to-skill"]
    }
  ]
}
```

When all shelf plugins are turned off for a project and no other entries or `inherits` exist, `.agents/plugins.json` is removed cleanly.

---

## Configuration

All paths can be overridden with environment variables:

| Variable | Description | Default |
| --- | --- | --- |
| `PLUGIN_SHELF_DATA_DIR` | Directory for `state.json` | `~/.gemini/plugin-shelf` |
| `PLUGIN_SHELF_LIBRARY_DIR` | Default shelf library directory | `~/.gemini/plugin-shelf/library` |
| `PLUGIN_SHELF_GLOBAL_DIR` | Global Antigravity plugins directory | `~/.gemini/config/plugins` |
| `PLUGIN_SHELF_APP_HTML` | Path to `dist/ui/index.html` for UI iteration | `${PLUGIN_ROOT}/dist/ui/index.html` |

---

## Development

```bash
npm run typecheck    # Type-check UI, shared types, and server
npm run build:ui     # Bundle single-file UI -> dist/ui/index.html
npm run build:server # Compile MCP server -> dist/
npm run build        # Build both UI and server
npm test             # Run unit tests (Vitest)
```

### Project Layout

```text
plugin-shelf/
├── plugin.json         # Antigravity plugin manifest
├── mcp_config.json     # MCP server registration
├── assets/             # Logo and README demo GIF
├── src/
│   ├── shared/         # Shared TypeScript contracts
│   ├── server/         # MCP server, scanner, inspector, mover, folder picker
│   └── ui/             # Single-file React side panel (host-themed, animated)
└── tests/              # Unit tests for storage, scanning, moving, and inspection
```

---

## Safety Notes

- Never accesses `~/.gemini/config/config.json`.
- Uses atomic temp-file + rename writes for `state.json`, `.agents/plugins.json`, and `.git/info/exclude`.
- Refuses to overwrite malformed `.agents/plugins.json` files.
- Protects `plugin-shelf` from moving or removing itself.
- Unlinks symlinks without deleting target repositories, and checks conflicts with `lstat` (including broken symlinks).
- Redacts MCP server environment variable values in the inspector (key names only).

---

## License

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) (`LicenseRef-MITNC-1.0`).
