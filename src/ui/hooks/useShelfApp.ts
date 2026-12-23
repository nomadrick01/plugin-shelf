import { useCallback, useEffect, useRef, useState } from "react";
import {
  App as McpApp,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import type {
  ApplyPresetResult,
  AppStateSnapshot,
  PickFolderResult,
  PluginInspection,
  PluginLocation,
  ScanFolderResult,
  SkillInspection,
} from "../../shared/types";

export interface ToastMessage {
  id: string;
  variant: "success" | "info" | "error";
  text: string;
}

type ToolCallResult = {
  isError?: boolean;
  structuredContent?: unknown;
  content?: Array<{ type: string; text?: string }>;
};

function extractToolError(result: ToolCallResult): string {
  const textPart = result.content?.find((c) => c.type === "text" && typeof c.text === "string");
  return textPart?.text || "Tool call failed";
}

function applyThemeContext(
  ctx:
    | {
        theme?: "light" | "dark";
        styles?: { variables?: Parameters<typeof applyHostStyleVariables>[0] };
      }
    | null
    | undefined
) {
  if (!ctx) return;
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.dataset.theme = ctx.theme;
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
}

function isAppStateSnapshot(val: unknown): val is AppStateSnapshot {
  return (
    typeof val === "object" &&
    val !== null &&
    "shelfPlugins" in val &&
    "globalPlugins" in val &&
    "projects" in val
  );
}

const EMPTY_DEV_STATE: AppStateSnapshot = {
  env: {
    libraryDir: "~/.gemini/plugin-shelf/library",
    libraryDirDisplay: "~/.gemini/plugin-shelf/library",
    defaultHasPluginsDir: false,
    defaultHasSkillsDir: false,
    customLibraryDirs: [],
    globalPluginsDir: "~/.gemini/config/plugins",
    globalSkillsDir: "~/.gemini/config/skills",
    dataDir: "~/.gemini/plugin-shelf",
  },
  activeProjectId: null,
  projects: [],
  projectStatuses: {},
  shelfPlugins: [],
  globalPlugins: [],
  shelfSkills: [],
  globalSkills: [],
  presets: [],
};

export function useShelfApp() {
  const appRef = useRef<McpApp | null>(null);
  const [state, setState] = useState<AppStateSnapshot | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isConnecting, setIsConnecting] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((variant: ToastMessage["variant"], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, variant, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const callTool = useCallback(
    async <T = unknown,>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
      const app = appRef.current;
      if (!app) {
        throw new Error("Host bridge is not connected (standalone browser preview)");
      }
      const result = (await app.callServerTool({
        name,
        arguments: args,
      })) as ToolCallResult;

      if (result.isError) {
        throw new Error(extractToolError(result));
      }
      return result.structuredContent as T;
    },
    []
  );

  const refreshState = useCallback(async () => {
    if (!appRef.current) return;
    setIsRefreshing(true);
    try {
      const next = await callTool<AppStateSnapshot>("shelf_get_state");
      if (isAppStateSnapshot(next)) {
        setState(next);
      }
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Failed to refresh state");
    } finally {
      setIsRefreshing(false);
    }
  }, [callTool, pushToast]);

  useEffect(() => {
    let cancelled = false;
    const app = new McpApp({ name: "plugin-shelf", version: "0.1.0" });
    appRef.current = app;

    // Register ALL handlers BEFORE calling app.connect()
    app.onhostcontextchanged = (ctx) => {
      applyThemeContext(ctx);
    };

    app.ontoolresult = (result) => {
      const sc = (result as ToolCallResult | undefined)?.structuredContent;
      if (!cancelled && isAppStateSnapshot(sc)) {
        setState(sc);
      }
    };

    app.onerror = (err) => {
      if (!cancelled) {
        console.warn("[plugin-shelf] MCP App error:", err);
      }
    };

    // Detect standalone preview outside an iframe
    const inIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

    if (!inIframe) {
      setIsStandalone(true);
      setState(EMPTY_DEV_STATE);
      setIsConnecting(false);
      return;
    }

    (async () => {
      try {
        await app.connect();
        if (cancelled) return;
        const ctx = app.getHostContext();
        applyThemeContext(ctx);
        setIsRefreshing(true);
        const initial = await callTool<AppStateSnapshot>("shelf_get_state");
        if (!cancelled && isAppStateSnapshot(initial)) {
          setState(initial);
        }
      } catch (err) {
        if (!cancelled) {
          console.warn("[plugin-shelf] Failed to connect to host, using standalone mode:", err);
          setIsStandalone(true);
          setState(EMPTY_DEV_STATE);
        }
      } finally {
        if (!cancelled) {
          setIsRefreshing(false);
          setIsConnecting(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      appRef.current = null;
    };
  }, [callTool]);

  const mutateWithState = useCallback(
    async (
      name: string,
      args: Record<string, unknown>,
      successMsg?: string
    ): Promise<AppStateSnapshot | null> => {
      try {
        const next = await callTool<AppStateSnapshot>(name, args);
        if (isAppStateSnapshot(next)) {
          setState(next);
        }
        if (successMsg) pushToast("success", successMsg);
        return next;
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Operation failed");
        return null;
      }
    },
    [callTool, pushToast]
  );

  const togglePlugin = useCallback(
    async (projectId: string, pluginId: string, enabled: boolean) => {
      // Optimistic update
      const prevSnapshot = state;
      setState((curr) => {
        if (!curr) return curr;
        const status = curr.projectStatuses[projectId];
        if (!status) return curr;
        const nextSet = new Set(status.enabledPlugins);
        if (enabled) nextSet.add(pluginId);
        else nextSet.delete(pluginId);
        return {
          ...curr,
          projectStatuses: {
            ...curr.projectStatuses,
            [projectId]: {
              ...status,
              enabledPlugins: Array.from(nextSet).sort(),
            },
          },
        };
      });

      try {
        const next = await callTool<AppStateSnapshot>("shelf_toggle_plugin", {
          projectId,
          pluginId,
          enabled,
        });
        if (isAppStateSnapshot(next)) setState(next);
      } catch (err) {
        if (prevSnapshot) setState(prevSnapshot);
        pushToast("error", err instanceof Error ? err.message : "Failed to toggle plugin");
      }
    },
    [callTool, pushToast, state]
  );

  const setProjectPlugins = useCallback(
    async (projectId: string, pluginIds: string[], successMsg?: string) => {
      return mutateWithState(
        "shelf_set_project_plugins",
        { projectId, pluginIds },
        successMsg
      );
    },
    [mutateWithState]
  );

  const toggleSkill = useCallback(
    async (projectId: string, skillId: string, enabled: boolean) => {
      // Optimistic update
      const prevSnapshot = state;
      setState((curr) => {
        if (!curr) return curr;
        const status = curr.projectStatuses[projectId];
        if (!status) return curr;
        const nextSet = new Set(status.enabledSkills);
        if (enabled) nextSet.add(skillId);
        else nextSet.delete(skillId);
        return {
          ...curr,
          projectStatuses: {
            ...curr.projectStatuses,
            [projectId]: {
              ...status,
              enabledSkills: Array.from(nextSet).sort(),
            },
          },
        };
      });

      try {
        const next = await callTool<AppStateSnapshot>("shelf_toggle_skill", {
          projectId,
          skillId,
          enabled,
        });
        if (isAppStateSnapshot(next)) setState(next);
      } catch (err) {
        if (prevSnapshot) setState(prevSnapshot);
        pushToast("error", err instanceof Error ? err.message : "Failed to toggle skill");
      }
    },
    [callTool, pushToast, state]
  );

  const setProjectSkills = useCallback(
    async (projectId: string, skillIds: string[], successMsg?: string) => {
      return mutateWithState(
        "shelf_set_project_skills",
        { projectId, skillIds },
        successMsg
      );
    },
    [mutateWithState]
  );

  const addProject = useCallback(
    async (path: string, name?: string) => {
      const trimmed = path.trim();
      if (!trimmed) return null;
      const args: Record<string, unknown> = { path: trimmed };
      if (name?.trim()) args.name = name.trim();
      return mutateWithState("shelf_add_project", args, "Project added");
    },
    [mutateWithState]
  );

  const selectProject = useCallback(
    async (projectId: string) => {
      return mutateWithState("shelf_select_project", { projectId });
    },
    [mutateWithState]
  );

  const removeProject = useCallback(
    async (projectId: string) => {
      return mutateWithState("shelf_remove_project", { projectId }, "Project removed");
    },
    [mutateWithState]
  );

  const toggleGitExclude = useCallback(
    async (projectId: string, exclude: boolean) => {
      return mutateWithState(
        "shelf_toggle_git_exclude",
        { projectId, exclude },
        exclude ? "Added to .git/info/exclude" : "Removed from .git/info/exclude"
      );
    },
    [mutateWithState]
  );

  const savePreset = useCallback(
    async (payload: {
      id?: string;
      name: string;
      description?: string;
      plugins: string[];
      skills: string[];
    }) => {
      return mutateWithState(
        "shelf_save_preset",
        payload,
        payload.id ? "Preset updated" : "Preset saved"
      );
    },
    [mutateWithState]
  );

  const deletePreset = useCallback(
    async (presetId: string) => {
      return mutateWithState("shelf_delete_preset", { presetId }, "Preset deleted");
    },
    [mutateWithState]
  );

  const applyPreset = useCallback(
    async (projectId: string, presetId: string, mode: "replace" | "merge" = "replace") => {
      try {
        const res = await callTool<ApplyPresetResult>("shelf_apply_preset", {
          projectId,
          presetId,
          mode,
        });
        if (res && isAppStateSnapshot(res.state)) {
          setState(res.state);
        }
        const appliedPlugins = res?.appliedCount ?? 0;
        const appliedSkills = res?.appliedSkillsCount ?? 0;
        const missingCount =
          (res?.missingPlugins?.length ?? 0) + (res?.missingSkills?.length ?? 0);
        const missingNote =
          missingCount > 0 ? ` (${missingCount} missing from shelf skipped)` : "";
        pushToast(
          "success",
          `Applied ${appliedPlugins} plugin(s), ${appliedSkills} skill(s)${missingNote}`
        );
        return res;
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Failed to apply preset");
        return null;
      }
    },
    [callTool, pushToast]
  );

  const inspectPlugin = useCallback(
    async (pluginId: string, location: PluginLocation): Promise<PluginInspection | null> => {
      try {
        return await callTool<PluginInspection>("shelf_inspect_plugin", {
          pluginId,
          location,
        });
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Failed to inspect plugin");
        return null;
      }
    },
    [callTool, pushToast]
  );

  const inspectSkill = useCallback(
    async (skillId: string, location: PluginLocation): Promise<SkillInspection | null> => {
      try {
        return await callTool<SkillInspection>("shelf_inspect_skill", {
          skillId,
          location,
        });
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Failed to inspect skill");
        return null;
      }
    },
    [callTool, pushToast]
  );

  const movePlugin = useCallback(
    async (pluginId: string, direction: "to_shelf" | "to_global") => {
      const msg =
        direction === "to_shelf" ? `Moved ${pluginId} to Shelf` : `Moved ${pluginId} to Global`;
      return mutateWithState("shelf_move_plugin", { pluginId, direction }, msg);
    },
    [mutateWithState]
  );

  const moveSkill = useCallback(
    async (skillId: string, direction: "to_shelf" | "to_global") => {
      const msg =
        direction === "to_shelf" ? `Moved ${skillId} to Shelf` : `Moved ${skillId} to Global`;
      return mutateWithState("shelf_move_skill", { skillId, direction }, msg);
    },
    [mutateWithState]
  );

  const scanFolder = useCallback(
    async (folderPath: string): Promise<ScanFolderResult | null> => {
      try {
        return await callTool<ScanFolderResult>("shelf_scan_folder", { folderPath });
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Failed to scan folder");
        return null;
      }
    },
    [callTool, pushToast]
  );

  const importPlugin = useCallback(
    async (sourcePath: string, mode: "symlink" | "copy", targetId?: string) => {
      const args: Record<string, unknown> = { sourcePath, mode };
      if (targetId?.trim()) args.targetId = targetId.trim();
      return mutateWithState(
        "shelf_import_plugin",
        args,
        mode === "symlink" ? "Plugin symlinked into shelf" : "Plugin copied into shelf"
      );
    },
    [mutateWithState]
  );

  const removeFromShelf = useCallback(
    async (pluginId: string, confirmDeleteDirectory = false) => {
      return mutateWithState(
        "shelf_remove_from_shelf",
        { pluginId, confirmDeleteDirectory },
        `Removed ${pluginId} from shelf`
      );
    },
    [mutateWithState]
  );

  const removeSkillFromShelf = useCallback(
    async (skillId: string, confirmDeleteDirectory = false) => {
      return mutateWithState(
        "shelf_remove_skill_from_shelf",
        { skillId, confirmDeleteDirectory },
        `Removed ${skillId} from shelf`
      );
    },
    [mutateWithState]
  );

  const addLibraryDir = useCallback(
    async (folderPath: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const trimmed = folderPath.trim();
      if (!trimmed) {
        return { ok: false, error: "Please enter a folder path." };
      }
      try {
        const next = await callTool<AppStateSnapshot>("shelf_add_library_dir", {
          path: trimmed,
        });
        if (isAppStateSnapshot(next)) {
          setState(next);
        }
        pushToast("success", "Added library folder");
        return { ok: true };
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to add library folder";
        return { ok: false, error: message };
      }
    },
    [callTool, pushToast]
  );

  const removeLibraryDir = useCallback(
    async (folderPath: string) => {
      return mutateWithState(
        "shelf_remove_library_dir",
        { path: folderPath },
        "Removed library folder"
      );
    },
    [mutateWithState]
  );

  const pickFolder = useCallback(
    async (prompt?: string): Promise<string | null> => {
      try {
        const res = await callTool<PickFolderResult>(
          "shelf_pick_folder",
          prompt ? { prompt } : {}
        );
        if (!res || res.cancelled || !res.path) {
          return null;
        }
        return res.path;
      } catch (err) {
        pushToast("error", err instanceof Error ? err.message : "Failed to open folder picker");
        return null;
      }
    },
    [callTool, pushToast]
  );

  return {
    state,
    isStandalone,
    isConnecting,
    isRefreshing,
    toasts,
    pushToast,
    dismissToast,
    refreshState,
    togglePlugin,
    setProjectPlugins,
    toggleSkill,
    setProjectSkills,
    addProject,
    selectProject,
    removeProject,
    toggleGitExclude,
    savePreset,
    deletePreset,
    applyPreset,
    inspectPlugin,
    inspectSkill,
    movePlugin,
    moveSkill,
    scanFolder,
    importPlugin,
    removeFromShelf,
    removeSkillFromShelf,
    addLibraryDir,
    removeLibraryDir,
    pickFolder,
  };
}
