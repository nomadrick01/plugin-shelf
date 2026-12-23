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

  it("creates, updates, and deletes presets with deduplicated plugins", async () => {
    const { preset } = await store.savePreset({
      name: "Dev",
      description: "Core dev tools",
      plugins: ["b", "a", "b"],
    });
    expect(preset.plugins).toEqual(["a", "b"]);

    const { preset: updated } = await store.savePreset({
      id: preset.id,
      name: "Dev Plus",
      plugins: ["c", "a"],
    });
    expect(updated.id).toBe(preset.id);
    expect(updated.name).toBe("Dev Plus");
    expect(updated.plugins).toEqual(["a", "c"]);
    expect(updated.description).toBeNull();

    const afterDelete = await store.deletePreset(preset.id);
    expect(afterDelete.presets).toHaveLength(0);
  });

  it("adds and removes custom library folders while rejecting the default folder", async () => {
    const defaultLib = path.join(tmpRoot, "default-lib");
    const customLib = path.join(tmpRoot, "custom-lib");
    await fs.mkdir(defaultLib, { recursive: true });
    await fs.mkdir(customLib, { recursive: true });

    await expect(store.addCustomLibraryDir(defaultLib, defaultLib)).rejects.toThrow(
      /already the default/i
    );

    const added = await store.addCustomLibraryDir(customLib, defaultLib);
    expect(added.state.customLibraryDirs).toEqual([customLib]);

    // Adding again is idempotent
    const addedAgain = await store.addCustomLibraryDir(customLib, defaultLib);
    expect(addedAgain.state.customLibraryDirs).toEqual([customLib]);

    const afterRemove = await store.removeCustomLibraryDir(customLib);
    expect(afterRemove.customLibraryDirs).toEqual([]);
  });
});
