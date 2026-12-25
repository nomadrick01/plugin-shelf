import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handlePreInvocation, isUsefulWorkspaceDir } from "../src/server/hook-pre-invocation.js";
import { StateStore } from "../src/server/state-store.js";

describe("hook-pre-invocation", () => {
  let tmpRoot: string;
  let pluginRoot: string;
  let dataDir: string;
  let workspaceDir: string;
  let artifactDir: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ps-hook-"));
    pluginRoot = path.join(tmpRoot, "plugin-shelf");
    dataDir = path.join(tmpRoot, "data");
    workspaceDir = path.join(tmpRoot, "my-project");
    artifactDir = path.join(tmpRoot, "artifacts");
    await Promise.all([
      fs.mkdir(pluginRoot, { recursive: true }),
      fs.mkdir(dataDir, { recursive: true }),
      fs.mkdir(workspaceDir, { recursive: true }),
      fs.mkdir(artifactDir, { recursive: true }),
    ]);
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it("ignores follow-up model calls when invocationNum > 0", async () => {
    const out = await handlePreInvocation(
      {
        conversationId: "conv-1",
        workspacePaths: [workspaceDir],
        artifactDirectoryPath: artifactDir,
        invocationNum: 1,
      },
      { pluginRoot, dataDir, ignoredRoots: [] }
    );
    expect(out).toEqual({});
  });

  it("skips projectless conversations with empty workspacePaths even when cwd is set", async () => {
    const out = await handlePreInvocation(
      {
        conversationId: "conv-no-ws",
        workspacePaths: [],
        cwd: workspaceDir,
        artifactDirectoryPath: artifactDir,
        invocationNum: 0,
      },
      { pluginRoot, dataDir, ignoredRoots: [] }
    );
    expect(out).toEqual({});

    const store = new StateStore(path.join(dataDir, "state.json"));
    const state = await store.read();
    expect(state.projects).toHaveLength(0);
  });

  it("ignores internal .gemini and temp directories by default", async () => {
    expect(isUsefulWorkspaceDir(path.join(os.homedir(), ".gemini", "antigravity", "scratch"), pluginRoot)).toBe(false);
    expect(isUsefulWorkspaceDir(path.join(os.tmpdir(), "ephemeral-proj"), pluginRoot)).toBe(false);
    expect(isUsefulWorkspaceDir("/tmp/ephemeral-proj", pluginRoot)).toBe(false);

    const out = await handlePreInvocation(
      {
        conversationId: "conv-tmp",
        workspacePaths: [workspaceDir],
        artifactDirectoryPath: artifactDir,
        invocationNum: 0,
      },
      { pluginRoot, dataDir }
    );
    expect(out).toEqual({});
  });

  it("auto-registers project and prompts once per conversation when uninitialized", async () => {
    const first = await handlePreInvocation(
      {
        conversationId: "conv-1",
        workspacePaths: [workspaceDir],
        artifactDirectoryPath: artifactDir,
        invocationNum: 0,
      },
      { pluginRoot, dataDir, ignoredRoots: [] }
    );

    expect(first.injectSteps).toHaveLength(1);
    const msg = first.injectSteps?.[0].systemMessage.systemMessage ?? "";
    expect(msg).toContain("open_plugin_shelf");
    expect(msg).toContain("ask_question");
    expect(msg).toContain(workspaceDir);

    const store = new StateStore(path.join(dataDir, "state.json"));
    const state = await store.read();
    expect(state.projects).toHaveLength(1);
    expect(state.projects[0].path).toBe(workspaceDir);
    expect(state.activeProjectId).toBe(state.projects[0].id);

    // Second turn in same conversation is debounced
    const second = await handlePreInvocation(
      {
        conversationId: "conv-1",
        workspacePaths: [workspaceDir],
        artifactDirectoryPath: artifactDir,
        invocationNum: 0,
      },
      { pluginRoot, dataDir, ignoredRoots: [] }
    );
    expect(second).toEqual({});
  });

  it("does not prompt when .agents/plugins.json exists", async () => {
    const agentsDir = path.join(workspaceDir, ".agents");
    await fs.mkdir(agentsDir, { recursive: true });
    await fs.writeFile(path.join(agentsDir, "plugins.json"), '{"entries":[]}\n');

    const out = await handlePreInvocation(
      {
        conversationId: "conv-2",
        workspacePaths: [workspaceDir],
        artifactDirectoryPath: artifactDir,
        invocationNum: 0,
      },
      { pluginRoot, dataDir, ignoredRoots: [] }
    );
    expect(out).toEqual({});
  });

  it("does not prompt when .agents/skills.json exists", async () => {
    const agentsDir = path.join(workspaceDir, ".agents");
    await fs.mkdir(agentsDir, { recursive: true });
    await fs.writeFile(path.join(agentsDir, "skills.json"), '{"entries":[]}\n');

    const out = await handlePreInvocation(
      {
        conversationId: "conv-3",
        workspacePaths: [workspaceDir],
        artifactDirectoryPath: artifactDir,
        invocationNum: 0,
      },
      { pluginRoot, dataDir, ignoredRoots: [] }
    );
    expect(out).toEqual({});
  });
});
