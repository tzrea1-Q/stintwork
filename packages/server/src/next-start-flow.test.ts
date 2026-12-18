// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createFakeAgentLauncher, fakeAgentProfiles } from "@stintwork/agents/testing";
import { createAgentRegistry, systemProcesses, type RegisteredAgent } from "@stintwork/agents";
import { expect, test, vi } from "vitest";
import { parseDocument } from "yaml";
import { createProjectServer } from "./index.js";
import { writeStartIntent } from "./next-start.js";

test.each([
  "start",
  "queued-switch",
  "reconcile-gate",
  "slow",
  "login",
  "old-blocked",
  "old-failed",
  "retry",
  "permission-no-stint",
  "recover-ready",
  "recover-starting",
  "recover-found",
  "recover-uncertain",
  "recover-stale",
  "recover-reopened",
  "no-skill",
  "tickets",
  "tickets-blocked",
  "tickets-login",
  "tickets-prepare",
] as const)("approval next start: %s", async (scenario) => {
  const ticketRetry = scenario === "tickets-login" || scenario === "tickets-prepare";
  const root = await mkdtemp(join(tmpdir(), "next-start-flow-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    for (const [path, content] of Object.entries({
      "web/index.html": "Test",
      ".scratch/first/workflow.yaml": "workflow: feature\nstage: clarify\n",
      ".scratch/first/spec.md": "# First",
    })) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }
    git("add", ".");
    git("commit", "-qm", "fixture");
    if (
      scenario === "no-skill" ||
      scenario === "tickets" ||
      scenario === "tickets-blocked" ||
      ticketRetry
    ) {
      await mkdir(join(root, ".stintwork/workflows"), { recursive: true });
      await writeFile(
        join(root, ".stintwork/workflows/feature.yaml"),
        `id: feature\nname: Feature\ndefaultAgent: codex\nstages:\n  - { id: clarify, name: Clarify, column: clarify, skill: /clarify, gate: manual }\n${scenario === "no-skill" ? "  - { id: ship, name: Ship, column: ship, skill: null, gate: merge }" : "  - { id: implement, name: Implement, column: implement, skill: /implement, gate: manual }\n  - { id: ship, name: Ship, column: ship, skill: null, gate: merge }"}\n`,
      );
      if (scenario === "tickets" || scenario === "tickets-blocked" || ticketRetry) {
        await mkdir(join(root, ".scratch/first/issues"), { recursive: true });
        await writeFile(
          join(root, ".scratch/first/issues/01-first.md"),
          `# 01 - First\n\nStatus: ${scenario === "tickets-blocked" ? "deferred" : "ready-for-agent"}\nBlocked by: none\n`,
        );
      }
      git("add", ".");
      git("commit", "-qm", "workflow");
    }
    let releaseStart = () => {};
    const slowStart = new Promise<void>((resolve) => {
      releaseStart = resolve;
    });
    let launches = 0;
    const launcher = createFakeAgentLauncher(
      [],
      [
        {
          type: "message",
          text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nSpec",
        },
      ],
      { settingsControls: true },
    );
    const agent: RegisteredAgent = {
      ...fakeAgentProfiles.codex,
      launch: (...args: Parameters<typeof launcher>) => {
        const handle = launcher(...args);
        if (++launches === 2 && scenario === "slow")
          return { ...handle, ready: Promise.resolve(handle.ready).then(() => slowStart) };
        return handle;
      },
    };
    server = createProjectServer(root, join(root, "web"), {
      agentRegistry: createAgentRegistry([agent]),
    });
    const project = server;
    const post = (path: string, body: unknown, signal?: AbortSignal) =>
      project.app.request(path, {
        method: "POST",
        ...(signal ? { signal } : {}),
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const initial = await post("/api/stints", {
      workItem: "first",
      agent: "codex",
      conversational: true,
      permissionLevel: "ask",
      model: scenario === "queued-switch" ? "model-a" : "model-b",
      reasoning_effort: "high",
      speed: "on",
    });
    expect(initial.status).toBe(201);
    const { stint } = await initial.json();
    await expect
      .poll(
        async () =>
          (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.waiting,
        { timeout: 10000 },
      )
      .toBe(true);
    if (scenario === "queued-switch") {
      expect(
        (await post(`/api/stints/${stint.id}/settings`, { setting: "model", value: "model-b" }))
          .status,
      ).toBe(202);
    }
    if (
      scenario === "login" ||
      ticketRetry ||
      scenario === "old-blocked" ||
      scenario === "old-failed" ||
      scenario === "retry" ||
      scenario === "permission-no-stint" ||
      scenario === "recover-ready" ||
      scenario === "recover-starting" ||
      scenario === "recover-uncertain" ||
      scenario === "recover-stale" ||
      scenario === "recover-reopened"
    )
      agent.availability = { available: false, canStart: true, kind: "login-required" };
    const prepared = vi.fn();
    if (scenario === "tickets-prepare") {
      agent.availability = { available: false, canStart: true, kind: "not-prepared" };
      agent.prepare = async (options) => {
        const selection = { source: "installed" as const, reason: "compatible" as const };
        await options.beforePrepare?.(
          { ...selection, agent: "codex", adapterVersion: "1.0.0", phase: "selected" },
          options.signal as AbortSignal,
        );
        prepared();
        return selection;
      };
    }
    const nextPreview = await (
      await project.app.request("/api/work-items/first/close-stage")
    ).json();
    if (scenario === "no-skill")
      expect(nextPreview.next).toEqual({
        stage: "ship",
        agent: null,
        willStart: false,
        reason: "no-skill",
      });
    else if (scenario === "tickets-blocked")
      expect(nextPreview.next).toEqual({
        stage: "implement",
        agent: null,
        willStart: false,
        reason: "blocked",
      });
    else if (scenario === "tickets" || ticketRetry)
      expect(nextPreview.next).toEqual({
        stage: "implement",
        agent: "codex",
        willStart: true,
        ticket: 1,
      });
    else expect(nextPreview.next).toEqual({ stage: "spec", agent: "codex", willStart: true });
    const snapshotBefore = await (await project.app.request("/api/project")).json();
    expect(
      snapshotBefore.workItems.find((entry: { slug: string }) => entry.slug === "first")
        .nextStageStart,
    ).toEqual(nextPreview.next);
    const body = { decisions: {}, previewHashes: {}, unresolvedConfirmed: false };
    const windowClosed = new AbortController();
    const close = Promise.all([
      post("/api/work-items/first/close-stage", body, windowClosed.signal),
      post("/api/work-items/first/close-stage", body),
    ]);
    const [first, second] = await Promise.race([
      close,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("approval waited for launch")), 5000),
      ),
    ]);
    expect(second.status).toBe(409);
    expect(first.status).toBe(200);
    const result = await first.json();
    if (scenario === "slow") {
      expect(result.next).toMatchObject({ state: "starting", stage: "spec" });
      expect((await post("/api/work-items/first/next-start/retry", {})).status).toBe(409);
      windowClosed.abort();
      releaseStart();
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/work-items/first/next-start")).json()).state,
          { timeout: 10000 },
        )
        .toBe("started");
      return;
    }
    if (scenario === "no-skill") {
      expect(result.next).toEqual({ state: "not-started", stage: "ship", reason: "no-skill" });
      expect(
        await (await project.app.request("/api/work-items/first/next-start")).json(),
      ).toBeNull();
      return;
    }
    if (ticketRetry) {
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/work-items/first/next-start")).json()).state,
          { timeout: 10000 },
        )
        .toBe("blocked");
      const oldIntent = await (
        await project.app.request("/api/work-items/first/next-start")
      ).json();
      expect(oldIntent).toMatchObject({
        ticket: 1,
        cause: { stage: "clarify" },
        lastFailure: {
          code: scenario === "tickets-prepare" ? "agent-not-prepared" : "login-required",
        },
      });
      vi.spyOn(systemProcesses, "read").mockReturnValue([]);
      const path = "/api/work-items/first/sequence/resume";
      let confirmation = {};
      if (scenario === "tickets-prepare") {
        const preview = await post(path, {});
        expect(preview.status).toBe(409);
        const { preparation } = await preview.json();
        expect(preparation).toMatchObject({ agent: "codex", source: "installed" });
        confirmation = { confirm: true, preparation };
        const expired = await project.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json", "x-stintwork-start": "old" },
          body: JSON.stringify(confirmation),
        });
        expect(await expired.json()).toEqual({ code: "intent-changed-or-owned" });
        expect(prepared).not.toHaveBeenCalled();
      } else agent.availability = { available: true };
      const retried = await post(path, confirmation);
      expect(retried.status, await retried.clone().text()).toBe(202);
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/work-items/first/next-start")).json()).state,
          { timeout: 10000 },
        )
        .toBe("started");
      expect(
        await (await project.app.request("/api/work-items/first/next-start")).json(),
      ).toMatchObject({
        startId: oldIntent.startId,
        ticket: 1,
        cause: { stage: "clarify", resume: true },
      });
      if (scenario === "tickets-prepare") expect(prepared).toHaveBeenCalledTimes(1);
      return;
    }
    if (scenario === "tickets-blocked") {
      expect(result.next).toEqual({ state: "not-started", stage: "implement", reason: "blocked" });
      expect(
        await (await project.app.request("/api/work-items/first/next-start")).json(),
      ).toBeNull();
      return;
    }
    if (scenario === "tickets") {
      expect(result.next).toMatchObject({ state: "starting", stage: "implement" });
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/work-items/first/next-start")).json()).state,
          { timeout: 10000 },
        )
        .toBe("started");
      expect(
        await (await project.app.request("/api/work-items/first/next-start")).json(),
      ).toMatchObject({ targetStage: "implement", ticket: 1 });
      return;
    }
    if (
      scenario === "login" ||
      scenario === "old-blocked" ||
      scenario === "old-failed" ||
      scenario === "retry" ||
      scenario === "permission-no-stint" ||
      scenario === "recover-ready" ||
      scenario === "recover-starting" ||
      scenario === "recover-uncertain" ||
      scenario === "recover-stale" ||
      scenario === "recover-reopened"
    ) {
      expect(result.next).toMatchObject({ state: "starting", stage: "spec" });
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/work-items/first/next-start")).json()).state,
          { timeout: 10000 },
        )
        .toBe("blocked");
      const intent = await (await project.app.request("/api/work-items/first/next-start")).json();
      expect(intent.lastFailure.code).toBe("login-required");
      const workflow = await readFile(
        join(stint.worktree.path, ".scratch/first/workflow.yaml"),
        "utf8",
      );
      expect(workflow).toContain("approved:");
      agent.availability = { available: true };
      if (
        [
          "recover-ready",
          "recover-starting",
          "recover-uncertain",
          "recover-stale",
          "recover-reopened",
        ].includes(scenario)
      ) {
        await server.stop();
        if (scenario === "recover-stale" || scenario === "recover-reopened") {
          const workflowPath = join(stint.worktree.path, ".scratch/first/workflow.yaml");
          const text = await readFile(workflowPath, "utf8");
          if (scenario === "recover-stale")
            await writeFile(workflowPath, text.replace("stage: spec", "stage: clarify"));
          else {
            const doc = parseDocument(text);
            doc.setIn(["stages", "clarify", "reopened"], {
              at: new Date(Date.now() + 60000).toISOString(),
            });
            await writeFile(workflowPath, doc.toString());
          }
        }
        writeStartIntent(root, {
          ...intent,
          state:
            scenario === "recover-ready" ||
            scenario === "recover-stale" ||
            scenario === "recover-reopened"
              ? "ready"
              : "starting",
        });
        vi.spyOn(systemProcesses, "read").mockReturnValue(
          scenario === "recover-uncertain"
            ? [{ pid: 1, group: 1, identity: "x", command: `stintwork-${intent.attempts[0].id}` }]
            : [],
        );
        server = createProjectServer(root, join(root, "web"), {
          agentRegistry: createAgentRegistry([agent]),
        });
        const restarted = server;
        if (scenario === "recover-ready") {
          await restarted.start();
          await expect
            .poll(
              async () =>
                JSON.parse(
                  await readFile(join(root, ".stintwork/local/next-start/first.json"), "utf8"),
                ).state,
              { timeout: 10000 },
            )
            .toBe("started");
          expect(
            (await readdir(join(root, ".stintwork/local/stints"))).filter((name) =>
              name.endsWith(".jsonl"),
            ),
          ).toHaveLength(2);
        }
        await restarted.app.request("/api/project");
        await expect
          .poll(
            async () =>
              (await (await restarted.app.request("/api/work-items/first/next-start")).json())
                .state,
            { timeout: 10000 },
          )
          .toBe(
            scenario === "recover-stale" || scenario === "recover-reopened"
              ? "failed"
              : scenario === "recover-uncertain"
                ? "uncertain"
                : "started",
          );
        if (
          scenario === "recover-stale" ||
          scenario === "recover-reopened" ||
          scenario === "recover-uncertain"
        ) {
          const recovered = await (
            await restarted.app.request("/api/work-items/first/next-start")
          ).json();
          expect(recovered.lastFailure.code).toBe(
            scenario === "recover-uncertain" ? "attempt-unverified" : "approval-stale",
          );
          if (scenario === "recover-uncertain") {
            const retry = () =>
              restarted.app.request("/api/work-items/first/next-start/retry", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: "{}",
              });
            expect((await retry()).status).toBe(409);
            vi.mocked(systemProcesses.read).mockReturnValue([]);
            expect((await retry()).status).toBe(202);
            await expect
              .poll(
                async () =>
                  (await (await restarted.app.request("/api/work-items/first/next-start")).json())
                    .state,
                { timeout: 10000 },
              )
              .toBe("started");
          }
          if (scenario === "recover-stale" || scenario === "recover-reopened") {
            const staleRetry = await restarted.app.request(
              "/api/work-items/first/next-start/retry",
              { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
            );
            expect(staleRetry.status).toBe(409);
            expect((await staleRetry.json()).code).toBe("approval-stale");
          }
          return;
        }
        expect(
          (await readdir(join(root, ".stintwork/local/stints"))).filter((name) =>
            name.endsWith(".jsonl"),
          ),
        ).toHaveLength(2);
        return;
      }
      if (scenario === "retry" || scenario === "permission-no-stint") {
        if (scenario === "permission-no-stint") {
          expect(
            (
              await post("/api/work-items/first/permission-level", {
                permissionLevel: "autonomous",
              })
            ).status,
          ).toBe(200);
          expect(
            (await (await project.app.request("/api/project")).json()).workItems.find(
              (item: { slug: string }) => item.slug === "first",
            ).permissionLevel,
          ).toBe("autonomous");
        }
        vi.spyOn(systemProcesses, "read").mockReturnValue([]);
        const retries = await Promise.all([
          post("/api/work-items/first/next-start/retry", {}),
          post("/api/work-items/first/next-start/retry", {}),
        ]);
        expect(retries.map((response) => response.status).sort()).toEqual([202, 409]);
        await expect
          .poll(
            async () =>
              (await (await project.app.request("/api/work-items/first/next-start")).json()).state,
            { timeout: 10000 },
          )
          .toBe("started");
        expect(
          (await (await project.app.request("/api/work-items/first/next-start")).json()).attempts,
        ).toHaveLength(2);
        if (scenario === "permission-no-stint") {
          const next = await (await project.app.request("/api/work-items/first/next-start")).json();
          expect(next.settings.permissionLevel).toBe("autonomous");
          expect(
            (await (await project.app.request(`/api/stints/${next.stintId}`)).json()).stint.brief
              .permissionLevel,
          ).toBe("autonomous");
        }
        return;
      }
      const manual = await post("/api/stints", {
        workItem: "first",
        agent: "codex",
        conversational: true,
      });
      expect(manual.status).toBe(201);
      const manualStint = (await manual.json()).stint;
      expect(
        await (await project.app.request("/api/work-items/first/next-start")).json(),
      ).toMatchObject({ state: "superseded", stintId: manualStint.id });
      expect((await post("/api/work-items/first/next-start/retry", {})).status).toBe(409);
      if (scenario === "old-blocked" || scenario === "old-failed")
        writeStartIntent(root, {
          ...intent,
          state: scenario === "old-blocked" ? "blocked" : "failed",
        });
      await expect
        .poll(
          async () =>
            (await (await project.app.request(`/api/stints/${manualStint.id}`)).json()).stint
              .waiting,
          { timeout: 10000 },
        )
        .toBe(true);
      const specPreview = await (
        await project.app.request("/api/work-items/first/close-stage")
      ).json();
      expect(specPreview.stage).toBe("spec");
      const advance = await post("/api/work-items/first/close-stage", body);
      expect(advance.status).toBe(200);
      expect((await advance.json()).next).toMatchObject({ state: "starting", stage: "tickets" });
      await expect
        .poll(
          async () =>
            (await (await project.app.request("/api/work-items/first/next-start")).json()).state,
          { timeout: 10000 },
        )
        .toBe("started");
      expect(
        await (await project.app.request("/api/work-items/first/next-start")).json(),
      ).toMatchObject({ cause: { stage: "spec" }, targetStage: "tickets" });
      return;
    }
    expect(result.next).toMatchObject({
      state: "starting",
      stage: "spec",
      agent: "codex",
    });
    await expect
      .poll(
        async () =>
          (await (await project.app.request("/api/work-items/first/next-start")).json()).state,
        { timeout: 10000 },
      )
      .toBe("started");
    const duplicate = await post("/api/work-items/first/close-stage", body);
    expect(duplicate.status).toBe(200);
    expect((await duplicate.json()).next).toMatchObject({
      state: "started",
      stage: "spec",
      agent: "codex",
    });
    const intent = await (await project.app.request("/api/work-items/first/next-start")).json();
    expect(intent).toMatchObject({
      state: "started",
      stintId: expect.any(String),
      settings: {
        permissionLevel: "ask",
        model: "model-b",
        reasoning_effort: "high",
        speed: "on",
      },
      cause: { stage: "clarify", commit: expect.any(String) },
    });
    if (scenario === "queued-switch") {
      await expect
        .poll(
          async () =>
            (
              await (await project.app.request(`/api/stints/${intent.stintId}`)).json()
            ).stint.events.some(
              (event: { kind?: string; update?: { setting?: string; value?: string } }) =>
                event.kind === "settings_applied" &&
                event.update?.setting === "model" &&
                event.update.value === "model-b",
            ),
          { timeout: 10000 },
        )
        .toBe(true);
    }
    if (scenario === "recover-found") {
      await server.stop();
      const { stintId: _stintId, ...unbound } = intent;
      writeStartIntent(root, { ...unbound, state: "starting" });
      server = createProjectServer(root, join(root, "web"), {
        agentRegistry: createAgentRegistry([agent]),
      });
      await server.app.request("/api/project");
      expect(
        await (await server.app.request("/api/work-items/first/next-start")).json(),
      ).toMatchObject({ state: "started", stintId: intent.stintId });
      expect(
        (await readdir(join(root, ".stintwork/local/stints"))).filter((name) =>
          name.endsWith(".jsonl"),
        ),
      ).toHaveLength(2);
      return;
    }
    if (scenario === "reconcile-gate") {
      const { stintId: _id, ...unbound } = intent;
      writeStartIntent(root, { ...unbound, state: "uncertain", lastFailure: { code: "unknown" } });
      await expect
        .poll(
          async () =>
            (await (await project.app.request(`/api/stints/${intent.stintId}`)).json()).stint
              .waiting,
          { timeout: 10000 },
        )
        .toBe(true);
      await project.app.request("/api/work-items/first/close-stage");
      const advance = await post("/api/work-items/first/close-stage", body);
      expect(advance.status).toBe(200);
      expect((await advance.json()).next).toMatchObject({ state: "starting", stage: "tickets" });
      return;
    }
    const workflow = await readFile(
      join(stint.worktree.path, ".scratch/first/workflow.yaml"),
      "utf8",
    );
    expect(workflow).toContain(`commit: ${intent.cause.commit}`);
    const snapshot = await (await project.app.request("/api/project")).json();
    expect(
      snapshot.workItems.find((item: { slug: string }) => item.slug === "first").nextStart,
    ).toEqual(intent);
    const log = await readFile(
      join(root, ".stintwork/local/stints", `${intent.stintId}.jsonl`),
      "utf8",
    );
    expect(JSON.parse(log.split("\n")[0]).stint.cause).toEqual(intent.cause);
    expect(
      (await readdir(join(root, ".stintwork/local/stints"))).filter((name) =>
        name.endsWith(".jsonl"),
      ),
    ).toHaveLength(2);
  } finally {
    vi.restoreAllMocks();
    await server?.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test("an existing work item without an intent stays inert on server startup", async () => {
  const root = await mkdtemp(join(tmpdir(), "no-next-intent-"));
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    await mkdir(join(root, "web"));
    await writeFile(join(root, "web/index.html"), "Test");
    await mkdir(join(root, ".scratch/first"), { recursive: true });
    await writeFile(join(root, ".scratch/first/workflow.yaml"), "workflow: feature\nstage: spec\n");
    await writeFile(join(root, ".scratch/first/spec.md"), "# First\n");
    git("add", ".");
    git("commit", "-qm", "fixture");
    const launch = vi.fn(createFakeAgentLauncher([]));
    server = createProjectServer(root, join(root, "web"), { launchAgent: launch });
    await server.app.request("/api/project");
    expect(launch).not.toHaveBeenCalled();
    expect(await (await server.app.request("/api/work-items/first/next-start")).json()).toBeNull();
    const project = server;
    const choose = (permissionLevel: string) =>
      project.app.request("/api/work-items/first/permission-level", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ permissionLevel }),
      });
    expect((await choose("invalid")).status).toBe(400);
    expect((await choose("ask")).status).toBe(200);
    expect(
      (await (await server.app.request("/api/project")).json()).workItems.find(
        (item: { slug: string }) => item.slug === "first",
      ).permissionLevel,
    ).toBe("ask");
  } finally {
    await server?.stop();
    await rm(root, { recursive: true, force: true });
  }
});
