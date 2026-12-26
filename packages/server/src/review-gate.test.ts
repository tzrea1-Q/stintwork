// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type AgentStintOptions, createAgentRegistry } from "@stintwork/agents";
import {
  createFakeAgentLauncher,
  type FakeAgentStep,
  fakeAgentProfiles,
} from "@stintwork/agents/testing";
import * as core from "@stintwork/core";
import {
  evidenceStale,
  gateReadiness,
  latestReviewStint,
  type ProjectSnapshot,
  recordReviewDecision,
  recordReviewDeveloperNote,
  type Stint,
  type WorkItemChecks,
} from "@stintwork/core";
import { afterEach, expect, test, vi } from "vitest";
import { createProjectServer } from "./index.js";
import * as nextStart from "./next-start.js";
import { writeStartIntent } from "./next-start.js";
import * as reviewWrites from "./review-writes.js";
import * as stintHistory from "./stint-history.js";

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
  reviewContinued: readonly FakeAgentStep[] = [],
  implementationAgent = "codex",
  fixHandoff = handoff,
  checksConfig = "checks:\n  - name: Test\n    command: node check.cjs\n",
  customStages = false,
  allReviewWork = false,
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
    ".stintwork/config": checksConfig,
    "check.cjs": "console.log('passed');\n",
    ".scratch/first/spec.md": "# First\nBound the input.",
    ".scratch/first/issues/01-limit.md": "# Limit\nStatus: resolved\nBlocked by: none",
    ".scratch/first/workflow.yaml": historical
      ? "workflow: feature\nstage: implement\nstages:\n  implement:\n    approved: { by: Developer, at: '2026-10-09T10:00:00Z', commit: previous }\n    reopened: { by: Developer, at: '2026-10-10T10:00:00Z', source: review, commit: previous }\n"
      : `workflow: feature\nstage: ${customStages ? "check" : "review"}\n${implementationAgent === "codex" ? "" : `stages:\n  ${customStages ? "build" : "implement"}:\n    agent: ${implementationAgent}\n`}`,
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
    ...(customStages
      ? {
          ".stintwork/workflows/feature.yaml": `id: feature\nname: Custom\ndefaultAgent: codex\nstages:\n${noImplementation ? "" : "  - { id: build, name: Build, column: implement, skill: /build, gate: manual }\n"}  - { id: check, name: Check, column: review, skill: /code-review, gate: evidence }\n  - { id: release, name: Release, column: ship, skill: null, gate: merge }\n`,
        }
      : noImplementation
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
      let reply = isReview ? (replies[reviewCount++] ?? "No findings") : "No findings";
      const reReviewPrompt = options.afterTurnRequests?.find(
        (request) => request.resultField === "reReviewFindings",
      )?.prompt;
      if (
        (reply === "No findings" || reply === "NOT FIXED" || reply.startsWith("## Finding")) &&
        reReviewPrompt
      ) {
        const notFixed = reply === "NOT FIXED";
        if (notFixed) reply = "No findings";
        const ids =
          /For each of these finding IDs, report exactly one earlier finding: ([^\n]+)/
            .exec(reReviewPrompt)?.[1]
            .split(", ") ?? [];
        reply = `${ids.map((id) => `## Earlier finding\nFinding: ${id}\nStatus: ${notFixed ? "not fixed" : "fixed"}\nNote: ${notFixed ? "Still broken." : "Fixed."}`).join("\n\n")}\n\n${reply}`;
      }
      return createFakeAgentLauncher(
        isReview
          ? reviewCount === 1 || (allReviewWork && reviewCount === 2)
            ? work
            : []
          : fixWork,
        [],
        {
          profile: options.agent === "claude" ? "claude" : "codex",
          expectElicitation: [...work, ...fixWork].some((step) => step.type === "question"),
          afterTurnRequests: [
            ...(isReview && reviewContinued.length ? [reviewContinued] : []),
            [
              {
                type: "message",
                text: isReview ? handoff : !fixWork.length ? fixHandoff : "Continued",
              },
            ],
            ...(isReview && reply === ""
              ? [[]]
              : [[{ type: "message" as const, text: isReview ? reply : fixHandoff }]]),
            ...(isReview ? [[{ type: "message" as const, text: reply }]] : []),
          ],
        },
      )(options);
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
  vi.restoreAllMocks();
  for (const { parent, project } of fixtures.splice(0)) {
    await project.stop();
    await rm(parent, { recursive: true, force: true });
  }
});

test.each([
  ["fix-dispatch", false],
  ["re-review-write", false],
  ["re-review-write", true],
] as const)(
  "restart without a client reconciles %s after Review completion (restore: %s)",
  async (boundary, restore) => {
    const { project, restart, root } = await fixture(
      [findingReply, "No findings"],
      [],
      false,
      false,
      boundary === "fix-dispatch" ? [{ type: "hang" }] : [],
    );
    const original = nextStart.writeStartIntent;
    let failed = false;
    const spy = vi.spyOn(nextStart, "writeStartIntent").mockImplementation((path, intent) => {
      if (
        !failed &&
        (boundary === "fix-dispatch"
          ? intent.kind === "fix" && intent.state === "starting"
          : !!intent.cause.reReview && intent.state === "close-pending")
      ) {
        failed = true;
        throw new Error("injected intent write failure");
      }
      return original(path, intent);
    });
    const response = await post(project, "/api/stints", {
      workItem: "first",
      conversational: true,
    });
    expect(response.status).toBe(201);
    await expect.poll(() => failed, { timeout: 20000 }).toBe(true);
    await expect
      .poll(
        async () => {
          const snapshot = await item(project);
          return boundary === "fix-dispatch"
            ? snapshot.stints.some((entry) => entry.kind !== "fix" && entry.status === "finished")
            : snapshot.stints.some((entry) => entry.kind === "fix" && entry.status === "finished");
        },
        { timeout: 10000 },
      )
      .toBe(true);
    spy.mockRestore();
    if (restore) {
      await project.stop();
      git(root, "worktree", "remove", `${root}-worktrees/first`);
      const missing = await restart();
      expect((await item(missing)).missingWorktree?.ownCommits).toBeGreaterThan(0);
      expect((await post(missing, `${endpoint}/restore-worktree`, {})).status).toBe(200);
      const held = await restart();
      await held.start();
      const snapshot = await item(held);
      expect(snapshot.stints.filter((entry) => entry.kind === "fix")).toHaveLength(1);
      expect(snapshot.stints.filter((entry) => entry.kind !== "fix")).toHaveLength(1);
      expect(snapshot.nextStart?.cause.reReview).toBeUndefined();
      return;
    }
    const server = await restart();
    await server.start();
    const intentPath = join(root, ".stintwork/local/next-start/first.json");
    await expect
      .poll(
        async () => {
          const intent = JSON.parse(await readFile(intentPath, "utf8"));
          return boundary === "fix-dispatch"
            ? intent.kind === "fix" && intent.state === "started"
            : !!intent.cause.reReview && intent.state === "started";
        },
        { timeout: 20000 },
      )
      .toBe(true);
    const snapshot = await item(server);
    expect(snapshot.stints.filter((entry) => entry.kind === "fix")).toHaveLength(1);
    if (boundary === "re-review-write") {
      await expect
        .poll(
          async () =>
            (await item(server)).stints.filter(
              (entry) => entry.kind !== "fix" && entry.status === "finished",
            ).length,
          { timeout: 10000 },
        )
        .toBe(2);
      expect(
        (await readdir(join(root, ".stintwork/local/checks"))).filter((name) =>
          name.endsWith(".jsonl"),
        ),
      ).toHaveLength(1);
    }
    const again = await restart();
    await again.start();
    expect((await item(again)).stints.filter((entry) => entry.kind === "fix")).toHaveLength(1);
    if (boundary === "re-review-write") {
      expect((await item(again)).stints.filter((entry) => entry.kind !== "fix")).toHaveLength(2);
      expect(
        (await readdir(join(root, ".stintwork/local/checks"))).filter((name) =>
          name.endsWith(".jsonl"),
        ),
      ).toHaveLength(1);
    }
  },
);

test.each([true, false])(
  "custom evidence stage handles findings with implementation stage: %s",
  async (hasImplementation) => {
    const { project, root } = await fixture(
      [findingReply, "No findings"],
      [],
      !hasImplementation,
      false,
      [],
      [],
      "claude",
      handoff,
      "permissionLevel: ask\nchecks:\n  - name: Test\n    command: node check.cjs\n",
      true,
    );
    const mainBefore = git(root, "rev-parse", "main");
    const response = await post(project, "/api/stints", {
      workItem: "first",
      conversational: true,
    });
    expect(response.status).toBe(201);
    await expect
      .poll(
        async () => {
          const snapshot = await item(project);
          return hasImplementation
            ? snapshot.stints.filter(
                (entry) =>
                  entry.stage === "check" && entry.kind !== "fix" && entry.status === "finished",
              ).length
            : snapshot.stints.filter((entry) => entry.status === "finished").length;
        },
        { timeout: 20000 },
      )
      .toBe(hasImplementation ? 2 : 1);
    const snapshot = await item(project);
    const fixes = snapshot.stints.filter((entry) => entry.kind === "fix");
    for (const entry of snapshot.stints) {
      const { stint } = await (await project.app.request(`/api/stints/${entry.id}`)).json();
      expect(stint.brief.permissionLevel).toBe("ask");
    }
    expect(git(root, "rev-parse", "main")).toBe(mainBefore);
    expect(git(root, "remote")).toBe("");
    expect(git(root, "for-each-ref", "--format=%(refname)", "refs/remotes")).toBe("");
    expect(fixes).toHaveLength(hasImplementation ? 1 : 0);
    if (hasImplementation) {
      expect(fixes[0]).toMatchObject({ stage: "check", agent: "claude" });
      expect(latestReviewStint(snapshot.stints, "check")?.findings?.findings).toEqual([]);
    } else {
      expect(snapshot.sendBackReason).toBe("no-implementation-stage");
      expect(await (await project.app.request(`${endpoint}/next-start`)).json()).toBeNull();
    }
  },
);

test("an initial Review with findings starts one automatic fix with the implementation agent", async () => {
  const { project } = await fixture(
    [`${findingReply}\n\n${findingReply.replace("Missing limit", "Another problem")}`],
    [],
    false,
    false,
    [{ type: "hang" }],
    [],
    "claude",
  );
  const start = await post(project, "/api/stints", { workItem: "first", conversational: true });
  expect(start.status).toBe(201);
  const { stint: review } = await start.json();
  await expect
    .poll(
      async () => {
        const intent = await (await project.app.request(`${endpoint}/next-start`)).json();
        if (intent?.state === "failed") throw new Error(JSON.stringify(intent));
        return intent?.state;
      },
      { timeout: 10000 },
    )
    .toBe("started");
  const intent = await (await project.app.request(`${endpoint}/next-start`)).json();
  const fix = (await (await project.app.request(`/api/stints/${intent.stintId}`)).json()).stint;
  expect(intent).toMatchObject({
    kind: "fix",
    cause: { automaticFix: { reviewStintId: review.id, reportCommit: review.baseCommit } },
  });
  expect(fix).toMatchObject({
    kind: "fix",
    stage: "review",
    agent: "claude",
    findingIds: [`${review.id}:1`, `${review.id}:2`],
  });
  expect(fix.brief.prompt).toContain("Missing limit");
  expect(fix.brief.prompt).toContain("From review — address these findings");
  expect(fix.brief.prompt).toContain("Bound the input.");
  expect(fix.brief.prompt).toContain("Another problem");
  expect(fix.brief.developerNotes).toEqual([]);
  expect((await item(project)).reviewDecisions ?? []).toEqual([]);
  expect((await item(project)).stints.filter((entry) => entry.kind === "fix")).toHaveLength(1);
});

test("an automatic fix runs checks and one re-review before waiting at the gate", async () => {
  const { project } = await fixture([findingReply, "No findings"]);
  expect(
    (await post(project, `${endpoint}/permission-level`, { permissionLevel: "autonomous" })).status,
  ).toBe(200);
  const response = await post(project, "/api/stints", { workItem: "first", conversational: true });
  expect(response.status).toBe(201);
  await expect
    .poll(
      async () => {
        const snapshot = await item(project);
        return snapshot.stints.filter(
          (entry) =>
            entry.stage === "review" && entry.kind !== "fix" && entry.status === "finished",
        ).length;
      },
      { timeout: 20000 },
    )
    .toBe(2);
  const snapshot = await item(project);
  const fix = snapshot.stints.find((entry) => entry.kind === "fix");
  const rereview = latestReviewStint(snapshot.stints, "review");
  for (const stint of [fix, rereview]) {
    const detail = await (await project.app.request(`/api/stints/${stint?.id}`)).json();
    expect(detail.stint.brief.permissionLevel).toBe("autonomous");
  }
  expect(snapshot.stints.filter((entry) => entry.kind === "fix")).toHaveLength(1);
  expect(snapshot.checks).toContainEqual(
    expect.objectContaining({ status: "passed", commit: fix?.checkpointCommit }),
  );
  expect(rereview?.findings).toMatchObject({ commit: fix?.checkpointCommit, findings: [] });
  const brief = (await (await project.app.request(`/api/stints/${rereview?.id}`)).json()).stint
    .brief.prompt;
  const firstReport = snapshot.stints.find(
    (entry) => entry.id === fix?.cause?.automaticFix?.reviewStintId,
  );
  expect(brief).toContain(`${firstReport?.findings?.commit}..${rereview?.findings?.commit}`);
  expect(brief).toContain("context only");
  expect(brief).toContain("src/example.ts:1");
  expect(brief).toContain("major");
  expect(brief).toContain("## Re-review");
  expect(brief).toContain("Missing limit");
  expect(brief).toContain("## Already decided");
  expect(brief).toContain("## Earlier finding");
  expect(snapshot.reviewRound).toMatchObject({ phase: "waiting", automatic: true, findings: 0 });
});

test.each([false, true])(
  "a new major starts another automatic fix and a new nit waits as a follow-up (failed checks: %s)",
  async (failed) => {
    const nit = findingReply
      .replace("Severity: major", "Severity: nit")
      .replace("Missing limit", "Nit");
    const major = findingReply.replace("Missing limit", "New major");
    const { project, root, restart } = await fixture([`${findingReply}\n\n${nit}`, major, nit]);
    const response = await post(project, "/api/stints", {
      workItem: "first",
      conversational: true,
    });
    expect(response.status).toBe(201);
    await expect
      .poll(
        async () => {
          const snapshot = await item(project);
          return snapshot.stints.filter(
            (entry) => entry.kind !== "fix" && entry.status === "finished",
          ).length;
        },
        { timeout: 30000 },
      )
      .toBe(3);
    const snapshot = await item(project);
    const fixes = snapshot.stints
      .filter((entry) => entry.kind === "fix")
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    expect(fixes).toHaveLength(2);
    expect(fixes[0].findingIds).toHaveLength(2);
    expect(fixes[1].findingIds).toHaveLength(1);
    expect(snapshot.reviewRound).toMatchObject({
      phase: "waiting",
      findings: 0,
      followUps: 1,
      automaticFixes: 2,
    });
    expect(gateReadiness(snapshot).conditions).toContainEqual(
      expect.objectContaining({ id: "findings", ready: true }),
    );
    if (failed) {
      await write(
        root,
        ".stintwork/config",
        "checks:\n  - name: Test\n    command: node -e 'process.exit(1)'\n",
      );
      expect((await post(project, `${endpoint}/checks`)).status).toBe(202);
      await expect.poll(async () => (await item(project)).checks?.[0]?.status).toBe("failed");
      await expect.poll(async () => (await item(project)).checkExecution).toBeNull();
    }
    const approved = await post(
      project,
      `${endpoint}/gates/review/approve`,
      failed ? { failedChecksReason: "known failure" } : {},
    );
    expect(approved.status, await approved.text()).toBe(200);
    if (failed) {
      const worktree = join(dirname(root), "project-worktrees", "first");
      const message = git(worktree, "log", "-1", "--format=%B");
      expect(message).toContain("Failed checks:");
      expect(message).toContain('Reason: "known failure"');
      expect(git(worktree, "show", "--format=", "--name-only", "HEAD")).toContain(
        ".scratch/first/review.yaml",
      );
      expect(git(worktree, "show", "--format=", "--name-only", "HEAD")).toContain(
        ".scratch/first/workflow.yaml",
      );
    }
    expect((await item(project)).reviewDecisions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "finding",
          status: "follow-up",
          by: "Stintwork",
          reason: "",
        }),
      ]),
    );
    const afterRestart = await item(await restart());
    expect(core.remainingReview(afterRestart).findings).toEqual([]);
    expect(core.remainingReview(afterRestart).followUps).toEqual([]);
  },
);

test("an earlier unresolved finding and its re-review note reach the next fix brief", async () => {
  const { project } = await fixture([findingReply, "NOT FIXED", "No findings"]);
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  await expect
    .poll(async () => (await item(project)).stints.filter((entry) => entry.kind === "fix").length, {
      timeout: 30000,
    })
    .toBe(2);
  const snapshot = await item(project);
  const fixes = snapshot.stints
    .filter((entry) => entry.kind === "fix")
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  expect(fixes[1].findingIds).toEqual(fixes[0].findingIds);
  const second = (await (await project.app.request(`/api/stints/${fixes[1].id}`)).json()).stint;
  expect(second.brief.prompt).toContain("Missing limit");
  expect(second.brief.prompt).toContain("Re-review: Still broken.");
});

test("a developer starts an independent review with its own automatic fix", async () => {
  const { project } = await fixture([findingReply, "No findings", findingReply, "No findings"]);
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  await expect
    .poll(async () => (await item(project)).reviewRound?.phase, { timeout: 30000 })
    .toBe("waiting");
  const start = await post(project, "/api/stints", { workItem: "first", conversational: true });
  expect(start.status).toBe(201);
  const review = (await start.json()).stint;
  await expect
    .poll(async () => (await item(project)).stints.filter((entry) => entry.kind === "fix").length, {
      timeout: 30000,
    })
    .toBe(2);
  const fix = (await item(project)).stints.find(
    (entry) => entry.cause?.automaticFix?.reviewStintId === review.id,
  );
  expect(fix?.findingIds).toEqual([`${review.id}:1`]);
});

test("three automatic fixes stop the round at the fix limit", async () => {
  const { project } = await fixture([
    findingReply,
    findingReply,
    findingReply,
    findingReply,
    findingReply,
    "No findings",
  ]);
  const response = await post(project, "/api/stints", { workItem: "first", conversational: true });
  expect(response.status).toBe(201);
  await expect
    .poll(async () => (await item(project)).reviewRound?.reason, { timeout: 30000 })
    .toBe("fix-limit");
  const snapshot = await item(project);
  expect(snapshot.stints.filter((entry) => entry.kind === "fix")).toHaveLength(3);
  expect(snapshot.reviewRound).toMatchObject({ findings: 1, followUps: 0, automaticFixes: 3 });
  const sentBack = await post(project, `${endpoint}/findings/send-back`);
  expect(sentBack.status, await sentBack.text()).toBe(200);
  await expect
    .poll(
      async () => {
        const current = await item(project);
        return current.stints.filter((entry) => entry.kind === "fix").length;
      },
      { timeout: 30000 },
    )
    .toBe(5);
  await expect
    .poll(async () => (await item(project)).reviewRound, { timeout: 30000 })
    .toMatchObject({ phase: "waiting", findings: 0, automaticFixes: 1 });
}, 90_000);

test("close-stage records accepted findings and follow-ups together", async () => {
  const nit = findingReply
    .replace("Severity: major", "Severity: nit")
    .replace("Missing limit", "Follow up");
  const { project, restart } = await fixture([
    findingReply,
    findingReply,
    findingReply,
    `${findingReply}\n\n${nit}`,
  ]);
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  await expect
    .poll(async () => (await item(project)).reviewRound?.reason, { timeout: 30000 })
    .toBe("fix-limit");
  const standing = core.remainingReview(await item(project));
  expect(standing.findings).toHaveLength(1);
  expect(standing.followUps).toHaveLength(1);
  const approved = await post(project, `${endpoint}/close-stage`, {
    decisions: {},
    previewHashes: {},
    unresolvedConfirmed: false,
    acceptRemaining: { findings: standing.findings.map(({ id }) => id), riskyPaths: [] },
  });
  expect(approved.status, await approved.text()).toBe(200);
  const refreshed = await item(await restart());
  expect(refreshed.reviewDecisions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: standing.findings[0].id, status: "accepted" }),
      expect.objectContaining({ id: standing.followUps[0].id, status: "follow-up" }),
    ]),
  );
  expect(core.remainingReview(refreshed).findings).toEqual([]);
  expect(core.remainingReview(refreshed).followUps).toEqual([]);
}, 60000);

test("a same-commit rerun leaves the fix's check result and output intact after restart", async () => {
  const { project, root, restart } = await fixture();
  await write(
    root,
    "check.cjs",
    `
    const fs = require("node:fs");
    fs.mkdirSync(".stintwork/local", { recursive: true });
    const first = !fs.existsSync(".stintwork/local/checked");
    fs.writeFileSync(".stintwork/local/checked", "yes");
    console.log(first ? "original failure" : "rerun passed");
    process.exit(first ? 1 : 0);
  `,
  );
  git(root, "add", "check.cjs");
  git(root, "commit", "-qm", "Fail once");
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  await expect
    .poll(
      async () =>
        (await item(project)).stints.filter(
          (entry) => entry.status === "finished" && entry.kind !== "fix",
        ).length,
      { timeout: 20000 },
    )
    .toBe(2);
  const snapshot = await item(project);
  const fix = snapshot.stints.find((entry) => entry.kind === "fix");
  const original = snapshot.checks?.[0];
  expect(original).toMatchObject({
    status: "failed",
    commit: fix?.checkpointCommit,
    outputExcerpt: expect.stringContaining("original failure"),
  });
  const rerun = (await checks(project)).checks[0];
  expect(rerun).toMatchObject({
    status: "passed",
    commit: original?.commit,
    outputExcerpt: expect.stringContaining("rerun passed"),
  });
  expect(rerun.executionId).not.toBe(original?.executionId);
  const server = await restart();
  const refreshed = await item(server);
  expect(refreshed.checks).toEqual([rerun]);
  expect(refreshed.reviewChecks).toMatchObject([
    { id: original?.executionId, fixStintId: fix?.id, results: [original] },
  ]);
  const output = await server.app.request(
    `${endpoint}/checks/output?name=Test&commit=${rerun.commit}&execution=${original?.executionId}`,
  );
  expect(await output.text()).toBe("original failure\n");

  // A legacy log is still traceable until its matching intent is gone.
  const path = join(root, ".stintwork/local/checks", `${original?.executionId}.jsonl`);
  const log = await readFile(path, "utf8");
  expect(log).toContain(`"fixStintId":"${fix?.id}"`);
  await writeFile(path, log.replaceAll(`"fixStintId":"${fix?.id}",`, ""));
  expect((await item(await restart())).reviewChecks).toEqual(refreshed.reviewChecks);
  nextStart.removeStartIntent(root, "first");
  const unlinked = await item(await restart());
  expect(unlinked.reviewChecks).toEqual([]);
  expect(unlinked.checks).toEqual([rerun]);
}, 30_000);

test("review and sequence projections survive a concurrent work item and restart", async () => {
  const { root, restart } = await fixture(
    [findingReply, "No findings", "No findings"],
    [{ type: "delay", milliseconds: 15000 }],
    false,
    false,
    [],
    [],
    "codex",
    handoff,
    undefined,
    false,
    true,
  );
  await write(root, ".scratch/second/spec.md", "# Second\n");
  await write(root, ".scratch/second/workflow.yaml", "workflow: feature\nstage: review\n");
  await write(root, ".scratch/third/spec.md", "# Third\n");
  await write(root, ".scratch/third/workflow.yaml", "workflow: feature\nstage: implement\n");
  await write(
    root,
    ".scratch/third/issues/01-first.md",
    "# First\nStatus: ready-for-agent\nBlocked by: none\n",
  );
  git(root, "add", ".scratch/second", ".scratch/third");
  git(root, "commit", "--quiet", "-m", "Add second work item");
  let project = await restart();
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  expect(
    (await post(project, "/api/stints", { workItem: "second", conversational: true })).status,
  ).toBe(201);
  const projections = async () => {
    const snapshot = await (await project.app.request("/api/project")).json();
    return snapshot.workItems
      .map((entry: ProjectSnapshot["workItems"][number]) => ({
        slug: entry.slug,
        reviewRound: entry.reviewRound,
        sequence: entry.sequence,
        active: !!entry.activeStint,
        fixes: entry.stints.filter((stint) => stint.kind === "fix").length,
        reviews: entry.stints.filter((stint) => stint.kind !== "fix" && stint.status === "finished")
          .length,
      }))
      .sort((a: { slug: string }, b: { slug: string }) => a.slug.localeCompare(b.slug));
  };
  await expect
    .poll(
      async () => (await projections()).filter((entry: { active: boolean }) => entry.active).length,
    )
    .toBe(2);
  const concurrent = await projections();
  const sequence = concurrent.find((entry: { slug: string }) => entry.slug === "third")?.sequence;
  expect(sequence).toBeDefined();
  await expect
    .poll(
      async () => {
        const items = await projections();
        return (
          items[0]?.fixes === 1 &&
          items[0]?.reviews === 2 &&
          items.every((entry: { active: boolean }) => !entry.active)
        );
      },
      { timeout: 60000 },
    )
    .toBe(true);
  const before = await projections();
  expect(before.find((entry: { slug: string }) => entry.slug === "third")?.sequence).toEqual(
    sequence,
  );
  project = await restart();
  expect(await projections()).toEqual(before);
}, 120000);

test("streamed messages do not index the project's stint history", async () => {
  const { root, restart } = await fixture(
    ["No findings"],
    [
      { type: "delay", milliseconds: 2000 },
      ...Array.from({ length: 15 }, (_, i) => [
        { type: "delay" as const, milliseconds: 40 },
        { type: "message" as const, text: `stream marker ${i}` },
      ]).flat(),
      { type: "hang" },
    ],
  );
  const lines = Array.from({ length: 200 }, (_, i) =>
    JSON.stringify({
      type: "event",
      at: "2026-01-01T00:00:01Z",
      event: {
        type: "message_delta",
        id: String(i),
        text: "A realistic agent response. ".repeat(30),
      },
    }),
  );
  for (let i = 0; i < 30; i++) {
    const id = `history-${i}`;
    const started = {
      type: "started",
      at: "2026-01-01T00:00:00Z",
      stint: {
        id,
        workItem: "first",
        stage: "implement",
        ticket: 1,
        agent: "codex",
        worktree: { path: "/tmp/worktree", branch: "stintwork/first" },
        baseCommit: "base",
        brief: { skill: null, pointers: [], lastHandoff: null, changedPaths: [], prompt: "Work" },
      },
    };
    await write(
      root,
      `.stintwork/local/stints/${id}.jsonl`,
      [
        JSON.stringify(started),
        ...lines,
        JSON.stringify({ type: "ended", at: "2026-01-01T00:00:02Z", status: "finished" }),
        "",
      ].join("\n"),
    );
  }
  const project = await restart();
  const response = await post(project, "/api/stints", { workItem: "first", conversational: true });
  expect(response.status).toBe(201);
  const { stint } = await response.json();
  const index = vi.spyOn(core, "indexStints");
  const append = stintHistory.appendStintLog;
  const durations: number[] = [];
  vi.spyOn(stintHistory, "appendStintLog").mockImplementation((...args) => {
    const start = performance.now();
    append(...args);
    if (args[1].type === "event" && args[1].event.type === "message_delta")
      queueMicrotask(() => durations.push(performance.now() - start));
  });
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.events.some(
          (event: { text?: string }) => event.text?.includes("stream marker 14"),
        ),
      { timeout: 10000 },
    )
    .toBe(true);
  expect(
    index.mock.calls.filter(([files]) => files.list(".stintwork/local/stints/").length >= 30),
  ).toHaveLength(0);
  expect(durations.length).toBeGreaterThanOrEqual(15);
  durations.sort((a, b) => a - b);
  expect(durations[Math.floor(durations.length / 2)]).toBeLessThan(10);
});

test.each(["unresolved", "failed", "none"] as const)(
  "a fix with %s checks or handoff reaches the correct Review state",
  async (scenario) => {
    const fixNote =
      scenario === "unresolved"
        ? "## Where I stopped\nDone\n## Unresolved\nNeed a decision\n## Suggested next\nAsk"
        : handoff;
    const config =
      scenario === "none"
        ? "checks: []\n"
        : scenario === "failed"
          ? "checks:\n  - name: Test\n    command: node -e 'process.exit(1)'\n"
          : undefined;
    const { project } = await fixture(
      [findingReply, "No findings"],
      [],
      false,
      false,
      [],
      [],
      "codex",
      fixNote,
      config,
    );
    expect(
      (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
    ).toBe(201);
    await expect
      .poll(
        async () => {
          const snapshot = await item(project);
          return scenario === "unresolved"
            ? snapshot.reviewRound?.reason
            : snapshot.stints.filter((entry) => entry.kind !== "fix" && entry.status === "finished")
                .length;
        },
        { timeout: 20000 },
      )
      .toBe(scenario === "unresolved" ? "fix-unresolved" : 2);
    const snapshot = await item(project);
    expect(snapshot.stage).toBe("review");
    expect(snapshot.stints.filter((entry) => entry.kind === "fix")).toHaveLength(1);
    if (scenario === "unresolved") {
      expect(snapshot.stints.filter((entry) => entry.kind !== "fix")).toHaveLength(1);
      expect(snapshot.checks ?? []).toHaveLength(0);
      await expect.poll(async () => (await item(project)).activeStint).toBeFalsy();
      await expect
        .poll(async () => (await post(project, `${endpoint}/findings/send-back`)).status)
        .toBe(200);
    } else if (scenario === "failed") {
      expect(snapshot.checks).toContainEqual(expect.objectContaining({ status: "failed" }));
      expect(gateReadiness(snapshot).conditions).toContainEqual(
        expect.objectContaining({ id: "checks", ready: false }),
      );
    } else expect(snapshot.checks ?? []).toHaveLength(0);
  },
);

test("developer send-back after re-review runs checks and another re-review", async () => {
  const followUp = findingReply.replace("Severity: major", "Severity: nit");
  const { project } = await fixture([findingReply, followUp, "No findings"]);
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  await expect
    .poll(
      async () =>
        (await item(project)).stints.filter(
          (entry) => entry.kind !== "fix" && entry.status === "finished",
        ).length,
      { timeout: 20000 },
    )
    .toBe(2);
  await expect.poll(async () => (await item(project)).reviewRound?.phase).toBe("waiting");
  expect((await post(project, `${endpoint}/findings/send-back`)).status).toBe(200);
  await expect
    .poll(
      async () =>
        (await item(project)).stints.filter(
          (entry) => entry.kind !== "fix" && entry.status === "finished",
        ).length,
      { timeout: 20000 },
    )
    .toBe(3);
  const snapshot = await item(project);
  expect(snapshot.stints.filter((entry) => entry.kind === "fix")).toHaveLength(2);
  const rereview = latestReviewStint(snapshot.stints, "review");
  const brief = (await (await project.app.request(`/api/stints/${rereview?.id}`)).json()).stint
    .brief.prompt;
  const fix = snapshot.stints.find((entry) => entry.id === rereview?.cause?.reReview?.fixStintId);
  const prior = snapshot.stints
    .slice(snapshot.stints.findIndex((entry) => entry.id === fix?.id) + 1)
    .find((entry) => entry.findings?.findings);
  expect(brief).toContain(`${prior?.findings?.commit}..${rereview?.findings?.commit}`);
  expect(brief).toContain("context only");
  expect(brief).toContain("Missing limit");
  expect(brief).toContain("nit");
  expect(brief).toContain("src/example.ts:1");
  expect(brief).toContain("## Already decided");
  expect(brief).toContain("## Re-review");
  expect(brief).toContain("## Earlier finding");
  expect(snapshot.checks).toContainEqual(expect.objectContaining({ status: "passed" }));
  expect(snapshot.reviewRound).toMatchObject({ phase: "waiting", findings: 0 });
});

test("restart during checks resumes the same execution and starts one re-review", async () => {
  const { project, restart, root } = await fixture(
    [findingReply, "No findings"],
    [],
    false,
    false,
    [],
    [],
    "codex",
    handoff,
    `checks:\n  - name: First\n    command: node -e "const fs=require('fs');fs.mkdirSync('.stintwork/local',{recursive:true});fs.appendFileSync('.stintwork/local/check-count','x')"\n  - name: Slow\n    command: node -e 'setTimeout(() => {}, 2500)'\n`,
  );
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  await expect
    .poll(async () => (await item(project)).checkExecution?.results[1]?.status, { timeout: 20000 })
    .toBe("running");
  const before = await (await project.app.request(`${endpoint}/next-start`)).json();
  expect(before.cause.reReview.fixStintId).toBeTruthy();
  const server = await restart();
  await expect
    .poll(
      async () =>
        (await item(server)).stints.filter(
          (entry) => entry.kind !== "fix" && entry.status === "finished",
        ).length,
      { timeout: 25000 },
    )
    .toBe(2);
  expect(
    (await readdir(join(root, ".stintwork/local/checks"))).filter((path) =>
      path.endsWith(".jsonl"),
    ),
  ).toEqual([`${before.startId}.jsonl`]);
  const after = await (await server.app.request(`${endpoint}/next-start`)).json();
  expect(after).toMatchObject({ startId: before.startId, state: "started" });
  const fix = (await item(server)).stints.find((entry) => entry.kind === "fix");
  expect(
    await readFile(join(fix?.worktree?.path as string, ".stintwork/local/check-count"), "utf8"),
  ).toBe("x");
  const restarted = await restart();
  expect((await item(restarted)).stints.filter((entry) => entry.kind !== "fix")).toHaveLength(2);
});

test("restart after a fix finishes resumes its recorded re-review intent before checks", async () => {
  const { project, restart, root } = await fixture([findingReply, "No findings"]);
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  const checksPath = join(root, ".stintwork/local/checks");
  await writeFile(checksPath, "not a directory");
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`${endpoint}/next-start`)).json())?.cause?.reReview
          ?.fixStintId,
      { timeout: 20000 },
    )
    .toEqual(expect.any(String));
  const intent = await (await project.app.request(`${endpoint}/next-start`)).json();
  expect(intent.state).toBe("close-pending");
  expect(
    (await (await project.app.request(`/api/stints/${intent.cause.reReview.fixStintId}`)).json())
      .stint.status,
  ).toBe("finished");
  await rm(checksPath);
  const restarted = await restart();
  await expect
    .poll(
      async () =>
        (await item(restarted)).stints.filter(
          (entry) => entry.kind !== "fix" && entry.status === "finished",
        ).length,
      { timeout: 20000 },
    )
    .toBe(2);
  expect((await (await restarted.app.request(`${endpoint}/next-start`)).json()).startId).toBe(
    intent.startId,
  );
  expect((await readdir(checksPath)).filter((path) => path.endsWith(".jsonl"))).toEqual([
    `${intent.startId}.jsonl`,
  ]);
});

test("stale check evidence does not prevent re-review after restart", async () => {
  const { project, restart, root } = await fixture(
    [findingReply, "No findings"],
    [],
    false,
    false,
    [],
    [],
    "codex",
    handoff,
    "checks:\n  - name: Old\n    command: node -e 'setTimeout(() => {}, 2500)'\n",
  );
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  await expect
    .poll(async () => (await item(project)).checkExecution?.results[0]?.status, { timeout: 20000 })
    .toBe("running");
  await writeFile(
    join(root, ".stintwork/config"),
    "checks:\n  - name: New\n    command: node -e 'process.exit(1)'\n",
  );
  const restarted = await restart();
  await expect
    .poll(
      async () =>
        (await item(restarted)).stints.filter(
          (entry) => entry.kind !== "fix" && entry.status === "finished",
        ).length,
      { timeout: 20000 },
    )
    .toBe(2);
  expect(gateReadiness(await item(restarted)).conditions).toContainEqual(
    expect.objectContaining({ id: "checks", ready: false }),
  );
});

test("a moved fix checkpoint stops re-review, refuses retry and allows a manual Review after restart", async () => {
  const { project, restart } = await fixture(
    [findingReply, "No findings"],
    [],
    false,
    false,
    [],
    [],
    "codex",
    handoff,
    "checks:\n  - name: Move\n    command: echo moved > source-change.txt && git add source-change.txt && git commit -m moved\n",
  );
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`${endpoint}/next-start`)).json())?.lastFailure?.code,
      { timeout: 20000 },
    )
    .toBe("checkpoint-moved");
  const intent = await (await project.app.request(`${endpoint}/next-start`)).json();
  expect(intent).toMatchObject({ state: "failed", lastFailure: { code: "checkpoint-moved" } });
  expect((await item(project)).reviewRound).toMatchObject({
    phase: "waiting",
    reason: "checkpoint-moved",
  });
  expect((await item(project)).stints.filter((entry) => entry.kind !== "fix")).toHaveLength(1);
  const server = await restart();
  expect(await (await server.app.request(`${endpoint}/next-start`)).json()).toMatchObject({
    state: "failed",
    lastFailure: { code: "checkpoint-moved" },
  });
  expect((await item(server)).stints.filter((entry) => entry.kind !== "fix")).toHaveLength(1);
  const retry = await post(server, `${endpoint}/next-start/retry`);
  expect(retry.status).toBe(409);
  expect(await retry.json()).toMatchObject({ code: "intent-not-retryable" });
  const manual = await post(server, "/api/stints", { workItem: "first", conversational: true });
  expect(manual.status).toBe(201);
  const { stint: review } = await manual.json();
  await expect
    .poll(
      async () =>
        (await (await server.app.request(`/api/stints/${review.id}`)).json()).stint.status,
    )
    .toBe("finished");
  const finished = (await (await server.app.request(`/api/stints/${review.id}`)).json()).stint;
  expect(finished.kind).not.toBe("fix");
  expect(finished.findings?.findings).toEqual([]);
  expect(await (await server.app.request(`${endpoint}/next-start`)).json()).toMatchObject({
    state: "superseded",
    stintId: review.id,
  });
});

test.each([false, true])(
  "review-current checks the current commit (restart: %s)",
  async (restartDuringChecks) => {
    const { project, root, restart } = await fixture(
      [findingReply, "No findings"],
      [],
      false,
      false,
      [],
      [],
      "codex",
      handoff,
      "checks:\n  - name: Move\n    command: echo moved > source-change.txt && git add source-change.txt && git commit -m moved\n",
    );
    expect(
      (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
    ).toBe(201);
    await expect
      .poll(
        async () =>
          (await (await project.app.request(`${endpoint}/next-start`)).json())?.lastFailure?.code,
        { timeout: 20000 },
      )
      .toBe("checkpoint-moved");
    const intent = await (await project.app.request(`${endpoint}/next-start`)).json();
    const fix = (
      await (await project.app.request(`/api/stints/${intent.cause.reReview.fixStintId}`)).json()
    ).stint;
    await writeFile(join(fix.worktree.path, "dirty.txt"), "dirty");
    expect((await post(project, `${endpoint}/review-current`)).status).toBe(409);
    await rm(join(fix.worktree.path, "dirty.txt"));
    await writeFile(
      join(root, ".stintwork/config"),
      "checks:\n  - name: Test\n    command: node -e 'setTimeout(() => {}, 2000)'\n",
    );
    const head = git(fix.worktree.path, "rev-parse", "HEAD").trim();
    const responses = await Promise.all([
      post(project, `${endpoint}/review-current`),
      post(project, `${endpoint}/review-current`),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([202, 409]);
    await expect
      .poll(async () => (await item(project)).checkExecution?.results[0]?.status, {
        timeout: 10000,
      })
      .toBe("running");
    const server = restartDuringChecks ? await restart() : project;
    await expect
      .poll(
        async () =>
          (await item(server)).stints.filter(
            (entry) => entry.kind !== "fix" && entry.status === "finished",
          ).length,
        { timeout: 20000 },
      )
      .toBe(2);
    const current = await (await server.app.request(`${endpoint}/next-start`)).json();
    expect((await item(server)).reviewChecks).toEqual(
      expect.arrayContaining([expect.objectContaining({ commit: head, fixStintId: fix.id })]),
    );
    expect(current.cause).toMatchObject({
      commit: head,
      reReview: { fixStintId: fix.id, movedFrom: fix.checkpointCommit },
    });
    const history = (await item(server)).stints;
    const initial = history.find((entry) => entry.id === fix.cause.automaticFix.reviewStintId);
    const rereview = history.find(
      (entry) => entry.cause?.reReview?.movedFrom === fix.checkpointCommit,
    );
    const prompt = (await (await server.app.request(`/api/stints/${rereview?.id}`)).json()).stint
      .brief.prompt;
    expect(prompt).toContain(`${initial?.findings?.commit}..${head}`);
    expect(prompt).toContain("## Re-review");
  },
);

test("review-current refuses a running stint", async () => {
  const { project } = await fixture([findingReply], [{ type: "hang" }]);
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  const result = await post(project, `${endpoint}/review-current`);
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({ code: "work-item-busy" });
});

test("restart marks a pending re-review failed if its checkpoint moved while the server was stopped", async () => {
  const { project, restart, root } = await fixture([findingReply, "No findings"]);
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  const checksPath = join(root, ".stintwork/local/checks");
  await writeFile(checksPath, "not a directory");
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`${endpoint}/next-start`)).json())?.cause?.reReview
          ?.fixStintId,
      { timeout: 20000 },
    )
    .toEqual(expect.any(String));
  const intent = await (await project.app.request(`${endpoint}/next-start`)).json();
  const fix = (
    await (await project.app.request(`/api/stints/${intent.cause.reReview.fixStintId}`)).json()
  ).stint;
  await project.stop();
  await writeFile(join(fix.worktree.path, "source-change.txt"), "moved");
  git(fix.worktree.path, "add", "source-change.txt");
  git(fix.worktree.path, "commit", "-m", "Move after shutdown");
  await rm(checksPath);
  const server = await restart();
  await expect
    .poll(
      async () =>
        (await (await server.app.request(`${endpoint}/next-start`)).json())?.lastFailure?.code,
    )
    .toBe("checkpoint-moved");
  expect((await item(server)).reviewRound).toMatchObject({
    phase: "waiting",
    reason: "checkpoint-moved",
  });
  expect((await item(server)).stints.filter((entry) => entry.kind !== "fix")).toHaveLength(1);
});

test("retrying a blocked re-review after its checkpoint moves records the terminal reason", async () => {
  const { project, restart, root } = await fixture([findingReply, "No findings"]);
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  const checksPath = join(root, ".stintwork/local/checks");
  await writeFile(checksPath, "not a directory");
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`${endpoint}/next-start`)).json())?.cause?.reReview
          ?.fixStintId,
      { timeout: 20000 },
    )
    .toEqual(expect.any(String));
  const intent = await (await project.app.request(`${endpoint}/next-start`)).json();
  const fix = (
    await (await project.app.request(`/api/stints/${intent.cause.reReview.fixStintId}`)).json()
  ).stint;
  await project.stop();
  await writeFile(join(fix.worktree.path, "source-change.txt"), "moved");
  git(fix.worktree.path, "add", "source-change.txt");
  git(fix.worktree.path, "commit", "-m", "Move after shutdown");
  await rm(checksPath);
  writeStartIntent(root, { ...intent, state: "blocked", lastFailure: { code: "login-required" } });
  const server = await restart();
  const retry = await post(server, `${endpoint}/next-start/retry`);
  expect(retry.status).toBe(409);
  expect(await retry.json()).toMatchObject({ code: "intent-not-retryable" });
  expect(await (await server.app.request(`${endpoint}/next-start`)).json()).toMatchObject({
    state: "failed",
    lastFailure: { code: "checkpoint-moved" },
  });
  expect((await item(server)).reviewRound).toMatchObject({
    phase: "waiting",
    reason: "checkpoint-moved",
  });
});

test("a Review stays finished and exposes a reason if its automatic fix intent cannot be recorded", async () => {
  const { project, root } = await fixture([findingReply], [{ type: "delay", milliseconds: 1500 }]);
  const response = await post(project, "/api/stints", { workItem: "first", conversational: true });
  expect(response.status).toBe(201);
  const { stint: review } = await response.json();
  const intentPath = join(root, ".stintwork/local/next-start");
  await writeFile(intentPath, "not a directory");
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`/api/stints/${review.id}`)).json()).stint.status,
      { timeout: 10000 },
    )
    .not.toBe("running");
  await rm(intentPath);
  const ended = (await (await project.app.request(`/api/stints/${review.id}`)).json()).stint;
  expect(ended).toMatchObject({
    status: "finished",
    findings: { findings: [expect.objectContaining({ title: "Missing limit" })] },
  });
  expect(await (await project.app.request(`${endpoint}/next-start`)).json()).toBeNull();
  expect((await item(project)).reviewRound).toMatchObject({
    phase: "waiting",
    reason: "automatic-fix-unrecorded",
  });
  expect((await post(project, `${endpoint}/findings/send-back`)).status).toBe(200);
});

test("a developer-ended initial Review dispatches one fix despite concurrent finish requests", async () => {
  const { project } = await fixture([findingReply], [{ type: "delay", milliseconds: 30000 }]);
  const start = await post(project, "/api/stints", { workItem: "first", conversational: true });
  expect(start.status).toBe(201);
  const { stint: review } = await start.json();
  expect((await post(project, `/api/stints/${review.id}/interrupt`)).status).toBe(202);
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`/api/stints/${review.id}`)).json()).stint.turnStopped,
    )
    .toBe(true);
  const finishes = await Promise.all([
    post(project, `/api/stints/${review.id}/finish`),
    post(project, `/api/stints/${review.id}/finish`),
  ]);
  expect(finishes.map((response) => response.status)).toEqual([202, 202]);
  await expect
    .poll(async () => (await (await project.app.request(`${endpoint}/next-start`)).json())?.state, {
      timeout: 10000,
    })
    .toBe("started");
  expect((await item(project)).stints.filter((entry) => entry.kind === "fix")).toHaveLength(1);
});

test("restart after an automatic fix starts does not start another", async () => {
  const { project, restart } = await fixture([findingReply], [], false, false, [
    { type: "delay", milliseconds: 30000 },
  ]);
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  await expect
    .poll(async () => (await (await project.app.request(`${endpoint}/next-start`)).json())?.state, {
      timeout: 10000,
    })
    .toBe("started");
  const before = await (await project.app.request(`${endpoint}/next-start`)).json();
  const server = await restart();
  expect((await (await server.app.request(`${endpoint}/next-start`)).json()).stintId).toBe(
    before.stintId,
  );
  expect((await item(server)).stints.filter((entry) => entry.kind === "fix")).toHaveLength(1);
});

test("findings in a Review after a fix start a second automatic fix", async () => {
  const { project } = await fixture([findingReply, findingReply]);
  const initial = await stint(project);
  await expect
    .poll(
      async () =>
        (await item(project)).stints.filter(
          (entry) => entry.kind !== "fix" && entry.status === "finished",
        ).length,
      {
        timeout: 10000,
      },
    )
    .toBe(2);
  await expect
    .poll(async () => (await item(project)).stints.filter((entry) => entry.kind === "fix").length, {
      timeout: 10000,
    })
    .toBe(2);
  const stints = (await item(project)).stints;
  const firstFix = stints.find(
    (entry) => entry.kind === "fix" && entry.cause?.automaticFix?.reviewStintId === initial.id,
  );
  const rereview = stints.find((entry) => entry.cause?.reReview?.fixStintId === firstFix?.id);
  expect(rereview?.findings?.findings).toHaveLength(1);
  expect(
    stints.find(
      (entry) => entry.kind === "fix" && entry.cause?.automaticFix?.reviewStintId === rereview?.id,
    ),
  ).toBeDefined();
});

test("the first Review after re-entering Review can start an automatic fix", async () => {
  const { project } = await fixture(["No findings", findingReply], [], false, false, [
    { type: "hang" },
  ]);
  const previous = await stint(project);
  const reopenedAt = new Date(Date.parse(previous.startedAt) + 1).toISOString();
  await write(
    previous.worktree.path,
    ".scratch/first/workflow.yaml",
    `workflow: feature\nstage: review\nstages:\n  review:\n    reopened: { by: Developer, at: '${reopenedAt}', source: ship, commit: ${previous.checkpointCommit} }\n`,
  );
  git(previous.worktree.path, "add", ".scratch/first/workflow.yaml");
  git(previous.worktree.path, "commit", "-m", "Reopen Review");
  const review = await stint(project);
  await expect
    .poll(async () => (await (await project.app.request(`${endpoint}/next-start`)).json())?.state, {
      timeout: 10000,
    })
    .toBe("started");
  const intent = await (await project.app.request(`${endpoint}/next-start`)).json();
  expect(intent.cause.automaticFix.reviewStintId).toBe(review.id);
});

test.each(["recorded", "historical", "changed-report", "decided"] as const)(
  "restart with a %s Review authorization",
  async (scenario) => {
    const { root, project, restart } = await fixture([findingReply], [], true);
    const review = await stint(project);
    expect(review.findings?.findings).toHaveLength(1);
    await rm(join(root, ".stintwork/workflows/feature.yaml"));
    if (scenario !== "historical") {
      writeStartIntent(root, {
        workItem: "first",
        cause: {
          stage: "review",
          commit: review.checkpointCommit as string,
          automaticFix: {
            reviewStintId: review.id,
            reportCommit: review.findings?.commit as string,
            reportDigest: createHash("sha256")
              .update(JSON.stringify(review.findings))
              .digest("hex"),
          },
        },
        targetStage: "review",
        kind: "fix",
        findingIds: review.findings?.findings?.map((finding) => finding.id),
        agent: "codex",
        settings: { permissionLevel: "edit-freely" },
        startId: "recovery-auto-fix",
        state: "close-pending",
        attempts: [],
      });
    }
    if (scenario === "changed-report") {
      const logPath = join(root, `.stintwork/local/stints/${review.id}.jsonl`);
      const entries = (await readFile(logPath, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      entries.find((entry) => entry.type === "ended").findings.findings[0].body = "Changed report";
      await writeFile(logPath, `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
    }
    if (scenario === "decided") {
      expect(
        (
          await post(project, `${endpoint}/findings/decision`, {
            id: review.findings?.findings?.[0].id,
            status: "resolved",
          })
        ).status,
      ).toBe(200);
    }
    const server = await restart();
    if (scenario === "recorded") {
      await expect
        .poll(
          async () => (await (await server.app.request(`${endpoint}/next-start`)).json())?.state,
          { timeout: 10000 },
        )
        .toBe("started");
      expect((await item(server)).stints.filter((entry) => entry.kind === "fix")).toHaveLength(1);
      const again = await restart();
      expect((await item(again)).stints.filter((entry) => entry.kind === "fix")).toHaveLength(1);
    } else if (scenario === "historical") {
      expect(await (await server.app.request(`${endpoint}/next-start`)).json()).toBeNull();
      expect((await item(server)).stints.filter((entry) => entry.kind === "fix")).toHaveLength(0);
    } else {
      expect((await (await server.app.request(`${endpoint}/next-start`)).json()).state).toBe(
        "close-pending",
      );
      expect((await item(server)).stints.filter((entry) => entry.kind === "fix")).toHaveLength(0);
    }
  },
);

test("a conversational Review with no findings finishes unattended at the gate", async () => {
  const { project } = await fixture(["No findings"]);
  const response = await post(project, "/api/stints", { workItem: "first", conversational: true });
  expect(response.status).toBe(201);
  const { stint: started } = await response.json();
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.status,
    )
    .toBe("finished");
  const snapshot = await item(project);
  expect(snapshot.stage).toBe("review");
  expect(snapshot.stints).toHaveLength(1);
  expect(snapshot.stints[0]).toMatchObject({
    status: "finished",
    handoff: expect.any(Object),
    checkpointCommit: expect.any(String),
    findings: { commit: started.baseCommit, findings: [] },
  });
  expect(await (await project.app.request(`${endpoint}/next-start`)).json()).toBeNull();
});

test("a conversational Review collects its findings as the latest report", async () => {
  const { project } = await fixture(["No findings", findingReply], [], true);
  await stint(project);
  const response = await post(project, "/api/stints", { workItem: "first", conversational: true });
  expect(response.status).toBe(201);
  const { stint: started } = await response.json();
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.status,
    )
    .toBe("finished");
  const snapshot = await item(project);
  expect(snapshot.stage).toBe("review");
  expect(snapshot.stints).toHaveLength(2);
  expect(latestReviewStint(snapshot.stints, "review")).toMatchObject({
    id: started.id,
    handoff: expect.any(Object),
    checkpointCommit: expect.any(String),
    findings: {
      commit: started.baseCommit,
      findings: [expect.objectContaining({ title: "Missing limit" })],
    },
  });
  expect(await (await project.app.request(`${endpoint}/next-start`)).json()).toBeNull();
});

test.each(["", "Invalid findings"])(
  "a missing or invalid Review report stays at the gate and can be retried",
  async (report) => {
    const { project } = await fixture([report, "No findings"]);
    const start = await post(project, "/api/stints", { workItem: "first", conversational: true });
    expect(start.status).toBe(201);
    const { stint: started } = await start.json();
    await expect
      .poll(
        async () =>
          (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.status,
      )
      .toBe("finished");
    const failed = (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint;
    expect(failed.findings).toMatchObject({ findings: null, error: expect.any(String) });
    expect((await item(project)).stage).toBe("review");
    expect(gateReadiness(await item(project)).conditions).toContainEqual(
      expect.objectContaining({ id: "findings", ready: false }),
    );
    const retry = await post(project, "/api/stints", { workItem: "first", conversational: true });
    expect(retry.status).toBe(201);
    const { stint: retried } = await retry.json();
    await expect
      .poll(
        async () =>
          (await (await project.app.request(`/api/stints/${retried.id}`)).json()).stint.status,
      )
      .toBe("finished");
    expect(
      (await (await project.app.request(`/api/stints/${retried.id}`)).json()).stint.findings
        .findings,
    ).toEqual([]);
    expect((await item(project)).stints).toHaveLength(2);
  },
);

test.each(["question", "permission"] as const)("a Review waits for a pending %s", async (kind) => {
  const step: FakeAgentStep =
    kind === "question"
      ? { type: "question", mode: "form", expected: { action: "decline" } }
      : {
          type: "permission",
          toolCall: { toolCallId: "review-command", title: "Run command", kind: "execute" },
          options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
          expectedOptionId: "allow",
        };
  const { project } = await fixture(["No findings"], [step]);
  const start = await post(project, "/api/stints", {
    workItem: "first",
    conversational: true,
    permissionLevel: "ask",
  });
  expect(start.status).toBe(201);
  const { stint: started } = await start.json();
  let request:
    | Extract<Stint["events"][number], { type: "question_request" | "permission_request" }>
    | undefined;
  await expect
    .poll(async () => {
      const current: Stint = (await (await project.app.request(`/api/stints/${started.id}`)).json())
        .stint;
      request = current.events.find(
        (event): event is NonNullable<typeof request> => event.type === `${kind}_request`,
      );
      return !!request;
    })
    .toBe(true);
  expect((await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.status).toBe(
    "running",
  );
  expect(request).toBeDefined();
  const answer =
    kind === "question"
      ? { decline: true }
      : {
          optionId: "allow",
          ...(request?.type === "permission_request" && request.attemptId
            ? { attemptId: request.attemptId }
            : {}),
        };
  expect(
    (
      await post(
        project,
        `/api/stints/${started.id}/${kind === "question" ? "questions" : "permissions"}/${request?.requestId}`,
        answer,
      )
    ).status,
  ).toBe(200);
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.status,
    )
    .toBe("finished");
});

test.each(["queued", "stop"] as const)(
  "a Review waits after %s before finishing",
  async (scenario) => {
    const { project } = await fixture(
      ["No findings"],
      [{ type: "delay", milliseconds: scenario === "stop" ? 30000 : 1500 }],
      false,
      false,
      [],
      [{ type: "message", text: "Continued" }],
    );
    const start = await post(project, "/api/stints", { workItem: "first", conversational: true });
    expect(start.status).toBe(201);
    const { stint: started } = await start.json();
    if (scenario === "stop") {
      expect((await post(project, `/api/stints/${started.id}/interrupt`)).status).toBe(202);
      await expect
        .poll(
          async () =>
            (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint
              .turnStopped,
        )
        .toBe(true);
      expect(
        (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.status,
      ).toBe("running");
    }
    expect(
      (
        await post(project, `/api/stints/${started.id}/replies`, {
          id: "continue",
          text: "Continue",
        })
      ).status,
    ).toBe(202);
    const before = (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint;
    expect(before.status).toBe("running");
    if (scenario === "queued")
      expect(before.events).toContainEqual(
        expect.objectContaining({ type: "developer_message", id: "continue", delivery: "queued" }),
      );
    await expect
      .poll(
        async () =>
          (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.status,
      )
      .toBe("finished");
  },
);

test("a Review waits for an unfinished plan", async () => {
  const plan = (status: string): FakeAgentStep => ({
    type: "update",
    update: { sessionUpdate: "plan", entries: [{ content: "Inspect", priority: "high", status }] },
  });
  const { project } = await fixture(
    ["No findings"],
    [plan("in_progress")],
    false,
    false,
    [],
    [plan("completed")],
  );
  const start = await post(project, "/api/stints", { workItem: "first", conversational: true });
  expect(start.status).toBe(201);
  const { stint: started } = await start.json();
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.waiting,
    )
    .toBe(true);
  expect((await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.status).toBe(
    "running",
  );
  expect(
    (
      await post(project, `/api/stints/${started.id}/replies`, {
        id: "finish-plan",
        text: "Continue",
      })
    ).status,
  ).toBe(202);
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.status,
    )
    .toBe("finished");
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
  const { project } = await fixture(["No findings", findingReply, findingReply], [], true);
  await stint(project);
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

test("a committed automatic fix stays paused after its worktree is restored and the server restarts", async () => {
  const { root, project, restart } = await fixture();
  const review = await stint(project);
  const id = review.findings?.findings?.[0].id;
  if (!id) throw new Error("Expected finding");
  const noteId = "review:restore-test";
  const base = git(review.worktree.path, "rev-parse", "HEAD");
  let text = recordReviewDecision(undefined, {
    id,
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
  writeStartIntent(root, {
    workItem: "first",
    cause: { stage: "review", commit: base, reviewNote: noteId },
    targetStage: "review",
    kind: "fix",
    findingIds: [id],
    agent: "codex",
    settings: { permissionLevel: "edit-freely" },
    startId: "restore-test",
    state: "close-pending",
    attempts: [],
  });
  await project.stop();
  git(root, "worktree", "remove", review.worktree.path);
  let server = await restart();
  expect((await item(server)).missingWorktree?.ownCommits).toBeGreaterThan(0);
  const restored = await post(server, `${endpoint}/restore-worktree`, {});
  expect(restored.status).toBe(200);
  expect((await (await server.app.request(`${endpoint}/next-start`)).json()).state).toBe("failed");
  server = await restart();
  expect((await item(server)).stints.filter((entry) => entry.kind === "fix")).toHaveLength(0);
  expect((await (await server.app.request(`${endpoint}/next-start`)).json()).state).toBe("failed");
});

test.each(["queued", "stop"] as const)(
  "a fix waits for the %s reply before finishing",
  async (scenario) => {
    const { project } = await fixture(["No findings", findingReply], [], false, false, [
      { type: "delay", milliseconds: scenario === "stop" ? 30000 : 1500 },
    ]);
    await stint(project);
    await stint(project);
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
    const { project } = await fixture(["No findings", findingReply], [], false, false, [step]);
    await stint(project);
    await stint(project);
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

test.each(["reason", "findings", "stale", "accepted", "close-stage", "bulk"] as const)(
  "failed-check approval public action: %s",
  async (scenario) => {
    const { project, root, restart } = await fixture(
      [scenario === "findings" || scenario === "bulk" ? findingReply : "No findings"],
      [],
      true,
    );
    const review = await stint(project);
    await write(
      root,
      ".stintwork/config",
      "checks:\n  - name: Test\n    command: node -e 'process.exit(1)'\n  - name: Lint\n    command: node -e 'process.exit(2)'\n",
    );
    expect((await post(project, `${endpoint}/checks`)).status).toBe(202);
    await expect.poll(async () => (await item(project)).checks?.[0].status).toBe("failed");
    await expect.poll(async () => (await item(project)).checkExecution).toBeNull();
    const evidence = (await item(project)).checks?.[0];
    if (scenario === "stale") {
      await write(review.worktree.path, "src/example.ts", "changed\n");
      git(review.worktree.path, "add", "src/example.ts");
      git(review.worktree.path, "commit", "-qm", "Change evidence");
    }
    const reason = "  Known failure 原文\nFollow up tomorrow.  ";
    const response =
      scenario === "close-stage" || scenario === "bulk"
        ? await post(project, `${endpoint}/close-stage`, {
            decisions: {},
            previewHashes: {},
            unresolvedConfirmed: false,
            failedChecksReason: reason,
            ...(scenario === "bulk"
              ? {
                  acceptRemaining: {
                    findings: review.findings?.findings?.map(({ id }) => id),
                    riskyPaths: [],
                  },
                }
              : {}),
          })
        : await post(project, `${endpoint}/gates/review/approve`, {
            failedChecksReason: scenario === "reason" ? "  " : reason,
          });
    if (scenario !== "accepted" && scenario !== "close-stage" && scenario !== "bulk") {
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: {
          reason: "failed-checks-reason-required",
          findings: "findings-undecided",
          stale: "evidence-stale",
        }[scenario],
      });
      expect((await item(project)).stage).toBe("review");
      return;
    }
    expect(response.status).toBe(200);
    const record = (await item(project)).stages.review.approved;
    const failures = ["Test", "Lint"].map((name) => ({ name, commit: evidence?.commit }));
    expect(record).toMatchObject({ failedChecks: { reason, checks: failures } });
    const message = git(review.worktree.path, "log", "-1", "--format=%B");
    expect(message).toContain(JSON.stringify(reason));
    expect(message).toContain(JSON.stringify(failures));
    await write(
      root,
      ".stintwork/config",
      "checks:\n  - name: Test\n    command: node check.cjs\n  - name: Lint\n    command: node check.cjs\n",
    );
    await checks(project);
    const refreshed = await item(await restart());
    expect(refreshed.checks?.[0].status).toBe("passed");
    expect(refreshed.stages.review.approved).toEqual(record);
  },
  30_000,
);

test("close-stage exposes Review evidence and approves only after findings and checks are settled", async () => {
  const { project } = await fixture(["No findings", findingReply], [], true);
  await stint(project);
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

test("close-stage accepts the remaining findings together and keeps evidence fresh", async () => {
  const second = findingReply.replace("Missing limit", "Another limit");
  const setup = await fixture(["No findings", `${findingReply}\n\n${second}`], [], true);
  let project = setup.project;
  await stint(project);
  const review = await stint(project);
  await checks(project);
  const ids = review.findings?.findings?.map(({ id }) => id) ?? [];
  expect(ids).toHaveLength(2);
  const path = join(review.worktree.path, ".scratch/first/review.yaml");
  await writeFile(
    path,
    recordReviewDecision(undefined, {
      id: ids[0],
      kind: "finding",
      status: "sent-back",
      reason: "",
      by: "Developer Tests",
      at: "2026-10-10T10:00:00Z",
    }),
  );
  git(review.worktree.path, "add", ".scratch/first/review.yaml");
  git(review.worktree.path, "commit", "-qm", "Record send back");
  project = await setup.restart();
  const body = {
    decisions: {},
    previewHashes: {},
    unresolvedConfirmed: false,
    acceptRemaining: { findings: ids, riskyPaths: [] },
  };
  const invalid = await post(project, `${endpoint}/close-stage`, {
    ...body,
    acceptRemaining: { findings: ids, riskyPaths: [], extra: true },
  });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({ code: "invalid-close-request" });
  const changed = await post(project, `${endpoint}/close-stage`, {
    ...body,
    acceptRemaining: { findings: [ids[0]], riskyPaths: [] },
  });
  expect(changed.status).toBe(409);
  expect(await changed.json()).toMatchObject({
    code: "review-changed",
    preview: expect.any(Object),
  });
  expect((await item(project)).reviewDecisions).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: ids[0], status: "sent-back" })]),
  );
  const save = vi
    .spyOn(reviewWrites, "saveWorkItemReview")
    .mockRejectedValueOnce(new Error("injected"));
  const failed = await post(project, `${endpoint}/close-stage`, body);
  expect(failed.status).toBe(409);
  expect(await failed.json()).toMatchObject({ code: "review-decision-failed" });
  expect((await item(project)).reviewDecisions).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: ids[0], status: "sent-back" })]),
  );
  const approved = await post(project, `${endpoint}/close-stage`, body);
  save.mockRestore();
  expect(await approved.json()).toMatchObject({ stage: "ship" });
  expect(approved.status).toBe(200);
  expect((await item(project)).reviewDecisions).toEqual(
    expect.arrayContaining(
      ids.map((id) =>
        expect.objectContaining({
          id,
          status: "accepted",
          reason: "Accepted when approving Review",
          by: "Developer Tests",
        }),
      ),
    ),
  );
}, 30_000);

test("close-stage accepts the current risky blob and rejects an outdated one", async () => {
  const { project } = await fixture(["No findings", "No findings"]);
  const first = await stint(project);
  await write(first.worktree.path, ".env", "private configuration\n");
  git(first.worktree.path, "add", "-f", ".env");
  git(first.worktree.path, "commit", "-qm", "Add risky path");
  await stint(project);
  await checks(project);
  await project.app.request(`${endpoint}/close-stage`);
  const risk = (await item(project)).riskyPaths?.find(({ path }) => path === ".env");
  expect(risk).toBeDefined();
  if (!risk) throw new Error("Missing risky path");
  const body = {
    decisions: {},
    previewHashes: {},
    unresolvedConfirmed: false,
    acceptRemaining: { findings: [], riskyPaths: [{ id: ".env", blob: "a".repeat(40) }] },
  };
  const changed = await post(project, `${endpoint}/close-stage`, body);
  expect(await changed.json()).toMatchObject({ code: "review-changed" });
  body.acceptRemaining.riskyPaths[0].blob = risk.blob;
  const result = await post(project, `${endpoint}/close-stage`, body);
  expect(result.status).toBe(200);
  expect((await item(project)).reviewDecisions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: "risky-path",
        id: ".env",
        blob: risk.blob,
        status: "accepted",
      }),
    ]),
  );
}, 30_000);

test.each(["stale", "failed"] as const)(
  "bulk acceptance does not write with %s evidence",
  async (scenario) => {
    const { project, root } = await fixture([findingReply], [], true);
    const review = await stint(project);
    if (scenario === "failed") {
      await write(
        root,
        ".stintwork/config",
        "checks:\n  - name: Test\n    command: node -e 'process.exit(1)'\n",
      );
      await post(project, `${endpoint}/checks`);
      await expect.poll(async () => (await item(project)).checkExecution).toBeNull();
    } else {
      await checks(project);
      await write(review.worktree.path, "src/example.ts", "changed\n");
      git(review.worktree.path, "add", "src/example.ts");
      git(review.worktree.path, "commit", "-qm", "Change evidence");
    }
    const path = join(review.worktree.path, ".scratch/first/review.yaml");
    const before = await readFile(path, "utf8").catch(() => null);
    const response = await post(project, `${endpoint}/close-stage`, {
      decisions: {},
      previewHashes: {},
      unresolvedConfirmed: false,
      acceptRemaining: { findings: review.findings?.findings?.map(({ id }) => id), riskyPaths: [] },
    });
    expect(response.status).toBe(409);
    expect(await readFile(path, "utf8").catch(() => null)).toBe(before);
  },
  30_000,
);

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
  const { project } = await fixture(["No findings"], [{ type: "delay", milliseconds: 30000 }]);
  const start = await post(project, "/api/stints", { workItem: "first", conversational: true });
  expect(start.status).toBe(201);
  const { stint: started } = await start.json();
  expect((await post(project, `/api/stints/${started.id}/interrupt`)).status).toBe(202);
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.turnStopped,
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
  const { project } = await fixture([findingReply, "No findings"], [], true);
  await refused(project);
  const review = await stint(project);
  const report = review.findings;
  expect((await item(project)).sendBackReason).toBe("no-implementation-stage");
  expect(await (await project.app.request(`${endpoint}/next-start`)).json()).toBeNull();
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
  const followUp = findingReply.replace("Severity: major", "Severity: nit");
  const { project } = await fixture(["No findings", findingReply, followUp, followUp]);
  await stint(project);
  await stint(project);
  await expect
    .poll(async () => (await item(project)).reviewRound, { timeout: 20000 })
    .toMatchObject({ phase: "waiting", followUps: 1 });
  const sentBack = await post(project, `${endpoint}/findings/send-back`);
  expect(sentBack.status).toBe(200);
  expect((await item(project)).stage).toBe("review");
  await expect
    .poll(
      async () =>
        (await item(project)).stints.filter(
          (entry) => entry.kind !== "fix" && entry.status === "finished",
        ).length,
      { timeout: 20000 },
    )
    .toBe(4);
  const fix = (await item(project)).stints.find((entry) => entry.kind === "fix");
  expect(fix).toMatchObject({ kind: "fix", stage: "review", status: "finished" });
  expect(fix?.findings).toBeUndefined();
  const previous = await item(project);
  expect(previous.reviewDecisions?.[0].status).toBe("sent-back");
  expect(core.remainingReview(previous).followUps).toHaveLength(1);
  const rereview = latestReviewStint((await item(project)).stints, "review");
  expect(
    (
      await post(project, `${endpoint}/findings/decision`, {
        id: rereview?.findings?.findings?.[0].id,
        status: "resolved",
      })
    ).status,
  ).toBe(200);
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

test("a memory decision during fix checks keeps re-review moving", async () => {
  const { project } = await fixture(
    [findingReply, "No findings"],
    [{ type: "write", path: "GLOSSARY.md", content: "A proposed change\n" }],
    false,
    false,
    [],
    [],
    "codex",
    handoff,
    "checks:\n  - name: Slow\n    command: node -e 'setTimeout(() => {}, 2500)'\n",
  );
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  await expect
    .poll(async () => (await item(project)).checkExecution?.results[0]?.status, { timeout: 20000 })
    .toBe("running");
  const proposal = (await item(project)).memoryProposals?.[0];
  expect(proposal).toBeDefined();
  expect(
    (
      await post(project, `${endpoint}/memory-proposals/decision`, {
        id: proposal?.id,
        status: "accepted",
      })
    ).status,
  ).toBe(200);
  await expect
    .poll(
      async () =>
        (await item(project)).stints.filter(
          (entry) => entry.kind !== "fix" && entry.status === "finished",
        ).length,
      { timeout: 20000 },
    )
    .toBe(2);
  expect((await item(project)).checks?.[0].status).toBe("passed");
});

test("automatic review accepts checks that pass on retry without a failure reason", async () => {
  const { project } = await fixture(
    [findingReply, "No findings"],
    [],
    false,
    false,
    [],
    [],
    "codex",
    handoff,
    `checks:
  - name: Test
    command: node -e "console.log('first failure'); process.exit(1)"
    retryCommand: node -e "console.log('retry passed')"
`,
  );
  expect(
    (await post(project, "/api/stints", { workItem: "first", conversational: true })).status,
  ).toBe(201);
  await expect
    .poll(async () => (await item(project)).reviewRound?.phase, { timeout: 20000 })
    .toBe("waiting");
  const snapshot = await item(project);
  expect(
    snapshot.stints.filter((entry) => entry.kind !== "fix" && entry.status === "finished"),
  ).toHaveLength(2);
  expect(snapshot.checks).toContainEqual(
    expect.objectContaining({
      status: "passed",
      retry: expect.objectContaining({ status: "passed" }),
    }),
  );
  const fix = snapshot.stints.find((entry) => entry.kind === "fix");
  expect(fix).toBeDefined();
  expect(snapshot.checks).toContainEqual(
    expect.objectContaining({
      commit: fix?.checkpointCommit,
      retry: expect.objectContaining({ status: "passed" }),
    }),
  );
  expect(latestReviewStint(snapshot.stints, "review")?.findings?.commit).toBe(
    fix?.checkpointCommit,
  );
  expect(gateReadiness(snapshot).conditions).toContainEqual(
    expect.objectContaining({ id: "checks", ready: true }),
  );
  const response = await post(project, `${endpoint}/gates/review/approve`);
  expect(response.status).toBe(200);
  expect((await item(project)).stages.review.approved).not.toHaveProperty("failedChecks");
});
