import fs from "node:fs/promises";
import path from "node:path";
import { ShelfConfig, normalizeAbsolutePath } from "./config.js";
import {
  assertValidPluginId,
  isDirectory,
  lstatOrNull,
} from "./fs-utils.js";
import { isSelfPlugin, readPluginManifest } from "./plugin-inspector.js";

export type MoveDirection = "to_shelf" | "to_global";

async function safeMoveEntry(sourcePath: string, destPath: string): Promise<void> {
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  try {
    await fs.rename(sourcePath, destPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EXDEV") {
      throw err;
    }
    const stat = await fs.lstat(sourcePath);
    if (stat.isSymbolicLink()) {
      const target = await fs.readlink(sourcePath);
      await fs.symlink(target, destPath);
      await fs.unlink(sourcePath);
    } else {
      await fs.cp(sourcePath, destPath, { recursive: true, verbatimSymlinks: true });
      await fs.rm(sourcePath, { recursive: true, force: false });
    }
  }
}

export async function movePlugin(
  config: ShelfConfig,
  pluginId: string,
  direction: MoveDirection,
  shelfLibraryDir?: string
): Promise<void> {
  const validId = assertValidPluginId(pluginId);
  const targetShelfDir = shelfLibraryDir ? normalizeAbsolutePath(shelfLibraryDir) : config.libraryDir;
  const sourceDir = direction === "to_shelf" ? config.globalPluginsDir : targetShelfDir;
  const destDir = direction === "to_shelf" ? targetShelfDir : config.globalPluginsDir;

  const sourcePath = path.join(sourceDir, validId);
  const destPath = path.join(destDir, validId);

  const sourceStat = await lstatOrNull(sourcePath);
  if (!sourceStat) {
    throw new Error(
      `Plugin "${validId}" not found in ${direction === "to_shelf" ? "global plugins" : "shelf library"}.`
    );
  }

  if (await isSelfPlugin(validId, sourcePath, config.pluginRoot)) {
    throw new Error(`Cannot move "${validId}": plugin-shelf is protected and cannot be moved.`);
  }

  const destStat = await lstatOrNull(destPath);
  if (destStat) {
    throw new Error(
      `Conflict: "${validId}" already exists in ${direction === "to_shelf" ? "shelf library" : "global plugins"}. Remove or rename it first.`
    );
  }

  await safeMoveEntry(sourcePath, destPath);
}

export async function importPlugin(
  config: ShelfConfig,
  rawSourcePath: string,
  mode: "symlink" | "copy",
  targetId?: string
): Promise<{ id: string; path: string }> {
  const sourcePath = normalizeAbsolutePath(rawSourcePath);
  if (!(await isDirectory(sourcePath))) {
    throw new Error(`Source plugin directory does not exist: ${sourcePath}`);
  }

  const fallbackId = path.basename(sourcePath);
  const manifest = await readPluginManifest(sourcePath, fallbackId);
  if (!manifest.manifestValid) {
    throw new Error(
      `No valid plugin.json found in ${sourcePath}. A plugin must contain a plugin.json with a name or displayName.`
    );
  }

  const candidateId = targetId?.trim() || manifest.name || fallbackId;
  const validId = assertValidPluginId(candidateId);
  const destPath = path.join(config.libraryDir, validId);

  const destStat = await lstatOrNull(destPath);
  if (destStat) {
    throw new Error(
      `Conflict: "${validId}" already exists in shelf library. Choose a different ID or remove the existing entry first.`
    );
  }

  await fs.mkdir(config.libraryDir, { recursive: true });
  if (mode === "symlink") {
    await fs.symlink(sourcePath, destPath, "dir");
  } else {
    await fs.cp(sourcePath, destPath, { recursive: true, verbatimSymlinks: true });
  }

  return { id: validId, path: destPath };
}

export async function removeFromShelf(
  config: ShelfConfig,
  pluginId: string,
  confirmDeleteDirectory?: boolean,
  shelfLibraryDir?: string
): Promise<void> {
  const validId = assertValidPluginId(pluginId);
  const targetShelfDir = shelfLibraryDir ? normalizeAbsolutePath(shelfLibraryDir) : config.libraryDir;
  const entryPath = path.join(targetShelfDir, validId);

  const stat = await lstatOrNull(entryPath);
  if (!stat) {
    throw new Error(`Plugin "${validId}" not found in shelf library.`);
  }

  if (await isSelfPlugin(validId, entryPath, config.pluginRoot)) {
    throw new Error(`Cannot remove "${validId}": plugin-shelf is protected.`);
  }

  if (stat.isSymbolicLink()) {
    // Only unlink the symlink itself; never delete the target repository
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
