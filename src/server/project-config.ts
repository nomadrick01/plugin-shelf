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

const GIT_EXCLUDE_ENTRIES = [".agents/plugins.json", ".agents/skills.json"];

export function getPluginsConfigPath(projectPath: string): string {
  return path.join(projectPath, ".agents", "plugins.json");
}

export function getSkillsConfigPath(projectPath: string): string {
  return path.join(projectPath, ".agents", "skills.json");
}

export function getGitExcludePath(projectPath: string): string {
  return path.join(projectPath, ".git", "info", "exclude");
}

async function pathsMatch(
  entryPath: string,
  projectPath: string,
  targetDir: string
): Promise<boolean> {
  const normalizedEntry = normalizeAbsolutePath(entryPath, projectPath);
  const normalizedTarget = normalizeAbsolutePath(targetDir);
  if (normalizedEntry === normalizedTarget) {
    return true;
  }
  const [realEntry, realTarget] = await Promise.all([
    realpathOrNull(normalizedEntry),
    realpathOrNull(normalizedTarget),
  ]);
  if (realEntry && realTarget && realEntry === realTarget) {
    return true;
  }
  return false;
}

async function findShelfEntryIndex(
  entries: unknown[],
  projectPath: string,
  targetDir: string
): Promise<number> {
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (isPlainObject(entry) && typeof entry.path === "string") {
      if (await pathsMatch(entry.path, projectPath, targetDir)) {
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
    const lines = new Set(content.split(/\r?\n/).map((line) => line.trim()));
    const gitExcluded = GIT_EXCLUDE_ENTRIES.some((entry) => lines.has(entry));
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
  const trimmedSet = new Set(lines.map((line) => line.trim()));

  if (exclude) {
    const missing = GIT_EXCLUDE_ENTRIES.filter((entry) => !trimmedSet.has(entry));
    if (missing.length === 0) {
      return;
    }
    const base = content.length > 0 && !content.endsWith("\n") ? `${content}\n` : content;
    await atomicWriteFile(excludePath, `${base}${missing.join("\n")}\n`);
  } else {
    const entrySet = new Set(GIT_EXCLUDE_ENTRIES);
    const hasAny = lines.some((line) => entrySet.has(line.trim()));
    if (!hasAny) {
      return;
    }
    const filtered = lines.filter((line) => !entrySet.has(line.trim()));
    while (filtered.length > 0 && filtered[filtered.length - 1] === "") {
      filtered.pop();
    }
    const nextContent = filtered.length > 0 ? `${filtered.join("\n")}\n` : "";
    await atomicWriteFile(excludePath, nextContent);
  }
}

interface IncludeOnlyConfigStatus {
  enabledIds: string[];
  configExists: boolean;
  configParseError: string | null;
  hasOtherEntries: boolean;
}

async function readIncludeOnlyConfig(
  configPath: string,
  projectPath: string,
  dirOrDirs: string | string[],
  installedIds: string[] = [],
  itemDirMap?: Map<string, string>
): Promise<IncludeOnlyConfigStatus> {
  const res = await readJsonFile(configPath);

  if (!res.exists) {
    return {
      enabledIds: [],
      configExists: false,
      configParseError: null,
      hasOtherEntries: false,
    };
  }

  if (!res.ok) {
    return {
      enabledIds: [],
      configExists: true,
      configParseError: res.error,
      hasOtherEntries: false,
    };
  }

  if (!isPlainObject(res.data)) {
    return {
      enabledIds: [],
      configExists: true,
      configParseError: `Invalid JSON root in ${configPath}: expected an object.`,
      hasOtherEntries: false,
    };
  }

  const root = res.data;
  const entries = Array.isArray(root.entries) ? root.entries : [];
  const allDirs = Array.isArray(dirOrDirs) ? dirOrDirs : [dirOrDirs];
  const matchedIndices = new Set<number>();
  const enabledSet = new Set<string>();

  for (const dir of allDirs) {
    const normalizedDir = normalizeAbsolutePath(dir);
    const idx = await findShelfEntryIndex(entries, projectPath, normalizedDir);
    if (idx !== -1) {
      matchedIndices.add(idx);
      const matched = entries[idx];
      if (isPlainObject(matched) && Array.isArray(matched.include_only)) {
        for (const item of matched.include_only) {
          if (typeof item === "string") {
            enabledSet.add(item);
          }
        }
      } else {
        // Matched library entry without include_only enables all items from that directory
        for (const id of installedIds) {
          if (!itemDirMap || normalizeAbsolutePath(itemDirMap.get(id) ?? "") === normalizedDir) {
            enabledSet.add(id);
          }
        }
      }
    }
  }

  const hasInherits = Array.isArray(root.inherits) && root.inherits.length > 0;
  const hasOtherEntries = entries.length > matchedIndices.size || hasInherits;

  return {
    enabledIds: Array.from(enabledSet).sort(),
    configExists: true,
    configParseError: null,
    hasOtherEntries,
  };
}

async function writeIncludeOnlyConfig(
  configPath: string,
  projectPath: string,
  dirOrDirs: string | string[],
  itemIds: string[],
  itemDirMap?: Map<string, string>
): Promise<void> {
  if (!(await isDirectory(projectPath))) {
    throw new Error(`Project directory does not exist: ${projectPath}`);
  }

  const allDirs = Array.from(
    new Set(
      (Array.isArray(dirOrDirs) ? dirOrDirs : [dirOrDirs]).map((d) =>
        normalizeAbsolutePath(d)
      )
    )
  );
  const defaultDir = allDirs[0];
  const nextEnabled = Array.from(new Set(itemIds.map((id) => assertValidPluginId(id)))).sort();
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

  const grouped = new Map<string, string[]>();
  for (const id of nextEnabled) {
    const owner = itemDirMap?.get(id)
      ? normalizeAbsolutePath(itemDirMap.get(id)!)
      : defaultDir;
    const list = grouped.get(owner) ?? [];
    list.push(id);
    grouped.set(owner, list);
  }

  const entries: unknown[] = Array.isArray(root.entries) ? [...root.entries] : [];
  const managedDirs = Array.from(new Set([...allDirs, ...grouped.keys()]));

  for (const dir of managedDirs) {
    const ids = (grouped.get(dir) ?? []).sort();
    const idx = await findShelfEntryIndex(entries, projectPath, dir);
    const entryPath = toTildePath(dir);

    if (ids.length > 0) {
      if (idx !== -1 && isPlainObject(entries[idx])) {
        const existingEntry = entries[idx] as Record<string, unknown>;
        entries[idx] = {
          ...existingEntry,
          path: typeof existingEntry.path === "string" ? existingEntry.path : entryPath,
          include_only: ids,
        };
      } else {
        entries.push({
          path: entryPath,
          include_only: ids,
        });
      }
    } else if (idx !== -1) {
      entries.splice(idx, 1);
    }
  }

  if (entries.length > 0) {
    root.entries = entries;
  } else {
    delete root.entries;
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

export interface ProjectSkillsScanOptions {
  skillDirs: string[];
  installedShelfSkillIds: string[];
  skillDirMap?: Map<string, string>;
}

export async function readProjectStatus(
  projectId: string,
  projectPath: string,
  libraryDirOrDirs: string | string[],
  installedShelfPluginIds: string[] = [],
  pluginLibraryMap?: Map<string, string>,
  skillsOptions?: ProjectSkillsScanOptions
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
      enabledSkills: [],
      skillsConfigExists: false,
      skillsConfigParseError: null,
      hasOtherSkillEntries: false,
      isGitRepo: false,
      gitExcluded: false,
    };
  }

  const [gitInfo, pluginsStatus, skillsStatus] = await Promise.all([
    isGitExcluded(projectPath),
    readIncludeOnlyConfig(
      getPluginsConfigPath(projectPath),
      projectPath,
      libraryDirOrDirs,
      installedShelfPluginIds,
      pluginLibraryMap
    ),
    skillsOptions
      ? readIncludeOnlyConfig(
          getSkillsConfigPath(projectPath),
          projectPath,
          skillsOptions.skillDirs,
          skillsOptions.installedShelfSkillIds,
          skillsOptions.skillDirMap
        )
      : Promise.resolve<IncludeOnlyConfigStatus>({
          enabledIds: [],
          configExists: false,
          configParseError: null,
          hasOtherEntries: false,
        }),
  ]);

  return {
    projectId,
    existsOnDisk: true,
    enabledPlugins: pluginsStatus.enabledIds,
    configExists: pluginsStatus.configExists,
    configParseError: pluginsStatus.configParseError,
    hasOtherEntries: pluginsStatus.hasOtherEntries,
    enabledSkills: skillsStatus.enabledIds,
    skillsConfigExists: skillsStatus.configExists,
    skillsConfigParseError: skillsStatus.configParseError,
    hasOtherSkillEntries: skillsStatus.hasOtherEntries,
    ...gitInfo,
  };
}

export async function readProjectSkillsStatus(
  projectPath: string,
  skillDirOrDirs: string | string[],
  installedShelfSkillIds: string[] = [],
  skillDirMap?: Map<string, string>
): Promise<IncludeOnlyConfigStatus> {
  return readIncludeOnlyConfig(
    getSkillsConfigPath(projectPath),
    projectPath,
    skillDirOrDirs,
    installedShelfSkillIds,
    skillDirMap
  );
}

export async function writeProjectPlugins(
  projectPath: string,
  libraryDirOrDirs: string | string[],
  pluginIds: string[],
  pluginLibraryMap?: Map<string, string>
): Promise<void> {
  await writeIncludeOnlyConfig(
    getPluginsConfigPath(projectPath),
    projectPath,
    libraryDirOrDirs,
    pluginIds,
    pluginLibraryMap
  );
}

export async function writeProjectSkills(
  projectPath: string,
  skillDirOrDirs: string | string[],
  skillIds: string[],
  skillDirMap?: Map<string, string>
): Promise<void> {
  await writeIncludeOnlyConfig(
    getSkillsConfigPath(projectPath),
    projectPath,
    skillDirOrDirs,
    skillIds,
    skillDirMap
  );
}

export async function toggleProjectPlugin(
  projectPath: string,
  libraryDirOrDirs: string | string[],
  pluginId: string,
  enabled: boolean,
  installedShelfPluginIds: string[] = [],
  pluginLibraryMap?: Map<string, string>
): Promise<void> {
  const validId = assertValidPluginId(pluginId);
  const status = await readIncludeOnlyConfig(
    getPluginsConfigPath(projectPath),
    projectPath,
    libraryDirOrDirs,
    installedShelfPluginIds,
    pluginLibraryMap
  );
  if (status.configParseError) {
    throw new Error(`Refusing to modify malformed .agents/plugins.json: ${status.configParseError}`);
  }
  const set = new Set(status.enabledIds);
  if (enabled) {
    set.add(validId);
  } else {
    set.delete(validId);
  }
  await writeProjectPlugins(projectPath, libraryDirOrDirs, Array.from(set), pluginLibraryMap);
}

export async function toggleProjectSkill(
  projectPath: string,
  skillDirOrDirs: string | string[],
  skillId: string,
  enabled: boolean,
  installedShelfSkillIds: string[] = [],
  skillDirMap?: Map<string, string>
): Promise<void> {
  const validId = assertValidPluginId(skillId);
  const status = await readIncludeOnlyConfig(
    getSkillsConfigPath(projectPath),
    projectPath,
    skillDirOrDirs,
    installedShelfSkillIds,
    skillDirMap
  );
  if (status.configParseError) {
    throw new Error(`Refusing to modify malformed .agents/skills.json: ${status.configParseError}`);
  }
  const set = new Set(status.enabledIds);
  if (enabled) {
    set.add(validId);
  } else {
    set.delete(validId);
  }
  await writeProjectSkills(projectPath, skillDirOrDirs, Array.from(set), skillDirMap);
}
