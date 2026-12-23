import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CustomLibraryDirInfo, EnvPaths } from "../shared/types.js";

export interface ShelfConfig {
  pluginRoot: string;
  dataDir: string;
  libraryDir: string;
  globalPluginsDir: string;
  globalSkillsDir: string;
  htmlPath: string;
  stateFilePath: string;
}

export function expandTilde(inputPath: string): string {
  if (inputPath === "~") {
    return os.homedir();
  }
  if (inputPath.startsWith("~/") || inputPath.startsWith("~\\")) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

export function toTildePath(absPath: string): string {
  const home = path.resolve(os.homedir());
  const normalized = path.resolve(absPath);
  if (normalized === home) {
    return "~";
  }
  if (normalized.startsWith(home + path.sep)) {
    return `~/${normalized.slice(home.length + 1).split(path.sep).join("/")}`;
  }
  return normalized;
}

export function normalizeAbsolutePath(inputPath: string, baseDir?: string): string {
  const expanded = expandTilde(inputPath.trim());
  if (path.isAbsolute(expanded)) {
    return path.normalize(expanded).replace(/[\\/]+$/, "") || path.parse(expanded).root;
  }
  const resolved = baseDir ? path.resolve(baseDir, expanded) : path.resolve(expanded);
  return path.normalize(resolved).replace(/[\\/]+$/, "") || path.parse(resolved).root;
}

function parseDataDirArg(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--data-dir=")) {
      const value = arg.slice("--data-dir=".length).trim();
      if (value && value !== "${PLUGIN_DATA}") {
        return value;
      }
    } else if (arg === "--data-dir" && i + 1 < argv.length) {
      const value = argv[i + 1].trim();
      if (value && value !== "${PLUGIN_DATA}") {
        return value;
      }
    }
  }
  return undefined;
}

export function resolvePluginRoot(): string {
  const currentFile = fileURLToPath(import.meta.url);
  // dist/server/config.js -> repo root is two levels up
  return path.resolve(path.dirname(currentFile), "../..");
}

export function resolveConfig(argv: string[] = process.argv.slice(2)): ShelfConfig {
  const pluginRoot = resolvePluginRoot();
  const home = os.homedir();

  const argDataDir = parseDataDirArg(argv);
  const envDataDir = process.env.PLUGIN_SHELF_DATA_DIR?.trim();
  const dataDir = normalizeAbsolutePath(
    envDataDir || argDataDir || path.join(home, ".gemini", "plugin-shelf")
  );

  const envLibraryDir = process.env.PLUGIN_SHELF_LIBRARY_DIR?.trim();
  const libraryDir = normalizeAbsolutePath(
    envLibraryDir || path.join(dataDir, "library")
  );

  const envGlobalDir = process.env.PLUGIN_SHELF_GLOBAL_DIR?.trim();
  const globalPluginsDir = normalizeAbsolutePath(
    envGlobalDir || path.join(home, ".gemini", "config", "plugins")
  );

  const envGlobalSkillsDir = process.env.PLUGIN_SHELF_GLOBAL_SKILLS_DIR?.trim();
  const globalSkillsDir = normalizeAbsolutePath(
    envGlobalSkillsDir || path.join(home, ".gemini", "config", "skills")
  );

  const envHtmlPath = process.env.PLUGIN_SHELF_APP_HTML?.trim();
  const htmlPath = normalizeAbsolutePath(
    envHtmlPath || path.join(pluginRoot, "dist", "ui", "index.html")
  );

  return {
    pluginRoot,
    dataDir,
    libraryDir,
    globalPluginsDir,
    globalSkillsDir,
    htmlPath,
    stateFilePath: path.join(dataDir, "state.json"),
  };
}

export function toEnvPaths(
  config: ShelfConfig,
  customLibraryDirs: CustomLibraryDirInfo[] = [],
  defaultHasPluginsDir = false,
  defaultHasSkillsDir = false
): EnvPaths {
  return {
    libraryDir: config.libraryDir,
    libraryDirDisplay: toTildePath(config.libraryDir),
    defaultHasPluginsDir,
    defaultHasSkillsDir,
    customLibraryDirs,
    globalPluginsDir: config.globalPluginsDir,
    globalSkillsDir: config.globalSkillsDir,
    dataDir: config.dataDir,
  };
}
