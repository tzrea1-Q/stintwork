// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import {
  antigravityProfile,
  claudeProfile,
  codexProfile,
  grokProfile,
} from "../../agents/src/profiles.js";
import {
  agentUnavailable,
  createMemoryRepoFiles,
  indexProject,
  permissionLevels,
  permissionPaths,
  permissionPolicy,
  projectPermissionLevel,
  updateProjectPermissionLevel,
} from "./index.js";

test("agent availability exposes known status messages and preserves unknown diagnostics", () => {
  expect(
    agentUnavailable({
      ...codexProfile,
      availability: {
        available: false,
        reason: { text: "Internal error", code: "agent.internalError" },
      },
    }),
  ).toEqual({ text: "Internal error", code: "agent.internalError" });
  expect(agentUnavailable({ ...codexProfile, availability: { available: false } })).toEqual({
    text: "Codex is unavailable. codex login",
    code: "agent.unavailable",
    params: { agent: "Codex", command: "codex login" },
  });
  expect(
    agentUnavailable({
      ...codexProfile,
      availability: { available: false, reason: { text: "Agent raw 原文" } },
    }),
  ).toEqual({ text: "Agent raw 原文" });
});

test("permission warnings carry typed messages while retaining every English warning", () => {
  const policy = permissionPolicy(
    { ...codexProfile, capabilities: { ...codexProfile.capabilities, modes: [] } },
    "ask",
  );
  expect({ warnings: policy.warnings }).toEqual({
    warnings: [
      {
        text: "Codex does not offer the required read-only mode; it cannot honour this permission level.",
        code: "permission.unsupportedMode",
        params: { agent: "Codex", mode: "read-only" },
      },
      {
        text: "Codex’s sandbox can execute commands without asking. Stintwork only controls requests Codex sends; commands and access outside the worktree may not produce a request.",
        code: "permission.codexSandbox",
      },
    ],
  });
  const grok = permissionPolicy(
    {
      ...grokProfile,
      capabilities: { ...grokProfile.capabilities, permissionMode: "always-approve" },
    },
    "autonomous",
  );
  expect({ warnings: grok.warnings }).toEqual({
    warnings: [
      {
        text: "Grok Build has an always-approve config and never asks. Stintwork can only answer requests the agent sends and cannot enforce the worktree boundary.",
        code: "permission.alwaysApprove",
        params: { agent: "Grok Build" },
      },
    ],
  });
});

test.each([
  [codexProfile, ["read-only", "workspace-write", "agent-full-access"]],
  [claudeProfile, ["default", "acceptEdits", "bypassPermissions"]],
  [grokProfile, [null, null, null]],
  [antigravityProfile, ["default", "default", "accept-edits"]],
] as const)(
  "%s maps every permission level without disabling the agent's boundary",
  (profile, modes) => {
    for (const [index, level] of permissionLevels.entries()) {
      expect(permissionPolicy(profile, level)).toMatchObject({
        mode: modes[index],
        autoAnswer: level,
      });
      const edit = { kind: "edit", rawInput: { path: "src/file.ts" } };
      const command = { kind: "execute", rawInput: { command: "pnpm test", cwd: "/worktree" } };
      expect(permissionPaths(level, edit, "/worktree") !== null).toBe(level !== "ask");
      expect(permissionPaths(level, command, "/worktree") !== null).toBe(level !== "ask");
      for (const tool of [
        { ...edit, rawInput: { path: "../outside.ts" } },
        { ...edit, locations: [{ path: "/worktree-sibling/file" }] },
        { ...edit, content: [{ type: "diff", path: "/outside/file" }] },
        { ...command, rawInput: { command: "pnpm test", cwd: "/outside" } },
        { ...command, rawInput: { command: "cat /outside/file", cwd: "/worktree" } },
        { ...command, rawInput: { command: "cat ../outside/file", cwd: "/worktree" } },
        { ...command, rawInput: { command: "cat --file=/outside/file", cwd: "/worktree" } },
        { ...command, rawInput: { command: "cat /outside/file=value", cwd: "/worktree" } },
      ])
        expect(permissionPaths(level, tool, "/worktree")).toBeNull();
    }
  },
);

test("uninspectable commands, expansions, escalation, and unknown targets stay with the developer", () => {
  for (const command of [
    "cat $HOME/file",
    "cat ~/file",
    "cat `pwd`/file",
    "cd src && cat ../../file",
    "sh -c 'cat file'",
    "printf hi > ../outside",
    "node -e 'anything'",
    "curl https://example.invalid",
  ]) {
    expect(
      permissionPaths(
        "autonomous",
        { kind: "execute", rawInput: { command, cwd: "/worktree" } },
        "/worktree",
      ),
    ).toBeNull();
  }
  for (const tool of [
    { kind: "execute" },
    { kind: "edit" },
    { kind: "edit", rawInput: { cwd: "/worktree" } },
    { kind: "edit", rawInput: { path: "link/../file" } },
    { kind: "read", rawInput: { path: "file" } },
    { kind: "execute", rawInput: { command: "pnpm test" } },
    {
      kind: "execute",
      rawInput: {
        command: "pnpm test",
        cwd: "/worktree",
        sandbox_permissions: "require_escalated",
      },
    },
  ]) {
    expect(permissionPaths("autonomous", tool, "/worktree")).toBeNull();
  }
  expect(
    permissionPaths(
      "autonomous",
      { rawInput: { name: "Bash", command: "wc file", cwd: "/worktree" } },
      "/worktree",
    ),
  ).not.toBeNull();
  expect(
    permissionPaths(
      "autonomous",
      { kind: "execute", rawInput: { command: ["pnpm", "test"], cwd: "/worktree" } },
      "/worktree",
    ),
  ).not.toBeNull();
});

test("simple quoted commands are inspectable but unterminated quotes and glob expansion are forwarded", () => {
  expect(
    permissionPaths(
      "autonomous",
      {
        kind: "execute",
        rawInput: { command: "printf 'hello world' > greeting.txt", cwd: "/worktree" },
      },
      "/worktree",
    ),
  ).not.toBeNull();
  for (const command of ["cat 'unterminated", "cat */file", "cat ?/file"])
    expect(
      permissionPaths(
        "autonomous",
        { kind: "execute", rawInput: { command, cwd: "/worktree" } },
        "/worktree",
      ),
    ).toBeNull();
});

test("project defaults are Edit freely, configurable, preserve other settings, and reject invalid configuration", () => {
  expect(projectPermissionLevel()).toBe("edit-freely");
  for (const level of permissionLevels) {
    const text = updateProjectPermissionLevel("other: retained\n", level);
    expect(text).toContain("other: retained");
    expect(projectPermissionLevel(text)).toBe(level);
    expect(
      indexProject(createMemoryRepoFiles({ ".stintwork/config": text }), { name: "Project" })
        .permissionLevel,
    ).toBe(level);
  }
  for (const text of ["permissionLevel: bypass", "[ask]", "permissionLevel: [ask]", "bad: ["])
    expect(() => projectPermissionLevel(text)).toThrow();
  expect(
    indexProject(createMemoryRepoFiles({ ".stintwork/config": "permissionLevel: bypass" }), {
      name: "Project",
    }).warnings,
  ).toContainEqual(expect.objectContaining({ path: ".stintwork/config" }));
});

test("unhonourable levels warn about Codex commands, Grok always-approve and missing modes", () => {
  for (const level of permissionLevels) {
    expect(
      permissionPolicy(codexProfile, level)
        .warnings.map((warning) => warning.text)
        .join(" "),
    ).toContain("without asking");
    expect(
      permissionPolicy(
        {
          ...grokProfile,
          capabilities: { ...grokProfile.capabilities, permissionMode: "always-approve" },
        },
        level,
      )
        .warnings.map((warning) => warning.text)
        .join(" "),
    ).toContain("always-approve");
    expect(
      permissionPolicy(
        { ...claudeProfile, capabilities: { ...claudeProfile.capabilities, modes: [] } },
        level,
      )
        .warnings.map((warning) => warning.text)
        .join(" "),
    ).toContain("cannot honour");
  }
});
