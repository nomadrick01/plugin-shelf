# Plugin Shelf

**Plugin Shelf** is an Antigravity MCP App plugin that lets you toggle Antigravity plugins per project using a dedicated shelf library and native `.agents/plugins.json` files.

## Features

- **Per-project plugin toggles** — writes `<project>/.agents/plugins.json` using Antigravity's native `entries` + `include_only` schema while preserving unrelated `entries` and `inherits`. Deletes the file only if it becomes completely empty.
- **Global plugin visibility** — inspects plugins in `~/.gemini/config/plugins/` with safe **Move to Shelf** and **Move to Global** actions. Never reads or modifies `~/.gemini/config/config.json`.
- **Named presets** — save, edit, delete, and apply reusable plugin sets (e.g., `Dev`, `Content`) in `replace` or `merge` mode.
- **Built-in plugin inspector** — inspect a plugin's manifest, skills, agents, rules, hooks, and MCP servers with automatic secret redaction (env key names only, never values).
- **Shelf library manager** — scan local folders for `plugin.json`, import plugins via symlink or copy, and remove entries safely (unlinking symlinks without touching target repositories).
- **Git-friendly defaults** — leaves `.agents/plugins.json` untouched in git; optional per-project toggle updates `<project>/.git/info/exclude` without modifying `.gitignore`.

## Install (Symlink into Antigravity)

```bash
npm install
npm run build
ln -s /Users/elio/Workspace/plugin-shelf ~/.gemini/config/plugins/plugin-shelf
```

Reload Antigravity, then run **Open Plugin Shelf** from the plugin entrypoint or suggested prompts.

## Environment Variable Overrides

| Variable | Purpose | Default |
| --- | --- | --- |
| `PLUGIN_SHELF_DATA_DIR` | Overrides `--data-dir` for `state.json` storage | `~/.gemini/plugin-shelf` |
| `PLUGIN_SHELF_LIBRARY_DIR` | Overrides shelf library directory | `~/.gemini/plugin-shelf/library` |
| `PLUGIN_SHELF_GLOBAL_DIR` | Overrides global plugins directory | `~/.gemini/config/plugins` |
| `PLUGIN_SHELF_APP_HTML` | Overrides path to `dist/ui/index.html` for UI iteration | `${PLUGIN_ROOT}/dist/ui/index.html` |

## Development

```bash
npm run typecheck    # Type-check UI + shared and server + shared
npm run build:ui     # Build single-file UI bundle -> dist/ui/index.html
npm run build:server # Compile Node MCP server -> dist/
npm run build        # Build both UI and server
npm test             # Run Vitest unit tests
```

## Safety Guarantees

- Zero access to `~/.gemini/config/config.json`.
- Atomic temp-file + rename writes for `state.json`, `.agents/plugins.json`, and `.git/info/exclude`.
- Self-protection prevents moving or removing `plugin-shelf` itself.
- Strict plugin ID validation prevents path traversal.
- Conflict checks use `lstat` (including broken symlinks) and never overwrite existing destinations.
- Cross-device move fallback (`EXDEV`) handles symlinks and directories safely.
