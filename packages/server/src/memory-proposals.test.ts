// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { indexProject, createMemoryRepoFiles } from "@stintwork/core";
import { createMemoryProposalReader } from "./memory-proposals.js";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createFakeAgentLauncher, type FakeAgentStep } from "@stintwork/agents/testing";
import {
  type ProjectSnapshot,
  type MemoryProposalAttentionItem,
  type Stint,
  parseReviewDecisions,
  builtInWorkflows,
  gateReadiness,
} from "@stintwork/core";
import { ensureWorktree } from "@stintwork/git";
import { afterEach, expect, test } from "vitest";
import { createProjectServer } from "./index.js";
import { gateClosingSet, memoryGroupConflict } from "./close-stage-proposals.js";
import { saveWorkItemReview } from "./review-writes.js";

const fixtures: { parent: string; projects: ReturnType<typeof createProjectServer>[] }[] = [];
function git(root: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
async function fixture(work?: readonly FakeAgentStep[]) {
  const parent = await mkdtemp(join(tmpdir(), "stintwork-memory-"));
  const root = join(parent, "project");
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", root]);
  git(root, "config", "user.name", "Developer");
  git(root, "config", "user.email", "developer@example.invalid");
  const issues = {
    ".scratch/first/issues/06-memory.md":
      "# Memory proposals\nStatus: ready-for-agent\nBlocked by: none",
    ".scratch/first/issues/07-memory.md":
      "# Later proposal\nStatus: ready-for-agent\nBlocked by: 06",
  };
  for (const [path, content] of Object.entries({
    "web/index.html": "<!doctype html><title>Stintwork</title>",
    "AGENTS.md": "Conventions",
    "GLOSSARY.md": "# Original glossary\n",
    ".gitignore": ".stintwork/local/\n",
    ".scratch/first/workflow.yaml":
      "workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n",
    ".scratch/first/spec.md": "# First work item",
    ...issues,
  })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  git(root, "add", "--all");
  git(root, "commit", "--quiet", "-m", "Fixture");
  const { path: itemPath } = await ensureWorktree(root, "first");
  let count = 0;
  const launchAgent: NonNullable<Parameters<typeof createProjectServer>[2]>["launchAgent"] = (
    options,
  ) => {
    if (options.cwd === itemPath)
      return createFakeAgentLauncher(
        [{ type: "write", path: "AGENTS.md", content: "Combined conventions" }],
        [
          {
            type: "message",
            text: "## Where I stopped\nResolved\n## Unresolved\nNone\n## Suggested next\nReview",
          },
        ],
      )(options);
    const [path, issue] = Object.entries(issues)[count++];
    return createFakeAgentLauncher(
      work ?? [
        { type: "write", path: "GLOSSARY.md", content: `# Proposed glossary ${count}\n` },
        { type: "write", path: "implementation.txt", content: "Not project memory" },
        { type: "write", path, content: issue.replace("ready-for-agent", "resolved") },
      ],
      [
        {
          type: "message",
          text: "## Where I stopped\nMemory proposed.\n## Unresolved\nNone\n## Suggested next\nReview the proposal.",
        },
      ],
    )(options);
  };
  const tracked = { parent, projects: [] as ReturnType<typeof createProjectServer>[] };
  fixtures.push(tracked);
  function open() {
    const project = createProjectServer(root, join(root, "web"), {
      launchAgent,
      handoffTimeoutMs: 1000,
    });
    tracked.projects.push(project);
    return project;
  }
  return { root, project: open(), open, itemPath };
}
afterEach(async () => {
  for (const { parent, projects } of fixtures.splice(0)) {
    for (const project of projects) await project.stop();
    await rm(parent, { recursive: true, force: true });
  }
});
async function snapshot(project: ReturnType<typeof createProjectServer>): Promise<ProjectSnapshot> {
  return (await project.app.request("/api/project")).json();
}
async function start(project: ReturnType<typeof createProjectServer>, ticket = 6) {
  const response = await project.app.request("/api/stints", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workItem: "first", ticket, agent: "codex" }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { stint: Stint }).stint;
}
async function completed(
  project: ReturnType<typeof createProjectServer>,
  id: string,
  stopped = false,
) {
  await expect
    .poll(
      async () => {
        const stint = (await snapshot(project)).workItems[0].stints.find((s) => s.id === id);
        return stopped ? !!stint?.endedAt : stint?.ticketMerge?.state === "verified";
      },
      { timeout: 5000 },
    )
    .toBe(true);
  return snapshot(project);
}
function decide(
  project: ReturnType<typeof createProjectServer>,
  proposal: MemoryProposalAttentionItem,
  status: "accepted" | "rejected",
  reason = "",
) {
  return project.app.request("/api/work-items/first/memory-proposals/decision", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: proposal.id, status, reason }),
  });
}

test("a merge resolution owns only its own proposal and the inherited proposal can be rejected", async () => {
  const { project, itemPath } = await fixture([]);
  const post = (path: string, body: unknown) =>
    project.app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const response = await post("/api/stints", {
    workItem: "first",
    ticket: 6,
    agent: "codex",
    conversational: true,
  });
  const { stint } = (await response.json()) as { stint: Stint };
  await expect
    .poll(async () => (await snapshot(project)).workItems[0].activeStint?.waiting)
    .toBe(true);
  await writeFile(join(itemPath, "AGENTS.md"), "Developer conventions");
  git(itemPath, "commit", "-qam", "Concurrent edit");
  await writeFile(join(stint.worktree.path, "AGENTS.md"), "Ticket conventions");
  await writeFile(join(stint.worktree.path, "GLOSSARY.md"), "Ticket glossary");
  const issue = join(stint.worktree.path, ".scratch/first/issues/06-memory.md");
  await writeFile(issue, (await readFile(issue, "utf8")).replace("ready-for-agent", "resolved"));
  expect((await post(`/api/stints/${stint.id}/finish`, {})).status).toBe(202);
  const {
    workItems: [item],
    workflows,
  } = await completed(project, stint.id);
  const resolver = item.stints.find((s) => s.cause?.ticketResolution);
  expect(resolver?.checkpointCommit).toBeTruthy();
  const full = await Promise.all(
    item.stints.map(
      async ({ id }) =>
        (await (await project.app.request(`/api/stints/${id}`)).json()).stint as Stint,
    ),
  );
  const closing = gateClosingSet(item, workflows, full, itemPath);
  const glossary = closing.groups.find((group) => group.path === "GLOSSARY.md");
  if (!glossary) throw new Error("Missing glossary proposal");
  expect(glossary.proposals.map((p) => p.stintId)).toEqual([stint.id]);
  expect(closing.proposals.filter((p) => p.stintId === resolver?.id).map((p) => p.path)).toEqual([
    "AGENTS.md",
  ]);
  expect(memoryGroupConflict(itemPath, item, full, glossary)).toBe(false);
  const proposals = item.memoryProposals?.filter((p) => p.path === "GLOSSARY.md");
  expect(proposals?.map((p) => p.stintId)).toEqual([stint.id]);
  if (!proposals?.[0]) throw new Error("Missing snapshot proposal");
  expect((await decide(project, proposals[0], "rejected")).status).toBe(200);
  expect(await readFile(join(itemPath, "GLOSSARY.md"), "utf8")).toBe("# Original glossary\n");
  expect(await readFile(join(itemPath, "AGENTS.md"), "utf8")).toBe("Combined conventions");
});

test.each(["accepted", "rejected"] as const)(
  "a fake-agent glossary proposal is %s on the branch and survives restart",
  async (status) => {
    const { root, project, open, itemPath } = await fixture();
    const started = await start(project);
    const ended = await completed(project, started.id);
    const proposals = ended.workItems[0].memoryProposals ?? [];
    expect(proposals).toHaveLength(1);
    const [proposal] = proposals;
    expect(proposal).toMatchObject({
      path: "GLOSSARY.md",
      stintId: started.id,
      baseCommit: started.baseCommit,
    });
    expect(proposal.diff).toContain("-# Original glossary");
    expect(proposal.diff).toContain("+# Proposed glossary 1");
    expect(ended.attentionItems).toContainEqual(proposal);
    expect(ended.warnings.filter(({ message }) => message.includes("memory proposals"))).toEqual(
      [],
    );
    await project.stop();
    const restarted = open();
    expect((await snapshot(restarted)).workItems[0].memoryProposals).toEqual([proposal]);
    const response = await decide(restarted, proposal, status, "Developer reviewed");
    expect(response.status).toBe(200);
    const { decision, commit } = await response.json();
    expect(git(root, "show", "--format=%s", "--no-patch", commit)).toBe(
      `Record memory-proposal ${proposal.id} as ${status} for first`,
    );
    expect(decision).toMatchObject({
      id: proposal.id,
      kind: "memory-proposal",
      status,
      reason: "Developer reviewed",
      by: "Developer",
      at: expect.any(String),
    });
    const reviewPath = ".scratch/first/review.yaml";
    expect(parseReviewDecisions(await readFile(join(itemPath, reviewPath), "utf8"))).toEqual([
      decision,
    ]);
    expect(parseReviewDecisions(git(root, "show", `${commit}:${reviewPath}`))).toEqual([decision]);
    expect(git(root, "show", `${commit}:GLOSSARY.md`)).toBe(
      status === "accepted" ? "# Proposed glossary 1" : "# Original glossary",
    );
    expect(git(root, "show", `${commit}:implementation.txt`)).toBe("Not project memory");
    expect(git(root, "show", "HEAD:GLOSSARY.md")).toBe("# Original glossary");
    expect(
      (await snapshot(restarted)).attentionItems.some((item) => item.kind === "memory-proposal"),
    ).toBe(false);
    await restarted.stop();
    const final = open();
    expect((await snapshot(final)).workItems[0]).toMatchObject({
      memoryProposals: [],
      reviewDecisions: [decision],
    });
    const head = git(itemPath, "rev-parse", "HEAD");
    expect((await decide(final, proposal, status, "Developer reviewed")).status).toBe(200);
    expect(git(itemPath, "rev-parse", "HEAD")).toBe(head);
    expect(
      (await decide(final, proposal, status === "accepted" ? "rejected" : "accepted")).status,
    ).toBe(409);
  },
);

test("each stint has its own proposal for the same file; reject restores the stint base, including later commits", async () => {
  const { project, itemPath } = await fixture();
  const first = await start(project);
  await completed(project, first.id);
  const second = await start(project, 7);
  const ended = await completed(project, second.id);
  const proposals = ended.workItems[0].memoryProposals ?? [];
  expect(proposals).toHaveLength(2);
  const clarify = builtInWorkflows.feature.stages.find((stage) => stage.column === "clarify");
  if (!clarify) throw new Error("Missing Clarify stage");
  const memoryReady = (value: ProjectSnapshot) =>
    gateReadiness({ ...value.workItems[0], stage: clarify.id }).conditions.find(
      (condition) => condition.id === "memory",
    )?.ready;
  expect(memoryReady(ended)).toBe(false);
  expect(ended.attentionItems.filter((item) => item.kind === "memory-proposal")).toHaveLength(2);
  const later = proposals.find(
    (proposal) => proposal.stintId === second.id,
  ) as MemoryProposalAttentionItem;
  expect(later.diff).toContain("-# Proposed glossary 1");
  expect(later.diff).toContain("+# Proposed glossary 2");
  await writeFile(join(itemPath, "GLOSSARY.md"), "Later committed changes\n");
  git(itemPath, "add", "GLOSSARY.md");
  git(itemPath, "commit", "--quiet", "-m", "Later edits");
  expect((await decide(project, later, "rejected")).status).toBe(200);
  expect(await readFile(join(itemPath, "GLOSSARY.md"), "utf8")).toBe("# Proposed glossary 1\n");
  const afterReject = await snapshot(project);
  expect(afterReject.workItems[0].reviewDecisions).toContainEqual(
    expect.objectContaining({ kind: "memory-proposal", id: later.id, status: "rejected" }),
  );
  expect(afterReject.workItems[0].memoryProposals?.map(({ stintId }) => stintId)).toEqual([
    first.id,
  ]);
  expect(afterReject.attentionItems.filter((item) => item.kind === "memory-proposal")).toHaveLength(
    1,
  );
  expect(memoryReady(afterReject)).toBe(false);
  const earlier = proposals.find((proposal) => proposal.stintId === first.id);
  if (!earlier) throw new Error("Missing first proposal");
  expect((await decide(project, earlier, "accepted")).status).toBe(200);
  const afterAccept = await snapshot(project);
  expect(afterAccept.workItems[0].reviewDecisions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "memory-proposal", id: later.id, status: "rejected" }),
      expect.objectContaining({ kind: "memory-proposal", id: earlier.id, status: "accepted" }),
    ]),
  );
  expect(afterAccept.attentionItems.filter((item) => item.kind === "memory-proposal")).toHaveLength(
    0,
  );
  expect(memoryReady(afterAccept)).toBe(true);
  expect(await readFile(join(itemPath, "GLOSSARY.md"), "utf8")).toBe("# Proposed glossary 1\n");
});

test("memory decisions share the committed review file without losing finding decisions", async () => {
  const { project, itemPath } = await fixture();
  const started = await start(project);
  const ended = await completed(project, started.id);
  const finding = {
    id: "finding-1",
    kind: "finding" as const,
    status: "resolved" as const,
    reason: "Fixed",
    by: "Developer",
    at: "2026-10-10T10:00:00Z",
  };
  await saveWorkItemReview(itemPath, "first", finding);
  const proposal = ended.workItems[0].memoryProposals?.[0] as MemoryProposalAttentionItem;
  expect((await decide(project, proposal, "accepted")).status).toBe(200);
  const entries = parseReviewDecisions(
    await readFile(join(itemPath, ".scratch/first/review.yaml"), "utf8"),
  );
  expect(entries).toHaveLength(2);
  expect(entries[0]).toEqual(finding);
  expect(entries[1]).toMatchObject({ kind: "memory-proposal", status: "accepted" });
});

test("decisions reject bad requests and do not overwrite dirty memory or malformed reviews", async () => {
  const { project, itemPath } = await fixture();
  const started = await start(project);
  const ended = await completed(project, started.id);
  const proposal = ended.workItems[0].memoryProposals?.[0] as MemoryProposalAttentionItem;
  const url = "/api/work-items/first/memory-proposals/decision";
  expect(
    (
      await project.app.request(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://elsewhere.invalid" },
        body: JSON.stringify({ id: proposal.id, status: "accepted" }),
      })
    ).status,
  ).toBe(403);
  for (const body of [
    "{",
    JSON.stringify({ id: proposal.id, status: "resolved" }),
    JSON.stringify({ id: proposal.id, status: ["accepted"] }),
    JSON.stringify({ id: proposal.id, status: "accepted", reason: 1 }),
  ])
    expect(
      (
        await project.app.request(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        })
      ).status,
    ).toBe(400);
  expect((await decide(project, { ...proposal, id: "not-a-proposal" }, "accepted")).status).toBe(
    404,
  );
  await writeFile(join(itemPath, "GLOSSARY.md"), "Uncommitted developer work\n");
  expect((await decide(project, proposal, "rejected")).status).toBe(409);
  expect(await readFile(join(itemPath, "GLOSSARY.md"), "utf8")).toBe(
    "Uncommitted developer work\n",
  );
  expect((await snapshot(project)).workItems[0].memoryProposals).toHaveLength(1);
  await writeFile(join(itemPath, ".scratch/first/review.yaml"), "decisions: broken\n");
  expect((await decide(project, proposal, "accepted")).status).toBe(409);
  expect(await readFile(join(itemPath, ".scratch/first/review.yaml"), "utf8")).toBe(
    "decisions: broken\n",
  );
});

test("no non-memory changes become proposals; active stints cannot be decided", async () => {
  const { project } = await fixture([
    { type: "write", path: "implementation.txt", content: "Code" },
    { type: "hang" },
  ]);
  const started = await start(project);
  const response = await project.app.request("/api/work-items/first/memory-proposals/decision", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "proposal", status: "accepted" }),
  });
  expect(response.status).toBe(409);
  await project.app.request(`/api/stints/${started.id}/stop`, { method: "POST" });
  expect((await completed(project, started.id, true)).workItems[0].memoryProposals).toEqual([]);
});

test("memory proposal reader excludes main and automatic merges and retains resolutions", () => {
  const root = mkdtempSync(join(tmpdir(), "merge-proposals-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const put = (name: string, text: string) => writeFileSync(join(root, "docs/adr", name), text);
  try {
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    mkdirSync(join(root, "docs/adr"), { recursive: true });
    for (const name of ["main.md", "auto.md", "resolve.md", "extra.md"])
      put(name, "one\ntwo\nthree\nfour\nfive\n");
    git("add", ".");
    git("commit", "-qm", "common");
    git("checkout", "-qb", "work");
    for (const name of ["auto.md", "resolve.md", "extra.md"])
      put(name, "work\ntwo\nthree\nfour\nfive\n");
    git("add", ".");
    git("commit", "-qm", "work");
    const base = git("rev-parse", "HEAD");
    git("checkout", "-q", "-");
    put("main.md", "main\n");
    for (const name of ["auto.md", "extra.md"]) put(name, "one\ntwo\nthree\nfour\nmain\n");
    put("resolve.md", "main\ntwo\nthree\nfour\nfive\n");
    git("add", ".");
    git("commit", "-qm", "main");
    const mainCommit = git("rev-parse", "HEAD");
    git("checkout", "-q", "work");
    try {
      git("merge", "--no-commit", "--no-ff", mainCommit);
    } catch {}
    put("resolve.md", "resolved\ntwo\nthree\nfour\nfive\n");
    put("extra.md", "work\ntwo\nthree\nfour\nmain\nextra\n");
    const stint = { baseCommit: base, cause: { mergeConflicts: { mainCommit } } } as Stint;
    git("add", ".");
    git("commit", "-qm", "resolved");
    stint.checkpointCommit = git("rev-parse", "HEAD");
    Object.assign(stint, {
      id: "fix",
      workItem: "first",
      ticket: null,
      agent: "codex",
      status: "finished",
      startedAt: "2026-01-01T00:00:00Z",
      endedAt: "2026-01-01T00:01:00Z",
    });
    const files = createMemoryRepoFiles({
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: review",
    });
    const snapshot = indexProject(files, { name: "Test" });
    createMemoryProposalReader(root)(files, snapshot, [stint]);
    expect(snapshot.workItems[0].memoryProposalError).toBeUndefined();
    expect(snapshot.workItems[0].memoryProposals?.map(({ path }) => path).sort()).toEqual([
      "docs/adr/extra.md",
      "docs/adr/resolve.md",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
