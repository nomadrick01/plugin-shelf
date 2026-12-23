# `plugin-shelf` UI & Motion Specification

A calm, high-craft Antigravity side-pane app designed to feel native at narrow aux-pane widths (`320px–420px`) and gracefully expand at maximized widths (`640px+`).

---

## 1. Design Tokens & Antigravity Host Theme Sync

### Host Integration (`@modelcontextprotocol/ext-apps`)

On mount (and before `app.connect()`):
1. Register `app.onhostcontextchanged` to call `applyDocumentTheme(ctx.theme)` and `applyHostStyleVariables(ctx.styles.variables)`.
2. After `await app.connect()`, immediately apply `app.getHostContext()` theme and style variables.
3. Also toggle `document.documentElement.dataset.theme` (`"light"` | `"dark"`) so fallback variables adapt cleanly even when a specific host token is omitted.

### CSS Variable Mapping (`src/ui/styles/tokens.css`)

Always consume Antigravity's standard host variables with crisp fallbacks:

| Semantic Role | CSS Custom Property | Light Fallback | Dark Fallback |
| :--- | :--- | :--- | :--- |
| App canvas | `var(--color-background-primary)` | `#ffffff` | `#141518` |
| Surface / Card | `var(--color-background-secondary)` | `#f7f8fa` | `#1c1e24` |
| Subtle fill / Pill | `var(--color-background-tertiary)` | `#eef0f4` | `#262932` |
| Primary text | `var(--color-text-primary)` | `#181a1f` | `#f1f3f7` |
| Secondary text | `var(--color-text-secondary)` | `#5c6370` | `#9ca3b0` |
| Muted / Meta text | `var(--color-text-tertiary)` | `#8a92a1` | `#6c7382` |
| Primary border | `var(--color-border-primary)` | `#e2e5ec` | `#2c303a` |
| Subtle divider | `var(--color-border-secondary)` | `#edf0f5` | `#23262f` |
| Accent / Focus ring | `var(--color-ring-primary)` | `#3b82f6` | `#60a5fa` |
| Info bg / text | `--color-background-info` / `--color-text-info` | `#eff6ff` / `#1d4ed8` | `#172554` / `#93c5fd` |
| Success bg / text | `--color-background-success` / `--color-text-success` | `#ecfdf5` / `#047857` | `#064e3b` / `#6ee7b7` |
| Warning bg / text | `--color-background-warning` / `--color-text-warning` | `#fffbeb` / `#b45309` | `#451a03` / `#fcd34d` |
| Danger bg / text | `--color-background-danger` / `--color-text-danger` | `#fef2f2` / `#b91c1c` | `#450a0a` / `#fca5a5` |
| Typography | `var(--font-sans)` | `system-ui, -apple-system, sans-serif` | same |

### Typography & Spacing Scale

- Base font size: `13px`, line-height `1.45`.
- Title / Header: `14px` semibold (`600`), tracking `-0.01em`.
- Section labels: `11px` uppercase semibold (`600`), tracking `0.05em`, `--color-text-tertiary`.
- Monospace paths: `11.5px`, `ui-monospace, SFMono-Regular, Menlo, monospace`.
- Radii: `--radius-sm: 6px`, `--radius-md: 10px`, `--radius-lg: 12px`, `--radius-full: 9999px`.

---

## 2. Responsive Layout Hierarchy

Zero horizontal overflow (`overflow-x: hidden`) across all widths from `320px` to `1440px+`.

### Structural Shell (`height: 100vh; display: flex; flex-direction: column`)

```text
┌─────────────────────────────────────────────┐
│ Header (sticky, 48px)                       │
│ [ Project Switcher ▾ (3 active) ]   [ ↻ ]   │
├─────────────────────────────────────────────┤
│ Segmented Tab Bar (40px)                    │
│ [ Plugins ]   [ Presets ]   [ Library ]     │
├─────────────────────────────────────────────┤
│ Main Body (flex: 1, min-height: 0)          │
│                                             │
│   Narrow (< 640px): single scrollable col   │
│   Wide (>= 640px): responsive card grid +   │
│   optional 340px docked right Inspector     │
│                                             │
└─────────────────────────────────────────────┘
```

### Viewport Breakpoints

1. **Narrow Aux Pane (`320px–639px`, primary target `360px`)**:
   - Padding: `12px`.
   - Plugin & Preset cards: single column (`1fr`).
   - Search + filter bar stacks neatly if needed (`flex-wrap: wrap`).
   - **Plugin Inspector**: opens as an overlay sheet sliding in from the right (`width: min(100%, 380px)`) over a subtle translucent backdrop (`rgba(0,0,0,0.28)`).
2. **Wide / Maximized Pane (`>= 640px`, e.g. `720px+`)**:
   - Padding: `16px 20px`.
   - Plugin & Preset cards: CSS Grid `repeat(auto-fill, minmax(280px, 1fr))` with `10px` gap.
   - **Plugin Inspector**: docks cleanly as a right-hand split column (`width: 340px`, `border-left: 1px solid var(--color-border-primary)`) while the main grid remains interactive on the left.

---

## 3. Navigation & View Specifications

### A. Sticky Header & Project Switcher Popover

- **Project Switcher Button**:
  - Shows folder icon, active project name (truncated with ellipsis), and a compact count pill (e.g. `3 on`).
  - Clicking toggles an animated dropdown popover (`AnimatePresence`):
    - **Project list**: each row shows project name, shortened path, active plugin count, check mark if active, and remove (`×`) icon on hover.
    - **Active Project Settings** (when a project is selected):
      - Git exclude toggle: `Hide .agents/plugins.json from git` (writes `<project>/.git/info/exclude`; disabled with tooltip if not a git repo).
      - Parse error warning banner if `.agents/plugins.json` has invalid JSON.
    - **Add Project** inline form: path text input (placeholder `/path/to/project` or `~/Workspace/...`) + optional label + `Add` button.
- **Refresh Button**: calls `shelf_get_state` with subtle spin while loading.

### B. Segmented Tab Bar

Three tabs: `Plugins`, `Presets`, `Library`.
- Full-width segmented track (`--color-background-tertiary`, `padding: 3px`, `border-radius: 9px`).
- Active tab renders a shared `motion.div` with `layoutId="active-tab-pill"` (`--color-background-primary`, subtle shadow, crisp border).
- Each tab shows a compact muted count badge (e.g., `Plugins 8`, `Presets 2`, `Library 5`).

### C. Tab 1: `Plugins`

- **Empty State (no project selected)**:
  - Centered card explaining per-project switching with an inline `Add Project` input so first-time users can get started in one step.
- **Toolbar**:
  - Search input (filters shelf & global plugins by name, id, or description).
  - Compact overflow/quick actions when a project is active: `Disable all` (if any enabled), `Save as preset`.
- **Section 1: `Shelf Plugins` (Per-Project)**
  - Cards for each plugin in `~/.gemini/plugin-shelf/library/`.
  - Card layout:
    - Top row: Plugin title + version muted text + symlink icon (tooltip showing target) + **Spring Toggle Switch** (`role="switch"`, optimistic update with rollback on error).
    - Middle: 2-line clamped description (`--color-text-secondary`).
    - Bottom row: Capability chips (`2 skills`, `1 MCP`, `1 rule`, `1 hook` — only non-zero counts shown) + subtle `Move to Global` icon button + `Inspect` cue.
  - Clicking card body (outside interactive controls) opens the **Plugin Inspector**.
  - Empty shelf state: helpful prompt with button switching to `Library` tab to scan/import plugins.
- **Section 2: `Global Plugins` (Always Active)**
  - Collapsible or clearly separated section showing plugins in `~/.gemini/config/plugins/`.
  - Each card displays a crisp **`Global`** badge (`--color-background-info` / `--color-text-info`).
  - `plugin-shelf` itself displays a **`Protected`** / **`This plugin`** muted pill and disables `Move to Shelf`.
  - Other global plugins offer a **`Move to Shelf`** button so users can convert them to per-project switchable plugins with one click.

### D. Tab 2: `Presets`

- **Header Actions**:
  - Primary button: `Save Current as Preset` (pre-fills plugin selection from active project's enabled plugins).
  - Secondary button: `New Preset`.
- **Inline Create / Edit Form** (`AnimatePresence` collapse/expand):
  - Name input, optional short description, multi-select checklist of installed shelf plugins, `Save` / `Cancel` buttons.
- **Preset Cards**:
  - Header: Preset name, description, plugin count.
  - Plugin pills: installed plugins in neutral pill; missing plugins (removed from shelf) in warning pill with tooltip `"Not in shelf library"`.
  - Actions: `Apply` (applies to active project with toast feedback), `Edit`, `Delete` (with confirmation).

### E. Tab 3: `Library`

- **Library Path Banner**:
  - Displays `libraryDirDisplay` (e.g. `~/.gemini/plugin-shelf/library`) in monospace with plugin count.
- **Import / Scan Panel**:
  - Path input (placeholder `~/Workspace` or `/path/to/my-plugin`).
  - Mode toggle: `Symlink (recommended)` vs `Copy`.
  - Two actions: `Scan Folder` (discovers all `plugin.json` directories 0–2 levels deep) and `Import Directly`.
  - **Scan Results List** (`AnimatePresence`): shows each discovered plugin with name, path, status (`In Shelf` / `In Global`), and one-click `Import` button.
- **Installed Shelf Items List**:
  - Shows each shelf plugin with badge (`Symlink` with target path, or `Copied`), `Inspect`, `Move to Global`, and `Remove` button.
  - Removing a **symlink** unlinks immediately with toast feedback (target repo untouched).
  - Removing a **copied directory** opens `ConfirmDialog` warning that the directory copy inside the shelf will be deleted.

### F. Plugin Inspector Drawer

- **Header**: Plugin `displayName`, `id`, `version`, location badge (`Shelf` or `Global`), close (`×`) button.
- **Metadata Block**: Full path (monospace), symlink target if symlinked, `Move to Shelf` / `Move to Global` action button (hidden/disabled if `isSelf`).
- **Capability Sections** (each shown with count badge; empty sections show subtle `"None"` or stay collapsed):
  - **Skills**: list of `name` + truncated `description`.
  - **Agents**: list of `name` + truncated `description`.
  - **Rules**: list of rule file names.
  - **Hooks**: list of lifecycle event names + handler count.
  - **MCP Servers**: list of server names + transport pill (`stdio`/`http`) + command/URL (never secrets).

### G. Toast & Confirmation UX

- **Toasts (`ToastHost`)**:
  - Positioned bottom-center (`bottom: 12px`, `max-width: calc(100% - 24px)`), pointer-events only on toast cards.
  - Auto-dismiss after `3500ms`; click to dismiss early.
  - Variants: `success`, `info`, `error`.
- **ConfirmDialog**:
  - Centered modal over subtle scrim for destructive actions (deleting a copied plugin directory, deleting a preset).
  - Keyboard accessible (`Escape` closes, focus trapped on primary/cancel buttons).

---

## 4. `motion/react` Animation Specifications

Wrap the entire React tree in `<MotionConfig reducedMotion="user">` so OS reduced-motion preferences automatically disable spatial transforms while preserving instant opacity transitions.

Only animate GPU-composited properties (`transform`, `opacity`). Keep motion calm, crisp, and under `250ms`.

| Interaction | Motion Config | Details |
| :--- | :--- | :--- |
| **Toggle Switch Thumb** | `type: "spring", stiffness: 520, damping: 32, mass: 0.8` | Smooth tactile knob translation (`x: 0` ↔ `x: 16`) with subtle press scale (`whileTap={{ scale: 0.92 }}`). |
| **Active Tab Pill** | `layoutId="active-tab-pill"`, `type: "spring", stiffness: 460, damping: 35` | Glides smoothly between `Plugins`, `Presets`, and `Library`. |
| **Tab Content Crossfade** | `initial={{ opacity: 0, y: 4 }}`, `animate={{ opacity: 1, y: 0 }}`, `exit={{ opacity: 0, y: -4 }}`, `transition={{ duration: 0.14, ease: [0.2, 0, 0, 1] }}` | Fast, quiet view transitions via `AnimatePresence mode="wait"`. |
| **Staggered List Entrance** | Container: `staggerChildren: 0.025`; Item: `opacity: 0 -> 1, y: 6 -> 0`, `duration: 0.16, ease: [0.2, 0, 0, 1]` | Subtle entrance on initial load; cap delay so long lists never feel sluggish. |
| **Project Popover** | `initial={{ opacity: 0, y: -6, scale: 0.98 }}`, `animate={{ opacity: 1, y: 0, scale: 1 }}`, `exit={{ opacity: 0, y: -4, scale: 0.98 }}`, `duration: 0.14` | Crisp dropdown reveal anchored to header. |
| **Inspector Drawer** | Narrow overlay: `x: "100%" -> 0` (`duration: 0.2, ease: [0.16, 1, 0.3, 1]`), scrim `opacity: 0 -> 1` (`0.15s`). Wide docked: `opacity: 0 -> 1, x: 16 -> 0` (`0.18s`). | Uses `AnimatePresence` for clean unmount. |
| **Toast Notifications** | `initial={{ opacity: 0, y: 12, scale: 0.96 }}`, `animate={{ opacity: 1, y: 0, scale: 1 }}`, `exit={{ opacity: 0, y: 8, scale: 0.96 }}`, `duration: 0.16` | Stacked with `layout` prop for smooth reordering when one dismisses. |
| **Confirm Dialog** | Backdrop `opacity: 0 -> 1` (`0.14s`); card `scale: 0.95 -> 1, opacity: 0 -> 1` (`0.16s, ease: [0.16, 1, 0.3, 1]`). | Calm modal focus without bounce. |

---

## 5. Accessibility Checklist

- All toggle switches use `<button role="switch" aria-checked={enabled} aria-label={...}>`.
- All icon-only buttons include `aria-label` and `title`.
- Visible `:focus-visible` outline using `2px solid var(--color-ring-primary, #3b82f6)` with `outline-offset: 2px`.
- Keyboard support: `Escape` closes Inspector Drawer, Project Popover, and ConfirmDialog.
- Color contrast meets WCAG AA in both light and dark fallback palettes.
