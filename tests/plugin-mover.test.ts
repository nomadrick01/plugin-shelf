import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ShelfConfig } from "../src/server/config.js";
import { importPlugin, movePlugin, removeFromShelf } from "../src/server/plugin-mover.js";

async function writeSamplePlugin(dir: string, name: string) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, "plugin.json"),
    JSON.stringify({ name, displayName: name, version: "1.0.0" })
  );
}

describe("plugin-mover", () => {
  let tmpRoot: string;
  let config: ShelfConfig;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ps-move-"));
    const dataDir = path.join(tmpRoot, "data");
    const libraryDir = path.join(dataDir, "library");
    const globalPluginsDir = path.join(tmpRoot, "global");
    const globalSkillsDir = path.join(tmpRoot, "global-skills");
    const pluginRoot = path.join(tmpRoot, "self-plugin-shelf");
    await Promise.all([
      fs.mkdir(libraryDir, { recursive: true }),
      fs.mkdir(globalPluginsDir, { recursive: true }),
      fs.mkdir(globalSkillsDir, { recursive: true }),
      fs.mkdir(pluginRoot, { recursive: true }),
    ]);
    config = {
      pluginRoot,
      dataDir,
      libraryDir,
      globalPluginsDir,
      globalSkillsDir,
      htmlPath: path.join(pluginRoot, "dist", "ui", "index.html"),
      stateFilePath: path.join(dataDir, "state.json"),
    };
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it("moves a plugin between global and shelf", async () => {
    await writeSamplePlugin(path.join(config.globalPluginsDir, "demo"), "demo");

    await movePlugin(config, "demo", "to_shelf");
    await expect(fs.lstat(path.join(config.globalPluginsDir, "demo"))).rejects.toThrow();
    expect((await fs.lstat(path.join(config.libraryDir, "plugins", "demo"))).isDirectory()).toBe(true);

    await movePlugin(config, "demo", "to_global");
    await expect(fs.lstat(path.join(config.libraryDir, "plugins", "demo"))).rejects.toThrow();
    expect((await fs.lstat(path.join(config.globalPluginsDir, "demo"))).isDirectory()).toBe(true);
  });

  it("rejects move on conflict (including broken symlink)", async () => {
    await writeSamplePlugin(path.join(config.globalPluginsDir, "dup"), "dup");
    await fs.mkdir(path.join(config.libraryDir, "plugins"), { recursive: true });
    await fs.symlink("/nonexistent/target", path.join(config.libraryDir, "plugins", "dup"));

    await expect(movePlugin(config, "dup", "to_shelf")).rejects.toThrow(/Conflict/i);
  });

  it("refuses to move or remove plugin-shelf (by name or realpath)", async () => {
    await writeSamplePlugin(path.join(config.globalPluginsDir, "plugin-shelf"), "plugin-shelf");
    await expect(movePlugin(config, "plugin-shelf", "to_shelf")).rejects.toThrow(/protected/i);

    await fs.mkdir(path.join(config.libraryDir, "plugins"), { recursive: true });
    await fs.symlink(config.pluginRoot, path.join(config.libraryDir, "plugins", "custom-alias"));
    await expect(removeFromShelf(config, "custom-alias")).rejects.toThrow(/protected/i);
  });

  it("imports via symlink and removes symlink without deleting target repo", async () => {
    const repoDir = path.join(tmpRoot, "my-repo-plugin");
    await writeSamplePlugin(repoDir, "repo-plugin");

    const imported = await importPlugin(config, repoDir, "symlink");
    expect(imported.id).toBe("repo-plugin");
    expect((await fs.lstat(imported.path)).isSymbolicLink()).toBe(true);

    await removeFromShelf(config, "repo-plugin");
    await expect(fs.lstat(imported.path)).rejects.toThrow();
    // Original repo must remain intact
    expect((await fs.stat(path.join(repoDir, "plugin.json"))).isFile()).toBe(true);
  });

  it("imports via copy and requires confirmDeleteDirectory to delete", async () => {
    const srcDir = path.join(tmpRoot, "copy-src");
    await writeSamplePlugin(srcDir, "copied-plugin");

    const imported = await importPlugin(config, srcDir, "copy");
    expect((await fs.lstat(imported.path)).isDirectory()).toBe(true);

    await expect(removeFromShelf(config, "copied-plugin", false)).rejects.toThrow(
      /confirmDeleteDirectory/i
    );
    await removeFromShelf(config, "copied-plugin", true);
    await expect(fs.lstat(imported.path)).rejects.toThrow();
    expect((await fs.stat(path.join(srcDir, "plugin.json"))).isFile()).toBe(true);
  });
});
