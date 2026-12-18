// SPDX-License-Identifier: Apache-2.0
import { expect, type Page } from "@playwright/test";
import { questionsFromSchema, type StintEvent, summarizeStint } from "@stintwork/core";
import { recoveryPermission, recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";
import { stubLanguagePreference } from "./support/language-preference";

type State =
  | "permission"
  | "question"
  | "plan"
  | "three-requests"
  | "more"
  | "answered"
  | "walkthrough";
const command = "printf request-dock-check";
const permission = (id: string) => ({
  ...recoveryPermission("live"),
  requestId: id,
  logicalRequestId: id,
  toolCallId: `tool-${id}`,
  title: `Command ${id}`,
  details: JSON.stringify({ rawInput: { command: `${command} ${id}` } }),
  options: [
    { optionId: "yes", name: "Allow once", kind: "allow_once" as const },
    { optionId: "no", name: "Reject once", kind: "reject_once" as const },
    { optionId: "always", name: "Always allow", kind: "allow_always" as const },
  ],
});
const schema = {
  type: "object",
  required: ["choice"],
  properties: { choice: { type: "string", title: "Choose format", enum: ["Markdown", "JSON"] } },
};
const question: StintEvent = {
  type: "question_request",
  requestId: "question",
  message: "Choose a format",
  schema,
  questions: questionsFromSchema(schema),
};
const plan = {
  ...permission("plan"),
  kind: "switch_mode" as const,
  title: "Approve the plan",
  details: JSON.stringify({
    rawInput: { plan: `# Long plan\n\n${"A detailed plan paragraph.\n\n".repeat(80)}` },
  }),
};

export async function setup(page: Page, state: State, language: "en" | "zh-CN") {
  const first = permission("first");
  const events: StintEvent[] =
    state === "question"
      ? [question]
      : state === "plan"
        ? [plan]
        : state === "three-requests"
          ? [first, permission("second"), permission("third")]
          : [first];
  if (state === "walkthrough") {
    first.details = JSON.stringify({
      rawInput: {
        cwd: "/repo/worktree",
        command:
          "cd packages/web && PLAYWRIGHT_PORT=49174 node_modules/.bin/playwright test --workers=2 --reporter=list --output=coverage/e2e/ct04-first review-gate-blockers.spec.ts dialogs.spec.ts -g 'Review blockers failed-checks|review: loading' > /private/tmp/ct04-e2e.log 2>&1; tail -15 /private/tmp/ct04-e2e.log",
      },
    });
    first.options = [
      { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
      {
        optionId: "accept_execpolicy_amendment",
        name: "Always allow `cd packages/web`",
        kind: "allow_always",
      },
      { optionId: "cancel", name: "Cancel", kind: "reject_once" },
    ];
    events.push(permission("second"));
    for (let i = 0; i < 30; i++)
      events.unshift({ type: "message", id: `history-${i}`, text: `History ${i}` });
  }
  if (state === "answered")
    events.push(
      {
        type: "permission",
        requestId: first.requestId,
        attemptId: first.attemptId,
        toolCallId: first.toolCallId,
        title: first.title,
        kind: first.kind,
        automatic: false,
        decision: { outcome: "selected", optionId: "yes", kind: "allow_once" },
      },
      {
        type: "permission_delivery",
        requestId: first.requestId,
        attemptId: first.attemptId,
        outcome: "written",
      },
    );
  const stint = { ...recoveryStint("resumed"), waiting: false, events };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  const answers: { id: string; optionId: string }[] = [];
  let connected = false;
  let publish = () => {};
  await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
  await stubLanguagePreference(page, language);
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  await page.route("**/api/agents/models", (route) => route.fulfill({ json: { agents: {} } }));
  await page.route("**/api/agents/*/models", (route) => route.fulfill({ json: { catalog: null } }));
  await page.route(`**/api/stints/${stint.id}`, (route) => route.fulfill({ json: { stint } }));
  await page.route("**/api/stints/*/permissions/*", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    const { optionId } = route.request().postDataJSON() as { optionId: string };
    answers.push({ id, optionId });
    const request = stint.events.find(
      (event) => event.type === "permission_request" && event.requestId === id,
    );
    if (request?.type === "permission_request") {
      const option = request.options.find((entry) => entry.optionId === optionId);
      if (!request.attemptId) throw new Error("Permission fixture is missing its attempt ID");
      if (option)
        stint.events.push(
          {
            type: "permission",
            requestId: id,
            attemptId: request.attemptId,
            toolCallId: request.toolCallId,
            title: request.title,
            kind: request.kind,
            automatic: false,
            decision: { outcome: "selected", optionId, kind: option.kind },
          },
          {
            type: "permission_delivery",
            requestId: id,
            attemptId: request.attemptId,
            outcome: "written",
          },
        );
      item.activeStint = { ...stint };
      item.stints = [summarizeStint(stint)];
    }
    await route.fulfill({ status: 202, json: {} });
    publish();
  });
  await page.route("**/api/stints/*/questions/*", (route) =>
    route.fulfill({ status: 202, json: {} }),
  );
  await page.route("**/api/stints/*/plans/*", (route) => route.fulfill({ status: 202, json: {} }));
  await page.routeWebSocket("**/api/live", (socket) => {
    connected = true;
    publish = () => socket.send(JSON.stringify(snapshot));
    publish();
  });
  await page.addInitScript((value) => localStorage.setItem("stintwork.language", value), language);
  await page.goto(`/?view=pipeline&item=${item.slug}`);
  await expect.poll(() => connected).toBe(true);
  return { answers };
}
