import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  ArrowUpFromLine,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  Folder,
  FolderPlus,
  FolderSearch,
  HardDrive,
  Link2,
  Trash2,
} from "lucide-react";
import type {
  EnvPaths,
  PluginLocation,
  PluginSummary,
  ScanFolderResult,
  SkillSummary,
} from "../../shared/types";
import { ErrorDialog } from "./ErrorDialog";

interface LibraryViewProps {
  env: EnvPaths;
  shelfPlugins: PluginSummary[];
  shelfSkills: SkillSummary[];
  onAddLibraryDir: (
    folderPath: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onRemoveLibraryDir: (folderPath: string) => Promise<unknown>;
  onScanFolder: (folderPath: string) => Promise<ScanFolderResult | null>;
  onImportPlugin: (sourcePath: string, mode: "symlink" | "copy") => Promise<unknown>;
  onInspectPlugin: (pluginId: string, location: PluginLocation) => void;
  onInspectSkill: (skillId: string, location: PluginLocation) => void;
  onMovePluginToGlobal: (pluginId: string) => void;
  onMoveSkillToGlobal: (skillId: string) => void;
  onRequestRemovePlugin: (plugin: PluginSummary) => void;
  onRequestRemoveSkill: (skill: SkillSummary) => void;
}

function folderBasename(p: string): string {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

export function LibraryView({
  env,
  shelfPlugins,
  shelfSkills,
  onAddLibraryDir,
  onRemoveLibraryDir,
  onScanFolder,
  onImportPlugin,
  onInspectPlugin,
  onInspectSkill,
  onMovePluginToGlobal,
  onMoveSkillToGlobal,
  onRequestRemovePlugin,
  onRequestRemoveSkill,
}: LibraryViewProps) {
  const [newLibPath, setNewLibPath] = useState("");
  const [addingLib, setAddingLib] = useState(false);
  const [libError, setLibError] = useState<{ title: string; message: string } | null>(null);
  const [folderPath, setFolderPath] = useState("");
  const [mode, setMode] = useState<"symlink" | "copy">("symlink");
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanFolderResult | null>(null);
  const [pluginsListExpanded, setPluginsListExpanded] = useState(true);
  const [skillsListExpanded, setSkillsListExpanded] = useState(true);

  const defaultPluginCount = shelfPlugins.filter((p) => !p.isCustomLibrary).length;
  const defaultSkillCount = shelfSkills.filter((s) => !s.isCustomLibrary).length;
  const totalShelfItems = shelfPlugins.length + shelfSkills.length;

  const handleAddLibraryDir = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newLibPath.trim();
    if (!trimmed || addingLib) return;
    setAddingLib(true);
    try {
      const res = await onAddLibraryDir(trimmed);
      if (res.ok) {
        setNewLibPath("");
      } else {
        setLibError({
          title: "Cannot add library folder",
          message: res.error,
        });
      }
    } finally {
      setAddingLib(false);
    }
  };

  const handleScan = async () => {
    const trimmed = folderPath.trim();
    if (!trimmed || scanning) return;
    setScanning(true);
    try {
      const res = await onScanFolder(trimmed);
      if (res) setScanResult(res);
    } finally {
      setScanning(false);
    }
  };

  const handleImportDirect = async () => {
    const trimmed = folderPath.trim();
    if (!trimmed || importing) return;
    setImporting(trimmed);
    try {
      await onImportPlugin(trimmed, mode);
    } finally {
      setImporting(null);
    }
  };

  const handleImportCandidate = async (candidatePath: string) => {
    if (importing) return;
    setImporting(candidatePath);
    try {
      const res = await onImportPlugin(candidatePath, mode);
      if (res && scanResult) {
        setScanResult({
          ...scanResult,
          candidates: scanResult.candidates.map((c) =>
            c.path === candidatePath ? { ...c, alreadyInShelf: true } : c
          ),
        });
      }
    } finally {
      setImporting(null);
    }
  };

  return (
    <div className="ps-stack">
      {/* Library Folders */}
      <div className="ps-panel">
        <div className="ps-row-between">
          <span className="ps-section-label">
            <HardDrive size={12} /> Library folders
          </span>
          <span className="ps-badge">{totalShelfItems} total</span>
        </div>

        <div className="ps-stack-sm">
          <div className="ps-library-row">
            <div style={{ minWidth: 0, flex: "1 1 auto" }}>
              <div className="ps-row" style={{ gap: 6 }}>
                <Folder size={13} style={{ flexShrink: 0, color: "var(--ps-text-secondary)" }} />
                <span className="ps-mono" style={{ fontWeight: 500 }}>
                  {env.libraryDirDisplay}
                </span>
                <span className="ps-badge ps-badge-info">Default</span>
              </div>
            </div>
            <span className="ps-badge">
              {plural(defaultPluginCount, "plugin")} · {plural(defaultSkillCount, "skill")}
            </span>
          </div>

          {env.customLibraryDirs.map((dir) => (
            <div key={dir.path} className="ps-library-row">
              <div style={{ minWidth: 0, flex: "1 1 auto" }}>
                <div className="ps-row" style={{ gap: 6 }}>
                  <Folder size={13} style={{ flexShrink: 0, color: "var(--ps-text-secondary)" }} />
                  <span className="ps-mono" style={{ fontWeight: 500 }}>
                    {dir.displayPath}
                  </span>
                  {!dir.exists && (
                    <span className="ps-badge ps-badge-danger">
                      <AlertTriangle size={10} /> Missing
                    </span>
                  )}
                </div>
              </div>
              <div className="ps-row" style={{ gap: 6, flexWrap: "nowrap" }}>
                <span className="ps-badge">
                  {plural(dir.pluginCount, "plugin")} · {plural(dir.skillCount, "skill")}
                </span>
                <button
                  type="button"
                  className="ps-icon-btn"
                  title="Remove custom library folder (keeps files on disk)"
                  aria-label={`Remove library folder ${dir.displayPath}`}
                  onClick={() => void onRemoveLibraryDir(dir.path)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <form
          className="ps-row"
          style={{ flexWrap: "nowrap", marginTop: 2 }}
          onSubmit={handleAddLibraryDir}
        >
          <input
            type="text"
            className="ps-input ps-input-mono"
            placeholder="~/my-library (must contain plugins/ and/or skills/)"
            aria-label="Custom library folder path"
            value={newLibPath}
            onChange={(e) => setNewLibPath(e.target.value)}
          />
          <button
            type="submit"
            className="ps-btn ps-btn-sm ps-btn-primary"
            disabled={!newLibPath.trim() || addingLib}
          >
            <FolderPlus size={13} /> {addingLib ? "Adding…" : "Add"}
          </button>
        </form>
      </div>

      {/* Import / Scan Panel */}
      <div className="ps-panel">
        <span className="ps-section-label">Scan or import plugin</span>
        <input
          type="text"
          className="ps-input ps-input-mono"
          placeholder="~/Workspace or /path/to/my-plugin"
          aria-label="Folder or plugin path"
          value={folderPath}
          onChange={(e) => setFolderPath(e.target.value)}
        />
        <div className="ps-row-between" style={{ flexWrap: "wrap" }}>
          <div className="ps-segmented-inline" role="radiogroup" aria-label="Import mode">
            <button
              type="button"
              role="radio"
              aria-checked={mode === "symlink"}
              className={`ps-segmented-opt${mode === "symlink" ? " is-active" : ""}`}
              onClick={() => setMode("symlink")}
            >
              Symlink (recommended)
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === "copy"}
              className={`ps-segmented-opt${mode === "copy" ? " is-active" : ""}`}
              onClick={() => setMode("copy")}
            >
              Copy
            </button>
          </div>
          <div className="ps-row" style={{ gap: 6 }}>
            <button
              type="button"
              className="ps-btn ps-btn-sm"
              onClick={handleScan}
              disabled={!folderPath.trim() || scanning}
            >
              <FolderSearch size={13} /> {scanning ? "Scanning..." : "Scan Folder"}
            </button>
            <button
              type="button"
              className="ps-btn ps-btn-sm ps-btn-primary"
              onClick={handleImportDirect}
              disabled={!folderPath.trim() || Boolean(importing)}
            >
              <Download size={13} /> Import Directly
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {scanResult && (
            <motion.div
              className="ps-stack-sm"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
            >
              <div className="ps-row-between">
                <span className="ps-section-label">
                  Found {scanResult.candidates.length} plugin(s)
                </span>
                <button
                  type="button"
                  className="ps-btn ps-btn-sm ps-btn-ghost"
                  onClick={() => setScanResult(null)}
                >
                  Clear
                </button>
              </div>
              {scanResult.candidates.length === 0 ? (
                <div className="ps-banner ps-banner-neutral">
                  No <code>plugin.json</code> manifests found within 2 levels of that folder.
                </div>
              ) : (
                <div className="ps-stack-sm">
                  {scanResult.candidates.map((cand) => (
                    <div key={cand.path} className="ps-library-row">
                      <div style={{ minWidth: 0, flex: "1 1 auto" }}>
                        <div className="ps-row" style={{ gap: 6 }}>
                          <span style={{ fontWeight: 600 }}>{cand.displayName}</span>
                          {cand.version && <span className="ps-card-version">v{cand.version}</span>}
                          {cand.alreadyInShelf && (
                            <span className="ps-badge ps-badge-success">In Shelf</span>
                          )}
                          {cand.alreadyInGlobal && (
                            <span className="ps-badge ps-badge-info">In Global</span>
                          )}
                        </div>
                        <div className="ps-mono" style={{ color: "var(--ps-text-tertiary)" }}>
                          {cand.path}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="ps-btn ps-btn-sm ps-btn-primary"
                        disabled={cand.alreadyInShelf || importing === cand.path}
                        onClick={() => handleImportCandidate(cand.path)}
                      >
                        <Download size={12} />{" "}
                        {cand.alreadyInShelf
                          ? "Added"
                          : importing === cand.path
                            ? "Importing..."
                            : "Import"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Shelf Items split into two collapsible lists */}
      <section className="ps-stack-sm">
        <span className="ps-section-label">Shelf items ({totalShelfItems})</span>

        {/* Plugins list */}
        <div>
          <div className="ps-section-header" style={{ marginBottom: 6 }}>
            <button
              type="button"
              className="ps-collapsible-btn"
              onClick={() => setPluginsListExpanded((v) => !v)}
              aria-expanded={pluginsListExpanded}
            >
              {pluginsListExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <span>
                Plugins <span className="ps-tab-count">{shelfPlugins.length}</span>
              </span>
            </button>
          </div>
          {pluginsListExpanded && (
            <div className="ps-stack-sm">
              {shelfPlugins.length === 0 ? (
                <div className="ps-banner ps-banner-neutral">
                  No plugins in your shelf library yet. Scan a folder above or move a plugin from
                  Global.
                </div>
              ) : (
                shelfPlugins.map((plugin) => (
                  <div key={plugin.id} className="ps-library-row">
                    <div style={{ minWidth: 0, flex: "1 1 auto" }}>
                      <div className="ps-row" style={{ gap: 6 }}>
                        <span style={{ fontWeight: 600 }}>{plugin.displayName}</span>
                        <span className="ps-card-version">{plugin.id}</span>
                        {plugin.isCustomLibrary && plugin.libraryDir && (
                          <span className="ps-badge ps-badge-info" title={plugin.libraryDir}>
                            <Folder size={11} /> {folderBasename(plugin.libraryDir)}
                          </span>
                        )}
                        {plugin.isSymlink ? (
                          <span className="ps-badge" title={plugin.symlinkTarget ?? undefined}>
                            <Link2 size={11} /> Symlink
                          </span>
                        ) : (
                          <span className="ps-badge">
                            <Copy size={11} /> Copied
                          </span>
                        )}
                        {plugin.isBrokenSymlink && (
                          <span className="ps-badge ps-badge-danger">Broken link</span>
                        )}
                      </div>
                      <div
                        className="ps-mono"
                        style={{ color: "var(--ps-text-tertiary)", marginTop: 2 }}
                      >
                        {plugin.isSymlink && plugin.symlinkTarget
                          ? plugin.symlinkTarget
                          : plugin.path}
                      </div>
                    </div>
                    <div className="ps-row" style={{ gap: 4, flexWrap: "nowrap" }}>
                      <button
                        type="button"
                        className="ps-icon-btn"
                        title="Inspect"
                        aria-label={`Inspect ${plugin.displayName}`}
                        onClick={() => onInspectPlugin(plugin.id, "shelf")}
                      >
                        <Eye size={14} />
                      </button>
                      {!plugin.isSelf && (
                        <>
                          <button
                            type="button"
                            className="ps-icon-btn"
                            title="Move to Global"
                            aria-label={`Move ${plugin.displayName} to Global`}
                            onClick={() => onMovePluginToGlobal(plugin.id)}
                          >
                            <ArrowUpFromLine size={14} />
                          </button>
                          <button
                            type="button"
                            className="ps-icon-btn"
                            title={
                              plugin.isSymlink
                                ? "Unlink from shelf (keeps original directory)"
                                : "Delete copy from shelf"
                            }
                            aria-label={`Remove ${plugin.displayName} from shelf`}
                            onClick={() => onRequestRemovePlugin(plugin)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Skills list */}
        <div style={{ marginTop: 6 }}>
          <div className="ps-section-header" style={{ marginBottom: 6 }}>
            <button
              type="button"
              className="ps-collapsible-btn"
              onClick={() => setSkillsListExpanded((v) => !v)}
              aria-expanded={skillsListExpanded}
            >
              {skillsListExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <span>
                Skills <span className="ps-tab-count">{shelfSkills.length}</span>
              </span>
            </button>
          </div>
          {skillsListExpanded && (
            <div className="ps-stack-sm">
              {shelfSkills.length === 0 ? (
                <div className="ps-banner ps-banner-neutral">
                  No skills in your shelf library yet. Move a skill from Global or add a library
                  folder containing a <code>skills/</code> subdirectory.
                </div>
              ) : (
                shelfSkills.map((skill) => (
                  <div key={skill.id} className="ps-library-row">
                    <div style={{ minWidth: 0, flex: "1 1 auto" }}>
                      <div className="ps-row" style={{ gap: 6 }}>
                        <span style={{ fontWeight: 600 }}>{skill.displayName}</span>
                        <span className="ps-card-version">{skill.id}</span>
                        {skill.isCustomLibrary && skill.libraryDir && (
                          <span className="ps-badge ps-badge-info" title={skill.libraryDir}>
                            <Folder size={11} /> {folderBasename(skill.libraryDir)}
                          </span>
                        )}
                        {skill.isSymlink ? (
                          <span className="ps-badge" title={skill.symlinkTarget ?? undefined}>
                            <Link2 size={11} /> Symlink
                          </span>
                        ) : (
                          <span className="ps-badge">
                            <Copy size={11} /> Copied
                          </span>
                        )}
                        {skill.isBrokenSymlink && (
                          <span className="ps-badge ps-badge-danger">Broken link</span>
                        )}
                      </div>
                      <div
                        className="ps-mono"
                        style={{ color: "var(--ps-text-tertiary)", marginTop: 2 }}
                      >
                        {skill.isSymlink && skill.symlinkTarget ? skill.symlinkTarget : skill.path}
                      </div>
                    </div>
                    <div className="ps-row" style={{ gap: 4, flexWrap: "nowrap" }}>
                      <button
                        type="button"
                        className="ps-icon-btn"
                        title="Inspect"
                        aria-label={`Inspect ${skill.displayName}`}
                        onClick={() => onInspectSkill(skill.id, "shelf")}
                      >
                        <Eye size={14} />
                      </button>
                      <button
                        type="button"
                        className="ps-icon-btn"
                        title="Move to Global"
                        aria-label={`Move ${skill.displayName} to Global`}
                        onClick={() => onMoveSkillToGlobal(skill.id)}
                      >
                        <ArrowUpFromLine size={14} />
                      </button>
                      <button
                        type="button"
                        className="ps-icon-btn"
                        title={
                          skill.isSymlink
                            ? "Unlink from shelf (keeps original directory)"
                            : "Delete copy from shelf"
                        }
                        aria-label={`Remove ${skill.displayName} from shelf`}
                        onClick={() => onRequestRemoveSkill(skill)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </section>

      <ErrorDialog
        open={Boolean(libError)}
        title={libError?.title ?? ""}
        message={libError?.message ?? ""}
        onClose={() => setLibError(null)}
      />
    </div>
  );
}
