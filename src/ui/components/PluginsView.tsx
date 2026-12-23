import { useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  BookmarkPlus,
  ChevronDown,
  FolderOpen,
  FolderPlus,
  Package,
  Search,
  XCircle,
} from "lucide-react";
import type {
  PluginLocation,
  PluginSummary,
  ProjectRecord,
  ProjectStatus,
  SkillSummary,
} from "../../shared/types";
import { PluginCard } from "./PluginCard";
import { SkillCard } from "./SkillCard";

interface PluginsViewProps {
  activeProject: ProjectRecord | null;
  activeStatus: ProjectStatus | null;
  shelfPlugins: PluginSummary[];
  globalPlugins: PluginSummary[];
  shelfSkills: SkillSummary[];
  globalSkills: SkillSummary[];
  inspectedKey: string | null;
  onAddProject: (path: string) => Promise<unknown>;
  onPickFolder: (prompt?: string) => Promise<string | null>;
  onTogglePlugin: (pluginId: string, enabled: boolean) => void;
  onToggleSkill: (skillId: string, enabled: boolean) => void;
  onDisableAll: () => void;
  onSaveAsPreset: () => void;
  onInspectPlugin: (pluginId: string, location: PluginLocation) => void;
  onInspectSkill: (skillId: string, location: PluginLocation) => void;
  onMovePlugin: (pluginId: string, direction: "to_shelf" | "to_global") => void;
  onMoveSkill: (skillId: string, direction: "to_shelf" | "to_global") => void;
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

const collapseTransition = {
  duration: 0.22,
  ease: [0.22, 1, 0.36, 1] as const,
};

function CollapsibleSection({
  title,
  count,
  badge,
  expanded,
  onToggle,
  children,
}: {
  title: string;
  count: number;
  badge?: string;
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="ps-section-header">
        <button
          type="button"
          className="ps-collapsible-btn"
          onClick={onToggle}
          aria-expanded={expanded}
        >
          <motion.span
            style={{ display: "inline-flex", alignItems: "center" }}
            animate={{ rotate: expanded ? 0 : -90 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <ChevronDown size={13} />
          </motion.span>
          <span>
            {title} <span className="ps-tab-count">{count}</span>
          </span>
        </button>
        {badge && (
          <span style={{ fontSize: 11.5, color: "var(--ps-text-tertiary)" }}>
            {badge}
          </span>
        )}
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="content"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={collapseTransition}
            style={{ overflow: "hidden" }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

export function PluginsView({
  activeProject,
  activeStatus,
  shelfPlugins,
  globalPlugins,
  shelfSkills,
  globalSkills,
  inspectedKey,
  onAddProject,
  onPickFolder,
  onTogglePlugin,
  onToggleSkill,
  onDisableAll,
  onSaveAsPreset,
  onInspectPlugin,
  onInspectSkill,
  onMovePlugin,
  onMoveSkill,
  onGoToLibrary,
}: PluginsViewProps) {
  const [query, setQuery] = useState("");
  const [newProjectPath, setNewProjectPath] = useState("");
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState(false);
  const [shelfPluginsExpanded, setShelfPluginsExpanded] = useState(true);
  const [shelfSkillsExpanded, setShelfSkillsExpanded] = useState(true);
  const [globalPluginsExpanded, setGlobalPluginsExpanded] = useState(true);
  const [globalSkillsExpanded, setGlobalSkillsExpanded] = useState(true);

  const normalizedQuery = query.trim().toLowerCase();

  const enabledPluginsSet = useMemo(
    () => new Set(activeStatus?.enabledPlugins ?? []),
    [activeStatus?.enabledPlugins]
  );
  const enabledSkillsSet = useMemo(
    () => new Set(activeStatus?.enabledSkills ?? []),
    [activeStatus?.enabledSkills]
  );

  const filterItem = (item: { displayName: string; id: string; description: string | null }) => {
    if (!normalizedQuery) return true;
    return (
      item.displayName.toLowerCase().includes(normalizedQuery) ||
      item.id.toLowerCase().includes(normalizedQuery) ||
      (item.description?.toLowerCase().includes(normalizedQuery) ?? false)
    );
  };

  const filteredShelfPlugins = useMemo(
    () => shelfPlugins.filter(filterItem),
    [shelfPlugins, normalizedQuery]
  );
  const filteredShelfSkills = useMemo(
    () => shelfSkills.filter(filterItem),
    [shelfSkills, normalizedQuery]
  );
  const filteredGlobalPlugins = useMemo(
    () => globalPlugins.filter(filterItem),
    [globalPlugins, normalizedQuery]
  );
  const filteredGlobalSkills = useMemo(
    () => globalSkills.filter(filterItem),
    [globalSkills, normalizedQuery]
  );

  const canTogglePlugins = Boolean(
    activeProject && activeStatus && !activeStatus.configParseError
  );
  const canToggleSkills = Boolean(
    activeProject && activeStatus && !activeStatus.skillsConfigParseError
  );
  const canDisableAll = canTogglePlugins || canToggleSkills;
  const enabledCount =
    (activeStatus?.enabledPlugins.length ?? 0) +
    (activeStatus?.enabledSkills.length ?? 0);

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
            Add a project directory to toggle shelf plugins and skills per project using native{" "}
            <code>.agents/plugins.json</code> and <code>.agents/skills.json</code> files.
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

      {activeStatus?.skillsConfigParseError && (
        <div className="ps-banner ps-banner-danger">
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            <strong>Cannot edit .agents/skills.json</strong>
            <div className="ps-mono" style={{ marginTop: 2 }}>
              {activeStatus.skillsConfigParseError}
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
            placeholder="Search plugins & skills..."
            aria-label="Search plugins and skills"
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
                disabled={!canDisableAll}
                title="Disable all shelf plugins and skills for this project"
              >
                <XCircle size={13} /> Disable all
              </button>
            )}
            <button
              type="button"
              className="ps-btn ps-btn-sm"
              onClick={onSaveAsPreset}
              disabled={shelfPlugins.length === 0 && shelfSkills.length === 0}
              title="Save enabled plugins and skills as a reusable preset"
            >
              <BookmarkPlus size={13} /> Save preset
            </button>
          </div>
        )}
      </div>

      {/* 1. Shelf Plugins */}
      <CollapsibleSection
        title="Shelf Plugins"
        count={filteredShelfPlugins.length}
        badge={activeProject ? "Per-project" : undefined}
        expanded={shelfPluginsExpanded}
        onToggle={() => setShelfPluginsExpanded((v) => !v)}
      >
        {shelfPlugins.length === 0 ? (
          <div className="ps-empty" style={{ padding: "18px 14px" }}>
            <Package size={20} style={{ color: "var(--ps-text-tertiary)" }} />
            <p className="ps-empty-text">
              Your shelf plugin library is empty. Import plugins from disk or move a global
              plugin here to make it switchable per project.
            </p>
            <button
              type="button"
              className="ps-btn ps-btn-sm ps-btn-primary"
              onClick={onGoToLibrary}
            >
              Open Library
            </button>
          </div>
        ) : filteredShelfPlugins.length === 0 ? (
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
            {filteredShelfPlugins.map((plugin) => (
              <PluginCard
                key={plugin.id}
                plugin={plugin}
                enabled={enabledPluginsSet.has(plugin.id)}
                canToggle={canTogglePlugins}
                isInspected={inspectedKey === `plugin:shelf:${plugin.id}`}
                onToggle={(next) => onTogglePlugin(plugin.id, next)}
                onInspect={() => onInspectPlugin(plugin.id, "shelf")}
                onMove={() => onMovePlugin(plugin.id, "to_global")}
              />
            ))}
          </motion.div>
        )}
      </CollapsibleSection>

      {/* 2. Shelf Skills */}
      <CollapsibleSection
        title="Shelf Skills"
        count={filteredShelfSkills.length}
        badge={activeProject ? "Per-project" : undefined}
        expanded={shelfSkillsExpanded}
        onToggle={() => setShelfSkillsExpanded((v) => !v)}
      >
        {shelfSkills.length === 0 ? (
          <div className="ps-banner ps-banner-neutral">
            No shelf skills yet. Move a global skill to Shelf or add a library folder with a{" "}
            <code>skills/</code> subdirectory.
          </div>
        ) : filteredShelfSkills.length === 0 ? (
          <div className="ps-banner ps-banner-neutral">
            No shelf skills match “{query}”.
          </div>
        ) : (
          <motion.div
            className="ps-grid"
            variants={listVariants}
            initial="hidden"
            animate="show"
          >
            {filteredShelfSkills.map((skill) => (
              <SkillCard
                key={skill.id}
                skill={skill}
                enabled={enabledSkillsSet.has(skill.id)}
                canToggle={canToggleSkills}
                isInspected={inspectedKey === `skill:shelf:${skill.id}`}
                onToggle={(next) => onToggleSkill(skill.id, next)}
                onInspect={() => onInspectSkill(skill.id, "shelf")}
                onMove={() => onMoveSkill(skill.id, "to_global")}
              />
            ))}
          </motion.div>
        )}
      </CollapsibleSection>

      {/* 3. Global Plugins */}
      <CollapsibleSection
        title="Global Plugins"
        count={filteredGlobalPlugins.length}
        badge="Always active"
        expanded={globalPluginsExpanded}
        onToggle={() => setGlobalPluginsExpanded((v) => !v)}
      >
        {filteredGlobalPlugins.length === 0 ? (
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
            {filteredGlobalPlugins.map((plugin) => (
              <PluginCard
                key={plugin.id}
                plugin={plugin}
                isInspected={inspectedKey === `plugin:global:${plugin.id}`}
                onInspect={() => onInspectPlugin(plugin.id, "global")}
                onMove={() => onMovePlugin(plugin.id, "to_shelf")}
              />
            ))}
          </motion.div>
        )}
      </CollapsibleSection>

      {/* 4. Global Skills */}
      <CollapsibleSection
        title="Global Skills"
        count={filteredGlobalSkills.length}
        badge="Always active"
        expanded={globalSkillsExpanded}
        onToggle={() => setGlobalSkillsExpanded((v) => !v)}
      >
        {filteredGlobalSkills.length === 0 ? (
          <div className="ps-banner ps-banner-neutral">
            {normalizedQuery
              ? `No global skills match “${query}”.`
              : "No global skills found."}
          </div>
        ) : (
          <motion.div
            className="ps-grid"
            variants={listVariants}
            initial="hidden"
            animate="show"
          >
            {filteredGlobalSkills.map((skill) => (
              <SkillCard
                key={skill.id}
                skill={skill}
                isInspected={inspectedKey === `skill:global:${skill.id}`}
                onInspect={() => onInspectSkill(skill.id, "global")}
                onMove={() => onMoveSkill(skill.id, "to_shelf")}
              />
            ))}
          </motion.div>
        )}
      </CollapsibleSection>
    </div>
  );
}
