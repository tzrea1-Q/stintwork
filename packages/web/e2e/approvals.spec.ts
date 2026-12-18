// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Locator } from "@playwright/test";
import { questionsFromSchema, summarizeStint, type Stint, type StintEvent } from "@stintwork/core";
import { largeRequestFixture } from "./requests.fixture";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { assertLayout } from "./layout-check";
import { stubLanguagePreference } from "./support/language-preference";
async function expectHittableInsideSection(control: Locator) {
  await expect(control).toBeEnabled();
  await expect
    .poll(() =>
      control.evaluate((element) => {
        const area = element.closest<HTMLElement>("[data-request-section]");
        if (!area) return false;
        const target = element.getBoundingClientRect();
        const bounds = area.getBoundingClientRect();
        const hit = document.elementFromPoint(
          target.left + target.width / 2,
          target.top + target.height / 2,
        );
        return (
          target.width > 0 &&
          target.height > 0 &&
          target.top >= bounds.top - 1 &&
          target.bottom <= bounds.bottom + 1 &&
          target.left >= bounds.left - 1 &&
          target.right <= bounds.right + 1 &&
          !!hit &&
          (hit === element || element.contains(hit))
        );
      }),
    )
    .toBe(true);
}

async function expectBannerInsets(area: Locator, required = false) {
  const rows = await area
    .locator(
      "[data-composer-banner-row], [data-composer-question-header], [data-composer-banner-revise]",
    )
    .evaluateAll((elements) =>
      elements.flatMap((element) => {
        const surface = element.closest<HTMLElement>("[data-composer-banner-surface]");
        const row = element.getBoundingClientRect();
        if (!surface || !row.width || !row.height) return [];
        const bounds = surface.getBoundingClientRect();
        const pseudo = getComputedStyle(element, "::before");
        const hasBackdrop = pseudo.content !== "none" && pseudo.content !== "normal";
        const left = hasBackdrop ? row.left + Number.parseFloat(pseudo.left) : row.left;
        const right = hasBackdrop ? row.right - Number.parseFloat(pseudo.right) : row.right;
        return [
          {
            leftInset: left - bounds.left,
            rightInset: bounds.right - right,
            topInset: row.top - bounds.top,
            topRadius: element.matches(
              "[data-composer-banner-row], [data-composer-question-header]",
            )
              ? Number.parseFloat(getComputedStyle(element).borderTopLeftRadius)
              : null,
            expectedRadius:
              Number.parseFloat(getComputedStyle(document.documentElement).fontSize) - 1,
          },
        ];
      }),
    );
  if (required) expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    expect(row.leftInset).toBeGreaterThanOrEqual(0.95);
    expect(row.rightInset).toBeGreaterThanOrEqual(0.95);
    expect(row.topInset).toBeGreaterThanOrEqual(0.95);
    if (row.topRadius !== null) expect(row.topRadius).toBeCloseTo(row.expectedRadius, 1);
  }
}

const gl = { before: "# Glossary\n\nBefore\n", after: "# Glossary\n\nAfter\n" };
for (const language of ["en", "zh-CN"] as const)
  for (const w of [1440, 1024, 768, 390] as const)
    for (const state of [
      "ready",
      "details",
      "approving",
      "failed",
      "recovery",
      "blocked",
      "stopped",
      "permission",
      "long",
      "plan",
      "question",
    ] as const)
      for (const scheme of state === "ready" || state === "details" || state === "permission"
        ? (["light", "dark"] as const)
        : (["light"] as const))
        test(`${state} ${w} ${language} ${scheme}`, async ({ page }) => {
          const t = language === "en" ? en : zhCN;
          await page.setViewportSize({ width: w, height: w === 390 ? 844 : 700 });
          await page.addInitScript(
            ({ language, scheme }) => {
              localStorage.setItem("stintwork.language", language);
              localStorage.setItem("stintwork.theme", scheme);
            },
            { language, scheme },
          );
          await stubLanguagePreference(page, language);
          const { snapshot, active } = largeRequestFixture();
          const item = snapshot.workItems[0];
          item.workflow = "feature";
          item.stage = "clarify";
          item.column = "clarify";
          item.title = "导出对话为 Markdown";
          const stopped = state === "stopped";
          let events: StintEvent[] = active.events.filter(
            (e) =>
              e.type !== "permission_request" &&
              e.type !== "developer_message" &&
              e.type !== "question_request",
          );
          const perm = (
            extra: Partial<Extract<StintEvent, { type: "permission_request" }>>,
          ): Extract<StintEvent, { type: "permission_request" }> => ({
            type: "permission_request",
            requestId: "p1",
            logicalRequestId: "l1",
            toolCallId: "t1",
            attemptId: "current",
            binding: "live",
            automatic: false,
            raisedAt: "2026-10-26T10:00:02Z",
            kind: "execute",
            title: "Run command",
            options: [
              { optionId: "y", kind: "allow_once", name: "Yes, proceed" },
              { optionId: "a", kind: "allow_always", name: "Yes, always" },
              { optionId: "n", kind: "reject_once", name: "No" },
            ],
            ...extra,
          });
          if (state === "permission" || state === "long") {
            const command =
              state === "long"
                ? "git apply <<'PATCH'\n" + "x".repeat(40000) + "\nPATCH"
                : "pnpm --filter @stintwork/web test src/export-conversation.test.ts";
            events = [
              ...events,
              {
                type: "message",
                id: "m9",
                text: "我先应用这份改动，然后运行检查。",
              },
              {
                type: "tool_call",
                toolCallId: "t1",
                kind: "execute",
                title: command.slice(0, 80),
              },
              perm({ details: JSON.stringify({ rawInput: { command } }) }),
            ];
          }
          if (state === "plan")
            events = [
              ...events,
              perm({
                kind: "switch_mode",
                toolCallId: "plan-review-1",
                title: "Implement this plan?",
                options: [
                  { optionId: "implement_plan", kind: "allow_once", name: "Implement" },
                  { optionId: "revise_plan", kind: "reject_once", name: "Revise" },
                ],
                details: JSON.stringify({
                  rawInput: {
                    plan: "# Plan\n\n## 目标\n\n把一个工作项的对话导出为 Markdown 文件。\n\n1. 新增 ADR 0032。\n2. 更新 GLOSSARY.md。\n3. 说明导出时如何处理附件与命令输出。\n\n- 保留代码块\n- 保留表格",
                  },
                }),
              }),
            ];
          if (state === "question")
            events = [
              ...events,
              {
                type: "question_request",
                requestId: "q1",
                message: "需要你的回答",
                schema: {
                  type: "object",
                  properties: {
                    fmt: { type: "string", title: "Format?", enum: ["Markdown", "JSON"] },
                  },
                  required: ["fmt"],
                },
                questions: questionsFromSchema({
                  type: "object",
                  properties: {
                    fmt: { type: "string", title: "Format?", enum: ["Markdown", "JSON"] },
                  },
                  required: ["fmt"],
                }),
              },
            ];
          const stint: Stint = {
            ...active,
            stage: "clarify",
            ticket: null,
            waiting: !["permission", "long", "plan", "question"].includes(state),
            status: stopped ? "stopped" : "running",
            endedAt: stopped ? "2026-10-26T11:00:00Z" : null,
            checkpointCommit: stopped ? "abcdef" : null,
            handoff: {
              stint: active.id,
              agent: active.agent,
              stoppedAt: "Done",
              unresolved: "",
              nextStep:
                "在规格阶段根据 ADR 0032 写出导出功能的规格，包括文件命名、附件处理和错误提示。",
            },
            events,
          };
          item.hasCloseStageProgress = state === "failed" || state === "recovery";
          item.recoveryCleanupBlocked = state === "recovery";
          item.activeStint = stopped ? null : stint;
          item.stints = [summarizeStint(stint)];
          await page.route("**/api/project", (r) => r.fulfill({ json: snapshot }));
          await page.route("**/api/stints/large-live", (r) => r.fulfill({ json: { stint } }));
          await page.route("**/api/agents/models", (r) => r.fulfill({ json: { agents: {} } }));
          await page.route("**/api/work-items/*/close-stage", async (r) => {
            if (r.request().method() === "POST") {
              await new Promise(() => {});
              return;
            }
            await r.fulfill({
              json: {
                stage: "clarify",
                nextStage: "spec",
                canClose: state !== "recovery",
                blockers: state === "blocked" ? ["agent-working"] : [],
                proposals: ["ready", "approving", "recovery"].includes(state)
                  ? []
                  : [
                      { path: "GLOSSARY.md", kind: "modified", hash: "a".repeat(64), ...gl },
                      {
                        path: "docs/adr/0032-export-conversations-as-markdown-files.md",
                        kind: "added",
                        hash: "b".repeat(64),
                        before: null,
                        after: "# 0032 导出对话\n\n我们把对话导出为 Markdown。\n",
                      },
                    ],
                unresolved:
                  state === "details"
                    ? "- 附件是否需要一起导出？\n- 超过 10 MB 的对话要不要拆分？"
                    : null,
                ...(state === "recovery"
                  ? {
                      recoveryCleanupReason:
                        "The recorded process 4312 could not be verified.\nCheck it and retry.",
                    }
                  : {}),
                ...(state === "failed"
                  ? {
                      progress: {
                        decisions: {},
                        unresolvedConfirmed: false,
                        steps: [
                          { id: "handoff", status: "done" },
                          { id: "checkpoint", status: "failed", error: "no-checkpoint" },
                          { id: "memory", status: "pending" },
                          { id: "approval", status: "pending" },
                        ],
                      },
                    }
                  : {}),
              },
            });
          });
          let live = false;
          await page.routeWebSocket("**/api/live", (s) => {
            live = true;
            s.send(JSON.stringify(snapshot));
          });
          await page.goto(`/?view=pipeline&item=${item.slug}`);
          await expect.poll(() => live).toBe(true);
          const area = page.getByRole("region", { name: t.conversation.requests });
          const stage = area.getByRole("region", {
            name: t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"),
          });
          if (["details", "blocked", "approving"].includes(state)) {
            await stage
              .getByRole("button", {
                name: t.conversation.closeStage.title(language === "en" ? "Spec" : "规格"),
              })
              .click();
          }
          if (state === "details") await stage.getByRole("button", { name: /GLOSSARY/ }).click();
          const dock = page.getByRole("region", { name: t.needsYou.yourAttention, exact: true });
          const primary =
            state === "permission" || state === "long"
              ? page
                  .getByRole("region", { name: t.conversation.title })
                  .locator("[data-permission-id]")
                  .first()
                  .getByRole("button", { name: t.conversation.permissionApprove, exact: true })
              : state === "plan"
                ? dock.getByRole("button", { name: t.conversation.writeDocuments, exact: true })
                : state === "question"
                  ? dock.getByRole("button", { name: t.conversation.submit, exact: true })
                  : stage.locator("[data-request-actions] button").last();
          if (state === "plan" || state === "permission" || state === "long")
            await primary.scrollIntoViewIfNeeded();
          await expect(primary).toBeVisible();
          const bounds = await primary.boundingBox();
          expect(
            bounds &&
              bounds.x >= 0 &&
              bounds.y >= 0 &&
              bounds.x + bounds.width <= w &&
              bounds.y + bounds.height <= (w === 390 ? 844 : 700),
          ).toBeTruthy();
          await expectBannerInsets(area, state !== "permission" && state !== "long");
          const composer = page.getByRole("group", { name: t.conversation.reply });
          if (state !== "stopped") {
            await expect(composer).toBeVisible();
            const box = await composer.boundingBox();
            expect(box && box.y >= 0 && box.y + box.height <= (w === 390 ? 844 : 700)).toBeTruthy();
            const areaBox = await area.boundingBox();
            if (box && areaBox) expect(areaBox.y + areaBox.height).toBeLessThanOrEqual(box.y + 1);
          }
          if (state === "details" || state === "failed") {
            const inner = await area
              .locator("[data-banner-scroll], [data-request-body]")
              .evaluateAll((nodes) =>
                nodes.map((node) => ({
                  overflow: getComputedStyle(node).overflowY,
                  maxHeight: getComputedStyle(node).maxHeight,
                })),
              );
            expect(
              inner.every((style) => style.overflow === "visible" && style.maxHeight === "none"),
            ).toBe(true);
            const header = await primary.evaluate((node) => {
              const surface = node.closest<HTMLElement>("[data-composer-banner-surface]");
              const row =
                node.closest<HTMLElement>("[data-composer-banner-row]") ??
                surface?.querySelector<HTMLElement>("[data-composer-banner-row]");
              if (!row || !surface) return null;
              const style = getComputedStyle(row);
              const outline = surface.querySelector<HTMLElement>(
                "[data-slot=composer-banner-outline]",
              );
              const outlineStyle = outline && getComputedStyle(outline);
              return {
                outline: outlineStyle && [
                  outlineStyle.borderTopWidth,
                  outlineStyle.borderRightWidth,
                  outlineStyle.borderBottomWidth,
                  outlineStyle.borderLeftWidth,
                  outlineStyle.pointerEvents,
                ],
                position: style.position,
                background: style.backgroundColor,
                surface: getComputedStyle(surface, "::before").backgroundColor,
                image: style.backgroundImage,
              };
            });
            expect(header?.outline).toEqual(["1px", "1px", "1px", "1px", "none"]);
            expect(header?.position).toBe("sticky");
            expect(header?.background).toBe(header?.surface);
            expect(header?.image).toContain("linear-gradient");
            await area.evaluate((node) => {
              node.scrollTop = node.scrollHeight;
            });
            await expectHittableInsideSection(primary);
            await expectBannerInsets(area, true);
          }
          if (state === "plan") {
            const surface = dock.locator("xpath=ancestor::*[@data-composer-banner-surface][1]");
            const outline = surface.locator('[data-slot="composer-banner-outline"]');
            const outlineStyle = await outline.evaluate((node) => {
              const style = getComputedStyle(node);
              return [
                style.borderTopWidth,
                style.borderRightWidth,
                style.borderBottomWidth,
                style.borderLeftWidth,
                style.pointerEvents,
              ];
            });
            expect(outlineStyle).toEqual(["1px", "1px", "1px", "1px", "none"]);
            const scroll = dock.locator("[data-request-scroll]");
            const actions = dock.locator("[data-request-actions]");
            expect(await scroll.evaluate((node) => getComputedStyle(node).overflowY)).toBe("auto");
            expect(
              await scroll.evaluate(
                (node, action) => node.contains(action),
                await actions.elementHandle(),
              ),
            ).toBe(false);
            await expectHittableInsideSection(primary);
            await expectBannerInsets(area, true);
            const body = area.getByRole("region", { name: t.conversation.planContent });
            await expect(body).toHaveAttribute("tabindex", "0");
            const bodyStyle = await body.evaluate((node) => ({
              overflow: getComputedStyle(node).overflowY,
              maxHeight: getComputedStyle(node).maxHeight,
            }));
            expect(bodyStyle.overflow).toBe("auto");
            expect(bodyStyle.maxHeight).not.toBe("none");
            await area.getByRole("button", { name: t.conversation.revise, exact: true }).click();
            const revise = area.getByRole("textbox", { name: t.conversation.revisePlaceholder });
            await expectHittableInsideSection(revise);
            const row = area.locator("[data-composer-banner-revise]");
            const style = await row.evaluate((node) => ({
              position: getComputedStyle(node).position,
              paddingBottom: getComputedStyle(node).paddingBottom,
            }));
            expect(style.position).toBe("relative");
            expect(style.paddingBottom).toBe("8px");
            const bodyBox = await scroll.boundingBox();
            const rowBox = await row.boundingBox();
            expect(bodyBox && rowBox && bodyBox.y + bodyBox.height <= rowBox.y + 1).toBeTruthy();
          }
          await assertLayout(page);
        });

for (const [width, height] of [
  [390, 844],
  [1440, 600],
] as const) {
  test(`stacked plan and stage controls remain reachable at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await stubLanguagePreference(page, "en");
    const { snapshot, active } = largeRequestFixture();
    const item = snapshot.workItems[0];
    item.workflow = "feature";
    item.stage = "clarify";
    item.column = "clarify";
    item.hasCloseStageProgress = true;
    const schema = {
      type: "object",
      properties: { choice: { type: "string", title: "Choose", enum: ["A", "B"] } },
      required: ["choice"],
    };
    const events: StintEvent[] = [
      {
        type: "question_request",
        requestId: "q",
        message: "Choose",
        schema,
        questions: questionsFromSchema(schema),
      },
      {
        type: "permission_request",
        requestId: "plan",
        toolCallId: "plan-tool",
        title: "Implement this plan?",
        kind: "switch_mode",
        automatic: false,
        options: [
          { optionId: "implement_plan", kind: "allow_once", name: "Implement" },
          { optionId: "revise_plan", kind: "reject_once", name: "Revise" },
        ],
        details: JSON.stringify({
          rawInput: { plan: `# Plan\n\n${"A detailed plan.\n\n".repeat(40)}` },
        }),
      },
    ];
    const stint: Stint = { ...active, stage: "clarify", ticket: null, waiting: true, events };
    item.activeStint = stint;
    item.stints = [summarizeStint(stint)];
    let approvals = 0;
    const planActions: string[] = [];
    await page.route("**/api/project", (route) => route.fulfill({ json: snapshot }));
    let live = false;
    await page.routeWebSocket("**/api/live", (socket) => {
      live = true;
      socket.send(JSON.stringify(snapshot));
    });
    await page.route("**/api/work-items/*/close-stage", (route) => {
      if (route.request().method() === "POST") {
        approvals++;
        return route.fulfill({ status: 409, json: { code: "close-failed" } });
      }
      return route.fulfill({
        json: {
          canClose: true,
          blockers: [],
          unresolved: null,
          proposals: [{ path: "GLOSSARY.md", kind: "modified", hash: "a".repeat(64), ...gl }],
        },
      });
    });
    await page.route("**/api/stints/*/plans/plan", (route) => {
      planActions.push(route.request().postDataJSON().action);
      return route.fulfill({ status: 409, json: {} });
    });
    await page.goto(`/?view=pipeline&item=${item.slug}`);
    await expect.poll(() => live).toBe(true);
    const area = page.getByRole("region", { name: en.conversation.requests });
    await area.getByRole("button", { name: en.conversation.nextRequest }).click();
    const stage = area.getByRole("region", { name: en.conversation.closeStage.title("Spec") });
    const plan = area.getByRole("region", { name: en.conversation.plan });
    const composer = page.getByRole("group", { name: en.conversation.reply });
    await expect
      .poll(async () => {
        const [requests, reply] = await Promise.all([area.boundingBox(), composer.boundingBox()]);
        return requests && reply ? Math.abs(requests.y + requests.height - reply.y) : Infinity;
      })
      .toBeLessThanOrEqual(1);
    await expect(stage.getByRole("checkbox", { name: "GLOSSARY.md" })).toBeAttached();
    await expect(plan.getByText("A detailed plan.").first()).toBeAttached();
    const planBody = plan.getByRole("region", { name: en.conversation.planContent });
    const planScroll = plan.locator("[data-request-scroll]");
    expect(await planScroll.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    await planBody.focus();
    await page.keyboard.press("End");
    await expect
      .poll(
        async () =>
          (await planScroll.evaluate((node) => node.scrollTop)) +
          (await planBody.evaluate((node) => node.scrollTop)),
      )
      .toBeGreaterThan(0);
    await planScroll.evaluate((node) => {
      node.scrollTop = 0;
    });
    await planBody.evaluate((node) => {
      node.scrollTop = 0;
    });
    expect(await planScroll.evaluate((node) => getComputedStyle(node).overflowY)).toBe("auto");
    await expectBannerInsets(area, true);
    const verifyVisible = async (control: Locator) => {
      await control.scrollIntoViewIfNeeded();
      const box = await control.boundingBox();
      const composerBox = await composer.boundingBox();
      const areaBox = await area.boundingBox();
      expect(
        box &&
          composerBox &&
          areaBox &&
          box.y >= areaBox.y - 1 &&
          box.y + box.height <= Math.min(areaBox.y + areaBox.height, composerBox.y) + 1,
      ).toBeTruthy();
    };
    await planScroll.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await expectHittableInsideSection(
      plan.getByRole("button", { name: en.conversation.writeDocuments }),
    );
    await plan.getByRole("button", { name: en.conversation.revise, exact: true }).click();
    await expectHittableInsideSection(
      plan.getByRole("textbox", { name: en.conversation.revisePlaceholder }),
    );
    await expect
      .poll(async () => {
        const [field, reply] = await Promise.all([
          plan.getByRole("textbox", { name: en.conversation.revisePlaceholder }).boundingBox(),
          composer.boundingBox(),
        ]);
        return !!field && !!reply && field.y + field.height <= reply.y + 1;
      })
      .toBe(true);
    await plan.getByRole("button", { name: en.conversation.nextRequest }).scrollIntoViewIfNeeded();
    await expectHittableInsideSection(
      plan.getByRole("button", { name: en.conversation.nextRequest }),
    );
    await expectBannerInsets(area, true);
    const reviseStyle = await plan.locator("[data-composer-banner-revise]").evaluate((node) => ({
      position: getComputedStyle(node).position,
      paddingBottom: getComputedStyle(node).paddingBottom,
    }));
    expect(reviseStyle.position).toBe("relative");
    expect(reviseStyle.paddingBottom).toBe("8px");
    const previous = area.getByRole("button", { name: en.conversation.previousRequest });
    await verifyVisible(previous);
    await previous.click();
    const next = area.getByRole("button", { name: en.conversation.nextRequest });
    await verifyVisible(next);
    await next.click();
    const details = stage.getByRole("button", { name: /^Details/ });
    await verifyVisible(details);
    await details.click();
    await details.click();
    const checkbox = stage.getByRole("checkbox", { name: "GLOSSARY.md" });
    await verifyVisible(checkbox);
    await checkbox.uncheck();
    await checkbox.check();
    const approve = stage.getByRole("button", { name: en.conversation.closeStage.title("Spec") });
    await verifyVisible(approve);
    await approve.click();
    await expect.poll(() => approvals).toBe(1);
    const planText = plan.getByText("A detailed plan.").first();
    await verifyVisible(planText);
    const wording = plan.getByRole("button", { name: en.conversation.agentWording });
    await verifyVisible(wording);
    await wording.click();
    await expect(plan.getByText("Implement this plan?")).toBeVisible();
    await plan.getByRole("button", { name: en.conversation.revise, exact: true }).click();
    const revision = plan.getByRole("textbox", { name: en.conversation.revisePlaceholder });
    await verifyVisible(revision);
    await revision.fill("Change the plan");
    const revise = plan.getByRole("button", { name: en.conversation.revise, exact: true });
    await verifyVisible(revise);
    await revise.click();
    await expect.poll(() => planActions).toContain("revise");
    const implement = plan.getByRole("button", { name: en.conversation.writeDocuments });
    await verifyVisible(implement);
    await implement.click();
    await expect.poll(() => planActions).toContain("implement");
    const composerBox = await composer.boundingBox();
    expect(composerBox && composerBox.y + composerBox.height <= height).toBeTruthy();
    await assertLayout(page);
  });
}
