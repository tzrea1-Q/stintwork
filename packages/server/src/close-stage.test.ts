// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createFakeAgentLauncher } from "@stintwork/agents/testing";
import { ProcessOwnershipError } from "@stintwork/agents";
import { indexStints, pendingStintPermissions } from "@stintwork/core";
import { expect, test, vi } from "vitest";
import { createNodeRepoFiles, createProjectServer } from "./index.js";
import { writeCloseProgress, type CloseProgress } from "./close-stage-progress.js";
import * as reviewWrites from "./review-writes.js";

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

test.each([
  "success",
  "unresolved-ticket",
  "shared",
  "shared-reject",
  "shared-earlier",
  "shared-accepted",
  "shared-race",
  "shared-intervening",
  "interrupted",
  "interrupted-no-checkpoint",
  "prep-failed",
  "stints-changed",
  "retry",
] as const)("preview and approval cover finished ticket stints: %s", async (scenario) => {
  const root = await mkdtemp(join(tmpdir(), "close-ticket-stints-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    const files: Record<string, string> = {
      "web/index.html": "<title>Test</title>",
      ".scratch/first/workflow.yaml":
        scenario === "shared-earlier"
          ? "workflow: feature\nstage: implement\nstages:\n  clarify:\n    approved: { by: Developer, at: 2026-01-01T00:00:00.000Z, commit: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa }\n"
          : "workflow: feature\nstage: implement\n",
      ".scratch/first/spec.md": "# First",
      "GLOSSARY.md": scenario === "shared-earlier" ? "Before clarify\n" : "Original\n",
      "AGENTS.md": "Original\n",
    };
    if (scenario === "shared-earlier")
      files[".scratch/first/review.yaml"] =
        `decisions:\n  - id: 'memory-proposal:["earlier-clarify","GLOSSARY.md"]'\n    kind: memory-proposal\n    status: accepted\n    reason: ''\n    by: Developer\n    at: 2026-01-01T00:00:00.000Z\n`;
    for (let i = 1; i <= 3; i++)
      files[`.scratch/first/issues/0${i}-ticket.md`] =
        `# Ticket ${i}\nStatus: ${scenario === "stints-changed" && i === 3 ? "resolved" : "ready-for-agent"}\nBlocked by: none\n`;
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }
    git("add", ".");
    git("commit", "-qm", "fixture");
    if (scenario === "shared-earlier") {
      await writeFile(join(root, "GLOSSARY.md"), "Original\n");
      git("add", "GLOSSARY.md");
      git("commit", "-qm", "Clarify accepted memory");
    }
    const launchers = [
      createFakeAgentLauncher(
        [{ type: "write", path: "GLOSSARY.md", content: "First\n" }],
        [handoff("First question")],
      ),
      createFakeAgentLauncher(
        [
          {
            type: "write",
            path: scenario.startsWith("shared") ? "GLOSSARY.md" : "AGENTS.md",
            content: "Second\n",
          },
        ],
        [handoff("Second question")],
      ),
      createFakeAgentLauncher(
        scenario.startsWith("shared")
          ? [{ type: "write", path: "AGENTS.md", content: "Third\n" }]
          : [],
        [handoff()],
      ),
    ];
    let launched = 0;
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: (options) => (launchers[launched++] ?? createFakeAgentLauncher([]))(options),
      handoffTimeoutMs: 5000,
    });
    const project = server;
    const post = (path: string, body: unknown) =>
      project.app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const ids: string[] = [];
    let worktree = "";
    for (let i = 1; i <= 3; i++) {
      const start = await post("/api/stints", {
        workItem: "first",
        ticket: i,
        agent: "codex",
        conversational: true,
      });
      expect(start.status).toBe(201);
      const { stint } = await start.json();
      worktree = (await (await project.app.request("/api/project")).json()).workItems[0]
        .worktreePath;
      ids.push(stint.id);
      await expect
        .poll(
          async () =>
            (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.waiting,
          { timeout: 10000 },
        )
        .toBe(true);
      await writeFile(
        join(stint.worktree.path, `.scratch/first/issues/0${i}-ticket.md`),
        `# Ticket ${i}\nStatus: ${scenario === "unresolved-ticket" && i === 3 ? "ready-for-agent" : "resolved"}\nBlocked by: none\n`,
      );
      expect((await post(`/api/stints/${stint.id}/finish`, {})).status).toBe(202);
      await expect
        .poll(
          async () =>
            (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.status,
          { timeout: 10000 },
        )
        .toBe("finished");
      if (scenario !== "unresolved-ticket" || i !== 3)
        await expect
          .poll(
            async () =>
              (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint
                .ticketMerge?.state,
          )
          .toBe("verified");
      if (i === 1 && scenario.startsWith("interrupted")) {
        const path = join(root, ".stintwork/local/stints", `${stint.id}.jsonl`);
        const entries = (await readFile(path, "utf8"))
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        entries.find((entry) => entry.type === "ended").status = "interrupted";
        delete entries.find((entry) => entry.type === "ended").awaitingMerge;
        entries.splice(
          entries.findIndex((entry) => entry.type === "ticket_merge"),
          1,
        );
        if (scenario === "interrupted-no-checkpoint")
          delete entries.find((entry) => entry.type === "ended").checkpointCommit;
        await writeFile(path, `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
      }
      if (i === 1 && scenario === "prep-failed") {
        const path = join(root, ".stintwork/local/stints", `${stint.id}.jsonl`);
        const entries = (await readFile(path, "utf8"))
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        const start = entries.find((entry) => entry.type === "started");
        start.stint.id = "prep-failed-attempt";
        start.at = "2026-01-01T00:00:00.000Z";
        const end = { type: "ended", at: "2026-01-01T00:00:01.000Z", status: "preparation-failed" };
        await writeFile(
          join(root, ".stintwork/local/stints/prep-failed-attempt.jsonl"),
          `${JSON.stringify(start)}\n${JSON.stringify(end)}\n`,
        );
        expect(indexStints(createNodeRepoFiles(root)).stints).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ id: "prep-failed-attempt", status: "preparation-failed" }),
          ]),
        );
      }
      if (i === 1 && scenario === "shared-intervening") {
        await writeFile(join(worktree, "GLOSSARY.md"), "Intervening\n");
        execFileSync("git", ["add", "GLOSSARY.md"], { cwd: worktree });
        execFileSync("git", ["commit", "-qm", "Intervening change"], { cwd: worktree });
      }
      if (i === 1 && scenario === "shared-earlier") {
        const entries = (
          await readFile(join(root, ".stintwork/local/stints", `${stint.id}.jsonl`), "utf8")
        )
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        const start = entries.find((entry) => entry.type === "started");
        start.stint.id = "earlier-clarify";
        start.stint.stage = "clarify";
        start.stint.ticket = null;
        start.at = "2025-12-31T23:00:00.000Z";
        const checkpointCommit = start.stint.baseCommit;
        start.stint.baseCommit = git("rev-parse", "HEAD^");
        const end = {
          type: "ended",
          at: "2025-12-31T23:05:00.000Z",
          status: "finished",
          checkpointCommit,
        };
        await writeFile(
          join(root, ".stintwork/local/stints/earlier-clarify.jsonl"),
          `${JSON.stringify(start)}\n${JSON.stringify(end)}\n`,
        );
      }
      if (i === 2 && scenario === "stints-changed") {
        const first = await (await project.app.request("/api/work-items/first/close-stage")).json();
        vi.spyOn(reviewWrites, "saveWorkItemReview").mockRejectedValueOnce(new Error("injected"));
        const failed = await post("/api/work-items/first/close-stage", {
          decisions: {},
          previewHashes: Object.fromEntries(
            first.proposals.map((p: { path: string; hash: string }) => [p.path, p.hash]),
          ),
          unresolvedConfirmed: true,
          confirmedUnresolvedItems: first.unresolvedItems,
        });
        expect((await failed.json()).code).toBe("memory-failed");
        vi.restoreAllMocks();
        await writeFile(
          join(worktree, ".scratch/first/issues/03-ticket.md"),
          "# Ticket 3\nStatus: ready-for-agent\nBlocked by: none\n",
        );
        execFileSync("git", ["commit", "-qam", "Reopen ticket 03"], { cwd: worktree });
      }
    }
    if (scenario === "shared-accepted") {
      const accepted = await post("/api/work-items/first/memory-proposals/decision", {
        id: `memory-proposal:${JSON.stringify([ids[0], "GLOSSARY.md"])}`,
        status: "accepted",
      });
      expect(accepted.status).toBe(200);
    }
    const preview = await (await project.app.request("/api/work-items/first/close-stage")).json();
    if (scenario === "unresolved-ticket") {
      expect(preview).toMatchObject({
        canClose: false,
        blockers: expect.arrayContaining(["gate-requirements-unmet"]),
      });
      return;
    }
    if (scenario.startsWith("shared")) {
      expect(preview).toMatchObject({
        canClose: true,
        groups: expect.arrayContaining([
          {
            path: "GLOSSARY.md",
            before: "Original\n",
            after: "Second\n",
            hash: expect.any(String),
            proposals: [
              expect.objectContaining({ stintId: ids[0], diff: expect.any(String) }),
              expect.objectContaining({ stintId: ids[1], diff: expect.any(String) }),
            ],
          },
        ]),
      });
      const hashes = Object.fromEntries(
        preview.groups.map((group: { path: string; hash: string }) => [group.path, group.hash]),
      );
      const request = {
        decisions: {
          "GLOSSARY.md": scenario === "shared" ? "accept" : "reject",
          "AGENTS.md": "accept",
        },
        previewHashes: hashes,
        unresolvedConfirmed: true,
        confirmedUnresolvedItems: preview.unresolvedItems,
      };
      const headBefore = execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: worktree,
        encoding: "utf8",
      }).trim();
      if (scenario === "shared-race")
        await writeFile(join(worktree, "GLOSSARY.md"), "Changed after preview\n");
      const response = await post("/api/work-items/first/close-stage", request);
      if (["shared-accepted", "shared-intervening", "shared-race"].includes(scenario)) {
        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({
          code: scenario === "shared-race" ? "proposals-changed" : "memory-file-conflict",
          path: "GLOSSARY.md",
          ...(scenario === "shared-race" ? {} : { progress: { errorPath: "GLOSSARY.md" } }),
        });
        if (scenario !== "shared-race") {
          expect(
            await (await project.app.request("/api/work-items/first/close-stage")).json(),
          ).toMatchObject({ progress: { errorPath: "GLOSSARY.md" } });
        }
        expect(await readFile(join(worktree, "GLOSSARY.md"), "utf8")).toBe(
          scenario === "shared-race" ? "Changed after preview\n" : "Second\n",
        );
        expect(
          execFileSync("git", ["rev-parse", "HEAD"], { cwd: worktree, encoding: "utf8" }).trim(),
        ).toBe(headBefore);
      } else {
        expect(response.status).toBe(200);
        expect(await readFile(join(worktree, "GLOSSARY.md"), "utf8")).toBe(
          scenario === "shared" ? "Second\n" : "Original\n",
        );
        const review = await readFile(join(worktree, ".scratch/first/review.yaml"), "utf8");
        expect(
          review.match(
            new RegExp(`status: ${scenario === "shared" ? "accepted" : "rejected"}`, "g"),
          ),
        ).toHaveLength(scenario === "shared" ? 3 : 2);
      }
      return;
    }
    expect(preview).toMatchObject({
      canClose: !scenario.startsWith("interrupted"),
      blockers: scenario.startsWith("interrupted") ? ["gate-requirements-unmet"] : [],
      unresolvedItems: [
        { stintId: ids[0], unresolved: "First question" },
        { stintId: ids[1], unresolved: "Second question" },
      ],
      proposals:
        scenario === "interrupted-no-checkpoint"
          ? [{ path: "AGENTS.md", stintId: ids[1] }]
          : [
              { path: "GLOSSARY.md", stintId: ids[0] },
              { path: "AGENTS.md", stintId: ids[1] },
            ],
    });
    const request = {
      decisions: { "GLOSSARY.md": "accept", "AGENTS.md": "accept" },
      previewHashes: Object.fromEntries(
        preview.proposals.map((p: { path: string; hash: string }) => [p.path, p.hash]),
      ),
      unresolvedConfirmed: true,
      confirmedUnresolvedItems: [...preview.unresolvedItems].reverse(),
    };
    if (scenario.startsWith("interrupted")) {
      expect((await post("/api/work-items/first/close-stage", request)).status).toBe(409);
      expect(
        (
          await post("/api/work-items/first/gates/implement/approve", {
            confirmUnresolved: true,
            confirmedUnresolvedItems: preview.unresolvedItems,
          })
        ).status,
      ).toBe(409);
      return;
    }
    if (scenario === "stints-changed") {
      const changed = await post("/api/work-items/first/close-stage", request);
      expect(await changed.json()).toMatchObject({
        code: "stints-changed",
        preview: { canClose: true },
        progress: {
          stintIds: ids,
          steps: expect.arrayContaining([
            { id: "handoff", status: "done" },
            { id: "checkpoint", status: "done" },
          ]),
        },
      });
    }
    expect(
      (
        await post("/api/work-items/first/close-stage", {
          ...request,
          confirmedUnresolvedItems: preview.unresolvedItems.slice(0, 1),
        })
      ).status,
    ).toBe(409);
    if (scenario === "retry") {
      vi.spyOn(reviewWrites, "saveWorkItemReview").mockRejectedValueOnce(
        new Error("injected memory failure"),
      );
      const failed = await post("/api/work-items/first/close-stage", request);
      expect(await failed.json()).toMatchObject({
        code: "memory-failed",
        progress: { stintIds: ids },
      });
      await project.stop();
      server = createProjectServer(root, join(root, "web"), {
        launchAgent: createFakeAgentLauncher([]),
      });
      const resumed = await server.app.request("/api/work-items/first/close-stage");
      expect(await resumed.json()).toMatchObject({
        progress: { stintIds: ids },
        proposals: expect.arrayContaining([
          expect.objectContaining({ path: "AGENTS.md", stintId: ids[1] }),
          expect.objectContaining({ path: "GLOSSARY.md", stintId: ids[0] }),
        ]),
      });
      const result = await server.app.request("/api/work-items/first/close-stage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request),
      });
      expect(result.status).toBe(200);
      for (const id of ids) {
        const log = await readFile(join(root, ".stintwork/local/stints", `${id}.jsonl`), "utf8");
        expect(log.split("\n").filter((line) => line.includes('"type":"ended"'))).toHaveLength(1);
      }
      const subjects = execFileSync("git", ["log", "--format=%s"], {
        cwd: worktree,
        encoding: "utf8",
      });
      expect(
        subjects.split("\n").filter((line) => line.startsWith("Checkpoint: stint ")),
      ).toHaveLength(3);
      return;
    }
    const response = await post("/api/work-items/first/close-stage", request);
    expect(await response.clone().text()).toContain('"stage":"review"');
    expect(response.status).toBe(200);
    expect(await readFile(join(worktree, ".scratch/first/workflow.yaml"), "utf8")).toContain(
      "unresolvedConfirmed: true",
    );
    if (scenario === "stints-changed") {
      for (const id of ids) {
        const log = await readFile(join(root, ".stintwork/local/stints", `${id}.jsonl`), "utf8");
        expect(log.split("\n").filter((line) => line.includes('"type":"ended"'))).toHaveLength(1);
      }
      const subjects = execFileSync("git", ["log", "--format=%s"], {
        cwd: worktree,
        encoding: "utf8",
      });
      expect(
        subjects.split("\n").filter((line) => line.startsWith("Checkpoint: stint ")),
      ).toHaveLength(3);
    }
  } finally {
    vi.restoreAllMocks();
    await server?.stop();
    await rm(root, { recursive: true, force: true });
  }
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
      let launches = 0;
      const nextLauncher = createFakeAgentLauncher([]);
      server = createProjectServer(root, join(root, "web"), {
        launchAgent: (options) => {
          if (launches++ > 0) return nextLauncher(options);
          if (scenario !== "cleanup") return launcher(options);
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
        },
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
        next: { state: "starting", stage: "spec", agent: "codex" },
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
      if (scenario === "concurrent") {
        await mkdir(join(root, ".scratch/other"), { recursive: true });
        await writeFile(join(root, ".scratch/other/spec.md"), "# Other\nBefore\n");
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
      if (scenario === "concurrent") await project.start();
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
      const originalWorkflow = workflowWrites.saveWorkItemWorkflow;
      if (scenario === "memory") {
        vi.spyOn(reviewWrites, "saveWorkItemReview").mockImplementationOnce(async () => {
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
        try {
          const duplicate = await post("/api/work-items/first/close-stage", request);
          expect(duplicate.status).toBe(409);
          expect(await duplicate.json()).toEqual({ code: "close-in-progress" });
          await writeFile(join(root, ".scratch/other/spec.md"), "# Other\nUpdated\n");
          await expect
            .poll(
              async () => {
                const snapshot = await (await project.app.request("/api/project")).json();
                return snapshot.workItems.find((item: { slug: string }) => item.slug === "other")
                  ?.spec?.text;
              },
              { timeout: 10000 },
            )
            .toContain("Updated");
          const current = await (
            await project.app.request("/api/work-items/first/close-stage")
          ).json();
          expect(current.progress.steps).toEqual(
            expect.arrayContaining([
              { id: "memory", status: "done" },
              { id: "approval", status: "pending" },
            ]),
          );
        } finally {
          release?.();
        }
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
      expect(subjects.filter((line) => line.startsWith("Record memory-proposal "))).toHaveLength(1);
      const messages = git(stint.worktree.path, "log", "--format=%B", `${stint.baseCommit}..HEAD`);
      expect(messages.match(/Record memory-proposal /g)).toHaveLength(2);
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
