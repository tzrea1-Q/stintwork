// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createAgentRegistry } from "@stintwork/agents";
import { createFakeAgentLauncher, fakeAgentProfiles } from "@stintwork/agents/testing";
import type { ProjectSnapshot } from "@stintwork/core";
import { ensureWorktree } from "@stintwork/git";
import { afterEach, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { createProjectServer } from "./index.js";
import * as workflowWrites from "./workflow-writes.js";
import * as briefPreview from "./brief-preview.js";

const oldPath = process.env.PATH;
const fixtures: { parent: string; project: ReturnType<typeof createProjectServer> }[] = [];
const workflowPath = ".scratch/first/workflow.yaml";
const workflow =
  "# Choice\nworkflow: feature\nstage: implement\nmilestone: M3\nstages:\n  implement:\n    agent: codex\n  review:\n    agent: claude\n";
function git(root: string, ...args: string[]) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}
async function fixture(text: string | null = workflow) {
  const parent = await mkdtemp(join(tmpdir(), "stintwork-gates-"));
  const root = join(parent, "project");
  for (const [path, content] of Object.entries({
    "web/index.html": "<!doctype html><title>Stintwork</title>",
    ".scratch/first/spec.md": "# First",
    ".scratch/first/issues/01-first.md": "# First\nStatus: resolved\nBlocked by: none",
    ...(text === null ? {} : { [workflowPath]: text }),
  })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  git(root, "init", "-q");
  git(root, "config", "user.name", "Developer Tests");
  git(root, "config", "user.email", "tests@example.invalid");
  git(root, "add", ".");
  git(root, "commit", "-qm", "Fixture");
  const project = createProjectServer(root, join(root, "web"), {
    agentRegistry: createAgentRegistry([
      {
        ...fakeAgentProfiles.codex,
        launch: createFakeAgentLauncher(
          [{ type: "hang" }],
          [
            {
              type: "message",
              text: "## Where I stopped\nStopped\n## Unresolved\nNone\n## Suggested next\nApprove",
            },
          ],
        ),
      },
    ]),
    handoffTimeoutMs: 1000,
  });
  fixtures.push({ parent, project });
  return { root, project };
}
function action(
  project: ReturnType<typeof createProjectServer>,
  stage = "implement",
  verb = "approve",
  slug = "first",
) {
  return project.app.request(`/api/work-items/${slug}/gates/${stage}/${verb}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
}
async function snapshot(project: ReturnType<typeof createProjectServer>): Promise<ProjectSnapshot> {
  return (await project.app.request("/api/project")).json();
}
afterEach(async () => {
  process.env.PATH = oldPath;
  vi.restoreAllMocks();
  for (const { parent, project } of fixtures.splice(0)) {
    await project.stop();
    await rm(parent, { recursive: true, force: true });
  }
});

test("a fresh Quick item cannot approve Do before a finished stage stint", async () => {
  const { root, project } = await fixture();
  const created = await project.app.request("/api/work-items", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Add multiply", workflow: "quick", intent: "Add multiply." }),
  });
  expect(created.status).toBe(201);
  const head = git(root, "rev-parse", "HEAD");
  const path = join(root, ".scratch/add-multiply/workflow.yaml");
  const before = await readFile(path, "utf8");
  expect(
    (await snapshot(project)).workItems.find(({ slug }) => slug === "add-multiply"),
  ).toMatchObject({ stage: "do", tickets: [], stints: [] });
  const response = await action(project, "do", "approve", "add-multiply");
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    reason: "The stage stint must finish before approving.",
  });
  expect(git(root, "rev-parse", "HEAD")).toBe(head);
  expect(await readFile(path, "utf8")).toBe(before);
  expect(git(root, "status", "--porcelain")).toBe("");
  expect(
    (await snapshot(project)).attentionItems.some(
      ({ kind, workItem }) => kind === "gate-ready" && workItem === "add-multiply",
    ),
  ).toBe(false);
});

test("local gate approval refuses a dirty workflow with a localized reason", async () => {
  const { root, project } = await fixture();
  const file = join(root, workflowPath);
  const bytes = `${workflow}# developer edit\n`;
  await writeFile(file, bytes);
  const head = git(root, "rev-parse", "HEAD");
  const response = await action(project);
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ reasonMessage: { code: "workflow.dirtyFile" } });
  expect(await readFile(file, "utf8")).toBe(bytes);
  expect(git(root, "rev-parse", "HEAD")).toBe(head);
});

test("approval in the main checkout records HEAD, preserves preferences, advances the snapshot, and reopen reverses it", async () => {
  const { root, project } = await fixture();
  const before = git(root, "rev-parse", "HEAD");
  await writeFile(join(root, "unrelated.txt"), "Keep staged");
  git(root, "add", "unrelated.txt");
  expect((await snapshot(project)).attentionItems).toMatchObject([
    { kind: "gate-ready", stage: "implement" },
  ]);
  const response = await action(project);
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result).toMatchObject({
    stage: "review",
    commit: expect.any(String),
    record: { by: "Developer Tests", commit: before, at: expect.any(String) },
  });
  const approved = await readFile(join(root, workflowPath), "utf8");
  expect(approved).toContain("# Choice");
  expect(approved).toContain("agent: claude");
  expect(approved).toContain("milestone: M3");
  expect(approved).toContain("approved:");
  const approval = git(root, "rev-parse", "HEAD");
  expect(result.commit).toBe(approval);
  expect(approval).not.toBe(before);
  expect(git(root, "log", "-1", "--format=%s")).toBe("Approve implement gate for first");
  expect(git(root, "show", "--format=", "--name-only", "HEAD")).toBe(workflowPath);
  expect(git(root, "status", "--porcelain")).toBe("A  unrelated.txt");
  expect((await snapshot(project)).workItems[0]).toMatchObject({
    stage: "review",
    column: "review",
    inferred: false,
  });
  expect((await snapshot(project)).attentionItems).toEqual([]);
  expect((await action(project)).status).toBe(409);
  const reopened = await action(project, "implement", "reopen");
  expect(reopened.status).toBe(200);
  expect(await reopened.json()).toMatchObject({ commit: git(root, "rev-parse", "HEAD") });
  expect(git(root, "log", "-1", "--format=%s")).toBe("Reopen implement gate for first");
  expect(git(root, "show", "--format=", "--name-only", "HEAD")).toBe(workflowPath);
  expect(git(root, "status", "--porcelain")).toBe("A  unrelated.txt");
  expect((await snapshot(project)).workItems[0]).toMatchObject({
    stage: "implement",
    column: "implement",
    stages: {
      implement: {
        approved: { commit: before },
        reopened: { by: "Developer Tests", commit: approval },
      },
    },
  });
  expect((await action(project, "spec", "reopen")).status).toBe(409);
  await writeFile(
    join(root, ".scratch/first/issues/02-second.md"),
    "# Second\nStatus: resolved\nBlocked by: none",
  );
  expect((await action(project)).status).toBe(200);
  expect((await snapshot(project)).workItems[0].stages.implement).toMatchObject({
    superseded: [{ approved: { commit: before, ticketCounts: { total: 1, resolved: 1 } } }],
    reopened: { commit: approval },
    approved: { ticketCounts: { total: 2, resolved: 2 } },
  });
});

test("worktree gate actions commit only workflow.yaml and leave main and unrelated staged changes untouched", async () => {
  const { root, project } = await fixture();
  const worktree = await ensureWorktree(root, "first");
  const before = git(worktree.path, "rev-parse", "HEAD");
  await writeFile(join(worktree.path, "unrelated.txt"), "Preserve me");
  git(worktree.path, "add", "unrelated.txt");
  const response = await action(project);
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.record.commit).toBe(before);
  expect(result.commit).toBe(git(worktree.path, "rev-parse", "HEAD"));
  expect(result.commit).not.toBe(before);
  expect(git(worktree.path, "show", "--format=%s", "--no-patch", result.commit)).toBe(
    "Approve implement gate for first",
  );
  expect(git(worktree.path, "show", "--format=", "--name-only", "HEAD")).toBe(workflowPath);
  expect(git(worktree.path, "diff", "--cached", "--name-only")).toBe("unrelated.txt");
  expect(await readFile(join(root, workflowPath), "utf8")).toBe(workflow);
  expect((await snapshot(project)).workItems[0]).toMatchObject({
    stage: "review",
    column: "review",
  });
  const reopen = await action(project, "implement", "reopen");
  expect(reopen.status).toBe(200);
  const reopened = await reopen.json();
  expect(reopened.commit).not.toBe(result.commit);
  expect(git(worktree.path, "show", "--format=%s", "--no-patch", reopened.commit)).toBe(
    "Reopen implement gate for first",
  );
  expect((await snapshot(project)).workItems[0].stage).toBe("implement");
  expect(await readFile(join(root, workflowPath), "utf8")).toBe(workflow);
});

test("an inferred stage gets workflow.yaml on its first approval", async () => {
  const { root, project } = await fixture(null);
  const worktree = await ensureWorktree(root, "first");
  await mkdir(join(root, ".stintwork/local/stints"), { recursive: true });
  await writeFile(
    join(root, ".stintwork/local/stints/review.jsonl"),
    [
      {
        type: "started",
        at: "2026-10-09T10:00:00Z",
        stint: {
          id: "review",
          workItem: "first",
          stage: "review",
          ticket: null,
          agent: "codex",
          worktree,
          baseCommit: git(root, "rev-parse", "HEAD"),
          brief: {
            prompt: "Review",
            skill: "/code-review",
            pointers: [],
            changedPaths: [],
            lastHandoff: null,
          },
        },
      },
      {
        type: "ended",
        at: "2026-10-09T10:01:00Z",
        status: "finished",
        checkpointCommit: git(worktree.path, "rev-parse", "HEAD"),
        findings: { commit: git(worktree.path, "rev-parse", "HEAD"), findings: [] },
      },
    ]
      .map((entry) => JSON.stringify(entry))
      .join("\n"),
  );
  expect((await snapshot(project)).workItems[0]).toMatchObject({ stage: "review", inferred: true });
  expect((await action(project, "review")).status).toBe(200);
  expect(await readFile(join(worktree.path, workflowPath), "utf8")).toContain("stage: ship");
  expect(git(worktree.path, "show", `HEAD:${workflowPath}`)).toContain("approved:");
  expect(git(worktree.path, "log", "-1", "--format=%s")).toBe("Approve review gate for first");
  expect((await snapshot(project)).workItems[0].inferred).toBe(false);
  await expect(readFile(join(root, workflowPath))).rejects.toMatchObject({ code: "ENOENT" });
});

test("readiness uses worktree tickets instead of a resolved main copy", async () => {
  const { root, project } = await fixture();
  const worktree = await ensureWorktree(root, "first");
  await writeFile(
    join(worktree.path, ".scratch/first/issues/01-first.md"),
    "# First\nStatus: open\nBlocked by: none",
  );
  expect((await action(project)).status).toBe(409);
  expect(await readFile(join(worktree.path, workflowPath), "utf8")).toBe(workflow);
});

test("a running stage stint refuses approval and reopen without a workflow write", async () => {
  const { root, project } = await fixture(
    "workflow: feature\nstage: review\nstages:\n  implement:\n    approved: {by: You, at: '2026-10-09T10:00:00Z', commit: head}\n",
  );
  const start = await project.app.request("/api/stints", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workItem: "first", ticket: null }),
  });
  expect(start.status).toBe(201);
  const { stint } = await start.json();
  const before = await readFile(join(stint.worktree.path, workflowPath), "utf8");
  for (const verb of ["approve", "reopen"]) {
    const response = await action(project, verb === "approve" ? "review" : "implement", verb);
    expect(response.status).toBe(409);
    expect((await response.json()).reason).toContain("stint");
  }
  expect(await readFile(join(stint.worktree.path, workflowPath), "utf8")).toBe(before);
  expect((await snapshot(project)).attentionItems).toEqual([]);
  expect(git(root, "status", "--porcelain", "--", workflowPath)).toBe("");
});

test.each([false, true])(
  "failed gate commits restore the workflow and index (worktree: %s)",
  async (useWorktree) => {
    const { root, project } = await fixture();
    const directory = useWorktree ? (await ensureWorktree(root, "first")).path : root;
    await writeFile(join(directory, workflowPath), `${workflow}# Staged preference\n`);
    git(directory, "add", workflowPath);
    const original = `${workflow}# Staged preference\n# Unstaged preference\n`;
    await writeFile(join(directory, workflowPath), original);
    git(directory, "add", workflowPath);
    git(directory, "commit", "-qm", "Workflow preferences");
    const gitDirectory = git(root, "rev-parse", "--absolute-git-dir");
    const hook = join(gitDirectory, "hooks", "pre-commit");
    await writeFile(hook, "#!/bin/sh\nexit 1\n");
    await chmod(hook, 0o755);
    const head = git(directory, "rev-parse", "HEAD");
    const index = git(directory, "ls-files", "--stage", "--", workflowPath);
    expect((await action(project)).status).toBe(503);
    expect(await readFile(join(directory, workflowPath), "utf8")).toBe(original);
    expect(git(directory, "ls-files", "--stage", "--", workflowPath)).toBe(index);
    expect(git(directory, "rev-parse", "HEAD")).toBe(head);
    expect((await snapshot(project)).workItems[0].stage).toBe("implement");
  },
);

test.each(["hook", "ignored"])(
  "an uncommittable new workflow is refused and removed (%s)",
  async (failure) => {
    const { root, project } = await fixture(null);
    const head = git(root, "rev-parse", "HEAD");
    const gitDirectory = git(root, "rev-parse", "--absolute-git-dir");
    if (failure === "hook") {
      const hook = join(gitDirectory, "hooks", "pre-commit");
      await writeFile(hook, "#!/bin/sh\nexit 1\n");
      await chmod(hook, 0o755);
    } else await writeFile(join(gitDirectory, "info", "exclude"), `${workflowPath}\n`);
    const response = await project.app.request("/api/work-items/first/stages/review/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"agent":"codex"}',
    });
    expect(response.status).toBe(503);
    await expect(readFile(join(root, workflowPath))).rejects.toMatchObject({ code: "ENOENT" });
    expect(git(root, "ls-files", "--stage", "--", workflowPath)).toBe("");
    expect(git(root, "rev-parse", "HEAD")).toBe(head);
    expect(git(root, "status", "--porcelain")).toBe("");
    expect((await snapshot(project)).workItems[0].stage).toBe("review");
  },
);

test("gate writes serialize with stage agent choices and stint starts", async () => {
  const { root, project } = await fixture();
  let release: (commit: null) => void = () => {};
  const write = vi.spyOn(workflowWrites, "saveWorkItemWorkflow").mockImplementation(
    () =>
      new Promise<null>((resolve) => {
        release = resolve;
      }),
  );
  const approving = action(project);
  try {
    await expect.poll(() => write.mock.calls.length).toBe(1);
    expect((await snapshot(project)).workItems[0].gateWriteActive).toBe(true);
    const blocked = await action(project);
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ reasonMessage: { code: "gate.activeWrite" } });
    const choose = await project.app.request("/api/work-items/first/stages/review/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"agent":"codex"}',
    });
    expect(choose.status).toBe(409);
    const start = await project.app.request("/api/stints", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"workItem":"first","ticket":null}',
    });
    expect(start.status).toBe(409);
    expect((await start.json()).reason).toContain("already active");
    expect(git(root, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1);
  } finally {
    release(null);
    await approving;
  }
  expect((await snapshot(project)).workItems[0].gateWriteActive).toBe(false);
});

test("a gate change during brief preparation refuses the stale stint start", async () => {
  const { root, project } = await fixture();
  const prepare = briefPreview.prepareStintBrief;
  let release: (() => void) | undefined;
  let calls = 0;
  vi.spyOn(briefPreview, "prepareStintBrief").mockImplementation(async (...args) => {
    const result = await prepare(...args);
    if (++calls === 1)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    return result;
  });
  const starting = project.app.request("/api/stints", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"workItem":"first","ticket":null}',
  });
  try {
    await expect.poll(() => !!release).toBe(true);
    expect((await action(project)).status).toBe(200);
  } finally {
    release?.();
  }
  const response = await starting;
  expect(response.status).toBe(409);
  expect((await response.json()).reason).toContain("stage changed");
  expect(git(root, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1);
});

test("invalid actions, cross-origin writes, broken YAML and symlinks cannot change the workflow", async () => {
  const { root, project } = await fixture();
  expect((await action(project, "fix")).status).toBe(400);
  expect((await action(project, "implement", "approve", "missing")).status).toBe(404);
  const endpoint = "/api/work-items/first/gates/implement/approve";
  expect(
    (
      await project.app.request(endpoint, {
        method: "POST",
        headers: { Origin: "https://other.invalid" },
      })
    ).status,
  ).toBe(403);
  for (const body of ["{", "null", "[]"])
    expect(
      (
        await project.app.request(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        })
      ).status,
    ).toBe(400);
  expect((await project.app.request(endpoint, { method: "POST" })).status).toBe(400);
  await writeFile(join(root, workflowPath), "workflow: [");
  expect((await action(project)).status).toBe(409);
  const target = join(root, "outside.yaml");
  await writeFile(target, workflow);
  await rm(join(root, workflowPath));
  await symlink(target, join(root, workflowPath));
  expect([409, 503]).toContain((await action(project)).status);
  expect(await readFile(target, "utf8")).toBe(workflow);
});

async function advanceHeadDuringCommit(root: string) {
  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const bin = join(root, "bin");
  await mkdir(bin);
  await writeFile(
    join(bin, "git"),
    `#!/bin/sh\ncase " $* " in\n  *" commit "*) old=$("${realGit}" rev-parse HEAD); new=$(printf 'external\\n' | "${realGit}" commit-tree HEAD^{tree} -p "$old"); "${realGit}" update-ref HEAD "$new" "$old" ;;\nesac\nexec "${realGit}" "$@"\n`,
    { mode: 0o755 },
  );
  process.env.PATH = `${bin}:${oldPath}`;
}

async function expectRacedApproval(useWorktree: boolean) {
  const { root, project } = await fixture();
  const directory = useWorktree ? (await ensureWorktree(root, "first")).path : root;
  const reviewed = git(directory, "rev-parse", "HEAD");
  await advanceHeadDuringCommit(root);
  const response = await action(project);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    approval: "stale",
    reason: "head-changed",
    record: { commit: reviewed },
  });
  expect(git(directory, "rev-parse", "HEAD^")).not.toBe(reviewed);
  expect(
    parse(git(directory, "show", `HEAD:${workflowPath}`)).stages.implement.approved.commit,
  ).toBe(reviewed);
  expect((await snapshot(project)).workItems[0].stages.implement.approved).toMatchObject({
    commit: reviewed,
    state: "stale",
    stateReason: "head-changed",
  });
  const projected = await snapshot(project);
  expect(projected.attentionItems).toContainEqual(
    expect.objectContaining({ kind: "approval-stale", workItem: "first", stage: "implement" }),
  );
  expect(projected.attentionItems).not.toContainEqual(
    expect.objectContaining({ kind: "gate-ready", workItem: "first", stage: "implement" }),
  );
  process.env.PATH = oldPath;
  expect((await action(project, "implement", "reopen")).status).toBe(200);
  expect((await snapshot(project)).attentionItems).not.toContainEqual(
    expect.objectContaining({ kind: "approval-stale", workItem: "first", stage: "implement" }),
  );
}

test("a local approval whose commit races a HEAD advance is reported stale with head-changed", async () => {
  await expectRacedApproval(false);
});

test("a local approval in a worktree whose commit races a HEAD advance is reported stale", async () => {
  await expectRacedApproval(true);
});

test("a normal local approval records ticket counts without changing the response shape", async () => {
  const { root, project } = await fixture();
  const worktree = await ensureWorktree(root, "first");
  const response = await action(project);
  expect(response.status).toBe(200);
  expect(Object.keys(await response.json()).sort()).toEqual(["commit", "record", "stage"]);
  const approval = (await snapshot(project)).workItems[0].stages.implement.approved;
  expect(approval).toEqual({
    at: expect.any(String),
    by: "Developer Tests",
    commit: expect.any(String),
    ticketCounts: { total: 1, resolved: 1 },
  });
  const head = git(worktree.path, "rev-parse", "HEAD");
  await mkdir(join(root, ".stintwork/local/stints"), { recursive: true });
  await writeFile(
    join(root, ".stintwork/local/stints/review.jsonl"),
    [
      {
        type: "started",
        at: "2099-01-01T10:00:00Z",
        stint: {
          id: "review",
          workItem: "first",
          stage: "review",
          ticket: null,
          agent: "codex",
          worktree,
          baseCommit: head,
          brief: {
            prompt: "Review",
            skill: "/code-review",
            pointers: [],
            changedPaths: [],
            lastHandoff: null,
          },
        },
      },
      {
        type: "ended",
        at: "2099-01-01T10:01:00Z",
        status: "finished",
        checkpointCommit: head,
        findings: { commit: head, findings: [] },
      },
    ]
      .map((entry) => JSON.stringify(entry))
      .join("\n"),
  );
  const next = await action(project, "review");
  expect(next.status, await next.text()).toBe(200);
});

test("an earlier approval stays current when later commits land", async () => {
  const { root, project } = await fixture();
  expect((await action(project)).status).toBe(200);
  for (const name of ["one", "two"]) {
    await writeFile(join(root, name), name);
    git(root, "add", name);
    git(root, "commit", "-qm", name);
  }
  expect((await snapshot(project)).workItems[0].stages.implement.approved).not.toHaveProperty(
    "state",
  );
});
