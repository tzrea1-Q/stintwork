// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createFakeAgentLauncher, fakeAgentProfiles } from "@stintwork/agents/testing";
import {
  createAgentRegistry,
  readExecutableIdentity,
  type AgentPreparationOptions,
} from "@stintwork/agents";
import { expect, test } from "vitest";
import { createProjectServer } from "./index.js";

test.each(["stop", "queued"])(
  "a resolved ticket waits for the %s reply before finishing",
  async (scenario) => {
    const root = await mkdtemp(join(tmpdir(), "sequence-stop-"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
    let server: ReturnType<typeof createProjectServer> | undefined;
    try {
      git("init", "-q");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.invalid");
      for (const [path, content] of Object.entries({
        "web/index.html": "Test",
        ".scratch/first/workflow.yaml": "workflow: feature\nstage: implement\n",
        ".scratch/first/spec.md": "# First",
        ".scratch/first/issues/01-first.md": "# First\nStatus: ready-for-agent\nBlocked by: none\n",
      })) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), content);
      }
      git("add", ".");
      git("commit", "-qm", "fixture");
      const launch = createFakeAgentLauncher(
        [
          {
            type: "write",
            path: ".scratch/first/issues/01-first.md",
            content: "# First\nStatus: resolved\nBlocked by: none\n",
          },
          { type: "delay", milliseconds: scenario === "stop" ? 30000 : 1500 },
        ],
        [],
        {
          afterTurnRequests: [
            [
              { type: "delay", milliseconds: 300 },
              { type: "message", text: "Continued" },
            ],
            [
              {
                type: "message",
                text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nReview",
              },
            ],
          ],
        },
      );
      server = createProjectServer(root, join(root, "web"), { launchAgent: launch });
      const project = server;
      const post = (path: string, body: unknown = {}) =>
        project.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const start = await post("/api/stints", {
        workItem: "first",
        ticket: 1,
        agent: "codex",
        conversational: true,
      });
      expect(start.status).toBe(201);
      const { stint } = await start.json();
      const path = join(stint.worktree.path, ".scratch/first/issues/01-first.md");
      await expect
        .poll(async () => await readFile(path, "utf8"), { timeout: 10000 })
        .toContain("Status: resolved");
      expect(
        (await (await project.app.request("/api/project")).json()).workItems[0].sequence,
      ).toEqual({ state: "running", ticket: 1 });
      if (scenario === "stop") {
        expect((await post(`/api/stints/${stint.id}/interrupt`)).status).toBe(202);
        await expect
          .poll(
            async () =>
              (await (await project.app.request("/api/project")).json()).workItems[0].sequence,
            { timeout: 10000 },
          )
          .toEqual({ state: "stopped-turn", ticket: 1 });
        expect((await post("/api/work-items/first/sequence/resume")).status).toBe(409);
      }
      expect(
        (await post(`/api/stints/${stint.id}/replies`, { id: "continue", text: "Continue" }))
          .status,
      ).toBe(202);
      const before = (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint;
      expect(before.status).toBe("running");
      if (scenario === "queued")
        expect(before.events).toContainEqual(
          expect.objectContaining({
            type: "developer_message",
            id: "continue",
            delivery: "queued",
          }),
        );
      await expect
        .poll(
          async () =>
            (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.status,
          { timeout: 10000 },
        )
        .toBe("finished");
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/project")).json()).workItems[0].sequence,
          { timeout: 10000 },
        )
        .toEqual({ state: "done" });
    } finally {
      await server?.stop();
      await rm(root, { recursive: true, force: true });
      await rm(`${root}-worktrees`, { recursive: true, force: true });
    }
  },
);

test.each(["ended", "failed", "start-failed", "start-failed-warm", "tracker"] as const)(
  "Resume continues a %s ticket and restart does not start it",
  async (scenario) => {
    const root = await mkdtemp(join(tmpdir(), "sequence-resume-"));
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
    let server: ReturnType<typeof createProjectServer> | undefined;
    try {
      git("init", "-q");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.invalid");
      for (const [path, content] of Object.entries({
        "web/index.html": "Test",
        ".scratch/first/workflow.yaml": "workflow: feature\nstage: implement\n",
        ".scratch/first/spec.md": "# First",
        ".scratch/first/issues/01-first.md": "# First\nStatus: ready-for-agent\nBlocked by: none\n",
      })) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), content);
      }
      git("add", ".");
      git("commit", "-qm", "fixture");
      if (scenario === "start-failed" || scenario === "start-failed-warm") {
        const { ensureWorktree } = await import("@stintwork/git");
        const { writeStartIntent } = await import("./next-start.js");
        await ensureWorktree(root, "first");
        writeStartIntent(root, {
          workItem: "first",
          cause: { stage: "implement", ticket: 1, commit: git("rev-parse", "HEAD") },
          targetStage: "implement",
          ticket: 1,
          agent: "codex",
          settings: { permissionLevel: "ask" },
          startId: "failed-start",
          state: "failed",
          attempts: [],
          lastFailure: {
            code: scenario === "start-failed-warm" ? "agent-not-prepared" : "start-failed",
          },
        });
      }
      let launches = 0;
      const normal = createFakeAgentLauncher(
        [],
        [
          {
            type: "message",
            text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nContinue",
          },
        ],
      );
      const failure = createFakeAgentLauncher([{ type: "error", message: "Failure" }]);
      const options = {
        sourceConfirmationDirectory: join(root, "confirmations"),
        modelCatalogPath: join(root, "models.json"),
        ...(scenario === "start-failed-warm"
          ? {
              agentRegistry: createAgentRegistry([
                {
                  ...fakeAgentProfiles.codex,
                  launch: normal,
                  availability: { available: false, canStart: true, kind: "not-prepared" as const },
                },
              ]),
              prepareAgent: async (input: AgentPreparationOptions) => {
                const selection = {
                  agent: "codex" as const,
                  source: "installed" as const,
                  reason: "compatible" as const,
                  adapterVersion: "1",
                  cacheKey: "a".repeat(64),
                  lockDigest: "b".repeat(64),
                  executable: {
                    path: process.execPath,
                    identity: readExecutableIdentity(process.execPath)?.identity ?? "fixture",
                    version: "1",
                  },
                  adapterEntry: join(root, "cache/adapter.js"),
                };
                await input.beforeUseCached?.(
                  { ...selection, phase: "selected" },
                  input.signal ?? new AbortController().signal,
                );
                return selection;
              },
            }
          : {}),
        // The warm fixture's adapter does not exist; run the fake agent in its place.
        launchAgent: (options: Parameters<typeof normal>[0]) =>
          (++launches === 1 && scenario === "failed" ? failure : normal)({
            ...options,
            preparedAgent: undefined,
          }),
      };
      server = createProjectServer(root, join(root, "web"), options);
      let project = server;
      const post = (path: string, body: unknown = {}) =>
        project.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      let worktree: string | undefined;
      if (scenario !== "start-failed" && scenario !== "start-failed-warm") {
        const response = await post("/api/stints", {
          workItem: "first",
          ticket: 1,
          agent: "codex",
          conversational: true,
        });
        expect(response.status).toBe(201);
        const { stint } = await response.json();
        worktree = (await (await project.app.request("/api/project")).json()).workItems[0]
          .worktreePath;
        if (scenario === "ended" || scenario === "tracker") {
          await expect
            .poll(
              async () =>
                (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.waiting,
              { timeout: 10000 },
            )
            .toBe(true);
          expect((await post(`/api/stints/${stint.id}/finish`)).status).toBe(202);
        }
      }
      const expected = {
        state: "paused",
        reason:
          scenario === "ended" || scenario === "tracker"
            ? "stint-ended"
            : scenario === "failed"
              ? "stint-failed"
              : "start-failed",
        ticket: 1,
        ...(scenario === "start-failed" || scenario === "start-failed-warm"
          ? { failure: scenario === "start-failed-warm" ? "agent-not-prepared" : "start-failed" }
          : {}),
      };
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/project")).json()).workItems[0].sequence,
          { timeout: 10000 },
        )
        .toEqual(expected);
      if (scenario === "tracker" && worktree) {
        const ticketPath = join(worktree, ".scratch/first/issues/01-first.md");
        await rm(ticketPath);
        const unavailable = await post("/api/work-items/first/sequence/resume");
        expect(unavailable.status).toBe(409);
        expect(await unavailable.json()).toMatchObject({ reason: "tracker-unavailable" });
        await writeFile(ticketPath, "# First\nStatus: ready-for-agent\nBlocked by: none\n");
      }
      await project.stop();
      server = createProjectServer(root, join(root, "web"), options);
      project = server;
      expect(
        (await (await project.app.request("/api/project")).json()).workItems[0].sequence,
      ).toEqual(expected);
      expect(launches).toBe(
        scenario === "start-failed" || scenario === "start-failed-warm" ? 0 : 1,
      );
      const response = await post("/api/work-items/first/sequence/resume");
      expect(response.status, await response.clone().text()).toBe(202);
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/project")).json()).workItems[0].sequence,
          { timeout: 10000 },
        )
        .toEqual({ state: scenario === "start-failed-warm" ? "running" : "waiting", ticket: 1 });
      const resumedIntent = await (
        await project.app.request("/api/work-items/first/next-start")
      ).json();
      expect(resumedIntent).toMatchObject({ ticket: 1, cause: { resume: true } });
      if (scenario === "start-failed-warm") {
        await expect
          .poll(
            async () =>
              (await (await project.app.request("/api/work-items/first/next-start")).json()).state,
            { timeout: 10000 },
          )
          .toBe("started");
        await expect
          .poll(
            async () => {
              try {
                return JSON.parse(
                  await readFile(join(root, "confirmations/source-confirmations.json"), "utf8"),
                ).length;
              } catch {
                return 0;
              }
            },
            { timeout: 10000 },
          )
          .toBe(1);
      }
      if (scenario !== "start-failed-warm")
        expect(launches).toBe(scenario === "start-failed" ? 1 : 2);
    } finally {
      await server?.stop();
      await rm(root, { recursive: true, force: true });
      await rm(`${root}-worktrees`, { recursive: true, force: true });
    }
  },
);

test.each(["cycle", "unknown-blocker"] as const)(
  "Resume waits for %s tracker correction",
  async (scenario) => {
    const root = await mkdtemp(join(tmpdir(), "sequence-dependency-"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
    let server: ReturnType<typeof createProjectServer> | undefined;
    try {
      git("init", "-q");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.invalid");
      for (const [path, content] of Object.entries({
        "web/index.html": "Test",
        ".scratch/first/workflow.yaml": "workflow: feature\nstage: implement\n",
        ".scratch/first/spec.md": "# First",
        ".scratch/first/issues/01-first.md": `# First\nStatus: ready-for-agent\nBlocked by: ${scenario === "cycle" ? "02" : "9"}\n`,
        ".scratch/first/issues/02-second.md": `# Second\nStatus: ${scenario === "cycle" ? "ready-for-agent" : "deferred"}\nBlocked by: 01\n`,
      })) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), content);
      }
      git("add", ".");
      git("commit", "-qm", "fixture");
      const { ensureWorktree } = await import("@stintwork/git");
      const worktree = await ensureWorktree(root, "first");
      let launches = 0;
      const fake = createFakeAgentLauncher([]);
      server = createProjectServer(root, join(root, "web"), {
        launchAgent: (...args) => {
          launches++;
          return fake(...args);
        },
      });
      const project = server;
      const post = () =>
        project.app.request("/api/work-items/first/sequence/resume", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
      expect(
        (await (await project.app.request("/api/project")).json()).workItems[0].sequence,
      ).toMatchObject({ state: "paused", reason: "no-eligible", selection: scenario });
      const blocked = await post();
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toMatchObject({ selection: scenario });
      expect(launches).toBe(0);
      await writeFile(
        join(worktree.path, ".scratch/first/issues/01-first.md"),
        "# First\nStatus: ready-for-agent\nBlocked by: none\n",
      );
      expect(launches).toBe(0);
      const response = await post();
      expect(response.status, await response.clone().text()).toBe(202);
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/project")).json()).workItems[0].sequence,
          { timeout: 10000 },
        )
        .toEqual({ state: "waiting", ticket: 1 });
      expect(launches).toBe(1);
    } finally {
      await server?.stop();
      await rm(root, { recursive: true, force: true });
      await rm(`${root}-worktrees`, { recursive: true, force: true });
    }
  },
);

test("an incomplete tracker pauses automatic continuation until it is repaired", async () => {
  const root = await mkdtemp(join(tmpdir(), "sequence-invalid-tracker-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    for (const [path, content] of Object.entries({
      "web/index.html": "Test",
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: implement\n",
      ".scratch/first/spec.md": "# First",
      ".scratch/first/issues/01-first.md": "# First\nStatus: ready-for-agent\nBlocked by: none\n",
      ".scratch/first/issues/02-second.md": "# Second\nStatus: ready-for-agent\nBlocked by: none\n",
      ".scratch/first/issues/03-third.md": "# Third\nStatus: ready-for-agent\nBlocked by: none\n",
    })) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }
    git("add", ".");
    git("commit", "-qm", "fixture");
    let launches = 0;
    const work = createFakeAgentLauncher(
      [
        {
          type: "write",
          path: ".scratch/first/issues/01-first.md",
          content: "# First\nStatus: resolved\nBlocked by: none\n",
        },
        {
          type: "write",
          path: ".scratch/first/issues/02-second.md",
          content: "# Second\nBlocked by: none\n",
        },
      ],
      [
        {
          type: "message",
          text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nContinue",
        },
      ],
    );
    const next = createFakeAgentLauncher([]);
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: (...args) => (++launches === 1 ? work : next)(...args),
    });
    const project = server;
    const post = (path: string, body: unknown = {}) =>
      project.app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const response = await post("/api/stints", {
      workItem: "first",
      ticket: 1,
      agent: "codex",
      conversational: true,
    });
    expect(response.status).toBe(201);
    await expect
      .poll(
        async () =>
          (await (await project.app.request("/api/project")).json()).workItems[0].sequence,
        { timeout: 15000 },
      )
      .toEqual({ state: "paused", reason: "tracker-unavailable" });
    expect(launches).toBe(1);
    expect((await post("/api/work-items/first/sequence/resume")).status).toBe(409);
    await writeFile(
      join(`${root}-worktrees/first`, ".scratch/first/issues/02-second.md"),
      "# Second\nStatus: ready-for-agent\nBlocked by: none\n",
    );
    const resumed = await post("/api/work-items/first/sequence/resume");
    expect(resumed.status, await resumed.clone().text()).toBe(202);
    await expect
      .poll(
        async () =>
          (await (await project.app.request("/api/project")).json()).workItems[0].sequence,
        { timeout: 10000 },
      )
      .toEqual({ state: "waiting", ticket: 2 });
    expect(launches).toBe(2);
  } finally {
    await server?.stop();
    await rm(root, { recursive: true, force: true });
    await rm(`${root}-worktrees`, { recursive: true, force: true });
  }
});
