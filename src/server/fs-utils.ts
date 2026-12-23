import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const PLUGIN_ID_RE = /^[a-zA-Z0-9._-]+$/;

export function isValidPluginId(id: string): boolean {
  if (!id || id === "." || id === "..") {
    return false;
  }
  if (id.includes("\0") || id.includes("/") || id.includes("\\")) {
    return false;
  }
  return PLUGIN_ID_RE.test(id);
}

export function assertValidPluginId(id: string): string {
  const trimmed = id.trim();
  if (!isValidPluginId(trimmed)) {
    throw new Error(
      `Invalid plugin ID "${id}". Use only letters, numbers, dots, hyphens, and underscores.`
    );
  }
  return trimmed;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function atomicWriteFile(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const rand = crypto.randomBytes(6).toString("hex");
  const tempPath = `${filePath}.${process.pid}.${rand}.tmp`;
  try {
    await fs.writeFile(tempPath, content, "utf8");
    await fs.rename(tempPath, filePath);
  } catch (err) {
    try {
      await fs.unlink(tempPath);
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }
}

export async function readJsonFile(filePath: string): Promise<
  | { exists: false }
  | { exists: true; ok: true; data: unknown }
  | { exists: true; ok: false; error: string }
> {
  let raw: string;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { exists: false };
    }
    return {
      exists: true,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  try {
    const data: unknown = JSON.parse(raw);
    return { exists: true, ok: true, data };
  } catch (err) {
    return {
      exists: true,
      ok: false,
      error: `Invalid JSON in ${filePath}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.stat(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function lstatOrNull(targetPath: string) {
  try {
    return await fs.lstat(targetPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

export async function realpathOrNull(targetPath: string): Promise<string | null> {
  try {
    return await fs.realpath(targetPath);
  } catch {
    return null;
  }
}

export async function isDirectory(targetPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(targetPath);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

export function createProjectId(normalizedPath: string): string {
  const hash = crypto.createHash("sha256").update(normalizedPath).digest("hex").slice(0, 8);
  return `proj_${hash}`;
}

export function createPresetId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  const rand = crypto.randomBytes(3).toString("hex");
  return slug ? `preset_${slug}_${rand}` : `preset_${rand}`;
}
