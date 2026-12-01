// SPDX-License-Identifier: Apache-2.0
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createFakeAgentLauncher } from "./testing.js";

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
        [{ type: "expect-prompt", includes: instruction }],
        [
          { type: "expect-prompt", includes: instruction },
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
