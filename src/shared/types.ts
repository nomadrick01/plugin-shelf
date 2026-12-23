export type PluginLocation = "shelf" | "global";

export interface PluginCounts {
  skills: number;
  agents: number;
  rules: number;
  hooks: number;
  mcpServers: number;
}

export interface PluginSummary {
  id: string; // Directory / symlink name
  location: PluginLocation;
  path: string; // Absolute path in shelf or global dir
  libraryDir?: string; // Owning library directory for shelf plugins
  isCustomLibrary?: boolean; // True when sourced from a user-added custom library folder
  isSymlink: boolean;
  symlinkTarget: string | null; // Resolved target if symlink
  isBrokenSymlink: boolean;
  isSelf: boolean; // True if this entry is plugin-shelf itself (protected)
  displayName: string; // manifest.displayName || manifest.name || id
  version: string | null;
  description: string | null;
  manifestValid: boolean;
  counts: PluginCounts;
}

export interface SkillInfo {
  name: string;
  description: string | null;
  path: string;
}

export interface AgentInfo {
  name: string;
  description: string | null;
  path: string;
}

export interface RuleInfo {
  name: string;
  path: string;
}

export interface HookInfo {
  event: string;
  count: number;
}

export interface McpServerInfo {
  name: string;
  transport: "stdio" | "http" | "unknown";
  commandOrUrl: string | null; // Never includes env values or secrets
  envKeys?: string[]; // Key names only; values are always redacted
}

export interface PluginInspection {
  plugin: PluginSummary;
  skills: SkillInfo[];
  agents: AgentInfo[];
  rules: RuleInfo[];
  hooks: HookInfo[];
  mcpServers: McpServerInfo[];
}

export interface ProjectRecord {
  id: string; // Stable slug/hash of normalized path
  name: string; // Display label (defaults to basename)
  path: string; // Absolute normalized path
  addedAt: string; // ISO-8601 timestamp
}

export interface ProjectStatus {
  projectId: string;
  existsOnDisk: boolean;
  enabledPlugins: string[]; // Plugin IDs currently in shelf entry's include_only
  configExists: boolean;
  configParseError: string | null;
  hasOtherEntries: boolean; // True if plugins.json has unrelated entries or inherits
  isGitRepo: boolean;
  gitExcluded: boolean; // True if .agents/plugins.json is in .git/info/exclude
}

export interface PresetRecord {
  id: string;
  name: string;
  description: string | null;
  plugins: string[]; // Shelf plugin IDs
  createdAt: string;
  updatedAt: string;
}

export interface CustomLibraryDirInfo {
  path: string; // Absolute normalized path
  displayPath: string; // Tilde-shortened when under $HOME
  exists: boolean;
  pluginCount: number;
}

export interface PersistedState {
  version: 1;
  activeProjectId: string | null;
  projects: ProjectRecord[];
  presets: PresetRecord[];
  customLibraryDirs: string[];
}

export interface EnvPaths {
  libraryDir: string;
  libraryDirDisplay: string; // Tilde-shortened when under $HOME
  customLibraryDirs: CustomLibraryDirInfo[];
  globalPluginsDir: string;
  dataDir: string;
}

export interface AppStateSnapshot {
  env: EnvPaths;
  activeProjectId: string | null;
  projects: ProjectRecord[];
  projectStatuses: Record<string, ProjectStatus>;
  shelfPlugins: PluginSummary[];
  globalPlugins: PluginSummary[];
  presets: PresetRecord[];
}

export interface ScannedPluginCandidate {
  id: string;
  path: string;
  displayName: string;
  version: string | null;
  description: string | null;
  alreadyInShelf: boolean;
  alreadyInGlobal: boolean;
}

export interface ScanFolderResult {
  folderPath: string;
  candidates: ScannedPluginCandidate[];
}

export interface ApplyPresetResult {
  state: AppStateSnapshot;
  appliedCount: number;
  missingPlugins: string[];
}

export interface PickFolderResult {
  cancelled: boolean;
  path: string | null;
}
