import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Bookmark, BookmarkPlus, Pencil, Play, Plus, Trash2 } from "lucide-react";
import type {
  PluginSummary,
  PresetRecord,
  ProjectRecord,
  SkillSummary,
} from "../../shared/types";

interface PresetsViewProps {
  presets: PresetRecord[];
  shelfPlugins: PluginSummary[];
  shelfSkills: SkillSummary[];
  activeProject: ProjectRecord | null;
  enabledPluginIds: string[];
  enabledSkillIds: string[];
  openCreateWithCurrent: boolean;
  onConsumeOpenCreate: () => void;
  onSavePreset: (payload: {
    id?: string;
    name: string;
    description?: string;
    plugins: string[];
    skills: string[];
  }) => Promise<unknown>;
  onApplyPreset: (presetId: string) => void;
  onRequestDeletePreset: (preset: PresetRecord) => void;
}

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

export function PresetsView({
  presets,
  shelfPlugins,
  shelfSkills,
  activeProject,
  enabledPluginIds,
  enabledSkillIds,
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
  const [selectedPlugins, setSelectedPlugins] = useState<string[]>([]);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const installedPluginIds = useMemo(
    () => new Set(shelfPlugins.map((p) => p.id)),
    [shelfPlugins]
  );
  const installedSkillIds = useMemo(
    () => new Set(shelfSkills.map((s) => s.id)),
    [shelfSkills]
  );

  useEffect(() => {
    if (openCreateWithCurrent) {
      setEditingId(undefined);
      setName("");
      setDescription("");
      setSelectedPlugins(enabledPluginIds.filter((id) => installedPluginIds.has(id)));
      setSelectedSkills(enabledSkillIds.filter((id) => installedSkillIds.has(id)));
      setFormOpen(true);
      onConsumeOpenCreate();
    }
  }, [
    openCreateWithCurrent,
    enabledPluginIds,
    enabledSkillIds,
    installedPluginIds,
    installedSkillIds,
    onConsumeOpenCreate,
  ]);

  const startNew = (prefillCurrent: boolean) => {
    setEditingId(undefined);
    setName("");
    setDescription("");
    setSelectedPlugins(
      prefillCurrent ? enabledPluginIds.filter((id) => installedPluginIds.has(id)) : []
    );
    setSelectedSkills(
      prefillCurrent ? enabledSkillIds.filter((id) => installedSkillIds.has(id)) : []
    );
    setFormOpen(true);
  };

  const startEdit = (preset: PresetRecord) => {
    setEditingId(preset.id);
    setName(preset.name);
    setDescription(preset.description ?? "");
    setSelectedPlugins(preset.plugins.slice());
    setSelectedSkills((preset.skills ?? []).slice());
    setFormOpen(true);
  };

  const togglePluginSelection = (id: string) => {
    setSelectedPlugins((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSkillSelection = (id: string) => {
    setSelectedSkills((prev) =>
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
        plugins: selectedPlugins,
        skills: selectedSkills,
      });
      if (res) {
        setFormOpen(false);
        setEditingId(undefined);
      }
    } finally {
      setSaving(false);
    }
  };

  const hasAnyShelfItem = shelfPlugins.length > 0 || shelfSkills.length > 0;

  return (
    <div className="ps-stack">
      <div className="ps-row">
        <button
          type="button"
          className="ps-btn ps-btn-primary"
          onClick={() => startNew(true)}
          disabled={!activeProject || !hasAnyShelfItem}
        >
          <BookmarkPlus size={14} /> Save Current as Preset
        </button>
        <button type="button" className="ps-btn" onClick={() => startNew(false)}>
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
                placeholder="Core plugins & skills for daily work"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="ps-field">
              <span className="ps-field-label">
                Plugins ({selectedPlugins.length} selected)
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
                        checked={selectedPlugins.includes(plugin.id)}
                        onChange={() => togglePluginSelection(plugin.id)}
                      />
                      <span style={{ fontWeight: 500 }}>{plugin.displayName}</span>
                      <span className="ps-card-version">{plugin.id}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <div className="ps-field">
              <span className="ps-field-label">
                Skills ({selectedSkills.length} selected)
              </span>
              {shelfSkills.length === 0 ? (
                <div className="ps-banner ps-banner-neutral">
                  No skills in your shelf library yet.
                </div>
              ) : (
                <div className="ps-checklist">
                  {shelfSkills.map((skill) => (
                    <label key={skill.id} className="ps-check-item">
                      <input
                        type="checkbox"
                        checked={selectedSkills.includes(skill.id)}
                        onChange={() => toggleSkillSelection(skill.id)}
                      />
                      <span style={{ fontWeight: 500 }}>{skill.displayName}</span>
                      <span className="ps-card-version">{skill.id}</span>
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
            Bundle your favorite shelf plugins and skills into named presets so you can switch any
            project in one click.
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
          {presets.map((preset) => {
            const presetSkills = preset.skills ?? [];
            const isEmpty = preset.plugins.length === 0 && presetSkills.length === 0;
            return (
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
                    <span className="ps-badge">
                      {plural(preset.plugins.length, "plugin")} ·{" "}
                      {plural(presetSkills.length, "skill")}
                    </span>
                  </div>
                </div>

                {preset.description && <p className="ps-card-desc">{preset.description}</p>}

                <div className="ps-chips">
                  {isEmpty ? (
                    <span className="ps-chip">Empty preset</span>
                  ) : (
                    <>
                      {preset.plugins.map((pid) => {
                        const missing = !installedPluginIds.has(pid);
                        return (
                          <span
                            key={`p:${pid}`}
                            className={missing ? "ps-badge ps-badge-warning" : "ps-chip"}
                            title={missing ? "Plugin not in shelf library" : "Plugin"}
                          >
                            {pid}
                          </span>
                        );
                      })}
                      {presetSkills.map((sid) => {
                        const missing = !installedSkillIds.has(sid);
                        return (
                          <span
                            key={`s:${sid}`}
                            className={missing ? "ps-badge ps-badge-warning" : "ps-badge ps-badge-info"}
                            title={missing ? "Skill not in shelf library" : "Skill"}
                          >
                            {sid}
                          </span>
                        );
                      })}
                    </>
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
            );
          })}
        </motion.div>
      )}
    </div>
  );
}
