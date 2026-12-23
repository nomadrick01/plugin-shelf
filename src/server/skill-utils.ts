import fs from "node:fs/promises";
import path from "node:path";
import { PluginLocation, SkillInspection, SkillSummary } from "../shared/types.js";
import { ShelfConfig, normalizeAbsolutePath } from "./config.js";
import {
  assertValidPluginId,
  isValidPluginId,
  lstatOrNull,
  realpathOrNull,
} from "./fs-utils.js";
import { parseFrontmatter } from "./plugin-inspector.js";
import { MoveDirection, safeMoveEntry } from "./plugin-mover.js";

const SKIP_SKILL_DIRS = new Set([".git", "node_modules", ".DS_Store"]);
const MAX_SKILL_FILES = 50;

export async function readSkillSummary(
  id: string,
  location: PluginLocation,
  entryPath: string,
  libraryDir?: string,
  isCustomLibrary?: boolean
): Promise<SkillSummary> {
  const stat = await lstatOrNull(entryPath);
  if (!stat) {
    throw new Error(`Skill "${id}" not found at ${entryPath}`);
  }

  const isSymlink = stat.isSymbolicLink();
  let symlinkTarget: string | null = null;
  let isBrokenSymlink = false;

  if (isSymlink) {
    try {
      symlinkTarget = await fs.readlink(entryPath);
    } catch {
      symlinkTarget = null;
    }
    const real = await realpathOrNull(entryPath);
    if (!real) {
      isBrokenSymlink = true;
    }
  }

  let displayName = id;
  let description: string | null = null;
  let skillValid = false;

  if (!isBrokenSymlink) {
    const skillMdPath = path.join(entryPath, "SKILL.md");
    try {
      const content = await fs.readFile(skillMdPath, "utf8");
      const fm = parseFrontmatter(content);
      if (fm.name) {
        displayName = fm.name;
      }
      if (fm.description) {
        description = fm.description;
      }
      skillValid = true;
    } catch {
      skillValid = false;
    }
  }

  const summary: SkillSummary = {
    id,
    location,
    path: normalizeAbsolutePath(entryPath),
    isSymlink,
    symlinkTarget,
    isBrokenSymlink,
    displayName,
    description,
    skillValid,
  };

  if (location === "shelf") {
    if (libraryDir) {
      summary.libraryDir = normalizeAbsolutePath(libraryDir);
    }
    if (isCustomLibrary !== undefined) {
      summary.isCustomLibrary = isCustomLibrary;
    }
  }

  return summary;
}

export async function scanSkillDirectory(
  dirPath: string,
  location: PluginLocation,
  libraryDir?: string,
  isCustomLibrary = false
): Promise<SkillSummary[]> {
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw err;
  }

  const summaries: SkillSummary[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    if (!isValidPluginId(entry.name)) continue;

    const entryPath = path.join(dirPath, entry.name);
    try {
      const summary = await readSkillSummary(
        entry.name,
        location,
        entryPath,
        libraryDir,
        isCustomLibrary
      );
      summaries.push(summary);
    } catch {
      // Skip entries that disappear mid-scan
    }
  }

  return summaries.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

async function listSkillFiles(rootDir: string, limit = MAX_SKILL_FILES): Promise<string[]> {
  const files: string[] = [];

  async function walk(currentDir: string): Promise<void> {
    if (files.length >= limit) return;
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (files.length >= limit) return;
      if (SKIP_SKILL_DIRS.has(entry.name)) continue;
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(rootDir, fullPath).split(path.sep).join("/");
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else {
        files.push(relPath);
      }
    }
  }

  await walk(rootDir);
  return files;
}

export async function inspectSkill(
  skillId: string,
  location: PluginLocation,
  baseDir: string,
  libraryDir?: string,
  isCustomLibrary?: boolean
): Promise<SkillInspection> {
  const validId = assertValidPluginId(skillId);
  const entryPath = path.join(baseDir, validId);
  const skill = await readSkillSummary(validId, location, entryPath, libraryDir, isCustomLibrary);
  const files = skill.isBrokenSymlink ? [] : await listSkillFiles(entryPath, MAX_SKILL_FILES);
  return { skill, files };
}

export async function moveSkill(
  config: ShelfConfig,
  skillId: string,
  direction: MoveDirection,
  shelfLibraryDir?: string
): Promise<void> {
  const validId = assertValidPluginId(skillId);
  const targetLibDir = shelfLibraryDir ? normalizeAbsolutePath(shelfLibraryDir) : config.libraryDir;
  const targetShelfSkillsDir = path.join(targetLibDir, "skills");
  const sourceDir = direction === "to_shelf" ? config.globalSkillsDir : targetShelfSkillsDir;
  const destDir = direction === "to_shelf" ? targetShelfSkillsDir : config.globalSkillsDir;

  const sourcePath = path.join(sourceDir, validId);
  const destPath = path.join(destDir, validId);

  const sourceStat = await lstatOrNull(sourcePath);
  if (!sourceStat) {
    throw new Error(
      `Skill "${validId}" not found in ${direction === "to_shelf" ? "global skills" : "shelf library"}.`
    );
  }

  const destStat = await lstatOrNull(destPath);
  if (destStat) {
    throw new Error(
      `Conflict: "${validId}" already exists in ${direction === "to_shelf" ? "shelf library" : "global skills"}. Remove or rename it first.`
    );
  }

  await safeMoveEntry(sourcePath, destPath);
}

export async function removeSkillFromShelf(
  config: ShelfConfig,
  skillId: string,
  confirmDeleteDirectory?: boolean,
  shelfLibraryDir?: string
): Promise<void> {
  const validId = assertValidPluginId(skillId);
  const targetLibDir = shelfLibraryDir ? normalizeAbsolutePath(shelfLibraryDir) : config.libraryDir;
  const targetShelfSkillsDir = path.join(targetLibDir, "skills");
  const entryPath = path.join(targetShelfSkillsDir, validId);

  const stat = await lstatOrNull(entryPath);
  if (!stat) {
    throw new Error(`Skill "${validId}" not found in shelf library.`);
  }

  if (stat.isSymbolicLink()) {
    await fs.unlink(entryPath);
    return;
  }

  if (!confirmDeleteDirectory) {
    throw new Error(
      `"${validId}" is a real directory (not a symlink). Set confirmDeleteDirectory=true to permanently delete it from the shelf library.`
    );
  }

  await fs.rm(entryPath, { recursive: true, force: false });
}
