// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createAgentRegistry } from "@stintwork/agents";
import {
  createFakeAgentLauncher,
  fakeAgentProfiles,
  type FakeAgentStep,
} from "@stintwork/agents/testing";
import type { ProjectSnapshot, Stint, WorkItemChecks } from "@stintwork/core";
import {
  createCheckpoint,
  ensureWorktree,
  listWorkItemWorktrees,
  withRepoLock,
} from "@stintwork/git";
import * as gitOperations from "@stintwork/git";
import { afterEach, expect, test, vi } from "vitest";
import { createProjectServer } from "./index.js";

const fixtures: { parent: string; project: ReturnType<typeof createProjectServer> }[] = [];
const endpoint = "/api/work-items/first";
const finding =
  "## Finding\nAxis: Spec\nSeverity: minor\nPath: code.txt\nLine: 1\nTitle: Keep evidence\n### Body\nKeep the history visible.";
const handoff =
  "## Where I stopped\nFinished.\n## Unresolved\nNone\n## Suggested next\nShip the change.";
function git(root: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
async function write(root: string, path: string, text: string) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
}
async function fixture(script: readonly FakeAgentStep[] = [], handoffText = handoff) {
  const parent = await mkdtemp(join(tmpdir(), "stintwork-ship-"));
  const root = join(parent, "project");
  git(parent, "init", "--quiet", "--initial-branch=main", root);
  git(root, "config", "user.name", "Developer Tests");
  git(root, "config", "user.email", "tests@example.invalid");
  for (const [path, text] of Object.entries({
    "web/index.html": "<!doctype html><title>Stintwork</title>",
    "AGENTS.md": "Conventions\n",
    "GLOSSARY.md": "Original\n",
    ".gitignore": ".stintwork/local/\n",
    ".stintwork/config": "checks:\n  - name: Test\n    command: node check.cjs\n",
    "check.cjs": "console.log('passed');\n",
    ".scratch/first/spec.md": "# First\nShip locally.",
    ".scratch/first/issues/01-first.md": "# First ticket\nStatus: resolved\nBlocked by: none",
    ".scratch/first/workflow.yaml":
      "workflow: feature\nstage: review\nstages:\n  implement:\n    approved: {by: You, at: '2020-01-01T00:00:00Z', commit: base}\n",
    "code.txt": "base\n",
    "unrelated.txt": "base\n",
  }))
    await write(root, path, text);
  git(root, "add", ".");
  git(root, "commit", "--quiet", "-m", "Fixture");
  const worktree = await ensureWorktree(root, "first");
  await write(worktree.path, "code.txt", "work item\n");
  git(worktree.path, "add", "code.txt");
  git(worktree.path, "commit", "--quiet", "-m", "Work item");
  const project = createProjectServer(root, join(root, "web"), {
    agentRegistry: createAgentRegistry([
      { ...fakeAgentProfiles.codex, launch: createFakeAgentLauncher([]) },
    ]),
    handoffTimeoutMs: 3000,
    launchAgent: createFakeAgentLauncher(script, [], {
      afterTurnRequests: [
        [{ type: "message", text: handoffText }],
        [{ type: "message", text: finding }],
      ],
    }),
  });
  fixtures.push({ parent, project });
  return { root, worktree, project };
}
afterEach(async () => {
  for (const { parent, project } of fixtures.splice(0)) {
    await project.stop();
    await rm(parent, { recursive: true, force: true });
  }
});
function post(project: ReturnType<typeof createProjectServer>, path: string, body = {}) {
  return project.app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
async function snapshot(project: ReturnType<typeof createProjectServer>): Promise<ProjectSnapshot> {
  return (await project.app.request("/api/project")).json();
}
async function review(project: ReturnType<typeof createProjectServer>) {
  const response = await post(project, "/api/stints", { workItem: "first" });
  expect(response.status, await response.clone().text()).toBe(201);
  const { stint: started } = await response.json();
  let stint: Stint | undefined;
  await expect
    .poll(async () => {
      ({ stint } = await (await project.app.request(`/api/stints/${started.id}`)).json());
      return stint?.status;
    })
    .toBe("finished");
  return stint as Stint;
}
async function ready(project: ReturnType<typeof createProjectServer>) {
  const stint = await review(project);
  const id = stint.findings?.findings?.[0].id;
  expect(
    (
      await post(project, `${endpoint}/findings/decision`, {
        id,
        status: "accepted",
        reason: "History verified",
      })
    ).status,
  ).toBe(200);
  expect((await post(project, `${endpoint}/checks`)).status).toBe(202);
  await expect
    .poll(async () => {
      const result: WorkItemChecks = await (await project.app.request(`${endpoint}/checks`)).json();
      return result.checkExecution;
    })
    .toBeNull();
  const approval = await post(project, `${endpoint}/gates/review/approve`);
  expect(approval.status, await approval.clone().text()).toBe(200);
  return stint;
}
async function forceShip(worktree: { path: string }) {
  const head = git(worktree.path, "rev-parse", "HEAD");
  await write(
    worktree.path,
    ".scratch/first/workflow.yaml",
    `workflow: feature\nstage: ship\nstages:\n  implement:\n    approved: {by: You, at: '2020-01-01T00:00:00Z', commit: ${head}}\n`,
  );
  await createCheckpoint(worktree.path, {
    id: "fixture",
    workItem: "first",
    ticket: null,
    status: "finished",
  });
}

test("resolve conflicts starts a merge fix stint", async () => {
  const { root, worktree, project } = await fixture([
    { type: "write", path: "code.txt", content: "resolved\n" },
  ]);
  await forceShip(worktree);
  await write(root, "code.txt", "main change\n");
  git(root, "add", "code.txt");
  git(root, "commit", "-qm", "main change");
  const main = git(root, "rev-parse", "HEAD");
  const response = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(response.status, await response.clone().text()).toBe(200);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.some(
          (stint) => stint.kind === "fix" && stint.status === "finished",
        ),
      { timeout: 15000 },
    )
    .toBe(true);
  const log = git(worktree.path, "log", "--format=%P", "-1").split(" ");
  expect(log).toHaveLength(2);
  expect(log[1]).toBe(main);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.some(
          (stint) => stint.kind !== "fix" && stint.status === "finished",
        ),
      { timeout: 15000 },
    )
    .toBe(true);
  const item = (await snapshot(project)).workItems[0];
  expect(item.checks?.some((check) => check.commit && check.status === "passed")).toBe(true);
  expect(item.stages.implement.approved).toMatchObject({ by: "You" });
  const reviewStint = item.stints.find(
    (stint) => stint.kind !== "fix" && stint.status === "finished",
  );
  const fixStint = item.stints.find((stint) => stint.kind === "fix");
  const fixRecord = (await (await project.app.request(`/api/stints/${fixStint?.id}`)).json())
    .stint as Stint;
  const reviewRecord = (await (await project.app.request(`/api/stints/${reviewStint?.id}`)).json())
    .stint as Stint;
  expect(fixRecord.brief.prompt).toContain("Do not commit, abort, restart or stash the merge");
  expect(fixRecord.brief.prompt).toContain("code.txt");
  expect(reviewRecord.brief.prompt).toContain(`merge of main at ${main}`);
  const findingId = reviewStint?.findings?.findings?.[0].id;
  const decision = await post(project, `${endpoint}/findings/decision`, {
    id: findingId,
    status: "accepted",
    reason: "Reviewed",
  });
  expect(decision.status, await decision.clone().text()).toBe(200);
  const approval = await post(project, `${endpoint}/gates/review/approve`);
  expect(approval.status, await approval.clone().text()).toBe(200);
  const merged = await post(project, `${endpoint}/ship/merge-local`);
  expect(merged.status, await merged.clone().text()).toBe(200);
  expect(git(root, "show", "HEAD:code.txt")).toBe("resolved");
});

test("resolve conflicts refuses dirty worktrees", async () => {
  const { root, worktree, project } = await fixture();
  await forceShip(worktree);
  await write(root, "code.txt", "main change\n");
  git(root, "add", "code.txt");
  git(root, "commit", "-qm", "main");
  await write(worktree.path, "dirty", "dirty");
  const response = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(response.status).toBe(409);
  expect(await response.text()).toContain("ship.commitLocal");
});

test("unresolved markers fail the stint without a checkpoint", async () => {
  const { root, worktree, project } = await fixture();
  await forceShip(worktree);
  await write(root, "code.txt", "main change\n");
  git(root, "add", "code.txt");
  git(root, "commit", "-qm", "main change");
  const response = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(response.status, await response.clone().text()).toBe(200);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.find((s) => s.kind === "fix")?.status,
      { timeout: 15000 },
    )
    .toBe("failed");
  const fix = (await snapshot(project)).workItems[0].stints.find((s) => s.kind === "fix");
  expect(fix?.checkpointCommit).toBeNull();
  expect(git(worktree.path, "rev-parse", "MERGE_HEAD")).toBe(git(root, "rev-parse", "HEAD"));
});

test("resolve conflicts refuses when conflicts disappeared", async () => {
  const { project, worktree } = await fixture();
  await forceShip(worktree);
  const response = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(response.status).toBe(409);
  expect(await response.text()).toContain("ship.noConflicts");
});

test("unresolved handoff leaves the merge open without a checkpoint", async () => {
  const handoffText =
    "## Where I stopped\nStopped.\n## Unresolved\nNeed a decision.\n## Suggested next\nAsk the developer.";
  const { root, worktree, project } = await fixture(
    [{ type: "write", path: "code.txt", content: "resolved\n" }],
    handoffText,
  );
  await forceShip(worktree);
  await write(root, "code.txt", "main change\n");
  git(root, "add", "code.txt");
  git(root, "commit", "-qm", "main");
  const response = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(response.status, await response.clone().text()).toBe(200);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.find((s) => s.kind === "fix")?.status,
      { timeout: 15000 },
    )
    .toBe("finished");
  const item = (await snapshot(project)).workItems[0];
  expect(item.stints.find((s) => s.kind === "fix")?.checkpointCommit).toBeNull();
  expect(git(worktree.path, "rev-parse", "MERGE_HEAD")).toBe(git(root, "rev-parse", "HEAD"));
  expect(item.stints.filter((s) => s.kind !== "fix")).toHaveLength(0);
});

test("resolve conflicts refuses an already recorded pull request", async () => {
  const { root, worktree, project } = await fixture();
  const pr = {
    number: 12,
    url: "https://github.com/example/project/pull/12",
    repo: "example/project",
    remote: "origin",
    remoteUrl: "git@github.com:example/project.git",
    branch: "stintwork/first",
    base: "main",
    headCommit: "a".repeat(40),
  };
  await write(
    worktree.path,
    ".scratch/first/workflow.yaml",
    `workflow: feature\nstage: ship\npullRequest: ${JSON.stringify(pr)}\n`,
  );
  await createCheckpoint(worktree.path, {
    id: "fixture",
    workItem: "first",
    ticket: null,
    status: "finished",
  });
  await write(root, "code.txt", "main change\n");
  git(root, "add", "code.txt");
  git(root, "commit", "-qm", "main");
  const result = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(result.status).toBe(409);
  expect(await result.text()).toContain("ship.prExists");
});

test("resolve conflicts refuses an already merged work item", async () => {
  const { worktree, project } = await fixture();
  const merged = { at: "2026-10-28T10:00:00Z", commit: "a".repeat(40) };
  await write(
    worktree.path,
    ".scratch/first/workflow.yaml",
    `workflow: feature\nstage: ship\nmerged: ${JSON.stringify(merged)}\n`,
  );
  await createCheckpoint(worktree.path, {
    id: "fixture",
    workItem: "first",
    ticket: null,
    status: "finished",
  });
  const result = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(result.status).toBe(409);
  expect(await result.text()).toContain("workItem.shipped");
});
