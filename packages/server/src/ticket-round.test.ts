// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { systemProcesses } from "@stintwork/agents";
import { createFakeAgentLauncher, type FakeAgentStep } from "@stintwork/agents/testing";
import {
  activeStints,
  builtInWorkflows,
  pendingStintPermissions,
  pendingStintQuestions,
  type ProjectSnapshot,
  type Stint,
  type StintLiveMessage,
} from "@stintwork/core";
import * as git from "@stintwork/git";
import { expect, test, vi } from "vitest";
import { WebSocket } from "ws";
import { createProjectServer } from "./index.js";
import { readImplementGate } from "./implement-gate.js";
import { ticketMergeQueue } from "./ticket-merge.js";
import * as history from "./stint-history.js";

test("completion ties use ticket number, independently of other work items", async () => {
  const enqueue = ticketMergeQueue();
  const order: number[] = [];
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const submit = (ticket: number, endedAt: string) =>
    enqueue("first", {
      ticket,
      endedAt,
      merge: async () => {
        order.push(ticket);
        if (ticket === 4) await hold;
      },
    });
  const work = [
    submit(4, "2026-01-01"),
    submit(3, "2026-01-02"),
    submit(1, "2026-01-03"),
    submit(2, "2026-01-02"),
  ];
  await enqueue("other", {
    ticket: 1,
    endedAt: "2026-01-02",
    merge: async () => {
      order.push(10);
    },
  });
  expect(order).toEqual([4, 10]);
  release();
  await Promise.all(work);
  expect(order).toEqual([4, 10, 2, 3, 1]);
});

const command = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
function required<T>(value: T | undefined | null): T {
  if (value == null) throw new Error("Missing ticket evidence");
  return value;
}

// Keep the fixture's commit IDs and timings available after its repository is removed.
function recordRound(scenario: string, item: ProjectSnapshot["workItems"][number]) {
  if (!process.env.STINTWORK_WALKTHROUGH) return;
  const stints = item.stints.map((s) => ({
    ticket: s.ticket,
    id: s.id,
    resolverFor: s.cause?.ticketResolution?.stintId,
    start: s.startedAt,
    end: s.endedAt,
    status: s.status,
    checkpoint: s.checkpointCommit,
    merge: s.ticketMerge,
  }));
  console.log("Ticket round", JSON.stringify({ scenario, scope: item.nextStart?.scope, stints }));
}

const members = [1, 2, 3, 4, 5, 6];
const issue = (slug: string, n: number) =>
  `.scratch/${slug}/issues/${String(n).padStart(2, "0")}-work.md`;
const content = (n: number, status: string) =>
  `# Work ${n}\nStatus: ${status}\nBlocked by: ${n === 7 ? "01" : "none"}\n`;
const handoff: FakeAgentStep = {
  type: "message",
  text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nReview",
};

test.each(["six independent", "clean", "conflict", "automatic"])(
  "five places refill before merging and keep completion order (%s)",
  async (scenario) => {
    const parent = await mkdtemp(join(tmpdir(), "ticket-round-"));
    const root = join(parent, "project");
    // Keep a further eligible member in reserve when the first merge conflicts.
    const all = scenario === "six independent";
    const clean = all || scenario === "clean";
    const authorized = clean ? members : [...members, 8, 9, 10];
    const scope = all ? { kind: "all" } : { kind: "round", tickets: authorized };
    let server: ReturnType<typeof createProjectServer> | undefined;
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    let releasePeers!: () => void;
    const holdPeers = new Promise<void>((resolve) => {
      releasePeers = resolve;
    });
    const merge = git.mergeTicket;
    const spy = vi.spyOn(git, "mergeTicket").mockImplementation(async (...args) => {
      if (!clean && !args[1].branch.includes("/01-")) await holdPeers;
      await hold;
      return merge(...args);
    });
    try {
      command(parent, "init", "-q", "-b", "main", root);
      command(root, "config", "user.name", "Test");
      command(root, "config", "user.email", "test@example.invalid");
      async function write(path: string, text: string) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
      }
      await write("web/index.html", "Test");
      await write(".stintwork/config", "permissionLevel: ask\n");
      await write("shared.txt", "base\n");
      for (const slug of ["first", "other"]) {
        await write(`.scratch/${slug}/spec.md`, "# Item");
        await write(
          `.scratch/${slug}/workflow.yaml`,
          "workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n",
        );
        for (const n of all ? members : [...authorized, 7])
          await write(issue(slug, n), content(n, "ready-for-agent"));
      }
      command(root, "add", ".");
      command(root, "commit", "-qm", "Fixture");
      const main = command(root, "rev-parse", "HEAD");
      const tree = await git.ensureWorktree(root, "first");
      const launched: number[] = [];
      let resolutions = 0;
      server = createProjectServer(root, join(root, "web"), {
        launchAgent: (options) => {
          if (options.cwd === tree.path) {
            resolutions++;
            return createFakeAgentLauncher(
              scenario === "automatic"
                ? [
                    { type: "question", mode: "form", expected: { action: "decline" } },
                    { type: "write", path: "shared.txt", content: "combined\n" },
                  ]
                : [{ type: "error", message: "Needs manual resolution" }],
              [handoff],
            )(options);
          }
          const n = Number(options.prompt.match(/first\/issues\/(\d+)-/)?.[1]);
          if (!n) return createFakeAgentLauncher([])(options);
          launched.push(n);
          if (clean && (n === 1 || n === 6)) return createFakeAgentLauncher([], [handoff])(options);
          const plan = (status: string): FakeAgentStep => ({
            type: "update",
            update: {
              sessionUpdate: "plan",
              entries: [{ content: "Finish", priority: "high", status }],
            },
          });
          const initial: FakeAgentStep[] =
            n === 2
              ? [
                  {
                    type: "permission",
                    toolCall: { toolCallId: "ticket-two" },
                    options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
                  },
                ]
              : n === 3
                ? [plan("in_progress")]
                : n === 4
                  ? [{ type: "hang" }]
                  : [];
          const reply: FakeAgentStep[] = [
            { type: "expect-prompt", includes: `Resolve ${n}` },
            plan("completed"),
            { type: "write", path: issue("first", n), content: content(n, "resolved") },
          ];
          if (scenario === "automatic" && n === 1)
            reply.push({ type: "write", path: "GLOSSARY.md", content: "Ticket glossary" });
          if (!clean && n === 1)
            reply.push({ type: "write", path: "shared.txt", content: "ticket\n" });
          return createFakeAgentLauncher(initial, [], { afterTurnRequests: [reply, [handoff]] })(
            options,
          );
        },
      });
      const { app } = server;
      const post = (url: string, body: unknown = {}) =>
        app.request(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const item = async (slug = "first") =>
        required(
          ((await (await app.request("/api/project")).json()) as ProjectSnapshot).workItems.find(
            (entry) => entry.slug === slug,
          ),
        );
      const manual = (ticket: number, workItem = "first") =>
        post("/api/stints", { workItem, ticket, agent: "codex", conversational: true });
      const authorize = () =>
        post("/api/work-items/first/sequence/resume", {
          scope,
        });
      expect((await Promise.all([authorize(), authorize()])).map((r) => r.status).sort()).toEqual([
        202, 409,
      ]);
      await expect.poll(() => launched, { timeout: 30000 }).toEqual([1, 2, 3, 4, 5]);
      await expect
        .poll(async () => activeStints(await item()).filter((s) => s.waiting))
        .toHaveLength(3);
      const first = await item();
      expect(first.nextStart?.scope).toEqual(all ? scope : { ...scope, round: 1 });
      const open = activeStints(first);
      expect(new Set(open.map((s) => s.worktree.path)).size).toBe(5);
      expect(new Set(open.map((s) => s.worktree.branch)).size).toBe(5);
      for (const s of open)
        expect(command(s.worktree.path, "branch", "--show-current")).toBe(s.worktree.branch);
      const byTicket = (n: number) => required(open.find((s) => s.ticket === n));
      const permission = pendingStintPermissions(byTicket(2))[0];
      expect(permission.toolCallId).toBe("ticket-two");
      expect((await post(`/api/stints/${byTicket(4).id}/interrupt`)).status).toBe(202);
      await expect
        .poll(async () => activeStints(await item()).find((s) => s.ticket === 4)?.turnStopped)
        .toBe(true);
      expect((await Promise.all([manual(1), manual(6), manual(6)])).map((r) => r.status)).toEqual([
        409, 409, 409,
      ]);
      expect(launched).toEqual([1, 2, 3, 4, 5]);
      expect(
        (
          await post("/api/work-items/first/close-stage", {
            decisions: {},
            previewHashes: {},
            unresolvedConfirmed: false,
          })
        ).status,
      ).toBe(409);
      expect((await post("/api/work-items/first/gates/implement/approve")).status).toBe(409);
      expect(activeStints(await item("first")).find((s) => s.ticket === 4)?.turnStopped).toBe(true);
      if (clean) {
        for (const n of [1, 2, 3, 4]) expect((await manual(n, "other")).status).toBe(201);
        const race = await Promise.all([
          manual(5, "other"),
          manual(5, "other"),
          manual(6, "other"),
        ]);
        expect(race.map((r) => r.status).sort()).toEqual([201, 409, 409]);
        expect(activeStints(await item("other"))).toHaveLength(5);
      } else {
        await writeFile(join(tree.path, "shared.txt"), "developer\n");
        command(tree.path, "commit", "-qam", "Concurrent edit");
      }
      const finish = async (n: number) => {
        const { id, worktree } = required(activeStints(await item()).find((s) => s.ticket === n));
        if (clean && (n === 1 || n === 6)) {
          await writeFile(join(worktree.path, issue("first", n)), content(n, "resolved"));
          expect((await post(`/api/stints/${id}/finish`)).status).toBe(202);
          return;
        }
        expect(
          (await post(`/api/stints/${id}/replies`, { id: "finish", text: `Resolve ${n}` })).status,
        ).toBe(202);
      };
      await finish(1);
      await expect.poll(() => spy.mock.calls.length).toBe(1);
      await expect
        .poll(async () => activeStints(await item()).find((s) => s.ticket === 6)?.waiting)
        .toBe(true);
      expect(launched).toEqual(members);
      const refilled = await item();
      expect(activeStints(refilled)).toHaveLength(5);
      expect(
        activeStints(refilled)
          .map((s) => s.ticket)
          .sort(),
      ).toEqual([2, 3, 4, 5, 6]);
      expect(refilled.stints.find((s) => s.id === byTicket(1).id)).toMatchObject({
        status: "finished",
        ticketMerge: { state: "pending" },
      });
      expect((await manual(1)).status).toBe(409);
      if (scenario !== "automatic")
        expect(
          (
            await post(`/api/stints/${byTicket(2).id}/permissions/${permission.requestId}`, {
              optionId: "allow",
              attemptId: permission.attemptId,
            })
          ).status,
        ).toBe(200);
      await expect
        .poll(async () =>
          activeStints(await item()).every(
            (s) => s.waiting || (s.ticket === 2 && scenario === "automatic"),
          ),
        )
        .toBe(true);
      await Promise.all([finish(4), finish(3)]);
      await expect
        .poll(async () => (await item()).stints.filter((s) => s.ticketMerge?.state === "pending"))
        .toHaveLength(3);
      expect(spy).toHaveBeenCalledTimes(1);
      expect((await manual(1)).status).toBe(409);
      if (!clean) {
        await expect
          .poll(async () => activeStints(await item()).find((s) => s.ticket === 9)?.waiting)
          .toBe(true);
        expect(launched).toEqual([...members, 8, 9]);
      }
      release();
      if (!clean) {
        await expect
          .poll(async () => (await item()).sequence)
          .toMatchObject({ reason: "merge-blocked", ticket: 1, paths: ["shared.txt"] });
        const full = await item();
        expect(activeStints(full)).toHaveLength(5);
        const original = required(full.stints.find((s) => s.ticket === 1));
        const check = () => post(`/api/stints/${original.id}/ticket-merge/verify`);
        expect(await (await check()).json()).toEqual({ verified: false });
        expect((await item()).sequence).toMatchObject({
          conflict: { resolution: { state: "waiting" } },
        });
        expect(resolutions).toBe(0);
        if (scenario === "automatic") {
          expect(
            (
              await post(`/api/stints/${activeStints(full)[0].id}/settings`, {
                setting: "permissionLevel",
                value: "autonomous",
              })
            ).status,
          ).toBe(202);
        }
        await finish(6);
        if (scenario === "automatic") {
          await expect
            .poll(async () =>
              activeStints(await item()).some((s) => pendingStintQuestions(s).length),
            )
            .toBe(true);
          const current = await item();
          expect(activeStints(current)).toHaveLength(5);
          const resolver = required(activeStints(current).find((s) => s.ticket === 1));
          expect(resolver.cause?.ticketResolution?.stintId).toBe(original.id);
          expect(resolver.worktree).toEqual(tree);
          expect(resolver.brief.permissionLevel).toBe("autonomous");
          expect(current.sequence).toMatchObject({
            conflict: { resolution: { state: "running", id: resolver.id } },
          });
          expect((await manual(10)).status).toBe(409);
          expect(await (await check()).json()).toEqual({ verified: false });
          const question = required(pendingStintQuestions(resolver)[0]);
          expect(
            (
              await post(`/api/stints/${resolver.id}/questions/${question.requestId}`, {
                decline: true,
              })
            ).status,
          ).toBe(200);
          await expect.poll(() => launched).toEqual([...members, 8, 9, 10]);
          expect(resolutions).toBe(1);
          const resumed = await item();
          expect(resumed.nextStart?.scope).toEqual(first.nextStart?.scope);
          expect(
            pendingStintPermissions(
              required(activeStints(resumed).find((s) => s.id === byTicket(2).id)),
            ),
          ).toEqual([]);
          const checkpoint = required(
            resumed.stints.find((s) => s.id === resolver.id)?.checkpointCommit,
          );
          expect(command(tree.path, "show", "-s", "--format=%P", checkpoint)).toBe(
            `${resolver.baseCommit} ${original.checkpointCommit}`,
          );
          expect(command(tree.path, "show", `${checkpoint}:shared.txt`)).toBe("combined");
          const preview = await (await app.request("/api/work-items/first/close-stage")).json();
          expect(preview.proposals).toEqual([
            expect.objectContaining({ path: "GLOSSARY.md", stintId: original.id }),
          ]);
          expect(
            resumed.memoryProposals?.filter((p) => p.path === "GLOSSARY.md").map((p) => p.stintId),
          ).toEqual([original.id]);
          releasePeers();
          await expect
            .poll(async () =>
              (await item()).stints.filter((s) => s.ticketMerge?.state === "verified"),
            )
            .toHaveLength(4);
          expect(activeStints(await item())).toHaveLength(5);
          expect(resolutions).toBe(1);
          recordRound(scenario, await item());
          return;
        }
        await expect
          .poll(async () => (await item()).sequence)
          .toMatchObject({ conflict: { resolution: { state: "failed" } } });
        expect(resolutions).toBe(1);
        await expect
          .poll(async () => (await item()).stints.filter((s) => s.ticketMerge?.state === "pending"))
          .toHaveLength(3);
        expect((await item()).sequence).toMatchObject({ reason: "merge-blocked", ticket: 1 });
        expect(activeStints(await item())).toHaveLength(4);
        expect((await manual(10)).status).toBe(409);
        expect(launched).toEqual([...members, 8, 9]);
        expect(spy).toHaveBeenCalledTimes(1);
        const stopped = await item();
        const conflict = original;
        const before = command(tree.path, "rev-parse", "HEAD");
        const tip = required(conflict.checkpointCommit);
        const evidence = { before, tip, target: tree.branch, stintId: conflict.id };
        expect(stopped.sequence).toMatchObject({
          branch: conflict.worktree?.branch,
          target: tree.branch,
          conflict: { ...evidence, problem: "unfinished" },
        });

        async function blocked(problem: string) {
          const response = await check();
          expect(await response.json()).toEqual({ verified: false });
          expect((await item()).sequence).toMatchObject({
            reason: "merge-blocked",
            ticket: 1,
            paths: ["shared.txt"],
            conflict: { ...evidence, problem },
          });
          expect((await manual(10)).status).toBe(409);
          expect(launched).toEqual([...members, 8, 9]);
          expect(spy).toHaveBeenCalledTimes(1);
        }
        // Staging all the paths still leaves MERGE_HEAD.
        await writeFile(join(tree.path, "shared.txt"), "manual resolution\n");
        command(tree.path, "add", "shared.txt");
        expect(command(tree.path, "rev-parse", "MERGE_HEAD")).toBe(tip);
        await blocked("unfinished");
        // Keep the exact same resolved tree while dropping each parent in turn.
        const resolvedTree = command(tree.path, "write-tree");
        command(tree.path, "merge", "--quit");
        for (const parent of [before, tip]) {
          const partial = command(
            tree.path,
            "commit-tree",
            resolvedTree,
            "-p",
            parent,
            "-m",
            "Partial",
          );
          command(tree.path, "update-ref", "HEAD", partial);
          expect(command(tree.path, "status", "--porcelain")).toBe("");
          await blocked(parent === before ? "missingTicket" : "missingWorkItem");
          expect(command(tree.path, "rev-parse", "HEAD")).toBe(partial);
        }
        await writeFile(join(tree.path, "keep.txt"), "developer work");
        const merged = command(
          tree.path,
          "commit-tree",
          resolvedTree,
          "-p",
          before,
          "-p",
          tip,
          "-m",
          "Manual merge",
        );
        command(tree.path, "update-ref", "HEAD", merged);
        await blocked("dirty");
        expect(command(tree.path, "status", "--porcelain")).toBe("?? keep.txt");
        await writeFile(join(tree.path, issue("first", 1)), content(1, "ready-for-agent"));
        command(tree.path, "add", ".");
        command(tree.path, "commit", "-qm", "Reopen");
        await blocked("unresolved");
        await writeFile(join(tree.path, issue("first", 1)), content(1, "resolved"));
        await blocked("dirty");
        command(tree.path, "commit", "-qam", "Resolve ticket");
        let previous = command(tree.path, "rev-parse", "HEAD");
        // The commit alone resumes the round. Finish another peer during the first queued merge.
        await expect.poll(() => launched).toEqual([...members, 8, 9, 10]);
        await expect.poll(() => spy.mock.calls.length).toBe(2);
        expect(activeStints(await item())).toHaveLength(5);
        await finish(5);
        await expect
          .poll(async () => (await item()).stints.filter((s) => s.ticketMerge?.state === "pending"))
          .toHaveLength(4);
        const queued = await item();
        expect(spy).toHaveBeenCalledTimes(2);
        releasePeers();
        await expect
          .poll(async () =>
            (await item()).stints.filter((s) => s.ticketMerge?.state === "verified"),
          )
          .toHaveLength(5);
        expect(launched).toEqual([...members, 8, 9, 10]);
        const resumed = await item();
        expect(resumed.nextStart?.scope).toEqual(first.nextStart?.scope);
        expect(resumed.stints.find((s) => s.id === conflict.id)?.ticketMerge).toEqual({
          state: "verified",
          before,
          commit: previous,
        });
        expect((await check()).status).toBe(409);
        const peers = queued.stints
          .filter((s) => s.ticketMerge?.state === "pending")
          .sort(
            (a, b) =>
              required(a.endedAt).localeCompare(required(b.endedAt)) ||
              required(a.ticket) - required(b.ticket),
          );
        for (const peer of peers) {
          const result = resumed.stints.find((s) => s.id === peer.id)?.ticketMerge;
          if (result?.state !== "verified") throw new Error("Missing queued merge");
          expect(command(tree.path, "show", "-s", "--format=%P", result.commit)).toBe(
            `${previous} ${peer.checkpointCommit}`,
          );
          previous = result.commit;
        }
        expect(command(tree.path, "rev-parse", "HEAD")).toBe(previous);
        expect(command(tree.path, "show", "HEAD:shared.txt")).toBe("manual resolution");
        expect(command(tree.path, "show", "HEAD:keep.txt")).toBe("developer work");
        expect(command(root, "rev-parse", "HEAD")).toBe(main);
        expect(spy).toHaveBeenCalledTimes(5);
        expect(activeStints(resumed)).toHaveLength(4);
        recordRound(scenario, resumed);
        return;
      }
      await expect
        .poll(async () => (await item()).stints.filter((s) => s.ticketMerge?.state === "verified"))
        .toHaveLength(3);
      if (!all) expect((await manual(7)).status).toBe(409);
      await Promise.all([finish(2), finish(5), finish(6)]);
      await expect
        .poll(async () => (await item()).sequence)
        .toEqual(all ? { state: "done" } : { state: "paused", reason: "round-done", round: 1 });
      const result = await item();
      expect(launched).toEqual(members);
      expect(result.stints).toHaveLength(6);
      recordRound(scenario, result);
      if (!all)
        expect(result.tickets.find((t) => t.number === 7)).toMatchObject({
          blocked: false,
          resolved: false,
        });
      let before = main;
      for (const s of result.stints.sort(
        (a, b) =>
          required(a.endedAt).localeCompare(required(b.endedAt)) ||
          required(a.ticket) - required(b.ticket),
      )) {
        expect(s.ticketMerge).toMatchObject({ state: "verified", before });
        if (s.ticketMerge?.state !== "verified") throw new Error("Missing verification");
        const commit = s.ticketMerge.commit;
        command(tree.path, "merge-base", "--is-ancestor", required(s.checkpointCommit), commit);
        expect(command(tree.path, "rev-parse", `${commit}^1`)).toBe(before);
        before = commit;
      }
      expect(command(tree.path, "rev-parse", "HEAD")).toBe(before);
      expect(command(root, "rev-parse", "HEAD")).toBe(main);
    } finally {
      release();
      releasePeers();
      await server?.stop();
      spy.mockRestore();
      await rm(parent, { recursive: true, force: true });
    }
  },
  120000,
);

const graph = [[], [], [], [], [1, 2], [4, 5], [], [6, 7], [7], [3, 8, 9]];
const graphTicket = (n: number, status = "ready-for-agent") =>
  `# Work ${n}\nStatus: ${status}\nBlocked by: ${graph[n - 1].map((b) => String(b).padStart(2, "0")).join(", ") || "none"}\n`;

async function graphFixture(root: string) {
  command(dirname(root), "init", "-q", "-b", "main", root);
  command(root, "config", "user.name", "Test");
  command(root, "config", "user.email", "test@example.invalid");
  await mkdir(join(root, ".scratch/first/issues"), { recursive: true });
  await mkdir(join(root, "web"));
  await writeFile(join(root, "web/index.html"), "Test");
  await writeFile(join(root, ".scratch/first/spec.md"), "# Graph");
  await writeFile(
    join(root, ".scratch/first/workflow.yaml"),
    "workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n",
  );
  for (let n = 1; n <= graph.length; n++)
    await writeFile(join(root, issue("first", n)), graphTicket(n));
  command(root, "add", ".");
  command(root, "commit", "-qm", "Fixture");
  const main = command(root, "rev-parse", "HEAD");
  const tree = await git.ensureWorktree(root, "first");
  return { main, tree };
}

function graphRequests(app: ReturnType<typeof createProjectServer>["app"]) {
  const post = (url: string, body: unknown = {}) =>
    app.request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const item = async () =>
    ((await (await app.request("/api/project")).json()) as ProjectSnapshot).workItems[0];
  const byTicket = async (n: number) => (await item()).stints.find((s) => s.ticket === n);
  const waiting = async (n: number) => {
    await expect
      .poll(async () => activeStints(await item()).find((s) => s.ticket === n)?.waiting, {
        timeout: 30_000,
      })
      .toBe(true);
  };
  const finish = async (n: number) => {
    await waiting(n);
    const { id } = required(await byTicket(n));
    expect(
      (await post(`/api/stints/${id}/replies`, { id: "finish", text: "Resolve" })).status,
    ).toBe(202);
  };
  const verified = async (n: number) => {
    await expect.poll(async () => (await byTicket(n))?.ticketMerge?.state).toBe("verified");
  };
  return { post, item, byTicket, waiting, finish, verified };
}

test("permission changes reach every parallel ticket stint", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-permissions-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    await graphFixture(root);
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: createFakeAgentLauncher([], [], { settingsControls: true }),
    });
    const { post, item, waiting } = graphRequests(server.app);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "round" } })).status,
    ).toBe(202);
    // Every ticket that can start: one still launching takes the level without a change event.
    await Promise.all([1, 2, 3, 4, 7].map(waiting));
    const stints = activeStints(await item());
    expect(stints.length).toBeGreaterThanOrEqual(3);
    expect(
      (await post("/api/work-items/first/permission-level", { permissionLevel: "autonomous" }))
        .status,
    ).toBe(200);
    for (const stint of activeStints(await item()))
      expect(stint.events).toContainEqual(
        expect.objectContaining({
          kind: "settings_requested",
          update: expect.objectContaining({ setting: "permissionLevel", value: "autonomous" }),
        }),
      );
    expect(
      (
        await post(`/api/stints/${stints[0].id}/settings`, {
          setting: "permissionLevel",
          value: "autonomous",
        })
      ).status,
    ).toBe(202);
    for (const stint of activeStints(await item())) {
      expect(stint.events).toContainEqual(
        expect.objectContaining({
          type: "other",
          kind: "settings_requested",
          update: expect.objectContaining({ setting: "permissionLevel", value: "autonomous" }),
        }),
      );
    }
    expect(
      (
        await post(`/api/stints/${stints[1].id}/settings`, {
          setting: "permissionLevel",
          value: "ask",
        })
      ).status,
    ).toBe(202);
    for (const stint of activeStints(await item())) {
      expect(stint.events).toContainEqual(
        expect.objectContaining({
          type: "other",
          kind: "settings_requested",
          update: expect.objectContaining({ setting: "permissionLevel", value: "ask" }),
        }),
      );
    }
    const original = stints[0].brief.permissionLevel ?? "edit-freely";
    expect(
      (
        await post(`/api/stints/${stints[0].id}/settings`, {
          setting: "permissionLevel",
          value: original,
        })
      ).status,
    ).toBe(202);
    for (const stint of activeStints(await item())) {
      expect(stint.events).toContainEqual(
        expect.objectContaining({
          type: "other",
          kind: "settings_cancelled",
          update: expect.objectContaining({ setting: "permissionLevel", value: original }),
        }),
      );
    }
    for (const [setting, value] of [
      ["model", "model-b"],
      ["reasoning_effort", "high"],
      ["speed", "on"],
    ]) {
      expect((await post(`/api/stints/${stints[0].id}/settings`, { setting, value })).status).toBe(
        202,
      );
      const peers = activeStints(await item());
      expect(peers.find((s) => s.id === stints[0].id)?.events).toContainEqual(
        expect.objectContaining({
          type: "other",
          kind: "settings_requested",
          update: expect.objectContaining({ setting, value }),
        }),
      );
      for (const peer of peers.filter((s) => s.id !== stints[0].id))
        expect(peer.events).not.toContainEqual(
          expect.objectContaining({
            type: "other",
            kind: "settings_requested",
            update: expect.objectContaining({ setting, value }),
          }),
        );
    }
  } finally {
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
}, 45000);

test("a failed permission log write does not prevent updates to peers", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-permission-write-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  const original = history.appendStintLog;
  let failPath = "";
  const append = vi.spyOn(history, "appendStintLog").mockImplementation((path, entry) => {
    if (
      path === failPath &&
      entry.type === "event" &&
      entry.event.type === "other" &&
      entry.event.kind === "settings_requested"
    )
      throw new Error("write failed");
    return original(path, entry);
  });
  try {
    await graphFixture(root);
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: createFakeAgentLauncher([], [], { settingsControls: true }),
    });
    const { post, item, waiting } = graphRequests(server.app);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "round" } })).status,
    ).toBe(202);
    await Promise.all([waiting(1), waiting(2), waiting(3)]);
    const peers = activeStints(await item());
    failPath = join(root, `.stintwork/local/stints/${peers[0].id}.jsonl`);
    expect(
      (
        await post(`/api/stints/${peers[0].id}/settings`, {
          setting: "permissionLevel",
          value: "autonomous",
        })
      ).status,
    ).toBe(500);
    for (const peer of activeStints(await item()).filter((s) => s.id !== peers[0].id))
      expect(peer.events).toContainEqual(
        expect.objectContaining({
          kind: "settings_requested",
          update: expect.objectContaining({ setting: "permissionLevel", value: "autonomous" }),
        }),
      );
  } finally {
    append.mockRestore();
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
}, 45000);

test("Autonomous answers pending permissions across parallel ticket stints", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-pending-permissions-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    await graphFixture(root);
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: createFakeAgentLauncher(
        [
          {
            type: "permission",
            toolCall: {
              toolCallId: "outside",
              title: "Outside",
              kind: "edit",
              rawInput: { path: "/tmp/outside" },
            },
          },
          { type: "hang" },
        ],
        [],
        { settingsControls: true },
      ),
    });
    const { post, item } = graphRequests(server.app);
    expect(
      (await post("/api/work-items/first/permission-level", { permissionLevel: "ask" })).status,
    ).toBe(200);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "round" } })).status,
    ).toBe(202);
    await expect
      .poll(
        async () =>
          activeStints(await item()).filter((s) => pendingStintPermissions(s).length > 0).length,
        { timeout: 30000 },
      )
      .toBeGreaterThanOrEqual(3);
    const peers = activeStints(await item()).filter((s) => pendingStintPermissions(s).length > 0);
    expect(
      (
        await post(`/api/stints/${peers[0].id}/settings`, {
          setting: "permissionLevel",
          value: "autonomous",
        })
      ).status,
    ).toBe(202);
    await expect
      .poll(
        async () => {
          const logs = await Promise.all(
            peers.map((peer) =>
              readFile(join(root, `.stintwork/local/stints/${peer.id}.jsonl`), "utf8"),
            ),
          );
          return logs.filter((log) =>
            log
              .split("\n")
              .some(
                (line) => line.includes('"type":"permission"') && line.includes('"automatic":true'),
              ),
          ).length;
        },
        { timeout: 30000 },
      )
      .toBe(peers.length);
  } finally {
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
}, 60000);

test("lowering permission stops automatic answers in all parallel stints", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-lower-permission-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    await graphFixture(root);
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: createFakeAgentLauncher(
        [],
        [
          { type: "permission", toolCall: { toolCallId: "outside", kind: "other" } },
          { type: "hang" },
        ],
        { settingsControls: true },
      ),
    });
    const { post, item, waiting } = graphRequests(server.app);
    expect(
      (await post("/api/work-items/first/permission-level", { permissionLevel: "autonomous" }))
        .status,
    ).toBe(200);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "round" } })).status,
    ).toBe(202);
    await Promise.all([waiting(1), waiting(2), waiting(3)]);
    const peers = activeStints(await item());
    expect(
      (
        await post(`/api/stints/${peers[0].id}/settings`, {
          setting: "permissionLevel",
          value: "ask",
        })
      ).status,
    ).toBe(202);
    for (const peer of peers)
      expect(
        (
          await post(`/api/stints/${peer.id}/replies`, {
            id: `continue-${peer.id}`,
            text: "Continue",
          })
        ).status,
      ).toBe(202);
    await expect
      .poll(
        async () =>
          activeStints(await item()).filter((s) => pendingStintPermissions(s).length > 0).length,
        { timeout: 30000 },
      )
      .toBe(peers.length);
  } finally {
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
}, 60000);

test("parallel stints cancel or request a permission change according to their own applied level", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-different-permissions-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    await graphFixture(root);
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: createFakeAgentLauncher([], [{ type: "message", text: "continued" }], {
        settingsControls: true,
      }),
    });
    const { post, item, waiting } = graphRequests(server.app);
    expect(
      (await post("/api/work-items/first/permission-level", { permissionLevel: "ask" })).status,
    ).toBe(200);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "round" } })).status,
    ).toBe(202);
    // Every ticket that can start: one still launching takes the level without a change event.
    await Promise.all([1, 2, 3, 4, 7].map(waiting));
    const peers = activeStints(await item());
    const first = required(peers.find((s) => s.ticket === 1));
    expect(
      (
        await post(`/api/stints/${first.id}/settings`, {
          setting: "permissionLevel",
          value: "autonomous",
        })
      ).status,
    ).toBe(202);
    expect(
      (await post(`/api/stints/${first.id}/replies`, { id: "continue", text: "Continue" })).status,
    ).toBe(202);
    await expect
      .poll(
        async () =>
          activeStints(await item())
            .find((s) => s.id === first.id)
            ?.events.some(
              (e) =>
                e.type === "other" &&
                e.kind === "settings_applied" &&
                e.update.setting === "permissionLevel" &&
                e.update.value === "autonomous",
            ),
        { timeout: 10_000 },
      )
      .toBe(true);
    expect(
      (await post(`/api/stints/${first.id}/settings`, { setting: "permissionLevel", value: "ask" }))
        .status,
    ).toBe(202);
    for (const peer of activeStints(await item())) {
      const changes = peer.events.filter(
        (e) =>
          e.type === "other" &&
          (e.kind === "settings_requested" || e.kind === "settings_cancelled") &&
          e.update.setting === "permissionLevel",
      );
      expect(changes.at(-1)).toMatchObject({
        kind: peer.id === first.id ? "settings_requested" : "settings_cancelled",
        update: { value: "ask" },
      });
    }
  } finally {
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
}, 60000);

test("an ending ticket is skipped while running peers receive the change", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-ending-permission-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  let releaseCheckpoint!: () => void;
  const checkpointGate = new Promise<void>((resolve) => {
    releaseCheckpoint = resolve;
  });
  const checkpoint = git.createCheckpoint;
  const checkpointSpy = vi.spyOn(git, "createCheckpoint").mockImplementation(async (...args) => {
    await checkpointGate;
    return checkpoint(...args);
  });
  try {
    await graphFixture(root);
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: createFakeAgentLauncher([], [], {
        settingsControls: true,
      }),
      handoffTimeoutMs: 5000,
    });
    const { post, item, waiting } = graphRequests(server.app);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "round" } })).status,
    ).toBe(202);
    await Promise.all([waiting(1), waiting(2), waiting(3)]);
    const peers = activeStints(await item());
    const ending = required(peers.find((s) => s.ticket === 1));
    const running = required(peers.find((s) => s.ticket === 2));
    expect((await post(`/api/stints/${ending.id}/finish`)).status).toBe(202);
    await expect.poll(() => checkpointSpy.mock.calls.length).toBeGreaterThan(0);
    expect(
      (
        await post(`/api/stints/${running.id}/settings`, {
          setting: "permissionLevel",
          value: "autonomous",
        })
      ).status,
    ).toBe(202);
    const log = await readFile(join(root, `.stintwork/local/stints/${ending.id}.jsonl`), "utf8");
    expect(log).not.toContain(
      '"kind":"settings_requested","update":{"setting":"permissionLevel","value":"autonomous"',
    );
    const current = activeStints(await item());
    for (const peer of current.filter((s) => s.id !== ending.id))
      expect(peer.events).toContainEqual(
        expect.objectContaining({
          type: "other",
          kind: "settings_requested",
          update: expect.objectContaining({ setting: "permissionLevel", value: "autonomous" }),
        }),
      );
  } finally {
    releaseCheckpoint();
    await server?.stop();
    checkpointSpy.mockRestore();
    await rm(parent, { recursive: true, force: true });
  }
}, 60000);

test("a parallel ticket prepared during a permission change launches with the saved level", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-preparing-permission-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let installs = 0;
  const install = vi.spyOn(git, "installWorktreeDependencies").mockImplementation(async () => {
    if (++installs === 2) await gate;
  });
  const levels: (string | undefined)[] = [];
  const launcher = createFakeAgentLauncher([], [], { settingsControls: true });
  try {
    await graphFixture(root);
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: (options) => {
        levels.push(options.permissionLevel);
        return launcher(options);
      },
    });
    const { post, item, waiting } = graphRequests(server.app);
    expect(
      (await post("/api/work-items/first/permission-level", { permissionLevel: "ask" })).status,
    ).toBe(200);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "round" } })).status,
    ).toBe(202);
    await waiting(1);
    await expect.poll(() => installs).toBeGreaterThanOrEqual(2);
    const peer = activeStints(await item()).find((s) => s.ticket === 1);
    expect(peer).toBeDefined();
    expect(
      (
        await post(`/api/stints/${peer?.id}/settings`, {
          setting: "permissionLevel",
          value: "autonomous",
        })
      ).status,
    ).toBe(202);
    release();
    await waiting(2);
    expect(levels).toContain("autonomous");
    const ticket = activeStints(await item()).find((s) => s.ticket === 2);
    expect(ticket?.events).toContainEqual(
      expect.objectContaining({
        type: "other",
        kind: "settings_applied",
        update: expect.objectContaining({ setting: "permissionLevel", value: "autonomous" }),
      }),
    );
  } finally {
    release();
    await server?.stop();
    install.mockRestore();
    await rm(parent, { recursive: true, force: true });
  }
}, 60000);

test("a manual ticket start cannot overwrite a newer permission selected during preparation", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-manual-permission-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let installs = 0;
  const install = vi.spyOn(git, "installWorktreeDependencies").mockImplementation(async () => {
    if (++installs === 2) await gate;
  });
  try {
    await graphFixture(root);
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: createFakeAgentLauncher([], [], { settingsControls: true }),
    });
    const { post, item, waiting } = graphRequests(server.app);
    expect(
      (
        await post("/api/stints", {
          workItem: "first",
          ticket: 1,
          permissionLevel: "ask",
          conversational: true,
        })
      ).status,
    ).toBe(201);
    await waiting(1);
    const start = post("/api/stints", {
      workItem: "first",
      ticket: 2,
      permissionLevel: "ask",
      conversational: true,
    });
    await expect.poll(() => installs).toBeGreaterThanOrEqual(2);
    expect(
      (await post("/api/work-items/first/permission-level", { permissionLevel: "autonomous" }))
        .status,
    ).toBe(200);
    release();
    expect((await start).status).toBe(201);
    await waiting(2);
    expect((await item()).permissionLevel).toBe("autonomous");
  } finally {
    release();
    await server?.stop();
    install.mockRestore();
    await rm(parent, { recursive: true, force: true });
  }
}, 60000);

test("Implement gate uses the authorization baseline rather than the first ticket base", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-baseline-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    const { tree } = await graphFixture(root);
    for (let n = 2; n <= graph.length; n++)
      await writeFile(join(tree.path, issue("first", n)), graphTicket(n, "resolved"));
    command(tree.path, "commit", "-qam", "Resolve previous tickets");
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: createFakeAgentLauncher(
        [{ type: "write", path: issue("first", 1), content: graphTicket(1, "resolved") }],
        [
          {
            type: "message",
            text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nReview",
          },
        ],
      ),
    });
    const { post, item, verified } = graphRequests(server.app);
    expect(
      (
        await post("/api/work-items/first/sequence/resume", {
          scope: { kind: "ticket", ticket: 1 },
        })
      ).status,
    ).toBe(202);
    await verified(1);
    const snapshot = await item();
    expect(snapshot.stints[0].resolvedBeforeImplement).toContain(2);
    expect(readImplementGate(snapshot, builtInWorkflows, tree.path, [])).toBe(
      command(tree.path, "rev-parse", "HEAD"),
    );
    snapshot.stints[0].resolvedBeforeImplement = [];
    expect(readImplementGate(snapshot, builtInWorkflows, tree.path, [])).toBeUndefined();
  } finally {
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
});

test("first launch refuses a ticket worktree whose ownership marker was removed", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-owner-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  const install = vi.spyOn(git, "installWorktreeDependencies");
  try {
    await graphFixture(root);
    install.mockImplementationOnce(async (path) => {
      const admin = command(path, "rev-parse", "--absolute-git-dir");
      await rm(join(admin, "stintwork-ticket"));
    });
    const launchAgent = vi.fn(createFakeAgentLauncher([]));
    server = createProjectServer(root, join(root, "web"), { launchAgent });
    await server.app.request("/api/stints", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workItem: "first", ticket: 1, agent: "codex", conversational: true }),
    });
    expect(install).toHaveBeenCalledOnce();
    expect(launchAgent).not.toHaveBeenCalled();
  } finally {
    install.mockRestore();
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
});

test("a changed blocker invalidates the prepared brief even when both blockers are resolved", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-change-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  const install = vi.spyOn(git, "installWorktreeDependencies");
  try {
    const { tree } = await graphFixture(root);
    for (const n of [1, 7])
      await writeFile(join(tree.path, issue("first", n)), graphTicket(n, "resolved"));
    command(tree.path, "commit", "-qam", "External resolutions");
    install.mockImplementationOnce(async () => {
      await writeFile(
        join(tree.path, issue("first", 9)),
        graphTicket(9).replace("by: 07", "by: 01"),
      );
    });
    const launchAgent = vi.fn(createFakeAgentLauncher([]));
    server = createProjectServer(root, join(root, "web"), { launchAgent });
    const response = await server.app.request("/api/stints", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workItem: "first", ticket: 9, agent: "codex", conversational: true }),
    });
    expect(install).toHaveBeenCalledOnce();
    expect(response.ok).toBe(false);
    expect(await response.json()).toMatchObject({
      reasonMessage: { code: "brief.ticketNotReady" },
    });
    expect(launchAgent).not.toHaveBeenCalled();
  } finally {
    install.mockRestore();
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
});

function graphServer(root: string, launches: number[]) {
  return createProjectServer(root, join(root, "web"), {
    launchAgent: (options) => {
      const n = Number(options.prompt.match(/first\/issues\/(\d+)-/)?.[1]);
      launches.push(n);
      return createFakeAgentLauncher([], [], {
        afterTurnRequests: [
          [
            { type: "write", path: `result-${n}.txt`, content: `Work ${n}` },
            { type: "commit", message: `Implement ticket ${n}` },
            { type: "write", path: issue("first", n), content: graphTicket(n, "resolved") },
          ],
          [
            {
              type: "message",
              text: `## Where I stopped\nImplemented [${n}]\n## Unresolved\nNone\n## Suggested next\nCheck [${n}]`,
            },
          ],
        ],
      })(options);
    },
  });
}

test.each(["round", "ticket"])(
  "the ten-ticket graph stops at the authorized %s",
  async (kind) => {
    const parent = await mkdtemp(join(tmpdir(), "ticket-scope-"));
    const root = join(parent, "project");
    let server: ReturnType<typeof createProjectServer> | undefined;
    try {
      await graphFixture(root);
      const launches: number[] = [];
      server = graphServer(root, launches);
      const { item, post, waiting, finish, verified } = graphRequests(server.app);
      const round = [1, 2, 3, 4, 7];
      const scope = kind === "round" ? { kind, tickets: round } : { kind, ticket: 7 };
      const resume = "/api/work-items/first/sequence/resume";
      expect((await post(resume, { scope })).status).toBe(202);
      await waiting(7);
      const expected = kind === "round" ? round : [7];
      expect(launches).toEqual(expected);
      for (const n of kind === "round" ? [7, 1, 2, 3, 4] : [7]) {
        await finish(n);
        await verified(n);
      }
      await expect
        .poll(async () => (await item()).sequence)
        .toEqual({
          state: "paused",
          ...(kind === "round"
            ? { reason: "round-done", round: 1 }
            : { reason: "ticket-done", ticket: 7 }),
        });
      expect((await post(resume)).status).toBe(409);
      const result = await item();
      expect(launches).toEqual(expected);
      expect(result.stints).toHaveLength(expected.length);
      recordRound(kind, result);
      expect(activeStints(result)).toHaveLength(0);
      expect(
        result.tickets
          .filter((t) => t.resolved)
          .map((t) => t.number)
          .sort(),
      ).toEqual(expected);
      expect(result.tickets.find((t) => t.number === 9)).toMatchObject({
        blocked: false,
        resolved: false,
      });
      expect(result.stage).toBe("implement");
      expect(result.stages.implement.approved).toBeUndefined();
      expect(
        (await (await server.app.request("/api/work-items/first/close-stage")).json()).canClose,
      ).toBe(false);
    } finally {
      await server?.stop();
      await rm(parent, { recursive: true, force: true });
    }
  },
  45000,
);

test("all tickets start from verified direct blockers without waiting for peers", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-graph-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  let socket: WebSocket | undefined;
  let releaseSeven!: () => void;
  let releaseTwo!: () => void;
  const seven = new Promise<void>((resolve) => {
    releaseSeven = resolve;
  });
  const two = new Promise<void>((resolve) => {
    releaseTwo = resolve;
  });
  const merge = git.mergeTicket;
  const spy = vi.spyOn(git, "mergeTicket").mockImplementation(async (...args) => {
    if (args[1].branch.includes("/07-")) await seven;
    if (args[1].branch.includes("/02-")) await two;
    return merge(...args);
  });
  try {
    const { main, tree } = await graphFixture(root);
    const launches: number[] = [];
    server = graphServer(root, launches);
    const { app } = server;
    const http = await server.start();
    http.listen(0, "127.0.0.1");
    await once(http, "listening");
    const address = http.address();
    if (!address || typeof address === "string") throw new Error("Expected TCP address");
    socket = new WebSocket(`ws://127.0.0.1:${address.port}/api/live`);
    const events: StintLiveMessage[] = [];
    socket.on("message", (data) => {
      const message = JSON.parse(data.toString());
      if (message.type === "stint") events.push(message);
    });
    await once(socket, "open");
    const { post, item, byTicket, waiting, finish, verified } = graphRequests(app);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "all" } })).status,
    ).toBe(202);
    await waiting(7);
    expect(launches).toEqual([1, 2, 3, 4, 7]);
    const initial = activeStints(await item());
    expect(new Set(initial.map((s) => s.id)).size).toBe(5);
    for (const s of initial) {
      expect(command(s.worktree.path, "branch", "--show-current")).toBe(s.worktree.branch);
      expect(command(s.worktree.path, "rev-parse", "HEAD")).toBe(main);
    }
    expect(new Set(initial.map((s) => s.worktree.path)).size).toBe(5);
    expect(new Set(initial.map((s) => s.worktree.branch)).size).toBe(5);
    await finish(7);
    await expect.poll(() => spy.mock.calls.length).toBe(1);
    expect(await byTicket(7)).toMatchObject({
      status: "finished",
      checkpointCommit: expect.any(String),
      ticketMerge: { state: "pending" },
    });
    expect(await byTicket(9)).toBeUndefined();
    releaseSeven();
    await waiting(9);
    expect(launches).toEqual([1, 2, 3, 4, 7, 9]);
    const peers = activeStints(await item());
    expect(peers).toHaveLength(5);
    for (const s of initial.filter((s) => s.ticket !== 7))
      expect(peers.some((p) => p.id === s.id)).toBe(true);
    expect(peers.find((s) => s.ticket === 9)?.baseCommit).toBe(
      command(tree.path, "rev-parse", "HEAD"),
    );

    // A matching status edit can make 05 look eligible before 02 even finishes.
    await writeFile(join(tree.path, issue("first", 2)), graphTicket(2, "resolved"));
    command(tree.path, "commit", "-qam", "Status only");
    await finish(1);
    await verified(1);
    expect(await byTicket(5)).toBeUndefined();
    await finish(2);
    await expect.poll(() => spy.mock.calls.length).toBe(3);
    expect((await byTicket(2))?.ticketMerge?.state).toBe("pending");
    expect(await byTicket(5)).toBeUndefined();
    releaseTwo();
    await waiting(5);
    expect(activeStints(await item()).find((s) => s.ticket === 5)?.baseCommit).toBe(
      command(tree.path, "rev-parse", "HEAD"),
    );
    for (const n of [5, 4, 6, 9, 8, 3, 10]) {
      await finish(n);
      await verified(n);
    }
    await expect.poll(async () => (await item()).sequence).toEqual({ state: "done" });
    expect(launches).toEqual([1, 2, 3, 4, 7, 9, 5, 6, 8, 10]);
    await expect.poll(() => events.filter((m) => m.entry.type === "ticket_merge")).toHaveLength(10);
    const result = await item();
    expect(result.stints).toHaveLength(10);
    expect(result.stage).toBe("implement");
    expect(result.stages.implement.approved).toBeUndefined();
    expect(await (await app.request("/api/work-items/first/close-stage")).json()).toMatchObject({
      stage: "implement",
      canClose: true,
      blockers: [],
      nextStage: "review",
    });
    const snapshot = (await (await app.request("/api/project")).json()) as ProjectSnapshot;
    expect(snapshot.attentionItems.filter((entry) => entry.kind === "gate-ready")).toHaveLength(1);
    expect(command(root, "worktree", "list", "--porcelain")).not.toContain(".ticket-");
    expect(command(root, "branch", "--list", "stintwork-tickets/*")).toBe("");
    expect(result.tickets.every((t) => t.resolved)).toBe(true);
    expect(command(root, "rev-parse", "HEAD")).toBe(main);
    expect(command(root, "diff", "HEAD", "--")).toBe("");
    expect(command(root, "status", "--porcelain", "--", ".scratch", "result-*.txt")).toBe("");
    const open = new Set<string>();
    let peak = 0;
    const starts: number[] = [];
    const finishes: number[] = [];
    const merges: number[] = [];
    for (const { stintId, entry } of events) {
      const ticket = required(result.stints.find((s) => s.id === stintId)?.ticket);
      if (entry.type === "started") {
        starts.push(ticket);
        open.add(stintId);
        peak = Math.max(peak, open.size);
      }
      if (entry.type === "ended") {
        finishes.push(ticket);
        expect(open.delete(stintId)).toBe(true);
      }
      if (entry.type === "ticket_merge" && entry.result.state === "verified") merges.push(ticket);
    }
    expect(peak).toBe(5);
    expect(open.size).toBe(0);
    expect(starts).toEqual(launches);
    expect(finishes).toEqual([7, 1, 2, 5, 4, 6, 9, 8, 3, 10]);
    expect(merges).toEqual(finishes);
    const tips = [];
    for (const ticket of merges) {
      const s = required(result.stints.find((s) => s.ticket === ticket));
      if (s.ticketMerge?.state !== "verified") throw new Error("Missing ticket merge");
      const checkpoint = required(s.checkpointCommit);
      const agent = command(tree.path, "rev-parse", `${checkpoint}^`);
      expect(command(tree.path, "show", "-s", "--format=%s", agent)).toBe(
        `Implement ticket ${ticket}`,
      );
      expect(command(tree.path, "show", `HEAD:result-${ticket}.txt`)).toBe(`Work ${ticket}`);
      command(tree.path, "merge-base", "--is-ancestor", checkpoint, s.ticketMerge.commit);
      const history = (await (await app.request(`/api/stints/${s.id}`)).json()).stint as Stint;
      expect(command(tree.path, "rev-parse", `${agent}^`)).toBe(history.baseCommit);
      tips.push({
        ticket,
        base: history.baseCommit,
        agent,
        checkpoint,
        merged: s.ticketMerge.commit,
      });
      const start = events.findIndex((m) => m.stintId === s.id && m.entry.type === "started");
      expect(events[start].entry).toMatchObject({
        stint: { brief: { prompt: history.brief.prompt } },
      });
      command(tree.path, "merge-base", "--is-ancestor", required(history.checkpointCommit), "HEAD");
      const blockers = graph[ticket - 1];
      for (const n of launches) {
        const blocker = required(result.stints.find((b) => b.ticket === n));
        if (!blockers.includes(n)) {
          expect(history.brief.prompt).not.toContain(`Implemented [${n}]`);
          continue;
        }
        expect(
          events
            .slice(0, start)
            .some(
              (m) =>
                m.stintId === blocker.id &&
                m.entry.type === "ticket_merge" &&
                m.entry.result.state === "verified",
            ),
        ).toBe(true);
        expect(history.brief.prompt).toContain(`Implemented [${n}]`);
        expect(history.brief.prompt).toContain(`Check [${n}]`);
        expect(history.brief.prompt).toContain(required(blocker.checkpointCommit));
        command(
          tree.path,
          "merge-base",
          "--is-ancestor",
          required(blocker.checkpointCommit),
          history.baseCommit,
        );
      }
    }
    expect(tips.find((t) => t.ticket === 9)?.base).toBe(tips[0].merged);
    expect(command(tree.path, "rev-parse", "HEAD")).toBe(tips.at(-1)?.merged);
    if (process.env.STINTWORK_WALKTHROUGH)
      console.log(
        "Conversation timeline",
        JSON.stringify({ main, starts, finishes, peak, merges, tips }),
      );
  } finally {
    releaseSeven();
    releaseTwo();
    socket?.terminate();
    await server?.stop();
    spy.mockRestore();
    await rm(parent, { recursive: true, force: true });
  }
}, 60000);

test("a retry resolves conflicts with a peer before continuing its ticket", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-retry-conflict-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    const { tree } = await graphFixture(root);
    await writeFile(join(tree.path, "shared.txt"), "base\n");
    command(tree.path, "add", "shared.txt");
    command(tree.path, "commit", "-qm", "Shared base");
    let first = true;
    let retryPrompt = "";
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: (options) => {
        const n = Number(options.prompt.match(/first\/issues\/(\d+)-/)?.[1]);
        if (n === 1 && first) {
          first = false;
          return createFakeAgentLauncher([
            { type: "write", path: "shared.txt", content: "ticket one\n" },
            { type: "error", message: "First attempt failed" },
          ])(options);
        }
        if (n === 1) retryPrompt = options.prompt;
        const steps: FakeAgentStep[] =
          n === 1
            ? [{ type: "write", path: "shared.txt", content: "ticket one and seven\n" }]
            : n === 7
              ? [{ type: "write", path: "shared.txt", content: "ticket seven\n" }]
              : [];
        return createFakeAgentLauncher(steps, [], {
          afterTurnRequests: [
            [{ type: "write", path: issue("first", n), content: graphTicket(n, "resolved") }],
            [handoff],
          ],
        })(options);
      },
    });
    const { post, item, byTicket, waiting, finish, verified } = graphRequests(server.app);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "all" } })).status,
    ).toBe(202);
    await waiting(7);
    await expect.poll(async () => (await byTicket(1))?.status).toBe("failed");
    const failed = required(await byTicket(1));
    await finish(7);
    await verified(7);
    await waiting(9);
    await finish(2);
    await verified(2);
    const base = command(tree.path, "rev-parse", "HEAD");
    const response = await post("/api/stints", {
      workItem: "first",
      ticket: 1,
      conversational: true,
      retryStintId: failed.id,
    });
    expect(response.status, await response.text()).toBe(201);
    await waiting(1);
    const retry = required(activeStints(await item()).find((s) => s.ticket === 1));
    expect(retry.retryConflict).toEqual({ tip: failed.checkpointCommit, paths: ["shared.txt"] });
    expect(retryPrompt).toContain("shared.txt");
    expect(retryPrompt).toContain(base);
    expect(retryPrompt).toContain(required(failed.checkpointCommit));
    await finish(9);
    await verified(9);
    await finish(1);
    await verified(1);
    const result = required((await item()).stints.find((s) => s.id === retry.id));
    const checkpoint = required(result.checkpointCommit);
    expect(command(tree.path, "show", "-s", "--format=%P", checkpoint)).toBe(
      `${base} ${failed.checkpointCommit}`,
    );
    expect(command(tree.path, "show", "HEAD:shared.txt")).toBe("ticket one and seven");
    expect(
      await lstat(required(failed.worktree).path).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
    expect(command(tree.path, "branch", "--list", required(failed.worktree).branch)).toBe("");
  } finally {
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
}, 45000);

test("a failed ticket keeps its work while peers merge and only one retry takes the fifth place", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-retry-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    const { main, tree } = await graphFixture(root);
    const launches: number[] = [];
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: (options) => {
        const n = Number(options.prompt.match(/first\/issues\/(\d+)-/)?.[1]);
        const first = !launches.includes(n);
        launches.push(n);
        if (n === 1 && first)
          return createFakeAgentLauncher([
            { type: "write", path: "original.txt", content: "agent commit" },
            { type: "commit", message: "First change" },
            { type: "write", path: "progress.txt", content: "saved edit" },
            { type: "message", text: "Completed the first change" },
            { type: "error", message: "Agent failed on 01" },
          ])(options);
        const script: FakeAgentStep[] =
          n === 1
            ? [
                { type: "expect-file", path: "original.txt", includes: "agent commit" },
                { type: "expect-file", path: "progress.txt", includes: "saved edit" },
                { type: "expect-file", path: issue("first", 7), includes: "resolved" },
              ]
            : [];
        return createFakeAgentLauncher(script, [], {
          afterTurnRequests: [
            [{ type: "write", path: issue("first", n), content: graphTicket(n, "resolved") }],
            [
              {
                type: "message",
                text: `## Where I stopped\nImplemented [${n}]\n## Unresolved\nNone\n## Suggested next\nReview`,
              },
            ],
          ],
        })(options);
      },
    });
    const { app } = server;
    const { post, item, byTicket, waiting, finish, verified } = graphRequests(app);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "all" } })).status,
    ).toBe(202);
    await waiting(7);
    await expect.poll(async () => (await byTicket(1))?.status).toBe("failed");
    expect((await item()).sequence).toMatchObject({ reason: "stint-failed", ticket: 1 });
    const failed = required(await byTicket(1));
    const checkpoint = required(failed.checkpointCommit);
    const source = required(failed.worktree);
    expect(command(source.path, "show", "HEAD:progress.txt")).toBe("saved edit");
    await finish(7);
    await waiting(9);
    expect(launches).toEqual([1, 2, 3, 4, 7, 9]);
    expect(activeStints(await item())).toHaveLength(4);
    const retry = (retryStintId = failed.id) =>
      post("/api/stints", { workItem: "first", ticket: 1, conversational: true, retryStintId });
    expect((await retry("stale")).status).toBe(409);
    await writeFile(join(source.path, "progress.txt"), "developer edit");
    expect((await retry()).status).toBe(409);
    expect(command(source.path, "diff")).toContain("developer edit");
    await writeFile(join(source.path, "progress.txt"), "saved edit");
    const path = join(tree.path, issue("first", 1));
    await writeFile(path, graphTicket(1, "deferred"));
    expect((await retry()).status).toBe(409);
    await writeFile(path, graphTicket(1));
    const base = command(tree.path, "rev-parse", "HEAD");
    const results = await Promise.all([retry(), retry(), retry()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    await waiting(1);
    expect(activeStints(await item())).toHaveLength(5);
    expect((await retry()).status).toBe(409);
    expect(launches).toEqual([1, 2, 3, 4, 7, 9, 1]);
    const next = required(activeStints(await item()).find((s) => s.ticket === 1));
    const retryLog = await readFile(
      join(root, ".stintwork/local/stints", `${next.id}.jsonl`),
      "utf8",
    );
    expect(retryLog).toContain('"type":"ticket_retry_merged"');
    expect(retryLog).not.toContain('"type":"ticket_retry_conflict"');
    expect(next.id).not.toBe(failed.id);
    expect(next.baseCommit).toBe(base);
    expect(next.brief.prompt).toContain("Agent failed on 01");
    expect(next.brief.prompt).toContain("Completed the first change");
    expect(next.brief.prompt).toContain(checkpoint);
    expect(next.brief.prompt.indexOf(checkpoint)).toBeLessThan(
      next.brief.prompt.indexOf("Read first:"),
    );
    expect(next.brief.prompt).not.toContain("Implemented [7]");
    await finish(2);
    await verified(2);
    expect(await byTicket(5)).toBeUndefined();
    await finish(1);
    await waiting(5);
    const fifth = required(activeStints(await item()).find((s) => s.ticket === 5));
    for (const n of [1, 2]) {
      const tip = required((await byTicket(n))?.checkpointCommit);
      expect(fifth.brief.prompt).toContain(tip);
      expect(fifth.brief.prompt).toContain(`Implemented [${n}]`);
      command(tree.path, "merge-base", "--is-ancestor", tip, "HEAD");
    }
    expect((await item()).stints.filter((s) => s.ticket === 1)).toHaveLength(2);
    expect((await (await app.request(`/api/stints/${failed.id}`)).json()).stint).toMatchObject({
      status: "failed",
      checkpointCommit: checkpoint,
      worktree: source,
    });
    command(tree.path, "merge-base", "--is-ancestor", checkpoint, "HEAD");
    expect(command(tree.path, "show", "HEAD:progress.txt")).toBe("saved edit");
    await expect(lstat(source.path)).rejects.toMatchObject({ code: "ENOENT" });
    expect(command(root, "branch", "--list", source.branch)).toBe("");
    recordRound("retry", await item());
    expect(command(root, "rev-parse", "HEAD")).toBe(main);
  } finally {
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
}, 45000);

test("a failed start and an unresolved ending pause separately within the frozen round", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-launch-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  const install = vi.spyOn(git, "installWorktreeDependencies");
  try {
    const { tree } = await graphFixture(root);
    await writeFile(join(tree.path, issue("first", 11)), content(11, "ready-for-agent"));
    command(tree.path, "add", ".");
    command(tree.path, "commit", "-qm", "Six eligible tickets");
    install.mockRejectedValueOnce(new Error("Setup failed before launch"));
    const launches: number[] = [];
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: (options) => {
        const n = Number(options.prompt.match(/first\/issues\/(\d+)-/)?.[1]);
        launches.push(n);
        if (n === 3)
          return createFakeAgentLauncher([{ type: "hang" }], [], {
            afterTurnRequests: [
              [
                { type: "expect-prompt", includes: "Continue 03" },
                { type: "message", text: "Resumed 03" },
              ],
            ],
          })(options);
        return createFakeAgentLauncher([], [handoff])(options);
      },
    });

    const { app } = server;
    const { post, item } = graphRequests(app);
    const byNumber = async (n: number) =>
      required((await item()).stints.find((s) => s.ticket === n));
    const scope = { kind: "round", tickets: [1, 2, 3, 4, 7, 11] };
    expect((await post("/api/work-items/first/sequence/resume", { scope })).status).toBe(202);
    await expect
      .poll(async () => activeStints(await item()).filter((s) => s.waiting))
      .toHaveLength(4);
    expect(launches).toEqual([2, 3, 4, 7, 11]);
    const first = await byNumber(1);
    expect(first).toMatchObject({
      status: "preparation-failed",
      error: expect.stringContaining("Setup failed before launch"),
    });
    const second = await byNumber(2);
    const third = await byNumber(3);
    const retry = (s: typeof first) =>
      post("/api/stints", {
        workItem: "first",
        ticket: s.ticket,
        retryStintId: s.id,
        conversational: true,
      });
    expect((await post(`/api/stints/${third.id}/interrupt`)).status).toBe(202);
    await expect
      .poll(async () => activeStints(await item()).find((s) => s.id === third.id)?.turnStopped)
      .toBe(true);
    expect((await retry(first)).status).toBe(409);
    expect((await post(`/api/stints/${second.id}/finish`)).status).toBe(202);
    await expect.poll(async () => (await byNumber(2)).status).toBe("finished");
    expect((await byNumber(2)).ticketMerge).toBeUndefined();
    expect((await byNumber(2)).checkpointCommit).toBeTruthy();
    expect((await retry(third)).status).toBe(409);
    expect(
      (await post(`/api/stints/${third.id}/replies`, { id: "continue", text: "Continue 03" }))
        .status,
    ).toBe(202);
    await expect
      .poll(async () =>
        activeStints(await item())
          .find((s) => s.id === third.id)
          ?.events.some((e) => e.type === "message" && e.text === "Resumed 03"),
      )
      .toBe(true);
    expect((await byNumber(3)).checkpointCommit).toBeNull();
    expect(launches).toEqual([2, 3, 4, 7, 11]);
    const race = await Promise.all([retry(first), retry(second), retry(first)]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    await expect.poll(async () => activeStints(await item())).toHaveLength(5);
    const current = await item();
    expect(current.nextStart?.scope).toEqual({ ...scope, round: 1 });
    expect(launches).toHaveLength(6);
    const winner = required(activeStints(current).find((s) => s.ticket === 1 || s.ticket === 2));
    expect(winner.brief.prompt).toContain(
      winner.ticket === 1 ? "Setup failed before launch" : "Done",
    );
    expect((await retry(winner.ticket === 1 ? second : first)).status).toBe(409);
  } finally {
    await server?.stop();
    install.mockRestore();
    await rm(parent, { recursive: true, force: true });
  }
}, 45000);

test("a failed dependency install is reported after a successful ticket retry", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-install-retry-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  const install = vi.spyOn(git, "installWorktreeDependencies");
  try {
    await graphFixture(root);
    install.mockImplementationOnce(async (path) => {
      await writeFile(join(path, "keep-me.txt"), "uncommitted work");
      throw new Error("install failed");
    });
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: createFakeAgentLauncher(
        [{ type: "write", path: issue("first", 1), content: graphTicket(1, "resolved") }],
        [handoff],
      ),
    });
    const { post, item, verified } = graphRequests(server.app);
    expect(
      (
        await post("/api/work-items/first/sequence/resume", {
          scope: { kind: "ticket", ticket: 1 },
        })
      ).status,
    ).toBe(202);
    await expect
      .poll(async () => (await item()).stints.find((s) => s.ticket === 1)?.status)
      .toBe("preparation-failed");
    const failed = required((await item()).stints.find((s) => s.ticket === 1));
    const failedTree = required(failed.worktree);
    const response = await post("/api/stints", {
      workItem: "first",
      ticket: 1,
      retryStintId: failed.id,
      conversational: true,
    });
    expect(response.status, await response.text()).toBe(201);
    await verified(1);
    const retry = required((await item()).stints.find((s) => s.ticket === 1 && s.id !== failed.id));
    expect(retry.ticketMerge).toMatchObject({
      state: "verified",
      retainedAttempts: [{ stintId: failed.id, ...failedTree, reason: "merge" }],
    });
    expect((await lstat(failedTree.path)).isDirectory()).toBe(true);
    expect(await readFile(join(failedTree.path, "keep-me.txt"), "utf8")).toBe("uncommitted work");
  } finally {
    install.mockRestore();
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
});

test("an unresolved ticket remains paused after its last peer merges", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-ended-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    const { tree } = await graphFixture(root);
    const launches: number[] = [];
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: (options) => {
        const n = Number(options.prompt.match(/first\/issues\/(\d+)-/)?.[1]);
        launches.push(n);
        const resolve: FakeAgentStep = {
          type: "write",
          path: issue("first", n),
          content: graphTicket(n, "resolved"),
        };
        if (launches.length === 1)
          return createFakeAgentLauncher(
            [resolve],
            [
              { type: "write", path: issue("first", 1), content: graphTicket(1) },
              { type: "write", path: "partial.txt", content: "partial work" },
              handoff,
            ],
          )(options);
        return createFakeAgentLauncher([resolve], [handoff])(options);
      },
    });
    const { app } = server;
    const { post, item, verified } = graphRequests(app);
    const resume = "/api/work-items/first/sequence/resume";
    expect((await post(resume, { scope: { kind: "round" } })).status).toBe(202);
    await expect
      .poll(async () => (await item()).stints.filter((s) => s.ticketMerge?.state === "verified"))
      .toHaveLength(4);
    expect((await item()).sequence).toEqual({ state: "paused", reason: "stint-ended", ticket: 1 });
    expect(launches).toEqual([1, 2, 3, 4, 7]);
    const first = required((await item()).stints.find((s) => s.ticket === 1));
    expect(first.ticketMerge).toBeUndefined();
    expect(command(tree.path, "show", `HEAD:${issue("first", 1)}`)).toContain("ready-for-agent");
    // 09 is eligible, but outside the frozen round. A new round authorizes 09 only for automatic dispatch.
    expect((await post(resume, { scope: { kind: "round" } })).status).toBe(202);
    await verified(9);
    expect(launches).toEqual([1, 2, 3, 4, 7, 9]);
    expect(
      (
        await post("/api/stints", {
          workItem: "first",
          ticket: 1,
          retryStintId: first.id,
          conversational: true,
        })
      ).status,
    ).toBe(201);
    await expect
      .poll(async () => (await item()).sequence)
      .toEqual({ state: "paused", reason: "round-done", round: 2 });
    expect(launches).toEqual([1, 2, 3, 4, 7, 9, 1]);
    expect(command(tree.path, "show", "HEAD:partial.txt")).toBe("partial work");
    command(tree.path, "merge-base", "--is-ancestor", required(first.checkpointCommit), "HEAD");
  } finally {
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
}, 45000);

test("Implement collects the limited run, retry and failed resolver only after both merges", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-gate-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    const { tree } = await graphFixture(root);
    for (let n = 3; n <= graph.length; n++)
      await writeFile(join(tree.path, issue("first", n)), graphTicket(n, "resolved"));
    await writeFile(join(tree.path, "shared.txt"), "base\n");
    command(tree.path, "add", ".");
    command(tree.path, "commit", "-qm", "Previously resolved tickets");
    const question = (text: string): FakeAgentStep => ({
      type: "message",
      text: `## Where I stopped\nDone\n## Unresolved\n${text}\n## Suggested next\nReview`,
    });
    const resolve = (n: number): FakeAgentStep => ({
      type: "write",
      path: issue("first", n),
      content: graphTicket(n, "resolved"),
    });
    const agents = [
      createFakeAgentLauncher([resolve(1)], [question("First?")]),
      createFakeAgentLauncher(
        [{ type: "write", path: "GLOSSARY.md", content: "Original attempt" }],
        [question("Earlier?")],
      ),
      createFakeAgentLauncher([{ type: "write", path: "shared.txt", content: "ticket\n" }], [], {
        afterTurnRequests: [
          [resolve(2), { type: "write", path: "AGENTS.md", content: "Retry" }],
          [question("Retry?")],
        ],
      }),
      createFakeAgentLauncher(
        [{ type: "write", path: "shared.txt", content: "partial\n" }],
        [question("Which version?")],
      ),
    ];
    let launches = 0;
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: (options) => required(agents[launches++])(options),
    });
    const { app } = server;
    const { post, item, verified, waiting, byTicket, finish } = graphRequests(app);
    const close = "/api/work-items/first/close-stage";
    const approve = "/api/work-items/first/gates/implement/approve";
    const preview = async () => (await app.request(close)).json();
    const blocked = async () => {
      expect((await preview()).canClose).toBe(false);
      expect(
        (await post(close, { decisions: {}, previewHashes: {}, unresolvedConfirmed: true })).status,
      ).toBe(409);
      expect((await post(approve, { confirmUnresolved: true })).status).toBe(409);
      expect((await item()).stage).toBe("implement");
    };
    expect(
      (
        await post("/api/work-items/first/sequence/resume", {
          scope: { kind: "ticket", ticket: 1 },
        })
      ).status,
    ).toBe(202);
    await verified(1);
    const first = required(await byTicket(1));
    await blocked();
    const status = (value: string) =>
      writeFile(join(tree.path, issue("first", 2)), graphTicket(2, value));
    await status("resolved");
    await blocked();
    await status("ready-for-agent");
    const second = await post("/api/work-items/first/sequence/resume", {
      scope: { kind: "ticket", ticket: 2 },
    });
    expect(second.status, await second.text()).toBe(202);
    await waiting(2);
    const earlier = required(await byTicket(2));
    expect((await post(`/api/stints/${earlier.id}/finish`)).status).toBe(202);
    await expect.poll(async () => (await byTicket(2))?.checkpointCommit).toBeTruthy();
    await status("resolved");
    await blocked();
    await status("ready-for-agent");
    const retried = await post("/api/stints", {
      workItem: "first",
      agent: "codex",
      ticket: 2,
      conversational: true,
      retryStintId: earlier.id,
    });
    expect(retried.status, await retried.text()).toBe(201);
    await waiting(2);
    const retry = required(await byTicket(2));
    const priorTree = required(earlier.worktree);
    await writeFile(join(priorTree.path, "keep.txt"), "developer edit");
    await writeFile(join(tree.path, "shared.txt"), "concurrent\n");
    command(tree.path, "commit", "-qam", "Concurrent work");
    await finish(2);
    await expect
      .poll(async () => (await item()).sequence)
      .toMatchObject({
        reason: "merge-blocked",
        conflict: { resolution: { state: "failed" } },
      });
    const resolver = required((await item()).stints.find((s) => s.cause?.ticketResolution));
    await blocked();
    await writeFile(join(tree.path, "shared.txt"), "combined\n");
    command(tree.path, "commit", "-qam", "Manual resolution");
    expect(await (await post(`/api/stints/${retry.id}/ticket-merge/verify`)).json()).toEqual({
      verified: true,
    });
    expect((await item()).stints.find((s) => s.id === retry.id)?.ticketMerge).toMatchObject({
      state: "verified",
      retainedAttempts: [{ stintId: earlier.id, ...priorTree, reason: "untracked" }],
    });
    expect((await lstat(join(priorTree.path, "keep.txt"))).isFile()).toBe(true);
    const result = await preview();
    const unresolvedItems = [
      { stintId: first.id, unresolved: "First?" },
      { stintId: earlier.id, unresolved: "Earlier?" },
      { stintId: retry.id, unresolved: "Retry?" },
      { stintId: resolver.id, unresolved: "Which version?" },
    ];
    expect(result).toMatchObject({ canClose: true, blockers: [], unresolvedItems });
    expect(result.proposals).toHaveLength(2);
    expect(result.proposals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stintId: earlier.id, path: "GLOSSARY.md" }),
        expect.objectContaining({ stintId: retry.id, path: "AGENTS.md" }),
      ]),
    );
    const snapshot = (await (await app.request("/api/project")).json()) as ProjectSnapshot;
    expect(snapshot.attentionItems.filter((entry) => entry.kind === "gate-ready")).toHaveLength(1);
    expect(snapshot.workItems[0].stages.implement.approved).toBeUndefined();
    expect(snapshot.workItems[0].reviewDecisions).toEqual([]);
    expect(launches).toBe(4);
    expect(
      (await post(approve, { confirmUnresolved: true, confirmedUnresolvedItems: unresolvedItems }))
        .status,
    ).toBe(409);
    expect(
      (
        await post(close, {
          decisions: {},
          previewHashes: {},
          unresolvedConfirmed: true,
          confirmedUnresolvedItems: unresolvedItems.slice(1),
        })
      ).status,
    ).toBe(409);
    expect((await item()).stage).toBe("implement");
    const proposals = (await item()).memoryProposals;
    expect(proposals).toHaveLength(2);
    const glossary = required(proposals?.find((p) => p.path === "GLOSSARY.md"));
    expect(glossary.stintId).toBe(earlier.id);
    expect(
      (
        await post("/api/work-items/first/memory-proposals/decision", {
          id: glossary.id,
          status: "rejected",
        })
      ).ok,
    ).toBe(true);
    expect(command(tree.path, "ls-files", "GLOSSARY.md")).toBe("");
    expect(command(tree.path, "show", "HEAD:AGENTS.md")).toBe("Retry");
    const rewritten = command(tree.path, "commit-tree", "HEAD^{tree}", "-m", "Drop merge history");
    command(tree.path, "update-ref", "HEAD", rewritten);
    await blocked();
  } finally {
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
}, 45000);

test("a committed status edit cannot release a dependant of a ticket beyond capacity", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-status-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    const { tree } = await graphFixture(root);
    for (const n of [5, 6, 7])
      await writeFile(
        join(tree.path, issue("first", n)),
        content(n, "ready-for-agent").replace("by: 01", "by: 06"),
      );
    command(tree.path, "commit", "-qam", "Six independent");
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: (options) => {
        const n = Number(options.prompt.match(/first\/issues\/(\d+)-/)?.[1]);
        return createFakeAgentLauncher([], [], {
          afterTurnRequests: [
            [{ type: "write", path: issue("first", n), content: content(n, "resolved") }],
            [handoff],
          ],
        })(options);
      },
    });
    const { post, waiting, finish, verified, byTicket } = graphRequests(server.app);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "all" } })).status,
    ).toBe(202);
    await waiting(5);
    await writeFile(join(tree.path, issue("first", 6)), content(6, "resolved"));
    command(tree.path, "commit", "-qam", "Status only");
    await finish(1);
    await verified(1);
    expect(
      (
        await post("/api/stints", {
          workItem: "first",
          ticket: 7,
          agent: "codex",
          conversational: true,
        })
      ).status,
    ).toBe(409);
    expect(await byTicket(7)).toBeUndefined();
  } finally {
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
}, 45000);

test("retrying a failed start uses a peer's latest permission and keeps the round", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-permission-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  const install = vi.spyOn(git, "installWorktreeDependencies");
  const processes = vi.spyOn(systemProcesses, "read").mockReturnValue([]);
  try {
    const { tree } = await graphFixture(root);
    for (let n = 3; n <= graph.length; n++)
      await writeFile(join(tree.path, issue("first", n)), graphTicket(n, "resolved"));
    command(tree.path, "commit", "-qam", "Two remaining");
    install.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Preparation failed"));
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: createFakeAgentLauncher([], [], { settingsControls: true }),
    });
    const { post, item, waiting, byTicket } = graphRequests(server.app);
    expect(
      (await post("/api/work-items/first/permission-level", { permissionLevel: "autonomous" })).ok,
    ).toBe(true);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "round" } })).status,
    ).toBe(202);
    await waiting(1);
    await expect.poll(async () => (await item()).nextStart?.state).toBe("failed");
    const prior = required((await item()).nextStart);
    expect(prior.settings.permissionLevel).toBe("autonomous");
    expect((await item()).sequence).toMatchObject({ reason: "start-failed", ticket: 2 });
    const first = required(await byTicket(1));
    expect(
      (await post(`/api/stints/${first.id}/settings`, { setting: "permissionLevel", value: "ask" }))
        .status,
    ).toBe(202);
    expect(
      (await post(`/api/stints/${first.id}/settings`, { setting: "model", value: "model-b" }))
        .status,
    ).toBe(202);
    const retry = await post("/api/work-items/first/next-start/retry");
    expect(retry.status, await retry.text()).toBe(202);
    await waiting(2);
    const current = await item();
    expect(current.nextStart?.scope).toEqual(prior.scope);
    expect(current.nextStart?.settings.model).toBe("model-b");
    expect(activeStints(current).find((s) => s.ticket === 2)?.brief.permissionLevel).toBe("ask");
  } finally {
    await server?.stop();
    install.mockRestore();
    processes.mockRestore();
    await rm(parent, { recursive: true, force: true });
  }
}, 45000);

test("a retry merge failure preserves the previous checkpoint and worktree", async () => {
  const parent = await mkdtemp(join(tmpdir(), "ticket-retry-merge-failure-"));
  const root = join(parent, "project");
  let server: ReturnType<typeof createProjectServer> | undefined;
  const spy = vi.spyOn(git, "mergeTicket");
  try {
    await graphFixture(root);
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: (options) => {
        const n = Number(options.prompt.match(/first\/issues\/(\d+)-/)?.[1]);
        return n === 1
          ? createFakeAgentLauncher([
              { type: "write", path: "saved.txt", content: "saved" },
              { type: "error", message: "failed" },
            ])(options)
          : createFakeAgentLauncher([], [], { afterTurnRequests: [[handoff]] })(options);
      },
    });
    const { post, byTicket, waiting } = graphRequests(server.app);
    expect(
      (await post("/api/work-items/first/sequence/resume", { scope: { kind: "all" } })).status,
    ).toBe(202);
    await waiting(7);
    await expect.poll(async () => (await byTicket(1))?.status).toBe("failed");
    const failed = required(await byTicket(1));
    const source = required(failed.worktree);
    const checkpoint = required(failed.checkpointCommit);
    spy.mockRejectedValueOnce(new Error("merge failed"));
    const response = await post("/api/stints", {
      workItem: "first",
      ticket: 1,
      conversational: true,
      retryStintId: failed.id,
    });
    expect(response.status, await response.text()).toBe(503);
    expect((await byTicket(1))?.status).toBe("preparation-failed");
    expect(command(source.path, "rev-parse", "HEAD")).toBe(checkpoint);
    expect(command(source.path, "show", "HEAD:saved.txt")).toBe("saved");
    expect(command(root, "branch", "--list", source.branch)).toContain(source.branch);
  } finally {
    spy.mockRestore();
    await server?.stop();
    await rm(parent, { recursive: true, force: true });
  }
}, 45000);

test.each([false, true, "legacy"] as const)(
  "an unresolved retry preserves work and retries safely (developer resolves: %s)",
  async (developerResolves) => {
    const parent = await mkdtemp(join(tmpdir(), "ticket-retry-unresolved-"));
    const root = join(parent, "project");
    let server: ReturnType<typeof createProjectServer> | undefined;
    try {
      const { tree } = await graphFixture(root);
      await writeFile(join(tree.path, "shared.txt"), "base\n");
      command(tree.path, "add", "shared.txt");
      command(tree.path, "commit", "-qm", "base");
      let attempts = 0;
      server = createProjectServer(root, join(root, "web"), {
        launchAgent: (options) => {
          const n = Number(options.cwd.match(/\.ticket-(\d+)-/)?.[1]);
          if (n === 1) attempts++;
          if (n === 1 && attempts === 1)
            return createFakeAgentLauncher([
              { type: "write", path: "shared.txt", content: "one\n" },
              { type: "error", message: "first failed" },
            ])(options);
          const steps: FakeAgentStep[] =
            n === 7
              ? [{ type: "write", path: "shared.txt", content: "seven\n" }]
              : n === 1 && attempts === 3 && developerResolves !== true
                ? [{ type: "write", path: "shared.txt", content: "combined\n" }]
                : [];
          return createFakeAgentLauncher(steps, [], {
            // The developer's commit already resolves the ticket, so its retry ends after one turn.
            afterTurnRequests:
              n === 1 && attempts === 3 && developerResolves === true
                ? [[handoff]]
                : [
                    [
                      {
                        type: "write",
                        path: issue("first", n),
                        content: graphTicket(n, "resolved"),
                      },
                    ],
                    [handoff],
                  ],
          })(options);
        },
      });
      const { post, item, byTicket, waiting, finish, verified } = graphRequests(server.app);
      expect(
        (await post("/api/work-items/first/sequence/resume", { scope: { kind: "all" } })).status,
      ).toBe(202);
      await waiting(7);
      await expect.poll(async () => (await byTicket(1))?.status).toBe("failed");
      const original = required(await byTicket(1));
      await finish(7);
      await verified(7);
      await waiting(9);
      await finish(2);
      await verified(2);
      const retry = (id: string) =>
        post("/api/stints", {
          workItem: "first",
          ticket: 1,
          conversational: true,
          retryStintId: id,
        });
      expect((await retry(original.id)).status).toBe(201);
      await waiting(1);
      const conflicted = required(activeStints(await item()).find((s) => s.ticket === 1));
      await finish(1);
      await expect.poll(async () => (await byTicket(1))?.status).toBe("failed");
      const failed = required(await byTicket(1));
      expect(failed.id).toBe(conflicted.id);
      expect(failed.checkpointCommit).toBeNull();
      expect(JSON.stringify(failed.errorMessage ?? failed.error)).toContain("shared.txt");
      const path = required(failed.worktree).path;
      if (developerResolves === "legacy") {
        const logPath = join(root, ".stintwork/local/stints", `${failed.id}.jsonl`);
        const entries = (await readFile(logPath, "utf8"))
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        const legacy = entries
          .filter((entry) => entry.type !== "ticket_retry_conflict")
          .map((entry) =>
            entry.type === "ended" ? { ...entry, status: "preparation-failed" } : entry,
          );
        await writeFile(logPath, `${legacy.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
      }
      let resolvedCommit = "";
      if (developerResolves === true) {
        await writeFile(join(path, "shared.txt"), "developer resolution\n");
        command(path, "add", "-A");
        command(path, "commit", "-qm", "developer resolution");
        resolvedCommit = command(path, "rev-parse", "HEAD");
      }
      expect((await retry(failed.id)).status).toBe(201);
      if (developerResolves === true) {
        await verified(1);
        const next = required(await byTicket(1));
        expect(next.id).not.toBe(failed.id);
        expect(next.retryConflict).toBeUndefined();
        command(tree.path, "merge-base", "--is-ancestor", resolvedCommit, "HEAD");
        expect(await readFile(join(tree.path, "shared.txt"), "utf8")).toBe(
          "developer resolution\n",
        );
      } else {
        await waiting(1);
        const next = required(activeStints(await item()).find((s) => s.ticket === 1));
        expect(next.retryConflict?.tip).toBe(original.checkpointCommit);
        await finish(1);
        await verified(1);
      }
      expect(await lstat(path)).toBeDefined();
    } finally {
      await server?.stop();
      await rm(parent, { recursive: true, force: true });
    }
  },
  60000,
);
