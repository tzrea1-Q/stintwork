// SPDX-License-Identifier: Apache-2.0
import { Hono } from "hono";
import { expect, test } from "vitest";
import { addStintPermissionRoute } from "./stint-permissions.js";

test.each(["exit-plan-auto", "exit-plan-clear-auto", "exit-plan-default", "reject"])(
  "answers Claude plan with the offered %s option and waits for delivery",
  async (optionId) => {
    const app = new Hono();
    const permissions = addStintPermissionRoute(app);
    let forward = () => {};
    const forwarded = new Promise<void>((resolve) => {
      forward = resolve;
    });
    const response = permissions.wait("stint", {
      sessionId: "session",
      requestId: "request",
      forwarded,
      toolCall: { toolCallId: "tool", kind: "other", rawInput: { plan: "# Plan" } },
      options: [
        { optionId: "exit-plan-auto", name: "Yes, and use auto mode", kind: "allow_always" },
        {
          optionId: "exit-plan-clear-auto",
          name: "Yes, clear context and use auto mode",
          kind: "allow_always",
        },
        { optionId: "exit-plan-default", name: "Yes, manually approve edits", kind: "allow_once" },
        { optionId: "reject", name: "No, keep planning", kind: "reject_once" },
      ],
    });
    if (optionId === "reject") {
      const generic = await app.request("/api/stints/stint/permissions/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optionId }),
      });
      expect(generic.status).toBe(400);
    }
    const answer = permissions.answerPlan(
      "stint",
      "request",
      undefined,
      optionId === "reject" ? "revise" : "implement",
      optionId,
    );
    expect(await response).toEqual({ outcome: { outcome: "selected", optionId } });
    forward();
    expect(await answer).toEqual({ optionId });
  },
);

test("a switch mode request without plan text is not a plan approval", async () => {
  const permissions = addStintPermissionRoute(new Hono());
  const forwarded = new Promise<void>(() => {});
  permissions.wait("stint", {
    sessionId: "session",
    requestId: "request",
    forwarded,
    toolCall: { toolCallId: "tool", kind: "switch_mode" },
    options: [],
  });
  expect(await permissions.answerPlan("stint", "request", undefined, "implement")).toEqual({
    code: "permission-not-pending",
  });
  permissions.clear();
});

test.each([
  ["implement", "allow_always", "agent-allow"],
  ["revise", "reject_once", "agent-reject"],
  ["revise", "reject_always", "agent-reject-always"],
] as const)(
  "plan %s resolves an omitted id from the offered %s option",
  async (action, kind, optionId) => {
    const permissions = addStintPermissionRoute(new Hono());
    let forward = () => {};
    const forwarded = new Promise<void>((resolve) => {
      forward = resolve;
    });
    const response = permissions.wait("stint", {
      sessionId: "session",
      requestId: "request",
      forwarded,
      toolCall: { toolCallId: "tool", rawInput: { plan: "# Plan" } },
      options: [{ optionId, name: "Agent option", kind }],
    });
    const answer = permissions.answerPlan("stint", "request", undefined, action);
    expect(await Promise.race([response, answer])).toEqual({
      outcome: { outcome: "selected", optionId },
    });
    forward();
    expect(await answer).toEqual({ optionId });
  },
);

test("an omitted allow option never selects between elevated choices", async () => {
  const permissions = addStintPermissionRoute(new Hono());
  const forwarded = new Promise<void>(() => {});
  permissions.wait("stint", {
    sessionId: "session",
    requestId: "request",
    forwarded,
    toolCall: { toolCallId: "tool", rawInput: { plan: "# Plan" } },
    options: [
      { optionId: "exit-plan-clear-auto", name: "Clear context", kind: "allow_always" },
      { optionId: "exit-plan-auto", name: "Auto", kind: "allow_always" },
    ],
  });
  expect(await permissions.answerPlan("stint", "request", undefined, "implement")).toEqual({
    code: "plan-option-unavailable",
  });
  permissions.clear();
});
