// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from "@playwright/test";
import {
  deriveAttentionItems,
  questionsFromSchema,
  summarizeStint,
  type StintEvent,
} from "@stintwork/core";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryPermission, recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";

type State = "mixed" | "permission" | "question" | "plan" | "three-requests" | "more" | "answered";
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

async function setup(page: Page, state: State, language: "en" | "zh-CN") {
  const first = permission("first");
  const events: StintEvent[] =
    state === "question"
      ? [question]
      : state === "plan"
        ? [plan]
        : state === "three-requests"
          ? [first, permission("second"), permission("third")]
          : [first];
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
  if (state === "mixed") {
    events.unshift({
      type: "message",
      id: "history",
      text: "Earlier exchange\n\n".repeat(80),
    });
    events.push(question, plan);
  }
  const stint = { ...recoveryStint("resumed"), waiting: false, events };
  const snapshot = recoverySnapshot(stint);
  const item = snapshot.workItems[0];
  if (state === "mixed") {
    const other = {
      ...stint,
      id: "second-stint",
      workItem: "other",
      events: [permission("other")],
    };
    snapshot.workItems.push({
      ...item,
      slug: other.workItem,
      title: "Another item",
      activeStint: other,
      stints: [summarizeStint(other)],
    });
    snapshot.warnings.push({ path: "AGENTS.md", message: "Project warning" });
    snapshot.attentionItems = deriveAttentionItems(snapshot);
  }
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
      snapshot.attentionItems = deriveAttentionItems(snapshot);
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

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390] as const) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      for (const state of [
        "permission",
        "question",
        "plan",
        "three-requests",
        "more",
        "answered",
      ] as const) {
        test(`${state} ${width} ${language} ${scheme}`, async ({ page }, info) => {
          const t = language === "en" ? en : zhCN;
          const height = width === 390 ? 900 : width === 1024 ? 640 : 900;
          await page.setViewportSize({ width, height });
          await page.emulateMedia({ colorScheme: scheme });
          const { answers } = await setup(page, state, language);
          const dock = page.getByRole("region", { name: t.needsYou.yourAttention, exact: true });
          const conversation = page.getByRole("region", {
            name: t.conversation.title,
            exact: true,
          });
          if (state === "answered") {
            const worked = conversation.getByRole("button", {
              name: t.timeline.worked,
              exact: true,
            });
            if (await worked.isVisible()) await worked.click();
            const decision = conversation
              .getByRole("button")
              .filter({ hasText: `${command} first` });
            await expect(decision).toHaveCount(1);
            await expect(decision).toContainText(
              `${t.stints.permission} · ${t.needsYou.allowOnce} · ${t.conversation.developer}`,
            );
            await expect(decision.getByRole("status")).toHaveAccessibleDescription("Allow once");
            await expect(decision).toBeVisible();
            await expect(
              conversation.getByRole("button", {
                name: t.conversation.approvalApprove,
                exact: true,
              }),
            ).toHaveCount(0);
          } else {
            await expect(dock).toBeVisible();
            if (state === "question")
              await expect(
                dock.getByRole("radio", { name: "Markdown", exact: true }),
              ).toBeVisible();
            if (state === "permission" || state === "more")
              await expect(dock.getByText(`${command} first`, { exact: true })).toBeVisible();
            if (state === "plan") {
              await expect(
                dock.getByRole("heading", { name: "Long plan", exact: true }),
              ).toBeVisible();
              const body = dock.locator("[data-request-scroll]");
              await expect
                .poll(() => body.evaluate((node) => node.scrollHeight > node.clientHeight))
                .toBe(true);
              await body.evaluate((node) => {
                node.scrollTop = node.scrollHeight;
              });
              await expect.poll(() => body.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
            }
            if (state === "three-requests") {
              await expect(
                dock.getByRole("status", { name: t.conversation.requestCount(1, 3), exact: true }),
              ).toBeVisible();
              const previous = dock.getByRole("button", {
                name: t.conversation.previousRequest,
                exact: true,
              });
              const next = dock.getByRole("button", {
                name: t.conversation.nextRequest,
                exact: true,
              });
              await expect(previous).toBeDisabled();
              await expect(next).toBeEnabled();
              await page.screenshot({ path: info.outputPath("three-requests.png") });
              await next.click();
              await expect(dock.getByText(`${command} second`, { exact: true })).toBeVisible();
              await previous.click();
              await dock
                .getByRole("button", { name: t.conversation.approvalApprove, exact: true })
                .click();
              await expect.poll(() => answers.length).toBe(1);
              expect(answers[0]).toEqual({ id: "first", optionId: "yes" });
              await expect(dock.getByText(`${command} second`, { exact: true })).toBeVisible();
              await expect(
                dock.getByRole("status", { name: t.conversation.requestCount(1, 2), exact: true }),
              ).toBeVisible();
            }
            if (width === 390 || width === 1024) {
              const action = dock.locator("[data-request-actions]");
              const composer = page.getByRole("group", { name: t.conversation.reply, exact: true });
              const surface = dock.locator("xpath=ancestor::*[@data-composer-banner-surface][1]");
              const [row, panel, reply] = await Promise.all([
                action.boundingBox(),
                surface.boundingBox(),
                composer.boundingBox(),
              ]);
              if (!row || !panel || !reply) throw new Error("Missing dock geometry");
              expect(row.x).toBeGreaterThanOrEqual(0);
              expect(row.y).toBeGreaterThanOrEqual(0);
              expect(row.x + row.width).toBeLessThanOrEqual(width);
              expect(row.y + row.height).toBeLessThanOrEqual(Math.min(height, reply.y) + 1);
              expect(panel.y).toBeGreaterThanOrEqual(0);
              expect(panel.x).toBeGreaterThanOrEqual(0);
              expect(panel.x + panel.width).toBeLessThanOrEqual(width);
              expect(panel.y + panel.height).toBeLessThanOrEqual(height);
              expect(panel.y + panel.height).toBeLessThanOrEqual(reply.y + 1);
            }
            if (state === "more") {
              await dock
                .getByRole("button", { name: t.conversation.approvalMore, exact: true })
                .click();
              await expect(
                page.getByRole("menuitem", {
                  name: t.conversation.approvalAlwaysApprove,
                  exact: true,
                }),
              ).toBeVisible();
            }
          }
          await assertLayout(page);
          await page.screenshot({
            path: info.outputPath(
              state === "three-requests" ? "three-requests-after-answer.png" : `${state}.png`,
            ),
          });
        });
      }
      test(`mixed requests stay with their work item ${width} ${language} ${scheme}`, async ({
        page,
      }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ colorScheme: scheme });
        const { answers } = await setup(page, "mixed", language);
        const dock = page.getByRole("region", { name: t.needsYou.yourAttention, exact: true });
        const history = page.getByRole("region", { name: t.conversation.title, exact: true });
        const composer = page.getByRole("textbox", { name: t.conversation.reply, exact: true });
        const count = (index: number, total: number) =>
          dock.getByRole("status", {
            name: t.conversation.requestCount(index, total),
            exact: true,
          });
        const needsYou = page.locator("#needs-you-trigger");
        await expect(needsYou).toHaveAccessibleName(
          `${t.topBar.needsYou} 4 · ${t.warningCallout.title(1)}`,
        );
        await expect(count(1, 3)).toHaveAttribute("aria-live", "polite");
        await composer.fill("Draft for recovery");
        await expect.poll(() => history.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
        await history.hover();
        await page.mouse.wheel(0, -5000);
        await expect.poll(() => history.evaluate((node) => node.scrollTop)).toBe(0);
        await expect(page.getByRole("button", { name: t.timeline.latest })).toBeVisible();
        const next = dock.getByRole("button", { name: t.conversation.nextRequest });
        const previous = dock.getByRole("button", { name: t.conversation.previousRequest });
        await next.focus();
        await expect(page.getByRole("tooltip")).toHaveText(t.conversation.nextRequest);
        await next.press("Enter");
        await expect(count(2, 3)).toBeVisible();
        await expect(dock.getByRole("radio", { name: "Markdown" })).toBeVisible();
        await previous.press("Space");
        const more = dock.getByRole("button", { name: t.conversation.approvalMore });
        await more.press("Enter");
        await page
          .getByRole("menuitem", { name: t.conversation.approvalShowDetails })
          .press("Enter");
        await expect(
          page.getByRole("dialog").getByText(t.needsYou.fullPermissionJson),
        ).toBeVisible();
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect(more).toBeFocused();
        await expect(composer).toHaveValue("Draft for recovery");
        expect(answers).toHaveLength(0);
        await dock
          .getByRole("button", { name: t.conversation.approvalApprove, exact: true })
          .press("Enter");
        await expect(count(1, 2)).toBeVisible();
        await expect(needsYou).toHaveAccessibleName(
          `${t.topBar.needsYou} 3 · ${t.warningCallout.title(1)}`,
        );
        expect(answers).toEqual([{ id: "first", optionId: "yes" }]);
        expect(await history.evaluate((node) => node.scrollTop)).toBe(0);
        await expect(composer).toBeInViewport();
        await expect(dock.getByRole("radio", { name: "JSON" })).toBeInViewport({ ratio: 1 });
        await assertLayout(page);
        await page.screenshot({ path: info.outputPath("history-and-question.png") });
        await page.reload();
        await expect(count(1, 2)).toBeVisible();
        await expect(history.getByText(new RegExp(t.needsYou.allowOnce))).toHaveCount(1);
        await expect(
          history.getByRole("button", { name: t.conversation.approvalApprove, exact: true }),
        ).toHaveCount(0);
        await next.press("Enter");
        await expect(count(2, 2)).toBeVisible();
        await expect(dock.getByRole("button", { name: t.conversation.implement })).toBeEnabled();
        await expect(composer).toHaveValue("Draft for recovery");
        await needsYou.click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: /Another item/ })
          .click();
        await expect(count(1, 1)).toBeVisible();
        await expect(dock.getByText(`${command} other`, { exact: true })).toBeVisible();
        await expect(composer).toHaveValue("");
        await expect(dock.getByRole("button", { name: t.conversation.nextRequest })).toHaveCount(0);
        expect(answers).toHaveLength(1);
        await assertLayout(page);
      });
      test(`keyboard ${width} ${language} ${scheme}`, async ({ page }) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({
          width,
          height: width === 390 ? 900 : width === 1024 ? 640 : 900,
        });
        await page.emulateMedia({ colorScheme: scheme });
        const { answers } = await setup(page, "three-requests", language);
        const dock = page.getByRole("region", { name: t.needsYou.yourAttention, exact: true });
        const composer = page.getByRole("textbox", { name: t.conversation.reply, exact: true });
        await composer.focus();
        await composer.fill("draft");
        await page.keyboard.press("Alt+a");
        expect(answers).toHaveLength(0);
        await expect(composer).toHaveValue(/^draft/);
        await composer.fill("");
        for (let index = 0; index < 80; index++) {
          await page.keyboard.press("Tab");
          if (await dock.evaluate((node) => node.contains(document.activeElement))) break;
        }
        await expect
          .poll(() => dock.evaluate((node) => node.contains(document.activeElement)))
          .toBe(true);
        expect(answers).toHaveLength(0);
        await page.keyboard.press("Alt+a");
        await expect.poll(() => answers.length).toBe(1);
        expect(answers[0]).toEqual({ id: "first", optionId: "yes" });
        const decline = dock.getByRole("button", {
          name: t.conversation.approvalDecline,
          exact: true,
        });
        await decline.focus();
        await page.keyboard.press("Alt+d");
        await expect.poll(() => answers.length).toBe(2);
        expect(answers[1]).toEqual({ id: "second", optionId: "no" });
        await assertLayout(page);
      });
    }
  }
}
