import path from "node:path";
import { PersistedState, PresetRecord, ProjectRecord } from "../shared/types.js";
import { normalizeAbsolutePath } from "./config.js";
import {
  atomicWriteFile,
  createPresetId,
  createProjectId,
  isDirectory,
  isPlainObject,
  readJsonFile,
} from "./fs-utils.js";

export function createEmptyState(): PersistedState {
  return {
    version: 1,
    activeProjectId: null,
    projects: [],
    presets: [],
    customLibraryDirs: [],
  };
}

function sanitizeProjectRecord(raw: unknown): ProjectRecord | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.id !== "string" ||
    typeof raw.name !== "string" ||
    typeof raw.path !== "string" ||
    typeof raw.addedAt !== "string"
  ) {
    return null;
  }
  return {
    id: raw.id,
    name: raw.name,
    path: normalizeAbsolutePath(raw.path),
    addedAt: raw.addedAt,
  };
}

function sanitizePresetRecord(raw: unknown): PresetRecord | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.id !== "string" ||
    typeof raw.name !== "string" ||
    !Array.isArray(raw.plugins) ||
    typeof raw.createdAt !== "string" ||
    typeof raw.updatedAt !== "string"
  ) {
    return null;
  }
  return {
    id: raw.id,
    name: raw.name,
    description: typeof raw.description === "string" ? raw.description : null,
    plugins: Array.from(new Set(raw.plugins.filter((p): p is string => typeof p === "string"))).sort(),
    skills: Array.isArray(raw.skills)
      ? Array.from(new Set(raw.skills.filter((s): s is string => typeof s === "string"))).sort()
      : [],
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export class StateStore {
  constructor(private readonly stateFilePath: string) {}

  async read(): Promise<PersistedState> {
    const res = await readJsonFile(this.stateFilePath);
    if (!res.exists) {
      return createEmptyState();
    }
    if (!res.ok || !isPlainObject(res.data)) {
      throw new Error(
        res.ok
          ? `Invalid state file format in ${this.stateFilePath}`
          : res.error
      );
    }

    const raw = res.data;
    const projects = Array.isArray(raw.projects)
      ? raw.projects.map(sanitizeProjectRecord).filter((p): p is ProjectRecord => p !== null)
      : [];
    const presets = Array.isArray(raw.presets)
      ? raw.presets.map(sanitizePresetRecord).filter((p): p is PresetRecord => p !== null)
      : [];
    const customLibraryDirs = Array.isArray(raw.customLibraryDirs)
      ? Array.from(
          new Set(
            raw.customLibraryDirs
              .filter((d): d is string => typeof d === "string" && d.trim().length > 0)
              .map((d) => normalizeAbsolutePath(d))
          )
        )
      : [];

    const activeProjectId =
      typeof raw.activeProjectId === "string" && projects.some((p) => p.id === raw.activeProjectId)
        ? raw.activeProjectId
        : projects[0]?.id ?? null;

    return {
      version: 1,
      activeProjectId,
      projects,
      presets,
      customLibraryDirs,
    };
  }

  async write(state: PersistedState): Promise<void> {
    const normalized: PersistedState = {
      version: 1,
      activeProjectId: state.activeProjectId,
      projects: state.projects,
      presets: state.presets,
      customLibraryDirs: Array.from(
        new Set(state.customLibraryDirs.map((d) => normalizeAbsolutePath(d)))
      ),
    };
    await atomicWriteFile(this.stateFilePath, JSON.stringify(normalized, null, 2) + "\n");
  }

  async addProject(inputPath: string, customName?: string): Promise<{ state: PersistedState; project: ProjectRecord }> {
    const normalizedPath = normalizeAbsolutePath(inputPath);
    if (!(await isDirectory(normalizedPath))) {
      throw new Error(`Project directory does not exist: ${normalizedPath}`);
    }

    const state = await this.read();
    const existing = state.projects.find((p) => p.path === normalizedPath);
    if (existing) {
      if (customName?.trim()) {
        existing.name = customName.trim();
      }
      state.activeProjectId = existing.id;
      await this.write(state);
      return { state, project: existing };
    }

    const name = customName?.trim() || path.basename(normalizedPath) || normalizedPath;
    const project: ProjectRecord = {
      id: createProjectId(normalizedPath),
      name,
      path: normalizedPath,
      addedAt: new Date().toISOString(),
    };

    state.projects.push(project);
    state.activeProjectId = project.id;
    await this.write(state);
    return { state, project };
  }

  async selectProject(projectId: string): Promise<PersistedState> {
    const state = await this.read();
    if (!state.projects.some((p) => p.id === projectId)) {
      throw new Error(`Project not found: ${projectId}`);
    }
    state.activeProjectId = projectId;
    await this.write(state);
    return state;
  }

  async removeProject(projectId: string): Promise<PersistedState> {
    const state = await this.read();
    const index = state.projects.findIndex((p) => p.id === projectId);
    if (index === -1) {
      throw new Error(`Project not found: ${projectId}`);
    }
    state.projects.splice(index, 1);
    if (state.activeProjectId === projectId) {
      state.activeProjectId = state.projects[0]?.id ?? null;
    }
    await this.write(state);
    return state;
  }

  async savePreset(input: {
    id?: string;
    name: string;
    description?: string;
    plugins: string[];
    skills?: string[];
  }): Promise<{ state: PersistedState; preset: PresetRecord }> {
    const name = input.name.trim();
    if (!name) {
      throw new Error("Preset name cannot be empty.");
    }

    const state = await this.read();
    const now = new Date().toISOString();
    const plugins = Array.from(new Set(input.plugins.map((p) => p.trim()).filter(Boolean))).sort();
    const description = input.description?.trim() ? input.description.trim() : null;

    if (input.id) {
      const existing = state.presets.find((p) => p.id === input.id);
      if (!existing) {
        throw new Error(`Preset not found: ${input.id}`);
      }
      existing.name = name;
      existing.description = description;
      existing.plugins = plugins;
      if (input.skills !== undefined) {
        existing.skills = Array.from(
          new Set(input.skills.map((s) => s.trim()).filter(Boolean))
        ).sort();
      }
      existing.updatedAt = now;
      await this.write(state);
      return { state, preset: existing };
    }

    const skills = input.skills
      ? Array.from(new Set(input.skills.map((s) => s.trim()).filter(Boolean))).sort()
      : [];

    const preset: PresetRecord = {
      id: createPresetId(name),
      name,
      description,
      plugins,
      skills,
      createdAt: now,
      updatedAt: now,
    };
    state.presets.push(preset);
    await this.write(state);
    return { state, preset };
  }

  async deletePreset(presetId: string): Promise<PersistedState> {
    const state = await this.read();
    const index = state.presets.findIndex((p) => p.id === presetId);
    if (index === -1) {
      throw new Error(`Preset not found: ${presetId}`);
    }
    state.presets.splice(index, 1);
    await this.write(state);
    return state;
  }

  async addCustomLibraryDir(
    inputPath: string,
    defaultLibraryDir: string
  ): Promise<{ state: PersistedState; path: string }> {
    const normalizedPath = normalizeAbsolutePath(inputPath);
    const normalizedDefault = normalizeAbsolutePath(defaultLibraryDir);
    if (normalizedPath === normalizedDefault) {
      throw new Error(`"${normalizedPath}" is already the default shelf library folder.`);
    }
    if (!(await isDirectory(normalizedPath))) {
      throw new Error(`Library folder does not exist or is not a directory: ${normalizedPath}`);
    }
    const [hasPluginsDir, hasSkillsDir] = await Promise.all([
      isDirectory(path.join(normalizedPath, "plugins")),
      isDirectory(path.join(normalizedPath, "skills")),
    ]);
    if (!hasPluginsDir && !hasSkillsDir) {
      throw new Error(
        "Library folder must contain a 'plugins' or 'skills' subdirectory (or both)."
      );
    }

    const state = await this.read();
    if (!state.customLibraryDirs.includes(normalizedPath)) {
      state.customLibraryDirs.push(normalizedPath);
      await this.write(state);
    }
    return { state, path: normalizedPath };
  }

  async removeCustomLibraryDir(inputPath: string): Promise<PersistedState> {
    const normalizedPath = normalizeAbsolutePath(inputPath);
    const state = await this.read();
    const index = state.customLibraryDirs.indexOf(normalizedPath);
    if (index === -1) {
      throw new Error(`Custom library folder not found: ${normalizedPath}`);
    }
    state.customLibraryDirs.splice(index, 1);
    await this.write(state);
    return state;
  }
}
