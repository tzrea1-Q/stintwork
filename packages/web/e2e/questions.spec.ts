// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { questionsFromSchema, summarizeStint, type StintEvent } from "@stintwork/core";
import { codexSchema, claudeSchema } from "../../server/test/question-schemas";
import { en } from "../src/i18n/en";
import { zhCN } from "../src/i18n/zh-CN";
import { recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { assertLayout } from "./layout-check";
import { fixtureEvents } from "./timeline.fixture";
import { stubLanguagePreference } from "./support/language-preference";

test("three single-choice questions advance by click and send answers once", async ({ page }) => {
  // Starts a real project server and stint in the worker; allow for parallel load.
  test.slow();
  const { createFakeAgentLauncher } = await import("../../agents/src/testing");
  const { createProjectServer } = await import("../../server/src/index");
  const schema = {
    type: "object",
    required: ["first", "second", "third"],
    properties: {
      first: { type: "string", title: "First question", enum: ["Apple", "Pear"] },
      second: { type: "string", title: "Second question", enum: ["Tea", "Coffee"] },
      third: { type: "string", title: "Third question", enum: ["Red", "Blue"] },
    },
  };
  const parent = await mkdtemp(join(tmpdir(), "stintwork-e2e-questions-"));
  const root = join(parent, "project");
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", root]);
  for (const [path, text] of Object.entries({
    "AGENTS.md": "Rules",
    ".gitignore": ".stintwork/local/\n",
    ".scratch/first/spec.md": "# First",
    ".scratch/first/workflow.yaml":
      "workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n",
    ".scratch/first/issues/01-work.md": "# Work\nStatus: ready-for-agent\nBlocked by: none\n",
  })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  git("add", ".");
  git(
    "-c",
    "user.name=Tests",
    "-c",
    "user.email=tests@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "Fixture",
  );
  const answers = { first: "Apple", second: "Tea", third: "Red" };
  const project = createProjectServer(root, undefined, {
    launchAgent: createFakeAgentLauncher(
      [
        {
          type: "question",
          mode: "form",
          schema,
          expected: { action: "accept", content: answers },
          resultPath: "received-question.json",
        },
        { type: "end" },
      ],
      [],
      { expectElicitation: true },
    ),
  });
  try {
    const server = await project.start();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected TCP address");
    const response = await project.app.request("/api/stints", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workItem: "first", ticket: 1, agent: "codex" }),
    });
    expect(response.status).toBe(201);
    const { stint } = await response.json();
    const received: unknown[] = [];
    await page.route("**/api/stints/*/questions/*", async (route) => {
      received.push(route.request().postDataJSON());
      await route.continue();
    });
    await page.goto(`http://127.0.0.1:${address.port}/?view=pipeline&item=first`);
    const area = page.getByRole("region", { name: en.conversation.requests });
    await area.getByRole("radio", { name: "Apple" }).click();
    await area.getByRole("radio", { name: "Tea" }).click();
    await area.getByRole("radio", { name: "Red" }).click();
    await expect
      .poll(async () =>
        readFile(join(stint.worktree.path, "received-question.json"), "utf8").catch(() => ""),
      )
      .not.toBe("");
    expect(
      JSON.parse(await readFile(join(stint.worktree.path, "received-question.json"), "utf8")),
    ).toEqual({ action: "accept", content: answers });
    await page.waitForTimeout(300);
    expect(received).toEqual([{ answers }]);
  } finally {
    await project.stop();
    await rm(parent, { recursive: true, force: true });
  }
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
            requestId: "plan",
            toolCallId: "plan-tool",
            title: "Implement this plan?",
            kind: "switch_mode",
            details: JSON.stringify({ rawInput: { plan: "# Plan\nEdit the fixture." } }),
            automatic: false,
            options: [
              { optionId: "implement_plan", name: "Implement", kind: "allow_once" },
              { optionId: "revise_plan", name: "Revise", kind: "reject_once" },
            ],
          },
          request("codex", codexSchema),
          request("claude", claudeSchema),
        ];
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
        await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
        await page.goto(`/?view=pipeline&item=${item.slug}`);
        const conversation = page.getByRole("region", { name: t.conversation.title });
        const working = conversation.locator("[data-working-row]");
        await expect(working).toBeVisible();
        const questionRow = conversation
          .getByText(`${t.conversation.inputRequested} · Please choose`)
          .first();
        await expect(questionRow).toBeVisible();
        expect((await working.boundingBox())?.y).toBeLessThan(
          (await questionRow.boundingBox())?.y ?? 0,
        );
        const area = page.getByRole("region", { name: t.conversation.requests });
        await expect(area.getByText("Echo my answers (Recommended)")).toBeVisible();
        const composer = page.getByRole("group", { name: t.conversation.reply });
        await expect(composer.getByRole("textbox", { name: t.conversation.reply })).toBeVisible();
        await expect(composer.getByRole("button", { name: t.conversation.submit })).toBeDisabled();
        await expect(composer.getByRole("button", { name: t.conversation.stopTurn })).toBeVisible();
        await expect(area.getByRole("textbox")).toHaveCount(0);
        await expect(composer.getByRole("textbox")).toHaveAttribute(
          "placeholder",
          t.conversation.chooseOption,
        );
        await area.getByRole("radio", { name: t.conversation.other }).check();
        await composer.getByRole("textbox").fill("Custom answer");
        await expect(composer.getByRole("textbox")).toHaveValue("Custom answer");
        await expect(area.locator("kbd").first()).toHaveText("1");
        await area.getByRole("radio", { name: "Echo my answers (Recommended)" }).focus();
        await page.keyboard.press("Space");
        await expect(
          area.getByRole("radio", { name: "Echo my answers (Recommended)" }),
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
        await expect(area.getByText("Edit the fixture.")).toBeVisible();
        await page.screenshot({ path: info.outputPath(`plan-${language}-${width}-${scheme}.png`) });
        await assertLayout(page);
      });
    }
  }
}

for (const language of ["en", "zh-CN"] as const) {
  for (const stage of ["clarify", "implement"] as const) {
    test(`plan approval describes ${stage} in ${language}`, async ({ page }) => {
      const t = language === "en" ? en : zhCN;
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
      await page.routeWebSocket("**/api/live", (socket) => socket.send(JSON.stringify(snapshot)));
      await page.goto(`/?view=pipeline&item=${item.slug}`);
      const area = page.getByRole("region", { name: t.conversation.requests });
      await expect(
        area.getByRole("button", {
          name: stage === "clarify" ? t.conversation.writeDocuments : t.conversation.implement,
        }),
      ).toBeVisible();
      await expect(area.getByText("Yes, implement this plan")).toBeVisible();
    });
  }
}
