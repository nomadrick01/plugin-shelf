import fs from "node:fs/promises";
import path from "node:path";
import {
  PluginLocation,
  PluginSummary,
  ScanFolderResult,
  ScannedPluginCandidate,
} from "../shared/types.js";
import { normalizeAbsolutePath } from "./config.js";
import { isDirectory, isValidPluginId, pathExists } from "./fs-utils.js";
import { inspectPluginPath, readPluginManifest } from "./plugin-inspector.js";

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".next", ".cache"]);

export async function scanPluginDirectory(
  dirPath: string,
  location: PluginLocation,
  pluginRoot: string
): Promise<PluginSummary[]> {
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw err;
  }

  const summaries: PluginSummary[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    if (!isValidPluginId(entry.name)) continue;

    const entryPath = path.join(dirPath, entry.name);
    try {
      const inspection = await inspectPluginPath(entry.name, location, entryPath, pluginRoot);
      summaries.push(inspection.plugin);
    } catch {
      // Skip entries that disappear mid-scan
    }
  }

  return summaries.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export async function scanFolderForPlugins(
  rawFolderPath: string,
  shelfIds: Set<string>,
  globalIds: Set<string>
): Promise<ScanFolderResult> {
  const folderPath = normalizeAbsolutePath(rawFolderPath);
  if (!(await isDirectory(folderPath))) {
    throw new Error(`Folder does not exist or is not a directory: ${folderPath}`);
  }

  const candidates: ScannedPluginCandidate[] = [];
  const seenPaths = new Set<string>();

  async function walk(currentDir: string, depth: number): Promise<void> {
    if (seenPaths.has(currentDir)) return;
    seenPaths.add(currentDir);

    const manifestPath = path.join(currentDir, "plugin.json");
    if (await pathExists(manifestPath)) {
      const fallbackId = path.basename(currentDir);
      const manifest = await readPluginManifest(currentDir, fallbackId);
      const candidateId =
        manifest.name && isValidPluginId(manifest.name) ? manifest.name : fallbackId;

      if (isValidPluginId(candidateId)) {
        candidates.push({
          id: candidateId,
          path: currentDir,
          displayName: manifest.displayName,
          version: manifest.version,
          description: manifest.description,
          alreadyInShelf: shelfIds.has(candidateId) || shelfIds.has(fallbackId),
          alreadyInGlobal: globalIds.has(candidateId) || globalIds.has(fallbackId),
        });
      }
      // Don't descend inside a discovered plugin directory
      return;
    }

    if (depth >= 2) return;

    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const childPath = path.join(currentDir, entry.name);
      if (await isDirectory(childPath)) {
        await walk(childPath, depth + 1);
      }
    }
  }

  await walk(folderPath, 0);

  candidates.sort((a, b) => a.displayName.localeCompare(b.displayName));
  return {
    folderPath,
    candidates,
  };
}
