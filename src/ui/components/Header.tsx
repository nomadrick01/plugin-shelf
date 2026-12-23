import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Folder,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  X,
} from "lucide-react";
import type { ProjectRecord, ProjectStatus } from "../../shared/types";

interface HeaderProps {
  projects: ProjectRecord[];
  activeProject: ProjectRecord | null;
  activeStatus: ProjectStatus | null;
  projectStatuses: Record<string, ProjectStatus>;
  isRefreshing: boolean;
  onRefresh: () => void;
  onSelectProject: (projectId: string) => void;
  onAddProject: (path: string, name?: string) => Promise<unknown>;
  onPickFolder: (prompt?: string) => Promise<string | null>;
  onRemoveProject: (projectId: string) => void;
  onToggleGitExclude: (projectId: string, exclude: boolean) => void;
}

function shortenPath(p: string): string {
  return p.replace(/^\/Users\/[^/]+/, "~").replace(/^\/home\/[^/]+/, "~");
}

export function Header({
  projects,
  activeProject,
  activeStatus,
  projectStatuses,
  isRefreshing,
  onRefresh,
  onSelectProject,
  onAddProject,
  onPickFolder,
  onRemoveProject,
  onToggleGitExclude,
}: HeaderProps) {
  const [open, setOpen] = useState(false);
  const [newPath, setNewPath] = useState("");
  const [newName, setNewName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [picking, setPicking] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [open]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPath.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await onAddProject(newPath, newName);
      if (res) {
        setNewPath("");
        setNewName("");
        setOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleBrowse = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const selected = await onPickFolder("Select a project folder");
      if (selected) {
        setNewPath(selected);
      }
    } finally {
      setPicking(false);
    }
  };

  const activeCount =
    (activeStatus?.enabledPlugins.length ?? 0) +
    (activeStatus?.enabledSkills.length ?? 0);

  return (
    <header className="ps-header">
      <div className="ps-project-trigger-wrap">
        <button
          ref={triggerRef}
          type="button"
          className="ps-project-trigger"
          aria-expanded={open}
          aria-haspopup="listbox"
          onClick={() => setOpen((v) => !v)}
          title={activeProject ? activeProject.path : "Select or add a project"}
        >
          <Folder size={14} style={{ flexShrink: 0, color: "var(--ps-text-secondary)" }} />
          <span className="ps-project-name">
            {activeProject ? activeProject.name : "Select project"}
          </span>
          {activeProject && (
            <span className="ps-badge" style={{ flexShrink: 0 }}>
              {activeCount} on
            </span>
          )}
          <ChevronDown
            size={14}
            style={{
              flexShrink: 0,
              color: "var(--ps-text-tertiary)",
              transform: open ? "rotate(180deg)" : "none",
              transition: "transform 0.14s ease",
            }}
          />
        </button>

        <AnimatePresence>
          {open && (
            <motion.div
              ref={popoverRef}
              className="ps-popover"
              initial={{ opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.14, ease: [0.2, 0, 0, 1] }}
            >
              {projects.length > 0 && (
                <div className="ps-popover-list" role="listbox" aria-label="Projects">
                  {projects.map((proj) => {
                    const isActive = proj.id === activeProject?.id;
                    const status = projectStatuses[proj.id];
                    const count =
                      (status?.enabledPlugins.length ?? 0) +
                      (status?.enabledSkills.length ?? 0);
                    return (
                      <div
                        key={proj.id}
                        className={`ps-popover-item${isActive ? " is-active" : ""}`}
                        role="option"
                        aria-selected={isActive}
                        tabIndex={0}
                        onClick={() => {
                          onSelectProject(proj.id);
                          setOpen(false);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSelectProject(proj.id);
                            setOpen(false);
                          }
                        }}
                      >
                        <div style={{ width: 14, flexShrink: 0, display: "flex" }}>
                          {isActive && <Check size={14} style={{ color: "var(--ps-accent)" }} />}
                        </div>
                        <div className="ps-popover-item-meta">
                          <span className="ps-popover-item-name">{proj.name}</span>
                          <span className="ps-popover-item-path">{shortenPath(proj.path)}</span>
                        </div>
                        <span className="ps-badge">{count} on</span>
                        <button
                          type="button"
                          className="ps-icon-btn ps-popover-remove"
                          aria-label={`Remove ${proj.name} from registry`}
                          title="Remove from registry (keeps project files)"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveProject(proj.id);
                          }}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {activeProject && activeStatus && (
                <>
                  {projects.length > 0 && <div className="ps-popover-divider" />}
                  <div className="ps-popover-section">
                    <span className="ps-section-label">Active project</span>
                    {activeStatus.configParseError && (
                      <div className="ps-banner ps-banner-danger">
                        <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                        <span>
                          Invalid JSON in <code>.agents/plugins.json</code>. Writes are blocked.
                        </span>
                      </div>
                    )}
                    {activeStatus.skillsConfigParseError && (
                      <div className="ps-banner ps-banner-danger">
                        <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                        <span>
                          Invalid JSON in <code>.agents/skills.json</code>. Writes are blocked.
                        </span>
                      </div>
                    )}
                    <label
                      className="ps-check-item"
                      title={
                        activeStatus.isGitRepo
                          ? "Updates .git/info/exclude without touching .gitignore"
                          : "This directory is not a git repository"
                      }
                      style={{ opacity: activeStatus.isGitRepo ? 1 : 0.55 }}
                    >
                      <input
                        type="checkbox"
                        checked={activeStatus.gitExcluded}
                        disabled={!activeStatus.isGitRepo}
                        onChange={(e) => onToggleGitExclude(activeProject.id, e.target.checked)}
                      />
                      <span>Hide .agents/&#123;plugins,skills&#125;.json from git</span>
                    </label>
                  </div>
                </>
              )}

              <div className="ps-popover-divider" />
              <form className="ps-popover-section" onSubmit={handleAdd}>
                <span className="ps-section-label">
                  <FolderPlus size={12} /> Add project
                </span>
                <div className="ps-row" style={{ flexWrap: "nowrap" }}>
                  <input
                    type="text"
                    className="ps-input ps-input-mono"
                    placeholder="~/Workspace/my-project"
                    value={newPath}
                    onChange={(e) => setNewPath(e.target.value)}
                  />
                  <button
                    type="button"
                    className="ps-icon-btn ps-icon-btn-bordered"
                    title="Browse for a project folder"
                    aria-label="Browse for a project folder"
                    disabled={picking}
                    onClick={() => void handleBrowse()}
                  >
                    <FolderOpen size={14} />
                  </button>
                </div>
                <div className="ps-row" style={{ flexWrap: "nowrap" }}>
                  <input
                    type="text"
                    className="ps-input"
                    placeholder="Optional label"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="ps-btn ps-btn-primary"
                    disabled={!newPath.trim() || submitting}
                  >
                    Add
                  </button>
                </div>
              </form>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <button
        type="button"
        className="ps-icon-btn ps-icon-btn-bordered"
        aria-label="Refresh plugins and projects"
        title="Refresh"
        onClick={onRefresh}
        disabled={isRefreshing}
      >
        <RefreshCw size={14} className={isRefreshing ? "ps-spin" : undefined} />
      </button>
    </header>
  );
}
