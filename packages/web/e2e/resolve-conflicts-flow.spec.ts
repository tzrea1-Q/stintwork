// SPDX-License-Identifier: Apache-2.0
import { type ChildProcessWithoutNullStreams, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { expect as baseExpect, test } from "@playwright/test";
import type { ProjectSnapshot } from "@stintwork/core";
import { sourceNodeArgs } from "../../agents/src/source-node-args";
import { en } from "../src/i18n/en";

// Real stints, checks and merges run behind each step, so a loaded machine needs longer than the default.
const expect = baseExpect.configure({ timeout: 30_000 });

type Fixture = { url: string; root: string; worktree: string; main: string };
async function ready(
  child: ChildProcessWithoutNullStreams,
  errors: () => string,
): Promise<Fixture> {
  return new Promise((resolve, reject) => {
    let pending = "";
    const onExit = (code: number | null, signal: NodeJS.Signals | null) =>
      reject(new Error(`Conflict server exited before ready (${code ?? signal}): ${errors()}`));
    child.once("close", onExit);
    child.once("error", reject);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      pending += chunk;
      let newline = pending.indexOf("\n");
      while (newline >= 0) {
        const line = pending.slice(0, newline);
        pending = pending.slice(newline + 1);
        try {
          const value: unknown = JSON.parse(line);
          if (
            value &&
            typeof value === "object" &&
            ["url", "root", "worktree", "main"].every(
              (key) => typeof (value as Record<string, unknown>)[key] === "string",
            )
          ) {
            child.removeListener("close", onExit);
            resolve(value as Fixture);
            return;
          }
        } catch {
          /* Ignore non-JSON diagnostic lines. */
        }
        newline = pending.indexOf("\n");
      }
    });
  });
}
async function stop(child: ChildProcessWithoutNullStreams) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  const timeout = setTimeout(() => child.kill("SIGKILL"), 10_000);
  try {
    await exited;
  } finally {
    clearTimeout(timeout);
  }
}

test("resolve two conflicts through a real server and ship", async ({ page }) => {
  test.setTimeout(120_000);
  const child = spawn(
    process.execPath,
    sourceNodeArgs(fileURLToPath(new URL("./support/conflict-flow-server.ts", import.meta.url))),
    { stdio: "pipe" },
  );
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    }).trim();
  try {
    const { url, root, worktree, main } = await ready(child, () => stderr);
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
        { timeout: 60_000 },
      )
      .toBe(true);
    const item = (await snapshot()).workItems[0];
    const fix = item.stints.find((s) => s.kind === "fix" && s.status === "finished");
    if (!fix?.checkpointCommit) throw new Error("Expected a merge checkpoint");
    const parents = git(worktree, "show", "-s", "--format=%P", fix.checkpointCommit).split(" ");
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
      .poll(async () => (await snapshot()).workItems[0].merged?.commit, { timeout: 30_000 })
      .toBeTruthy();
    expect(git(root, "show", "HEAD:one.txt")).toBe("work one + main one");
    expect(git(root, "show", "HEAD:two.txt")).toBe("work two + main two");
  } finally {
    await stop(child);
  }
});
