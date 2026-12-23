import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Info } from "lucide-react";
import type {
  PluginInspection,
  PluginLocation,
  PluginSummary,
  PresetRecord,
  SkillInspection,
  SkillSummary,
} from "../shared/types";
import { useShelfApp } from "./hooks/useShelfApp";
import { Header } from "./components/Header";
import { TabBar, type ShelfTab } from "./components/TabBar";
import { PluginsView } from "./components/PluginsView";
import { PresetsView } from "./components/PresetsView";
import { LibraryView } from "./components/LibraryView";
import { InspectorDrawer } from "./components/InspectorDrawer";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ToastHost } from "./components/ToastHost";

function useIsWide(breakpoint = 640): boolean {
  const [wide, setWide] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= breakpoint : false
  );

  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${breakpoint}px)`);
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [breakpoint]);

  return wide;
}

export function App() {
  const shelf = useShelfApp();
  const isWide = useIsWide(640);
  const [activeTab, setActiveTab] = useState<ShelfTab>("plugins");
  const [openCreatePresetWithCurrent, setOpenCreatePresetWithCurrent] = useState(false);

  // Inspector state
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorLoading, setInspectorLoading] = useState(false);
  const [inspection, setInspection] = useState<PluginInspection | null>(null);
  const [skillInspection, setSkillInspection] = useState<SkillInspection | null>(null);
  const [inspectedKey, setInspectedKey] = useState<string | null>(null);

  // Confirm modal state
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const state = shelf.state;
  const activeProject = useMemo(() => {
    if (!state?.activeProjectId) return null;
    return state.projects.find((p) => p.id === state.activeProjectId) ?? null;
  }, [state]);

  const activeStatus = useMemo(() => {
    if (!state || !activeProject) return null;
    return state.projectStatuses[activeProject.id] ?? null;
  }, [state, activeProject]);

  const handleInspectPlugin = useCallback(
    async (pluginId: string, location: PluginLocation) => {
      const key = `plugin:${location}:${pluginId}`;
      setInspectedKey(key);
      setSkillInspection(null);
      setInspectorOpen(true);
      setInspectorLoading(true);
      const data = await shelf.inspectPlugin(pluginId, location);
      if (data) {
        setInspection(data);
      }
      setInspectorLoading(false);
    },
    [shelf]
  );

  const handleInspectSkill = useCallback(
    async (skillId: string, location: PluginLocation) => {
      const key = `skill:${location}:${skillId}`;
      setInspectedKey(key);
      setInspection(null);
      setInspectorOpen(true);
      setInspectorLoading(true);
      const data = await shelf.inspectSkill(skillId, location);
      if (data) {
        setSkillInspection(data);
      }
      setInspectorLoading(false);
    },
    [shelf]
  );

  const handleCloseInspector = useCallback(() => {
    setInspectorOpen(false);
    setInspectedKey(null);
  }, []);

  const handleMovePlugin = useCallback(
    async (pluginId: string, direction: "to_shelf" | "to_global") => {
      const res = await shelf.movePlugin(pluginId, direction);
      if (res && inspectorOpen && inspection?.plugin.id === pluginId) {
        const nextLoc: PluginLocation = direction === "to_shelf" ? "shelf" : "global";
        setInspectedKey(`plugin:${nextLoc}:${pluginId}`);
        const updated = await shelf.inspectPlugin(pluginId, nextLoc);
        if (updated) setInspection(updated);
      }
    },
    [shelf, inspectorOpen, inspection]
  );

  const handleMoveSkill = useCallback(
    async (skillId: string, direction: "to_shelf" | "to_global") => {
      const res = await shelf.moveSkill(skillId, direction);
      if (res && inspectorOpen && skillInspection?.skill.id === skillId) {
        const nextLoc: PluginLocation = direction === "to_shelf" ? "shelf" : "global";
        setInspectedKey(`skill:${nextLoc}:${skillId}`);
        const updated = await shelf.inspectSkill(skillId, nextLoc);
        if (updated) setSkillInspection(updated);
      }
    },
    [shelf, inspectorOpen, skillInspection]
  );

  const handleDisableAll = useCallback(() => {
    if (!activeProject) return;
    const tasks: Array<Promise<unknown>> = [];
    if (activeStatus && !activeStatus.configParseError && activeStatus.enabledPlugins.length > 0) {
      tasks.push(shelf.setProjectPlugins(activeProject.id, []));
    }
    if (
      activeStatus &&
      !activeStatus.skillsConfigParseError &&
      activeStatus.enabledSkills.length > 0
    ) {
      tasks.push(shelf.setProjectSkills(activeProject.id, []));
    }
    void Promise.all(tasks).then(() => {
      shelf.pushToast("success", "All shelf plugins and skills disabled");
    });
  }, [activeProject, activeStatus, shelf]);

  const handleRequestRemovePlugin = useCallback(
    (plugin: PluginSummary) => {
      if (plugin.isSymlink) {
        void shelf.removeFromShelf(plugin.id, false).then((res) => {
          if (res && inspectedKey === `plugin:shelf:${plugin.id}`) {
            handleCloseInspector();
          }
        });
        return;
      }
      setConfirmState({
        title: `Delete “${plugin.displayName}”?`,
        description: `This permanently deletes the copied directory inside your shelf library (${plugin.path}). This cannot be undone.`,
        confirmLabel: "Delete copy",
        onConfirm: () => {
          setConfirmState(null);
          void shelf.removeFromShelf(plugin.id, true).then((res) => {
            if (res && inspectedKey === `plugin:shelf:${plugin.id}`) {
              handleCloseInspector();
            }
          });
        },
      });
    },
    [shelf, inspectedKey, handleCloseInspector]
  );

  const handleRequestRemoveSkill = useCallback(
    (skill: SkillSummary) => {
      if (skill.isSymlink) {
        void shelf.removeSkillFromShelf(skill.id, false).then((res) => {
          if (res && inspectedKey === `skill:shelf:${skill.id}`) {
            handleCloseInspector();
          }
        });
        return;
      }
      setConfirmState({
        title: `Delete “${skill.displayName}”?`,
        description: `This permanently deletes the copied directory inside your shelf library (${skill.path}). This cannot be undone.`,
        confirmLabel: "Delete copy",
        onConfirm: () => {
          setConfirmState(null);
          void shelf.removeSkillFromShelf(skill.id, true).then((res) => {
            if (res && inspectedKey === `skill:shelf:${skill.id}`) {
              handleCloseInspector();
            }
          });
        },
      });
    },
    [shelf, inspectedKey, handleCloseInspector]
  );

  const handleRequestDeletePreset = useCallback(
    (preset: PresetRecord) => {
      setConfirmState({
        title: `Delete preset “${preset.name}”?`,
        description:
          "Projects already configured with these plugins and skills will remain unchanged.",
        confirmLabel: "Delete preset",
        onConfirm: () => {
          setConfirmState(null);
          void shelf.deletePreset(preset.id);
        },
      });
    },
    [shelf]
  );

  const handleSaveAsPreset = useCallback(() => {
    setOpenCreatePresetWithCurrent(true);
    setActiveTab("presets");
  }, []);

  if (!state) {
    return (
      <div className="ps-shell" style={{ alignItems: "center", justifyContent: "center" }}>
        <span style={{ color: "var(--ps-text-secondary)", fontSize: 13 }}>
          {shelf.isConnecting ? "Connecting to Plugin Shelf…" : "Loading…"}
        </span>
      </div>
    );
  }

  return (
    <div className="ps-shell">
      <Header
        projects={state.projects}
        activeProject={activeProject}
        activeStatus={activeStatus}
        projectStatuses={state.projectStatuses}
        isRefreshing={shelf.isRefreshing}
        onRefresh={() => void shelf.refreshState()}
        onSelectProject={(id) => void shelf.selectProject(id)}
        onAddProject={(path, name) => shelf.addProject(path, name)}
        onPickFolder={(prompt) => shelf.pickFolder(prompt)}
        onRemoveProject={(id) => void shelf.removeProject(id)}
        onToggleGitExclude={(projectId, exclude) =>
          void shelf.toggleGitExclude(projectId, exclude)
        }
      />

      <TabBar
        activeTab={activeTab}
        onChange={setActiveTab}
        counts={{
          plugins:
            state.shelfPlugins.length +
            state.globalPlugins.length +
            state.shelfSkills.length +
            state.globalSkills.length,
          presets: state.presets.length,
          library: state.shelfPlugins.length + state.shelfSkills.length,
        }}
      />

      <div className="ps-body">
        <main className="ps-main">
          {shelf.isStandalone && (
            <div className="ps-banner ps-banner-info" style={{ marginBottom: 12 }}>
              <Info size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                Standalone preview mode — open inside Antigravity to manage live plugins, skills,
                and projects.
              </span>
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14, ease: [0.2, 0, 0, 1] }}
            >
              {activeTab === "plugins" && (
                <PluginsView
                  activeProject={activeProject}
                  activeStatus={activeStatus}
                  shelfPlugins={state.shelfPlugins}
                  globalPlugins={state.globalPlugins}
                  shelfSkills={state.shelfSkills}
                  globalSkills={state.globalSkills}
                  inspectedKey={inspectedKey}
                  onAddProject={(path) => shelf.addProject(path)}
                  onPickFolder={(prompt) => shelf.pickFolder(prompt)}
                  onTogglePlugin={(pluginId, enabled) => {
                    if (activeProject) {
                      void shelf.togglePlugin(activeProject.id, pluginId, enabled);
                    }
                  }}
                  onToggleSkill={(skillId, enabled) => {
                    if (activeProject) {
                      void shelf.toggleSkill(activeProject.id, skillId, enabled);
                    }
                  }}
                  onDisableAll={handleDisableAll}
                  onSaveAsPreset={handleSaveAsPreset}
                  onInspectPlugin={(id, loc) => void handleInspectPlugin(id, loc)}
                  onInspectSkill={(id, loc) => void handleInspectSkill(id, loc)}
                  onMovePlugin={(id, dir) => void handleMovePlugin(id, dir)}
                  onMoveSkill={(id, dir) => void handleMoveSkill(id, dir)}
                  onGoToLibrary={() => setActiveTab("library")}
                />
              )}

              {activeTab === "presets" && (
                <PresetsView
                  presets={state.presets}
                  shelfPlugins={state.shelfPlugins}
                  shelfSkills={state.shelfSkills}
                  activeProject={activeProject}
                  enabledPluginIds={activeStatus?.enabledPlugins ?? []}
                  enabledSkillIds={activeStatus?.enabledSkills ?? []}
                  openCreateWithCurrent={openCreatePresetWithCurrent}
                  onConsumeOpenCreate={() => setOpenCreatePresetWithCurrent(false)}
                  onSavePreset={(payload) => shelf.savePreset(payload)}
                  onApplyPreset={(presetId) => {
                    if (activeProject) {
                      void shelf.applyPreset(activeProject.id, presetId, "replace");
                    }
                  }}
                  onRequestDeletePreset={handleRequestDeletePreset}
                />
              )}

              {activeTab === "library" && (
                <LibraryView
                  env={state.env}
                  shelfPlugins={state.shelfPlugins}
                  shelfSkills={state.shelfSkills}
                  onAddLibraryDir={(folderPath) => shelf.addLibraryDir(folderPath)}
                  onRemoveLibraryDir={(folderPath) => shelf.removeLibraryDir(folderPath)}
                  onScanFolder={(folderPath) => shelf.scanFolder(folderPath)}
                  onImportPlugin={(sourcePath, mode) => shelf.importPlugin(sourcePath, mode)}
                  onInspectPlugin={(id, loc) => void handleInspectPlugin(id, loc)}
                  onInspectSkill={(id, loc) => void handleInspectSkill(id, loc)}
                  onMovePluginToGlobal={(id) => void handleMovePlugin(id, "to_global")}
                  onMoveSkillToGlobal={(id) => void handleMoveSkill(id, "to_global")}
                  onRequestRemovePlugin={handleRequestRemovePlugin}
                  onRequestRemoveSkill={handleRequestRemoveSkill}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        <InspectorDrawer
          open={inspectorOpen}
          isWide={isWide}
          loading={inspectorLoading}
          inspection={inspection}
          skillInspection={skillInspection}
          onClose={handleCloseInspector}
          onMovePlugin={(id, dir) => void handleMovePlugin(id, dir)}
          onMoveSkill={(id, dir) => void handleMoveSkill(id, dir)}
        />
      </div>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ""}
        description={confirmState?.description ?? ""}
        confirmLabel={confirmState?.confirmLabel}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />

      <ToastHost toasts={shelf.toasts} onDismiss={shelf.dismissToast} />
    </div>
  );
}
