import fs from "node:fs/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  AppStateSnapshot,
  ApplyPresetResult,
  ProjectStatus,
} from "../shared/types.js";
import { ShelfConfig, toEnvPaths } from "./config.js";
import { inspectPlugin } from "./plugin-inspector.js";
import { importPlugin, movePlugin, removeFromShelf } from "./plugin-mover.js";
import { scanFolderForPlugins, scanPluginDirectory } from "./plugin-scanner.js";
import {
  readProjectStatus,
  setGitExclude,
  toggleProjectPlugin,
  writeProjectPlugins,
} from "./project-config.js";
import { StateStore } from "./state-store.js";

export const APP_RESOURCE_URI = "ui://plugin-shelf/app.html";
export const APP_MIME_TYPE = "text/html;profile=mcp-app";

const APP_ONLY_META = {
  ui: { visibility: ["app"] as const },
};

function okResult<T extends object>(text: string, structuredContent: T) {
  return {
    content: [{ type: "text" as const, text }],
    structuredContent: structuredContent as unknown as Record<string, unknown>,
  };
}

function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: message }],
  };
}

export async function buildAppStateSnapshot(
  config: ShelfConfig,
  store: StateStore
): Promise<AppStateSnapshot> {
  const [state, shelfPlugins, globalPlugins] = await Promise.all([
    store.read(),
    scanPluginDirectory(config.libraryDir, "shelf", config.pluginRoot),
    scanPluginDirectory(config.globalPluginsDir, "global", config.pluginRoot),
  ]);

  const installedShelfIds = shelfPlugins.map((p) => p.id);
  const projectStatuses: Record<string, ProjectStatus> = {};

  await Promise.all(
    state.projects.map(async (project) => {
      projectStatuses[project.id] = await readProjectStatus(
        project.id,
        project.path,
        config.libraryDir,
        installedShelfIds
      );
    })
  );

  return {
    env: toEnvPaths(config),
    activeProjectId: state.activeProjectId,
    projects: state.projects,
    projectStatuses,
    shelfPlugins,
    globalPlugins,
    presets: state.presets,
  };
}

function summarizeSnapshot(snapshot: AppStateSnapshot): string {
  const activeProject = snapshot.projects.find((p) => p.id === snapshot.activeProjectId);
  const activeCount = activeProject
    ? snapshot.projectStatuses[activeProject.id]?.enabledPlugins.length ?? 0
    : 0;
  const projectLabel = activeProject ? `${activeProject.name} (${activeCount} enabled)` : "none";
  return `Plugin Shelf ready — Active project: ${projectLabel}. Shelf: ${snapshot.shelfPlugins.length}, Global: ${snapshot.globalPlugins.length}, Presets: ${snapshot.presets.length}.`;
}

export function createShelfMcpServer(config: ShelfConfig): McpServer {
  const store = new StateStore(config.stateFilePath);

  const server = new McpServer({
    name: "plugin-shelf",
    version: "0.1.0",
  });

  // UI Resource (read fresh from disk on every request so UI rebuilds take effect on reload)
  server.registerResource(
    "plugin-shelf-app",
    APP_RESOURCE_URI,
    {
      title: "Plugin Shelf",
      description: "Interactive side panel for switching Antigravity plugins per project.",
      mimeType: APP_MIME_TYPE,
    },
    async () => {
      const html = await fs.readFile(config.htmlPath, "utf8");
      return {
        contents: [
          {
            uri: APP_RESOURCE_URI,
            mimeType: APP_MIME_TYPE,
            text: html,
            _meta: {
              ui: {
                prefersBorder: false,
              },
            },
          },
        ],
      };
    }
  );

  // Public entrypoint tool
  server.registerTool(
    "open_plugin_shelf",
    {
      title: "Open Plugin Shelf",
      description:
        "Open the Plugin Shelf panel to toggle Antigravity plugins per project, manage presets, inspect plugins, and organize the shelf library.",
      inputSchema: {
        projectPath: z
          .string()
          .optional()
          .describe("Optional project directory path to register and select on open."),
      },
      _meta: {
        ui: {
          resourceUri: APP_RESOURCE_URI,
        },
        "com.google.antigravity/ui": {
          entrypoints: [
            {
              type: "aux_pane",
              title: "Plugin Shelf",
              hideFloatingComposer: true,
            },
          ],
        },
      },
    },
    async ({ projectPath }) => {
      try {
        if (projectPath && projectPath.trim()) {
          try {
            await store.addProject(projectPath.trim());
          } catch {
            // If optional projectPath is invalid on disk, still open the shelf gracefully
          }
        }
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(summarizeSnapshot(snapshot), snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // --- App-only tools ---

  server.registerTool(
    "shelf_get_state",
    {
      title: "Get Shelf State",
      description: "Re-scan shelf plugins, global plugins, and registered projects.",
      inputSchema: {},
      _meta: APP_ONLY_META,
    },
    async () => {
      try {
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(summarizeSnapshot(snapshot), snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_add_project",
    {
      title: "Add Project",
      description: "Register a project directory and make it active.",
      inputSchema: {
        path: z.string().min(1),
        name: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ path: projectPath, name }) => {
      try {
        const { project } = await store.addProject(projectPath, name);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(`Added project "${project.name}".`, snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_select_project",
    {
      title: "Select Project",
      description: "Switch the active project.",
      inputSchema: {
        projectId: z.string().min(1),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId }) => {
      try {
        await store.selectProject(projectId);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult("Switched active project.", snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_remove_project",
    {
      title: "Remove Project",
      description: "Remove a project from the registry without modifying its files.",
      inputSchema: {
        projectId: z.string().min(1),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId }) => {
      try {
        await store.removeProject(projectId);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult("Removed project from registry.", snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_toggle_plugin",
    {
      title: "Toggle Plugin",
      description: "Enable or disable a shelf plugin for a project.",
      inputSchema: {
        projectId: z.string().min(1),
        pluginId: z.string().min(1),
        enabled: z.boolean(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, pluginId, enabled }) => {
      try {
        const state = await store.read();
        const project = state.projects.find((p) => p.id === projectId);
        if (!project) {
          throw new Error(`Project not found: ${projectId}`);
        }
        const shelfPlugins = await scanPluginDirectory(config.libraryDir, "shelf", config.pluginRoot);
        await toggleProjectPlugin(
          project.path,
          config.libraryDir,
          pluginId,
          enabled,
          shelfPlugins.map((p) => p.id)
        );
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(
          `${enabled ? "Enabled" : "Disabled"} "${pluginId}" for ${project.name}.`,
          snapshot
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_set_project_plugins",
    {
      title: "Set Project Plugins",
      description: "Replace the shelf include_only list for a project.",
      inputSchema: {
        projectId: z.string().min(1),
        pluginIds: z.array(z.string()),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, pluginIds }) => {
      try {
        const state = await store.read();
        const project = state.projects.find((p) => p.id === projectId);
        if (!project) {
          throw new Error(`Project not found: ${projectId}`);
        }
        await writeProjectPlugins(project.path, config.libraryDir, pluginIds);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(`Updated plugins for ${project.name}.`, snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_toggle_git_exclude",
    {
      title: "Toggle Git Exclude",
      description: "Add or remove .agents/plugins.json from .git/info/exclude.",
      inputSchema: {
        projectId: z.string().min(1),
        exclude: z.boolean(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, exclude }) => {
      try {
        const state = await store.read();
        const project = state.projects.find((p) => p.id === projectId);
        if (!project) {
          throw new Error(`Project not found: ${projectId}`);
        }
        await setGitExclude(project.path, exclude);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(
          exclude
            ? `Added .agents/plugins.json to .git/info/exclude in ${project.name}.`
            : `Removed .agents/plugins.json from .git/info/exclude in ${project.name}.`,
          snapshot
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_save_preset",
    {
      title: "Save Preset",
      description: "Create or update a named plugin preset.",
      inputSchema: {
        id: z.string().optional(),
        name: z.string().min(1),
        description: z.string().optional(),
        plugins: z.array(z.string()),
      },
      _meta: APP_ONLY_META,
    },
    async (input) => {
      try {
        const { preset } = await store.savePreset(input);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(`Saved preset "${preset.name}".`, snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_delete_preset",
    {
      title: "Delete Preset",
      description: "Delete a named plugin preset.",
      inputSchema: {
        presetId: z.string().min(1),
      },
      _meta: APP_ONLY_META,
    },
    async ({ presetId }) => {
      try {
        await store.deletePreset(presetId);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult("Deleted preset.", snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_apply_preset",
    {
      title: "Apply Preset",
      description: "Apply a preset's shelf plugins to a project.",
      inputSchema: {
        projectId: z.string().min(1),
        presetId: z.string().min(1),
        mode: z.enum(["replace", "merge"]).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, presetId, mode = "replace" }) => {
      try {
        const state = await store.read();
        const project = state.projects.find((p) => p.id === projectId);
        if (!project) {
          throw new Error(`Project not found: ${projectId}`);
        }
        const preset = state.presets.find((p) => p.id === presetId);
        if (!preset) {
          throw new Error(`Preset not found: ${presetId}`);
        }

        const shelfPlugins = await scanPluginDirectory(config.libraryDir, "shelf", config.pluginRoot);
        const shelfIdSet = new Set(shelfPlugins.map((p) => p.id));

        const available = preset.plugins.filter((id) => shelfIdSet.has(id));
        const missingPlugins = preset.plugins.filter((id) => !shelfIdSet.has(id));

        let nextIds = available;
        if (mode === "merge") {
          const current = await readProjectStatus(
            project.id,
            project.path,
            config.libraryDir,
            shelfPlugins.map((p) => p.id)
          );
          if (current.configParseError) {
            throw new Error(`Refusing to modify malformed .agents/plugins.json: ${current.configParseError}`);
          }
          nextIds = Array.from(new Set([...current.enabledPlugins, ...available]));
        }

        await writeProjectPlugins(project.path, config.libraryDir, nextIds);
        const snapshot = await buildAppStateSnapshot(config, store);
        const result: ApplyPresetResult = {
          state: snapshot,
          appliedCount: available.length,
          missingPlugins,
        };
        const missingNote =
          missingPlugins.length > 0 ? ` (${missingPlugins.length} missing from shelf)` : "";
        return okResult(
          `Applied preset "${preset.name}" (${available.length} plugins)${missingNote}.`,
          result
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_inspect_plugin",
    {
      title: "Inspect Plugin",
      description: "Inspect a plugin's manifest, skills, agents, rules, hooks, and MCP servers.",
      inputSchema: {
        pluginId: z.string().min(1),
        location: z.enum(["shelf", "global"]),
      },
      _meta: APP_ONLY_META,
    },
    async ({ pluginId, location }) => {
      try {
        const baseDir = location === "shelf" ? config.libraryDir : config.globalPluginsDir;
        const inspection = await inspectPlugin(pluginId, location, baseDir, config.pluginRoot);
        return okResult(`Inspected "${inspection.plugin.displayName}".`, inspection);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_move_plugin",
    {
      title: "Move Plugin",
      description: "Move a plugin between global plugins and the shelf library.",
      inputSchema: {
        pluginId: z.string().min(1),
        direction: z.enum(["to_shelf", "to_global"]),
      },
      _meta: APP_ONLY_META,
    },
    async ({ pluginId, direction }) => {
      try {
        await movePlugin(config, pluginId, direction);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(
          `Moved "${pluginId}" to ${direction === "to_shelf" ? "shelf library" : "global plugins"}.`,
          snapshot
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_scan_folder",
    {
      title: "Scan Folder for Plugins",
      description: "Scan a local folder (depth 0–2) for directories containing plugin.json.",
      inputSchema: {
        folderPath: z.string().min(1),
      },
      _meta: APP_ONLY_META,
    },
    async ({ folderPath }) => {
      try {
        const [shelfPlugins, globalPlugins] = await Promise.all([
          scanPluginDirectory(config.libraryDir, "shelf", config.pluginRoot),
          scanPluginDirectory(config.globalPluginsDir, "global", config.pluginRoot),
        ]);
        const result = await scanFolderForPlugins(
          folderPath,
          new Set(shelfPlugins.map((p) => p.id)),
          new Set(globalPlugins.map((p) => p.id))
        );
        return okResult(`Found ${result.candidates.length} plugin candidate(s).`, result);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_import_plugin",
    {
      title: "Import Plugin",
      description: "Symlink or copy a local plugin directory into the shelf library.",
      inputSchema: {
        sourcePath: z.string().min(1),
        mode: z.enum(["symlink", "copy"]),
        targetId: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ sourcePath, mode, targetId }) => {
      try {
        const imported = await importPlugin(config, sourcePath, mode, targetId);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(`Imported "${imported.id}" (${mode}).`, snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_remove_from_shelf",
    {
      title: "Remove from Shelf",
      description: "Unlink a symlinked plugin or delete a copied directory from the shelf library.",
      inputSchema: {
        pluginId: z.string().min(1),
        confirmDeleteDirectory: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ pluginId, confirmDeleteDirectory }) => {
      try {
        await removeFromShelf(config, pluginId, confirmDeleteDirectory);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(`Removed "${pluginId}" from shelf library.`, snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return server;
}
