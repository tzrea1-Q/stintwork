// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, test } from "@playwright/test";
import type { ProjectSnapshot } from "@stintwork/core";
import { createCheckpoint, ensureWorktree } from "@stintwork/git";
import { createAgentRegistry } from "../../agents/src/index.js";
import { createFakeAgentLauncher, fakeAgentProfiles } from "../../agents/src/testing.js";
import { createProjectServer } from "../../server/src/index.js";
import { en } from "../src/i18n/en";

test("resolve two conflicts through a real server and ship", async ({ page }) => {
  test.setTimeout(60_000);
  const parent = await mkdtemp(join(tmpdir(), "stintwork-conflict-flow-"));
  const root = join(parent, "project");
  let project: ReturnType<typeof createProjectServer> | undefined;
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    }).trim();
  const write = async (base: string, path: string, value: string) => {
    await mkdir(dirname(join(base, path)), { recursive: true });
    await writeFile(join(base, path), value);
  };
  try {
    git(parent, "init", "-q", "--initial-branch=main", root);
    git(root, "config", "user.name", "Browser fixture");
    git(root, "config", "user.email", "e2e@example.invalid");
    for (const [path, text] of Object.entries({
      "AGENTS.md": "Conventions\n",
      "GLOSSARY.md": "Glossary\n",
      ".gitignore": ".stintwork/local/\n",
      ".stintwork/config": "checks:\n  - name: Test\n    command: node check.cjs\n",
      "check.cjs": "console.log('passed')\n",
      ".scratch/first/spec.md": "# First\nResolve both sides.",
      ".scratch/first/issues/01-first.md": "# Ticket\nStatus: resolved\nBlocked by: none\n",
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: ship\n",
      "one.txt": "base one\n",
      "two.txt": "base two\n",
    }))
      await write(root, path, text);
    git(root, "add", ".");
    git(root, "commit", "-qm", "base");
    const worktree = await ensureWorktree(root, "first");
    await write(worktree.path, "one.txt", "work one\n");
    await write(worktree.path, "two.txt", "work two\n");
    git(worktree.path, "add", "one.txt", "two.txt");
    git(worktree.path, "commit", "-qm", "work");
    const workCommit = git(worktree.path, "rev-parse", "HEAD");
    await write(
      worktree.path,
      ".scratch/first/workflow.yaml",
      `workflow: feature\nstage: ship\nstages:\n  implement:\n    approved: {by: Developer, at: '2020-01-01T00:00:00Z', commit: ${workCommit}}\n`,
    );
    await createCheckpoint(worktree.path, {
      id: "fixture",
      workItem: "first",
      ticket: null,
      status: "finished",
    });
    await write(root, "one.txt", "main one\n");
    await write(root, "two.txt", "main two\n");
    git(root, "add", "one.txt", "two.txt");
    git(root, "commit", "-qm", "main");
    const main = git(root, "rev-parse", "HEAD");
    const handoff =
      "## Where I stopped\nFinished.\n## Unresolved\nNone\n## Suggested next\nReview.";
    const first = createFakeAgentLauncher(
      [{ type: "write", path: "one.txt", content: "work one + main one\n" }],
      [],
      { afterTurnRequests: [[{ type: "message", text: handoff }]] },
    );
    const second = createFakeAgentLauncher(
      [
        { type: "expect-prompt", includes: "two.txt" },
        { type: "write", path: "two.txt", content: "work two + main two\n" },
      ],
      [],
      { afterTurnRequests: [[{ type: "message", text: handoff }]] },
    );
    const review = createFakeAgentLauncher([], [], {
      afterTurnRequests: [
        [{ type: "message", text: handoff }],
        [{ type: "message", text: "No findings" }],
      ],
    });
    let launches = 0;
    project = createProjectServer(root, undefined, {
      agentRegistry: createAgentRegistry([
        { ...fakeAgentProfiles.codex, launch: createFakeAgentLauncher([]) },
      ]),
      launchAgent: (options) =>
        ++launches === 1 ? first(options) : launches === 2 ? second(options) : review(options),
      handoffTimeoutMs: 3000,
      modelCatalogPath: join(parent, "model-catalog.json"),
      sourceConfirmationDirectory: join(parent, "confirmations"),
    });
    const server = await project.start();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected local server port");
    const url = `http://127.0.0.1:${address.port}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem("stintwork.language", "en");
      localStorage.setItem("stintwork.theme", "light");
    });
    await page.goto(`${url}/?view=pipeline&item=first`);
    const requests = page.getByRole("region", { name: en.conversation.requests });
    await requests.getByRole("button", { name: en.review.ship.local, exact: true }).click();
    const conflicts = requests.getByRole("region", { name: en.review.ship.conflicts });
    await expect(conflicts).toContainText("one.txt");
    await expect(conflicts).toContainText("two.txt");
    await conflicts.getByRole("button", { name: en.review.ship.resolveConflicts("Codex") }).click();
    const continueButton = requests.getByRole("button", {
      name: en.review.ship.conflictContinue("Codex"),
    });
    await expect(continueButton).toBeVisible();
    const remaining = requests.getByRole("region", { name: en.review.ship.conflicts });
    await expect(remaining.getByText("two.txt", { exact: true })).toBeVisible();
    await expect(remaining.getByText("one.txt", { exact: true })).toHaveCount(0);
    await continueButton.click();
    const snapshot = async () =>
      (await (await page.request.get(`${url}/api/project`)).json()) as ProjectSnapshot;
    await expect
      .poll(
        async () =>
          (await snapshot()).workItems[0].stints.some(
            (s) =>
              s.kind !== "fix" && s.status === "finished" && s.findings?.findings?.length === 0,
          ),
        { timeout: 20000 },
      )
      .toBe(true);
    const item = (await snapshot()).workItems[0];
    const fix = item.stints.find((s) => s.kind === "fix" && s.status === "finished");
    if (!fix?.checkpointCommit) throw new Error("Expected a merge checkpoint");
    const parents = git(worktree.path, "show", "-s", "--format=%P", fix.checkpointCommit).split(
      " ",
    );
    expect(parents).toHaveLength(2);
    expect(parents[1]).toBe(main);
    expect(item.checks?.some((check) => check.status === "passed")).toBe(true);
    await requests
      .getByRole("button", { name: en.conversation.closeStage.ready("Review") })
      .click();
    const card = requests.getByRole("region", { name: en.conversation.closeStage.title("Ship") });
    await card.getByRole("button", { name: en.conversation.closeStage.title("Ship") }).click();
    await requests.getByRole("button", { name: en.review.ship.local, exact: true }).click();
    await expect
      .poll(async () => (await snapshot()).workItems[0].merged?.commit, { timeout: 10000 })
      .toBeTruthy();
    expect(git(root, "show", "HEAD:one.txt")).toBe("work one + main one");
    expect(git(root, "show", "HEAD:two.txt")).toBe("work two + main two");
  } finally {
    await project?.stop();
    await rm(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
