// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createFakeAgentLauncher, fakeAgentProfiles } from "@stintwork/agents/testing";
import { createAgentRegistry, createCodexAgent, prepareAgent } from "@stintwork/agents";
import { adapterCacheFixture } from "../../agents/test/adapter-cache-fixture.js";
import { verifyRecordedAgent } from "../../agents/src/adapter-cache.js";
import { activeStints, type ProjectSnapshot } from "@stintwork/core";
import { expect, test } from "vitest";
import { createProjectServer } from "./index.js";
import { hasRestoreHold } from "./next-start.js";

test.each([
  ["blocked", false],
  ["tracker-unavailable", false],
  ["blocked", true],
] as const)(
  "an evaluated %s pause resumes after tracker repair (restore: %s)",
  async (scenario, restore) => {
    const root = await mkdtemp(join(tmpdir(), "ticket-paused-restart-"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
    let server: ReturnType<typeof createProjectServer> | undefined;
    try {
      git("init", "-q");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.invalid");
      for (const [path, content] of Object.entries({
        "web/index.html": "Test",
        ".scratch/first/workflow.yaml": "workflow: feature\nstage: implement\n",
        ".scratch/first/spec.md": "# First\n",
        ".scratch/first/issues/01-first.md": "# First\nStatus: ready-for-agent\nBlocked by: none\n",
        ".scratch/first/issues/02-second.md": "# Second\nStatus: ready-for-agent\nBlocked by: 03\n",
        ".scratch/first/issues/03-third.md": "# Third\nStatus: deferred\nBlocked by: none\n",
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
          ...(scenario === "tracker-unavailable"
            ? [
                {
                  type: "write" as const,
                  path: ".scratch/first/issues/02-second.md",
                  content: "# Second\nBlocked by: 03\n",
                },
              ]
            : []),
        ],
        [
          {
            type: "message",
            text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nContinue",
          },
        ],
      );
      const options = {
        launchAgent: (...args: Parameters<typeof work>) =>
          (++launches === 1 ? work : createFakeAgentLauncher([]))(...args),
      };
      server = createProjectServer(root, join(root, "web"), options);
      const post = (
        project: ReturnType<typeof createProjectServer>,
        path: string,
        body: unknown = {},
      ) =>
        project.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const response = await post(server, "/api/stints", {
        workItem: "first",
        ticket: 1,
        agent: "codex",
        conversational: true,
      });
      expect(response.status).toBe(201);
      const first = (await response.json()).stint;
      const project = server;
      await expect
        .poll(
          async () =>
            (await (await project.app.request(`/api/stints/${first.id}`)).json()).stint.status,
          { timeout: 15000 },
        )
        .toBe("finished");
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/project")).json()).workItems[0].sequence
              ?.reason,
          { timeout: 10000 },
        )
        .toBe(scenario === "blocked" ? "no-eligible" : "tracker-unavailable");
      const log = join(root, `.stintwork/local/stints/${first.id}.jsonl`);
      await expect
        .poll(
          async () =>
            (await readFile(log, "utf8")).includes('"kind":"sequence_selection_evaluated"'),
          { timeout: 10000 },
        )
        .toBe(true);
      const selection = (await readFile(log, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .find((entry) => entry.event?.kind === "sequence_selection_evaluated");
      expect(selection.event.update.selection.kind).toBe(scenario);
      expect(launches).toBe(1);
      await server.stop();
      await writeFile(
        join(`${root}-worktrees/first`, ".scratch/first/issues/02-second.md"),
        "# Second\nStatus: ready-for-agent\nBlocked by: none\n",
      );
      server = createProjectServer(root, join(root, "web"), options);
      await server.start();
      const snapshot = (await (await server.app.request("/api/project")).json()).workItems[0];
      expect(snapshot.sequence).toMatchObject({
        state: "paused",
        reason: "no-eligible",
        selection: "ready",
      });
      expect(launches).toBe(1);
      expect(snapshot.stints).toHaveLength(1);
      await server.stop();
      if (restore) {
        const tree = `${root}-worktrees/first`;
        execFileSync("git", ["add", "."], { cwd: tree });
        execFileSync("git", ["commit", "-qm", "repair tracker"], { cwd: tree });
        git("worktree", "remove", tree);
      }
      server = createProjectServer(root, join(root, "web"), options);
      await server.start();
      if (restore) {
        expect((await post(server, "/api/work-items/first/restore-worktree")).status).toBe(200);
        expect(hasRestoreHold(root, "first")).toBe(true);
        const refused = await post(server, "/api/work-items/first/gates/invalid/approve");
        expect(refused.status).toBeGreaterThanOrEqual(400);
        expect(hasRestoreHold(root, "first")).toBe(true);
      }
      expect(
        (await (await server.app.request("/api/project")).json()).workItems[0].sequence,
      ).toMatchObject({ state: "paused", reason: "no-eligible", selection: "ready" });
      expect(launches).toBe(1);
      const resumed = await post(server, "/api/work-items/first/sequence/resume");
      expect(resumed.status, await resumed.clone().text()).toBe(202);
      expect(hasRestoreHold(root, "first")).toBe(false);
      const resumedServer = server;
      await expect
        .poll(
          async () =>
            (await (await resumedServer.app.request("/api/project")).json()).workItems[0].sequence,
          { timeout: 10000 },
        )
        .toEqual({ state: "waiting", ticket: 2 });
      expect(launches).toBe(2);
      await server.stop();
      server = createProjectServer(root, join(root, "web"), options);
      await server.start();
      expect(
        (await readdir(join(root, ".stintwork/local/stints"))).filter((name) =>
          name.endsWith(".jsonl"),
        ),
      ).toHaveLength(2);
    } finally {
      await server?.stop();
      await rm(root, { recursive: true, force: true });
      await rm(`${root}-worktrees`, { recursive: true, force: true });
    }
  },
);

test.each([false, true])(
  "restart handles an unattended ticket with no next intent (restore: %s)",
  async (restore) => {
    const root = await mkdtemp(join(tmpdir(), "ticket-finish-restart-"));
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
        ".scratch/first/spec.md": "# First\n",
        ".scratch/first/issues/01-first.md": "# First\nStatus: ready-for-agent\nBlocked by: none\n",
        ".scratch/first/issues/02-second.md": "# Second\nStatus: ready-for-agent\nBlocked by: 01\n",
      })) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), content);
      }
      git("add", ".");
      git("commit", "-qm", "fixture");
      let launches = 0;
      const agent = {
        ...fakeAgentProfiles.codex,
        launch: (...args: Parameters<ReturnType<typeof createFakeAgentLauncher>>) => {
          const work =
            ++launches === 1
              ? [
                  {
                    type: "write" as const,
                    path: ".scratch/first/issues/01-first.md",
                    content: "# First\nStatus: resolved\nBlocked by: none\n",
                  },
                ]
              : [];
          return createFakeAgentLauncher(work, [
            {
              type: "message",
              text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nContinue",
            },
          ])(...args);
        },
      };
      const options = { agentRegistry: createAgentRegistry([agent]) };
      server = createProjectServer(root, join(root, "web"), options);
      const response = await server.app.request("/api/stints", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          workItem: "first",
          ticket: 1,
          agent: "codex",
          conversational: true,
        }),
      });
      expect(response.status).toBe(201);
      const first = (await response.json()).stint;
      const intentDir = join(root, ".stintwork/local/next-start");
      await writeFile(intentDir, "block intent write");
      const log = join(root, `.stintwork/local/stints/${first.id}.jsonl`);
      await expect
        .poll(async () => (await readFile(log, "utf8")).includes('"type":"ended"'), {
          timeout: 10000,
        })
        .toBe(true);
      await server.stop();
      const entries = (await readFile(log, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      const ended = entries.filter((entry) => entry.type === "ended");
      expect(ended).toHaveLength(1);
      expect(ended[0]).toMatchObject({ status: "finished", checkpointCommit: expect.any(String) });
      await rm(intentDir);
      if (restore) {
        const worktree = `${root}-worktrees/first`;
        git("worktree", "remove", worktree);
        server = createProjectServer(root, join(root, "web"), options);
        const missing = await (await server.app.request("/api/project")).json();
        expect(missing.workItems[0].missingWorktree?.ownCommits).toBeGreaterThan(0);
        const restored = await server.app.request("/api/work-items/first/restore-worktree", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        expect(restored.status).toBe(200);
        await server.stop();
        server = createProjectServer(root, join(root, "web"), options);
        await server.app.request("/api/project");
        expect(launches).toBe(1);
        expect(
          (await readdir(join(root, ".stintwork/local/stints"))).filter((name) =>
            name.endsWith(".jsonl"),
          ),
        ).toHaveLength(1);
        expect(
          await (await server.app.request("/api/work-items/first/next-start")).json(),
        ).toBeNull();
        return;
      }
      server = createProjectServer(root, join(root, "web"), options);
      await server.start();
      const intentPath = join(intentDir, "first.json");
      await expect
        .poll(
          async () => {
            try {
              return JSON.parse(await readFile(intentPath, "utf8")).state;
            } catch {
              return null;
            }
          },
          { timeout: 10000 },
        )
        .toBe("started");
      const intent = JSON.parse(await readFile(intentPath, "utf8"));
      expect(intent).toMatchObject({
        ticket: 2,
        cause: { stage: "implement", ticket: 1, commit: ended[0].checkpointCommit },
      });
      expect(
        (await readdir(join(root, ".stintwork/local/stints"))).filter((name) =>
          name.endsWith(".jsonl"),
        ),
      ).toHaveLength(2);
      expect(launches).toBe(2);
      await server.stop();
      server = createProjectServer(root, join(root, "web"), options);
      await server.start();
      expect(
        (await readdir(join(root, ".stintwork/local/stints"))).filter((name) =>
          name.endsWith(".jsonl"),
        ),
      ).toHaveLength(2);
    } finally {
      await server?.stop();
      await rm(root, { recursive: true, force: true });
      await rm(`${root}-worktrees`, { recursive: true, force: true });
    }
  },
);

test.each(["hand-started", "restart"])(
  "%s resolved ticket finishes and starts the next eligible ticket",
  async (scenario) => {
    const root = await mkdtemp(join(tmpdir(), "ticket-flow-"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
    let server: ReturnType<typeof createProjectServer> | undefined;
    let cacheRoot: string | undefined;
    try {
      git("init", "-q");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.invalid");
      for (const [path, content] of Object.entries({
        "web/index.html": "Test",
        ".scratch/first/workflow.yaml":
          "workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n",
        ".scratch/first/spec.md": "# First",
        ".scratch/first/issues/01-first.md": "# First\nStatus: ready-for-agent\nBlocked by: none\n",
        ".scratch/first/issues/02-second.md": "# Second\nStatus: ready-for-agent\nBlocked by: 01\n",
        ".scratch/first/issues/03-deferred.md": "# Third\nStatus: deferred\nBlocked by: none\n",
      })) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), content);
      }
      git("add", ".");
      git("commit", "-qm", "fixture");
      let launches = 0;
      const cache = scenario === "restart" ? await adapterCacheFixture("codex") : undefined;
      cacheRoot = cache?.root;
      const selected = cache ? await prepareAgent(cache.options) : undefined;
      const env = cache ? { ...cache.options.env, TEST_RECOVERY: "resume" } : undefined;
      const recovered = cache && env ? createCodexAgent({ env }) : undefined;
      if (recovered && selected && cache && env) {
        recovered.prepare = async () => selected;
        recovered.verifyRecovery = (launch, cwd) =>
          verifyRecordedAgent(launch, { ...cache.options, cwd, env });
      }
      const agent = {
        ...(recovered ?? fakeAgentProfiles.codex),
        launch: (...args: Parameters<ReturnType<typeof createFakeAgentLauncher>>) => {
          if (recovered) {
            launches++;
            return recovered.launch(...args);
          }
          const work =
            ++launches === 1 && scenario === "hand-started"
              ? [
                  { type: "delay" as const, milliseconds: 1500 },
                  {
                    type: "write" as const,
                    path: ".scratch/first/issues/01-first.md",
                    content: "# First\nStatus: resolved\nBlocked by: none\n",
                  },
                ]
              : [];
          return createFakeAgentLauncher(
            work,
            [
              {
                type: "message",
                text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nContinue",
              },
            ],
            { settingsControls: true },
          )(...args);
        },
      };
      server = createProjectServer(root, join(root, "web"), {
        agentRegistry: createAgentRegistry([agent]),
      });
      let project = server;
      const response = await project.app.request("/api/stints", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          workItem: "first",
          ticket: 1,
          agent: "codex",
          conversational: true,
        }),
      });
      expect(response.status, await response.clone().text()).toBe(201);
      const { stint } = await response.json();
      if (scenario === "hand-started") {
        await expect
          .poll(
            async () =>
              (
                await (await project.app.request(`/api/stints/${stint.id}`)).json()
              ).stint.events.some(
                (event: { kind?: string }) => event.kind === "config_option_update",
              ),
            { timeout: 10000 },
          )
          .toBe(true);
        expect(
          (
            await project.app.request(`/api/stints/${stint.id}/settings`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ setting: "model", value: "model-b" }),
            })
          ).status,
        ).toBe(202);
      }
      if (scenario === "restart") {
        await expect
          .poll(
            async () =>
              (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.waiting,
            { timeout: 10000 },
          )
          .toBe(true);
        expect(
          (
            await project.app.request(`/api/stints/${stint.id}/settings`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ setting: "permissionLevel", value: "ask" }),
            })
          ).status,
        ).toBe(202);
        await project.stop();
        await writeFile(
          join(stint.worktree.path, ".scratch/first/issues/01-first.md"),
          "# First\nStatus: resolved\nBlocked by: none\n",
        );
        server = createProjectServer(root, join(root, "web"), {
          agentRegistry: createAgentRegistry([agent]),
        });
        project = server;
      }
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
            (await (await project.app.request("/api/work-items/first/next-start")).json())?.ticket,
          { timeout: 10000 },
        )
        .toBe(2);
      const first = (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint;
      expect(first.handoff).toBeTruthy();
      expect(first.checkpointCommit).toBeTruthy();
      const entries = (
        await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8")
      )
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      expect(entries.filter((entry) => entry.type === "ended")).toHaveLength(1);
      expect(
        execFileSync(
          "git",
          ["rev-list", "--count", `${stint.baseCommit}..${first.checkpointCommit}`],
          { cwd: root, encoding: "utf8" },
        ).trim(),
      ).toBe("1");
      const intent = await (await project.app.request("/api/work-items/first/next-start")).json();
      expect(intent.cause).toEqual({
        stage: "implement",
        ticket: 1,
        commit: first.checkpointCommit,
      });
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/work-items/first/next-start")).json())?.state,
          { timeout: 10000 },
        )
        .toBe("started");
      const next = await (await project.app.request("/api/work-items/first/next-start")).json();
      if (scenario === "hand-started") expect(next.settings.model).toBe("model-b");
      if (scenario === "restart") expect(next.settings.permissionLevel).toBe("ask");
      await expect
        .poll(
          async () =>
            (await (await project.app.request(`/api/stints/${next.stintId}`)).json()).stint.waiting,
          { timeout: 10000 },
        )
        .toBe(true);
      if (scenario === "hand-started") {
        const started = (await (await project.app.request(`/api/stints/${next.stintId}`)).json())
          .stint;
        expect(started.events).toContainEqual(
          expect.objectContaining({
            type: "other",
            kind: "settings_applied",
            update: expect.objectContaining({ setting: "model", value: "model-b" }),
          }),
        );
      }
      expect(
        (await (await project.app.request(`/api/stints/${next.stintId}`)).json()).stint.status,
      ).toBe("running");
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/project")).json()).workItems[0].sequence,
          { timeout: 10000 },
        )
        .toEqual({ state: "waiting", ticket: 2 });
      expect(launches).toBe(scenario === "restart" ? 3 : 2);
      const secondTree = (await (await project.app.request(`/api/stints/${next.stintId}`)).json())
        .stint.worktree.path;
      await writeFile(
        join(secondTree, ".scratch/first/issues/02-second.md"),
        "# Second\nStatus: resolved\nBlocked by: 01\n",
      );
      await writeFile(
        join(secondTree, ".scratch/first/issues/03-deferred.md"),
        "# Third\nStatus: resolved\nBlocked by: none\n",
      );
      const reply = await project.app.request(`/api/stints/${next.stintId}/replies`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "continue", text: "Continue" }),
      });
      expect(reply.status).toBe(202);
      await expect
        .poll(
          async () =>
            (await (await project.app.request(`/api/stints/${next.stintId}`)).json()).stint.status,
          { timeout: 10000 },
        )
        .toBe("finished");
      const snapshot = async () =>
        ((await (await project.app.request("/api/project")).json()) as ProjectSnapshot)
          .workItems[0];
      await expect
        .poll(
          async () =>
            (await snapshot()).stints.find((s) => s.id === next.stintId)?.ticketMerge?.state,
        )
        .toBe("verified");
      const canClose = async () =>
        (await (await project.app.request("/api/work-items/first/close-stage")).json()).canClose;
      // Ticket 02's edit to the deferred ticket is not a result for 03.
      expect(await canClose()).toBe(false);
      const itemTree = (await snapshot()).worktreePath;
      if (!itemTree) throw new Error("Missing work item worktree");
      const third = ".scratch/first/issues/03-deferred.md";
      await writeFile(
        join(itemTree, third),
        "# Third\nStatus: ready-for-agent\nBlocked by: none\n",
      );
      git("-C", itemTree, "commit", "-qam", "Authorize remaining work");
      const post = (url: string, body: unknown) =>
        project.app.request(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const start = await post("/api/work-items/first/sequence/resume", {
        scope: { kind: "ticket", ticket: 3 },
      });
      expect(start.status, await start.text()).toBe(202);
      await expect.poll(async () => (await snapshot()).activeStint?.waiting).toBe(true);
      const last = (await snapshot()).activeStint;
      if (last?.ticket !== 3) throw new Error("Expected a separate stint for ticket 03");
      await writeFile(
        join(last.worktree.path, third),
        "# Third\nStatus: resolved\nBlocked by: none\n",
      );
      expect(
        (await post(`/api/stints/${last.id}/replies`, { id: "resolve", text: "Continue" })).status,
      ).toBe(202);
      await expect.poll(canClose).toBe(true);
    } finally {
      await server?.stop();
      await rm(root, { recursive: true, force: true });
      await rm(`${root}-worktrees`, { recursive: true, force: true });
      if (cacheRoot) await rm(cacheRoot, { recursive: true, force: true });
    }
  },
);

test("restart keeps a round scope and pauses when the round is done", async () => {
  const root = await mkdtemp(join(tmpdir(), "round-recovery-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  const cache = await adapterCacheFixture("codex");
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    for (const [path, content] of Object.entries({
      "web/index.html": "Test",
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: tickets\n",
      ".scratch/first/spec.md": "# First\n",
      ".scratch/first/issues/01-first.md": "# First\nStatus: ready-for-agent\nBlocked by: none\n",
      ".scratch/first/issues/02-second.md": "# Second\nStatus: ready-for-agent\nBlocked by: none\n",
      ".scratch/first/issues/03-third.md": "# Third\nStatus: ready-for-agent\nBlocked by: 01\n",
    })) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }
    git("add", ".");
    git("commit", "-qm", "fixture");
    const selected = await prepareAgent(cache.options);
    const env = { ...cache.options.env, TEST_RECOVERY: "resume" };
    const agent = createCodexAgent({ env });
    agent.prepare = async () => selected;
    agent.verifyRecovery = (launch, cwd) =>
      verifyRecordedAgent(launch, { ...cache.options, cwd, env });
    const options = { agentRegistry: createAgentRegistry([agent]) };
    server = createProjectServer(root, join(root, "web"), options);
    let project = server;
    const post = (path: string, body: unknown) =>
      project.app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const initial = await post("/api/stints", {
      workItem: "first",
      agent: "codex",
      conversational: true,
    });
    expect(initial.status).toBe(201);
    const started = (await initial.json()).stint;
    await expect
      .poll(
        async () =>
          (await (await project.app.request(`/api/stints/${started.id}`)).json()).stint.waiting,
        { timeout: 10000 },
      )
      .toBe(true);
    const approval = await post("/api/work-items/first/close-stage", {
      decisions: {},
      previewHashes: {},
      unresolvedConfirmed: false,
      scope: { kind: "round" },
    });
    expect(approval.status, await approval.clone().text()).toBe(200);
    const running = async () => {
      const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
      return activeStints(snapshot.workItems[0]);
    };
    await expect
      .poll(async () => (await running()).filter((stint) => stint.waiting))
      .toHaveLength(2);
    const firstIntent = await (
      await project.app.request("/api/work-items/first/next-start")
    ).json();
    expect(firstIntent.scope).toEqual({ kind: "round", tickets: [1, 2], round: 1 });
    const [first, second] = (await running()).sort((a, b) => (a.ticket ?? 0) - (b.ticket ?? 0));
    await project.stop();
    await writeFile(
      join(first.worktree.path, ".scratch/first/issues/01-first.md"),
      "# First\nStatus: resolved\nBlocked by: none\n",
    );
    server = createProjectServer(root, join(root, "web"), options);
    project = server;
    await expect
      .poll(async () => (await running()).filter((stint) => stint.waiting).map((stint) => stint.id))
      .toEqual([second.id]);
    const restored = await (await project.app.request("/api/work-items/first/next-start")).json();
    expect(restored.scope).toEqual(firstIntent.scope);
    await writeFile(
      join(second.worktree.path, ".scratch/first/issues/02-second.md"),
      "# Second\nStatus: resolved\nBlocked by: none\n",
    );
    expect(
      (await post(`/api/stints/${second.id}/replies`, { id: "continue", text: "Continue" })).status,
    ).toBe(202);
    await expect
      .poll(
        async () =>
          (await (await project.app.request("/api/project")).json()).workItems[0].sequence,
        { timeout: 10000 },
      )
      .toEqual({ state: "paused", reason: "round-done", round: 1 });
    const item = (await (await project.app.request("/api/project")).json()).workItems[0];
    expect(
      item.stints
        .filter((entry: { ticket: number | null }) => entry.ticket !== null)
        .map((entry: { ticket: number }) => entry.ticket)
        .sort(),
    ).toEqual([1, 2]);
    expect(item.tickets.find((entry: { number: number }) => entry.number === 3).resolved).toBe(
      false,
    );
  } finally {
    await server?.stop();
    await rm(root, { recursive: true, force: true });
    await rm(`${root}-worktrees`, { recursive: true, force: true });
    await rm(cache.root, { recursive: true, force: true });
  }
});

test.each(["all-ready", "deferred", "round", "ticket"])(
  "approving Tickets sequences %s tickets",
  async (scenario) => {
    const root = await mkdtemp(join(tmpdir(), "ticket-approval-"));
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
    let server: ReturnType<typeof createProjectServer> | undefined;
    try {
      git("init", "-q");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.invalid");
      const tickets = [
        ["01-first.md", "First", "none"],
        ["02-second.md", "Second", "01"],
        ["03-third.md", "Third", "none"],
      ];
      const files: Record<string, string> = {
        "web/index.html": "Test",
        ".scratch/first/workflow.yaml": "workflow: feature\nstage: tickets\n",
        ".scratch/first/spec.md": "# First\n",
        ".stintwork/workflows/feature.yaml":
          "id: feature\nname: Feature\ndefaultAgent: codex\nstages:\n  - { id: tickets, name: Tickets, column: tickets, skill: /tickets, gate: manual }\n  - { id: implement, name: Implement, column: implement, skill: /implement, gate: manual }\n  - { id: review, name: Review, column: review, skill: /review, gate: manual }\n",
      };
      for (const [path, title, blocked] of tickets)
        files[`.scratch/first/issues/${path}`] =
          `# ${title}\nStatus: ${scenario === "deferred" && path.startsWith("02") ? "deferred" : "ready-for-agent"}\nBlocked by: ${blocked}\n`;
      for (const [path, content] of Object.entries(files)) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), content);
      }
      git("add", ".");
      git("commit", "-qm", "fixture");
      let launches = 0;
      const agent = {
        ...fakeAgentProfiles.codex,
        launch: (...args: Parameters<ReturnType<typeof createFakeAgentLauncher>>) => {
          launches++;
          const ticket = tickets.find(([path]) =>
            args[0].prompt.startsWith(`/implement .scratch/first/issues/${path}`),
          );
          const work = ticket
            ? [
                {
                  type: "write" as const,
                  path: `.scratch/first/issues/${ticket[0]}`,
                  content: `# ${ticket[1]}\nStatus: resolved\nBlocked by: ${ticket[2]}\n`,
                },
              ]
            : [];
          return createFakeAgentLauncher(work, [
            {
              type: "message",
              text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nContinue",
            },
          ])(...args);
        },
      };
      server = createProjectServer(root, join(root, "web"), {
        agentRegistry: createAgentRegistry([agent]),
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
        agent: "codex",
        conversational: true,
      });
      expect(start.status).toBe(201);
      const initial = (await start.json()).stint;
      await expect
        .poll(
          async () =>
            (await (await project.app.request(`/api/stints/${initial.id}`)).json()).stint.waiting,
          { timeout: 10000 },
        )
        .toBe(true);
      const approval = await post("/api/work-items/first/close-stage", {
        decisions: {},
        previewHashes: {},
        unresolvedConfirmed: false,
        ...(scenario === "round"
          ? { scope: { kind: "round" } }
          : scenario === "ticket"
            ? { scope: { kind: "ticket", ticket: 1 } }
            : {}),
      });
      expect(approval.status, await approval.clone().text()).toBe(200);
      expect((await approval.json()).next).toMatchObject({ state: "starting", stage: "implement" });
      await expect
        .poll(
          async () => {
            const projectState = await (await project.app.request("/api/project")).json();
            const stints = projectState.workItems[0].stints.filter(
              (entry: { ticket: number | null }) => entry.ticket !== null,
            );
            return (
              stints.length ===
                (scenario === "deferred" || scenario === "round"
                  ? 2
                  : scenario === "ticket"
                    ? 1
                    : 3) &&
              stints.every(
                (entry: { status: string; ticketMerge?: { state: string } }) =>
                  entry.status === "finished" && entry.ticketMerge?.state === "verified",
              )
            );
          },
          { timeout: 30000 },
        )
        .toBe(true);
      if (scenario === "round" || scenario === "ticket") {
        await expect
          .poll(
            async () =>
              (await (await project.app.request("/api/project")).json()).workItems[0].sequence
                ?.reason,
            { timeout: 10000 },
          )
          .toBe(scenario === "round" ? "round-done" : "ticket-done");
        expect(launches).toBe(scenario === "round" ? 3 : 2);
        const paused = (await (await project.app.request("/api/project")).json()).workItems[0];
        expect(
          paused.stints
            .filter((entry: { ticket: number | null }) => entry.ticket !== null)
            .map((entry: { ticket: number }) => entry.ticket)
            .sort(),
        ).toEqual(scenario === "round" ? [1, 3] : [1]);
        const resumed = await post("/api/work-items/first/sequence/resume", {
          scope: { kind: "all" },
        });
        expect(resumed.status, await resumed.clone().text()).toBe(202);
        await expect
          .poll(
            async () =>
              (await (await project.app.request("/api/work-items/first/close-stage")).json())
                .canClose,
            { timeout: 30000 },
          )
          .toBe(true);
        expect(launches).toBe(4);
        return;
      }
      expect(
        (await (await project.app.request("/api/work-items/first/close-stage")).json()).canClose,
      ).toBe(scenario !== "deferred");
      const item = (await (await project.app.request("/api/project")).json()).workItems.find(
        (entry: { slug: string }) => entry.slug === "first",
      );
      const sequence = item.stints
        .filter((entry: { ticket: number | null }) => entry.ticket !== null)
        .sort((a: { startedAt: string }, b: { startedAt: string }) =>
          a.startedAt.localeCompare(b.startedAt),
        );
      expect(sequence.map((entry: { ticket: number }) => entry.ticket)).toEqual(
        scenario === "deferred" ? [1, 3] : [1, 3, 2],
      );
      expect(
        sequence.every(
          (entry: { status: string; checkpointCommit: string; handoff: unknown }) =>
            entry.status === "finished" && entry.checkpointCommit && entry.handoff,
        ),
      ).toBe(true);
      expect(item.stints.some((entry: { status: string }) => entry.status === "running")).toBe(
        false,
      );
      expect(
        item.tickets
          .filter((entry: { resolved: boolean }) => !entry.resolved)
          .map((entry: { number: number }) => entry.number),
      ).toEqual(scenario === "deferred" ? [2] : []);
      for (const entry of sequence) {
        const record = (await (await project.app.request(`/api/stints/${entry.id}`)).json()).stint;
        expect(record.brief.prompt).toContain(`issues/${tickets[entry.ticket - 1][0]}`);
        if (entry.ticket === 1 || entry.ticket === 3) {
          expect(record.brief.lastHandoff?.stint).toBe(initial.id);
          expect(record.brief.checkpointCommit).toBe(
            item.stints.find((stint: { id: string }) => stint.id === initial.id).checkpointCommit,
          );
        }
        if (entry.ticket === 2) {
          expect(record.brief.lastHandoff?.stint).toBe(sequence[0].id);
          expect(record.brief.checkpointCommit).toBe(sequence[0].checkpointCommit);
        }
        expect(record.cause).toEqual({
          stage: "tickets",
          commit: item.stages.tickets.approved.commit,
        });
        expect(
          execFileSync(
            "git",
            ["rev-list", "--count", `${record.baseCommit}..${record.checkpointCommit}`],
            { cwd: root, encoding: "utf8" },
          ).trim(),
        ).toBe("1");
        const log = (
          await readFile(join(root, `.stintwork/local/stints/${entry.id}.jsonl`), "utf8")
        )
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        expect(log.filter((line) => line.type === "ended")).toHaveLength(1);
      }
      expect(launches).toBe(scenario === "deferred" ? 3 : 4);
      if (scenario === "deferred") {
        const worktree = item.worktreePath;
        const noEligible = await post("/api/work-items/first/sequence/resume", {});
        expect(noEligible.status).toBe(409);
        expect(await noEligible.json()).toMatchObject({ reason: "no-eligible" });
        await writeFile(
          join(worktree, ".scratch/first/issues/02-second.md"),
          "# Second\nStatus: ready-for-agent\nBlocked by: 01\n",
        );
        git("-C", worktree, "commit", "-am", "Make ticket 02 ready");
        const results = await Promise.all([
          post("/api/work-items/first/sequence/resume", {}),
          post("/api/work-items/first/sequence/resume", {}),
        ]);
        expect(results.map((response) => response.status).sort()).toEqual([202, 409]);
        await expect
          .poll(
            async () =>
              (await (await project.app.request("/api/work-items/first/close-stage")).json())
                .canClose,
            { timeout: 30000 },
          )
          .toBe(true);
        expect(launches).toBe(4);
      }
    } finally {
      await server?.stop();
      await rm(root, { recursive: true, force: true });
      await rm(`${root}-worktrees`, { recursive: true, force: true });
    }
  },
);
