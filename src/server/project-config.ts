import fs from "node:fs/promises";
import path from "node:path";
import { ProjectStatus } from "../shared/types.js";
import { normalizeAbsolutePath, toTildePath } from "./config.js";
import {
  atomicWriteFile,
  assertValidPluginId,
  isDirectory,
  isPlainObject,
  readJsonFile,
  realpathOrNull,
} from "./fs-utils.js";

const GIT_EXCLUDE_ENTRY = ".agents/plugins.json";

export function getPluginsConfigPath(projectPath: string): string {
  return path.join(projectPath, ".agents", "plugins.json");
}

export function getGitExcludePath(projectPath: string): string {
  return path.join(projectPath, ".git", "info", "exclude");
}

async function pathsMatch(
  entryPath: string,
  projectPath: string,
  libraryDir: string
): Promise<boolean> {
  const normalizedEntry = normalizeAbsolutePath(entryPath, projectPath);
  const normalizedLibrary = normalizeAbsolutePath(libraryDir);
  if (normalizedEntry === normalizedLibrary) {
    return true;
  }
  const [realEntry, realLibrary] = await Promise.all([
    realpathOrNull(normalizedEntry),
    realpathOrNull(normalizedLibrary),
  ]);
  if (realEntry && realLibrary && realEntry === realLibrary) {
    return true;
  }
  return false;
}

async function findShelfEntryIndex(
  entries: unknown[],
  projectPath: string,
  libraryDir: string
): Promise<number> {
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (isPlainObject(entry) && typeof entry.path === "string") {
      if (await pathsMatch(entry.path, projectPath, libraryDir)) {
        return i;
      }
    }
  }
  return -1;
}

export async function isGitExcluded(projectPath: string): Promise<{ isGitRepo: boolean; gitExcluded: boolean }> {
  const gitDir = path.join(projectPath, ".git");
  const isGitRepo = await isDirectory(gitDir);
  if (!isGitRepo) {
    return { isGitRepo: false, gitExcluded: false };
  }
  const excludePath = getGitExcludePath(projectPath);
  try {
    const content = await fs.readFile(excludePath, "utf8");
    const lines = content.split(/\r?\n/);
    const gitExcluded = lines.some((line) => line.trim() === GIT_EXCLUDE_ENTRY);
    return { isGitRepo: true, gitExcluded };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { isGitRepo: true, gitExcluded: false };
    }
    throw err;
  }
}

export async function setGitExclude(projectPath: string, exclude: boolean): Promise<void> {
  const gitDir = path.join(projectPath, ".git");
  if (!(await isDirectory(gitDir))) {
    throw new Error(`Project is not a Git repository (no .git directory found at ${projectPath}).`);
  }

  const excludePath = getGitExcludePath(projectPath);
  let content = "";
  try {
    content = await fs.readFile(excludePath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw err;
    }
  }

  const lines = content.length > 0 ? content.split(/\r?\n/) : [];
  const hasEntry = lines.some((line) => line.trim() === GIT_EXCLUDE_ENTRY);

  if (exclude) {
    if (hasEntry) {
      return;
    }
    const base = content.length > 0 && !content.endsWith("\n") ? `${content}\n` : content;
    await atomicWriteFile(excludePath, `${base}${GIT_EXCLUDE_ENTRY}\n`);
  } else {
    if (!hasEntry) {
      return;
    }
    const filtered = lines.filter((line) => line.trim() !== GIT_EXCLUDE_ENTRY);
    // Preserve clean trailing newline without adding spurious empty lines
    while (filtered.length > 0 && filtered[filtered.length - 1] === "") {
      filtered.pop();
    }
    const nextContent = filtered.length > 0 ? `${filtered.join("\n")}\n` : "";
    await atomicWriteFile(excludePath, nextContent);
  }
}

export async function readProjectStatus(
  projectId: string,
  projectPath: string,
  libraryDir: string,
  installedShelfPluginIds: string[] = []
): Promise<ProjectStatus> {
  const existsOnDisk = await isDirectory(projectPath);
  if (!existsOnDisk) {
    return {
      projectId,
      existsOnDisk: false,
      enabledPlugins: [],
      configExists: false,
      configParseError: null,
      hasOtherEntries: false,
      isGitRepo: false,
      gitExcluded: false,
    };
  }

  const gitInfo = await isGitExcluded(projectPath);
  const configPath = getPluginsConfigPath(projectPath);
  const res = await readJsonFile(configPath);

  if (!res.exists) {
    return {
      projectId,
      existsOnDisk: true,
      enabledPlugins: [],
      configExists: false,
      configParseError: null,
      hasOtherEntries: false,
      ...gitInfo,
    };
  }

  if (!res.ok) {
    return {
      projectId,
      existsOnDisk: true,
      enabledPlugins: [],
      configExists: true,
      configParseError: res.error,
      hasOtherEntries: false,
      ...gitInfo,
    };
  }

  if (!isPlainObject(res.data)) {
    return {
      projectId,
      existsOnDisk: true,
      enabledPlugins: [],
      configExists: true,
      configParseError: `Invalid JSON root in ${configPath}: expected an object.`,
      hasOtherEntries: false,
      ...gitInfo,
    };
  }

  const root = res.data;
  const entries = Array.isArray(root.entries) ? root.entries : [];
  const shelfIndex = await findShelfEntryIndex(entries, projectPath, libraryDir);

  let enabledPlugins: string[] = [];
  if (shelfIndex !== -1) {
    const matched = entries[shelfIndex];
    if (isPlainObject(matched) && Array.isArray(matched.include_only)) {
      enabledPlugins = Array.from(
        new Set(matched.include_only.filter((item): item is string => typeof item === "string"))
      ).sort();
    } else {
      // Matched shelf entry without include_only enables all currently installed shelf plugins
      enabledPlugins = Array.from(new Set(installedShelfPluginIds)).sort();
    }
  }

  const hasInherits = Array.isArray(root.inherits) && root.inherits.length > 0;
  const hasOtherEntries = entries.length > (shelfIndex !== -1 ? 1 : 0) || hasInherits;

  return {
    projectId,
    existsOnDisk: true,
    enabledPlugins,
    configExists: true,
    configParseError: null,
    hasOtherEntries,
    ...gitInfo,
  };
}

export async function writeProjectPlugins(
  projectPath: string,
  libraryDir: string,
  pluginIds: string[]
): Promise<void> {
  if (!(await isDirectory(projectPath))) {
    throw new Error(`Project directory does not exist: ${projectPath}`);
  }

  const nextEnabled = Array.from(new Set(pluginIds.map((id) => assertValidPluginId(id)))).sort();
  const configPath = getPluginsConfigPath(projectPath);
  const existing = await readJsonFile(configPath);

  let root: Record<string, unknown> = {};
  if (existing.exists) {
    if (!existing.ok) {
      throw new Error(`Refusing to overwrite malformed ${configPath}: ${existing.error}`);
    }
    if (!isPlainObject(existing.data)) {
      throw new Error(`Refusing to overwrite ${configPath}: root JSON value must be an object.`);
    }
    root = { ...existing.data };
  }

  const entries: unknown[] = Array.isArray(root.entries) ? [...root.entries] : [];
  const shelfIndex = await findShelfEntryIndex(entries, projectPath, libraryDir);
  const shelfEntryPath = toTildePath(libraryDir);

  if (nextEnabled.length > 0) {
    if (shelfIndex !== -1 && isPlainObject(entries[shelfIndex])) {
      const existingEntry = entries[shelfIndex] as Record<string, unknown>;
      entries[shelfIndex] = {
        ...existingEntry,
        path: typeof existingEntry.path === "string" ? existingEntry.path : shelfEntryPath,
        include_only: nextEnabled,
      };
    } else {
      entries.push({
        path: shelfEntryPath,
        include_only: nextEnabled,
      });
    }
    root.entries = entries;
  } else {
    if (shelfIndex !== -1) {
      entries.splice(shelfIndex, 1);
    }
    if (entries.length > 0) {
      root.entries = entries;
    } else {
      delete root.entries;
    }
  }

  if (Object.keys(root).length === 0) {
    try {
      await fs.unlink(configPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw err;
      }
    }
    return;
  }

  await atomicWriteFile(configPath, JSON.stringify(root, null, 2) + "\n");
}

export async function toggleProjectPlugin(
  projectPath: string,
  libraryDir: string,
  pluginId: string,
  enabled: boolean,
  installedShelfPluginIds: string[] = []
): Promise<void> {
  const validId = assertValidPluginId(pluginId);
  const status = await readProjectStatus("tmp", projectPath, libraryDir, installedShelfPluginIds);
  if (status.configParseError) {
    throw new Error(`Refusing to modify malformed .agents/plugins.json: ${status.configParseError}`);
  }
  const set = new Set(status.enabledPlugins);
  if (enabled) {
    set.add(validId);
  } else {
    set.delete(validId);
  }
  await writeProjectPlugins(projectPath, libraryDir, Array.from(set));
}
