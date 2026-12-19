// SPDX-License-Identifier: Apache-2.0
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stageCloseInstruction } from "@stintwork/core";
import { expect, test } from "vitest";
import { handoffPrompt } from "./handoff.js";
import { continuationInstruction } from "./index.js";
import { createFakeAgentLauncher } from "./testing.js";

test.each([
  ["switch_mode", "reject_once", "agent-reject"],
  ["other", "reject_once", "reject"],
  ["other", "reject_always", "agent-reject-always"],
] as const)(
  "a plan %s %s sends the revision reply after rejection",
  async (kind, optionKind, optionId) => {
    const cwd = await mkdtemp(join(tmpdir(), "stint-plan-revision-"));
    try {
      const seen: string[] = [];
      const launcher = createFakeAgentLauncher(
        [
          {
            type: "permission",
            toolCall: { toolCallId: "plan", kind, rawInput: { plan: "# Plan" } },
            options: [{ optionId, name: "No, keep planning", kind: optionKind }],
            expectedOptionId: optionId,
          },
          { type: "end" },
        ],
        [],
        {
          afterTurnRequests: [
            [
              { type: "expect-prompt", includes: "Change the plan" },
              { type: "message", text: "Revision received" },
              { type: "end" },
            ],
          ],
        },
      );
      const stint = launcher({
        agent: "codex",
        cwd,
        prompt: "Work",
        waitForReplies: false,
        afterTurnRequests: [],
        onEvent: (event) => {
          if (event.type === "message_delta") seen.push(event.text);
        },
        onPermission: async () => ({ outcome: { outcome: "selected", optionId } }),
        awaitDeveloper: async () => ({ kind: "reply", id: "revision", text: "Change the plan" }),
      });
      await expect(stint.done).resolves.toMatchObject({ stopReason: "end_turn" });
      expect(seen.join("")).toContain("Revision received");
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  },
);

test("rejecting a permission without plan text does not wait for a plan revision", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-no-plan-revision-"));
  try {
    let requested = false;
    const stint = createFakeAgentLauncher([
      {
        type: "permission",
        toolCall: { toolCallId: "mode", kind: "switch_mode" },
        options: [{ optionId: "reject", name: "No", kind: "reject_once" }],
      },
    ])({
      agent: "codex",
      cwd,
      prompt: "Work",
      waitForReplies: false,
      afterTurnRequests: [],
      onEvent: () => {},
      onPermission: async () => ({ outcome: { outcome: "selected", optionId: "reject" } }),
      awaitDeveloper: async () => {
        requested = true;
        return { kind: "finish" };
      },
    });
    await stint.done;
    expect(requested).toBe(false);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("the Claude fake launcher starts with Claude's permission mode and selected model", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-claude-model-"));
  try {
    const launcher = createFakeAgentLauncher(
      [
        { type: "expect-mode", mode: "acceptEdits" },
        { type: "expect-setting", setting: "model", value: "model-b" },
      ],
      [],
      { profile: "claude", settingsControls: true },
    );
    const stint = launcher({
      agent: "claude",
      cwd,
      permissionLevel: "edit-freely",
      pendingSettings: { model: "model-b" },
      prompt: "Work",
      onEvent: () => {},
      awaitDeveloper: async () => ({ kind: "finish" }),
    });
    await expect(stint.ready).resolves.toBeUndefined();
    await expect(stint.done).resolves.toMatchObject({ stopReason: "end_turn" });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test.each([
  ["ask", "read-only", "autonomous", "agent-full-access"],
  ["autonomous", "agent-full-access", "ask", "read-only"],
] as const)(
  "permission changes from %s to %s at the next turn",
  async (initial, initialMode, next, nextMode) => {
    const cwd = await mkdtemp(join(tmpdir(), "stint-setting-"));
    try {
      let reply: ((action: { kind: "reply"; id: string; text: string }) => void) | undefined;
      const events: string[] = [];
      const launcher = createFakeAgentLauncher([{ type: "expect-mode", mode: initialMode }], [], {
        afterTurnRequests: [[{ type: "expect-mode", mode: nextMode }]],
      });
      const stint = launcher({
        agent: "codex",
        cwd,
        permissionLevel: initial,
        prompt: "Work",
        onEvent: (event) => {
          if (event.type === "other" && event.kind === "settings_applied")
            events.push(String(event.update.value));
        },
        awaitDeveloper: ({ turn }) =>
          turn === 1
            ? new Promise((resolve) => {
                reply = resolve;
              })
            : Promise.resolve({ kind: "finish" }),
      });
      await expect.poll(() => reply !== undefined).toBe(true);
      stint.queueSetting?.("permissionLevel", next);
      expect(events).toEqual([]);
      reply?.({ kind: "reply", id: "next", text: "Continue" });
      await stint.done;
      expect(events).toEqual([next]);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  },
);

test("advertised model and effort are forwarded on the next turn", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-model-setting-"));
  try {
    let reply: ((action: { kind: "reply"; id: string; text: string }) => void) | undefined;
    const applied: string[] = [];
    const launcher = createFakeAgentLauncher([], [], {
      settingsControls: true,
      afterTurnRequests: [
        [
          { type: "expect-mode", mode: "agent-full-access" },
          { type: "expect-setting", setting: "model", value: "model-b" },
          { type: "expect-setting", setting: "reasoning_effort", value: "high" },
        ],
      ],
    });
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: "Work",
      onEvent: (event) => {
        if (event.type === "other" && event.kind === "settings_applied")
          applied.push(String(event.update.setting));
      },
      awaitDeveloper: ({ turn }) =>
        turn === 1
          ? new Promise((resolve) => {
              reply = resolve;
            })
          : Promise.resolve({ kind: "finish" }),
    });
    await expect.poll(() => reply !== undefined).toBe(true);
    stint.queueSetting?.("permissionLevel", "autonomous");
    stint.queueSetting?.("reasoning_effort", "high");
    stint.queueSetting?.("model", "model-b");
    reply?.({ kind: "reply", id: "next", text: "Continue" });
    await expect(stint.done).resolves.toMatchObject({ stopReason: "end_turn" });
    expect(applied).toEqual(["permissionLevel", "model", "reasoning_effort"]);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("an unadvertised mode does not trigger an ACP setter", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-no-setting-"));
  try {
    let reply: ((action: { kind: "reply"; id: string; text: string }) => void) | undefined;
    const launcher = createFakeAgentLauncher([], [], {
      profile: "grok",
      afterTurnRequests: [[{ type: "expect-mode", mode: null }]],
    });
    const stint = launcher({
      agent: "grok",
      cwd,
      prompt: "Work",
      onEvent: () => {},
      awaitDeveloper: ({ turn }) =>
        turn === 1
          ? new Promise((resolve) => {
              reply = resolve;
            })
          : Promise.resolve({ kind: "finish" }),
    });
    await expect.poll(() => reply !== undefined).toBe(true);
    stint.queueSetting?.("permissionLevel", "ask");
    stint.queueSetting?.("model", "not-advertised");
    stint.queueSetting?.("reasoning_effort", "not-advertised");
    reply?.({ kind: "reply", id: "next", text: "Continue" });
    await expect(stint.done).resolves.toMatchObject({ stopReason: "end_turn" });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("restored settings are applied before the next agent prompt", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-restored-setting-"));
  try {
    const launcher = createFakeAgentLauncher(
      [
        { type: "expect-mode", mode: "agent-full-access" },
        { type: "expect-setting", setting: "model", value: "model-b" },
        { type: "expect-setting", setting: "reasoning_effort", value: "high" },
      ],
      [],
      { settingsControls: true },
    );
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: "Work",
      permissionLevel: "autonomous",
      restoredSettings: { model: "model-b", reasoning_effort: "high" },
      onEvent: () => {},
      awaitDeveloper: async () => ({ kind: "finish" }),
    });
    await expect(stint.done).resolves.toMatchObject({ stopReason: "end_turn" });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("requested model, effort and speed are applied before the first prompt", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-initial-settings-"));
  try {
    const events: string[] = [];
    const launcher = createFakeAgentLauncher(
      [
        { type: "expect-setting", setting: "model", value: "model-b" },
        { type: "expect-setting", setting: "reasoning_effort", value: "high" },
        { type: "expect-setting", setting: "speed", value: "on" },
      ],
      [],
      { settingsControls: true },
    );
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: "Work",
      pendingSettings: { model: "model-b", reasoning_effort: "high", speed: "on" },
      onEvent: (event) => {
        if (event.type === "other" && event.kind === "settings_applied")
          events.push(String(event.update.setting));
      },
      awaitDeveloper: async () => ({ kind: "finish" }),
    });
    await expect(stint.done).resolves.toMatchObject({ stopReason: "end_turn" });
    expect(events).toEqual(["model", "reasoning_effort", "speed"]);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("advertised option categories work when the ids are agent-specific", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-category-settings-"));
  try {
    const launcher = createFakeAgentLauncher(
      [
        { type: "expect-mode", mode: "workspace-write" },
        { type: "expect-setting", setting: "model", value: "model-b" },
        { type: "expect-setting", setting: "reasoning_effort", value: "high" },
      ],
      [],
      { settingsControls: true, settingsCategories: true },
    );
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: "Work",
      pendingSettings: { model: "model-b", reasoning_effort: "high" },
      onEvent: () => {},
      awaitDeveloper: async () => ({ kind: "finish" }),
    });
    await expect(stint.done).resolves.toMatchObject({ stopReason: "end_turn" });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("a removed starting choice is rejected and the agent uses its advertised default", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-unavailable-setting-"));
  try {
    const events: string[] = [];
    const launcher = createFakeAgentLauncher(
      [{ type: "expect-setting", setting: "model", value: "model-a" }],
      [],
      { settingsControls: true },
    );
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: "Work",
      pendingSettings: { model: "removed" },
      onEvent: (event) => {
        if (event.type === "other" && event.kind === "settings_unavailable")
          events.push(`${event.update.value}:${event.update.currentValue}`);
      },
      awaitDeveloper: async () => ({ kind: "finish" }),
    });
    await expect(stint.done).resolves.toMatchObject({ stopReason: "end_turn" });
    expect(events).toEqual(["removed:model-a"]);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("a model probe visits the advertised models without sending a prompt", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-model-probe-"));
  try {
    const models: string[] = [];
    const launcher = createFakeAgentLauncher(
      [{ type: "error", message: "A probe must not prompt" }],
      [],
      { settingsControls: true },
    );
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: "",
      checkAvailability: true,
      probeModelOptions: true,
      onEvent: (event) => {
        if (event.type === "other" && event.kind === "model_options_probe")
          models.push(String(event.update.model));
      },
    });
    await expect(stint.done).resolves.toMatchObject({ stopReason: "end_turn" });
    expect(models).toEqual(["model-a", "model-b"]);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("a slow model probe stops at its budget without failing the handshake", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-model-probe-timeout-"));
  try {
    const launcher = createFakeAgentLauncher([], [], {
      settingsControls: true,
      modelProbeDelayMs: 2000,
    });
    let openedAt = 0;
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: "",
      checkAvailability: true,
      probeModelOptions: true,
      probeModelOptionsTimeoutMs: 50,
      onEvent: (event) => {
        if (!openedAt && event.type === "other" && event.kind === "config_option_update")
          openedAt = Date.now();
      },
    });
    await expect(stint.done).resolves.toMatchObject({ stopReason: "end_turn" });
    expect(openedAt).toBeGreaterThan(0);
    expect(Date.now() - openedAt).toBeLessThan(1500);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("cancelling an in-flight model probe finishes cleanup without waiting for the option", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-model-probe-cancel-"));
  try {
    const launcher = createFakeAgentLauncher([], [], {
      settingsControls: true,
      modelProbeDelayMs: 2000,
    });
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: "",
      checkAvailability: true,
      probeModelOptions: true,
      onEvent: () => {},
    });
    await stint.ready;
    const started = Date.now();
    await stint.cancel();
    await stint.done;
    expect(Date.now() - started).toBeLessThan(1500);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("interrupting a turn keeps the session open for a reply", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-interrupt-"));
  try {
    let working = false;
    const phases: Array<{ phase: string; interrupted: unknown }> = [];
    const launcher = createFakeAgentLauncher([{ type: "delay", milliseconds: 10000 }], [], {
      afterTurnRequests: [[{ type: "expect-prompt", includes: "Next reply" }]],
    });
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: "Brief",
      onEvent: () => {},
      onPhase: (phase, result) => {
        if (phase === "work") working = true;
        phases.push({ phase, interrupted: result.interrupted });
      },
      awaitDeveloper: async ({ turn }) =>
        turn === 1 ? { kind: "reply", id: "next", text: "Next reply" } : { kind: "finish" },
    });
    await expect.poll(() => working).toBe(true);
    const first = stint.interruptTurn?.();
    expect(stint.interruptTurn?.()).toBe(first);
    expect(await first).toBe(true);
    expect(await stint.done).toMatchObject({ stopReason: "end_turn" });
    expect(phases).toContainEqual({ phase: "waiting", interrupted: true });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("a naturally completed turn and interrupt settle only once", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-interrupt-race-"));
  try {
    const phases: string[] = [];
    let requested: Promise<boolean> | undefined;
    const launcher = createFakeAgentLauncher([{ type: "message", text: "Ending" }]);
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: "Brief",
      onEvent: (event) => {
        if (event.type === "message_delta" && event.text === "Ending")
          requested = stint.interruptTurn?.();
      },
      onPhase: (phase) => phases.push(phase),
      awaitDeveloper: async () => ({ kind: "finish" }),
    });
    expect(await stint.done).toMatchObject({ stopReason: "end_turn" });
    expect(await requested).toBe(false);
    expect(phases.filter((phase) => phase === "waiting")).toHaveLength(1);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("interrupt retires a pending permission without cancelling the next turn's permission", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-interrupt-permission-"));
  try {
    let requests = 0;
    const permission = {
      type: "permission" as const,
      toolCall: { toolCallId: "tool" },
      options: [{ optionId: "yes", name: "Allow", kind: "allow_once" as const }],
    };
    const launcher = createFakeAgentLauncher([permission], [], {
      afterTurnRequests: [[permission]],
    });
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: "Brief",
      onEvent: () => {},
      onPermission: async () => {
        requests++;
        if (requests === 1) return new Promise(() => {});
        return { outcome: { outcome: "selected", optionId: "yes" } };
      },
      awaitDeveloper: async ({ turn }) =>
        turn === 1 ? { kind: "reply", id: "next", text: "Continue" } : { kind: "finish" },
    });
    await expect.poll(() => requests).toBe(1);
    expect(await stint.interruptTurn?.()).toBe(true);
    expect(await stint.done).toMatchObject({ stopReason: "end_turn" });
    expect(requests).toBe(2);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("replies and handoff use the same session and cancellation works while waiting", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-conversation-"));
  try {
    const phases: string[] = [];
    const actions = [
      { kind: "reply" as const, id: "1", text: "First" },
      { kind: "reply" as const, id: "2", text: "Second" },
      { kind: "finish" as const },
    ];
    const launcher = createFakeAgentLauncher([{ type: "expect-prompt", includes: "Brief" }], [], {
      afterTurnRequests: [
        [
          { type: "expect-prompt", includes: "First" },
          { type: "expect-mode", mode: "workspace-write" },
          { type: "message", text: "First answer" },
        ],
        [
          { type: "expect-prompt", includes: "Second" },
          { type: "expect-mode", mode: "workspace-write" },
          { type: "message", text: "Second answer" },
        ],
        [
          { type: "expect-prompt", includes: "## Where I stopped" },
          {
            type: "message",
            text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nReview",
          },
        ],
      ],
    });
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: "Brief",
      handoffTimeoutMs: 5000,
      onEvent: () => {},
      onPhase: (phase) => phases.push(phase),
      awaitDeveloper: async () => {
        const action = actions.shift();
        if (!action) throw new Error("Unexpected turn");
        return action;
      },
    });
    expect(await stint.done).toMatchObject({
      stopReason: "end_turn",
      handoff: { stoppedAt: "Done" },
    });
    expect(phases.filter((phase) => phase === "waiting")).toHaveLength(3);
    let waiting = false;
    const cancelled = launcher({
      agent: "codex",
      cwd,
      prompt: "Brief",
      onEvent: () => {},
      awaitDeveloper: () => {
        waiting = true;
        return new Promise(() => {});
      },
    });
    await expect.poll(() => waiting).toBe(true);
    await cancelled.cancel();
    expect(await cancelled.done).toMatchObject({ stopReason: "cancelled" });
    const normal = createFakeAgentLauncher([])({
      agent: "codex",
      cwd,
      prompt: "Brief",
      onEvent: () => {},
    });
    expect(await normal.done).toEqual({ stopReason: "end_turn" });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("language instruction accompanies replies and the handoff", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "stint-language-agent-"));
  try {
    const instruction = "Write to the developer in Simplified Chinese.";
    const launcher = createFakeAgentLauncher([{ type: "expect-prompt", includes: "Brief" }], [], {
      afterTurnRequests: [
        [
          { type: "expect-prompt", includes: instruction },
          { type: "expect-prompt", includes: stageCloseInstruction },
        ],
        [
          { type: "expect-prompt", includes: instruction },
          { type: "expect-prompt", includes: stageCloseInstruction },
          {
            type: "message",
            text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nReview",
          },
        ],
      ],
    });
    const actions = [
      { kind: "reply" as const, id: "1", text: "Reply" },
      { kind: "finish" as const },
    ];
    const stint = launcher({
      agent: "codex",
      cwd,
      prompt: `Brief\n${instruction}`,
      languageInstruction: instruction,
      handoffTimeoutMs: 5000,
      onEvent: () => {},
      awaitDeveloper: async () => actions.shift() ?? { kind: "finish" },
    });
    expect(await stint.done).toMatchObject({ handoff: { stoppedAt: "Done" } });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("continuation and handoff instructions preserve stage-close guidance and machine headings", () => {
  expect(continuationInstruction).toContain(stageCloseInstruction);
  expect(handoffPrompt).toContain(stageCloseInstruction);
  expect(handoffPrompt).toContain("Keep the following headings in English exactly");
  expect(handoffPrompt).toContain("## Where I stopped\n## Unresolved\n## Suggested next");
});
