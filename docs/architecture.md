# `plugin-shelf` Architecture Specification

`plugin-shelf` is an Antigravity MCP App plugin that lets developers toggle Antigravity plugins per project using a dedicated shelf library and native `.agents/plugins.json` files.

---

## 1. Repository & Build Structure

Single root `package.json` (`"type": "module"`) with shared TypeScript types between the Node MCP server and the Vite-bundled single-file React UI. No npm workspaces needed.

```text
plugin-shelf/
├── plugin.json                    # Antigravity plugin manifest (strict allowed fields only)
├── mcp_config.json                # MCP server registration (${PLUGIN_ROOT}, ${PLUGIN_DATA})
├── package.json                   # Scripts & dependencies
├── tsconfig.json                  # Base TS config (strict, ES2022)
├── tsconfig.server.json           # Compiles src/server + src/shared -> dist/
├── vite.config.ts                 # Bundles src/ui -> dist/ui/index.html (vite-plugin-singlefile)
├── vitest.config.ts               # Unit tests for server services
├── README.md                      # Install, usage, and dev docs
├── assets/
│   └── logo.svg                   # Plugin logo
├── docs/
│   ├── architecture.md            # This document
│   └── ui-spec.md                 # UI, theming, responsive layout, and motion spec
├── src/
│   ├── shared/
│   │   └── types.ts               # Shared domain types, tool input/output contracts
│   ├── server/
│   │   ├── index.ts               # CLI entry (parses --data-dir / env), starts stdio MCP server
│   │   ├── mcp.ts                 # McpServer setup: resource + open_plugin_shelf + app-only tools
│   │   ├── config.ts              # Resolves libraryDir, globalPluginsDir, dataDir, htmlPath, pluginRoot
│   │   ├── state-store.ts         # Atomic read/write of ${PLUGIN_DATA}/state.json
│   │   ├── project-config.ts      # Safe read/write of <project>/.agents/plugins.json & .git/info/exclude
│   │   ├── plugin-scanner.ts      # Discovers plugins in shelf/global & scans arbitrary local folders
│   │   ├── plugin-inspector.ts    # Reads skills, agents, rules, hooks, mcpServers (no env secrets)
│   │   ├── plugin-mover.ts        # Safe move between global & shelf, import (symlink/copy), remove
│   │   └── fs-utils.ts            # Atomic write, safe JSON parse, tilde/path normalization, ID validation
│   └── ui/
│       ├── index.html             # Single-page entry
│       ├── main.tsx               # React root + MotionConfig
│       ├── styles/
│       │   └── tokens.css         # Antigravity host CSS variables + light/dark fallbacks + layout primitives
│       ├── hooks/
│       │   └── useShelfApp.ts     # @modelcontextprotocol/ext-apps lifecycle, host styles, tool calls
│       ├── components/
│       │   ├── Header.tsx         # Project switcher popover + refresh
│       │   ├── TabBar.tsx         # Segmented tabs with layoutId pill
│       │   ├── Switch.tsx         # Spring-animated toggle switch
│       │   ├── PluginsView.tsx    # Active project shelf toggles + Global plugins section
│       │   ├── PluginCard.tsx     # Individual plugin card + actions
│       │   ├── PresetsView.tsx    # Named presets list, create/edit/apply/delete
│       │   ├── LibraryView.tsx    # Shelf library manager + folder scanner + import form
│       │   ├── InspectorDrawer.tsx# Slide-over / docked plugin inspector
│       │   ├── ConfirmDialog.tsx  # Lightweight confirmation modal for destructive actions
│       │   └── ToastHost.tsx      # Floating toast notifications
│       └── App.tsx                # Root shell & responsive layout orchestration
├── tests/
│   ├── project-config.test.ts     # .agents/plugins.json preservation & .git/info/exclude tests
│   ├── plugin-mover.test.ts       # Move, conflict check, self-protection, symlink/copy tests
│   ├── plugin-inspector.test.ts   # Skills/rules/agents/hooks/MCP parsing & secret redaction tests
│   └── state-store.test.ts        # Atomic state persistence & presets tests
└── dist/                          # Build output (gitignored, built before packaging/running)
    ├── server/index.js
    ├── shared/types.js
    └── ui/index.html              # Self-contained MCP App HTML (< 10 MiB)
```

### Dependencies

- **Runtime (`dependencies`)**:
  - `@modelcontextprotocol/sdk` (MCP server + `StdioServerTransport`)
  - `zod` (tool input schema validation)
- **Build / UI (`devDependencies`)**:
  - `@modelcontextprotocol/ext-apps` (MCP App host bridge + `applyDocumentTheme` / `applyHostStyleVariables` / React hooks)
  - `react`, `react-dom`, `@types/react`, `@types/react-dom`
  - `motion` (`motion/react`)
  - `lucide-react` (inlined SVG icons)
  - `vite`, `@vitejs/plugin-react`, `vite-plugin-singlefile`
  - `typescript`, `@types/node`, `vitest`

### NPM Scripts

```json
{
  "scripts": {
    "build:ui": "vite build",
    "build:server": "tsc -p tsconfig.server.json",
    "build": "npm run build:ui && npm run build:server",
    "dev:ui": "vite",
    "test": "vitest run",
    "typecheck": "tsc --noEmit && tsc -p tsconfig.server.json --noEmit"
  }
}
```

---

## 2. Plugin Packaging

### `plugin.json`

Must contain **only** valid top-level fields (`name`, `displayName`, `version`, `description`, `logo`, `suggestedPrompts`):

```json
{
  "name": "plugin-shelf",
  "displayName": "Plugin Shelf",
  "version": "0.1.0",
  "description": "Switch Antigravity plugins per project with reusable presets, a dedicated shelf library, and a built-in plugin inspector.",
  "logo": "assets/logo.svg",
  "suggestedPrompts": [
    "Open Plugin Shelf to manage plugins for this project",
    "Switch my project plugins using Plugin Shelf"
  ]
}
```

### `mcp_config.json`

```json
{
  "mcpServers": {
    "shelf": {
      "command": "node",
      "args": ["${PLUGIN_ROOT}/dist/server/index.js", "--data-dir=${PLUGIN_DATA}"]
    }
  }
}
```

- Resulting namespaced server name in Antigravity: `plugin-shelf_shelf`.
- Environment variable overrides (for development and testing):
  - `PLUGIN_SHELF_DATA_DIR`: overrides `--data-dir` (default: `~/.gemini/plugin-shelf`)
  - `PLUGIN_SHELF_LIBRARY_DIR`: overrides shelf library directory (default: `~/.gemini/plugin-shelf/library`)
  - `PLUGIN_SHELF_GLOBAL_DIR`: overrides global plugins directory (default: `~/.gemini/config/plugins`)
  - `PLUGIN_SHELF_APP_HTML`: overrides path to `dist/ui/index.html` for fast UI iteration without restarting the server

---

## 3. Shared TypeScript Types (`src/shared/types.ts`)

```ts
export type PluginLocation = "shelf" | "global";

export interface PluginCounts {
  skills: number;
  agents: number;
  rules: number;
  hooks: number;
  mcpServers: number;
}

export interface PluginSummary {
  id: string;                    // Directory / symlink name
  location: PluginLocation;
  path: string;                  // Absolute path in shelf or global dir
  isSymlink: boolean;
  symlinkTarget: string | null;  // Resolved target if symlink
  isBrokenSymlink: boolean;
  isSelf: boolean;               // True if this entry is plugin-shelf itself (protected)
  displayName: string;           // manifest.displayName || manifest.name || id
  version: string | null;
  description: string | null;
  manifestValid: boolean;
  counts: PluginCounts;
}

export interface SkillInfo {
  name: string;
  description: string | null;
  path: string;
}

export interface AgentInfo {
  name: string;
  description: string | null;
  path: string;
}

export interface RuleInfo {
  name: string;
  path: string;
}

export interface HookInfo {
  event: string;
  count: number;
}

export interface McpServerInfo {
  name: string;
  transport: "stdio" | "http" | "unknown";
  commandOrUrl: string | null;   // Never includes env values or secrets
}

export interface PluginInspection {
  plugin: PluginSummary;
  skills: SkillInfo[];
  agents: AgentInfo[];
  rules: RuleInfo[];
  hooks: HookInfo[];
  mcpServers: McpServerInfo[];
}

export interface ProjectRecord {
  id: string;                    // Stable slug/hash of normalized path
  name: string;                  // Display label (defaults to basename)
  path: string;                  // Absolute normalized path
  addedAt: string;               // ISO-8601 timestamp
}

export interface ProjectStatus {
  projectId: string;
  existsOnDisk: boolean;
  enabledPlugins: string[];      // Plugin IDs currently in shelf entry's include_only
  configExists: boolean;
  configParseError: string | null;
  hasOtherEntries: boolean;      // True if plugins.json has unrelated entries or inherits
  isGitRepo: boolean;
  gitExcluded: boolean;          // True if .agents/plugins.json is in .git/info/exclude
}

export interface PresetRecord {
  id: string;
  name: string;
  description: string | null;
  plugins: string[];             // Shelf plugin IDs
  createdAt: string;
  updatedAt: string;
}

export interface PersistedState {
  version: 1;
  activeProjectId: string | null;
  projects: ProjectRecord[];
  presets: PresetRecord[];
}

export interface EnvPaths {
  libraryDir: string;
  libraryDirDisplay: string;     // Tilde-shortened when under $HOME
  globalPluginsDir: string;
  dataDir: string;
}

export interface AppStateSnapshot {
  env: EnvPaths;
  activeProjectId: string | null;
  projects: ProjectRecord[];
  projectStatuses: Record<string, ProjectStatus>;
  shelfPlugins: PluginSummary[];
  globalPlugins: PluginSummary[];
  presets: PresetRecord[];
}

export interface ScannedPluginCandidate {
  id: string;
  path: string;
  displayName: string;
  version: string | null;
  description: string | null;
  alreadyInShelf: boolean;
  alreadyInGlobal: boolean;
}

export interface ScanFolderResult {
  folderPath: string;
  candidates: ScannedPluginCandidate[];
}

export interface ApplyPresetResult {
  state: AppStateSnapshot;
  appliedCount: number;
  missingPlugins: string[];
}
```

---

## 4. MCP Resource & Tool Surface

### UI Resource

- **URI**: `ui://plugin-shelf/app.html`
- **MIME Type**: `text/html;profile=mcp-app`
- **Metadata**: `{ ui: { prefersBorder: false } }`
- Reads `dist/ui/index.html` (or `PLUGIN_SHELF_APP_HTML` if set) on every read so UI edits take effect on view reload.

### Public Entrypoint Tool

| Tool | Visibility | Metadata | Input Schema | Output |
| :--- | :--- | :--- | :--- | :--- |
| `open_plugin_shelf` | model + app (default) | `ui.resourceUri: "ui://plugin-shelf/app.html"`, `com.google.antigravity/ui.entrypoints: [{ type: "aux_pane", title: "Plugin Shelf", hideFloatingComposer: true }]` | `{ projectPath?: string }` | `content`: concise plain-text summary; `structuredContent`: `AppStateSnapshot` |

- Entrypoint launches invoke `open_plugin_shelf` with `{}` — all arguments MUST be optional.
- If `projectPath` is passed and valid on disk, auto-register (if new) and select it as active before returning the snapshot.

### App-Only Tools (`_meta: { ui: { visibility: ["app"] } }`)

Every mutating tool persists eagerly to disk and returns the refreshed `AppStateSnapshot` in `structuredContent` (wrapped where extra metadata is needed). On domain errors (e.g., conflict, invalid path, parse error), tools return `{ isError: true, content: [{ type: "text", text: "<clear message>" }] }`.

| Tool | Input Schema (`zod`) | Behavior & Return `structuredContent` |
| :--- | :--- | :--- |
| `shelf_get_state` | `{}` | Re-scans shelf, global plugins, and registered projects; returns `AppStateSnapshot`. |
| `shelf_add_project` | `{ path: string, name?: string }` | Expands `~/`, validates directory exists, adds to `state.json`, sets active; returns `AppStateSnapshot`. |
| `shelf_select_project` | `{ projectId: string }` | Sets `activeProjectId`; returns `AppStateSnapshot`. |
| `shelf_remove_project` | `{ projectId: string }` | Removes project from `state.json` (never modifies project files); returns `AppStateSnapshot`. |
| `shelf_toggle_plugin` | `{ projectId: string, pluginId: string, enabled: boolean }` | Adds/removes `pluginId` in `<project>/.agents/plugins.json` shelf entry; returns `AppStateSnapshot`. |
| `shelf_set_project_plugins` | `{ projectId: string, pluginIds: string[] }` | Replaces shelf `include_only` list for the project; returns `AppStateSnapshot`. |
| `shelf_toggle_git_exclude` | `{ projectId: string, exclude: boolean }` | Adds/removes `.agents/plugins.json` line in `<project>/.git/info/exclude`; returns `AppStateSnapshot`. |
| `shelf_save_preset` | `{ id?: string, name: string, description?: string, plugins: string[] }` | Creates (when `id` omitted) or updates preset; returns `AppStateSnapshot`. |
| `shelf_delete_preset` | `{ presetId: string }` | Deletes preset from `state.json`; returns `AppStateSnapshot`. |
| `shelf_apply_preset` | `{ projectId: string, presetId: string, mode?: "replace" \| "merge" }` | Filters preset plugins to those installed in shelf, writes `.agents/plugins.json`; returns `ApplyPresetResult`. |
| `shelf_inspect_plugin` | `{ pluginId: string, location: "shelf" \| "global" }` | Reads manifest, skills, agents, rules, hooks, MCP servers; returns `PluginInspection`. |
| `shelf_move_plugin` | `{ pluginId: string, direction: "to_shelf" \| "to_global" }` | Moves directory/symlink between global & shelf with conflict + self-protection checks; returns `AppStateSnapshot`. |
| `shelf_scan_folder` | `{ folderPath: string }` | Scans `folderPath` (depth 0–2, skipping `node_modules`, `.git`, `dist`) for `plugin.json`; returns `ScanFolderResult`. |
| `shelf_import_plugin` | `{ sourcePath: string, mode: "symlink" \| "copy", targetId?: string }` | Validates manifest, checks conflict, symlinks or copies into `libraryDir`; returns `AppStateSnapshot`. |
| `shelf_remove_from_shelf` | `{ pluginId: string, confirmDeleteDirectory?: boolean }` | Unlinks symlink, or deletes real directory only when `confirmDeleteDirectory === true`; returns `AppStateSnapshot`. |

---

## 5. Persistent State Format (`${PLUGIN_DATA}/state.json`)

```json
{
  "version": 1,
  "activeProjectId": "proj_a1b2c3d4",
  "projects": [
    {
      "id": "proj_a1b2c3d4",
      "name": "my-app",
      "path": "/Users/elio/Workspace/my-app",
      "addedAt": "2026-12-23T04:50:00.000Z"
    }
  ],
  "presets": [
    {
      "id": "preset_dev",
      "name": "Dev",
      "description": "Core TypeScript and code review plugins",
      "plugins": ["code-reviewer", "linear-tools"],
      "createdAt": "2026-12-23T04:55:00.000Z",
      "updatedAt": "2026-12-23T04:55:00.000Z"
    }
  ]
}
```

- Missing `state.json` initializes cleanly to `{ version: 1, activeProjectId: null, projects: [], presets: [] }`.
- Writes are **atomic**: write to `<state.json>.<pid>.<rand>.tmp` in the same directory, then `fs.rename` onto `state.json`.

---

## 6. `.agents/plugins.json` Read / Write Algorithm

### Path Representation
- Compute `shelfEntryPath`: if `libraryDir` is inside `os.homedir()`, format as `~/<relative>` (e.g. `~/.gemini/plugin-shelf/library`). Otherwise use normalized absolute path.
- Matching an existing entry in `config.entries`: expand leading `~/` to `os.homedir()`, resolve relative paths against `<projectPath>`, strip trailing slashes, and compare normalized paths (and `realpath` if both exist).

### Read Algorithm
1. Check `<projectPath>/.agents/plugins.json`. If `ENOENT`, return `{ configExists: false, enabledPlugins: [], configParseError: null, hasOtherEntries: false }`.
2. Parse JSON. If invalid JSON or not a plain object, return `configParseError` and **block all writes** to this file so user data is never clobbered.
3. Inspect `entries` (array). Find the entry matching `libraryDir`.
   - `enabledPlugins`: if matched and `Array.isArray(entry.include_only)`, filter string items; if matched with no `include_only`, treat all currently installed shelf plugins as enabled (or warn).
   - `hasOtherEntries`: `true` if `entries.length > (matched ? 1 : 0)` or `Array.isArray(config.inherits) && config.inherits.length > 0`.

### Write Algorithm
1. Read and parse existing `.agents/plugins.json` (if present). Abort with error if JSON is malformed.
2. Deduplicate and sort `nextEnabledPlugins` alphabetically.
3. Clone the existing root object, preserving ALL top-level keys (`inherits`, custom keys) and ALL non-shelf `entries` in their original order.
4. Update `entries`:
   - If `nextEnabledPlugins.length > 0`:
     - Replace matched shelf entry's `include_only` with `nextEnabledPlugins` (keeping `{ ...existingEntry, path: existingEntry.path ?? shelfEntryPath, include_only: nextEnabledPlugins }`), or push `{ path: shelfEntryPath, include_only: nextEnabledPlugins }` if none existed.
   - If `nextEnabledPlugins.length === 0`:
     - Remove the matched shelf entry from `entries`.
     - If `entries` is now empty, delete the `entries` key.
5. Cleanup vs Write:
   - If the resulting root object has no keys left (`Object.keys(root).length === 0`): remove `<projectPath>/.agents/plugins.json` (if it exists) so empty projects stay clean. Never delete `.agents/` itself if other files exist inside it.
   - Otherwise: `mkdir(<projectPath>/.agents, { recursive: true })` and atomically write `JSON.stringify(root, null, 2) + "\n"`.

### Git Exclude Toggle (`<projectPath>/.git/info/exclude`)
- Check if `<projectPath>/.git` is a directory (`stat`). If not, `isGitRepo: false`.
- Target line: `.agents/plugins.json`.
- **Enable exclude**: ensure `.git/info/` exists, read `exclude` (if present), if no trimmed line equals `.agents/plugins.json`, append it with a trailing newline (atomic write).
- **Disable exclude**: filter out lines whose trimmed value equals `.agents/plugins.json`, preserving all comments and other rules (atomic write).
- **Never** read or modify `.gitignore`.

---

## 7. Safety Rules & Guardrails

1. **Zero `config.json` Access**: Never read, write, stat, or reference `~/.gemini/config/config.json`.
2. **Self-Protection**: Detect `plugin-shelf` by directory name `"plugin-shelf"` OR `realpath(entry) === realpath(PLUGIN_ROOT)`. Mark `isSelf: true` and reject `move_plugin` or `remove_from_shelf` on it.
3. **Path Traversal Prevention**: Validate all `pluginId` inputs against `/^[a-zA-Z0-9._-]+$/` (rejecting `.`, `..`, `/`, `\`, null bytes).
4. **Conflict Checks**: Before `move_plugin` or `import_plugin`, check destination with `lstat` (catches broken symlinks too). Never overwrite an existing destination.
5. **Cross-Device Move Safety**: Use `fs.rename`; on `EXDEV`, copy (or recreate symlink via `readlink` + `symlink`) and remove source only after destination succeeds.
6. **Symlink-Safe Removal**: `remove_from_shelf` unlinks symlinks without touching the target directory. Deleting a real directory requires explicit `confirmDeleteDirectory: true`.
7. **Secret Redaction**: `plugin-inspector` reads `mcp_config.json` only for server names, transport type, and command/URL — never returns `env` maps, headers, or credentials.
8. **CSP Compliance**: Single self-contained HTML bundle (`vite-plugin-singlefile`) with zero external network requests, zero `localStorage` reliance (all state persisted via MCP server tools).
