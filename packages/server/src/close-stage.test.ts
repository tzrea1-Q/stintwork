// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createFakeAgentLauncher } from "@stintwork/agents/testing";
import { ProcessOwnershipError } from "@stintwork/agents";
import { pendingStintPermissions } from "@stintwork/core";
import { expect, test } from "vitest";
import { createProjectServer } from "./index.js";
import { writeCloseProgress, type CloseProgress } from "./close-stage-progress.js";

test("public preview lists a waiting stage's uncommitted memory changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "close-stage-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    for (const [path, content] of Object.entries({
      "web/index.html": "<title>Test</title>",
      "GLOSSARY.md": "Original\n",
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: clarify\n",
      ".scratch/first/spec.md": "# First",
    })) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }
    git("add", ".");
    git("commit", "-qm", "fixture");
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: createFakeAgentLauncher([
        { type: "write", path: "GLOSSARY.md", content: "Proposed\n" },
      ]),
    });
    const project = server;
    const started = await server.app.request("/api/stints", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        workItem: "first",
        ticket: null,
        agent: "codex",
        conversational: true,
      }),
    });
    expect(started.status).toBe(201);
    const { stint } = await started.json();
    await expect
      .poll(
        async () =>
          (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.waiting,
        { timeout: 10000 },
      )
      .toBe(true);
    const progress: CloseProgress = {
      workItem: "first",
      stage: "clarify",
      stintId: stint.id,
      previewHashes: {},
      decisions: {},
      unresolvedConfirmed: false,
      steps: ["handoff", "checkpoint", "memory", "approval"].map((id) => ({
        id: id as CloseProgress["steps"][number]["id"],
        status: "pending",
      })),
      startedAt: "2026-12-02T00:00:00Z",
      updatedAt: "2026-12-02T00:00:00Z",
    };
    writeCloseProgress(root, progress);
    const response = await server.app.request("/api/work-items/first/close-stage");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      stage: "clarify",
      nextStage: "spec",
      blockers: [],
      canClose: true,
      progress,
      proposals: [{ path: "GLOSSARY.md", kind: "modified", hash: expect.any(String) }],
    });
    writeCloseProgress(root, { ...progress, stage: "spec" });
    const stale = await (await server.app.request("/api/work-items/first/close-stage")).json();
    expect(stale).not.toHaveProperty("progress");
  } finally {
    await server?.stop();
    await rm(root, { recursive: true, force: true });
  }
});

const handoff = (unresolved = "None") => ({
  type: "message" as const,
  text: `## Where I stopped\nDone\n## Unresolved\n${unresolved}\n## Suggested next\nReview`,
});

test.each(["accept", "reject", "stopped", "new", "unresolved", "permission", "cleanup"] as const)(
  "closes a stage through public actions: %s",
  async (scenario) => {
    const root = await mkdtemp(join(tmpdir(), "close-stage-flow-"));
    const git = (cwd: string, ...args: string[]) =>
      execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    let server: ReturnType<typeof createProjectServer> | undefined;
    try {
      git(root, "init", "-q");
      git(root, "config", "user.name", "Developer");
      git(root, "config", "user.email", "developer@example.invalid");
      for (const [path, content] of Object.entries({
        "web/index.html": "<title>Test</title>",
        "GLOSSARY.md": "Original\n",
        ".scratch/first/workflow.yaml": "workflow: feature\nstage: clarify\n",
        ".scratch/first/spec.md": "# First",
      })) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), content);
      }
      git(root, "add", ".");
      git(root, "commit", "-qm", "fixture");
      let writerGone = false;
      const launcher = createFakeAgentLauncher(
        scenario === "permission"
          ? [
              {
                type: "permission",
                toolCall: { toolCallId: "permission" },
                options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
              },
            ]
          : [{ type: "write", path: "GLOSSARY.md", content: "Proposed\n" }],
        [
          ...(scenario === "new"
            ? [{ type: "write" as const, path: "AGENTS.md", content: "New proposal\n" }]
            : []),
          handoff(scenario === "unresolved" ? "Needs review" : "None"),
        ],
      );
      server = createProjectServer(root, join(root, "web"), {
        launchAgent:
          scenario === "cleanup"
            ? (options) => {
                const stint = launcher({ ...options, onCleanup: undefined });
                return {
                  ...stint,
                  done: stint.done.then(() => {
                    const failure = new ProcessOwnershipError(
                      "Cleanup budget expired; PID 123 (tool) remains live.",
                    );
                    failure.retryCleanup = async () => {
                      if (!writerGone)
                        throw new ProcessOwnershipError(
                          "Live possible writer: PID 123 (tool). Stop it before retrying.",
                        );
                    };
                    throw failure;
                  }),
                };
              }
            : launcher,
        handoffTimeoutMs: 5000,
      });
      const project = server;
      const post = (path: string, body: unknown) =>
        project.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const start = await post("/api/stints", {
        workItem: "first",
        ticket: null,
        agent: "codex",
        conversational: true,
      });
      expect(start.status).toBe(201);
      const { stint } = await start.json();
      const read = async () =>
        (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint;
      if (scenario === "permission") {
        await expect
          .poll(async () => pendingStintPermissions(await read()).length, { timeout: 10000 })
          .toBe(1);
        const blocked = await post("/api/work-items/first/close-stage", {
          decisions: {},
          previewHashes: {},
          unresolvedConfirmed: false,
        });
        expect(blocked.status).toBe(409);
        expect(await blocked.json()).toEqual({ code: "permission-pending" });
        expect((await read()).status).toBe("running");
        return;
      }
      await expect.poll(async () => (await read()).waiting, { timeout: 10000 }).toBe(true);
      if (scenario === "stopped") {
        expect((await post(`/api/stints/${stint.id}/stop`, {})).status).toBe(202);
        await expect.poll(async () => (await read()).status, { timeout: 10000 }).toBe("stopped");
      }
      const preview = await (await project.app.request("/api/work-items/first/close-stage")).json();
      let hashes = Object.fromEntries(
        preview.proposals.map((p: { path: string; hash: string }) => [p.path, p.hash]),
      );
      const decisions: Record<string, string> = {
        "GLOSSARY.md": scenario === "reject" ? "reject" : "accept",
      };
      const close = (confirmed = false) =>
        post("/api/work-items/first/close-stage", {
          decisions,
          previewHashes: hashes,
          unresolvedConfirmed: confirmed,
          ...(confirmed ? { confirmedUnresolved: "Needs review" } : {}),
        });
      let response = await close();
      if (scenario === "cleanup") {
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({
          code: "cleanup-blocked",
          cleanupReason: expect.stringContaining("PID 123"),
        });
        response = await close();
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({
          code: "cleanup-blocked",
          cleanupReason: expect.stringContaining("PID 123"),
        });
        writerGone = true;
        response = await close();
      }
      if (scenario === "new") {
        expect(response.status).toBe(409);
        const changed = await response.json();
        expect(changed.code).toBe("proposals-changed");
        hashes = Object.fromEntries(
          changed.proposals.map((p: { path: string; hash: string }) => [p.path, p.hash]),
        );
        decisions["AGENTS.md"] = "accept";
        response = await close();
      }
      if (scenario === "unresolved") {
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({
          code: "unresolved-unconfirmed",
          unresolved: "Needs review",
        });
        const changed = await post("/api/work-items/first/close-stage", {
          decisions,
          previewHashes: hashes,
          unresolvedConfirmed: true,
          confirmedUnresolved: "An earlier question",
        });
        expect(changed.status).toBe(409);
        expect(await changed.json()).toMatchObject({
          code: "unresolved-unconfirmed",
          unresolved: "Needs review",
        });
        response = await close(true);
      }
      expect(await response.clone().text()).toContain('"stage":"spec"');
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        stage: "spec",
        steps: ["handoff", "checkpoint", "memory", "approval"].map((id) => ({
          id,
          status: "done",
        })),
      });
      const worktree = stint.worktree.path;
      const workflow = await (await import("node:fs/promises")).readFile(
        join(worktree, ".scratch/first/workflow.yaml"),
        "utf8",
      );
      expect(workflow).toContain("approved:");
      if (scenario === "cleanup") {
        expect((await close()).status).toBe(200);
        const log = await (await import("node:fs/promises")).readFile(
          join(root, ".stintwork/local/stints", `${stint.id}.jsonl`),
          "utf8",
        );
        const entries = log
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        expect(entries.filter((entry) => entry.type === "ended")).toHaveLength(1);
        expect(
          entries.filter((entry) => entry.type === "recovery" && entry.kind === "cleanup"),
        ).toHaveLength(1);
      }
      if (scenario === "unresolved") expect(workflow).toContain("unresolvedConfirmed: true");
      const review = await (await import("node:fs/promises")).readFile(
        join(worktree, ".scratch/first/review.yaml"),
        "utf8",
      );
      expect(review).toContain(scenario === "reject" ? "rejected" : "accepted");
      expect(
        await (await import("node:fs/promises")).readFile(join(worktree, "GLOSSARY.md"), "utf8"),
      ).toBe(scenario === "reject" ? "Original\n" : "Proposed\n");
    } finally {
      await server?.stop();
      await rm(root, { recursive: true, force: true });
    }
  },
);

test.each(["memory", "approval", "restart", "no-checkpoint", "concurrent"] as const)(
  "close progress is idempotent after %s",
  async (scenario) => {
    const { vi } = await import("vitest");
    const reviewWrites = await import("./review-writes.js");
    const workflowWrites = await import("./workflow-writes.js");
    const gitActions = await import("@stintwork/git");
    const { readFile } = await import("node:fs/promises");
    const root = await mkdtemp(join(tmpdir(), "close-retry-"));
    const git = (cwd: string, ...args: string[]) =>
      execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    const servers: ReturnType<typeof createProjectServer>[] = [];
    try {
      git(root, "init", "-q");
      git(root, "config", "user.name", "Developer");
      git(root, "config", "user.email", "developer@example.invalid");
      for (const [path, content] of Object.entries({
        "web/index.html": "<title>Test</title>",
        "GLOSSARY.md": "Original\n",
        ".scratch/first/workflow.yaml": "workflow: feature\nstage: clarify\n",
        ".scratch/first/spec.md": "# First",
      })) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), content);
      }
      git(root, "add", ".");
      git(root, "commit", "-qm", "fixture");
      let handoffPrompts = 0;
      const fake = createFakeAgentLauncher(
        [
          { type: "write", path: "GLOSSARY.md", content: "Proposed\n" },
          { type: "write", path: "AGENTS.md", content: "New\n" },
        ],
        [handoff()],
      );
      const open = () => {
        const project = createProjectServer(root, join(root, "web"), {
          launchAgent: (options) =>
            fake({
              ...options,
              onPhase: (phase, result) => {
                if (
                  phase === "handoff" &&
                  result.handoff === undefined &&
                  result.handoffError === undefined
                )
                  handoffPrompts++;
                options.onPhase?.(phase, result);
              },
            }),
          handoffTimeoutMs: 5000,
        });
        servers.push(project);
        return project;
      };
      let project = open();
      const post = (path: string, body: unknown) =>
        project.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const start = await post("/api/stints", {
        workItem: "first",
        ticket: null,
        agent: "codex",
        conversational: true,
      });
      expect(start.status).toBe(201);
      const { stint } = await start.json();
      const read = async () =>
        (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint;
      await expect.poll(async () => (await read()).waiting, { timeout: 10000 }).toBe(true);
      const preview = await (await project.app.request("/api/work-items/first/close-stage")).json();
      const request = {
        decisions: { "AGENTS.md": "accept", "GLOSSARY.md": "accept" },
        previewHashes: Object.fromEntries(
          preview.proposals.map((p: { path: string; hash: string }) => [p.path, p.hash]),
        ),
        unresolvedConfirmed: false,
      };
      const originalReview = reviewWrites.saveWorkItemReview;
      const originalWorkflow = workflowWrites.saveWorkItemWorkflow;
      if (scenario === "memory") {
        const spy = vi.spyOn(reviewWrites, "saveWorkItemReview");
        spy.mockImplementationOnce((...args) => originalReview(...args));
        spy.mockImplementationOnce(async () => {
          throw new Error("injected memory failure");
        });
      }
      if (scenario === "approval" || scenario === "restart")
        vi.spyOn(workflowWrites, "saveWorkItemWorkflow").mockRejectedValueOnce(
          new Error("injected gate failure"),
        );
      if (scenario === "no-checkpoint")
        vi.spyOn(gitActions, "createCheckpoint").mockRejectedValueOnce(
          new Error("injected checkpoint failure"),
        );
      let release: (() => void) | undefined;
      if (scenario === "concurrent") {
        const wait = new Promise<void>((resolve) => {
          release = resolve;
        });
        vi.spyOn(workflowWrites, "saveWorkItemWorkflow").mockImplementationOnce(async (...args) => {
          await wait;
          return originalWorkflow(...args);
        });
      }
      const first = post("/api/work-items/first/close-stage", request);
      if (scenario === "concurrent") {
        await expect
          .poll(() => vi.mocked(workflowWrites.saveWorkItemWorkflow).mock.calls.length, {
            timeout: 10000,
          })
          .toBe(1);
        const duplicate = await post("/api/work-items/first/close-stage", request);
        expect(duplicate.status).toBe(409);
        expect(await duplicate.json()).toEqual({ code: "close-in-progress" });
        release?.();
      }
      let response = await first;
      if (scenario !== "concurrent") {
        expect(response.status).toBe(409);
        const result = await response.json();
        expect(result.code).toBe(
          scenario === "memory"
            ? "memory-failed"
            : scenario === "no-checkpoint"
              ? "no-checkpoint"
              : "approval-failed",
        );
        const currentSnapshot = await (await project.app.request("/api/project")).json();
        expect(
          currentSnapshot.workItems.find((item: { slug: string }) => item.slug === "first")
            .hasCloseStageProgress,
        ).toBe(true);
        const progress = await (
          await project.app.request("/api/work-items/first/close-stage")
        ).json();
        expect(progress.progress.stintId).toBe(stint.id);
        expect(
          progress.progress.steps.some((step: { status: string }) => step.status === "failed"),
        ).toBe(true);
        if (scenario === "no-checkpoint") {
          const second = await post("/api/work-items/first/close-stage", request);
          expect(await second.json()).toMatchObject({ code: "no-checkpoint" });
          expect(handoffPrompts).toBe(1);
          return;
        }
        if (scenario === "restart") {
          await project.stop();
          project = open();
          const afterRestart = await (
            await project.app.request("/api/work-items/first/close-stage")
          ).json();
          expect(afterRestart.progress.stintId).toBe(stint.id);
        }
        response = await post("/api/work-items/first/close-stage", request);
      }
      expect(await response.clone().text()).toContain('"stage":"spec"');
      expect(response.status).toBe(200);
      expect(handoffPrompts).toBe(1);
      const log = await readFile(
        join(root, ".stintwork/local/stints", `${stint.id}.jsonl`),
        "utf8",
      );
      expect(log.split("\n").filter((line) => line.includes('"type":"ended"'))).toHaveLength(1);
      const subjects = git(
        stint.worktree.path,
        "log",
        "--format=%s",
        `${stint.baseCommit}..HEAD`,
      ).split("\n");
      expect(subjects.filter((line) => line.startsWith("Checkpoint: stint "))).toHaveLength(1);
      expect(subjects.filter((line) => line.startsWith("Record memory-proposal "))).toHaveLength(2);
      expect(subjects.filter((line) => line.startsWith("Approve clarify gate"))).toHaveLength(1);
      const review = await readFile(
        join(stint.worktree.path, ".scratch/first/review.yaml"),
        "utf8",
      );
      expect(review.match(/kind: memory-proposal/g) ?? []).toHaveLength(2);
    } finally {
      vi.restoreAllMocks();
      for (const server of servers) await server.stop();
      await rm(root, { recursive: true, force: true });
    }
  },
);

test("project snapshots expose only current-stage close progress", async () => {
  const root = await mkdtemp(join(tmpdir(), "close-snapshot-"));
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    execFileSync("git", ["init", "-q"], { cwd: root });
    await mkdir(join(root, "web"));
    await writeFile(join(root, "web/index.html"), "<title>Test</title>");
    for (const slug of ["current", "stale", "absent"]) {
      const dir = join(root, ".scratch", slug);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "spec.md"), `# ${slug}`);
      await writeFile(join(dir, "workflow.yaml"), "workflow: feature\nstage: clarify\n");
    }
    const progress: CloseProgress = {
      workItem: "current",
      stage: "clarify",
      stintId: "s1",
      previewHashes: {},
      decisions: {},
      unresolvedConfirmed: false,
      steps: ["handoff", "checkpoint", "memory", "approval"].map((id) => ({
        id: id as CloseProgress["steps"][number]["id"],
        status: "pending",
      })),
      startedAt: "2026-12-02T00:00:00Z",
      updatedAt: "2026-12-02T00:00:00Z",
    };
    writeCloseProgress(root, progress);
    writeCloseProgress(root, { ...progress, workItem: "stale", stage: "spec" });
    server = createProjectServer(root, join(root, "web"));
    const snapshot = await (await server.app.request("/api/project")).json();
    expect(
      snapshot.workItems.find((item: { slug: string }) => item.slug === "current")
        .hasCloseStageProgress,
    ).toBe(true);
    expect(
      snapshot.workItems.find((item: { slug: string }) => item.slug === "stale")
        .hasCloseStageProgress,
    ).toBe(false);
    expect(
      snapshot.workItems.find((item: { slug: string }) => item.slug === "absent")
        .hasCloseStageProgress,
    ).toBe(false);
  } finally {
    await server?.stop();
    await rm(root, { recursive: true, force: true });
  }
});
