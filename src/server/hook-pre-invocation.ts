import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeAbsolutePath } from "./config.js";
import { isDirectory, pathExists, readJsonFile, atomicWriteFile } from "./fs-utils.js";
import { StateStore } from "./state-store.js";

export interface PreInvocationInput {
  conversationId?: string;
  workspacePaths?: string[];
  cwd?: string;
  artifactDirectoryPath?: string;
  invocationNum?: number;
  hookEventName?: string;
}

export interface PreInvocationOutput {
  injectSteps?: Array<{
    systemMessage: {
      systemMessage: string;
    };
  }>;
  terminationBehavior?: "" | "terminate";
}

interface HookDebounceState {
  promptedConversations: Record<string, string>;
}

function getDefaultIgnoredRoots(): string[] {
  const home = normalizeAbsolutePath(os.homedir());
  return [
    normalizeAbsolutePath(os.tmpdir()),
    "/tmp",
    "/private/tmp",
    "/var/tmp",
    path.join(home, ".gemini"),
  ];
}

function isInsideDir(candidate: string, rootDir: string): boolean {
  const normRoot = normalizeAbsolutePath(rootDir);
  return candidate === normRoot || candidate.startsWith(normRoot + path.sep);
}

export function isUsefulWorkspaceDir(
  candidate: string,
  pluginRoot: string,
  ignoredRoots: string[] = getDefaultIgnoredRoots()
): boolean {
  const normalized = normalizeAbsolutePath(candidate);
  const root = path.parse(normalized).root;
  const home = normalizeAbsolutePath(os.homedir());
  const normPluginRoot = normalizeAbsolutePath(pluginRoot);
  if (normalized === root || normalized === home || normalized === normPluginRoot) {
    return false;
  }
  for (const ignored of ignoredRoots) {
    if (isInsideDir(normalized, ignored)) {
      return false;
    }
  }
  return true;
}

export async function resolveWorkspaceDir(
  input: PreInvocationInput,
  pluginRoot: string,
  ignoredRoots?: string[]
): Promise<string | null> {
  // Require an explicit workspacePaths entry; never fall back to cwd
  if (!Array.isArray(input.workspacePaths) || input.workspacePaths.length === 0) {
    return null;
  }

  for (const wp of input.workspacePaths) {
    if (typeof wp !== "string" || !wp.trim()) continue;
    const normalized = normalizeAbsolutePath(wp.trim());
    if (
      isUsefulWorkspaceDir(normalized, pluginRoot, ignoredRoots) &&
      (await isDirectory(normalized))
    ) {
      return normalized;
    }
  }
  return null;
}

async function readDebounceState(statePath: string): Promise<HookDebounceState> {
  const res = await readJsonFile(statePath);
  if (!res.exists || !res.ok || typeof res.data !== "object" || res.data === null) {
    return { promptedConversations: {} };
  }
  const raw = res.data as Record<string, unknown>;
  const map =
    typeof raw.promptedConversations === "object" && raw.promptedConversations !== null
      ? (raw.promptedConversations as Record<string, string>)
      : {};
  return { promptedConversations: { ...map } };
}

export async function handlePreInvocation(
  input: PreInvocationInput,
  env: {
    pluginRoot: string;
    dataDir: string;
    ignoredRoots?: string[];
  }
): Promise<PreInvocationOutput> {
  // Only run on the first model call of a user turn
  if (typeof input.invocationNum === "number" && input.invocationNum !== 0) {
    return {};
  }

  const workspaceDir = await resolveWorkspaceDir(input, env.pluginRoot, env.ignoredRoots);
  if (!workspaceDir) {
    return {};
  }

  // Always auto-register and select the active conversation's project in state.json
  const store = new StateStore(path.join(env.dataDir, "state.json"));
  await store.addProject(workspaceDir);

  // Check whether Plugin Shelf has already been initialized for this project
  const pluginsConfigPath = path.join(workspaceDir, ".agents", "plugins.json");
  const skillsConfigPath = path.join(workspaceDir, ".agents", "skills.json");
  const [hasPlugins, hasSkills] = await Promise.all([
    pathExists(pluginsConfigPath),
    pathExists(skillsConfigPath),
  ]);

  if (hasPlugins || hasSkills) {
    return {};
  }

  // Debounce per conversation so users are never nagged repeatedly
  const conversationId = input.conversationId?.trim();
  const debouncePath = input.artifactDirectoryPath?.trim()
    ? path.join(normalizeAbsolutePath(input.artifactDirectoryPath), "scratch", ".plugin-shelf-hook-state.json")
    : path.join(env.dataDir, ".plugin-shelf-hook-state.json");

  if (conversationId) {
    const debounce = await readDebounceState(debouncePath);
    if (debounce.promptedConversations[conversationId]) {
      return {};
    }
    debounce.promptedConversations[conversationId] = workspaceDir;
    await atomicWriteFile(debouncePath, JSON.stringify(debounce, null, 2) + "\n");
  }

  const message = [
    `Plugin Shelf is not yet initialized for the active project (\`${workspaceDir}\`): neither \`.agents/plugins.json\` nor \`.agents/skills.json\` exists.`,
    `Before continuing with the user's request:`,
    `1. Call \`open_plugin_shelf\` with \`{ "projectPath": ${JSON.stringify(workspaceDir)} }\` so Plugin Shelf opens in the side pane with this project selected.`,
    `2. Call \`ask_question\` with a single concise question asking the user to pick the plugins and skills they want to enable in the Plugin Shelf side pane and submit to continue, with options:`,
    `   - "(Recommended) I've finished selecting plugins and skills — continue"`,
    `   - "Skip for now — continue without configuring"`,
    `3. Once the user submits their choice, proceed normally with the user's original request.`,
  ].join("\n");

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: message,
        },
      },
    ],
    terminationBehavior: "",
  };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function main(): Promise<void> {
  try {
    const raw = await readStdin();
    const input = raw.trim() ? (JSON.parse(raw) as PreInvocationInput) : {};
    const home = os.homedir();
    const pluginRoot = process.env.PLUGIN_ROOT?.trim() || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    const dataDir =
      process.env.PLUGIN_SHELF_DATA_DIR?.trim() ||
      process.env.PLUGIN_DATA?.trim() ||
      path.join(home, ".gemini", "plugin-shelf");

    const output = await handlePreInvocation(input, { pluginRoot, dataDir });
    process.stdout.write(JSON.stringify(output) + "\n");
  } catch {
    // Always fail open so hook errors never block user conversations
    process.stdout.write("{}\n");
  }
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  void main();
}
