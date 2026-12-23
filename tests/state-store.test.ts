import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StateStore } from "../src/server/state-store.js";

describe("state-store", () => {
  let tmpRoot: string;
  let stateFile: string;
  let projA: string;
  let projB: string;
  let store: StateStore;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ps-state-"));
    stateFile = path.join(tmpRoot, "data", "state.json");
    projA = path.join(tmpRoot, "proj-a");
    projB = path.join(tmpRoot, "proj-b");
    await fs.mkdir(projA, { recursive: true });
    await fs.mkdir(projB, { recursive: true });
    store = new StateStore(stateFile);
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it("initializes cleanly when state.json does not exist", async () => {
    const state = await store.read();
    expect(state).toEqual({
      version: 1,
      activeProjectId: null,
      projects: [],
      presets: [],
      customLibraryDirs: [],
    });
  });

  it("adds, selects, and removes projects atomically", async () => {
    const { project: a } = await store.addProject(projA);
    const { project: b } = await store.addProject(projB, "Project B");
    let state = await store.read();
    expect(state.projects).toHaveLength(2);
    expect(state.activeProjectId).toBe(b.id);

    state = await store.selectProject(a.id);
    expect(state.activeProjectId).toBe(a.id);

    state = await store.removeProject(a.id);
    expect(state.projects).toHaveLength(1);
    expect(state.activeProjectId).toBe(b.id);
  });

  it("creates, updates, and deletes presets with deduplicated plugins and skills", async () => {
    const { preset } = await store.savePreset({
      name: "Dev",
      description: "Core dev tools",
      plugins: ["b", "a", "b"],
      skills: ["z-skill", "a-skill", "z-skill"],
    });
    expect(preset.plugins).toEqual(["a", "b"]);
    expect(preset.skills).toEqual(["a-skill", "z-skill"]);

    const { preset: updated } = await store.savePreset({
      id: preset.id,
      name: "Dev Plus",
      plugins: ["c", "a"],
      skills: ["m-skill"],
    });
    expect(updated.id).toBe(preset.id);
    expect(updated.name).toBe("Dev Plus");
    expect(updated.plugins).toEqual(["a", "c"]);
    expect(updated.skills).toEqual(["m-skill"]);
    expect(updated.description).toBeNull();

    const afterDelete = await store.deletePreset(preset.id);
    expect(afterDelete.presets).toHaveLength(0);
  });

  it("defaults missing preset skills to [] for legacy state.json compatibility", async () => {
    await fs.mkdir(path.dirname(stateFile), { recursive: true });
    await fs.writeFile(
      stateFile,
      JSON.stringify({
        version: 1,
        activeProjectId: null,
        projects: [],
        presets: [
          {
            id: "preset_old",
            name: "Legacy",
            description: null,
            plugins: ["foo"],
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        customLibraryDirs: [],
      })
    );

    const state = await store.read();
    expect(state.presets[0].skills).toEqual([]);
  });

  it("validates custom library folders require plugins/ or skills/ and rejects default folder", async () => {
    const defaultLib = path.join(tmpRoot, "default-lib");
    const emptyLib = path.join(tmpRoot, "empty-lib");
    const pluginsOnlyLib = path.join(tmpRoot, "plugins-only-lib");
    const skillsOnlyLib = path.join(tmpRoot, "skills-only-lib");
    await Promise.all([
      fs.mkdir(defaultLib, { recursive: true }),
      fs.mkdir(emptyLib, { recursive: true }),
      fs.mkdir(path.join(pluginsOnlyLib, "plugins"), { recursive: true }),
      fs.mkdir(path.join(skillsOnlyLib, "skills"), { recursive: true }),
    ]);

    await expect(store.addCustomLibraryDir(defaultLib, defaultLib)).rejects.toThrow(
      /already the default/i
    );

    await expect(store.addCustomLibraryDir(emptyLib, defaultLib)).rejects.toThrow(
      "Library folder must contain a 'plugins' or 'skills' subdirectory (or both)."
    );

    const addedPlugins = await store.addCustomLibraryDir(pluginsOnlyLib, defaultLib);
    expect(addedPlugins.state.customLibraryDirs).toEqual([pluginsOnlyLib]);

    const addedSkills = await store.addCustomLibraryDir(skillsOnlyLib, defaultLib);
    expect(addedSkills.state.customLibraryDirs).toEqual([pluginsOnlyLib, skillsOnlyLib]);

    // Adding again is idempotent
    const addedAgain = await store.addCustomLibraryDir(pluginsOnlyLib, defaultLib);
    expect(addedAgain.state.customLibraryDirs).toEqual([pluginsOnlyLib, skillsOnlyLib]);

    const afterRemove = await store.removeCustomLibraryDir(pluginsOnlyLib);
    expect(afterRemove.customLibraryDirs).toEqual([skillsOnlyLib]);
  });
});
