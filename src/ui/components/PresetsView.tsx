import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Bookmark, BookmarkPlus, Pencil, Play, Plus, Trash2 } from "lucide-react";
import type { PluginSummary, PresetRecord, ProjectRecord } from "../../shared/types";

interface PresetsViewProps {
  presets: PresetRecord[];
  shelfPlugins: PluginSummary[];
  activeProject: ProjectRecord | null;
  enabledPluginIds: string[];
  openCreateWithCurrent: boolean;
  onConsumeOpenCreate: () => void;
  onSavePreset: (payload: {
    id?: string;
    name: string;
    description?: string;
    plugins: string[];
  }) => Promise<unknown>;
  onApplyPreset: (presetId: string) => void;
  onRequestDeletePreset: (preset: PresetRecord) => void;
}

export function PresetsView({
  presets,
  shelfPlugins,
  activeProject,
  enabledPluginIds,
  openCreateWithCurrent,
  onConsumeOpenCreate,
  onSavePreset,
  onApplyPreset,
  onRequestDeletePreset,
}: PresetsViewProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const installedIds = useMemo(() => new Set(shelfPlugins.map((p) => p.id)), [shelfPlugins]);

  useEffect(() => {
    if (openCreateWithCurrent) {
      setEditingId(undefined);
      setName("");
      setDescription("");
      setSelected(enabledPluginIds.filter((id) => installedIds.has(id)));
      setFormOpen(true);
      onConsumeOpenCreate();
    }
  }, [openCreateWithCurrent, enabledPluginIds, installedIds, onConsumeOpenCreate]);

  const startNew = (prefillCurrent: boolean) => {
    setEditingId(undefined);
    setName("");
    setDescription("");
    setSelected(prefillCurrent ? enabledPluginIds.filter((id) => installedIds.has(id)) : []);
    setFormOpen(true);
  };

  const startEdit = (preset: PresetRecord) => {
    setEditingId(preset.id);
    setName(preset.name);
    setDescription(preset.description ?? "");
    setSelected(preset.plugins.slice());
    setFormOpen(true);
  };

  const toggleSelection = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      const res = await onSavePreset({
        id: editingId,
        name: name.trim(),
        description: description.trim() || undefined,
        plugins: selected,
      });
      if (res) {
        setFormOpen(false);
        setEditingId(undefined);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ps-stack">
      <div className="ps-row">
        <button
          type="button"
          className="ps-btn ps-btn-primary"
          onClick={() => startNew(true)}
          disabled={!activeProject || shelfPlugins.length === 0}
        >
          <BookmarkPlus size={14} /> Save Current as Preset
        </button>
        <button
          type="button"
          className="ps-btn"
          onClick={() => startNew(false)}
        >
          <Plus size={14} /> New Preset
        </button>
      </div>

      <AnimatePresence initial={false}>
        {formOpen && (
          <motion.form
            className="ps-panel"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
            onSubmit={handleSubmit}
          >
            <div className="ps-row-between">
              <span className="ps-section-label">
                {editingId ? "Edit preset" : "New preset"}
              </span>
            </div>
            <div className="ps-field">
              <label className="ps-field-label" htmlFor="ps-preset-name">
                Name
              </label>
              <input
                id="ps-preset-name"
                type="text"
                className="ps-input"
                placeholder="e.g. Dev, Content, Research"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
            </div>
            <div className="ps-field">
              <label className="ps-field-label" htmlFor="ps-preset-desc">
                Description (optional)
              </label>
              <input
                id="ps-preset-desc"
                type="text"
                className="ps-input"
                placeholder="Core plugins for daily work"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="ps-field">
              <span className="ps-field-label">
                Shelf plugins ({selected.length} selected)
              </span>
              {shelfPlugins.length === 0 ? (
                <div className="ps-banner ps-banner-neutral">
                  No plugins in your shelf library yet.
                </div>
              ) : (
                <div className="ps-checklist">
                  {shelfPlugins.map((plugin) => (
                    <label key={plugin.id} className="ps-check-item">
                      <input
                        type="checkbox"
                        checked={selected.includes(plugin.id)}
                        onChange={() => toggleSelection(plugin.id)}
                      />
                      <span style={{ fontWeight: 500 }}>{plugin.displayName}</span>
                      <span className="ps-card-version">{plugin.id}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <div className="ps-row" style={{ justifyContent: "flex-end" }}>
              <button
                type="button"
                className="ps-btn"
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="ps-btn ps-btn-primary"
                disabled={!name.trim() || saving}
              >
                Save Preset
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {presets.length === 0 ? (
        <div className="ps-empty">
          <Bookmark size={22} style={{ color: "var(--ps-text-tertiary)" }} />
          <h3 className="ps-empty-title">No presets yet</h3>
          <p className="ps-empty-text">
            Bundle your favorite shelf plugins into named presets so you can switch any project in
            one click.
          </p>
        </div>
      ) : (
        <motion.div
          className="ps-grid"
          initial="hidden"
          animate="show"
          variants={{
            hidden: {},
            show: { transition: { staggerChildren: 0.025 } },
          }}
        >
          {presets.map((preset) => (
            <motion.article
              key={preset.id}
              className="ps-card"
              variants={{
                hidden: { opacity: 0, y: 6 },
                show: {
                  opacity: 1,
                  y: 0,
                  transition: { duration: 0.16, ease: [0.2, 0, 0, 1] },
                },
              }}
            >
              <div className="ps-card-title-row">
                <div className="ps-card-title-group">
                  <span className="ps-card-title">{preset.name}</span>
                  <span className="ps-badge">{preset.plugins.length}</span>
                </div>
              </div>

              {preset.description && <p className="ps-card-desc">{preset.description}</p>}

              <div className="ps-chips">
                {preset.plugins.length === 0 ? (
                  <span className="ps-chip">Empty preset</span>
                ) : (
                  preset.plugins.map((pid) => {
                    const missing = !installedIds.has(pid);
                    return (
                      <span
                        key={pid}
                        className={missing ? "ps-badge ps-badge-warning" : "ps-chip"}
                        title={missing ? "Not in shelf library" : undefined}
                      >
                        {pid}
                      </span>
                    );
                  })
                )}
              </div>

              <div className="ps-card-footer">
                <button
                  type="button"
                  className="ps-btn ps-btn-sm ps-btn-primary"
                  disabled={!activeProject}
                  onClick={() => onApplyPreset(preset.id)}
                  title={
                    activeProject
                      ? `Apply to ${activeProject.name}`
                      : "Select a project to apply this preset"
                  }
                >
                  <Play size={12} /> Apply
                </button>
                <div className="ps-row" style={{ gap: 2, flexWrap: "nowrap" }}>
                  <button
                    type="button"
                    className="ps-icon-btn"
                    aria-label={`Edit ${preset.name}`}
                    title="Edit preset"
                    onClick={() => startEdit(preset)}
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    className="ps-icon-btn"
                    aria-label={`Delete ${preset.name}`}
                    title="Delete preset"
                    onClick={() => onRequestDeletePreset(preset)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </motion.article>
          ))}
        </motion.div>
      )}
    </div>
  );
}
