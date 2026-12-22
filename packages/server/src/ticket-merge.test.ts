// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createFakeAgentLauncher, type FakeAgentStep } from "@stintwork/agents/testing";
import type { ProjectSnapshot, Stint } from "@stintwork/core";
import * as git from "@stintwork/git";
import { expect, test, vi } from "vitest";
import { createProjectServer } from "./index.js";

const issue = ".scratch/first/issues/01-first.md";
const ready = "# First\nStatus: ready-for-agent\nBlocked by: none\n";
const resolved = ready.replace("ready-for-agent", "resolved");
const run = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();

const ticketMergeScenarios = [
  "clean",
  "conflict",
  "conflict-one",
  "conflict-retry",
  "conflict-dirty",
  "conflict-abandon",
  "conflict-committed-failure",
  "dirty",
  "conflict-markers",
  "conflict-handoff",
  "unresolved",
  "missing-tip",
] as const;
test.each(ticketMergeScenarios)(
  "only a verified ticket merge releases work (%s)",
  async (scenario) => {
    const parent = await mkdtemp(join(tmpdir(), "ticket-merge-"));
    const root = join(parent, "project");
    let server: ReturnType<typeof createProjectServer> | undefined;
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const merge = git.mergeTicket;
    const spy = vi.spyOn(git, "mergeTicket").mockImplementation(async (...args) => {
      await hold;
      return merge(...args);
    });
    try {
      run(parent, "init", "-q", "-b", "main", root);
      run(root, "config", "user.name", "Test");
      run(root, "config", "user.email", "test@example.invalid");
      for (const [path, content] of Object.entries({
        "web/index.html": "Test",
        ".scratch/first/workflow.yaml":
          "workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n",
        ".scratch/first/spec.md": "# First",
        [issue]: ready,
        ".scratch/first/issues/02-next.md": "# Next\nStatus: ready-for-agent\nBlocked by: 01\n",
        "shared.txt": "base\n",
      })) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), content);
      }
      run(root, "add", ".");
      run(root, "commit", "-qm", "Fixture");
      const main = run(root, "rev-parse", "HEAD");
      const item = await git.ensureWorktree(root, "first");
      await writeFile(join(item.path, "latest.txt"), "ready");
      run(item.path, "add", ".");
      run(item.path, "commit", "-qm", "Latest work item change");
      const base = run(item.path, "rev-parse", "HEAD");
      const launches: string[] = [];
      const plan = (status: string): FakeAgentStep => ({
        type: "update",
        update: {
          sessionUpdate: "plan",
          entries: [{ content: "Check implementation", priority: "high", status }],
        },
      });
      const launch = createFakeAgentLauncher(
        [
          { type: "expect-file", path: "latest.txt", includes: "ready" },
          { type: "write", path: "shared.txt", content: "agent\n" },
          { type: "commit", message: "Agent implementation" },
          ...(scenario === "clean"
            ? [{ type: "write" as const, path: issue, content: resolved }, plan("in_progress")]
            : []),
        ],
        [],
        {
          settingsControls: true,
          afterTurnRequests: [
            [plan("completed"), { type: "write", path: issue, content: resolved }],
            [
              {
                type: "message",
                text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nReview",
              },
            ],
          ],
        },
      );
      server = createProjectServer(root, join(root, "web"), {
        launchAgent: (options) => {
          launches.push(options.cwd);
          if (options.cwd === item.path) {
            const steps: FakeAgentStep[] = [
              { type: "expect-setting", setting: "model", value: "model-b" },
            ];
            if (scenario === "conflict-retry" && launches.length > 2)
              steps.push({ type: "expect-file", path: "shared.txt", includes: "partial" });
            if (scenario !== "conflict-markers")
              steps.push({
                type: "write",
                path: "shared.txt",
                content: launches.length === 2 ? "partial\n" : "combined\n",
              });
            if (scenario === "conflict-committed-failure")
              steps.push({ type: "commit", message: "Agent merged before failure" });
            if (scenario === "conflict-abandon") steps.push({ type: "hang" });
            else if (scenario === "conflict-dirty")
              steps.push({ type: "write", path: "keep.txt", content: "unrelated" });
            else if (
              scenario !== "conflict-markers" &&
              scenario !== "conflict-handoff" &&
              launches.length === 2
            )
              steps.push({ type: "error", message: "Resolution failed" });
            return createFakeAgentLauncher(
              steps,
              [
                {
                  type: "message",
                  text: `## Where I stopped\nResolved\n## Unresolved\n${scenario === "conflict-handoff" ? "Which version?" : "None"}\n## Suggested next\nContinue`,
                },
              ],
              { settingsControls: true },
            )(options);
          }
          if (launches.length > 1) return createFakeAgentLauncher([])(options);
          return launch(options);
        },
      });
      const { app } = server;
      const post = (path: string, body: unknown) =>
        app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const snapshot = async () =>
        ((await (await app.request("/api/project")).json()) as ProjectSnapshot).workItems[0];
      const resume = "/api/work-items/first/sequence/resume";
      const scope =
        scenario === "clean" || scenario === "conflict-one"
          ? { kind: "ticket", ticket: 1 }
          : { kind: "all" };
      expect((await post(resume, { scope })).status).toBe(202);
      await expect.poll(async () => (await snapshot()).activeStint?.waiting).toBe(true);
      const active = (await snapshot()).activeStint as Stint;
      const { worktree, brief, id } = active;
      if (scenario.startsWith("conflict")) {
        for (const [setting, value] of [
          ["model", "model-b"],
          ["permissionLevel", "ask"],
        ])
          expect((await post(`/api/stints/${id}/settings`, { setting, value })).status).toBe(202);
      }
      // A resolved file with an unfinished plan must wait just like an unresolved ticket.
      expect(await readFile(join(worktree.path, issue), "utf8")).toBe(
        scenario === "clean" ? resolved : ready,
      );
      expect(spy).not.toHaveBeenCalled();
      expect(worktree.path).not.toBe(item.path);
      expect(worktree.branch).not.toBe(item.branch);
      expect(run(worktree.path, "branch", "--show-current")).toBe(worktree.branch);
      expect(active.baseCommit).toBe(base);
      expect(brief.prompt).toContain(issue);
      expect(brief.prompt).toContain(worktree.branch);
      expect(brief.prompt).toContain(worktree.path);
      expect(brief.prompt).toContain("Tickets handoff and checkpoint unavailable");
      const agentCommit = run(worktree.path, "rev-parse", "HEAD");
      expect(run(worktree.path, "log", "-1", "--format=%s")).toBe("Agent implementation");
      await writeFile(
        join(item.path, "shared.txt"),
        scenario.startsWith("conflict") ? "developer\n" : "base\n",
      );
      await writeFile(join(item.path, "other.txt"), "independent work");
      run(item.path, "add", ".");
      run(item.path, "commit", "-qm", "Concurrent work item commit");
      const before = run(item.path, "rev-parse", "HEAD");
      expect((await post(`/api/stints/${id}/replies`, { id: "done", text: "Finish" })).status).toBe(
        202,
      );
      await expect.poll(() => spy.mock.calls.length).toBe(1);
      const pending = await snapshot();
      expect(pending.activeStint).toBeNull();
      expect(pending.sequence).toEqual({ state: "paused", reason: "awaiting-merge", ticket: 1 });
      const tip = run(worktree.path, "rev-parse", "HEAD");
      expect(pending.stints[0]).toMatchObject({
        id,
        status: "finished",
        checkpointCommit: tip,
        ticketMerge: { state: "pending" },
      });
      expect(run(worktree.path, "rev-parse", "HEAD^")).toBe(agentCommit);
      expect(run(item.path, "rev-parse", "HEAD")).toBe(before);
      expect(await readFile(join(worktree.path, issue), "utf8")).toBe(resolved);
      expect(await readFile(join(item.path, issue), "utf8")).toBe(ready);
      // Even a matching edit on the work item side cannot substitute for the merge.
      await writeFile(join(item.path, issue), resolved);
      if (scenario === "clean") {
        expect((await post("/api/work-items/first/gates/implement/approve", {})).status).toBe(409);
        expect(
          (
            await post("/api/work-items/first/close-stage", {
              decisions: {},
              previewHashes: {},
              unresolvedConfirmed: false,
            })
          ).status,
        ).toBe(409);
      }
      expect((await post(resume, { scope: { kind: "all" } })).status).toBe(409);
      const startNext = () =>
        post("/api/stints", { workItem: "first", ticket: 2, agent: "codex", conversational: true });
      expect((await startNext()).status).toBe(409);
      await writeFile(join(item.path, issue), ready);
      if (scenario === "unresolved" || scenario === "missing-tip") {
        // A successful Git exit alone is insufficient. Simulate changes before verification.
        const script =
          scenario === "unresolved"
            ? `git show ${base}:${issue} > ${issue}\ngit commit -qam reopen`
            : `replacement=$(git commit-tree HEAD^{tree} -p ${before} -m unrelated)\ngit update-ref HEAD "$replacement"`;
        await writeFile(join(root, ".git/hooks/post-merge"), `#!/bin/sh\n${script}\n`, {
          mode: 0o755,
        });
      }
      if (scenario === "dirty") await writeFile(join(item.path, "save.txt"), "keep");
      release();
      await expect
        .poll(async () => (await snapshot()).stints.find((s) => s.id === id)?.ticketMerge?.state)
        .toBe(scenario === "clean" ? "verified" : "blocked");
      const result = await snapshot();
      const history = (await (await app.request(`/api/stints/${id}`)).json()).stint as Stint;
      expect(history.handoff?.stoppedAt).toBe("Done");
      expect(history.ticketMerge?.state).toBe(
        result.stints.find((s) => s.id === id)?.ticketMerge?.state,
      );
      const log = (await readFile(join(root, `.stintwork/local/stints/${id}.jsonl`), "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      expect(log.filter((entry) => entry.type === "ended")).toHaveLength(1);
      if (!scenario.startsWith("conflict"))
        expect(log.filter((entry) => entry.type === "ticket_merge")).toHaveLength(1);
      expect(log.filter((entry) => entry.type === "ticket_merge")[0].result.state).toBe(
        history.ticketMerge?.state,
      );
      expect(history.checkpointCommit).toBe(tip);
      if (scenario === "clean") {
        expect(history.ticketMerge).not.toHaveProperty("retained");
        expect(result.sequence).toEqual({ state: "paused", reason: "ticket-done", ticket: 1 });
        expect(run(item.path, "rev-parse", "HEAD^1")).toBe(before);
        expect(run(item.path, "rev-parse", "HEAD^2")).toBe(tip);
        run(item.path, "merge-base", "--is-ancestor", agentCommit, "HEAD");
        expect(result.tickets[0].resolved).toBe(true);
        expect(result.tickets[1].blocked).toBe(false);
        await expect
          .poll(async () =>
            (await readFile(join(root, `.stintwork/local/stints/${id}.jsonl`), "utf8")).includes(
              "sequence_selection_evaluated",
            ),
          )
          .toBe(true);
        expect(launches).toEqual([worktree.path]);
        // A later rewrite can retain the resolved file while dropping the ticket tip.
        const rewritten = run(
          item.path,
          "commit-tree",
          "HEAD^{tree}",
          "-p",
          before,
          "-m",
          "Rewrite",
        );
        run(item.path, "update-ref", "HEAD", rewritten);
        expect(await readFile(join(item.path, issue), "utf8")).toBe(resolved);
        const refused = await startNext();
        expect(refused.ok).toBe(false);
        expect(await refused.json()).toMatchObject({
          reasonMessage: { code: "brief.ticketNotReady" },
        });
      } else {
        expect(result.sequence).toMatchObject({
          state: "paused",
          reason: "merge-blocked",
          ticket: 1,
          branch: worktree.branch,
          target: item.branch,
        });
        expect((await startNext()).status).toBe(409);
        expect((await post(resume, { scope: { kind: "all" } })).status).toBe(409);
        if (scenario === "dirty") {
          expect(result.sequence).toMatchObject({
            verification: { stintId: id, problem: "dirty", before, tip },
          });
          const verify = async () =>
            (await post(`/api/stints/${id}/ticket-merge/verify`, {})).json();
          expect(await verify()).toEqual({ verified: false });
          run(item.path, "add", ".");
          run(item.path, "commit", "-qm", "Save work");
          expect(await verify()).toEqual({ verified: false });
          run(item.path, "merge", "--no-edit", tip);
          expect(await verify()).toEqual({ verified: true });
          await expect.poll(async () => (await snapshot()).activeStint?.ticket).toBe(2);
          expect(run(item.path, "show", "HEAD:save.txt")).toBe("keep");
          return;
        }
        if (scenario === "conflict-committed-failure") {
          const paused = {
            reason: "merge-blocked",
            conflict: { problem: "confirmation", resolution: { state: "failed" } },
          };
          await expect.poll(async () => (await snapshot()).sequence).toMatchObject(paused);
          const head = run(item.path, "rev-parse", "HEAD");
          expect(run(item.path, "show", "-s", "--format=%P", "HEAD")).toBe(`${before} ${tip}`);
          await server.stop();
          server = createProjectServer(root, join(root, "web"), {
            launchAgent: createFakeAgentLauncher([]),
          });
          const restarted = server;
          const current = async () =>
            ((await (await restarted.app.request("/api/project")).json()) as ProjectSnapshot)
              .workItems[0];
          await expect.poll(async () => (await current()).sequence).toMatchObject(paused);
          const response = await restarted.app.request(`/api/stints/${id}/ticket-merge/verify`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
          });
          expect(await response.json()).toEqual({ verified: true });
          await expect.poll(async () => (await current()).activeStint?.ticket).toBe(2);
          expect(run(item.path, "rev-parse", "HEAD")).toBe(head);
          return;
        }
        if (scenario.startsWith("conflict")) {
          expect(result.conflictMerge).toBeUndefined();
          expect(result.sequence).toMatchObject({ paths: ["shared.txt"] });
          expect(run(item.path, "rev-parse", "HEAD")).toBe(before);
          expect(run(item.path, "rev-parse", "MERGE_HEAD")).toBe(tip);
          if (scenario === "conflict-abandon") {
            await expect
              .poll(async () =>
                (await snapshot()).activeStint?.events.some(
                  (e) => e.type === "other" && e.kind === "config_option_update",
                ),
              )
              .toBe(true);
            await expect
              .poll(() => readFile(join(item.path, "shared.txt"), "utf8"))
              .toBe("partial\n");
            expect(
              (await post(`/api/stints/${(await snapshot()).activeStint?.id}/stop`, {})).status,
            ).toBe(202);
          }
          const state =
            scenario === "conflict-abandon"
              ? "abandoned"
              : scenario === "conflict-dirty"
                ? "unverified"
                : "failed";
          await expect
            .poll(async () => (await snapshot()).sequence)
            .toMatchObject({ reason: "merge-blocked", conflict: { resolution: { state } } });
          const child = (await snapshot()).stints[0];
          expect(child).toMatchObject({
            stage: "implement",
            ticket: 1,
            worktree: item,
            cause: { commit: before, ticketResolution: { stintId: id, tip } },
          });
          const resolver = (await (await app.request(`/api/stints/${child.id}`)).json())
            .stint as Stint;
          expect(resolver.brief).toMatchObject({
            permissionLevel: "ask",
            skill: null,
            lastHandoff: null,
            changedPaths: ["shared.txt"],
          });
          for (const value of [tip, before, item.path, worktree.branch, item.branch])
            expect(resolver.brief.prompt).toContain(value);
          expect(resolver.brief.prompt).not.toContain("/implement");
          for (let i = 0; i < 2; i++)
            expect(await (await post(`/api/stints/${id}/ticket-merge/verify`, {})).json()).toEqual({
              verified: false,
            });
          expect(launches).toEqual([worktree.path, item.path]);
          if (scenario === "conflict-dirty") {
            expect((await snapshot()).sequence).toMatchObject({ conflict: { problem: "dirty" } });
            expect(run(item.path, "status", "--porcelain")).toBe("?? keep.txt");
            expect(run(item.path, "show", "-s", "--format=%P", "HEAD")).toBe(`${before} ${tip}`);
            return;
          }
          expect(child.checkpointCommit).toBeNull();
          expect(run(item.path, "rev-parse", "MERGE_HEAD")).toBe(tip);
          if (scenario === "conflict-markers") {
            expect(child.error).toContain("shared.txt");
            expect(await readFile(join(item.path, "shared.txt"), "utf8")).toContain("<<<<<<<");
            return;
          }
          expect(await readFile(join(item.path, "shared.txt"), "utf8")).toBe("partial\n");
          if (scenario === "conflict-handoff") {
            expect((await snapshot()).sequence).toMatchObject({
              conflict: { resolution: { state: "failed", error: "Which version?" } },
            });
            return;
          }
          if (scenario === "conflict-retry") {
            const retry = () =>
              post(`/api/stints/${id}/ticket-merge/retry`, { resolutionId: child.id });
            expect((await Promise.all([retry(), retry()])).map((r) => r.status).sort()).toEqual([
              202, 409,
            ]);
            await expect.poll(async () => (await snapshot()).activeStint?.ticket).toBe(2);
            expect(run(item.path, "show", "-s", "--format=%P", "HEAD")).toBe(`${before} ${tip}`);
            expect(run(item.path, "show", "HEAD:shared.txt")).toBe("combined");
            expect(launches.filter((path) => path === item.path)).toHaveLength(2);
            return;
          }
          await writeFile(join(item.path, "shared.txt"), "manual\n");
          run(item.path, "commit", "-qam", "Resolve conflict");
          const verify = () => post(`/api/stints/${id}/ticket-merge/verify`, {});
          const responses = await Promise.all([verify(), verify()]);
          for (const response of responses)
            expect(await response.json()).toEqual({ verified: true });
          if (scenario === "conflict-one")
            expect((await snapshot()).sequence).toEqual({
              state: "paused",
              reason: "ticket-done",
              ticket: 1,
            });
          else {
            await expect.poll(async () => (await snapshot()).activeStint?.ticket).toBe(2);
            await expect.poll(() => launches).toHaveLength(3);
            expect((await snapshot()).activeStint?.baseCommit).toBe(
              run(item.path, "rev-parse", "HEAD"),
            );
          }
          const entries = (
            await readFile(join(root, `.stintwork/local/stints/${id}.jsonl`), "utf8")
          )
            .trim()
            .split("\n")
            .map((line) => JSON.parse(line));
          expect(
            entries
              .filter((e) => e.type === "ticket_merge")
              .map((e) => e.result.conflict?.resolution?.state ?? e.result.state),
          ).toEqual(["waiting", "running", state, "verified"]);
          expect(run(item.path, "show", "-s", "--format=%P", "HEAD")).toBe(`${before} ${tip}`);
        } else if (scenario === "unresolved") {
          run(item.path, "merge-base", "--is-ancestor", tip, "HEAD");
          expect(result.tickets[0].resolved).toBe(false);
        } else {
          expect(() => run(item.path, "merge-base", "--is-ancestor", tip, "HEAD")).toThrow();
          expect(await readFile(join(item.path, issue), "utf8")).toBe(resolved);
        }
      }
      if (scenario === "unresolved" || scenario === "missing-tip") {
        expect(run(worktree.path, "rev-parse", "HEAD")).toBe(tip);
      } else {
        await expect(lstat(worktree.path)).rejects.toMatchObject({ code: "ENOENT" });
        expect(run(root, "branch", "--list", worktree.branch)).toBe("");
      }
      if (!scenario.startsWith("conflict")) expect(launches).toEqual([worktree.path]);
      expect(run(root, "rev-parse", "HEAD")).toBe(main);
      expect(run(root, "status", "--porcelain")).toBe("");
      expect(await readFile(join(root, issue), "utf8")).toBe(ready);
    } finally {
      release();
      await server?.stop();
      spy.mockRestore();
      await rm(parent, { recursive: true, force: true });
    }
  },
);
