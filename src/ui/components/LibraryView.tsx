import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  ArrowUpFromLine,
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
} from "../../shared/types";

interface LibraryViewProps {
  env: EnvPaths;
  shelfPlugins: PluginSummary[];
  onAddLibraryDir: (folderPath: string) => Promise<unknown>;
  onRemoveLibraryDir: (folderPath: string) => Promise<unknown>;
  onScanFolder: (folderPath: string) => Promise<ScanFolderResult | null>;
  onImportPlugin: (sourcePath: string, mode: "symlink" | "copy") => Promise<unknown>;
  onInspect: (pluginId: string, location: PluginLocation) => void;
  onMoveToGlobal: (pluginId: string) => void;
  onRequestRemove: (plugin: PluginSummary) => void;
}

function folderBasename(p: string): string {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

export function LibraryView({
  env,
  shelfPlugins,
  onAddLibraryDir,
  onRemoveLibraryDir,
  onScanFolder,
  onImportPlugin,
  onInspect,
  onMoveToGlobal,
  onRequestRemove,
}: LibraryViewProps) {
  const [newLibPath, setNewLibPath] = useState("");
  const [addingLib, setAddingLib] = useState(false);
  const [folderPath, setFolderPath] = useState("");
  const [mode, setMode] = useState<"symlink" | "copy">("symlink");
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanFolderResult | null>(null);

  const defaultPluginCount = shelfPlugins.filter((p) => !p.isCustomLibrary).length;

  const handleAddLibraryDir = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newLibPath.trim();
    if (!trimmed || addingLib) return;
    setAddingLib(true);
    try {
      const res = await onAddLibraryDir(trimmed);
      if (res) setNewLibPath("");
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
          <span className="ps-badge">{shelfPlugins.length} total</span>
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
            <span className="ps-badge">{defaultPluginCount} plugins</span>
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
                <span className="ps-badge">{dir.pluginCount} plugins</span>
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
            placeholder="~/my-plugins (auto-imports plugins inside)"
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

      {/* Installed Shelf Items */}
      <section className="ps-stack-sm">
        <span className="ps-section-label">Shelf items ({shelfPlugins.length})</span>
        {shelfPlugins.length === 0 ? (
          <div className="ps-banner ps-banner-neutral">
            No plugins in your shelf library yet. Scan a folder above or move a plugin from Global.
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
                <div className="ps-mono" style={{ color: "var(--ps-text-tertiary)", marginTop: 2 }}>
                  {plugin.isSymlink && plugin.symlinkTarget ? plugin.symlinkTarget : plugin.path}
                </div>
              </div>
              <div className="ps-row" style={{ gap: 4, flexWrap: "nowrap" }}>
                <button
                  type="button"
                  className="ps-icon-btn"
                  title="Inspect"
                  aria-label={`Inspect ${plugin.displayName}`}
                  onClick={() => onInspect(plugin.id, "shelf")}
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
                      onClick={() => onMoveToGlobal(plugin.id)}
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
                      onClick={() => onRequestRemove(plugin)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
