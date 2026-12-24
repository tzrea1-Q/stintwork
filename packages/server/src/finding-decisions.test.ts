// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createAgentRegistry } from "@stintwork/agents";
import { createFakeAgentLauncher, fakeAgentProfiles } from "@stintwork/agents/testing";
import {
  indexProject,
  latestReviewStint,
  parseReviewDecisions,
  parseReviewDeveloperNotes,
  type Stint,
  type WorkflowId,
} from "@stintwork/core";
import { ensureWorktree } from "@stintwork/git";
import { Hono } from "hono";
import { afterEach, expect, test, vi } from "vitest";
import { addBriefPreviewRoute } from "./brief-preview.js";
import { createNodeRepoFiles } from "./repo-files.js";
import { addStintHistoryRoute } from "./stint-history.js";
import { addStintRoutes } from "./stints.js";
import { addFindingDecisionRoutes } from "./finding-decisions.js";
import { createProjectFiles } from "./work-item-files.js";
import { readStartIntent, writeStartIntent } from "./next-start.js";
import * as reviewWrites from "./review-writes.js";

const fixtures: { parent: string; stop: () => Promise<void> }[] = [];
const reviewPath = ".scratch/example/review.yaml";
const workflowPath = ".scratch/example/workflow.yaml";
const handoff = "## Where I stopped\nFinished.\n## Unresolved\nNone\n## Suggested next\nReview.";
const findings = ["Missing limit", "Naming mismatch", "Extra finding", "Resolved finding"]
  .map(
    (title) =>
      `## Finding\nAxis: Spec\nSeverity: major\nPath: src/example.ts\nLine: 1\nTitle: ${title}\n### Body\n${title} needs attention.`,
  )
  .join("\n\n");
const primed = new WeakSet<Hono>();
const testWorkflows = new WeakMap<Hono, { root: string; workflow: WorkflowId }>();

function git(root: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function fixture(workflow: WorkflowId = "feature", approved = true, fixAgent = "codex") {
  const parent = mkdtempSync(join(tmpdir(), "stintwork-finding-decisions-"));
  const root = join(parent, "project");
  git(parent, "init", "--quiet", "--initial-branch=main", root);
  git(root, "config", "user.name", "Developer Tests");
  git(root, "config", "user.email", "tests@example.invalid");
  const implementation = workflow === "feature" ? "implement" : workflow === "bug" ? "fix" : "do";
  for (const [path, text] of Object.entries({
    ".gitignore": ".stintwork/local/\n",
    ".scratch/example/spec.md": "# Example\nLimit input.",
    ".scratch/example/issues/01-limit.md": "# Limit\nStatus: resolved\nBlocked by: none",
    ...(approved
      ? {
          [workflowPath]: `workflow: ${workflow}\nstage: review\nstages:\n  ${implementation}:\n    ${fixAgent === "codex" ? "" : `agent: ${fixAgent}\n    `}approved: {by: Developer Tests, at: '2026-10-09T10:00:00Z', commit: previous}\n`,
        }
      : {}),
    "src/example.ts": "export const limit = 1;\n",
  })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git(root, "add", "--all");
  git(root, "commit", "--quiet", "-m", "Fixture");
  const review = createFakeAgentLauncher([], [], {
    afterTurnRequests: [
      [{ type: "message", text: handoff }],
      [{ type: "message", text: findings }],
    ],
  });
  const initialReview = createFakeAgentLauncher([], [], {
    afterTurnRequests: [
      [{ type: "message", text: handoff }],
      [{ type: "message", text: "No findings" }],
    ],
  });
  let reviewCount = 0;
  const implement = createFakeAgentLauncher(
    [
      { type: "expect-prompt", includes: "## Review findings" },
      { type: "expect-prompt", includes: "From review" },
      { type: "expect-prompt", includes: "Missing limit" },
      { type: "expect-prompt", includes: "src/example.ts:1" },
      { type: "message", text: "Feedback received." },
    ],
    [{ type: "message", text: handoff }],
  );
  const registry = createAgentRegistry([
    {
      ...fakeAgentProfiles.codex,
      launch: (options) =>
        (options.prompt.includes("/code-review")
          ? holdReview
            ? heldReview
            : reviewCount++ === 0
              ? initialReview
              : review
          : implement)(options),
    },
    {
      ...fakeAgentProfiles.claude,
      launch: createFakeAgentLauncher([{ type: "hang" }], [], { profile: "claude" }),
    },
  ]);
  const app = new Hono();
  testWorkflows.set(app, { root, workflow });
  const readProjectFiles = createProjectFiles(root);
  const refresh = vi.fn();
  let checking = false;
  let holdReview = false;
  const heldReview = createFakeAgentLauncher(
    [{ type: "hang" }],
    [{ type: "message", text: handoff }],
  );
  const stop = addStintRoutes(
    app,
    root,
    readProjectFiles,
    { agentRegistry: registry, handoffTimeoutMs: 3000 },
    () => {},
    refresh,
    () => checking,
  );
  addStintHistoryRoute(app, createNodeRepoFiles(root));
  addBriefPreviewRoute(app, readProjectFiles, root, registry);
  app.get("/api/project", (context) =>
    context.json(indexProject(readProjectFiles().files, { name: "Project" })),
  );
  fixtures.push({ parent, stop });
  return {
    root,
    app,
    readProjectFiles,
    refresh,
    setChecking: (value: boolean) => {
      checking = value;
    },
    setHoldReview: (value: boolean) => {
      holdReview = value;
    },
  };
}

test("sending findings back starts one fix in Review with the implementation agent", async () => {
  const { app } = fixture("feature", true, "claude");
  const review = await ended(app, (await start(app)).id);
  const ids = review.findings?.findings?.map((finding) => finding.id) ?? [];
  expect(ids).toHaveLength(4);
  const responses = await Promise.all([
    post(app, "/api/work-items/example/findings/send-back", { reason: "Keep the old API." }),
    post(app, "/api/work-items/example/findings/send-back", { reason: "Keep the old API." }),
  ]);
  expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  await expect
    .poll(async () => {
      const intent = await (await app.request("/api/work-items/example/next-start")).json();
      return JSON.stringify({ state: intent?.state, failure: intent?.lastFailure });
    })
    .toBe('{"state":"started"}');
  const intent = await (await app.request("/api/work-items/example/next-start")).json();
  expect(intent).toMatchObject({
    targetStage: "review",
    kind: "fix",
    findingIds: ids,
    agent: "claude",
  });
  const fix = (await (await app.request(`/api/stints/${intent.stintId}`)).json()).stint as Stint;
  expect(fix).toMatchObject({
    stage: "review",
    kind: "fix",
    findingIds: ids,
    agent: "claude",
    status: "running",
  });
  for (const text of [
    "Missing limit",
    "src/example.ts:1",
    "Missing limit needs attention.",
    "Keep the old API.",
  ])
    expect(fix.brief.prompt).toContain(text);
  const snapshot = await (await app.request("/api/project")).json();
  expect(snapshot.workItems[0]).toMatchObject({
    stage: "review",
    stages: { implement: { approved: { by: "Developer Tests", commit: "previous" } } },
    stints: [
      expect.objectContaining({ id: fix.id, kind: "fix", findingIds: ids }),
      expect.objectContaining({ id: review.id, findings: review.findings }),
      expect.objectContaining({ findings: expect.objectContaining({ findings: [] }) }),
    ],
  });
  expect(latestReviewStint(snapshot.workItems[0].stints)?.id).toBe(review.id);
  expect((await post(app, "/api/work-items/example/findings/send-back")).status).toBe(409);
});

test("send-back reports unavailable wiring without recording a decision", async () => {
  const { app, root, readProjectFiles, worktree } = await reviewed();
  const head = git(worktree, "rev-parse", "HEAD");
  const isolated = new Hono();
  addFindingDecisionRoutes(
    isolated,
    root,
    readProjectFiles,
    () => {},
    () => false,
    new Set(),
    () => false,
  );
  const response = await post(isolated, "/api/work-items/example/findings/send-back");
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ code: "fix-start-unavailable" });
  expect(git(worktree, "rev-parse", "HEAD")).toBe(head);
  expect(await (await app.request("/api/work-items/example/next-start")).json()).toBeNull();
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const { parent, stop } of fixtures.splice(0)) {
    await stop();
    rmSync(parent, { recursive: true, force: true });
  }
});

function post(app: Hono, path: string, body: unknown = {}) {
  return app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
function decide(app: Hono, id: string, status: string, reason = "") {
  return post(app, "/api/work-items/example/findings/decision", { id, status, reason });
}
async function start(app: Hono, ticket: number | null = null) {
  if (!primed.has(app)) {
    primed.add(app);
    const initial = await post(app, "/api/stints", { workItem: "example", agent: "codex", ticket });
    expect(initial.status).toBe(201);
    const first = (await initial.json()).stint as Stint;
    expect((await ended(app, first.id)).findings?.findings).toEqual([]);
  }
  const setup = testWorkflows.get(app);
  if (setup) {
    // These tests exercise developer decisions on a waiting review. Restore the
    // normal workflow after the report so that send-back can select its agent.
    const file = join(setup.root, ".stintwork/workflows", `${setup.workflow}.yaml`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      `id: ${setup.workflow}\nname: Test\ndefaultAgent: codex\nstages:\n  - { id: review, name: Review, column: review, skill: /code-review, gate: evidence }\n  - { id: ship, name: Ship, column: ship, skill: null, gate: merge }\n`,
    );
  }
  const response = await post(app, "/api/stints", { workItem: "example", agent: "codex", ticket });
  expect(response.status).toBe(201);
  return (await response.json()).stint as Stint;
}
async function ended(app: Hono, id: string) {
  let stint: Stint;
  await expect
    .poll(
      async () => {
        ({ stint } = await (await app.request(`/api/stints/${id}`)).json());
        return stint.status;
      },
      { timeout: 10_000 },
    )
    .not.toBe("running");
  const setup = testWorkflows.get(app);
  if (setup)
    rmSync(join(setup.root, ".stintwork/workflows", `${setup.workflow}.yaml`), { force: true });
  return (await (await app.request(`/api/stints/${id}`)).json()).stint as Stint;
}
async function reviewed(workflow: WorkflowId = "feature", fixAgent = "codex") {
  const context = fixture(workflow, true, fixAgent);
  const stint = await ended(context.app, (await start(context.app)).id);
  expect(stint.status, stint.error).toBe("finished");
  expect(stint.findings?.findings).toHaveLength(4);
  return {
    ...context,
    stint,
    ids: stint.findings?.findings?.map((finding) => finding.id) ?? [],
    worktree: stint.worktree.path,
  };
}

test("resolve, accept with reason and reopen persist one decision per finding id, with identity and commits", async () => {
  const { root, app, worktree, ids, refresh } = await reviewed();
  writeFileSync(join(worktree, "unrelated.txt"), "Keep staged work");
  git(worktree, "add", "unrelated.txt");
  for (const [status, reason] of [
    ["resolved", ""],
    ["accepted", "  Existing callers need this.  "],
    ["open", ""],
  ]) {
    const response = await decide(app, ids[0], status, reason);
    expect(response.status).toBe(200);
    const { decision, commit } = await response.json();
    expect(decision).toEqual({
      id: ids[0],
      kind: "finding",
      status,
      reason: reason.trim(),
      by: "Developer Tests",
      at: expect.any(String),
    });
    expect(Number.isFinite(Date.parse(decision.at))).toBe(true);
    expect(git(worktree, "log", "-1", "--format=%s")).toBe(
      `Record finding ${ids[0]} as ${status} for example`,
    );
    expect(git(worktree, "show", "--format=", "--name-only", commit)).toBe(reviewPath);
    expect(parseReviewDecisions(readFileSync(join(worktree, reviewPath), "utf8"))).toEqual([
      decision,
    ]);
    const snapshot = await (await app.request("/api/project")).json();
    expect(snapshot.workItems[0].reviewDecisions).toEqual([decision]);
  }
  expect(git(worktree, "diff", "--cached", "--name-only")).toBe("unrelated.txt");
  expect(existsSync(join(root, reviewPath))).toBe(false);
  expect(refresh).toHaveBeenCalled();
  const before = git(worktree, "rev-parse", "HEAD");
  expect((await decide(app, ids[0], "open")).status).toBe(200);
  expect(git(worktree, "rev-parse", "HEAD")).toBe(before);
});

test("send back records only open findings and preserves Implement approval", async () => {
  const { app, root, worktree, ids } = await reviewed("feature", "claude");
  expect((await decide(app, ids[1], "accepted", "Deliberate compatibility")).status).toBe(200);
  expect((await decide(app, ids[3], "resolved")).status).toBe(200);
  const before = git(worktree, "rev-parse", "HEAD");
  const response = await post(app, "/api/work-items/example/findings/send-back");
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result).toMatchObject({
    stage: "review",
    record: { by: "Developer Tests", commit: before },
    decisions: [
      { id: ids[0], status: "sent-back" },
      { id: ids[2], status: "sent-back" },
    ],
  });
  expect(git(worktree, "show", "--format=", "--name-only", result.commit)).toBe(reviewPath);
  for (const id of [ids[0], ids[2]])
    expect(git(worktree, "log", "-1", "--format=%B")).toContain(
      `Record finding ${id} as sent-back for example`,
    );
  const snapshot = await (await app.request("/api/project")).json();
  expect(snapshot.workItems[0]).toMatchObject({
    stage: "review",
    stages: {
      implement: {
        approved: { by: "Developer Tests", at: "2026-10-09T10:00:00Z", commit: "previous" },
      },
    },
  });
  expect(snapshot.workItems[0].stages.implement.reopened).toBeUndefined();
  expect(readFileSync(join(root, workflowPath), "utf8")).toContain("stage: review");
  const reviewText = readFileSync(join(worktree, reviewPath), "utf8");
  expect(parseReviewDecisions(reviewText).find((decision) => decision.id === ids[1])).toMatchObject(
    { status: "accepted" },
  );
  const notes = parseReviewDeveloperNotes(reviewText);
  expect(notes).toHaveLength(1);
  expect(notes[0]).toMatchObject({ source: "review", at: result.record.at });
  await expect
    .poll(
      async () => (await (await app.request("/api/work-items/example/next-start")).json())?.state,
    )
    .toBe("started");
  const intent = await (await app.request("/api/work-items/example/next-start")).json();
  const fix: Stint = (await (await app.request(`/api/stints/${intent.stintId}`)).json()).stint;
  expect(fix.brief.developerNotes).toEqual(notes);
  for (const text of ["## Review findings", "Missing limit", "Extra finding"])
    expect(fix.brief.prompt).toContain(text);
  for (const text of ["Naming mismatch", "Resolved finding"])
    expect(fix.brief.prompt).not.toContain(text);
  expect(parseReviewDeveloperNotes(readFileSync(join(worktree, reviewPath), "utf8"))).toEqual(
    notes,
  );
  expect((await post(app, "/api/work-items/example/findings/send-back")).status).toBe(409);
});

test.each(["reviewNote", "reReview"] as const)(
  "send-back refuses a pending %s start without changing decisions or intent",
  async (cause) => {
    const { app, root, worktree } = await reviewed();
    const intent = {
      workItem: "example",
      cause: {
        stage: "review",
        commit: git(worktree, "rev-parse", "HEAD"),
        ...(cause === "reviewNote"
          ? { reviewNote: "review:note" }
          : { reReview: { fixStintId: "fix-1" } }),
      },
      targetStage: "review",
      ...(cause === "reviewNote" ? { kind: "fix" as const, findingIds: ["review-1:1"] } : {}),
      agent: "codex",
      settings: { permissionLevel: "edit-freely" as const },
      startId: "11111111-1111-4111-8111-111111111111",
      state: "close-pending" as const,
      attempts: [],
    };
    const head = git(worktree, "rev-parse", "HEAD");
    for (const state of [
      ...(cause === "reReview" ? (["close-pending"] as const) : []),
      "ready",
      "starting",
      "uncertain",
    ] as const) {
      writeStartIntent(root, { ...intent, state });
      const before = readStartIntent(root, "example");
      expect((await post(app, "/api/work-items/example/findings/send-back")).status).toBe(409);
      expect(readStartIntent(root, "example")).toEqual(before);
      expect(git(worktree, "rev-parse", "HEAD")).toBe(head);
    }
    if (cause === "reviewNote") {
      writeStartIntent(root, { ...intent, state: "close-pending" });
      expect((await post(app, "/api/work-items/example/findings/send-back")).status).toBe(200);
      expect(readStartIntent(root, "example")?.startId).not.toBe(intent.startId);
    }
  },
);

test("send back from inferred Review preserves the chosen Review agent without inventing approval", async () => {
  const { app, root } = fixture("feature", false);
  const inferred = await (await app.request("/api/project")).json();
  expect(inferred.workItems[0]).toMatchObject({ stage: "review", inferred: true, stages: {} });
  await ensureWorktree(root, "example");
  expect(
    (await post(app, "/api/work-items/example/stages/review/agent", { agent: "codex" })).status,
  ).toBe(200);
  const review = await ended(app, (await start(app)).id);
  expect(review.status, review.error).toBe("finished");
  expect(review.findings?.findings).toHaveLength(4);
  const worktree = review.worktree.path;
  const chosen = await (await app.request("/api/project")).json();
  expect(chosen.workItems[0].stages).toEqual({ review: { agent: "codex" } });
  const before = git(worktree, "rev-parse", "HEAD");
  const response = await post(app, "/api/work-items/example/findings/send-back");
  expect(response.status, await response.clone().text()).toBe(200);
  const result = await response.json();
  expect(result).toMatchObject({
    stage: "review",
    record: { by: "Developer Tests", at: expect.any(String), commit: before, source: "review" },
    decisions: review.findings?.findings?.map(({ id }) => ({ id, status: "sent-back" })),
  });
  expect(git(worktree, "rev-list", "--count", `${before}..HEAD`)).toBe("1");
  expect(git(worktree, "show", "--format=", "--name-only", result.commit)).toBe(reviewPath);
  const snapshot = await (await app.request("/api/project")).json();
  expect(snapshot.workItems[0]).toMatchObject({
    stage: "review",
    stages: { review: { agent: "codex" } },
  });
  expect(snapshot.workItems[0].stages.implement?.approved).toBeUndefined();
  expect(
    snapshot.workItems[0].tickets.every(({ resolved }: { resolved: boolean }) => resolved),
  ).toBe(true);
  await expect
    .poll(
      async () => (await (await app.request("/api/work-items/example/next-start")).json())?.state,
    )
    .toBe("started");
  const intent = await (await app.request("/api/work-items/example/next-start")).json();
  const fix: Stint = (await (await app.request(`/api/stints/${intent.stintId}`)).json()).stint;
  expect(fix.stage).toBe("review");
  expect(fix.brief.developerNotes).toHaveLength(1);
  expect(fix.brief.developerNotes?.[0]).toMatchObject({ source: "review", at: result.record.at });
  expect(fix.brief.prompt).toContain("Missing limit needs attention.");
});

test("send back selects one finding and starts a Review fix", async () => {
  const { app } = fixture();
  const review = await ended(app, (await start(app)).id);
  const findings = review.findings?.findings ?? [];
  expect(findings.length).toBeGreaterThan(1);
  expect(
    (
      await post(app, "/api/work-items/example/findings/send-back", {
        ids: [findings[0].id, "missing"],
      })
    ).status,
  ).toBe(409);
  const response = await post(app, "/api/work-items/example/findings/send-back", {
    ids: [findings[0].id],
  });
  expect(response.status, await response.clone().text()).toBe(200);
  expect((await response.json()).decisions).toEqual([
    expect.objectContaining({ id: findings[0].id, status: "sent-back" }),
  ]);
  await expect
    .poll(
      async () => (await (await app.request("/api/work-items/example/next-start")).json())?.state,
    )
    .toBe("started");
  const intent = await (await app.request("/api/work-items/example/next-start")).json();
  const fix: Stint = (await (await app.request(`/api/stints/${intent.stintId}`)).json()).stint;
  expect(fix.stage).toBe("review");
  expect(fix.brief.prompt).toContain(findings[0].title);
  expect(fix.brief.prompt).not.toContain(findings[1].title);
});

test("accepts several findings atomically and rejects unknown ids", async () => {
  const { app, ids, worktree } = await reviewed();
  const path = "/api/work-items/example/findings/decision";
  const before = git(worktree, "rev-parse", "HEAD").trim();
  expect(
    (await post(app, path, { ids: [ids[0], "missing"], status: "accepted", reason: "OK" })).status,
  ).toBe(404);
  expect(git(worktree, "rev-parse", "HEAD").trim()).toBe(before);
  const response = await post(app, path, {
    ids: ids.slice(0, 2),
    status: "accepted",
    reason: "OK",
  });
  expect(response.status).toBe(200);
  expect((await response.json()).decisions).toEqual(
    ids.slice(0, 2).map((id) => expect.objectContaining({ id, status: "accepted", reason: "OK" })),
  );
  expect(git(worktree, "rev-parse", "HEAD^").trim()).toBe(before);
});

test.each([
  { id: "finding", status: "accepted" },
  { id: "finding", status: "accepted", reason: " " },
  { id: "finding", status: "resolved", reason: 42 },
  { id: "finding", status: ["open"] },
  { id: "finding", status: "sent-back" },
  { id: "", status: "open" },
  { ids: [], status: "open" },
  { ids: ["a", "a"], status: "open" },
  { ids: ["a", 1], status: "open" },
  { id: "a", ids: ["a"], status: "open" },
  [],
  null,
])("rejects invalid finding actions: %j", async (body) => {
  const { app } = fixture();
  expect((await post(app, "/api/work-items/example/findings/decision", body)).status).toBe(400);
});

test("rejects foreign origins and invalid JSON without touching the branch", async () => {
  const { app } = fixture();
  const path = "/api/work-items/example/findings/decision";
  expect(
    (await app.request(path, { method: "POST", headers: { Origin: "https://foreign.invalid" } }))
      .status,
  ).toBe(403);
  expect((await app.request(path, { method: "POST" })).status).toBe(400);
  expect(
    (
      await app.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{",
      })
    ).status,
  ).toBe(400);
  expect((await post(app, "/api/work-items/missing/findings/send-back")).status).toBe(404);
});

test("unknown findings, active checks, dirty review files and invalid workflow files cannot be decided or sent back", async () => {
  const { app, ids, worktree, setChecking } = await reviewed();
  expect((await decide(app, "unknown:1", "resolved")).status).toBe(404);
  setChecking(true);
  expect((await decide(app, ids[0], "resolved")).status).toBe(409);
  expect((await post(app, "/api/work-items/example/findings/send-back")).status).toBe(409);
  setChecking(false);
  writeFileSync(join(worktree, reviewPath), "decisions: []\n");
  expect((await decide(app, ids[0], "resolved")).status).toBe(409);
  expect((await post(app, "/api/work-items/example/findings/send-back")).status).toBe(409);
  rmSync(join(worktree, reviewPath));
  writeFileSync(join(worktree, workflowPath), "workflow: [\n");
  expect((await post(app, "/api/work-items/example/findings/send-back")).status).toBe(409);
  expect(existsSync(join(worktree, reviewPath))).toBe(false);
});

test.each([
  ["bug", "fix"],
  ["quick", "do"],
] as const)(
  "send back uses the %s workflow's %s agent in Review",
  async (workflow, implementation) => {
    const { app } = await reviewed(workflow);
    const response = await post(app, "/api/work-items/example/findings/send-back");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ stage: "review" });
    await expect
      .poll(
        async () => (await (await app.request("/api/work-items/example/next-start")).json())?.state,
      )
      .toBe("started");
    const intent = await (await app.request("/api/work-items/example/next-start")).json();
    const fix: Stint = (await (await app.request(`/api/stints/${intent.stintId}`)).json()).stint;
    expect(fix).toMatchObject({ stage: "review", kind: "fix", agent: "codex" });
    expect(fix.brief.prompt).toContain("## Review findings");
    const snapshot = await (await app.request("/api/project")).json();
    expect(snapshot.workItems[0].stages[implementation].approved).toMatchObject({
      commit: "previous",
    });
    expect(snapshot.workItems[0].stages[implementation].reopened).toBeUndefined();
  },
);

test("no open findings means no send-back write or developer note", async () => {
  const { app, ids, worktree } = await reviewed();
  for (const id of ids) expect((await decide(app, id, "resolved")).status).toBe(200);
  const head = git(worktree, "rev-parse", "HEAD");
  expect((await post(app, "/api/work-items/example/findings/send-back")).status).toBe(409);
  expect(git(worktree, "rev-parse", "HEAD")).toBe(head);
  expect(parseReviewDeveloperNotes(readFileSync(join(worktree, reviewPath), "utf8"))).toEqual([]);
});

test("active review stints cannot be decided or sent back", async () => {
  const { app, ids, setHoldReview } = await reviewed();
  setHoldReview(true);
  const active = await start(app);
  expect(active.status).toBe("running");
  expect((await decide(app, ids[0], "resolved")).status).toBe(409);
  expect((await post(app, "/api/work-items/example/findings/send-back")).status).toBe(409);
});

test("failed send-back commits roll back workflow, decisions and review notes", async () => {
  const { app, worktree } = await reviewed();
  const before = git(worktree, "rev-parse", "HEAD");
  const workflow = readFileSync(join(worktree, workflowPath), "utf8");
  const hook = git(worktree, "rev-parse", "--git-path", "hooks/pre-commit");
  writeFileSync(hook, "#!/bin/sh\nexit 1\n");
  chmodSync(hook, 0o755);
  expect((await post(app, "/api/work-items/example/findings/send-back")).status).toBe(409);
  expect(git(worktree, "rev-parse", "HEAD")).toBe(before);
  expect(readFileSync(join(worktree, workflowPath), "utf8")).toBe(workflow);
  expect(existsSync(join(worktree, reviewPath))).toBe(false);
  expect(git(worktree, "status", "--porcelain")).toBe("");
  const pending = await (await app.request("/api/work-items/example/next-start")).json();
  expect(pending).toBeNull();
  rmSync(hook);
  expect((await post(app, "/api/work-items/example/findings/send-back")).status).toBe(200);
  await expect
    .poll(
      async () => (await (await app.request("/api/work-items/example/next-start")).json())?.state,
    )
    .toBe("started");
  const started = await (await app.request("/api/work-items/example/next-start")).json();
  expect(started.kind).toBe("fix");
});

test("a concurrent finding or gate write is refused while send back is committing", async () => {
  const { app, ids } = await reviewed();
  const original = reviewWrites.saveWorkItemReview;
  let release = () => {};
  let entered = () => {};
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.spyOn(reviewWrites, "saveWorkItemReview").mockImplementation(async (...args) => {
    entered();
    await blocked;
    return original(...args);
  });
  const pending = post(app, "/api/work-items/example/findings/send-back");
  await started;
  try {
    expect((await decide(app, ids[0], "resolved")).status).toBe(409);
    expect((await post(app, "/api/work-items/example/gates/implement/reopen")).status).toBe(409);
    expect((await post(app, "/api/stints", { workItem: "example", agent: "codex" })).status).toBe(
      409,
    );
  } finally {
    release();
  }
  expect((await pending).status).toBe(200);
});
