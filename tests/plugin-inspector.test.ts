import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { inspectPlugin } from "../src/server/plugin-inspector.js";

describe("plugin-inspector", () => {
  let tmpRoot: string;
  let libraryDir: string;
  let pluginDir: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ps-insp-"));
    libraryDir = path.join(tmpRoot, "library");
    pluginDir = path.join(libraryDir, "sample-plugin");
    await fs.mkdir(pluginDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it("inspects manifest, skills, agents, rules, hooks, and redacts MCP env secrets", async () => {
    await fs.writeFile(
      path.join(pluginDir, "plugin.json"),
      JSON.stringify({
        name: "sample-plugin",
        displayName: "Sample Plugin",
        version: "1.2.3",
        description: "A test plugin",
      })
    );

    const skillDir = path.join(pluginDir, "skills", "lint-helper");
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, "SKILL.md"),
      "---\nname: lint-helper\ndescription: Helps with linting\n---\nBody\n"
    );

    const agentsDir = path.join(pluginDir, "agents");
    await fs.mkdir(agentsDir, { recursive: true });
    await fs.writeFile(
      path.join(agentsDir, "reviewer.md"),
      "---\nname: reviewer\ndescription: Reviews code\n---\nPrompt\n"
    );

    const rulesDir = path.join(pluginDir, "rules");
    await fs.mkdir(rulesDir, { recursive: true });
    await fs.writeFile(path.join(rulesDir, "style.md"), "# Style rules\n");

    const hooksDir = path.join(pluginDir, "hooks");
    await fs.mkdir(hooksDir, { recursive: true });
    await fs.writeFile(
      path.join(hooksDir, "hooks.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [{ command: "echo hi" }, { command: "echo bye" }],
          PostToolUse: [{ command: "echo done" }],
        },
      })
    );

    await fs.writeFile(
      path.join(pluginDir, "mcp_config.json"),
      JSON.stringify({
        mcpServers: {
          localTool: {
            command: "node",
            args: ["server.js"],
            env: {
              API_SECRET: "super-secret-value-12345",
              TOKEN_KEY: "another-secret-67890",
            },
          },
          remoteTool: {
            url: "https://user:pass@example.com/mcp?apiKey=secret-in-query",
            headers: {
              Authorization: "Bearer super-secret-bearer",
            },
          },
        },
      })
    );

    const inspection = await inspectPlugin(
      "sample-plugin",
      "shelf",
      libraryDir,
      path.join(tmpRoot, "plugin-shelf")
    );

    expect(inspection.plugin.displayName).toBe("Sample Plugin");
    expect(inspection.plugin.version).toBe("1.2.3");
    expect(inspection.plugin.counts).toEqual({
      skills: 1,
      agents: 1,
      rules: 1,
      hooks: 3,
      mcpServers: 2,
    });

    expect(inspection.skills[0]).toMatchObject({
      name: "lint-helper",
      description: "Helps with linting",
    });
    expect(inspection.agents[0]).toMatchObject({
      name: "reviewer",
      description: "Reviews code",
    });
    expect(inspection.rules[0].name).toBe("style");
    expect(inspection.hooks).toEqual([
      { event: "PostToolUse", count: 1 },
      { event: "PreToolUse", count: 2 },
    ]);

    const serialized = JSON.stringify(inspection);
    expect(serialized).not.toContain("super-secret-value-12345");
    expect(serialized).not.toContain("another-secret-67890");
    expect(serialized).not.toContain("super-secret-bearer");
    expect(serialized).not.toContain("secret-in-query");
    expect(serialized).not.toContain("user:pass");

    const localServer = inspection.mcpServers.find((s) => s.name === "localTool");
    expect(localServer).toMatchObject({
      name: "localTool",
      transport: "stdio",
      commandOrUrl: "node server.js",
      envKeys: ["API_SECRET", "TOKEN_KEY"],
    });
  });

  it("reports broken symlink gracefully", async () => {
    await fs.symlink("/does/not/exist/anywhere", path.join(libraryDir, "broken"));
    const inspection = await inspectPlugin(
      "broken",
      "shelf",
      libraryDir,
      path.join(tmpRoot, "plugin-shelf")
    );
    expect(inspection.plugin.isSymlink).toBe(true);
    expect(inspection.plugin.isBrokenSymlink).toBe(true);
    expect(inspection.plugin.manifestValid).toBe(false);
  });
});
