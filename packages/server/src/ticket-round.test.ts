// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createFakeAgentLauncher, type FakeAgentStep } from "@stintwork/agents/testing";
import { activeStints, pendingStintPermissions, type ProjectSnapshot } from "@stintwork/core";
import * as git from "@stintwork/git";
import { expect, test, vi } from "vitest";
import { createProjectServer } from "./index.js";
import { ticketMergeQueue } from "./ticket-merge.js";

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

const members = [1, 2, 3, 4, 5, 6];
const issue = (slug: string, n: number) =>
  `.scratch/${slug}/issues/${String(n).padStart(2, "0")}-work.md`;
const content = (n: number, status: string) =>
  `# Work ${n}\nStatus: ${status}\nBlocked by: ${n === 7 ? "01" : "none"}\n`;
const handoff: FakeAgentStep = {
  type: "message",
  text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nReview",
};

test.each(["clean", "conflict"])(
  "a frozen round refills before merging and keeps completion order (%s)",
  async (scenario) => {
    const parent = await mkdtemp(join(tmpdir(), "ticket-round-"));
    const root = join(parent, "project");
    // Keep a further eligible member in reserve when the first merge conflicts.
    const authorized = scenario === "clean" ? members : [...members, 8, 9, 10];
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
        for (const n of [...authorized, 7])
          await write(issue(slug, n), content(n, "ready-for-agent"));
      }
      command(root, "add", ".");
      command(root, "commit", "-qm", "Fixture");
      const main = command(root, "rev-parse", "HEAD");
      const tree = await git.ensureWorktree(root, "first");
      const launched: number[] = [];
      server = createProjectServer(root, join(root, "web"), {
        launchAgent: (options) => {
          const n = Number(options.prompt.match(/first\/issues\/(\d+)-/)?.[1]);
          if (!n) return createFakeAgentLauncher([])(options);
          launched.push(n);
          if (scenario === "clean" && (n === 1 || n === 6))
            return createFakeAgentLauncher([], [handoff])(options);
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
          if (scenario === "conflict" && n === 1)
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
          scope: { kind: "round", tickets: authorized },
        });
      expect((await Promise.all([authorize(), authorize()])).map((r) => r.status).sort()).toEqual([
        202, 409,
      ]);
      await expect.poll(() => launched).toEqual([1, 2, 3, 4, 5]);
      await expect
        .poll(async () => activeStints(await item()).filter((s) => s.waiting))
        .toHaveLength(3);
      const first = await item();
      expect(first.nextStart?.scope).toEqual({ kind: "round", tickets: authorized, round: 1 });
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
      if (scenario === "clean") {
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
        if (scenario === "clean" && (n === 1 || n === 6)) {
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
      expect(activeStints(await item())).toHaveLength(5);
      expect((await manual(1)).status).toBe(409);
      expect(
        (
          await post(`/api/stints/${byTicket(2).id}/permissions/${permission.requestId}`, {
            optionId: "allow",
            attemptId: permission.attemptId,
          })
        ).status,
      ).toBe(200);
      await expect.poll(async () => activeStints(await item()).every((s) => s.waiting)).toBe(true);
      await Promise.all([finish(4), finish(3)]);
      await expect
        .poll(async () => (await item()).stints.filter((s) => s.ticketMerge?.state === "pending"))
        .toHaveLength(3);
      expect(spy).toHaveBeenCalledTimes(1);
      expect((await manual(1)).status).toBe(409);
      if (scenario === "conflict") {
        await expect
          .poll(async () => activeStints(await item()).find((s) => s.ticket === 9)?.waiting)
          .toBe(true);
        expect(launched).toEqual([...members, 8, 9]);
      }
      release();
      if (scenario === "conflict") {
        await expect
          .poll(async () => (await item()).sequence)
          .toMatchObject({ reason: "merge-blocked", ticket: 1, paths: ["shared.txt"] });
        await finish(6);
        await expect
          .poll(async () => (await item()).stints.filter((s) => s.ticketMerge?.state === "pending"))
          .toHaveLength(3);
        expect((await item()).sequence).toMatchObject({ reason: "merge-blocked", ticket: 1 });
        expect(activeStints(await item())).toHaveLength(4);
        expect((await manual(10)).status).toBe(409);
        expect(launched).toEqual([...members, 8, 9]);
        expect(spy).toHaveBeenCalledTimes(1);
        return;
      }
      await expect
        .poll(async () => (await item()).stints.filter((s) => s.ticketMerge?.state === "verified"))
        .toHaveLength(3);
      expect((await manual(7)).status).toBe(409);
      await Promise.all([finish(2), finish(5), finish(6)]);
      await expect
        .poll(async () => (await item()).sequence)
        .toEqual({ state: "paused", reason: "round-done", round: 1 });
      const result = await item();
      expect(launched).toEqual(members);
      expect(result.stints).toHaveLength(6);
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
      await server?.stop();
      spy.mockRestore();
      await rm(parent, { recursive: true, force: true });
    }
  },
  45000,
);
