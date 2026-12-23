import fs from "node:fs/promises";
import path from "node:path";
import {
  CustomLibraryDirInfo,
  PluginLocation,
  PluginSummary,
  ScanFolderResult,
  ScannedPluginCandidate,
  SkillSummary,
} from "../shared/types.js";
import { normalizeAbsolutePath, toTildePath } from "./config.js";
import { isDirectory, isValidPluginId, lstatOrNull, pathExists } from "./fs-utils.js";
import { inspectPluginPath, readPluginManifest } from "./plugin-inspector.js";
import { scanSkillDirectory } from "./skill-utils.js";

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".next", ".cache"]);
const RESERVED_LIBRARY_SUBDIRS = new Set(["plugins", "skills"]);

/**
 * Safely migrate legacy flat plugin entries directly inside `<defaultLibraryDir>`
 * into `<defaultLibraryDir>/plugins/<id>`. Idempotent; skips any entry if destination exists.
 */
export async function migrateLegacyDefaultLibrary(defaultLibraryDir: string): Promise<string[]> {
  const normalizedDefault = normalizeAbsolutePath(defaultLibraryDir);
  let entries;
  try {
    entries = await fs.readdir(normalizedDefault, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw err;
  }

  const migrated: string[] = [];
  const pluginsDir = path.join(normalizedDefault, "plugins");

  for (const entry of entries) {
    if (entry.name.startsWith(".") || RESERVED_LIBRARY_SUBDIRS.has(entry.name)) continue;
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;

    const entryPath = path.join(normalizedDefault, entry.name);
    const manifestPath = path.join(entryPath, "plugin.json");
    if (!(await pathExists(manifestPath))) continue;

    const destPath = path.join(pluginsDir, entry.name);
    const destStat = await lstatOrNull(destPath);
    if (destStat) {
      // Destination already exists; skip safely
      continue;
    }

    await fs.mkdir(pluginsDir, { recursive: true });
    try {
      await fs.rename(entryPath, destPath);
      migrated.push(entry.name);
    } catch {
      // Skip safely if entry disappeared or cannot be moved
    }
  }

  return migrated;
}

export async function scanPluginDirectory(
  dirPath: string,
  location: PluginLocation,
  pluginRoot: string,
  isCustomLibrary = false,
  libraryDir?: string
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
      const summary: PluginSummary =
        location === "shelf"
          ? {
              ...inspection.plugin,
              libraryDir: normalizeAbsolutePath(libraryDir ?? dirPath),
              isCustomLibrary,
            }
          : inspection.plugin;
      summaries.push(summary);
    } catch {
      // Skip entries that disappear mid-scan
    }
  }

  return summaries.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

export interface AllShelfLibrariesResult {
  plugins: PluginSummary[];
  skills: SkillSummary[];
  customLibraryInfos: CustomLibraryDirInfo[];
  allPluginDirs: string[];
  allSkillDirs: string[];
  pluginLibraryMap: Map<string, string>;
  skillLibraryMap: Map<string, string>;
  defaultHasPluginsDir: boolean;
  defaultHasSkillsDir: boolean;
}

export async function scanAllShelfLibraries(
  defaultLibraryDir: string,
  customLibraryDirs: string[],
  pluginRoot: string
): Promise<AllShelfLibrariesResult> {
  const normalizedDefault = normalizeAbsolutePath(defaultLibraryDir);
  const uniqueCustomDirs = Array.from(
    new Set(
      customLibraryDirs
        .map((d) => normalizeAbsolutePath(d))
        .filter((d) => d !== normalizedDefault)
    )
  );

  const defaultPluginsDir = path.join(normalizedDefault, "plugins");
  const defaultSkillsDir = path.join(normalizedDefault, "skills");
  const [defaultHasPluginsDir, defaultHasSkillsDir] = await Promise.all([
    isDirectory(defaultPluginsDir),
    isDirectory(defaultSkillsDir),
  ]);

  const [defaultPlugins, defaultSkills] = await Promise.all([
    defaultHasPluginsDir
      ? scanPluginDirectory(defaultPluginsDir, "shelf", pluginRoot, false, normalizedDefault)
      : Promise.resolve([]),
    defaultHasSkillsDir
      ? scanSkillDirectory(defaultSkillsDir, "shelf", normalizedDefault, false)
      : Promise.resolve([]),
  ]);

  const seenPluginIds = new Set<string>();
  const plugins: PluginSummary[] = [];
  const pluginLibraryMap = new Map<string, string>();

  const seenSkillIds = new Set<string>();
  const skills: SkillSummary[] = [];
  const skillLibraryMap = new Map<string, string>();

  for (const p of defaultPlugins) {
    if (!seenPluginIds.has(p.id)) {
      seenPluginIds.add(p.id);
      plugins.push(p);
      pluginLibraryMap.set(p.id, normalizedDefault);
    }
  }

  for (const s of defaultSkills) {
    if (!seenSkillIds.has(s.id)) {
      seenSkillIds.add(s.id);
      skills.push(s);
      skillLibraryMap.set(s.id, normalizedDefault);
    }
  }

  const allPluginDirs: string[] = [defaultPluginsDir];
  const allSkillDirs: string[] = [defaultSkillsDir];

  const customLibraryInfos: CustomLibraryDirInfo[] = [];
  for (const customDir of uniqueCustomDirs) {
    const exists = await isDirectory(customDir);
    const customPluginsDir = path.join(customDir, "plugins");
    const customSkillsDir = path.join(customDir, "skills");
    const [hasPluginsDir, hasSkillsDir] = exists
      ? await Promise.all([isDirectory(customPluginsDir), isDirectory(customSkillsDir)])
      : [false, false];

    allPluginDirs.push(customPluginsDir);
    allSkillDirs.push(customSkillsDir);

    const [dirPlugins, dirSkills] = await Promise.all([
      hasPluginsDir
        ? scanPluginDirectory(customPluginsDir, "shelf", pluginRoot, true, customDir)
        : Promise.resolve([]),
      hasSkillsDir
        ? scanSkillDirectory(customSkillsDir, "shelf", customDir, true)
        : Promise.resolve([]),
    ]);

    customLibraryInfos.push({
      path: customDir,
      displayPath: toTildePath(customDir),
      exists,
      hasPluginsDir,
      hasSkillsDir,
      pluginCount: dirPlugins.length,
      skillCount: dirSkills.length,
    });

    for (const p of dirPlugins) {
      if (!seenPluginIds.has(p.id)) {
        seenPluginIds.add(p.id);
        plugins.push(p);
        pluginLibraryMap.set(p.id, customDir);
      }
    }

    for (const s of dirSkills) {
      if (!seenSkillIds.has(s.id)) {
        seenSkillIds.add(s.id);
        skills.push(s);
        skillLibraryMap.set(s.id, customDir);
      }
    }
  }

  plugins.sort((a, b) => a.displayName.localeCompare(b.displayName));
  skills.sort((a, b) => a.displayName.localeCompare(b.displayName));

  return {
    plugins,
    skills,
    customLibraryInfos,
    allPluginDirs,
    allSkillDirs,
    pluginLibraryMap,
    skillLibraryMap,
    defaultHasPluginsDir,
    defaultHasSkillsDir,
  };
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
