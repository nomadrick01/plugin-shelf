import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getGitExcludePath,
  getPluginsConfigPath,
  getSkillsConfigPath,
  isGitExcluded,
  readProjectStatus,
  setGitExclude,
  toggleProjectPlugin,
  toggleProjectSkill,
  writeProjectPlugins,
  writeProjectSkills,
} from "../src/server/project-config.js";

describe("project-config", () => {
  let tmpRoot: string;
  let projectDir: string;
  let libraryDir: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ps-proj-"));
    projectDir = path.join(tmpRoot, "my-app");
    libraryDir = path.join(tmpRoot, "library");
    await fs.mkdir(projectDir, { recursive: true });
    await fs.mkdir(libraryDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it("reports empty status when .agents/plugins.json is missing", async () => {
    const status = await readProjectStatus("p1", projectDir, libraryDir);
    expect(status).toMatchObject({
      projectId: "p1",
      existsOnDisk: true,
      enabledPlugins: [],
      configExists: false,
      configParseError: null,
      hasOtherEntries: false,
      isGitRepo: false,
      gitExcluded: false,
    });
  });

  it("writes sorted deduplicated plugins and deletes file when cleared and empty", async () => {
    await writeProjectPlugins(projectDir, libraryDir, ["zeta", "alpha", "zeta"]);
    const configPath = getPluginsConfigPath(projectDir);
    const written = JSON.parse(await fs.readFile(configPath, "utf8"));
    expect(written.entries).toHaveLength(1);
    expect(written.entries[0].include_only).toEqual(["alpha", "zeta"]);

    const status = await readProjectStatus("p1", projectDir, libraryDir);
    expect(status.configExists).toBe(true);
    expect(status.enabledPlugins).toEqual(["alpha", "zeta"]);
    expect(status.hasOtherEntries).toBe(false);

    await writeProjectPlugins(projectDir, libraryDir, []);
    await expect(fs.stat(configPath)).rejects.toThrow();
  });

  it("preserves unrelated entries, inherits, and custom keys", async () => {
    const configPath = getPluginsConfigPath(projectDir);
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(
      configPath,
      JSON.stringify(
        {
          inherits: ["/some/shared/plugins.json"],
          customFlag: true,
          entries: [
            { path: "/other/plugins", include_only: ["keep-me"] },
          ],
        },
        null,
        2
      )
    );

    await toggleProjectPlugin(projectDir, libraryDir, "beta", true);
    await toggleProjectPlugin(projectDir, libraryDir, "alpha", true);

    const status = await readProjectStatus("p1", projectDir, libraryDir);
    expect(status.enabledPlugins).toEqual(["alpha", "beta"]);
    expect(status.hasOtherEntries).toBe(true);

    const afterAdd = JSON.parse(await fs.readFile(configPath, "utf8"));
    expect(afterAdd.inherits).toEqual(["/some/shared/plugins.json"]);
    expect(afterAdd.customFlag).toBe(true);
    expect(afterAdd.entries).toHaveLength(2);
    expect(afterAdd.entries[0]).toEqual({ path: "/other/plugins", include_only: ["keep-me"] });
    expect(afterAdd.entries[1].include_only).toEqual(["alpha", "beta"]);

    // Removing shelf plugins should NOT delete the file because other entries/inherits remain
    await writeProjectPlugins(projectDir, libraryDir, []);
    const afterClear = JSON.parse(await fs.readFile(configPath, "utf8"));
    expect(afterClear.inherits).toEqual(["/some/shared/plugins.json"]);
    expect(afterClear.customFlag).toBe(true);
    expect(afterClear.entries).toEqual([{ path: "/other/plugins", include_only: ["keep-me"] }]);
  });

  it("blocks writes when .agents/plugins.json is malformed", async () => {
    const configPath = getPluginsConfigPath(projectDir);
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, "{ not valid json");

    const status = await readProjectStatus("p1", projectDir, libraryDir);
    expect(status.configParseError).toBeTruthy();

    await expect(writeProjectPlugins(projectDir, libraryDir, ["alpha"])).rejects.toThrow(
      /malformed/i
    );
  });

  it("toggles both .agents/plugins.json and .agents/skills.json in .git/info/exclude without duplicating", async () => {
    await fs.mkdir(path.join(projectDir, ".git", "info"), { recursive: true });
    const excludePath = getGitExcludePath(projectDir);
    await fs.writeFile(excludePath, "# local excludes\n*.tmp\n");

    expect(await isGitExcluded(projectDir)).toEqual({ isGitRepo: true, gitExcluded: false });

    await setGitExclude(projectDir, true);
    await setGitExclude(projectDir, true);
    let content = await fs.readFile(excludePath, "utf8");
    expect(content.match(/\.agents\/plugins\.json/g)).toHaveLength(1);
    expect(content.match(/\.agents\/skills\.json/g)).toHaveLength(1);
    expect(await isGitExcluded(projectDir)).toEqual({ isGitRepo: true, gitExcluded: true });

    await setGitExclude(projectDir, false);
    content = await fs.readFile(excludePath, "utf8");
    expect(content).toBe("# local excludes\n*.tmp\n");
    expect(await isGitExcluded(projectDir)).toEqual({ isGitRepo: true, gitExcluded: false });
  });

  it("manages .agents/skills.json with preservation and multi-library grouping", async () => {
    const defaultSkillsDir = path.join(libraryDir, "skills");
    const customSkillsDir = path.join(tmpRoot, "custom-library", "skills");
    await Promise.all([
      fs.mkdir(defaultSkillsDir, { recursive: true }),
      fs.mkdir(customSkillsDir, { recursive: true }),
    ]);

    const skillsConfigPath = getSkillsConfigPath(projectDir);
    await fs.mkdir(path.dirname(skillsConfigPath), { recursive: true });
    await fs.writeFile(
      skillsConfigPath,
      JSON.stringify({
        inherits: ["/shared/skills.json"],
        entries: [{ path: "/other/skills", include_only: ["keep-skill"] }],
      })
    );

    const skillDirMap = new Map<string, string>([
      ["default-skill", defaultSkillsDir],
      ["custom-skill", customSkillsDir],
    ]);

    await writeProjectSkills(
      projectDir,
      [defaultSkillsDir, customSkillsDir],
      ["default-skill", "custom-skill"],
      skillDirMap
    );

    const status = await readProjectStatus(
      "p1",
      projectDir,
      [path.join(libraryDir, "plugins")],
      [],
      undefined,
      {
        skillDirs: [defaultSkillsDir, customSkillsDir],
        installedShelfSkillIds: ["default-skill", "custom-skill"],
        skillDirMap,
      }
    );
    expect(status.enabledSkills).toEqual(["custom-skill", "default-skill"]);
    expect(status.skillsConfigExists).toBe(true);
    expect(status.hasOtherSkillEntries).toBe(true);

    await toggleProjectSkill(
      projectDir,
      [defaultSkillsDir, customSkillsDir],
      "custom-skill",
      false,
      ["default-skill", "custom-skill"],
      skillDirMap
    );

    const written = JSON.parse(await fs.readFile(skillsConfigPath, "utf8"));
    expect(written.inherits).toEqual(["/shared/skills.json"]);
    expect(written.entries).toHaveLength(2);
    expect(written.entries[0]).toEqual({ path: "/other/skills", include_only: ["keep-skill"] });
    expect(written.entries[1].include_only).toEqual(["default-skill"]);
  });

  it("rejects path traversal plugin IDs", async () => {
    await expect(writeProjectPlugins(projectDir, libraryDir, ["../evil"])).rejects.toThrow(
      /Invalid plugin ID/i
    );
  });

  it("groups plugins across default and custom library folders while preserving unrelated entries", async () => {
    const customLibDir = path.join(tmpRoot, "custom-library");
    await fs.mkdir(customLibDir, { recursive: true });
    const configPath = getPluginsConfigPath(projectDir);
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(
      configPath,
      JSON.stringify({
        entries: [{ path: "/unrelated/plugins", include_only: ["keep-me"] }],
      })
    );

    const map = new Map<string, string>([
      ["default-plugin", libraryDir],
      ["custom-plugin", customLibDir],
    ]);

    await writeProjectPlugins(
      projectDir,
      [libraryDir, customLibDir],
      ["default-plugin", "custom-plugin"],
      map
    );

    const written = JSON.parse(await fs.readFile(configPath, "utf8"));
    expect(written.entries).toHaveLength(3);
    expect(written.entries[0]).toEqual({ path: "/unrelated/plugins", include_only: ["keep-me"] });

    const status = await readProjectStatus(
      "p1",
      projectDir,
      [libraryDir, customLibDir],
      ["default-plugin", "custom-plugin"],
      map
    );
    expect(status.enabledPlugins).toEqual(["custom-plugin", "default-plugin"]);
    expect(status.hasOtherEntries).toBe(true);

    // Turning off custom-plugin removes only the customLibDir entry
    await toggleProjectPlugin(
      projectDir,
      [libraryDir, customLibDir],
      "custom-plugin",
      false,
      ["default-plugin", "custom-plugin"],
      map
    );
    const afterToggle = JSON.parse(await fs.readFile(configPath, "utf8"));
    expect(afterToggle.entries).toHaveLength(2);
    const statusAfter = await readProjectStatus(
      "p1",
      projectDir,
      [libraryDir, customLibDir],
      ["default-plugin", "custom-plugin"],
      map
    );
    expect(statusAfter.enabledPlugins).toEqual(["default-plugin"]);
    expect(statusAfter.hasOtherEntries).toBe(true);
  });
});
