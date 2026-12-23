import { useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  AlertTriangle,
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  FolderPlus,
  Package,
  Search,
  XCircle,
} from "lucide-react";
import type { PluginLocation, PluginSummary, ProjectRecord, ProjectStatus } from "../../shared/types";
import { PluginCard } from "./PluginCard";

interface PluginsViewProps {
  activeProject: ProjectRecord | null;
  activeStatus: ProjectStatus | null;
  shelfPlugins: PluginSummary[];
  globalPlugins: PluginSummary[];
  inspectedKey: string | null;
  onAddProject: (path: string) => Promise<unknown>;
  onPickFolder: (prompt?: string) => Promise<string | null>;
  onTogglePlugin: (pluginId: string, enabled: boolean) => void;
  onDisableAll: () => void;
  onSaveAsPreset: () => void;
  onInspect: (pluginId: string, location: PluginLocation) => void;
  onMovePlugin: (pluginId: string, direction: "to_shelf" | "to_global") => void;
  onGoToLibrary: () => void;
}

const listVariants = {
  hidden: {},
  show: {
    transition: {
      staggerChildren: 0.025,
    },
  },
};

export function PluginsView({
  activeProject,
  activeStatus,
  shelfPlugins,
  globalPlugins,
  inspectedKey,
  onAddProject,
  onPickFolder,
  onTogglePlugin,
  onDisableAll,
  onSaveAsPreset,
  onInspect,
  onMovePlugin,
  onGoToLibrary,
}: PluginsViewProps) {
  const [query, setQuery] = useState("");
  const [newProjectPath, setNewProjectPath] = useState("");
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState(false);
  const [globalExpanded, setGlobalExpanded] = useState(true);

  const normalizedQuery = query.trim().toLowerCase();
  const enabledSet = useMemo(
    () => new Set(activeStatus?.enabledPlugins ?? []),
    [activeStatus?.enabledPlugins]
  );

  const filterPlugin = (p: PluginSummary) => {
    if (!normalizedQuery) return true;
    return (
      p.displayName.toLowerCase().includes(normalizedQuery) ||
      p.id.toLowerCase().includes(normalizedQuery) ||
      (p.description?.toLowerCase().includes(normalizedQuery) ?? false)
    );
  };

  const filteredShelf = useMemo(
    () => shelfPlugins.filter(filterPlugin),
    [shelfPlugins, normalizedQuery]
  );
  const filteredGlobal = useMemo(
    () => globalPlugins.filter(filterPlugin),
    [globalPlugins, normalizedQuery]
  );

  const canToggle = Boolean(activeProject && activeStatus && !activeStatus.configParseError);
  const enabledCount = activeStatus?.enabledPlugins.length ?? 0;

  const handleFirstProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectPath.trim() || adding) return;
    setAdding(true);
    try {
      const res = await onAddProject(newProjectPath);
      if (res) setNewProjectPath("");
    } finally {
      setAdding(false);
    }
  };

  const handleBrowseFirstProject = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const selected = await onPickFolder("Select a project folder");
      if (selected) {
        setNewProjectPath(selected);
      }
    } finally {
      setPicking(false);
    }
  };

  return (
    <div className="ps-stack">
      {!activeProject && (
        <div className="ps-empty">
          <FolderPlus size={22} style={{ color: "var(--ps-text-tertiary)" }} />
          <h3 className="ps-empty-title">No project selected</h3>
          <p className="ps-empty-text">
            Add a project directory to toggle shelf plugins per project using native{" "}
            <code>.agents/plugins.json</code> files.
          </p>
          <form
            className="ps-row"
            style={{ width: "100%", maxWidth: 400, flexWrap: "nowrap" }}
            onSubmit={handleFirstProject}
          >
            <input
              type="text"
              className="ps-input ps-input-mono"
              placeholder="~/Workspace/my-project"
              value={newProjectPath}
              onChange={(e) => setNewProjectPath(e.target.value)}
            />
            <button
              type="button"
              className="ps-icon-btn ps-icon-btn-bordered"
              title="Browse for a project folder"
              aria-label="Browse for a project folder"
              disabled={picking}
              onClick={() => void handleBrowseFirstProject()}
            >
              <FolderOpen size={14} />
            </button>
            <button
              type="submit"
              className="ps-btn ps-btn-primary"
              disabled={!newProjectPath.trim() || adding}
            >
              Add
            </button>
          </form>
        </div>
      )}

      {activeStatus?.configParseError && (
        <div className="ps-banner ps-banner-danger">
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            <strong>Cannot edit .agents/plugins.json</strong>
            <div className="ps-mono" style={{ marginTop: 2 }}>
              {activeStatus.configParseError}
            </div>
          </div>
        </div>
      )}

      <div className="ps-row">
        <div className="ps-search-wrap">
          <Search size={14} className="ps-search-icon" />
          <input
            type="search"
            className="ps-input ps-search-input"
            placeholder="Search plugins..."
            aria-label="Search plugins"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {activeProject && (
          <div className="ps-row" style={{ gap: 6 }}>
            {enabledCount > 0 && (
              <button
                type="button"
                className="ps-btn ps-btn-sm"
                onClick={onDisableAll}
                disabled={!canToggle}
                title="Disable all shelf plugins for this project"
              >
                <XCircle size={13} /> Disable all
              </button>
            )}
            <button
              type="button"
              className="ps-btn ps-btn-sm"
              onClick={onSaveAsPreset}
              disabled={shelfPlugins.length === 0}
              title="Save enabled plugins as a reusable preset"
            >
              <BookmarkPlus size={13} /> Save preset
            </button>
          </div>
        )}
      </div>

      {/* Shelf Plugins */}
      <section>
        <div className="ps-section-header">
          <span className="ps-section-label">
            Shelf Plugins <span className="ps-tab-count">{filteredShelf.length}</span>
          </span>
          {activeProject && (
            <span style={{ fontSize: 11.5, color: "var(--ps-text-tertiary)" }}>
              Per-project
            </span>
          )}
        </div>

        {shelfPlugins.length === 0 ? (
          <div className="ps-empty" style={{ padding: "18px 14px" }}>
            <Package size={20} style={{ color: "var(--ps-text-tertiary)" }} />
            <p className="ps-empty-text">
              Your shelf library is empty. Import plugins from disk or move a global plugin here to
              make it switchable per project.
            </p>
            <button type="button" className="ps-btn ps-btn-sm ps-btn-primary" onClick={onGoToLibrary}>
              Open Library
            </button>
          </div>
        ) : filteredShelf.length === 0 ? (
          <div className="ps-banner ps-banner-neutral">
            No shelf plugins match “{query}”.
          </div>
        ) : (
          <motion.div
            className="ps-grid"
            variants={listVariants}
            initial="hidden"
            animate="show"
          >
            {filteredShelf.map((plugin) => (
              <PluginCard
                key={plugin.id}
                plugin={plugin}
                enabled={enabledSet.has(plugin.id)}
                canToggle={canToggle}
                isInspected={inspectedKey === `shelf:${plugin.id}`}
                onToggle={(next) => onTogglePlugin(plugin.id, next)}
                onInspect={() => onInspect(plugin.id, "shelf")}
                onMove={() => onMovePlugin(plugin.id, "to_global")}
              />
            ))}
          </motion.div>
        )}
      </section>

      {/* Global Plugins */}
      <section>
        <div className="ps-section-header">
          <button
            type="button"
            className="ps-collapsible-btn"
            onClick={() => setGlobalExpanded((v) => !v)}
            aria-expanded={globalExpanded}
          >
            {globalExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span>
              Global Plugins <span className="ps-tab-count">{filteredGlobal.length}</span>
            </span>
          </button>
          <span style={{ fontSize: 11.5, color: "var(--ps-text-tertiary)" }}>
            Always active
          </span>
        </div>

        {globalExpanded && (
          <>
            {filteredGlobal.length === 0 ? (
              <div className="ps-banner ps-banner-neutral">
                {normalizedQuery
                  ? `No global plugins match “${query}”.`
                  : "No global plugins found."}
              </div>
            ) : (
              <motion.div
                className="ps-grid"
                variants={listVariants}
                initial="hidden"
                animate="show"
              >
                {filteredGlobal.map((plugin) => (
                  <PluginCard
                    key={plugin.id}
                    plugin={plugin}
                    isInspected={inspectedKey === `global:${plugin.id}`}
                    onInspect={() => onInspect(plugin.id, "global")}
                    onMove={() => onMovePlugin(plugin.id, "to_shelf")}
                  />
                ))}
              </motion.div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
