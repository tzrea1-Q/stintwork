// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type AgentLauncher,
  createAgentRegistry,
  readExecutableIdentity,
  type AgentPreparationOptions,
} from "@stintwork/agents";
import {
  createFakeAgentLauncher,
  type FakeAgentStep,
  fakeAgentProfiles,
} from "@stintwork/agents/testing";
import type { ProjectSnapshot, Stint } from "@stintwork/core";
import { createCheckpoint, ensureWorktree } from "@stintwork/git";
import { afterEach, expect, test } from "vitest";
import { createProjectServer } from "./index.js";
import { writeCloseProgress, type CloseProgress } from "./close-stage-progress.js";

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
async function fixture(
  script: readonly FakeAgentStep[] = [],
  handoffText = handoff,
  launcher?: AgentLauncher,
  extra?: Parameters<typeof createProjectServer>[2],
) {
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
    "code2.txt": "base two\n",
    "unrelated.txt": "base\n",
  }))
    await write(root, path, text);
  git(root, "add", ".");
  git(root, "commit", "--quiet", "-m", "Fixture");
  const worktree = await ensureWorktree(root, "first");
  await write(worktree.path, "code.txt", "work item\n");
  await write(worktree.path, "code2.txt", "work item two\n");
  git(worktree.path, "add", "code.txt", "code2.txt");
  git(worktree.path, "commit", "--quiet", "-m", "Work item");
  const project = createProjectServer(root, join(root, "web"), {
    agentRegistry: createAgentRegistry([
      { ...fakeAgentProfiles.codex, launch: createFakeAgentLauncher([]) },
    ]),
    handoffTimeoutMs: 3000,
    sourceConfirmationDirectory: join(parent, "confirmations"),
    modelCatalogPath: join(parent, "models.json"),
    launchAgent:
      launcher ??
      createFakeAgentLauncher(script, [], {
        afterTurnRequests: [
          [{ type: "message", text: handoffText }],
          [{ type: "message", text: finding }],
        ],
      }),
    ...extra,
  });
  fixtures.push({ parent, project });
  return { root, worktree, project };
}

test("a warm agent without a record starts a conflict fix after relaunch", async () => {
  const selection = {
    agent: "codex" as const,
    source: "installed" as const,
    reason: "compatible" as const,
    adapterVersion: "1",
    cacheKey: "a".repeat(64),
    lockDigest: "b".repeat(64),
    executable: {
      path: process.execPath,
      identity: readExecutableIdentity(process.execPath)?.identity ?? "test",
      version: "1",
    },
    adapterEntry: "/fixture/adapter.js",
  };
  const prepareAgent = async (options: AgentPreparationOptions) => {
    await options.beforeUseCached?.(
      { ...selection, phase: "selected" },
      options.signal ?? new AbortController().signal,
    );
    return selection;
  };
  const { root, worktree, project } = await fixture(
    [{ type: "write", path: "code.txt", content: "resolved\n" }],
    handoff,
    undefined,
    { prepareAgent },
  );
  await forceShip(worktree);
  await write(root, "code.txt", "main change\n");
  git(root, "add", "code.txt");
  git(root, "commit", "-qm", "main change");
  await project.stop();
  const tracked = fixtures[fixtures.length - 1];
  const restarted = createProjectServer(root, join(root, "web"), {
    sourceConfirmationDirectory: join(tracked.parent, "confirmations"),
    modelCatalogPath: join(tracked.parent, "models.json"),
    prepareAgent,
    agentRegistry: createAgentRegistry([
      {
        ...fakeAgentProfiles.codex,
        availability: { available: false, canStart: true, kind: "not-prepared" },
        launch: createFakeAgentLauncher([]),
      },
    ]),
    // The fixture's adapter does not exist; run the fake agent in its place.
    launchAgent: (options) =>
      createFakeAgentLauncher([{ type: "write", path: "code.txt", content: "resolved\n" }])({
        ...options,
        preparedAgent: undefined,
      }),
  });
  tracked.project = restarted;
  const response = await post(restarted, `${endpoint}/ship/resolve-conflicts`);
  expect(response.status, await response.clone().text()).toBe(200);
  await expect
    .poll(
      async () => (await (await restarted.app.request(`${endpoint}/next-start`)).json())?.state,
      { timeout: 15000 },
    )
    .toBe("started");
  expect(
    JSON.parse(
      await readFile(join(tracked.parent, "confirmations/source-confirmations.json"), "utf8"),
    ),
  ).toHaveLength(1);
});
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
async function forceShip(worktree: { path: string }, reviewApproved = false) {
  const head = git(worktree.path, "rev-parse", "HEAD");
  await write(
    worktree.path,
    ".scratch/first/workflow.yaml",
    `workflow: feature\nstage: ship\nstages:\n  implement:\n    approved: {by: You, at: '2020-01-01T00:00:00Z', commit: ${head}}\n${reviewApproved ? `  review:\n    approved: {by: You, at: '2020-01-01T00:00:00Z', commit: ${head}}\n` : ""}`,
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
  await forceShip(worktree, true);
  await write(root, "code.txt", "main change\n");
  git(root, "add", "code.txt");
  git(root, "commit", "-qm", "main change");
  for (let index = 0; index < 61; index++)
    git(root, "commit", "--allow-empty", "-qm", `main extra ${index}`);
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
  expect(fixRecord.brief.prompt).toContain("2 commits omitted.");
  expect(fixRecord.brief.prompt).toContain("main extra 60");
  expect(fixRecord.brief.prompt).not.toContain("main extra 0");
  expect(reviewRecord.brief.prompt).toContain(`merge of main at ${main}`);
  const findingId = reviewStint?.findings?.findings?.[0].id;
  const stale: CloseProgress = {
    workItem: "first",
    stage: "review",
    stintId: reviewStint?.id ?? "",
    decisions: {},
    previewHashes: {},
    unresolvedConfirmed: false,
    steps: (["handoff", "checkpoint", "memory", "approval"] as const).map((id) => ({
      id,
      status: "done" as const,
    })),
    startedAt: "2020-01-01T00:00:00Z",
    updatedAt: "2020-01-01T00:00:00Z",
  };
  writeCloseProgress(root, stale);
  expect(
    (await (await project.app.request(`${endpoint}/close-stage`)).json()).progress,
  ).toBeUndefined();
  writeCloseProgress(root, stale);
  expect((await snapshot(project)).workItems[0].hasCloseStageProgress).toBe(false);
  writeCloseProgress(root, stale);
  const beforeApproval = git(worktree.path, "rev-parse", "HEAD");
  const preview = await (await project.app.request(`${endpoint}/close-stage`)).json();
  const approval = await post(project, `${endpoint}/close-stage`, {
    decisions: {},
    previewHashes: Object.fromEntries(
      preview.proposals.map((p: { path: string; hash: string }) => [p.path, p.hash]),
    ),
    unresolvedConfirmed: true,
    confirmedUnresolvedItems: preview.unresolvedItems,
    acceptRemaining: { findings: [findingId], riskyPaths: [] },
  });
  expect(approval.status, await approval.clone().text()).toBe(200);
  const approved = (await snapshot(project)).workItems[0];
  expect(approved.stage).toBe("ship");
  expect(approved.reviewDecisions).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: findingId, status: "follow-up" })]),
  );
  expect(Date.parse((approved.stages.review.approved as { at: string }).at)).toBeGreaterThan(
    Date.parse((approved.stages.review.reopened as { at: string }).at),
  );
  expect(git(worktree.path, "rev-parse", "HEAD")).not.toBe(beforeApproval);
  const afterApproval = git(worktree.path, "rev-parse", "HEAD");
  const repeat = await post(project, `${endpoint}/close-stage`, {
    decisions: {},
    previewHashes: {},
    unresolvedConfirmed: true,
  });
  expect(git(worktree.path, "rev-parse", "HEAD")).toBe(afterApproval);
  expect((await snapshot(project)).workItems[0].stage).toBe("ship");
  expect([200, 409]).toContain(repeat.status);
  const merged = await post(project, `${endpoint}/ship/merge-local`);
  expect(merged.status, await merged.clone().text()).toBe(200);
  expect(git(root, "show", "HEAD:code.txt")).toBe("resolved");
}, 40_000);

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
  const close = await project.app.request(`${endpoint}/close-stage`);
  expect((await close.json()).blockers).toContain("merge-in-progress");
  for (const path of [
    `${endpoint}/gates/review/approve`,
    `${endpoint}/ship/merge-local`,
    "/api/stints",
  ]) {
    const blocked = await post(project, path, path === "/api/stints" ? { workItem: "first" } : {});
    expect(blocked.status).toBe(409);
    expect(await blocked.text()).toContain("ship.mergeInProgress");
  }
  const continued = await post(project, `${endpoint}/conflict-merge/continue`);
  expect(continued.status, await continued.clone().text()).toBe(200);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.filter(
          (s) => s.kind === "fix" && s.status === "failed",
        ).length,
      { timeout: 15000 },
    )
    .toBe(2);
  const discard = await post(project, `${endpoint}/conflict-merge/discard`);
  expect(discard.status, await discard.clone().text()).toBe(200);
  expect((await snapshot(project)).workItems[0].stage).toBe("review");
  expect(() => git(worktree.path, "rev-parse", "--verify", "MERGE_HEAD")).toThrow();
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
  const continued = await post(project, `${endpoint}/conflict-merge/continue`);
  expect(continued.status, await continued.clone().text()).toBe(200);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.filter(
          (s) => s.kind === "fix" && s.status === "finished",
        ).length,
      { timeout: 15000 },
    )
    .toBe(2);
  const continuedItem = (await snapshot(project)).workItems[0];
  expect(
    continuedItem.stints
      .filter((s) => s.kind === "fix")
      .every((s) => s.cause?.mergeConflicts?.paths.includes("code.txt")),
  ).toBe(true);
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

test("server restart during a conflict stint retains the merge", async () => {
  const { root, worktree, project } = await fixture([{ type: "delay", milliseconds: 30000 }]);
  await forceShip(worktree);
  await write(root, "code.txt", "main change\n");
  git(root, "add", "code.txt");
  git(root, "commit", "-qm", "main");
  const main = git(root, "rev-parse", "HEAD");
  const response = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(response.status, await response.clone().text()).toBe(200);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.some(
          (s) => s.kind === "fix" && s.status === "running",
        ),
      { timeout: 15000 },
    )
    .toBe(true);
  expect(git(worktree.path, "rev-parse", "MERGE_HEAD")).toBe(main);
  await project.stop();
  expect(git(worktree.path, "rev-parse", "MERGE_HEAD")).toBe(main);
  const restarted = createProjectServer(root, join(root, "web"), {
    modelCatalogPath: join(dirname(root), "models.json"),
    sourceConfirmationDirectory: join(dirname(root), "confirmations"),
    agentRegistry: createAgentRegistry([
      { ...fakeAgentProfiles.codex, launch: createFakeAgentLauncher([]) },
    ]),
    launchAgent: createFakeAgentLauncher([]),
    handoffTimeoutMs: 3000,
  });
  try {
    expect((await snapshot(restarted)).workItems[0].conflictMerge?.mainCommit).toBe(main);
    expect(git(worktree.path, "rev-parse", "MERGE_HEAD")).toBe(main);
  } finally {
    await restarted.stop();
  }
}, 40_000);

test("moving main after resolution reports new conflicts and permits another fix", async () => {
  const { root, worktree, project } = await fixture([
    { type: "write", path: "code.txt", content: "resolved\n" },
  ]);
  await forceShip(worktree);
  await write(root, "code.txt", "main change\n");
  git(root, "add", "code.txt");
  git(root, "commit", "-qm", "main");
  const first = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(first.status, await first.clone().text()).toBe(200);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.some(
          (s) => s.kind !== "fix" && s.status === "finished",
        ),
      { timeout: 15000 },
    )
    .toBe(true);
  const item = (await snapshot(project)).workItems[0];
  const findingId = item.stints.find((s) => s.kind !== "fix" && s.status === "finished")?.findings
    ?.findings?.[0].id;
  expect(
    (
      await post(project, `${endpoint}/findings/decision`, {
        id: findingId,
        status: "accepted",
        reason: "Reviewed",
      })
    ).status,
  ).toBe(200);
  expect((await post(project, `${endpoint}/gates/review/approve`)).status).toBe(200);
  await write(root, "code.txt", "main moves again\n");
  git(root, "add", "code.txt");
  git(root, "commit", "-qm", "main again");
  const ship = await post(project, `${endpoint}/ship/merge-local`);
  expect(ship.status).toBe(409);
  expect(await ship.text()).toContain("ship.conflicts");
  const second = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(second.status, await second.clone().text()).toBe(200);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.filter((s) => s.kind === "fix").length,
      { timeout: 15000 },
    )
    .toBe(2);
}, 40_000);

test("stopping a conflict stint leaves its merge open", async () => {
  const { root, worktree, project } = await fixture([{ type: "delay", milliseconds: 30000 }]);
  await forceShip(worktree);
  await write(root, "code.txt", "main change\n");
  git(root, "add", "code.txt");
  git(root, "commit", "-qm", "main");
  const main = git(root, "rev-parse", "HEAD");
  const response = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(response.status).toBe(200);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.some(
          (s) => s.kind === "fix" && s.status === "running",
        ),
      { timeout: 15000 },
    )
    .toBe(true);
  const fix = (await snapshot(project)).workItems[0].stints.find((s) => s.kind === "fix");
  if (!fix) throw new Error("Expected conflict fix stint");
  expect((await post(project, `${endpoint}/conflict-merge/continue`)).status).toBe(409);
  expect((await post(project, `${endpoint}/conflict-merge/discard`)).status).toBe(409);
  expect((await project.app.request(`/api/stints/${fix.id}/stop`, { method: "POST" })).status).toBe(
    202,
  );
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.find((s) => s.id === fix.id)?.status,
      { timeout: 15000 },
    )
    .not.toBe("running");
  expect(git(worktree.path, "rev-parse", "MERGE_HEAD")).toBe(main);
  expect(
    (await snapshot(project)).workItems[0].stints.find((s) => s.id === fix.id)?.checkpointCommit,
  ).toBeNull();
}, 40_000);

test("a crashed conflict fix can be continued once against the recorded main commit", async () => {
  const crash = createFakeAgentLauncher([
    { type: "write", path: "code.txt", content: "resolved first\n" },
    { type: "crash" },
  ]);
  const finish = createFakeAgentLauncher(
    [
      { type: "expect-prompt", includes: "code2.txt" },
      { type: "write", path: "code2.txt", content: "resolved second\n" },
    ],
    [],
    {
      afterTurnRequests: [
        [{ type: "message", text: handoff }],
        [{ type: "message", text: finding }],
      ],
    },
  );
  let launches = 0;
  const { root, worktree, project } = await fixture([], handoff, (options) =>
    ++launches === 1 ? crash(options) : finish(options),
  );
  await forceShip(worktree);
  await write(root, "code.txt", "main one\n");
  await write(root, "code2.txt", "main two\n");
  git(root, "add", "code.txt", "code2.txt");
  git(root, "commit", "-qm", "main");
  const main = git(root, "rev-parse", "HEAD");
  const first = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(first.status, await first.clone().text()).toBe(200);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.find((s) => s.kind === "fix")?.status,
      { timeout: 15000 },
    )
    .toBe("failed");
  const item = (await snapshot(project)).workItems[0];
  expect(item.conflictMerge).toMatchObject({ mainCommit: main, unresolved: ["code2.txt"] });
  expect(item.stints.find((s) => s.kind === "fix")?.checkpointCommit).toBeNull();
  expect(await readFile(join(worktree.path, "code.txt"), "utf8")).toBe("resolved first\n");
  const before = git(worktree.path, "rev-parse", "HEAD");
  const unresolvedBefore = await readFile(join(worktree.path, "code2.txt"), "utf8");
  const refused = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(refused.status).toBe(409);
  expect(await refused.text()).toContain("ship.mergeInProgress");
  expect(await readFile(join(worktree.path, "code2.txt"), "utf8")).toBe(unresolvedBefore);
  expect(git(worktree.path, "rev-parse", "MERGE_HEAD")).toBe(main);
  expect(git(worktree.path, "rev-parse", "HEAD")).toBe(before);
  expect(await readFile(join(worktree.path, "code.txt"), "utf8")).toBe("resolved first\n");
  await write(root, "later.txt", "main moved\n");
  git(root, "add", "later.txt");
  git(root, "commit", "-qm", "main moved");
  const replies = await Promise.all([
    post(project, `${endpoint}/conflict-merge/continue`),
    post(project, `${endpoint}/conflict-merge/continue`),
  ]);
  expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.some(
          (s) => s.kind === "fix" && s.status === "finished",
        ),
      { timeout: 15000 },
    )
    .toBe(true);
  const finished = (await snapshot(project)).workItems[0].stints.find(
    (s) => s.kind === "fix" && s.status === "finished",
  );
  const record = (await (await project.app.request(`/api/stints/${finished?.id}`)).json())
    .stint as Stint;
  const section = record.brief.prompt
    .split("## Resolve merge conflicts")[1]
    .split("Work item commits since merge base:")[0];
  expect(section).toContain("code2.txt");
  expect(section).not.toContain("code.txt");
  const parents = git(
    worktree.path,
    "show",
    "-s",
    "--format=%P",
    finished?.checkpointCommit ?? "HEAD",
  ).split(" ");
  expect(parents).toHaveLength(2);
  expect(parents[0]).toBe(before);
  expect(parents[1]).toBe(main);
}, 40_000);

test("continue resolves remaining conflicts after a server restart", async () => {
  const { root, worktree, project } = await fixture([
    { type: "write", path: "code.txt", content: "resolved first\n" },
    { type: "delay", milliseconds: 30000 },
  ]);
  await forceShip(worktree);
  await write(root, "code.txt", "main one\n");
  await write(root, "code2.txt", "main two\n");
  git(root, "add", "code.txt", "code2.txt");
  git(root, "commit", "-qm", "main");
  const main = git(root, "rev-parse", "HEAD");
  expect((await post(project, `${endpoint}/ship/resolve-conflicts`)).status).toBe(200);
  await expect
    .poll(async () => readFile(join(worktree.path, "code.txt"), "utf8"), {
      timeout: 15000,
    })
    .toBe("resolved first\n");
  await project.stop();
  const launcher = createFakeAgentLauncher(
    [
      { type: "expect-prompt", includes: "code2.txt" },
      { type: "write", path: "code2.txt", content: "resolved second\n" },
    ],
    [],
    {
      afterTurnRequests: [
        [{ type: "message", text: handoff }],
        [{ type: "message", text: finding }],
      ],
    },
  );
  const restarted = createProjectServer(root, join(root, "web"), {
    modelCatalogPath: join(dirname(root), "models.json"),
    sourceConfirmationDirectory: join(dirname(root), "confirmations"),
    agentRegistry: createAgentRegistry([
      { ...fakeAgentProfiles.codex, launch: createFakeAgentLauncher([]) },
    ]),
    launchAgent: launcher,
    handoffTimeoutMs: 3000,
  });
  try {
    await expect
      .poll(
        async () =>
          (await snapshot(restarted)).workItems[0].stints.some(
            (s) => s.kind === "fix" && s.status !== "running",
          ),
        { timeout: 15000 },
      )
      .toBe(true);
    expect((await snapshot(restarted)).workItems[0].conflictMerge).toMatchObject({
      mainCommit: main,
      unresolved: ["code2.txt"],
    });
    const response = await post(restarted, `${endpoint}/conflict-merge/continue`);
    expect(response.status, await response.clone().text()).toBe(200);
    await expect
      .poll(
        async () =>
          (await snapshot(restarted)).workItems[0].stints.some(
            (s) => s.kind === "fix" && s.status === "finished",
          ),
        { timeout: 15000 },
      )
      .toBe(true);
    const fix = (await snapshot(restarted)).workItems[0].stints.find(
      (s) => s.kind === "fix" && s.status === "finished",
    );
    expect(
      git(worktree.path, "show", "-s", "--format=%P", fix?.checkpointCommit ?? "HEAD").split(
        " ",
      )[1],
    ).toBe(main);
  } finally {
    await restarted.stop();
  }
}, 50_000);

test("fake agent resolves one conflict per stint and the re-review can ship", async () => {
  const first = createFakeAgentLauncher(
    [{ type: "write", path: "code.txt", content: "work one + main one\n" }],
    [],
    { afterTurnRequests: [[{ type: "message", text: handoff }]] },
  );
  const second = createFakeAgentLauncher(
    [
      { type: "expect-prompt", includes: "code2.txt" },
      { type: "write", path: "code2.txt", content: "work two + main two\n" },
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
  const { root, worktree, project } = await fixture([], handoff, (options) =>
    ++launches === 1 ? first(options) : launches === 2 ? second(options) : review(options),
  );
  const reviewed = git(worktree.path, "rev-parse", "HEAD");
  const priorFinding = {
    id: "prior:1",
    axis: "Spec",
    severity: "major",
    path: "code.txt",
    line: 1,
    title: "Old concern",
    body: "Recorded.",
  };
  await write(
    root,
    ".stintwork/local/stints/prior.jsonl",
    [
      {
        type: "started",
        at: "2020-01-01T00:00:00Z",
        stint: {
          id: "prior",
          workItem: "first",
          stage: "review",
          ticket: null,
          agent: "codex",
          worktree,
          baseCommit: reviewed,
          brief: {
            skill: null,
            pointers: [],
            lastHandoff: null,
            changedPaths: [],
            prompt: "Review",
          },
        },
      },
      {
        type: "ended",
        at: "2020-01-01T00:01:00Z",
        status: "finished",
        checkpointCommit: reviewed,
        findings: { commit: reviewed, findings: [priorFinding] },
      },
    ]
      .map((entry) => JSON.stringify(entry))
      .join("\n") + "\n",
  );
  await write(
    worktree.path,
    ".scratch/first/review.yaml",
    "decisions:\n  - id: 'prior:1'\n    kind: finding\n    status: accepted\n    reason: Accepted tradeoff\n    by: You\n    at: '2020-01-01T00:01:00Z'\n",
  );
  await forceShip(worktree);
  await write(root, "code.txt", "main one\n");
  await write(root, "code2.txt", "main two\n");
  git(root, "add", "code.txt", "code2.txt");
  git(root, "commit", "-qm", "main");
  const main = git(root, "rev-parse", "HEAD");
  const initial = await post(project, `${endpoint}/ship/resolve-conflicts`);
  expect(initial.status, await initial.clone().text()).toBe(200);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.some(
          (s) => s.kind === "fix" && s.status === "failed",
        ),
      { timeout: 15000 },
    )
    .toBe(true);
  expect((await snapshot(project)).workItems[0].conflictMerge?.unresolved).toEqual(["code2.txt"]);
  const continuation = await post(project, `${endpoint}/conflict-merge/continue`);
  expect(continuation.status, await continuation.clone().text()).toBe(200);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems[0].stints.some(
          (s) => s.kind !== "fix" && s.status === "finished" && s.findings?.findings?.length === 0,
        ),
      { timeout: 15000 },
    )
    .toBe(true);
  const item = (await snapshot(project)).workItems[0];
  const fix = item.stints.find((s) => s.kind === "fix" && s.status === "finished");
  const reReview = item.stints.find((s) => s.cause?.reReview?.fixStintId === fix?.id);
  const brief = (await (await project.app.request(`/api/stints/${reReview?.id}`)).json()).stint
    .brief.prompt;
  expect(brief).toContain("## Re-review");
  expect(brief).toContain(`${reviewed}..${reReview?.findings?.commit}`);
  expect(brief).toContain("context only");
  expect(brief).toContain("Old concern: Accepted tradeoff");
  expect(brief).toContain("Do not report these again");
  expect(brief).toContain("how the merged code works together");
  expect(brief).toContain("## Already decided");
  expect(brief).toContain("## Earlier finding");
  expect(
    git(worktree.path, "show", "-s", "--format=%P", fix?.checkpointCommit ?? "HEAD").split(" ")[1],
  ).toBe(main);
  expect(item.checks?.some((check) => check.status === "passed")).toBe(true);
  const approval = await post(project, `${endpoint}/gates/review/approve`);
  expect(approval.status, await approval.clone().text()).toBe(200);
  const shipped = await post(project, `${endpoint}/ship/merge-local`);
  expect(shipped.status, await shipped.clone().text()).toBe(200);
  expect(git(root, "show", "HEAD:code.txt")).toBe("work one + main one");
  expect(git(root, "show", "HEAD:code2.txt")).toBe("work two + main two");
}, 40_000);
