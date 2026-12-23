import fs from "node:fs/promises";
import path from "node:path";
import {
  AgentInfo,
  HookInfo,
  McpServerInfo,
  PluginCounts,
  PluginInspection,
  PluginLocation,
  PluginSummary,
  RuleInfo,
  SkillInfo,
} from "../shared/types.js";
import {
  assertValidPluginId,
  isDirectory,
  isPlainObject,
  lstatOrNull,
  readJsonFile,
  realpathOrNull,
} from "./fs-utils.js";

export interface PluginManifestMeta {
  displayName: string;
  name: string | null;
  version: string | null;
  description: string | null;
  manifestValid: boolean;
}

export function parseFrontmatter(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return result;
  const lines = match[1].split(/\r?\n/);
  for (const line of lines) {
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim();
    let value = line.slice(colonIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && value) {
      result[key] = value;
    }
  }
  return result;
}

export async function readPluginManifest(pluginPath: string, fallbackId: string): Promise<PluginManifestMeta> {
  const manifestPath = path.join(pluginPath, "plugin.json");
  const res = await readJsonFile(manifestPath);
  if (!res.exists || !res.ok || !isPlainObject(res.data)) {
    return {
      displayName: fallbackId,
      name: null,
      version: null,
      description: null,
      manifestValid: false,
    };
  }
  const data = res.data;
  const name = typeof data.name === "string" && data.name.trim() ? data.name.trim() : null;
  const displayNameRaw =
    typeof data.displayName === "string" && data.displayName.trim() ? data.displayName.trim() : null;
  const version = typeof data.version === "string" && data.version.trim() ? data.version.trim() : null;
  const description =
    typeof data.description === "string" && data.description.trim() ? data.description.trim() : null;

  return {
    displayName: displayNameRaw || name || fallbackId,
    name,
    version,
    description,
    manifestValid: Boolean(name || displayNameRaw),
  };
}

export async function isSelfPlugin(entryId: string, entryPath: string, pluginRoot: string): Promise<boolean> {
  if (entryId === "plugin-shelf") {
    return true;
  }
  const [entryReal, rootReal] = await Promise.all([
    realpathOrNull(entryPath),
    realpathOrNull(pluginRoot),
  ]);
  return Boolean(entryReal && rootReal && entryReal === rootReal);
}

async function listSkills(pluginPath: string): Promise<SkillInfo[]> {
  const skillsDir = path.join(pluginPath, "skills");
  let entries;
  try {
    entries = await fs.readdir(skillsDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const skills: SkillInfo[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const skillDir = path.join(skillsDir, entry.name);
    const skillFile = path.join(skillDir, "SKILL.md");
    try {
      const content = await fs.readFile(skillFile, "utf8");
      const fm = parseFrontmatter(content);
      skills.push({
        name: fm.name || entry.name,
        description: fm.description || null,
        path: skillFile,
      });
    } catch {
      // Skip directories without readable SKILL.md
    }
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

async function listAgents(pluginPath: string): Promise<AgentInfo[]> {
  const agentsDir = path.join(pluginPath, "agents");
  let entries;
  try {
    entries = await fs.readdir(agentsDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const agents: AgentInfo[] = [];
  for (const entry of entries) {
    if (!entry.isFile() && !entry.isSymbolicLink()) continue;
    if (!entry.name.endsWith(".md")) continue;
    const agentFile = path.join(agentsDir, entry.name);
    try {
      const content = await fs.readFile(agentFile, "utf8");
      const fm = parseFrontmatter(content);
      agents.push({
        name: fm.name || entry.name.replace(/\.md$/i, ""),
        description: fm.description || null,
        path: agentFile,
      });
    } catch {
      // Ignore unreadable files
    }
  }
  return agents.sort((a, b) => a.name.localeCompare(b.name));
}

async function listRules(pluginPath: string): Promise<RuleInfo[]> {
  const rulesDir = path.join(pluginPath, "rules");
  let entries;
  try {
    entries = await fs.readdir(rulesDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const rules: RuleInfo[] = [];
  for (const entry of entries) {
    if (!entry.isFile() && !entry.isSymbolicLink()) continue;
    if (!entry.name.endsWith(".md")) continue;
    const ruleFile = path.join(rulesDir, entry.name);
    rules.push({
      name: entry.name.replace(/\.md$/i, ""),
      path: ruleFile,
    });
  }
  return rules.sort((a, b) => a.name.localeCompare(b.name));
}

async function listHooks(pluginPath: string): Promise<HookInfo[]> {
  const candidates = [
    path.join(pluginPath, "hooks", "hooks.json"),
    path.join(pluginPath, "hooks.json"),
  ];

  for (const candidate of candidates) {
    const res = await readJsonFile(candidate);
    if (!res.exists || !res.ok || !isPlainObject(res.data)) continue;

    const root = res.data;
    const hooksObj = isPlainObject(root.hooks) ? root.hooks : root;
    const hooks: HookInfo[] = [];
    for (const [event, value] of Object.entries(hooksObj)) {
      if (event === "description" || event === "version") continue;
      if (Array.isArray(value)) {
        hooks.push({ event, count: value.length });
      } else if (isPlainObject(value)) {
        hooks.push({ event, count: 1 });
      }
    }
    return hooks.sort((a, b) => a.event.localeCompare(b.event));
  }
  return [];
}

function redactCommand(command: string, args: unknown): string {
  const argList = Array.isArray(args)
    ? args.filter((a): a is string => typeof a === "string")
    : [];
  if (argList.length === 0) return command;
  // Keep command and non-secret-looking args; truncate overly long strings
  const combined = [command, ...argList].join(" ");
  return combined.length > 160 ? `${combined.slice(0, 157)}...` : combined;
}

function stripUrlQueryAndAuth(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    return parsed.toString();
  } catch {
    return rawUrl.split("?")[0];
  }
}

async function listMcpServers(pluginPath: string): Promise<McpServerInfo[]> {
  const mcpPath = path.join(pluginPath, "mcp_config.json");
  const res = await readJsonFile(mcpPath);
  if (!res.exists || !res.ok || !isPlainObject(res.data)) {
    return [];
  }

  const serversObj = isPlainObject(res.data.mcpServers) ? res.data.mcpServers : null;
  if (!serversObj) return [];

  const servers: McpServerInfo[] = [];
  for (const [name, raw] of Object.entries(serversObj)) {
    if (!isPlainObject(raw)) continue;

    // Extract ONLY env key names, never values or headers/tokens
    const envKeys = isPlainObject(raw.env) ? Object.keys(raw.env).sort() : undefined;

    if (typeof raw.url === "string" && raw.url.trim()) {
      servers.push({
        name,
        transport: "http",
        commandOrUrl: stripUrlQueryAndAuth(raw.url.trim()),
        ...(envKeys && envKeys.length > 0 ? { envKeys } : {}),
      });
    } else if (typeof raw.serverUrl === "string" && raw.serverUrl.trim()) {
      servers.push({
        name,
        transport: "http",
        commandOrUrl: stripUrlQueryAndAuth(raw.serverUrl.trim()),
        ...(envKeys && envKeys.length > 0 ? { envKeys } : {}),
      });
    } else if (typeof raw.command === "string" && raw.command.trim()) {
      servers.push({
        name,
        transport: "stdio",
        commandOrUrl: redactCommand(raw.command.trim(), raw.args),
        ...(envKeys && envKeys.length > 0 ? { envKeys } : {}),
      });
    } else {
      servers.push({
        name,
        transport: "unknown",
        commandOrUrl: null,
        ...(envKeys && envKeys.length > 0 ? { envKeys } : {}),
      });
    }
  }
  return servers.sort((a, b) => a.name.localeCompare(b.name));
}

export async function inspectPluginPath(
  pluginId: string,
  location: PluginLocation,
  entryPath: string,
  pluginRoot: string
): Promise<PluginInspection> {
  const lstat = await lstatOrNull(entryPath);
  if (!lstat) {
    throw new Error(`Plugin "${pluginId}" not found in ${location}.`);
  }

  const isSymlink = lstat.isSymbolicLink();
  let symlinkTarget: string | null = null;
  let isBrokenSymlink = false;

  if (isSymlink) {
    try {
      symlinkTarget = await fs.readlink(entryPath);
    } catch {
      symlinkTarget = null;
    }
    const resolved = await realpathOrNull(entryPath);
    if (resolved) {
      symlinkTarget = resolved;
      isBrokenSymlink = !(await isDirectory(resolved));
    } else {
      isBrokenSymlink = true;
    }
  }

  const isSelf = await isSelfPlugin(pluginId, entryPath, pluginRoot);

  if (isBrokenSymlink || (!isSymlink && !lstat.isDirectory())) {
    const emptyCounts: PluginCounts = {
      skills: 0,
      agents: 0,
      rules: 0,
      hooks: 0,
      mcpServers: 0,
    };
    const plugin: PluginSummary = {
      id: pluginId,
      location,
      path: entryPath,
      isSymlink,
      symlinkTarget,
      isBrokenSymlink,
      isSelf,
      displayName: pluginId,
      version: null,
      description: null,
      manifestValid: false,
      counts: emptyCounts,
    };
    return {
      plugin,
      skills: [],
      agents: [],
      rules: [],
      hooks: [],
      mcpServers: [],
    };
  }

  const [manifest, skills, agents, rules, hooks, mcpServers] = await Promise.all([
    readPluginManifest(entryPath, pluginId),
    listSkills(entryPath),
    listAgents(entryPath),
    listRules(entryPath),
    listHooks(entryPath),
    listMcpServers(entryPath),
  ]);

  const counts: PluginCounts = {
    skills: skills.length,
    agents: agents.length,
    rules: rules.length,
    hooks: hooks.reduce((sum, h) => sum + h.count, 0),
    mcpServers: mcpServers.length,
  };

  const plugin: PluginSummary = {
    id: pluginId,
    location,
    path: entryPath,
    isSymlink,
    symlinkTarget,
    isBrokenSymlink: false,
    isSelf,
    displayName: manifest.displayName,
    version: manifest.version,
    description: manifest.description,
    manifestValid: manifest.manifestValid,
    counts,
  };

  return {
    plugin,
    skills,
    agents,
    rules,
    hooks,
    mcpServers,
  };
}

export async function inspectPlugin(
  pluginId: string,
  location: PluginLocation,
  baseDir: string,
  pluginRoot: string
): Promise<PluginInspection> {
  const validId = assertValidPluginId(pluginId);
  const entryPath = path.join(baseDir, validId);
  return inspectPluginPath(validId, location, entryPath, pluginRoot);
}
