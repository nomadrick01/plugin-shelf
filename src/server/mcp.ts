import path from "node:path";
import fs from "node:fs/promises";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  AppStateSnapshot,
  ApplyPresetResult,
  ProjectStatus,
} from "../shared/types.js";
import { ShelfConfig, toEnvPaths } from "./config.js";
import { pickFolderNative } from "./folder-picker.js";
import { inspectPlugin } from "./plugin-inspector.js";
import { importPlugin, movePlugin, removeFromShelf } from "./plugin-mover.js";
import {
  migrateLegacyDefaultLibrary,
  scanAllShelfLibraries,
  scanFolderForPlugins,
  scanPluginDirectory,
} from "./plugin-scanner.js";
import {
  readProjectSkillsStatus,
  readProjectStatus,
  setGitExclude,
  toggleProjectPlugin,
  toggleProjectSkill,
  writeProjectPlugins,
  writeProjectSkills,
} from "./project-config.js";
import {
  inspectSkill,
  moveSkill,
  removeSkillFromShelf,
  scanSkillDirectory,
} from "./skill-utils.js";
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

function toChildDirMap(libraryMap: Map<string, string>, subdir: "plugins" | "skills"): Map<string, string> {
  const result = new Map<string, string>();
  for (const [id, libDir] of libraryMap.entries()) {
    result.set(id, path.join(libDir, subdir));
  }
  return result;
}

export async function buildAppStateSnapshot(
  config: ShelfConfig,
  store: StateStore
): Promise<AppStateSnapshot> {
  await migrateLegacyDefaultLibrary(config.libraryDir);
  const state = await store.read();
  const [shelfScan, globalPlugins, globalSkills] = await Promise.all([
    scanAllShelfLibraries(config.libraryDir, state.customLibraryDirs, config.pluginRoot),
    scanPluginDirectory(config.globalPluginsDir, "global", config.pluginRoot),
    scanSkillDirectory(config.globalSkillsDir, "global"),
  ]);

  const installedShelfPluginIds = shelfScan.plugins.map((p) => p.id);
  const installedShelfSkillIds = shelfScan.skills.map((s) => s.id);
  const pluginDirMap = toChildDirMap(shelfScan.pluginLibraryMap, "plugins");
  const skillDirMap = toChildDirMap(shelfScan.skillLibraryMap, "skills");
  const projectStatuses: Record<string, ProjectStatus> = {};

  await Promise.all(
    state.projects.map(async (project) => {
      projectStatuses[project.id] = await readProjectStatus(
        project.id,
        project.path,
        shelfScan.allPluginDirs,
        installedShelfPluginIds,
        pluginDirMap,
        {
          skillDirs: shelfScan.allSkillDirs,
          installedShelfSkillIds,
          skillDirMap,
        }
      );
    })
  );

  return {
    env: toEnvPaths(
      config,
      shelfScan.customLibraryInfos,
      shelfScan.defaultHasPluginsDir,
      shelfScan.defaultHasSkillsDir
    ),
    activeProjectId: state.activeProjectId,
    projects: state.projects,
    projectStatuses,
    shelfPlugins: shelfScan.plugins,
    globalPlugins,
    shelfSkills: shelfScan.skills,
    globalSkills,
    presets: state.presets,
  };
}

function summarizeSnapshot(snapshot: AppStateSnapshot): string {
  const activeProject = snapshot.projects.find((p) => p.id === snapshot.activeProjectId);
  const status = activeProject ? snapshot.projectStatuses[activeProject.id] : undefined;
  const activePluginCount = status?.enabledPlugins.length ?? 0;
  const activeSkillCount = status?.enabledSkills.length ?? 0;
  const projectLabel = activeProject
    ? `${activeProject.name} (${activePluginCount} plugins, ${activeSkillCount} skills enabled)`
    : "none";
  return `Plugin Shelf ready — Active project: ${projectLabel}. Shelf: ${snapshot.shelfPlugins.length} plugins / ${snapshot.shelfSkills.length} skills, Global: ${snapshot.globalPlugins.length} plugins / ${snapshot.globalSkills.length} skills, Presets: ${snapshot.presets.length}.`;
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
    "shelf_pick_folder",
    {
      title: "Pick Folder",
      description: "Open the OS native folder selection dialog and return the chosen path.",
      inputSchema: {
        prompt: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ prompt }) => {
      try {
        const result = await pickFolderNative(prompt);
        return okResult(
          result.cancelled ? "Folder selection cancelled." : `Selected "${result.path}".`,
          result
        );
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
        const shelfScan = await scanAllShelfLibraries(
          config.libraryDir,
          state.customLibraryDirs,
          config.pluginRoot
        );
        await toggleProjectPlugin(
          project.path,
          shelfScan.allPluginDirs,
          pluginId,
          enabled,
          shelfScan.plugins.map((p) => p.id),
          toChildDirMap(shelfScan.pluginLibraryMap, "plugins")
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
        const shelfScan = await scanAllShelfLibraries(
          config.libraryDir,
          state.customLibraryDirs,
          config.pluginRoot
        );
        await writeProjectPlugins(
          project.path,
          shelfScan.allPluginDirs,
          pluginIds,
          toChildDirMap(shelfScan.pluginLibraryMap, "plugins")
        );
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(`Updated plugins for ${project.name}.`, snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_toggle_skill",
    {
      title: "Toggle Skill",
      description: "Enable or disable a shelf skill for a project.",
      inputSchema: {
        projectId: z.string().min(1),
        skillId: z.string().min(1),
        enabled: z.boolean(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, skillId, enabled }) => {
      try {
        const state = await store.read();
        const project = state.projects.find((p) => p.id === projectId);
        if (!project) {
          throw new Error(`Project not found: ${projectId}`);
        }
        const shelfScan = await scanAllShelfLibraries(
          config.libraryDir,
          state.customLibraryDirs,
          config.pluginRoot
        );
        await toggleProjectSkill(
          project.path,
          shelfScan.allSkillDirs,
          skillId,
          enabled,
          shelfScan.skills.map((s) => s.id),
          toChildDirMap(shelfScan.skillLibraryMap, "skills")
        );
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(
          `${enabled ? "Enabled" : "Disabled"} skill "${skillId}" for ${project.name}.`,
          snapshot
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_set_project_skills",
    {
      title: "Set Project Skills",
      description: "Replace the shelf skills include_only list for a project.",
      inputSchema: {
        projectId: z.string().min(1),
        skillIds: z.array(z.string()),
      },
      _meta: APP_ONLY_META,
    },
    async ({ projectId, skillIds }) => {
      try {
        const state = await store.read();
        const project = state.projects.find((p) => p.id === projectId);
        if (!project) {
          throw new Error(`Project not found: ${projectId}`);
        }
        const shelfScan = await scanAllShelfLibraries(
          config.libraryDir,
          state.customLibraryDirs,
          config.pluginRoot
        );
        await writeProjectSkills(
          project.path,
          shelfScan.allSkillDirs,
          skillIds,
          toChildDirMap(shelfScan.skillLibraryMap, "skills")
        );
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(`Updated skills for ${project.name}.`, snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_toggle_git_exclude",
    {
      title: "Toggle Git Exclude",
      description: "Add or remove .agents/plugins.json and .agents/skills.json from .git/info/exclude.",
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
            ? `Added .agents/plugins.json and .agents/skills.json to .git/info/exclude in ${project.name}.`
            : `Removed .agents/plugins.json and .agents/skills.json from .git/info/exclude in ${project.name}.`,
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
      description: "Create or update a named plugin and skill preset.",
      inputSchema: {
        id: z.string().optional(),
        name: z.string().min(1),
        description: z.string().optional(),
        plugins: z.array(z.string()),
        skills: z.array(z.string()).optional(),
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

        const shelfScan = await scanAllShelfLibraries(
          config.libraryDir,
          state.customLibraryDirs,
          config.pluginRoot
        );
        const shelfPluginIdSet = new Set(shelfScan.plugins.map((p) => p.id));
        const shelfSkillIdSet = new Set(shelfScan.skills.map((s) => s.id));
        const pluginDirMap = toChildDirMap(shelfScan.pluginLibraryMap, "plugins");
        const skillDirMap = toChildDirMap(shelfScan.skillLibraryMap, "skills");

        const availablePlugins = preset.plugins.filter((id) => shelfPluginIdSet.has(id));
        const missingPlugins = preset.plugins.filter((id) => !shelfPluginIdSet.has(id));

        const presetSkills = preset.skills ?? [];
        const availableSkills = presetSkills.filter((id) => shelfSkillIdSet.has(id));
        const missingSkills = presetSkills.filter((id) => !shelfSkillIdSet.has(id));

        let nextPluginIds = availablePlugins;
        let nextSkillIds = availableSkills;
        if (mode === "merge") {
          const [current, currentSkills] = await Promise.all([
            readProjectStatus(
              project.id,
              project.path,
              shelfScan.allPluginDirs,
              shelfScan.plugins.map((p) => p.id),
              pluginDirMap
            ),
            readProjectSkillsStatus(
              project.path,
              shelfScan.allSkillDirs,
              shelfScan.skills.map((s) => s.id),
              skillDirMap
            ),
          ]);
          if (current.configParseError) {
            throw new Error(`Refusing to modify malformed .agents/plugins.json: ${current.configParseError}`);
          }
          if (currentSkills.configParseError) {
            throw new Error(`Refusing to modify malformed .agents/skills.json: ${currentSkills.configParseError}`);
          }
          nextPluginIds = Array.from(new Set([...current.enabledPlugins, ...availablePlugins]));
          nextSkillIds = Array.from(new Set([...currentSkills.enabledIds, ...availableSkills]));
        }

        await writeProjectPlugins(
          project.path,
          shelfScan.allPluginDirs,
          nextPluginIds,
          pluginDirMap
        );
        await writeProjectSkills(
          project.path,
          shelfScan.allSkillDirs,
          nextSkillIds,
          skillDirMap
        );

        const snapshot = await buildAppStateSnapshot(config, store);
        const result: ApplyPresetResult = {
          state: snapshot,
          appliedCount: availablePlugins.length,
          missingPlugins,
          appliedSkillsCount: availableSkills.length,
          missingSkills,
        };
        const missingTotal = missingPlugins.length + missingSkills.length;
        const missingNote =
          missingTotal > 0 ? ` (${missingTotal} missing from shelf)` : "";
        return okResult(
          `Applied preset "${preset.name}" (${availablePlugins.length} plugins, ${availableSkills.length} skills)${missingNote}.`,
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
        let baseDir = config.globalPluginsDir;
        if (location === "shelf") {
          const state = await store.read();
          const shelfScan = await scanAllShelfLibraries(
            config.libraryDir,
            state.customLibraryDirs,
            config.pluginRoot
          );
          const libDir = shelfScan.pluginLibraryMap.get(pluginId) ?? config.libraryDir;
          baseDir = path.join(libDir, "plugins");
        }
        const inspection = await inspectPlugin(pluginId, location, baseDir, config.pluginRoot);
        return okResult(`Inspected "${inspection.plugin.displayName}".`, inspection);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_inspect_skill",
    {
      title: "Inspect Skill",
      description: "Inspect a skill's metadata and file listing.",
      inputSchema: {
        skillId: z.string().min(1),
        location: z.enum(["shelf", "global"]),
      },
      _meta: APP_ONLY_META,
    },
    async ({ skillId, location }) => {
      try {
        let baseDir = config.globalSkillsDir;
        let libDir: string | undefined;
        let isCustomLibrary: boolean | undefined;
        if (location === "shelf") {
          const state = await store.read();
          const shelfScan = await scanAllShelfLibraries(
            config.libraryDir,
            state.customLibraryDirs,
            config.pluginRoot
          );
          libDir = shelfScan.skillLibraryMap.get(skillId) ?? config.libraryDir;
          isCustomLibrary = libDir !== config.libraryDir;
          baseDir = path.join(libDir, "skills");
        }
        const inspection = await inspectSkill(skillId, location, baseDir, libDir, isCustomLibrary);
        return okResult(`Inspected skill "${inspection.skill.displayName}".`, inspection);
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
        if (direction === "to_shelf") {
          await migrateLegacyDefaultLibrary(config.libraryDir);
        }
        let shelfLibDir = config.libraryDir;
        if (direction === "to_global") {
          const state = await store.read();
          const shelfScan = await scanAllShelfLibraries(
            config.libraryDir,
            state.customLibraryDirs,
            config.pluginRoot
          );
          shelfLibDir = shelfScan.pluginLibraryMap.get(pluginId) ?? config.libraryDir;
        }
        await movePlugin(config, pluginId, direction, shelfLibDir);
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
    "shelf_move_skill",
    {
      title: "Move Skill",
      description: "Move a skill between global skills and the shelf library.",
      inputSchema: {
        skillId: z.string().min(1),
        direction: z.enum(["to_shelf", "to_global"]),
      },
      _meta: APP_ONLY_META,
    },
    async ({ skillId, direction }) => {
      try {
        let shelfLibDir = config.libraryDir;
        if (direction === "to_global") {
          const state = await store.read();
          const shelfScan = await scanAllShelfLibraries(
            config.libraryDir,
            state.customLibraryDirs,
            config.pluginRoot
          );
          shelfLibDir = shelfScan.skillLibraryMap.get(skillId) ?? config.libraryDir;
        }
        await moveSkill(config, skillId, direction, shelfLibDir);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(
          `Moved skill "${skillId}" to ${direction === "to_shelf" ? "shelf library" : "global skills"}.`,
          snapshot
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_add_library_dir",
    {
      title: "Add Custom Library Folder",
      description:
        "Register a custom library folder containing a plugins/ and/or skills/ subdirectory.",
      inputSchema: {
        path: z.string().min(1),
      },
      _meta: APP_ONLY_META,
    },
    async ({ path: folderPath }) => {
      try {
        const added = await store.addCustomLibraryDir(folderPath, config.libraryDir);
        const snapshot = await buildAppStateSnapshot(config, store);
        const info = snapshot.env.customLibraryDirs.find((d) => d.path === added.path);
        const pluginCount = info?.pluginCount ?? 0;
        const skillCount = info?.skillCount ?? 0;
        return okResult(
          `Added library folder (${pluginCount} plugin(s), ${skillCount} skill(s) discovered).`,
          snapshot
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_remove_library_dir",
    {
      title: "Remove Custom Library Folder",
      description:
        "Remove a custom library folder from Plugin Shelf without deleting any files on disk.",
      inputSchema: {
        path: z.string().min(1),
      },
      _meta: APP_ONLY_META,
    },
    async ({ path: folderPath }) => {
      try {
        await store.removeCustomLibraryDir(folderPath);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult("Removed custom library folder.", snapshot);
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
        const state = await store.read();
        const [shelfScan, globalPlugins] = await Promise.all([
          scanAllShelfLibraries(config.libraryDir, state.customLibraryDirs, config.pluginRoot),
          scanPluginDirectory(config.globalPluginsDir, "global", config.pluginRoot),
        ]);
        const result = await scanFolderForPlugins(
          folderPath,
          new Set(shelfScan.plugins.map((p) => p.id)),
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
        await migrateLegacyDefaultLibrary(config.libraryDir);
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
        const state = await store.read();
        const shelfScan = await scanAllShelfLibraries(
          config.libraryDir,
          state.customLibraryDirs,
          config.pluginRoot
        );
        const owningDir = shelfScan.pluginLibraryMap.get(pluginId) ?? config.libraryDir;
        await removeFromShelf(config, pluginId, confirmDeleteDirectory, owningDir);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(`Removed "${pluginId}" from shelf library.`, snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "shelf_remove_skill_from_shelf",
    {
      title: "Remove Skill from Shelf",
      description: "Unlink a symlinked skill or delete a copied directory from the shelf library.",
      inputSchema: {
        skillId: z.string().min(1),
        confirmDeleteDirectory: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ skillId, confirmDeleteDirectory }) => {
      try {
        const state = await store.read();
        const shelfScan = await scanAllShelfLibraries(
          config.libraryDir,
          state.customLibraryDirs,
          config.pluginRoot
        );
        const owningDir = shelfScan.skillLibraryMap.get(skillId) ?? config.libraryDir;
        await removeSkillFromShelf(config, skillId, confirmDeleteDirectory, owningDir);
        const snapshot = await buildAppStateSnapshot(config, store);
        return okResult(`Removed skill "${skillId}" from shelf library.`, snapshot);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return server;
}
