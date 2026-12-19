// SPDX-License-Identifier: Apache-2.0
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StintLogEvent } from "@stintwork/core";
import { afterEach, expect, test } from "vitest";
import { createFakeAgentLauncher, type FakeAgentStep } from "./testing.js";

const fixtures: string[] = [];
afterEach(async () => {
  for (const path of fixtures.splice(0)) await rm(path, { recursive: true, force: true });
});

test("Autonomous automatically allows requests including outside paths, network and commands", async () => {
  const parent = await mkdtemp(join(tmpdir(), "stintwork-permission-boundary-"));
  fixtures.push(parent);
  const cwd = join(parent, "worktree");
  const outside = join(parent, "outside");
  await mkdir(cwd);
  await mkdir(outside);
  await writeFile(join(outside, "file"), "Outside");
  await symlink(outside, join(cwd, "link"));
  await symlink(join(outside, "file"), join(cwd, "bare-file"));
  const tools: Extract<FakeAgentStep, { type: "permission" }>["toolCall"][] = [
    { toolCallId: "link", kind: "edit", rawInput: { path: "link/new-file" } },
    { toolCallId: "bare", kind: "execute", rawInput: { command: "wc bare-file", cwd } },
    { toolCallId: "additional", kind: "edit", rawInput: { path: join(outside, "file") } },
    {
      toolCallId: "network",
      kind: "execute",
      rawInput: { command: "pnpm install", cwd, url: "https://example.invalid" },
    },
    {
      toolCallId: "additional-permissions",
      kind: "execute",
      rawInput: {
        command: "pnpm test",
        cwd,
        additionalPermissions: { network: { enabled: true } },
      },
    },
    { toolCallId: "unknown", kind: "execute", rawInput: { command: "pwd" } },
    {
      toolCallId: "ticket",
      kind: "execute",
      rawInput: {
        command:
          "cd packages/web && PLAYWRIGHT_PORT=49174 node_modules/.bin/playwright test … > /private/tmp/ct04-e2e.log 2>&1; tail -15 /private/tmp/ct04-e2e.log",
      },
    },
  ];
  const events: StintLogEvent[] = [];
  const stint = createFakeAgentLauncher(
    tools.map(
      (toolCall): FakeAgentStep => ({
        type: "permission",
        toolCall,
        expectedOptionId: "allow_once",
      }),
    ),
  )({
    agent: "codex",
    cwd,
    additionalDirectories: [outside],
    prompt: "Work",
    permissionLevel: "autonomous",
    onEvent: (event) => events.push(event),
    onPermission: async () => ({ outcome: { outcome: "selected", optionId: "allow_once" } }),
  });
  expect(await stint.done).toEqual({ stopReason: "end_turn" });
  expect(
    events.filter((event) => event.type === "permission").map((event) => event.automatic),
  ).toEqual(tools.map(() => true));
});

test("automatic policy never grants an allow-always option, even for an in-worktree edit", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stintwork-permission-once-"));
  fixtures.push(cwd);
  const events: StintLogEvent[] = [];
  const stint = createFakeAgentLauncher([
    {
      type: "permission",
      toolCall: { toolCallId: "edit", kind: "edit", rawInput: { path: "file" } },
      options: [{ optionId: "forever", name: "Always", kind: "allow_always" }],
      expectedOptionId: "forever",
    },
  ])({
    agent: "codex",
    cwd,
    prompt: "Work",
    permissionLevel: "autonomous",
    onEvent: (event) => events.push(event),
    onPermission: async () => ({ outcome: { outcome: "selected", optionId: "forever" } }),
  });
  expect(await stint.done).toEqual({ stopReason: "end_turn" });
  expect(events.find((event) => event.type === "permission")).toMatchObject({ automatic: false });
});

test("automatic answers also cover the handoff turn after a cancellation retry", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stintwork-permission-handoff-"));
  fixtures.push(cwd);
  const events: StintLogEvent[] = [];
  const stint = createFakeAgentLauncher(
    [{ type: "end", stopReason: "cancelled" }],
    [
      {
        type: "permission",
        toolCall: { toolCallId: "handoff-edit", kind: "edit", rawInput: { path: "handoff.txt" } },
        expectedOptionId: "allow_once",
      },
      {
        type: "message",
        text: "## Where I stopped\nWork saved.\n## Unresolved\nNone.\n## Suggested next\nReview.",
      },
    ],
    { handoffFailures: 1 },
  )({
    agent: "codex",
    cwd,
    prompt: "Work",
    handoffTimeoutMs: 3000,
    onEvent: (event) => events.push(event),
  });
  expect(await stint.done).toMatchObject({ handoff: { stoppedAt: "Work saved." } });
  expect(events.find((event) => event.type === "permission")).toMatchObject({
    automatic: true,
    decision: { outcome: "selected", optionId: "allow_once" },
  });
});

test.each(["later", "pending", "lower"] as const)(
  "permission changes affect %s requests during a turn",
  async (scenario) => {
    const cwd = await mkdtemp(join(tmpdir(), "stintwork-permission-change-"));
    fixtures.push(cwd);
    const events: StintLogEvent[] = [];
    let release: (() => void) | undefined;
    const stint = createFakeAgentLauncher([
      {
        type: "permission",
        toolCall: { toolCallId: "first", kind: "other" },
        expectedOptionId: "allow_once",
      },
      {
        type: "permission",
        toolCall: { toolCallId: "edit", kind: "edit", rawInput: { path: "file" } },
        expectedOptionId: "allow_once",
      },
    ])({
      agent: "codex",
      cwd,
      prompt: "Work",
      permissionLevel: scenario === "lower" ? "edit-freely" : "ask",
      onEvent: (event) => events.push(event),
      onPermission: () =>
        new Promise((resolve) => {
          release = () => resolve({ outcome: { outcome: "selected", optionId: "allow_once" } });
        }),
    });
    await expect.poll(() => release !== undefined).toBe(true);
    if (scenario !== "pending")
      stint.queueSetting?.("permissionLevel", scenario === "lower" ? "ask" : "edit-freely");
    release?.();
    release = undefined;
    if (scenario === "pending") {
      await expect
        .poll(() => events.filter((event) => event.type === "permission_request").length)
        .toBe(2);
      stint.queueSetting?.("permissionLevel", "edit-freely");
    }
    if (scenario === "lower") {
      await expect.poll(() => release !== undefined).toBe(true);
      (release as (() => void) | undefined)?.();
    }
    await stint.done;
    expect(
      events.filter((event) => event.type === "permission").map((event) => event.automatic),
    ).toEqual([false, scenario !== "lower"]);
  },
);

test("switching to Autonomous resolves a pending request and switching away restores manual answers", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stintwork-permission-autonomous-"));
  fixtures.push(cwd);
  const events: StintLogEvent[] = [];
  let manual = 0;
  let release: (() => void) | undefined;
  const stint = createFakeAgentLauncher([
    {
      type: "permission",
      toolCall: { toolCallId: "first", kind: "other" },
      expectedOptionId: "allow_once",
    },
    {
      type: "permission",
      toolCall: { toolCallId: "second", kind: "other" },
      expectedOptionId: "allow_once",
    },
  ])({
    agent: "codex",
    cwd,
    prompt: "Work",
    permissionLevel: "ask",
    onEvent: (event) => {
      events.push(event);
      if (event.type === "permission" && event.toolCallId === "first")
        stint.queueSetting?.("permissionLevel", "ask");
    },
    onPermission: () =>
      new Promise((resolve) => {
        manual++;
        release = () => resolve({ outcome: { outcome: "selected", optionId: "allow_once" } });
      }),
  });
  await expect.poll(() => manual).toBe(1);
  stint.queueSetting?.("permissionLevel", "autonomous");
  await expect.poll(() => manual).toBe(2);
  release?.();
  await stint.done;
  expect(
    events.filter((event) => event.type === "permission").map((event) => event.automatic),
  ).toEqual([true, false]);
});
