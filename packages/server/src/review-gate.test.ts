// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createAgentRegistry, type AgentStintOptions } from "@stintwork/agents";
import {
  createFakeAgentLauncher,
  fakeAgentProfiles,
  type FakeAgentStep,
} from "@stintwork/agents/testing";
import {
  evidenceStale,
  gateReadiness,
  recordReviewDecision,
  recordReviewDeveloperNote,
  type ProjectSnapshot,
  type Stint,
  type WorkItemChecks,
} from "@stintwork/core";
import { afterEach, expect, test } from "vitest";
import { createProjectServer } from "./index.js";
import { writeStartIntent } from "./next-start.js";

const fixtures: { parent: string; project: ReturnType<typeof createProjectServer> }[] = [];
const endpoint = "/api/work-items/first";
const findingReply =
  "## Finding\nAxis: Spec\nSeverity: major\nPath: src/example.ts\nLine: 1\nTitle: Missing limit\n### Body\nBound the input.";
const handoff =
  "## Where I stopped\nFinished.\n## Unresolved\nNone\n## Suggested next\nReview the evidence.";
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
  replies = [findingReply, "No findings"],
  work: readonly FakeAgentStep[] = [],
  noImplementation = false,
  historical = false,
  fixWork: readonly FakeAgentStep[] = [],
) {
  const parent = await mkdtemp(join(tmpdir(), "stintwork-review-gate-"));
  const root = join(parent, "project");
  git(parent, "init", "--quiet", "--initial-branch=main", root);
  git(root, "config", "user.name", "Developer Tests");
  git(root, "config", "user.email", "tests@example.invalid");
  for (const [path, text] of Object.entries({
    "web/index.html": "<!doctype html><title>Stintwork</title>",
    "AGENTS.md": "Conventions",
    "GLOSSARY.md": "Original glossary\n",
    ".gitignore": ".stintwork/local/\n",
    ".stintwork/config": "checks:\n  - name: Test\n    command: node check.cjs\n",
    "check.cjs": "console.log('passed');\n",
    ".scratch/first/spec.md": "# First\nBound the input.",
    ".scratch/first/issues/01-limit.md": "# Limit\nStatus: resolved\nBlocked by: none",
    ".scratch/first/workflow.yaml": historical
      ? "workflow: feature\nstage: implement\nstages:\n  implement:\n    approved: { by: Developer, at: '2026-10-09T10:00:00Z', commit: previous }\n    reopened: { by: Developer, at: '2026-10-10T10:00:00Z', source: review, commit: previous }\n"
      : "workflow: feature\nstage: review\n",
    ...(historical
      ? {
          ".scratch/first/review.yaml": recordReviewDeveloperNote(
            recordReviewDecision(undefined, {
              id: "old-review:1",
              kind: "finding",
              status: "sent-back",
              reason: "",
              by: "Developer",
              at: "2026-10-10T10:00:00Z",
            }),
            {
              id: "review:old",
              source: "review",
              at: "2026-10-10T10:00:00Z",
              text: "Fix the old finding.",
            },
          ),
        }
      : {}),
    ...(noImplementation
      ? {
          ".stintwork/workflows/feature.yaml":
            "id: feature\nname: Feature\ndefaultAgent: codex\nstages:\n  - { id: review, name: Review, column: review, skill: /code-review, gate: evidence }\n  - { id: ship, name: Ship, column: ship, skill: null, gate: merge }\n",
        }
      : {}),
    "src/example.ts": "export const limit = 1;\n",
  }))
    await write(root, path, text);
  git(root, "add", ".");
  git(root, "commit", "--quiet", "-m", "Fixture");
  let reviewCount = 0;
  const options = {
    agentRegistry: createAgentRegistry([
      { ...fakeAgentProfiles.codex, launch: createFakeAgentLauncher([]) },
      { ...fakeAgentProfiles.claude, launch: createFakeAgentLauncher([]) },
    ]),
    handoffTimeoutMs: 3000,
    launchAgent: (options: AgentStintOptions) => {
      const isReview = options.prompt.includes("/code-review");
      const reply = isReview ? (replies[reviewCount++] ?? "No findings") : "No findings";
      return createFakeAgentLauncher(isReview ? (reviewCount === 1 ? work : []) : fixWork, [], {
        profile: options.agent === "claude" ? "claude" : "codex",
        expectElicitation: fixWork.some((step) => step.type === "question"),
        afterTurnRequests: [
          [{ type: "message", text: isReview || !fixWork.length ? handoff : "Continued" }],
          [{ type: "message", text: isReview ? reply : handoff }],
        ],
      })(options);
    },
  };
  const project = createProjectServer(root, join(root, "web"), options);
  const entry = { parent, project };
  fixtures.push(entry);
  const restart = async () => {
    await entry.project.stop();
    entry.project = createProjectServer(root, join(root, "web"), options);
    return entry.project;
  };
  return { root, project, restart };
}
afterEach(async () => {
  for (const { parent, project } of fixtures.splice(0)) {
    await project.stop();
    await rm(parent, { recursive: true, force: true });
  }
});

test("a workflow without implementation keeps findings actionable at the Review gate", async () => {
  const { project } = await fixture([findingReply], [], true);
  const review = await stint(project);
  const response = await post(project, `${endpoint}/findings/send-back`);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: "no-implementation-stage" });
  const snapshot = await item(project);
  expect(snapshot).toMatchObject({ stage: "review", sendBackReason: "no-implementation-stage" });
  expect(snapshot.stints).toHaveLength(1);
  expect(await (await project.app.request(`${endpoint}/next-start`)).json()).toBeNull();
  expect(
    (
      await post(project, `${endpoint}/findings/decision`, {
        id: review.findings?.findings?.[0].id,
        status: "resolved",
      })
    ).status,
  ).toBe(200);
});

test("historical sent-back records do not authorize a start across restart; the developer can continue", async () => {
  const { root, project, restart } = await fixture([findingReply], [], false, true);
  const workflow = await readFile(join(root, ".scratch/first/workflow.yaml"), "utf8");
  const review = await readFile(join(root, ".scratch/first/review.yaml"), "utf8");
  let server = project;
  for (let run = 0; run < 2; run++) {
    for (let count = 0; count < 2; count++) {
      const snapshot = await item(server);
      expect(snapshot).toMatchObject({
        stage: "implement",
        reviewDecisions: [{ id: "old-review:1", status: "sent-back" }],
      });
      expect(snapshot.stints).toHaveLength(0);
      expect(await (await server.app.request(`${endpoint}/next-start`)).json()).toBeNull();
    }
    if (run === 0) server = await restart();
  }
  expect(await readFile(join(root, ".scratch/first/workflow.yaml"), "utf8")).toBe(workflow);
  expect(await readFile(join(root, ".scratch/first/review.yaml"), "utf8")).toBe(review);
  server = await restart();
  const originalStages = (await item(server)).stages;
  const continued = await stint(server);
  expect(continued.stage).toBe("implement");
  expect(continued.kind).toBeUndefined();
  expect(await readFile(join(continued.worktree.path, ".scratch/first/review.yaml"), "utf8")).toBe(
    review,
  );
  const stages = (await item(server)).stages;
  expect(stages.implement.approved).toEqual(originalStages.implement.approved);
  expect(stages.implement.reopened).toEqual(originalStages.implement.reopened);
});

test("an old finding decision does not decide a finding in a new Review report", async () => {
  const { project } = await fixture([findingReply, findingReply]);
  const first = await stint(project);
  const firstId = first.findings?.findings?.[0].id;
  expect(
    (
      await post(project, `${endpoint}/findings/decision`, {
        id: firstId,
        status: "accepted",
        reason: "Old report only",
      })
    ).status,
  ).toBe(200);
  const second = await stint(project);
  const secondId = second.findings?.findings?.[0].id;
  expect(secondId).toBeTruthy();
  expect(secondId).not.toBe(firstId);
  const snapshot = await item(project);
  expect(snapshot.reviewDecisions).toContainEqual(
    expect.objectContaining({ id: firstId, status: "accepted" }),
  );
  expect(snapshot.reviewDecisions?.some(({ id }) => id === secondId)).toBe(false);
  expect(gateReadiness(snapshot).conditions).toContainEqual(
    expect.objectContaining({ id: "findings", ready: false }),
  );
});

test("recovery starts a close-pending fix only after its review decision is committed", async () => {
  const { root, project, restart } = await fixture();
  const review = await stint(project);
  const id = review.findings?.findings?.[0].id;
  expect(id).toBeDefined();
  const noteId = "review:recovery-test";
  const base = git(review.worktree.path, "rev-parse", "HEAD");
  writeStartIntent(root, {
    workItem: "first",
    cause: { stage: "review", commit: base, reviewNote: noteId },
    targetStage: "review",
    kind: "fix",
    findingIds: [id as string],
    agent: "codex",
    settings: { permissionLevel: "edit-freely" },
    startId: "recovery-test",
    state: "close-pending",
    attempts: [],
  });
  let server = await restart();
  expect((await item(server)).stints).toHaveLength(1);
  expect(await (await server.app.request(`${endpoint}/next-start`)).json()).toMatchObject({
    state: "close-pending",
    attempts: [],
  });
  let text = recordReviewDecision(undefined, {
    id: id as string,
    kind: "finding",
    status: "sent-back",
    reason: "",
    by: "Developer",
    at: "2026-10-10T10:00:00Z",
  });
  text = recordReviewDeveloperNote(text, {
    id: noteId,
    source: "review",
    at: "2026-10-10T10:00:00Z",
    text: "Fix the finding.",
  });
  await write(review.worktree.path, ".scratch/first/review.yaml", text);
  git(review.worktree.path, "add", ".scratch/first/review.yaml");
  git(review.worktree.path, "commit", "-m", "Record send-back");
  server = await restart();
  await expect
    .poll(async () => (await (await server.app.request(`${endpoint}/next-start`)).json())?.state)
    .toBe("started");
  const intent = await (await server.app.request(`${endpoint}/next-start`)).json();
  await expect
    .poll(
      async () =>
        (await (await server.app.request(`/api/stints/${intent.stintId}`)).json()).stint.status,
    )
    .toBe("finished");
  expect((await item(server)).stints.filter((entry) => entry.kind === "fix")).toHaveLength(1);
  server = await restart();
  expect((await item(server)).stints.filter((entry) => entry.kind === "fix")).toHaveLength(1);
});

test.each(["queued", "stop"] as const)(
  "a fix waits for the %s reply before finishing",
  async (scenario) => {
    const { project } = await fixture([findingReply], [], false, false, [
      { type: "delay", milliseconds: scenario === "stop" ? 30000 : 1500 },
    ]);
    await stint(project);
    expect((await post(project, `${endpoint}/findings/send-back`)).status).toBe(200);
    await expect
      .poll(async () => (await (await project.app.request(`${endpoint}/next-start`)).json())?.state)
      .toBe("started");
    const { stintId } = await (await project.app.request(`${endpoint}/next-start`)).json();
    if (scenario === "stop") {
      expect((await post(project, `/api/stints/${stintId}/interrupt`)).status).toBe(202);
      await expect
        .poll(
          async () =>
            (await (await project.app.request(`/api/stints/${stintId}`)).json()).stint.turnStopped,
        )
        .toBe(true);
    }
    expect(
      (await post(project, `/api/stints/${stintId}/replies`, { id: "continue", text: "Continue" }))
        .status,
    ).toBe(202);
    expect((await (await project.app.request(`/api/stints/${stintId}`)).json()).stint.status).toBe(
      "running",
    );
    await expect
      .poll(
        async () =>
          (await (await project.app.request(`/api/stints/${stintId}`)).json()).stint.status,
      )
      .toBe("finished");
    const fix: Stint = (await (await project.app.request(`/api/stints/${stintId}`)).json()).stint;
    expect(fix.handoff).toBeTruthy();
    expect(fix.findings).toBeUndefined();
  },
);

test.each(["permission", "question"] as const)(
  "a fix remains open for a pending %s",
  async (kind) => {
    const step: FakeAgentStep =
      kind === "question"
        ? { type: "question", mode: "form", expected: { action: "cancel" } }
        : {
            type: "permission",
            toolCall: { toolCallId: "fix-command", title: "Run command", kind: "execute" },
            options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
            expectedOptionId: "allow",
          };
    const { project } = await fixture([findingReply], [], false, false, [step]);
    await stint(project);
    expect((await post(project, `${endpoint}/findings/send-back`)).status).toBe(200);
    await expect
      .poll(async () => (await (await project.app.request(`${endpoint}/next-start`)).json())?.state)
      .toBe("started");
    const { stintId } = await (await project.app.request(`${endpoint}/next-start`)).json();
    await expect
      .poll(async () => {
        const fix: Stint = (await (await project.app.request(`/api/stints/${stintId}`)).json())
          .stint;
        return fix.events.some((event) => event.type === `${kind}_request`);
      })
      .toBe(true);
    expect((await (await project.app.request(`/api/stints/${stintId}`)).json()).stint.status).toBe(
      "running",
    );
    expect((await post(project, `/api/stints/${stintId}/stop`)).status).toBe(202);
    await expect
      .poll(
        async () =>
          (await (await project.app.request(`/api/stints/${stintId}`)).json()).stint.status,
      )
      .toBe("stopped");
  },
);
function post(project: ReturnType<typeof createProjectServer>, path: string, body = {}) {
  return project.app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
async function item(project: ReturnType<typeof createProjectServer>) {
  const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
  return snapshot.workItems[0];
}
async function stint(project: ReturnType<typeof createProjectServer>) {
  const response = await post(project, "/api/stints", { workItem: "first" });
  const body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(201);
  const { stint: started } = body;
  let result: Stint | undefined;
  await expect
    .poll(async () => {
      ({ stint: result } = await (await project.app.request(`/api/stints/${started.id}`)).json());
      return result?.status;
    })
    .toBe("finished");
  return result as Stint;
}
async function checks(project: ReturnType<typeof createProjectServer>) {
  expect((await post(project, `${endpoint}/checks`)).status).toBe(202);
  let result: WorkItemChecks | undefined;
  await expect
    .poll(async () => {
      result = await (await project.app.request(`${endpoint}/checks`)).json();
      return result?.checkExecution;
    })
    .toBeNull();
  expect(result?.checks.every(({ status }) => status === "passed")).toBe(true);
  return result as WorkItemChecks;
}
async function refused(project: ReturnType<typeof createProjectServer>) {
  const response = await post(project, `${endpoint}/gates/review/approve`);
  expect(response.status).toBe(409);
  expect((await item(project)).stage).toBe("review");
  return response.json();
}

test("close-stage exposes Review evidence and approves only after findings and checks are settled", async () => {
  const { project } = await fixture();
  const review = await stint(project);
  const preview = await (await project.app.request(`${endpoint}/close-stage`)).json();
  expect(preview.blockers).not.toContain("not-manual-gate");
  expect(preview.requirements).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: "findings", ready: false }),
      expect.objectContaining({ id: "checks", ready: false }),
    ]),
  );
  const close = () =>
    post(project, `${endpoint}/close-stage`, {
      decisions: {},
      previewHashes: {},
      unresolvedConfirmed: false,
    });
  expect((await close()).status).toBe(409);
  await checks(project);
  expect(
    (
      await post(project, `${endpoint}/findings/decision`, {
        id: review.findings?.findings?.[0].id,
        status: "accepted",
        reason: "Intentional",
      })
    ).status,
  ).toBe(200);
  const approved = await close();
  expect(await approved.json()).toMatchObject({ stage: "ship" });
  expect(approved.status).toBe(200);
}, 30_000);

test.each([
  "missing-check",
  "failed-check",
  "stale",
  "invalid-report",
  "missing-report",
  "risky",
] as const)(
  "close-stage reports the %s evidence blocker",
  async (scenario) => {
    const { project, root } = await fixture([
      scenario === "invalid-report" ? "Invalid findings" : "No findings",
    ]);
    const review = await stint(project);
    if (scenario === "missing-report") {
      const path = join(root, ".stintwork/local/stints", `${review.id}.jsonl`);
      const entries = (await readFile(path, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      delete entries.find((entry) => entry.type === "ended").findings;
      for (const entry of entries) if (entry.progress) delete entry.progress.findings;
      await writeFile(path, `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
      expect(
        (await (await project.app.request(`/api/stints/${review.id}`)).json()).stint.findings,
      ).toBeUndefined();
    }
    if (scenario !== "missing-check") await checks(project);
    if (scenario === "failed-check") {
      await write(
        root,
        ".stintwork/config",
        "checks:\n  - name: Test\n    command: node -e 'process.exit(1)'\n",
      );
      expect((await post(project, `${endpoint}/checks`)).status).toBe(202);
      await expect.poll(async () => (await item(project)).checks?.[0].status).toBe("failed");
    }
    if (scenario === "stale" || scenario === "risky") {
      const path = scenario === "stale" ? "src/example.ts" : ".env";
      await write(review.worktree.path, path, "changed\n");
      git(review.worktree.path, "add", "--", path);
      git(review.worktree.path, "commit", "-qm", "Change reviewed content");
    }
    const preview = await (await project.app.request(`${endpoint}/close-stage`)).json();
    const id =
      scenario === "invalid-report" || scenario === "missing-report"
        ? "review"
        : scenario === "stale"
          ? "freshness"
          : scenario === "risky"
            ? "risky-paths"
            : "checks";
    expect(preview.requirements).toContainEqual(expect.objectContaining({ id, ready: false }));
    const response = await post(project, `${endpoint}/close-stage`, {
      decisions: {},
      previewHashes: {},
      unresolvedConfirmed: false,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "approval-failed",
      conditions: expect.arrayContaining([expect.objectContaining({ id, ready: false })]),
    });
    expect((await item(project)).stage).toBe("review");
  },
  30_000,
);

test("a changed Review condition fails at approval and retry resumes after checks pass", async () => {
  const { project, root } = await fixture(["No findings"]);
  const review = await stint(project);
  await checks(project);
  const preview = await (await project.app.request(`${endpoint}/close-stage`)).json();
  expect(preview.requirements.every((condition: { ready: boolean }) => condition.ready)).toBe(true);
  await write(
    root,
    ".stintwork/config",
    "checks:\n  - name: Test\n    command: node -e 'process.exit(1)'\n",
  );
  const close = () =>
    post(project, `${endpoint}/close-stage`, {
      decisions: {},
      previewHashes: {},
      unresolvedConfirmed: false,
    });
  const failed = await close();
  expect(await failed.json()).toMatchObject({
    code: "approval-failed",
    conditions: expect.arrayContaining([expect.objectContaining({ id: "checks", ready: false })]),
    progress: {
      steps: expect.arrayContaining([
        { id: "handoff", status: "done" },
        { id: "checkpoint", status: "done" },
      ]),
    },
  });
  await write(root, ".stintwork/config", "checks:\n  - name: Test\n    command: node check.cjs\n");
  await checks(project);
  expect((await close()).status).toBe(200);
  const log = await readFile(join(root, ".stintwork/local/stints", `${review.id}.jsonl`), "utf8");
  expect(log.split("\n").filter((line) => line.includes('"type":"ended"'))).toHaveLength(1);
}, 30_000);

test("an open Review is finished before checking evidence", async () => {
  const { project } = await fixture(["No findings"]);
  const start = await post(project, "/api/stints", { workItem: "first", conversational: true });
  expect(start.status).toBe(201);
  const { stint: started } = await start.json();
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.waiting,
      { timeout: 10000 },
    )
    .toBe(true);
  const preview = await (await project.app.request(`${endpoint}/close-stage`)).json();
  expect(preview.blockers).not.toContain("not-manual-gate");
  const result = await post(project, `${endpoint}/close-stage`, {
    decisions: {},
    previewHashes: {},
    unresolvedConfirmed: false,
  });
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({
    code: "approval-failed",
    conditions: expect.arrayContaining([expect.objectContaining({ id: "checks", ready: false })]),
  });
  const ended = (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint;
  expect(ended).toMatchObject({ status: "finished", findings: { findings: [] } });
  await checks(project);
  expect(
    (
      await post(project, `${endpoint}/close-stage`, {
        decisions: {},
        previewHashes: {},
        unresolvedConfirmed: false,
      })
    ).status,
  ).toBe(200);
}, 30_000);

test("rejecting Review memory changes makes reviewed evidence stale", async () => {
  const { project } = await fixture(
    ["No findings", "No findings"],
    [{ type: "write", path: "GLOSSARY.md", content: "Proposed glossary\n" }],
  );
  await stint(project);
  await stint(project);
  await checks(project);
  const preview = await (await project.app.request(`${endpoint}/close-stage`)).json();
  expect(preview.groups).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ path: "GLOSSARY.md", rejectionChangesContent: true }),
    ]),
  );
  const response = await post(project, `${endpoint}/close-stage`, {
    decisions: { "GLOSSARY.md": "reject" },
    previewHashes: Object.fromEntries(
      preview.groups.map((group: { path: string; hash: string }) => [group.path, group.hash]),
    ),
    unresolvedConfirmed: false,
  });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    code: "approval-failed",
    conditions: expect.arrayContaining([
      expect.objectContaining({ id: "freshness", ready: false }),
    ]),
  });
  expect((await item(project)).stage).toBe("review");
}, 30_000);

test("server refuses missing evidence, keeps decisions and gate-agent commits fresh, and requires fresh evidence after code changes", async () => {
  const { project } = await fixture();
  await refused(project);
  const review = await stint(project);
  const report = review.findings;
  await checks(project);
  expect((await refused(project)).conditions).toContainEqual(
    expect.objectContaining({ id: "findings", ready: false }),
  );
  const decision = await post(project, `${endpoint}/findings/decision`, {
    id: report?.findings?.[0].id,
    status: "accepted",
    reason: "Intentional",
  });
  expect(decision.status).toBe(200);
  const accepted = await item(project);
  expect(accepted.headCommit).not.toBe(report?.commit);
  expect(accepted.evidenceChangedPaths?.[report?.commit as string]).toEqual([
    ".scratch/first/review.yaml",
  ]);
  expect(evidenceStale(accepted, report?.commit as string)).toBe(false);
  expect(gateReadiness(accepted).ready).toBe(true);
  const agent = await post(project, `${endpoint}/stages/review/agent`, { agent: "claude" });
  expect(agent.status).toBe(200);
  const selected = await item(project);
  expect(selected.headCommit).not.toBe(accepted.headCommit);
  expect(gateReadiness(selected).ready).toBe(true);
  const checkEvidence: WorkItemChecks = await (
    await project.app.request(`${endpoint}/checks`)
  ).json();
  expect(evidenceStale({ slug: "first", ...checkEvidence }, checkEvidence.checks[0].commit)).toBe(
    false,
  );
  const readySnapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
  expect(readySnapshot.attentionItems).toContainEqual(
    expect.objectContaining({ kind: "gate-ready", stage: "review" }),
  );
  await write(review.worktree.path, "src/example.ts", "export const limit = 2;\n");
  git(review.worktree.path, "add", "src/example.ts");
  git(review.worktree.path, "commit", "--quiet", "-m", "Change code");
  const codeHead = git(review.worktree.path, "rev-parse", "HEAD");
  expect((await refused(project)).conditions).toContainEqual(
    expect.objectContaining({ id: "freshness", ready: false }),
  );
  const stale = await item(project);
  expect(evidenceStale(stale, report?.commit as string)).toBe(true);
  expect(evidenceStale(stale, stale.checks?.[0].commit as string)).toBe(true);
  expect(git(review.worktree.path, "rev-parse", "HEAD")).toBe(codeHead);
  await checks(project);
  await refused(project);
  const fresh = await stint(project);
  expect(fresh.findings).toMatchObject({ commit: codeHead, findings: [] });
  expect((await item(project)).stints).toHaveLength(2);
  expect(gateReadiness(await item(project)).ready).toBe(true);
  const approved = await post(project, `${endpoint}/gates/review/approve`);
  expect(approved.status).toBe(200);
  expect(await approved.json()).toMatchObject({ stage: "ship", record: { commit: codeHead } });
  expect(
    await readFile(join(review.worktree.path, ".scratch/first/workflow.yaml"), "utf8"),
  ).toContain("stage: ship");
  expect((await item(project)).stage).toBe("ship");
}, 30_000); // Long multi-step scenario; slow under heavy machine load.

test("sent-back findings are not decided evidence; a new Review after a fix replaces their history", async () => {
  const { project } = await fixture();
  await stint(project);
  await checks(project);
  const sentBack = await post(project, `${endpoint}/findings/send-back`);
  expect(sentBack.status).toBe(200);
  expect((await item(project)).stage).toBe("review");
  await expect
    .poll(async () => (await (await project.app.request(`${endpoint}/next-start`)).json())?.state)
    .toBe("started");
  const intent = await (await project.app.request(`${endpoint}/next-start`)).json();
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`/api/stints/${intent.stintId}`)).json()).stint.status,
    )
    .toBe("finished");
  const fix = (await (await project.app.request(`/api/stints/${intent.stintId}`)).json()).stint;
  expect(fix).toMatchObject({ kind: "fix", stage: "review", status: "finished" });
  expect(fix.findings).toBeUndefined();
  const previous = await item(project);
  expect(previous.reviewDecisions?.[0].status).toBe("sent-back");
  expect((await refused(project)).conditions).toContainEqual(
    expect.objectContaining({ id: "findings", ready: false }),
  );
  await stint(project);
  expect(gateReadiness(await item(project)).ready).toBe(true);
  expect((await post(project, `${endpoint}/findings/send-back`)).status).toBe(409);
  expect((await post(project, `${endpoint}/gates/review/approve`)).status).toBe(200);
}, 30_000);

test("parse failure cannot substitute for a no-findings report", async () => {
  const { project } = await fixture(["Invalid findings", "No findings"]);
  await stint(project);
  await checks(project);
  expect((await refused(project)).conditions).toContainEqual(
    expect.objectContaining({ id: "review", ready: false }),
  );
  await stint(project);
  expect((await post(project, `${endpoint}/gates/review/approve`)).status).toBe(200);
}, 30_000);

test("fresh findings still need passing evidence for the current configured command", async () => {
  const { project, root } = await fixture(["No findings"]);
  const review = await stint(project);
  expect((await refused(project)).conditions).toContainEqual(
    expect.objectContaining({ id: "checks", ready: false }),
  );
  await checks(project);
  await write(
    root,
    ".stintwork/config",
    "checks:\n  - name: Test\n    command: node -e 'process.exit(1)'\n",
  );
  expect((await refused(project)).conditions).toContainEqual(
    expect.objectContaining({ id: "checks", ready: false }),
  );
  expect((await post(project, `${endpoint}/checks`)).status).toBe(202);
  await expect.poll(async () => (await item(project)).checks?.[0].status).toBe("failed");
  await refused(project);
  expect(git(review.worktree.path, "rev-parse", "HEAD")).toBe(review.baseCommit);
});

test.each(["accepted", "rejected"] as const)(
  "open memory proposals block approval until %s",
  async (status) => {
    const { project } = await fixture(
      ["No findings", "No findings"],
      [{ type: "write", path: "GLOSSARY.md", content: "Proposed glossary\n" }],
    );
    await stint(project);
    await stint(project);
    await checks(project);
    const before = await item(project);
    const proposal = before.memoryProposals?.[0];
    expect(proposal).toBeDefined();
    const condition = (await refused(project)).conditions.find(
      (entry: { id: string }) => entry.id === "memory",
    );
    expect(condition).toMatchObject({ ready: false });
    expect(
      (await post(project, `${endpoint}/memory-proposals/decision`, { id: proposal?.id, status }))
        .status,
    ).toBe(200);
    if (status === "rejected") {
      expect((await refused(project)).conditions).toContainEqual(
        expect.objectContaining({ id: "freshness", ready: false }),
      );
      await stint(project);
      await checks(project);
    }
    expect(gateReadiness(await item(project)).ready).toBe(true);
    expect((await post(project, `${endpoint}/gates/review/approve`)).status).toBe(200);
  },
  30_000,
);

test("invalid review bookkeeping fails closed instead of losing decisions or proposals", async () => {
  const { project } = await fixture(["No findings"]);
  const review = await stint(project);
  await checks(project);
  await write(review.worktree.path, ".scratch/first/review.yaml", "decisions: [");
  expect((await refused(project)).reason).toContain("Cannot read Review evidence");
});
