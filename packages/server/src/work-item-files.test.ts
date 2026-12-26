// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rename, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as core from "@stintwork/core";
import * as git from "@stintwork/git";
import { createFakeAgentLauncher, type FakeAgentStep } from "@stintwork/agents/testing";
import {
  indexProject,
  type Brief,
  type ProjectSnapshot,
  type Stint,
  type StintLogEntry,
} from "@stintwork/core";
import { createCheckpoint, ensureWorktree, listWorkItemWorktrees } from "@stintwork/git";
import { afterEach, expect, test, vi } from "vitest";
import { WebSocket } from "ws";
import { liveUpdateLimitMs, nextSnapshot } from "../test/snapshots.js";
import { createProjectServer, metadataRefreshDue } from "./index.js";
import { projectLocalApprovals } from "./approval-head.js";
import { createChecks } from "./checks.js";
import { createReviewEvidenceReader } from "./review-evidence.js";
import { projectPaths } from "./repo-files.js";
import { createProjectFiles } from "./work-item-files.js";
import { hasRestoreHold } from "./next-start.js";

const specPath = ".scratch/first/spec.md";
const ticketPath = ".scratch/first/issues/01-first.md";
const ticket = (status: string) => `# First\nStatus: ${status}\nBlocked by: none`;
const fixtures: {
  parent: string;
  project: ReturnType<typeof createProjectServer>;
  socket?: WebSocket;
}[] = [];

async function write(root: string, path: string, text: string) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
}
async function traceGit(root: string, action: () => void | Promise<void>) {
  const tracePath = join(root, "git-trace.jsonl");
  const previousTrace = process.env.GIT_TRACE2_EVENT;
  process.env.GIT_TRACE2_EVENT = tracePath;
  try {
    await action();
    const trace = await readFile(tracePath, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return "";
    });
    return trace
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { event: string; argv: string[] })
      .filter((entry) => entry.event === "start");
  } finally {
    if (previousTrace === undefined) delete process.env.GIT_TRACE2_EVENT;
    else process.env.GIT_TRACE2_EVENT = previousTrace;
  }
}
async function fixture(script: FakeAgentStep[] = [], withWorktree = false) {
  const parent = await mkdtemp(join(tmpdir(), "stintwork-project-files-"));
  const root = join(parent, "project");
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", root]);
  for (const [path, text] of Object.entries({
    "web/index.html": "<!doctype html><title>Stintwork</title>",
    "AGENTS.md": "Main conventions",
    [specPath]: "# First",
    [ticketPath]: ticket("ready-for-agent"),
    ".scratch/first/issues/02-next.md": "# Next\nStatus: ready-for-agent\nBlocked by: 01",
    ".scratch/inactive/spec.md": "# Inactive",
  }))
    await write(root, path, text);
  execFileSync("git", ["add", "."], { cwd: root });
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Tests",
      "-c",
      "user.email=tests@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "Fixture",
    ],
    { cwd: root },
  );
  const worktree = withWorktree ? await ensureWorktree(root, "first") : undefined;
  const project = createProjectServer(root, join(root, "web"), {
    launchAgent: createFakeAgentLauncher(script, [
      {
        type: "message",
        text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nReview",
      },
    ]),
  });
  const tracked = { parent, project, socket: undefined as WebSocket | undefined };
  fixtures.push(tracked);
  return { root, project, tracked, worktree };
}
afterEach(async () => {
  for (const { parent, project, socket } of fixtures.splice(0)) {
    socket?.terminate();
    await project.stop();
    await rm(parent, { recursive: true, force: true });
  }
});
async function snapshot(project: ReturnType<typeof createProjectServer>): Promise<ProjectSnapshot> {
  const value: ProjectSnapshot = await (await project.app.request("/api/project")).json();
  const watcherError = value.warnings.find((warning) =>
    warning.message.startsWith("File watcher error:"),
  );
  if (watcherError) throw new Error(watcherError.message);
  return value;
}
async function start(project: ReturnType<typeof createProjectServer>): Promise<Stint> {
  const response = await project.app.request("/api/stints", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workItem: "first", ticket: 1, agent: "codex" }),
  });
  expect(response.status).toBe(201);
  const { stint } = await response.json();
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems
          .find((item) => item.slug === "first")
          ?.stints.find((entry) => entry.id === stint.id)?.status,
      { timeout: 10_000 },
    )
    .toBe("finished");
  return stint;
}
async function live(
  project: ReturnType<typeof createProjectServer>,
  tracked: (typeof fixtures)[number],
) {
  const server = await project.start();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected TCP address");
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/api/live`);
  tracked.socket = socket;
  await nextSnapshot(socket, () => true);
  return socket;
}

test("a fake ACP stint resolves ticket 01 and unblocks 02 in the snapshot without editing main", async () => {
  const { root, project } = await fixture([
    { type: "write", path: ticketPath, content: ticket("resolved") },
  ]);
  const stint = await start(project);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems.find((item) => item.slug === "first")?.stints[0]
          ?.ticketMerge?.state,
    )
    .toBe("verified");
  const value = await snapshot(project);
  expect(stint.worktree.path).not.toBe((await ensureWorktree(root, "first")).path);
  expect(value.workItems.find((item) => item.slug === "first")).toMatchObject({
    worktreePath: (await ensureWorktree(root, "first")).path,
    tickets: [
      { number: 1, resolved: true },
      { number: 2, blocked: false },
    ],
  });
  expect(await readFile(join(root, ticketPath), "utf8")).toBe(ticket("ready-for-agent"));
  expect(value.warnings).toEqual([]);
  const preview = await project.app.request("/api/work-items/first/tickets/02/brief-preview");
  expect(preview.status).toBe(200);
});

test("the next brief compares the worktree spec with the last checkpoint, not main", async () => {
  const { root, project } = await fixture();
  await start(project);
  await write((await ensureWorktree(root, "first")).path, specPath, "# Updated worktree spec");
  await write(root, ticketPath, ticket("resolved"));
  const response = await project.app.request("/api/work-items/first/tickets/01/brief-preview");
  expect(response.status).toBe(200);
  const brief: Brief = await response.json();
  expect(brief.changedPaths).toEqual([specPath]);
  expect(brief.checkpointCommit).toBeTruthy();
  expect(await readFile(join(root, specPath), "utf8")).toBe("# First");
});

test("server restart uses existing worktrees and warns about main edits against the creation base", async () => {
  const { root, project, tracked } = await fixture();
  await start(project);
  const worktree = await ensureWorktree(root, "first");
  await write(worktree.path, specPath, "# Agent changes");
  await write(root, specPath, "# Wrong checkout");
  await project.stop();
  tracked.project = createProjectServer(root, join(root, "web"));
  const value = await snapshot(tracked.project);
  expect(value.workItems.find((item) => item.slug === "first")).toMatchObject({
    spec: { text: "# Agent changes" },
    worktreePath: worktree.path,
  });
  expect(value.warnings).toContainEqual({
    path: ".scratch/first/",
    message: expect.stringContaining(join(worktree.path, ".scratch/first")),
  });
});

test("startup recovery keeps worktree files authoritative and checkpoints before compiling the next brief", async () => {
  const { root, project, worktree } = await fixture([], true);
  if (!worktree) throw new Error("Expected a worktree");
  const started: StintLogEntry = {
    type: "started",
    at: new Date().toISOString(),
    stint: {
      id: "interrupted-worktree",
      workItem: "first",
      ticket: 1,
      stage: "implement",
      agent: "codex",
      worktree,
      baseCommit: execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: worktree.path,
        encoding: "utf8",
      }).trim(),
      brief: { skill: null, pointers: [], lastHandoff: null, changedPaths: [], prompt: "Work" },
    },
  };
  await write(
    root,
    ".stintwork/local/stints/interrupted-worktree.jsonl",
    `${JSON.stringify(started)}\n`,
  );
  await write(worktree.path, specPath, "# Recovered work");
  let recoveredBrief: Brief | undefined;
  await expect
    .poll(async () => {
      const response = await project.app.request("/api/work-items/first/tickets/1/brief-preview");
      if (response.status === 200) recoveredBrief = await response.json();
      else {
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({
          reason: "A stint is already active for this work item.",
          reasonMessage: { code: "stint.alreadyActive" },
        });
      }
      return response.status;
    })
    .toBe(200);
  const value = await snapshot(project);
  const item = value.workItems.find((candidate) => candidate.slug === "first");
  expect(item).toMatchObject({
    title: "Recovered work",
    worktreePath: worktree.path,
    activeStint: null,
    stints: [
      expect.objectContaining({
        status: "interrupted",
        checkpointCommit: expect.stringMatching(/^[a-f\d]{40}$/),
      }),
    ],
  });
  const response = await project.app.request("/api/stints/interrupted-worktree");
  expect(response.status).toBe(200);
  const { stint }: { stint: Stint } = await response.json();
  expect(stint.status).toBe("interrupted");
  expect(recoveredBrief?.checkpointCommit).toBe(stint.checkpointCommit);
  expect(recoveredBrief?.changedPaths).toEqual([]);
  expect(
    execFileSync("git", ["show", `${stint.checkpointCommit}:${specPath}`], {
      cwd: worktree.path,
      encoding: "utf8",
    }),
  ).toBe("# Recovered work");
  await write(worktree.path, specPath, "# Edited after recovery");
  const preview = await project.app.request("/api/work-items/first/tickets/1/brief-preview");
  expect(preview.status).toBe(200);
  const brief: Brief = await preview.json();
  expect(brief.checkpointCommit).toBe(stint.checkpointCommit);
  expect(brief.changedPaths).toEqual([specPath]);
  expect(await readFile(join(root, specPath), "utf8")).toBe("# First");
});

test("the watcher reindexes worktree files and main-only work items without an HTTP listener", async () => {
  const { root, project, worktree } = await fixture([], true);
  if (!worktree) throw new Error("Expected a worktree");
  await project.start();
  await write(worktree.path, ticketPath, ticket("resolved"));
  await write(root, ".scratch/inactive/spec.md", "# Updated inactive");
  await expect
    .poll(
      async () => {
        const value = await snapshot(project);
        return value.workItems.map((item) => ({
          slug: item.slug,
          title: item.title,
          resolved: item.tickets[0]?.resolved,
        }));
      },
      { timeout: 10_000 },
    )
    .toEqual([
      { slug: "first", title: "First", resolved: true },
      { slug: "inactive", title: "Updated inactive", resolved: undefined },
    ]);
});

test("the watcher discovers a newly registered worktree and falls back to main when it is removed", async () => {
  const { root, project } = await fixture();
  await project.start();
  const worktree = await ensureWorktree(root, "first");
  await expect
    .poll(async () => (await snapshot(project)).workItems[0]?.worktreePath, { timeout: 10_000 })
    .toBe(worktree.path);
  await write(worktree.path, ticketPath, ticket("resolved"));
  await expect
    .poll(async () => (await snapshot(project)).workItems[0]?.tickets[0]?.resolved, {
      timeout: 10_000,
    })
    .toBe(true);
  execFileSync("git", ["worktree", "remove", "--force", worktree.path], { cwd: root });
  await expect
    .poll(async () => (await snapshot(project)).workItems[0]?.worktreePath, { timeout: 10_000 })
    .toBeUndefined();
  expect((await snapshot(project)).workItems[0].tickets[0].resolved).toBe(false);
});

test.each([true, false])(
  "main file watching discovers new work without an HTTP listener (scratch exists: %s)",
  async (scratchExists) => {
    const { root, project } = await fixture();
    if (!scratchExists) await rm(join(root, ".scratch"), { recursive: true });
    await project.start();
    await write(root, ".scratch/new-work/spec.md", "# New work");
    await expect
      .poll(
        async () =>
          (await snapshot(project)).workItems.find((item) => item.slug === "new-work")?.title,
        { timeout: 10_000 },
      )
      .toBe("New work");
  },
);

test("main file watching includes roadmap, workflow and setup edits without an HTTP listener", async () => {
  const { root, project } = await fixture();
  await project.start();
  await write(root, ".stintwork/roadmap.md", "## First\nId: m1\nStatus: active\n- first");
  await write(root, ".scratch/first/workflow.yaml", "workflow: feature\nstage: review");
  await write(root, "CLAUDE.md", "See AGENTS.md");
  await write(root, "docs/adr/0001-files.md", "# Files");
  await expect
    .poll(
      async () => {
        const value = await snapshot(project);
        return {
          hasClaude: value.setup.hasClaude,
          hasAdrs: value.setup.hasAdrs,
          stage: value.workItems.find((item) => item.slug === "first")?.stage,
          milestone: value.workItems.find((item) => item.slug === "first")?.milestone,
        };
      },
      { timeout: 10_000 },
    )
    .toEqual({ hasClaude: true, hasAdrs: true, stage: "review", milestone: "m1" });
});

test.each([true, false])(
  "worktree ticket edits push a snapshot within 1 second (exists at startup: %s)",
  async (withWorktree) => {
    const { root, project, tracked, worktree } = await fixture([], withWorktree);
    const socket = await live(project, tracked);
    const created = !withWorktree
      ? nextSnapshot(socket, (value) =>
          value.workItems.some((item) => item.slug === "first" && !!item.worktreePath),
        )
      : undefined;
    const active = worktree ?? (await ensureWorktree(root, "first"));
    await created;
    let receivedAt = 0;
    const update = nextSnapshot(socket, (value) => {
      if (value.workItems.find((item) => item.slug === "first")?.tickets[0]?.resolved !== true)
        return false;
      receivedAt = performance.now();
      return true;
    });
    const began = performance.now();
    await write(active.path, ticketPath, ticket("resolved"));
    const value = await update;
    expect(receivedAt - began).toBeLessThan(liveUpdateLimitMs);
    expect(value.workItems.find((item) => item.slug === "first")?.tickets[1].blocked).toBe(false);
    expect(await readFile(join(root, ticketPath), "utf8")).toBe(ticket("ready-for-agent"));
  },
);

test("main spec edits push a divergence warning naming the worktree, and restoring them clears it", async () => {
  const { root, project, tracked, worktree } = await fixture([], true);
  const socket = await live(project, tracked);
  const warning = nextSnapshot(socket, (value) =>
    value.warnings.some((entry) => entry.path === ".scratch/first/"),
  );
  await write(root, specPath, "# Wrong checkout");
  expect((await warning).warnings).toContainEqual({
    path: ".scratch/first/",
    message: expect.stringContaining(worktree?.path ?? "Missing worktree"),
  });
  const cleared = nextSnapshot(
    socket,
    (value) => !value.warnings.some((entry) => entry.path === ".scratch/first/"),
  );
  await write(root, specPath, "# First");
  expect((await cleared).workItems.find((item) => item.slug === "first")?.spec?.text).toBe(
    "# First",
  );
});

test("ordinary file refreshes do not spawn Git again after discovery", async () => {
  const { root, worktree } = await fixture([], true);
  if (!worktree) throw new Error("Expected a worktree");
  const readProjectFiles = createProjectFiles(root);
  readProjectFiles();
  await write(worktree.path, ticketPath, ticket("resolved"));
  await write(root, ".scratch/inactive/spec.md", "# Updated inactive");
  const began = performance.now();
  const starts = await traceGit(root, () => {
    for (let index = 0; index < 10; index++) {
      const files = readProjectFiles([
        join(worktree.path, ticketPath),
        join(root, ".scratch/inactive/spec.md"),
        join(root, "AGENTS.md"),
      ]).files;
      const value = indexProject(files, { name: "Fixture" });
      expect(value.workItems.find((item) => item.slug === "first")?.tickets[0].resolved).toBe(true);
      expect(value.workItems.find((item) => item.slug === "first")?.tickets[1].blocked).toBe(false);
      expect(value.workItems.find((item) => item.slug === "inactive")?.spec?.text).toBe(
        "# Updated inactive",
      );
    }
  });
  console.log(
    `Ten indexed file refreshes: ${(performance.now() - began).toFixed(1)} ms; ${starts.length} Git processes`,
  );
  expect(starts).toHaveLength(0);
});

test("file watching covers only project files and the work item's files, never Git internals", async () => {
  const { root } = await fixture();
  const readProjectFiles = createProjectFiles(root);
  const mainPaths = projectPaths.map((path) => join(root, path));
  expect(readProjectFiles().watchPaths).toEqual(mainPaths);
  const worktree = await ensureWorktree(root, "first");
  expect(readProjectFiles([]).watchPaths).toEqual([
    ...mainPaths,
    join(worktree.path, ".scratch", "first"),
  ]);
});

test("metadata probes ignore main Git operations and a worktree's index and HEAD log", async () => {
  const { root, worktree } = await fixture([], true);
  if (!worktree) throw new Error("Expected a worktree");
  const { registryPath } = listWorkItemWorktrees(root);
  const readProjectFiles = createProjectFiles(root);
  readProjectFiles();
  await write(root, "unrelated.txt", "Main changes");
  await createCheckpoint(root, { id: "fixture", workItem: "first", ticket: 1, status: "finished" });
  await write(worktree.path, ticketPath, ticket("resolved"));
  execFileSync("git", ["add", ticketPath], { cwd: worktree.path });
  const now = new Date();
  await utimes(join(registryPath, "first", "logs", "HEAD"), now, now);
  const starts = await traceGit(root, () => {
    for (let index = 0; index < 20; index++) {
      expect(readProjectFiles.metadataChanged()).toBe(false);
      expect(readProjectFiles([]).files.read(ticketPath)).toBe(ticket("resolved"));
    }
  });
  expect(starts).toHaveLength(0);
});

test("a staged main-checkout change invalidates only its work item's divergence cache", async () => {
  const { root } = await fixture([], true);
  await ensureWorktree(root, "inactive");
  const read = createProjectFiles(root);
  read();
  await write(root, specPath, "# Staged change");
  execFileSync("git", ["add", specPath], { cwd: root });
  const starts = await traceGit(root, () => {
    expect(read([]).warnings).toEqual([expect.objectContaining({ path: ".scratch/first/" })]);
  });
  expect(starts.length).toBeGreaterThan(0);
  expect(starts.every((entry) => entry.argv.includes(".scratch/first/"))).toBe(true);
});

test("an unsupported index version falls back to Git rather than using stale divergence", async () => {
  const { root } = await fixture([], true);
  const read = createProjectFiles(root);
  read();
  execFileSync("git", ["update-index", "--index-version", "4"], { cwd: root });
  await write(root, specPath, "# Staged change");
  execFileSync("git", ["add", specPath], { cwd: root });
  const starts = await traceGit(root, () => {
    expect(read([]).warnings).toEqual([expect.objectContaining({ path: ".scratch/first/" })]);
  });
  expect(starts.some((entry) => entry.argv.includes(".scratch/first/"))).toBe(true);
});

test("main file changes only recheck that active work item and reuse its creation base", async () => {
  const { root } = await fixture([], true);
  await ensureWorktree(root, "inactive");
  const readProjectFiles = createProjectFiles(root);
  readProjectFiles();
  const starts = await traceGit(root, async () => {
    await write(root, specPath, "# Edited in main");
    expect(readProjectFiles([join(root, specPath)]).warnings).toEqual([
      expect.objectContaining({ path: ".scratch/first/" }),
    ]);
    await write(root, specPath, "# First");
    expect(readProjectFiles([join(root, specPath)]).warnings).toEqual([]);
  });
  expect(starts).toHaveLength(3);
  expect(starts.every((entry) => entry.argv.includes(".scratch/first/"))).toBe(true);
});

test("registry changes invalidate discovery and unhinted reads remain immediately fresh", async () => {
  const { root } = await fixture();
  const readProjectFiles = createProjectFiles(root);
  readProjectFiles();
  const worktree = await ensureWorktree(root, "first");
  expect(readProjectFiles([]).worktreePaths.get("first")).toBe(worktree.path);
  execFileSync("git", ["switch", "--quiet", "-c", "other"], { cwd: worktree.path });
  expect(readProjectFiles([]).worktreePaths.size).toBe(0);
  execFileSync("git", ["switch", "--quiet", "stintwork/first"], { cwd: worktree.path });
  expect(readProjectFiles().worktreePaths.get("first")).toBe(worktree.path);
  await write(root, specPath, "# Edited in main");
  expect(readProjectFiles().warnings).toEqual([
    expect.objectContaining({ path: ".scratch/first/" }),
  ]);
  await rm(worktree.path, { recursive: true });
  expect(readProjectFiles([]).worktreePaths.size).toBe(0);
});

test("ref and base config changes invalidate caches without treating a checkpoint as the base", async () => {
  const { root, worktree } = await fixture([], true);
  if (!worktree) throw new Error("Expected a worktree");
  const readProjectFiles = createProjectFiles(root);
  readProjectFiles();
  const stint = { id: "fixture", workItem: "first", ticket: 1, status: "finished" };
  await write(worktree.path, specPath, "# Checkpoint spec");
  await createCheckpoint(worktree.path, stint);
  const starts = await traceGit(root, () => {
    expect(readProjectFiles([]).warnings).toEqual([]);
  });
  expect(starts.some((entry) => entry.argv.includes("worktree"))).toBe(true);
  expect(starts.some((entry) => entry.argv.includes("branch.stintwork/first.stintwork-base"))).toBe(
    false,
  );
  await write(root, specPath, "# Edited in main");
  expect(readProjectFiles([join(root, specPath)]).warnings).toHaveLength(1);
  const newBase = await createCheckpoint(root, stint);
  execFileSync("git", ["config", "branch.stintwork/first.stintwork-base", newBase], { cwd: root });
  const updated = readProjectFiles([]);
  expect(updated.warnings).toEqual([]);
  expect(updated.files.read(specPath)).toBe("# Checkpoint spec");
});

test("cached project matches a fresh rebuild after file, ref and approval changes", async () => {
  const { root, worktree } = await fixture([], true);
  if (!worktree) throw new Error("Expected a worktree");
  const read = createProjectFiles(root);
  const checks = createChecks(
    root,
    () => {},
    () => {},
  );
  const cachedEvidence = createReviewEvidenceReader(root, checks);
  const projectSnapshot = (project: ReturnType<typeof read>, fresh = false) => {
    const value = indexProject(project.files, { name: "Fixture" });
    projectLocalApprovals(value, root, project, !fresh);
    (fresh ? createReviewEvidenceReader(root, checks) : cachedEvidence)(project, value);
    return { value, warnings: project.warnings };
  };
  const compare = (paths?: string[]) => {
    const incremental = projectSnapshot(read(paths));
    const fresh = projectSnapshot(createProjectFiles(root)(), true);
    expect(incremental).toEqual(fresh);
  };
  compare();
  await write(root, ".scratch/inactive/spec.md", "# Changed inactive item");
  compare([join(root, ".scratch/inactive/spec.md")]);
  await write(worktree.path, specPath, "# Changed worktree item");
  await createCheckpoint(worktree.path, {
    id: "fixture",
    workItem: "first",
    ticket: 1,
    status: "finished",
  });
  compare([]);
  const commit = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: worktree.path,
    encoding: "utf8",
  }).trim();
  const workflow = ".scratch/first/workflow.yaml";
  await write(
    worktree.path,
    workflow,
    `workflow: feature\nstage: spec\nstages:\n  clarify:\n    approved: { by: Developer, at: '2026-12-03T00:00:00Z', commit: '${commit}' }\n`,
  );
  compare([join(worktree.path, workflow)]);
  await createCheckpoint(worktree.path, {
    id: "fixture-approval",
    workItem: "first",
    ticket: 1,
    status: "finished",
  });
  compare([]);
  execFileSync("git", ["pack-refs", "--all"], { cwd: root });
  compare([]);
  const approvalGit = await traceGit(root, () => {
    const project = read([]);
    const value = indexProject(project.files, { name: "Fixture" });
    projectLocalApprovals(value, root, project);
  });
  expect(approvalGit).toEqual([]);
  const git = await traceGit(root, () => {
    const value = projectSnapshot(read([]));
    expect(
      value.value.workItems.find((item) => item.slug === "first")?.stages.clarify.approved,
    ).toBeTruthy();
  });
  expect(git).toEqual([]);
  await checks.stop();
});

test("cached file ports match a fresh snapshot after hinted and unhinted changes", async () => {
  const { root, worktree } = await fixture([], true);
  if (!worktree) throw new Error("Expected a worktree");
  const read = createProjectFiles(root);
  const compare = (paths?: string[]) => {
    const cached = read(paths);
    const fresh = createProjectFiles(root)();
    expect(indexProject(cached.files, { name: "Fixture" })).toEqual(
      indexProject(fresh.files, { name: "Fixture" }),
    );
    expect(cached.warnings).toEqual(fresh.warnings);
  };
  compare();
  for (const [base, slug] of [
    [root, "inactive"],
    [worktree.path, "first"],
  ] as const) {
    const directory = join(base, ".scratch", slug, "issues");
    const file = join(directory, "42-cache.md");
    await mkdir(directory, { recursive: true });
    await writeFile(file, ticket("ready-for-agent"));
    compare([file]);
    await writeFile(file, ticket("resolved"));
    compare([file]);
    await rm(file);
    compare([file]);
    await writeFile(file, ticket("ready-for-agent"));
    compare();
    await rm(file);
    compare();
    const nested = join(base, ".scratch", slug, "nested");
    await mkdir(nested);
    await writeFile(join(nested, "file.md"), "# Nested");
    compare([nested]);
    await rm(nested, { recursive: true });
    compare([nested]);
    await symlink(join(root, "web"), nested);
    compare([nested]);
    await rm(nested);
    await mkdir(nested);
    await writeFile(join(nested, "file.md"), "# Restored");
    compare();
    await rm(nested, { recursive: true });
    compare();
    const spec = join(base, ".scratch", slug, "spec.md");
    await rename(spec, `${spec}.saved`);
    await symlink(join(root, "web", "index.html"), spec);
    compare([spec]);
    await rm(spec);
    await rename(`${spec}.saved`, spec);
    compare([spec]);
  }
});

test("asynchronously seeded discovery and Review evidence match synchronous rebuilds", async () => {
  const { root } = await fixture();
  const read = createProjectFiles(root);
  read();
  const worktree = await ensureWorktree(root, "first");
  await write(worktree.path, ".env.secret", "sensitive fixture");
  execFileSync("git", ["add", ".env.secret"], { cwd: worktree.path });
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Tests",
      "-c",
      "user.email=tests@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "Risky fixture",
    ],
    { cwd: worktree.path },
  );
  const checks = createChecks(
    root,
    () => {},
    () => {},
  );
  try {
    const evidence = createReviewEvidenceReader(root, checks);
    await read.seed("first");
    await evidence.seed("first");
    let seeded!: ProjectSnapshot;
    const calls = await traceGit(root, () => {
      const project = read([]);
      seeded = indexProject(project.files, { name: "Fixture" });
      evidence(project, seeded);
    });
    expect(calls).toEqual([]);
    expect(seeded.workItems.find((item) => item.slug === "first")?.riskyPaths).toEqual([
      expect.objectContaining({ path: ".env.secret", reasons: ["likely-secret"] }),
    ]);
    const fresh = createProjectFiles(root)();
    const rebuilt = indexProject(fresh.files, { name: "Fixture" });
    createReviewEvidenceReader(root, checks)(fresh, rebuilt);
    expect(seeded).toEqual(rebuilt);
    const again = await traceGit(root, () => {
      const project = read([]);
      evidence(project, indexProject(project.files, { name: "Fixture" }));
    });
    expect(again.filter((call) => call.argv.includes("log"))).toEqual([]);
    await write(worktree.path, ".env.secret", "changed");
    execFileSync("git", ["add", ".env.secret"], { cwd: worktree.path });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Tests",
        "-c",
        "user.email=tests@example.invalid",
        "commit",
        "--quiet",
        "-m",
        "Change risk",
      ],
      { cwd: worktree.path },
    );
    const changed = await traceGit(root, () => {
      const project = read([]);
      evidence(project, indexProject(project.files, { name: "Fixture" }));
    });
    expect(changed.some((call) => call.argv.includes("log"))).toBe(true);
  } finally {
    await checks.stop();
  }
});

test("settled server snapshots match a fresh server after worktree and approval changes", async () => {
  vi.stubEnv("CHOKIDAR_USEPOLLING", "true");
  const { root, project, worktree } = await fixture([], true);
  if (!worktree) throw new Error("Expected a worktree");
  const compare = async () => {
    const fresh = createProjectServer(root, join(root, "web"));
    try {
      expect(await snapshot(project)).toEqual(await snapshot(fresh));
    } finally {
      await fresh.stop();
    }
  };
  try {
    await project.start();
    await write(root, ".scratch/inactive/spec.md", "# Changed inactive item");
    await expect
      .poll(
        async () =>
          (await snapshot(project)).workItems.find((item) => item.slug === "inactive")?.title,
      )
      .toBe("Changed inactive item");
    await compare();
    execFileSync("git", ["switch", "--quiet", "-c", "same-commit-branch"], { cwd: root });
    await expect.poll(async () => (await snapshot(project)).branch).toBe("same-commit-branch");
    await compare();
    execFileSync("git", ["switch", "--quiet", "main"], { cwd: root });
    await expect.poll(async () => (await snapshot(project)).branch).toBe("main");
    await write(root, "outside-project-files.txt", "Advance the main ref");
    execFileSync("git", ["add", "outside-project-files.txt"], { cwd: root });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Tests",
        "-c",
        "user.email=tests@example.invalid",
        "commit",
        "--quiet",
        "-m",
        "Advance main",
      ],
      { cwd: root },
    );
    const mainHead = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
    await expect.poll(async () => (await snapshot(project)).mainHead).toBe(mainHead);
    await compare();
    await write(worktree.path, specPath, "# Changed worktree item");
    const commit = await createCheckpoint(worktree.path, {
      id: "fixture",
      workItem: "first",
      ticket: 1,
      status: "finished",
    });
    await expect
      .poll(
        async () =>
          (await snapshot(project)).workItems.find((item) => item.slug === "first")?.title,
      )
      .toBe("Changed worktree item");
    await compare();
    const workflow = ".scratch/first/workflow.yaml";
    await write(
      worktree.path,
      workflow,
      `workflow: feature\nstage: spec\nstages:\n  clarify:\n    approved: { by: Developer, at: '2026-12-03T00:00:00Z', commit: '${commit}' }\n`,
    );
    const approvalHead = await createCheckpoint(worktree.path, {
      id: "fixture-approval",
      workItem: "first",
      ticket: 1,
      status: "finished",
    });
    await expect
      .poll(
        async () =>
          (await snapshot(project)).workItems.find((item) => item.slug === "first")?.stages.clarify
            .approved,
      )
      .toBeTruthy();
    await expect
      .poll(
        async () =>
          (await snapshot(project)).workItems.find((item) => item.slug === "first")?.headCommit,
      )
      .toBe(approvalHead);
    await compare();
    await write(root, ".stintwork/config", "permissionLevel: ask\n");
    await expect.poll(async () => (await snapshot(project)).permissionLevel).toBe("ask");
    await compare();
    const stint = await start(project);
    await expect
      .poll(async () =>
        (await snapshot(project)).workItems
          .find((item) => item.slug === "first")
          ?.stints.some((entry) => entry.id === stint.id),
      )
      .toBe(true);
    await compare();
  } finally {
    vi.unstubAllEnvs();
  }
});

test("failed discovery does not reuse a worktree whose parent became a symlink", async () => {
  const { root, worktree } = await fixture([], true);
  if (!worktree) throw new Error("Expected a worktree");
  const readProjectFiles = createProjectFiles(root);
  readProjectFiles();
  const parent = dirname(worktree.path);
  await rename(parent, `${parent}-moved`);
  await symlink(`${parent}-moved`, parent);
  const value = readProjectFiles([]);
  expect(value.worktreePaths.size).toBe(0);
  expect(value.warnings).toEqual([
    expect.objectContaining({ message: expect.stringContaining("must not be a symlink") }),
  ]);
});

test.each(["xdg", "global", "symlink", "include", "includeIf", "filter"])(
  "caches Git metadata with %s configuration and notices input edits",
  async (kind) => {
    const home = await mkdtemp(join(tmpdir(), "stintwork-git-home-"));
    const previous = { ...process.env };
    try {
      process.env.HOME = home;
      const config = join(home, "config");
      const included = join(home, "included");
      if (kind === "xdg") {
        process.env.XDG_CONFIG_HOME = join(home, "xdg");
        await write(home, "xdg/git/config", "[user]\n name = Initial\n");
      } else if (kind === "global") {
        process.env.GIT_CONFIG_GLOBAL = config;
        await writeFile(config, "[user]\n name = Initial\n");
      } else if (kind === "symlink") {
        await writeFile(config, "[user]\n name = Initial\n");
        await symlink(config, join(home, ".gitconfig"));
      } else {
        await writeFile(
          join(home, ".gitconfig"),
          kind === "filter"
            ? '[filter "lfs"]\n clean = cat\n'
            : `[${kind === "include" ? "include" : 'includeIf "onbranch:main"'}]\n path = included\n`,
        );
      }
      const { root } = await fixture([], true);
      const read = createProjectFiles(root);
      read();
      await read.seed("first");
      expect(
        await traceGit(root, () => {
          expect(read.metadataChanged()).toBe(false);
          read([]);
        }),
      ).toEqual([]);
      const target =
        kind === "xdg"
          ? join(home, "xdg/git/config")
          : kind === "global" || kind === "symlink"
            ? config
            : kind === "filter"
              ? join(home, ".gitconfig")
              : included;
      await writeFile(target, "[user]\n name = Changed\n");
      expect(read.metadataChanged()).toBe(true);
      read([]);
      expect(read.metadataChanged()).toBe(false);
      expect(
        await traceGit(root, () => {
          read([]);
        }),
      ).toEqual([]);
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
      Object.assign(process.env, previous);
      await rm(home, { recursive: true, force: true });
    }
  },
);

test("unknown metadata or refs use a five-second backstop while known changes refresh immediately", () => {
  expect(metadataRefreshDue("unknown", true, 4999)).toBe(false);
  expect(metadataRefreshDue("unknown", true, 5000)).toBe(true);
  expect(metadataRefreshDue(false, false, 4999)).toBe(false);
  expect(metadataRefreshDue(false, false, 5000)).toBe(true);
  expect(metadataRefreshDue(true, false, 0)).toBe(true);
  expect(metadataRefreshDue(false, true, 10000)).toBe(false);
});

test("configuration environment changes and onbranch includes invalidate discovery", async () => {
  const home = await mkdtemp(join(tmpdir(), "stintwork-git-home-"));
  const previousHome = process.env.HOME;
  const previousGlobal = process.env.GIT_CONFIG_GLOBAL;
  try {
    process.env.HOME = home;
    process.env.GIT_CONFIG_GLOBAL = join(home, "config");
    await writeFile(
      process.env.GIT_CONFIG_GLOBAL,
      '[includeIf "onbranch:other"]\n path = missing\n',
    );
    const { root } = await fixture([], true);
    const read = createProjectFiles(root);
    read();
    expect(read.metadataChanged()).toBe(false);
    await writeFile(join(home, "missing"), "[user]\n name = Included\n");
    expect(read.metadataChanged()).toBe(true);
    read([]);
    expect(read.metadataChanged()).toBe(false);
    execFileSync("git", ["switch", "--quiet", "-c", "other"], { cwd: root });
    expect(read.metadataChanged()).toBe(true);
    read([]);
    expect(read.metadataChanged()).toBe(false);
    process.env.GIT_CONFIG_GLOBAL = join(home, "different");
    expect(read.metadataChanged()).toBe(true);
    read([]);
    expect(read.metadataChanged()).toBe(false);
  } finally {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    if (previousGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = previousGlobal;
    await rm(home, { recursive: true, force: true });
  }
});

test("an indeterminate config identity remains unknown and a read retries discovery", async () => {
  const home = await mkdtemp(join(tmpdir(), "stintwork-git-home-"));
  const previous = process.env.GIT_CONFIG_GLOBAL;
  const previousHome = process.env.HOME;
  const config = join(home, "config");
  try {
    process.env.HOME = home;
    process.env.GIT_CONFIG_GLOBAL = config;
    await writeFile(config, "[user]\n name = Tests\n");
    const { root } = await fixture([], true);
    const read = createProjectFiles(root);
    read();
    await rm(config);
    await symlink("config", config);
    expect(read.metadataChanged()).toBe("unknown");
    expect(read([]).warnings).toEqual([
      expect.objectContaining({ message: expect.stringContaining("Cannot discover worktrees") }),
    ]);
    expect(read.metadataChanged()).toBe("unknown");
  } finally {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    if (previous === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = previous;
    await rm(home, { recursive: true, force: true });
  }
});

test("changing one worktree base keeps other divergence caches", async () => {
  const home = await mkdtemp(join(tmpdir(), "stintwork-git-home-"));
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  try {
    const { root } = await fixture([], true);
    await ensureWorktree(root, "inactive");
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Tests",
        "-c",
        "user.email=tests@example.invalid",
        "commit",
        "--allow-empty",
        "--quiet",
        "-m",
        "New base",
      ],
      { cwd: root },
    );
    const read = createProjectFiles(root);
    read();
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    execFileSync("git", ["config", "branch.stintwork/first.stintwork-base", head], { cwd: root });
    const calls = await traceGit(root, () => {
      read([]);
    });
    expect(
      calls.filter(
        ({ argv }) =>
          (argv.includes("diff") || argv.includes("ls-files")) &&
          argv.includes(".scratch/inactive/"),
      ),
    ).toEqual([]);
    expect(
      calls.some(({ argv }) => argv.includes("diff") && argv.includes(".scratch/first/")),
    ).toBe(true);
  } finally {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  }
});

test("known config inputs need only one Git config read for discovery and seed", async () => {
  const home = await mkdtemp(join(tmpdir(), "stintwork-git-home-"));
  const previousHome = process.env.HOME;
  process.env.HOME = home;
  try {
    const { root, project } = await fixture([], true);
    await project.stop();
    const read = createProjectFiles(root);
    read();
    execFileSync("git", ["config", "user.name", "Updated"], { cwd: root });
    const refresh = await traceGit(root, () => {
      read([]);
    });
    expect(
      refresh.filter(({ argv }) => argv.includes("config") && argv.includes("--list")),
    ).toHaveLength(1);
    await rm(join(root, "git-trace.jsonl"), { force: true });
    const seeded = await traceGit(root, () => read.seed("first"));
    expect(
      seeded.filter(({ argv }) => argv.includes("config") && argv.includes("--list")),
    ).toHaveLength(1);
    execFileSync("git", ["config", "include.path", "missing-include"], { cwd: root });
    await rm(join(root, "git-trace.jsonl"), { force: true });
    const changedInputs = await traceGit(root, () => {
      read([]);
    });
    expect(
      changedInputs.filter(({ argv }) => argv.includes("config") && argv.includes("--list")),
    ).toHaveLength(2);
    expect(read.metadataChanged()).toBe(false);
  } finally {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  }
});

test("a recreated registered directory is missing and restoration refuses its occupied path", async () => {
  const { root, project, worktree } = await fixture([], true);
  if (!worktree) throw new Error("Expected worktree");
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Tests",
      "-c",
      "user.email=tests@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "Own",
    ],
    { cwd: worktree.path },
  );
  await rm(worktree.path, { recursive: true });
  await mkdir(worktree.path);
  await writeFile(join(worktree.path, ".git"), "not a worktree");
  expect(listWorkItemWorktrees(root).worktrees.has("first")).toBe(false);
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems.find((item) => item.slug === "first")?.missingWorktree
          ?.ownCommits,
    )
    .toBe(1);
  const response = await project.app.request("/api/work-items/first/restore-worktree", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  expect(response.status).toBe(409);
  expect(JSON.stringify(await response.json())).toContain("git.worktreePathOccupied");
});

test.each(["removed", "deleted"])(
  "restores branch-only Clarify approval after the worktree is %s",
  async (kind) => {
    const { root, project, worktree } = await fixture([], true);
    if (!worktree) throw new Error("Expected worktree");
    const base = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: worktree.path,
      encoding: "utf8",
    }).trim();
    await write(
      worktree.path,
      ".scratch/first/workflow.yaml",
      `workflow: feature\nstage: spec\nstages:\n  clarify:\n    approved: { by: Developer, at: '2026-12-03T00:00:00Z', commit: '${base}' }\n`,
    );
    await createCheckpoint(worktree.path, {
      id: "approval",
      workItem: "first",
      ticket: null,
      status: "finished",
    });
    if (kind === "removed")
      execFileSync("git", ["worktree", "remove", worktree.path], { cwd: root });
    else await rm(worktree.path, { recursive: true });
    const before = (await snapshot(project)).workItems.find((item) => item.slug === "first");
    expect(before?.missingWorktree?.ownCommits).toBeGreaterThan(0);
    const restored = await project.app.request("/api/work-items/first/restore-worktree", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(restored.status).toBe(200);
    const after = (await snapshot(project)).workItems.find((item) => item.slug === "first");
    expect(after?.stage).toBe("spec");
    expect(after?.stages.clarify.approved).toBeTruthy();
    expect(hasRestoreHold(root, "first")).toBe(true);
    const started = await project.app.request("/api/stints", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workItem: "first", agent: "codex" }),
    });
    expect(started.status).toBe(201);
    expect(hasRestoreHold(root, "first")).toBe(false);
  },
);

test("handoff answers for a stint are refused while its worktree is missing", async () => {
  const { root, tracked } = await fixture();
  let project = tracked.project;
  const stint = await start(project);
  const tree = await ensureWorktree(root, "first");
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Tests",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "branch",
    ],
    { cwd: tree.path },
  );
  execFileSync("git", ["worktree", "remove", tree.path], { cwd: root });
  expect(
    (await snapshot(project)).workItems.find((item) => item.slug === "first")?.missingWorktree,
  ).toBeTruthy();
  await project.stop();
  project = createProjectServer(root, join(root, "web"));
  tracked.project = project;
  await expect
    .poll(
      async () =>
        (await snapshot(project)).workItems.find((item) => item.slug === "first")?.missingWorktree,
    )
    .toBeTruthy();
  const response = await project.app.request(`/api/stints/${stint.id}/handoff-answer`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    reasonMessage: { code: "git.worktreeRestoreRequired" },
  });
});

test("refresh and start remain guarded while restoration is in progress", async () => {
  const { root, project, worktree } = await fixture([], true);
  if (!worktree) throw new Error("Expected worktree");
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Tests",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "branch",
    ],
    { cwd: worktree.path },
  );
  execFileSync("git", ["worktree", "remove", worktree.path], { cwd: root });
  expect(
    (await snapshot(project)).workItems.find((item) => item.slug === "first")?.missingWorktree,
  ).toBeTruthy();
  const original = git.restoreWorktree;
  let release!: () => void;
  let ready!: () => void;
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const spy = vi.spyOn(git, "restoreWorktree").mockImplementation(async (...args) => {
    const result = await original(...args);
    ready();
    await paused;
    return result;
  });
  const restore = project.app.request("/api/work-items/first/restore-worktree", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  try {
    await entered;
    expect(
      (await snapshot(project)).workItems.find((item) => item.slug === "first")?.missingWorktree,
    ).toBeTruthy();
    const response = await project.app.request("/api/stints", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workItem: "first", agent: "codex" }),
    });
    expect(response.status).toBe(409);
  } finally {
    release();
    await restore;
    spy.mockRestore();
  }
});

test.each(["removed", "deleted"])(
  "starting an ancestor branch after its worktree is %s updates its base to main",
  async (kind) => {
    const { root, project, worktree } = await fixture([], true);
    if (!worktree) throw new Error("Expected worktree");
    if (kind === "removed")
      execFileSync("git", ["worktree", "remove", worktree.path], { cwd: root });
    else await rm(worktree.path, { recursive: true });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Tests",
        "-c",
        "user.email=test@example.invalid",
        "commit",
        "--allow-empty",
        "-m",
        "Advance main",
      ],
      { cwd: root },
    );
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
    const head = git("rev-parse", "HEAD");
    expect(
      (await snapshot(project)).workItems.find((item) => item.slug === "first")?.missingWorktree,
    ).toBeUndefined();
    await start(project);
    expect(git("config", "branch.stintwork/first.stintwork-base")).toBe(head);
    expect(git("merge-base", "--is-ancestor", head, "stintwork/first")).toBe("");
  },
);

test.each(["occupied", "other", "locked", "symlinked parent"])(
  "restore route refuses %s without changing the branch, files or registrations",
  async (kind) => {
    const { root, project, worktree } = await fixture([], true);
    if (!worktree) throw new Error("Expected worktree");
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Tests",
        "-c",
        "user.email=test@example.invalid",
        "commit",
        "--allow-empty",
        "-m",
        "Own",
      ],
      { cwd: worktree.path },
    );
    if (kind === "locked") {
      git("worktree", "lock", worktree.path);
      await rm(worktree.path, { recursive: true });
    } else {
      git("worktree", "remove", worktree.path);
      if (kind === "occupied") {
        await mkdir(worktree.path);
        await write(worktree.path, "keep", "keep");
      } else if (kind === "other") {
        git("worktree", "add", join(dirname(root), "other"), worktree.branch);
      } else {
        const parent = dirname(worktree.path);
        await rename(parent, `${parent}-saved`);
        await symlink(`${parent}-saved`, parent);
      }
    }
    const before = git("worktree", "list", "--porcelain");
    const tip = git("rev-parse", worktree.branch);
    const intentPath = ".stintwork/local/next-start/first.json";
    const intentText = `${JSON.stringify(
      {
        workItem: "first",
        cause: { stage: "clarify", commit: tip },
        targetStage: "spec",
        agent: "codex",
        settings: { permissionLevel: "ask" },
        startId: "start-1",
        state: "ready",
        attempts: [],
      },
      null,
      2,
    )}\n`;
    await write(root, intentPath, intentText);
    const response = await project.app.request("/api/work-items/first/restore-worktree", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(response.status).toBe(409);
    const code =
      kind === "locked"
        ? "git.worktreeLocked"
        : kind === "other"
          ? "git.worktreeCheckedOut"
          : "git.worktreePathOccupied";
    expect(await response.json()).toMatchObject({ reasonMessage: { code } });
    expect(git("rev-parse", worktree.branch)).toBe(tip);
    expect(git("worktree", "list", "--porcelain")).toBe(before);
    expect(await readFile(join(root, intentPath), "utf8")).toBe(intentText);
    if (kind === "occupied")
      expect(await readFile(join(worktree.path, "keep"), "utf8")).toBe("keep");
  },
);

test("a write for an existing worktree does not index stint logs or start Git", async () => {
  const { root, project } = await fixture([], true);
  await project.start();
  const index = vi.spyOn(core, "indexStints");
  try {
    const trace = await traceGit(root, async () => {
      const response = await project.app.request("/api/work-items/first/permission-level", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      expect(response.status).toBe(400);
    });
    expect(index).not.toHaveBeenCalled();
    expect(trace).toEqual([]);
  } finally {
    index.mockRestore();
  }
});
