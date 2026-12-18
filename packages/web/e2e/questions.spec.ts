// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { questionsFromSchema, summarizeStint, type StintEvent } from "@stintwork/core";
import { codexSchema, claudeSchema } from "../../server/test/question-schemas";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { claudePlan } from "../src/plan-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { fixtureEvents } from "./timeline.fixture";
import { stubLanguagePreference } from "./support/language-preference";

test("three single-choice questions advance by click and send answers once", async ({ page }) => {
  await stubLanguagePreference(page);
  await page.addInitScript(() => localStorage.setItem("stintwork.language", "en"));
  const schema = {
    type: "object",
    required: ["first", "second", "third"],
    properties: {
      first: { type: "string", title: "First question", enum: ["Apple", "Pear"] },
      second: { type: "string", title: "Second question", enum: ["Tea", "Coffee"] },
      third: { type: "string", title: "Third question", enum: ["Red", "Blue"] },
    },
  };
  const snapshot = structuredClone(dialogSnapshot);
  const item = snapshot.workItems[0];
  const request: StintEvent = {
    type: "question_request",
    requestId: "three",
    message: "Please choose",
    schema,
    questions: questionsFromSchema(schema),
  };
  const active = {
    ...recoveryStint("resumed"),
    id: "three-questions",
    workItem: item.slug,
    events: [request],
    waiting: false,
  };
  item.activeStint = active;
  item.stints = [summarizeStint(active)];
  const received: unknown[] = [];
  await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
  let live = false;
  await page.routeWebSocket("**/api/live", (socket) => {
    live = true;
    socket.send(JSON.stringify(snapshot));
  });
  await page.route("**/api/stints/*/questions/*", (route) => {
    if (route.request().method() === "POST") received.push(route.request().postDataJSON());
    return route.fulfill({ json: {} });
  });
  await page.goto(`/?view=pipeline&item=${item.slug}`);
  await expect.poll(() => live).toBe(true);
  const area = page.getByRole("region", { name: en.needsYou.yourAttention, exact: true });
  await area.getByRole("radio", { name: "Apple" }).click();
  await area.getByRole("radio", { name: "Tea" }).click();
  await expect(area.getByRole("radio", { name: "Red" })).toBeVisible();
  expect(received).toHaveLength(0);
  await area.getByRole("radio", { name: "Red" }).click();
  await expect.poll(() => received.length).toBe(1);
  await page.waitForTimeout(300);
  expect(received).toEqual([{ answers: { first: "Apple", second: "Tea", third: "Red" } }]);
});

for (const language of ["en", "zh-CN"] as const) {
  for (const width of [1440, 1024, 768, 390]) {
    for (const scheme of width === 1440 || width === 390
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      test(`questions and plan with large timeline ${width}px ${language} ${scheme}`, async ({
        page,
      }, info) => {
        const t = language === "en" ? en : zhCN;
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.emulateMedia({ colorScheme: scheme });
        await stubLanguagePreference(page);
        await page.addInitScript(
          (value) => localStorage.setItem("stintwork.language", value),
          language,
        );
        const snapshot = structuredClone(dialogSnapshot);
        const item = snapshot.workItems[0];
        const request = (
          id: string,
          schema: typeof codexSchema | typeof claudeSchema,
        ): StintEvent => ({
          type: "question_request",
          requestId: id,
          message: "Please choose",
          schema,
          questions: questionsFromSchema(schema),
        });
        const events: StintEvent[] = [
          ...fixtureEvents().filter((event) => event.type !== "permission_request"),
          {
            type: "permission_request",
            requestId: "306e0323-903d-43ab-a8ac-e21c1ece9b89",
            attemptId: "8fcc0892-e1d7-43f2-ae3c-16cbc40ee339",
            binding: "live",
            toolCallId: "plan-review:01a243d8-1a3d-7921-972f-29f35508d6b6",
            title: "Implement this plan?",
            kind: "switch_mode",
            details: JSON.stringify({
              toolCallId: "plan-review:01a243d8-1a3d-7921-972f-29f35508d6b6",
              kind: "switch_mode",
              status: "pending",
              title: "Implement this plan?",
              rawInput: {
                plan: "### Clarify 决策已明确，待写入 `docs/adr/`\n\n对采用 ADR 顺序编号的项目，Agent 创建决策记录时从同一本地克隆的各工作树共享取号，允许留空号；仅在 Stintwork 发起的本地合并或 GitHub PR 合并新增或加重重号时，列出编号和冲突路径并阻止合入，由待合入分支修正后重试。\n",
              },
            }),
            automatic: false,
            options: [
              { optionId: "implement_plan", name: "Yes, implement this plan", kind: "allow_once" },
              {
                optionId: "revise_plan",
                name: "No, and tell Codex what to do differently",
                kind: "reject_once",
              },
            ],
          },
          claudePlan,
          request("codex", codexSchema),
          request("claude", claudeSchema),
        ];
        const questions = events.filter((event) => event.type === "question_request");
        const plans = events.filter((event) => event.type === "permission_request");
        events.splice(
          0,
          events.length,
          ...events.filter(
            (event) => event.type !== "question_request" && event.type !== "permission_request",
          ),
          ...questions,
          ...plans,
        );
        const active = {
          ...recoveryStint("resumed"),
          id: "large-live",
          workItem: item.slug,
          events,
          waiting: false,
        };
        item.activeStint = active;
        item.stints = [summarizeStint(active)];
        await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
        let live = false;
        await page.routeWebSocket("**/api/live", (socket) => {
          live = true;
          socket.send(JSON.stringify(snapshot));
        });
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        await expect.poll(() => live).toBe(true);
        const conversation = page.getByRole("region", { name: t.conversation.title });
        const working = conversation.locator("[data-working-row]");
        await expect(working).toBeVisible();
        const questionRow = conversation
          .getByText(`${t.conversation.waitingYourAnswer} · Please choose`)
          .first();
        await expect(questionRow).toBeVisible();
        expect((await working.boundingBox())?.y).toBeLessThan(
          (await questionRow.boundingBox())?.y ?? 0,
        );
        const area = page.getByRole("region", { name: t.needsYou.yourAttention, exact: true });
        await expect(area.getByText("Echo my answers", { exact: true })).toBeVisible();
        const composer = page.getByRole("group", { name: t.conversation.reply });
        await expect(composer.getByRole("textbox", { name: t.conversation.reply })).toBeVisible();
        await expect(
          area.getByRole("button", { name: t.conversation.submit, exact: true }),
        ).toBeDisabled();
        await expect(composer.getByRole("button", { name: t.conversation.stopTurn })).toBeVisible();
        await expect(area.getByRole("textbox")).toHaveCount(0);
        await expect(composer.getByRole("textbox")).toHaveAttribute(
          "placeholder",
          t.conversation.requestReplyPlaceholder,
        );
        await area.getByRole("radio", { name: t.conversation.other }).check();
        await composer.getByRole("textbox").fill("Custom answer");
        await expect(composer.getByRole("textbox")).toHaveValue("Custom answer");
        await expect(area.locator("kbd").first()).toHaveText("1");
        await area
          .getByRole("radio", { name: `Echo my answers (${t.conversation.codexRecommended})` })
          .focus();
        await page.keyboard.press("Space");
        await expect(
          area.getByRole("radio", { name: `Echo my answers (${t.conversation.codexRecommended})` }),
        ).toBeChecked();
        await page.screenshot({
          path: info.outputPath(`codex-${language}-${width}-${scheme}.png`),
        });
        await area.getByRole("button", { name: t.conversation.nextRequest }).click();
        await expect(area.getByText("Option A", { exact: true })).toBeVisible();
        await expect(area.getByRole("radio", { name: "Option A", exact: true })).toBeVisible();
        await page.screenshot({
          path: info.outputPath(`claude-${language}-${width}-${scheme}.png`),
        });
        await area.getByRole("button", { name: t.conversation.nextRequest }).click();
        await expect(area.getByRole("heading", { name: /Clarify 决策已明确/ })).toBeVisible();
        const plan = area.getByRole("region", { name: t.conversation.plan, exact: true });
        const planBody = plan.getByRole("region", { name: t.conversation.planContent });
        await expect
          .poll(async () => {
            const [requests, reply] = await Promise.all([
              area.boundingBox(),
              composer.boundingBox(),
            ]);
            return !!requests && !!reply && requests.y + requests.height <= reply.y + 1;
          })
          .toBe(true);
        await expect(planBody).toHaveAttribute("tabindex", "0");
        await expect(planBody).toContainText("由待合入分支修正后重试");
        const wording = area.getByRole("button", { name: t.conversation.agentWording });
        await expect(wording).toHaveAttribute("aria-expanded", "false");
        await page.screenshot({ path: info.outputPath(`plan-${language}-${width}-${scheme}.png`) });
        await wording.focus();
        await page.keyboard.press("Enter");
        await expect(area.getByText("Implement this plan?")).toBeVisible();
        await page.keyboard.press("Enter");
        await expect(wording).toHaveAttribute("aria-expanded", "false");
        const revise = area.getByRole("button", { name: t.conversation.revise, exact: true });
        await revise.focus();
        await page.keyboard.press("Enter");
        await expect(
          area.getByRole("textbox", { name: t.conversation.revisePlaceholder }),
        ).toBeFocused();
        await page.screenshot({
          path: info.outputPath(`plan-revise-${language}-${width}-${scheme}.png`),
        });
        await assertLayout(page);
        await area.getByRole("button", { name: t.conversation.nextRequest }).click();
        await expect(area.getByRole("heading", { name: "Proposed plan" })).toBeVisible();
        const more = area.getByRole("button", { name: t.conversation.approvalMore });
        await more.focus();
        await page.keyboard.press("Enter");
        await expect(page.getByRole("menuitem", { name: "Yes, and use auto mode" })).toBeVisible();
        await assertLayout(page);
        await page.screenshot({
          path: info.outputPath(`claude-plan-options-${language}-${width}-${scheme}.png`),
        });
        await page.keyboard.press("Escape");
        await expect(more).toBeFocused();
        await area.getByRole("button", { name: t.conversation.revise, exact: true }).click();
        await expect(
          area.getByRole("textbox", { name: t.conversation.revisePlaceholder }),
        ).toBeFocused();
        await page.screenshot({
          path: info.outputPath(`claude-plan-revise-${language}-${width}-${scheme}.png`),
        });
        await assertLayout(page);
      });
    }
  }
}

for (const language of ["en", "zh-CN"] as const) {
  for (const stage of ["clarify", "implement"] as const) {
    test(`plan approval describes ${stage} in ${language}`, async ({ page }) => {
      const t = language === "en" ? en : zhCN;
      await stubLanguagePreference(page);
      await page.addInitScript(
        (value) => localStorage.setItem("stintwork.language", value),
        language,
      );
      const snapshot = structuredClone(dialogSnapshot);
      const item = snapshot.workItems[0];
      item.workflow = "feature";
      item.stage = stage;
      item.column = stage;
      const active = {
        ...recoveryStint("resumed"),
        id: "stage-plan",
        stage,
        workItem: item.slug,
        waiting: false,
        events: [
          {
            type: "permission_request" as const,
            requestId: "plan",
            toolCallId: "plan-tool",
            title: "Implement this plan?",
            kind: "switch_mode",
            automatic: false,
            details: JSON.stringify({ rawInput: { plan: "# Plan\nWrite the document." } }),
            options: [
              {
                optionId: "implement_plan",
                name: "Yes, implement this plan",
                kind: "allow_once" as const,
              },
            ],
          },
        ],
      };
      item.activeStint = active;
      item.stints = [summarizeStint(active)];
      await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
      let live = false;
      await page.routeWebSocket("**/api/live", (socket) => {
        live = true;
        socket.send(JSON.stringify(snapshot));
      });
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      await expect.poll(() => live).toBe(true);
      const area = page.getByRole("region", { name: t.needsYou.yourAttention, exact: true });
      await expect(
        area.getByRole("button", {
          name: stage === "clarify" ? t.conversation.writeDocuments : t.conversation.implement,
        }),
      ).toBeVisible();
      await expect(area.getByText("Yes, implement this plan")).toBeHidden();
      await area.getByText(t.conversation.agentWording).click();
      await expect(area.getByText("Yes, implement this plan")).toBeVisible();
    });
  }
}
