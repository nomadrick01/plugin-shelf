import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ShelfConfig } from "../src/server/config.js";
import {
  migrateLegacyDefaultLibrary,
  scanAllShelfLibraries,
} from "../src/server/plugin-scanner.js";
import {
  inspectSkill,
  moveSkill,
  removeSkillFromShelf,
} from "../src/server/skill-utils.js";

async function writeSamplePlugin(dir: string, name: string) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, "plugin.json"),
    JSON.stringify({ name, displayName: name, version: "1.0.0" })
  );
}

async function writeSampleSkill(dir: string, name: string, description: string) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: "${description}"\n---\n\n# ${name}\n`
  );
  await fs.writeFile(path.join(dir, "helper.txt"), "hello");
}

describe("skills and dual-library migration", () => {
  let tmpRoot: string;
  let config: ShelfConfig;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ps-skills-"));
    const dataDir = path.join(tmpRoot, "data");
    const libraryDir = path.join(dataDir, "library");
    const globalPluginsDir = path.join(tmpRoot, "global-plugins");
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

  it("migrates legacy flat plugins into defaultLibrary/plugins and skips conflicts", async () => {
    await writeSamplePlugin(path.join(config.libraryDir, "legacy-a"), "legacy-a");
    await writeSamplePlugin(path.join(config.libraryDir, "conflict"), "conflict");
    await writeSamplePlugin(path.join(config.libraryDir, "plugins", "conflict"), "conflict-new");
    await fs.mkdir(path.join(config.libraryDir, "skills"), { recursive: true });
    await fs.mkdir(path.join(config.libraryDir, ".hidden"), { recursive: true });

    const migrated = await migrateLegacyDefaultLibrary(config.libraryDir);
    expect(migrated).toEqual(["legacy-a"]);

    // legacy-a moved into plugins/
    await expect(fs.lstat(path.join(config.libraryDir, "legacy-a"))).rejects.toThrow();
    expect((await fs.lstat(path.join(config.libraryDir, "plugins", "legacy-a"))).isDirectory()).toBe(true);

    // conflict skipped safely (both remain)
    expect((await fs.lstat(path.join(config.libraryDir, "conflict"))).isDirectory()).toBe(true);
    expect((await fs.lstat(path.join(config.libraryDir, "plugins", "conflict"))).isDirectory()).toBe(true);

    // Idempotent second run
    expect(await migrateLegacyDefaultLibrary(config.libraryDir)).toEqual([]);
  });

  it("scans plugins and skills across default and custom libraries with deduplication", async () => {
    const customLib = path.join(tmpRoot, "custom-lib");
    await writeSamplePlugin(path.join(config.libraryDir, "plugins", "shared-p"), "shared-p");
    await writeSamplePlugin(path.join(customLib, "plugins", "shared-p"), "shared-p-dup");
    await writeSamplePlugin(path.join(customLib, "plugins", "custom-p"), "custom-p");

    await writeSampleSkill(path.join(config.libraryDir, "skills", "shared-s"), "Shared Skill", "Default");
    await writeSampleSkill(path.join(customLib, "skills", "shared-s"), "Dup Skill", "Custom");
    await writeSampleSkill(path.join(customLib, "skills", "custom-s"), "Custom Skill", "From custom");

    const scan = await scanAllShelfLibraries(config.libraryDir, [customLib], config.pluginRoot);

    expect(scan.defaultHasPluginsDir).toBe(true);
    expect(scan.defaultHasSkillsDir).toBe(true);
    expect(scan.plugins.map((p) => p.id).sort()).toEqual(["custom-p", "shared-p"]);
    expect(scan.skills.map((s) => s.id).sort()).toEqual(["custom-s", "shared-s"]);
    expect(scan.pluginLibraryMap.get("shared-p")).toBe(config.libraryDir);
    expect(scan.pluginLibraryMap.get("custom-p")).toBe(customLib);
    expect(scan.skillLibraryMap.get("shared-s")).toBe(config.libraryDir);
    expect(scan.skillLibraryMap.get("custom-s")).toBe(customLib);
    expect(scan.customLibraryInfos).toHaveLength(1);
    expect(scan.customLibraryInfos[0]).toMatchObject({
      path: customLib,
      exists: true,
      hasPluginsDir: true,
      hasSkillsDir: true,
      pluginCount: 2,
      skillCount: 2,
    });
  });

  it("inspects, moves, and removes skills safely", async () => {
    const skillDir = path.join(config.globalSkillsDir, "my-skill");
    await writeSampleSkill(skillDir, "My Skill", "Helps with testing");

    const inspection = await inspectSkill("my-skill", "global", config.globalSkillsDir);
    expect(inspection.skill.displayName).toBe("My Skill");
    expect(inspection.skill.description).toBe("Helps with testing");
    expect(inspection.skill.skillValid).toBe(true);
    expect(inspection.files).toEqual(["helper.txt", "SKILL.md"]);

    await moveSkill(config, "my-skill", "to_shelf");
    await expect(fs.lstat(skillDir)).rejects.toThrow();
    const shelfSkillPath = path.join(config.libraryDir, "skills", "my-skill");
    expect((await fs.lstat(shelfSkillPath)).isDirectory()).toBe(true);

    // Move back to global
    await moveSkill(config, "my-skill", "to_global");
    await expect(fs.lstat(shelfSkillPath)).rejects.toThrow();
    expect((await fs.lstat(skillDir)).isDirectory()).toBe(true);

    // Symlink-safe removal
    await fs.mkdir(path.dirname(shelfSkillPath), { recursive: true });
    await fs.symlink(skillDir, shelfSkillPath, "dir");
    await removeSkillFromShelf(config, "my-skill");
    await expect(fs.lstat(shelfSkillPath)).rejects.toThrow();
    expect((await fs.stat(path.join(skillDir, "SKILL.md"))).isFile()).toBe(true);
  });
});
