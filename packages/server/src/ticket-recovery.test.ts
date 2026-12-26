// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAgentRegistry, createCodexAgent, prepareAgent } from "@stintwork/agents";
import {
  activeStints,
  pendingStintPermissions,
  type ProjectSnapshot,
  type Stint,
  type StintLogEntry,
} from "@stintwork/core";
import * as git from "@stintwork/git";
import { expect, test, vi } from "vitest";
import { verifyRecordedAgent } from "../../agents/src/adapter-cache.js";
import { adapterCacheFixture } from "../../agents/test/adapter-cache-fixture.js";
import { createProjectServer } from "./index.js";
import { readStartIntent, writeStartIntent } from "./next-start.js";

function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Missing ticket evidence");
  return value;
}

// A separate ACP process per launch. Keep a permission open on 02 and on
// the work item branch. Report the actual load, mode and prompt requests.
const adapter = String.raw`
import {createInterface} from "node:readline";
import {appendFileSync, writeFileSync} from "node:fs";
let cwd, waiting, asked = false;
const send = value => process.stdout.write(JSON.stringify({jsonrpc:"2.0", ...value})+"\n");
for await (const line of createInterface({input:process.stdin})) {
  const {method, params, id, result} = JSON.parse(line);
  if (method === "session/new" || method === "session/load") cwd = params.cwd;
  if (method && cwd) appendFileSync(process.env.TRACE,JSON.stringify({method,cwd,params,pid:process.pid})+"\n");
  if (id === "decision") {
    appendFileSync(process.env.TRACE,JSON.stringify({method:"decision",cwd,params:result,pid:process.pid})+"\n");
    if (result?.outcome?.optionId === "allow" && cwd.endsWith("/first")) writeFileSync("shared.txt","combined\n");
    send({id:waiting,result:{stopReason:"end_turn"}});
  } else if (method === "initialize")
    send({id,result:{protocolVersion:1,agentCapabilities:{loadSession:true,sessionCapabilities:{additionalDirectories:{}}},authMethods:[]}});
  else if (method === "session/new" || method === "session/load")
    send({id,result:{sessionId:"session:"+cwd,modes:{currentModeId:"agent",availableModes:["agent","workspace-write","read-only"].map(id=>({id,name:id}))}}});
  else if (method === "session/prompt") {
    if (!asked && (cwd.includes(".ticket-02-") || cwd.endsWith("/first"))) {
      asked=true;
      waiting=id;
      send({method:"session/request_permission",id:"decision",params:{sessionId:params.sessionId,toolCall:{toolCallId:"edit",title:"Edit"},options:[{optionId:"allow",name:"Allow",kind:"allow_once"}]}});
      continue;
    }
    send({method:"session/update",params:{sessionId:params.sessionId,update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text:"## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nReview"}}}});
    send({id,result:{stopReason:"end_turn"}});
  } else if (id !== undefined) send({id,result:{}});
}`;

const command = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
const issue = (n: number) => `.scratch/first/issues/0${n}-work.md`;
const content = (n: number, status = "ready-for-agent") =>
  `# Work ${n}\nStatus: ${status}\nBlocked by: ${n === 7 ? "01" : "none"}\n`;

async function fixture(numbers: number[]) {
  const cache = await adapterCacheFixture("codex", adapter);
  const root = cache.options.cwd;
  const env = { ...cache.options.env, TRACE: join(cache.root, "trace") };
  const selected = await prepareAgent(cache.options);
  const agent = createCodexAgent({ env });
  agent.detectAvailability = async () => ({
    available: true,
    canStart: true,
    checkedAt: new Date().toISOString(),
  });
  agent.prepare = async () => selected;
  agent.verifyRecovery = (launch, cwd) =>
    verifyRecordedAgent(launch, { ...cache.options, cwd, env });
  command(root, "init", "-q", "-b", "main");
  command(root, "config", "user.name", "Test");
  command(root, "config", "user.email", "test@example.invalid");
  for (const dir of ["web", ".scratch/first/issues", ".stintwork"])
    await mkdir(join(root, dir), { recursive: true });
  await writeFile(join(root, "web/index.html"), "Test");
  await writeFile(join(root, "shared.txt"), "base\n");
  await writeFile(join(root, ".stintwork/config"), "permissionLevel: ask\n");
  await writeFile(join(root, ".scratch/first/spec.md"), "# First");
  await writeFile(
    join(root, ".scratch/first/workflow.yaml"),
    "workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n",
  );
  for (const number of numbers) await writeFile(join(root, issue(number)), content(number));
  command(root, "add", ".");
  command(root, "commit", "-qm", "fixture");
  const tree = (await git.ensureWorktree(root, "first")).path;
  const head = (cwd = tree) => command(cwd, "rev-parse", "HEAD");
  const start = () =>
    createProjectServer(root, join(root, "web"), { agentRegistry: createAgentRegistry([agent]) });
  let server = start();
  const post = (url: string, body: unknown) =>
    server.app.request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const project = async (): Promise<ProjectSnapshot> =>
    (await server.app.request("/api/project")).json();
  const item = async () => (await project()).workItems[0];
  const open = async () => activeStints(await item());
  const verified = async (n: number) =>
    expect
      .poll(
        async () =>
          (await item()).stints.find((s) => s.ticket === n && s.ticketMerge)?.ticketMerge?.state,
      )
      .toBe("verified");
  const log = (id: string) => join(root, ".stintwork/local/stints", `${id}.jsonl`);
  return {
    root,
    tree,
    head,
    post,
    project,
    item,
    open,
    verified,
    agent,
    async authorize(scope: unknown) {
      expect((await post("/api/work-items/first/sequence/resume", { scope })).status).toBe(202);
    },
    async finish(s: Stint) {
      const n = Number(s.ticket);
      await writeFile(join(s.worktree.path, issue(n)), content(n, "resolved"));
      expect((await post(`/api/stints/${s.id}/finish`, {})).status).toBe(202);
      await verified(n);
    },
    async trace(): Promise<
      {
        method: string;
        cwd: string;
        pid: number;
        params: { sessionId: string; prompt: { text: string }[]; modeId: string };
      }[]
    > {
      return (await readFile(env.TRACE, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
    },
    async truncate(id: string, type: StintLogEntry["type"]) {
      const lines = (await readFile(log(id), "utf8")).trim().split("\n");
      const cut = lines.map((line) => JSON.parse(line).type).lastIndexOf(type);
      expect(cut).toBeGreaterThan(0);
      await writeFile(log(id), `${lines.slice(0, cut).join("\n")}\n`);
    },
    async restart(edit?: () => Promise<void>) {
      await server.stop();
      await edit?.();
      server = start();
      await project();
    },
    async close() {
      await server.stop();
      await rm(cache.root, { recursive: true, force: true });
    },
  };
}

test("two restarts keep five places, the original sessions and a frozen round", async () => {
  const f = await fixture([1, 2, 3, 4, 5, 6, 7]);
  try {
    await f.authorize({ kind: "round" });
    await expect.poll(async () => (await f.open()).filter((s) => s.waiting)).toHaveLength(4);
    const initial = await f.open();
    const second = required(initial.find((s) => s.ticket === 2));
    const saved = pendingStintPermissions(second)[0];
    expect(saved.binding).toBe("live");
    const original = await f.item();
    const verify = required(f.agent.verifyRecovery);
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    f.agent.verifyRecovery = async (...args) => {
      await hold;
      return verify(...args);
    };
    await f.restart(async () => {
      const intent = required(readStartIntent(f.root, "first"));
      writeStartIntent(f.root, { ...intent, state: "starting", stintId: undefined });
    });
    const answer = (request: typeof saved) =>
      f.post(`/api/stints/${second.id}/permissions/${request.requestId}`, {
        attemptId: request.attemptId,
        optionId: "allow",
      });
    try {
      expect(
        pendingStintPermissions(required((await f.open()).find((s) => s.id === second.id)))[0]
          .binding,
      ).toBe("reconnecting");
      expect((await answer(saved)).status).toBe(409);
    } finally {
      release();
    }
    for (const iteration of [1, 2]) {
      if (iteration === 2) await f.restart();
      await expect
        .poll(async () => (await f.open()).filter((s) => s.recovery?.state === "resumed"))
        .toHaveLength(5);
      const after = await f.open();
      for (const s of initial) {
        const current = required(after.find((a) => a.id === s.id));
        expect(current).toMatchObject({
          ticket: s.ticket,
          worktree: s.worktree,
          brief: s.brief,
          recovery: { launch: s.recovery?.launch, sessionId: s.recovery?.sessionId },
        });
        expect(current.recovery?.attempt?.id).not.toBe(s.recovery?.attempt?.id);
        expect(f.head(s.worktree.path)).toBe(s.baseCommit);
        const requests = (await f.trace()).filter((r) => r.cwd === s.worktree.path);
        expect(requests.filter((r) => r.method === "session/new")).toHaveLength(1);
        const loads = requests.filter((r) => r.method === "session/load");
        expect(loads).toHaveLength(iteration);
        expect(loads.every((r) => r.params.sessionId === s.recovery?.sessionId)).toBe(true);
        expect(
          requests.filter(
            (r) =>
              r.method === "session/prompt" && r.params.prompt[0].text.startsWith("/implement"),
          ),
        ).toHaveLength(1);
      }
      expect((await f.item()).nextStart).toEqual(original.nextStart);
      const modes = (await f.trace()).filter((r) => r.method === "session/set_mode");
      expect(modes).toHaveLength(5 * (1 + iteration));
      expect(modes.every((r) => r.params.modeId === "read-only")).toBe(true);
    }
    const live = pendingStintPermissions(
      required((await f.open()).find((s) => s.id === second.id)),
    )[0];
    expect((await answer(saved)).status).toBe(409);
    expect((await f.trace()).filter((r) => r.method === "decision")).toEqual([]);
    expect((await answer(live)).status).toBe(200);
    const restored = (await f.trace()).filter(
      (r) => r.method === "session/load" && r.cwd === second.worktree.path,
    );
    await expect
      .poll(async () => (await f.trace()).filter((r) => r.method === "decision"))
      .toEqual([
        expect.objectContaining({
          cwd: second.worktree.path,
          pid: required(restored.at(-1)).pid,
          params: { outcome: { outcome: "selected", optionId: "allow" } },
        }),
      ]);
    await f.finish(required(initial.find((s) => s.ticket === 1)));
    await expect
      .poll(async () => (await f.open()).map((s) => s.ticket).sort())
      .toEqual([2, 3, 4, 5, 6]);
    expect((await f.item()).stints.map((s) => s.ticket).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  } finally {
    await f.close();
  }
}, 45000);

test("replay credits a landed tip, drains the remaining results in completion order and keeps a failure paused", async () => {
  const f = await fixture([1, 3, 4, 5, 7]);
  const merges = vi.spyOn(git, "mergeTicket");
  const checkpoints = vi.spyOn(git, "createCheckpoint");
  try {
    await f.authorize({ kind: "round" });
    await expect.poll(async () => (await f.open()).filter((s) => s.waiting)).toHaveLength(4);
    const open = await f.open();
    const byTicket = (n: number) => required(open.find((s) => s.ticket === n));
    const order = [4, 1, 3];
    // Keep these trees until the fixture rewinds to the pre-cleanup state.
    const keep = (n: number) => join(byTicket(n).worktree.path, ".stintwork/local/keep");
    for (const number of order) {
      await writeFile(keep(number), "preserve");
      await f.finish(byTicket(number));
    }
    // Reject the last ticket's replacement process so ADR 0012 checkpoints
    // its private edit and leaves the failure paused through the next restart.
    const failed = byTicket(5);
    await writeFile(join(failed.worktree.path, "partial.txt"), "partial");
    f.agent.verifyRecovery = async () => {
      throw new Error("Recorded executable unavailable");
    };
    await f.restart();
    await expect
      .poll(async () => (await f.item()).stints.find((s) => s.id === failed.id)?.status)
      .toBe("interrupted");
    const before = await f.item();
    const firstTip = required(before.stints.find((s) => s.ticket === 4)?.checkpointCommit);
    for (const n of order) {
      const record = required(before.stints.find((s) => s.ticket === n));
      expect(record.ticketMerge).toMatchObject({ state: "verified", retained: "ignored" });
      expect(record.worktree).toEqual(byTicket(n).worktree);
      expect(record.handoff?.stoppedAt).toBe("Done");
    }
    const failureTip = f.head(failed.worktree.path);
    merges.mockClear();
    checkpoints.mockClear();
    // Replay the durable state after Git landed 04 but before the log append.
    await f.restart(async () => {
      command(f.tree, "reset", "--hard", firstTip);
      for (const n of order) {
        await rm(keep(n));
        await f.truncate(byTicket(n).id, n === 4 ? "ticket_merge" : "ticket_merge_started");
      }
    });
    await f.verified(3);
    expect(merges.mock.calls.map((call) => call[1].branch)).toEqual(
      [1, 3].map((n) => byTicket(n).worktree.branch),
    );
    expect(checkpoints).not.toHaveBeenCalled();
    const after = await f.item();
    for (const n of order)
      expect(command(f.root, "branch", "--list", byTicket(n).worktree.branch)).toBe("");
    expect(after.nextStart?.scope).toEqual(before.nextStart?.scope);
    expect(after.stints.map((s) => [s.id, s.checkpointCommit])).toEqual(
      before.stints.map((s) => [s.id, s.checkpointCommit]),
    );
    expect(after.sequence).toMatchObject({ reason: "stint-failed", ticket: 5 });
    expect(f.head(failed.worktree.path)).toBe(failureTip);
    const tip = f.head();
    await f.restart();
    expect(f.head()).toBe(tip);
    expect(merges).toHaveBeenCalledTimes(2);
    expect((await f.item()).stints).toHaveLength(4);
    expect((await f.trace()).filter((r) => r.method === "session/new")).toHaveLength(4);
  } finally {
    merges.mockRestore();
    checkpoints.mockRestore();
    await f.close();
  }
});

test("a single ticket checkpoint survives a crash before the ending is logged", async () => {
  const f = await fixture([1, 3, 7]);
  const checkpoints = vi.spyOn(git, "createCheckpoint");
  try {
    await f.authorize({ kind: "ticket", ticket: 1 });
    await expect.poll(async () => (await f.open())[0]?.waiting).toBe(true);
    const [s] = await f.open();
    const keep = join(s.worktree.path, ".stintwork/local/keep");
    await writeFile(keep, "preserve");
    await f.finish(s);
    const tip = f.head(s.worktree.path);
    const original = await f.item();
    checkpoints.mockClear();
    await f.restart(async () => {
      command(f.tree, "reset", "--hard", s.baseCommit);
      await f.truncate(s.id, "ended");
      await rm(keep);
      await writeFile(join(s.worktree.path, "later.txt"), "not part of this checkpoint");
    });
    await f.verified(1);
    expect(f.head()).toBe(tip);
    expect((await f.item()).stints[0].ticketMerge).toMatchObject({
      state: "verified",
      retained: "untracked",
    });
    expect(await readFile(join(s.worktree.path, "later.txt"), "utf8")).toBe(
      "not part of this checkpoint",
    );
    expect(checkpoints).not.toHaveBeenCalled();
    expect((await f.item()).stints).toHaveLength(1);
    expect((await f.trace()).filter((r) => r.method === "session/load")).toHaveLength(0);
    expect((await f.item()).sequence).toEqual(original.sequence);
    expect((await f.item()).nextStart?.scope).toEqual({ kind: "ticket", ticket: 1 });
  } finally {
    checkpoints.mockRestore();
    await f.close();
  }
});

test.each(["resume", "reserved", "unrecorded"])(
  "a conflict beside a peer survives restart (%s)",
  async (scenario) => {
    const f = await fixture([1, 3, 7]);
    try {
      await f.authorize({ kind: "round" });
      await expect.poll(async () => (await f.open()).filter((s) => s.waiting)).toHaveLength(2);
      const initial = await f.open();
      const ticket = required(initial.find((s) => s.ticket === 1));
      await writeFile(join(f.tree, "shared.txt"), "item\n");
      command(f.tree, "commit", "-qam", "Concurrent edit");
      const before = f.head();
      await writeFile(join(ticket.worktree.path, "shared.txt"), "ticket\n");
      await writeFile(join(ticket.worktree.path, issue(1)), content(1, "resolved"));
      expect((await f.post(`/api/stints/${ticket.id}/finish`, {})).status).toBe(202);
      const resolution = async () => (await f.open()).find((s) => s.cause?.ticketResolution);
      await expect
        .poll(async () => pendingStintPermissions(required(await resolution()))[0]?.binding)
        .toBe("live");
      const child = required(await resolution());
      const tip = f.head(ticket.worktree.path);
      if (scenario !== "resume") {
        // Replay the instant before the child log, or before even the conflict
        // record. The open index must never trigger a second automatic writer.
        await f.restart(async () => {
          await rm(join(f.root, ".stintwork/local/stints", `${child.id}.jsonl`));
          if (scenario === "unrecorded") {
            await f.truncate(ticket.id, "ticket_merge");
            await f.truncate(ticket.id, "ticket_merge");
          }
        });
        for (const repeat of [false, true]) {
          if (repeat) await f.restart();
          expect((await f.item()).sequence).toMatchObject({
            reason: "merge-blocked",
            ticket: 1,
            conflict: {
              tip,
              before,
              ...(scenario === "reserved" ? { resolution: { state: "failed", id: child.id } } : {}),
            },
          });
          expect((await f.open()).map((s) => s.ticket)).toEqual([3]);
          expect(command(f.tree, "rev-parse", "MERGE_HEAD")).toBe(tip);
          expect(f.head()).toBe(before);
        }
        expect(
          (await f.trace()).filter((r) => r.cwd === f.tree && r.method === "session/new"),
        ).toHaveLength(1);
        return;
      }
      // The process had already edited the unmerged file when suspended.
      // Re-affirming that edit must compare with the original conflict.
      await writeFile(join(f.tree, "shared.txt"), "combined\n");
      await f.restart();
      await expect
        .poll(async () => (await f.open()).filter((s) => s.recovery?.state === "resumed"))
        .toHaveLength(2);
      const restored = required(await resolution());
      expect(restored.id).toBe(child.id);
      expect(f.head()).toBe(before);
      const request = pendingStintPermissions(restored)[0];
      expect(
        (
          await f.post(`/api/stints/${child.id}/permissions/${request.requestId}`, {
            optionId: "allow",
            attemptId: request.attemptId,
          })
        ).status,
      ).toBe(200);
      await f.verified(1);
      expect(command(f.tree, "show", "-s", "--format=%P", "HEAD")).toBe(`${before} ${tip}`);
      const merged = f.head();
      await f.restart(async () => {
        await f.truncate(child.id, "ended");
        await f.truncate(ticket.id, "ticket_merge");
      });
      await f.verified(1);
      expect((await f.item()).stints.find((s) => s.id === child.id)?.checkpointCommit).toBe(merged);
      expect(f.head()).toBe(merged);
      expect(
        (await f.trace()).filter((r) => r.cwd === f.tree && r.method === "session/new"),
      ).toHaveLength(1);
    } finally {
      await f.close();
    }
  },
);

test.each(["scope", "branch", "lost merge", "replacement", "copied marker"])(
  "block replacement writers on uncertain %s",
  async (problem) => {
    const f = await fixture([1, 3, 7]);
    try {
      await f.authorize({ kind: "round" });
      await expect.poll(async () => (await f.open()).filter((s) => s.waiting)).toHaveLength(2);
      const first = required((await f.open()).find((s) => s.ticket === 1));
      if (problem === "lost merge") await f.finish(first);
      await f.restart(async () => {
        if (problem === "scope") {
          const intent = required(readStartIntent(f.root, "first"));
          writeStartIntent(f.root, { ...intent, scope: { kind: "all" } });
        } else if (problem === "branch") command(first.worktree.path, "switch", "--detach");
        else if (problem === "lost merge") command(f.tree, "reset", "--hard", first.baseCommit);
        else {
          const { path, branch } = first.worktree;
          const marker = () =>
            join(command(path, "rev-parse", "--absolute-git-dir"), "stintwork-ticket");
          const original = await readFile(marker());
          command(f.root, "worktree", "remove", path);
          command(f.root, "worktree", "add", path, branch);
          if (problem === "copied marker") await writeFile(marker(), original);
          await writeFile(join(path, "shared.txt"), "other edits");
        }
      });
      expect((await f.project()).warnings.map((w) => w.message).join("\n")).toMatch(
        problem === "scope"
          ? /scope changed/
          : problem === "branch"
            ? /logged worktree/
            : problem === "lost merge"
              ? /recorded merge of ticket 1/
              : /ownership of ticket worktree/,
      );
      expect(
        (
          await f.post("/api/stints", {
            workItem: "first",
            agent: "codex",
            ticket: 1,
            conversational: true,
          })
        ).status,
      ).toBe(409);
      expect((await f.project()).warnings).toContainEqual(
        expect.objectContaining({
          messageMessage: expect.objectContaining({
            code: "server.ticketRecoveryKnown",
          }),
        }),
      );
      if (problem === "replacement" || problem === "copied marker") {
        expect(f.head(first.worktree.path)).toBe(first.baseCommit);
        expect(await readFile(join(first.worktree.path, "shared.txt"), "utf8")).toBe("other edits");
      }
      expect((await f.trace()).filter((r) => r.method === "session/load")).toHaveLength(0);
      expect((await f.trace()).filter((r) => r.method === "session/new")).toHaveLength(2);
      expect(f.head()).toBe(first.baseCommit);
    } finally {
      await f.close();
    }
  },
);

test("a paused all-ticket sequence needs fresh authorization after an offline edit", async () => {
  const f = await fixture([1, 3]);
  try {
    await writeFile(join(f.tree, issue(3)), content(3, "deferred"));
    command(f.tree, "commit", "-qam", "Defer 03");
    await f.authorize({ kind: "all" });
    await expect.poll(async () => (await f.open())[0]?.waiting).toBe(true);
    await f.finish((await f.open())[0]);
    expect((await f.item()).sequence).toMatchObject({ state: "paused", reason: "no-eligible" });
    await f.restart(async () => {
      await writeFile(join(f.tree, issue(3)), content(3));
      command(f.tree, "commit", "-qam", "Ready for 03");
    });
    expect((await f.item()).sequence).toMatchObject({ state: "paused", selection: "ready" });
    expect((await f.item()).stints).toHaveLength(1);
    await f.authorize({ kind: "all" });
    await expect.poll(async () => (await f.open()).map((s) => s.ticket)).toEqual([3]);
  } finally {
    await f.close();
  }
});

test("a blocked ticket merge keeps Implement open for verification", async () => {
  const f = await fixture([1]);
  try {
    const workflow = join(f.tree, ".scratch/first/workflow.yaml");
    await writeFile(
      workflow,
      (await readFile(workflow, "utf8")) +
        `  tickets:\n    approved:\n      commit: ${f.head()}\n      at: 2026-01-01T00:00:00Z\n`,
    );
    command(f.tree, "commit", "-qam", "Approve Tickets");
    await f.authorize({ kind: "all" });
    await expect.poll(async () => (await f.open())[0]?.waiting).toBe(true);
    const [first] = await f.open();
    await writeFile(join(f.tree, "save.txt"), "keep");
    await writeFile(join(first.worktree.path, issue(1)), content(1, "resolved"));
    expect((await f.post(`/api/stints/${first.id}/finish`, {})).status).toBe(202);
    await expect
      .poll(async () => (await f.item()).sequence)
      .toMatchObject({ reason: "merge-blocked" });
    const reopen = await f.post("/api/work-items/first/gates/tickets/reopen", {});
    expect(reopen.status).toBe(409);
    expect(await reopen.json()).toMatchObject({
      reasonMessage: { code: "gate.ticketMergePending" },
    });
    expect((await f.item()).stage).toBe("implement");
    command(f.tree, "add", "save.txt");
    command(f.tree, "commit", "-qm", "Save work");
    command(f.tree, "merge", "--no-edit", first.worktree.branch);
    expect(await (await f.post(`/api/stints/${first.id}/ticket-merge/verify`, {})).json()).toEqual({
      verified: true,
    });
  } finally {
    await f.close();
  }
});

test("unreadable tickets pause authorization across offline repair and restart", async () => {
  const f = await fixture([1, 7]);
  try {
    await f.authorize({ kind: "all" });
    await expect.poll(async () => (await f.open())[0]?.waiting).toBe(true);
    const [first] = await f.open();
    await writeFile(join(f.tree, ".scratch/first/issues/07-duplicate.md"), content(7));
    command(f.tree, "add", ".");
    command(f.tree, "commit", "-qm", "Break ticket");
    await f.finish(first);
    await expect.poll(() => readStartIntent(f.root, "first")?.ticketTrackerPaused).toBe(true);
    await f.restart(async () => {
      await rm(join(f.tree, ".scratch/first/issues/07-duplicate.md"));
    });
    expect(await f.open()).toHaveLength(0);
    expect((await f.item()).stints).toHaveLength(1);
    expect(readStartIntent(f.root, "first")?.ticketTrackerPaused).toBe(true);
    expect((await f.item()).sequence).toEqual({ state: "paused", reason: "tracker-recovered" });
    command(f.tree, "commit", "-qam", "Repair ticket");
    await f.authorize({ kind: "all" });
    await expect
      .poll(async () => (await f.open()).some((s) => s.ticket === 7 && s.waiting))
      .toBe(true);
  } finally {
    await f.close();
  }
});

test("all tickets refill automatically after an unrecorded landing", async () => {
  const f = await fixture([1, 7]);
  try {
    await f.authorize({ kind: "all" });
    await expect.poll(async () => (await f.open())[0]?.waiting).toBe(true);
    const [first] = await f.open();
    // Keep 07 ineligible until the server is offline.
    await writeFile(join(first.worktree.path, issue(7)), content(7, "deferred"));
    await f.finish(first);
    await f.restart(async () => {
      await f.truncate(first.id, "ticket_merge");
      await writeFile(join(f.tree, issue(7)), content(7));
      command(f.tree, "commit", "-qam", "Ready for 07");
    });
    await expect
      .poll(async () => (await f.open()).filter((s) => s.waiting).map((s) => s.ticket))
      .toEqual([7]);
    expect((await f.open())[0].baseCommit).toBe(f.head());
    expect((await f.item()).stints).toHaveLength(2);
    expect((await f.item()).stints.find((s) => s.id === first.id)?.ticketMerge).not.toHaveProperty(
      "retained",
    );
  } finally {
    await f.close();
  }
});

test("a deferred reservation leaves a durable pause and starts the next authorized peer", async () => {
  const f = await fixture([1, 3, 4]);
  try {
    await f.authorize({ kind: "ticket", ticket: 1 });
    await expect.poll(async () => (await f.open())[0]?.waiting).toBe(true);
    const [first] = await f.open();
    await f.restart(async () => {
      const intent = required(readStartIntent(f.root, "first"));
      writeStartIntent(f.root, {
        ...intent,
        scope: { kind: "round", round: 1, tickets: [1, 3] },
        state: "starting",
        stintId: undefined,
      });
      await rm(join(f.root, ".stintwork/local/stints", `${first.id}.jsonl`));
      command(f.root, "worktree", "remove", first.worktree.path);
      command(f.root, "branch", "-d", first.worktree.branch);
      await writeFile(join(f.tree, issue(1)), content(1, "deferred"));
      command(f.tree, "commit", "-qam", "Defer first ticket");
    });
    await expect
      .poll(async () => (await f.open()).filter((s) => s.waiting).map((s) => s.ticket))
      .toEqual([3]);
    const pause = required((await f.item()).stints.find((s) => s.ticket === 1));
    expect(pause).toMatchObject({
      status: "preparation-failed",
      errorMessage: { code: "brief.ticketNotReady" },
    });
    await f.restart();
    expect((await f.item()).stints.map((s) => s.ticket).sort()).toEqual([1, 3]);
    expect((await f.item()).nextStart?.scope).toEqual({ kind: "round", round: 1, tickets: [1, 3] });
  } finally {
    await f.close();
  }
});

test.each([false, true])(
  "a round with free places after restart (restore: %s)",
  async (restore) => {
    const f = await fixture([1, 3, 4]);
    try {
      await f.authorize({ kind: "ticket", ticket: 1 });
      await expect.poll(async () => (await f.open())[0]?.waiting).toBe(true);
      const [first] = await f.open();
      await f.restart(async () => {
        const intent = required(readStartIntent(f.root, "first"));
        const log = join(f.root, ".stintwork/local/stints", `${first.id}.jsonl`);
        const entries = (await readFile(log, "utf8"))
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        const started = entries.find((entry) => entry.type === "started");
        if (!started) throw new Error("Missing started entry");
        command(f.root, "worktree", "remove", first.worktree.path);
        command(f.root, "branch", "-d", first.worktree.branch);
        await writeFile(join(f.tree, issue(1)), content(1, "deferred"));
        command(f.tree, "commit", "-qam", "Defer first ticket");
        const scope = { kind: "round" as const, round: 1, tickets: [1, 3] };
        const cause = { ...intent.cause, commit: f.head() };
        started.stint.cause = cause;
        started.stint.ticketScope = scope;
        await writeFile(
          log,
          `${JSON.stringify(started)}\n${JSON.stringify({ type: "ended", at: new Date().toISOString(), status: "preparation-failed" })}\n`,
        );
        writeStartIntent(f.root, { ...intent, cause, scope, state: "started", stintId: first.id });
        if (restore) command(f.root, "worktree", "remove", f.tree);
      });
      if (restore) {
        expect((await f.item()).missingWorktree?.ownCommits).toBeGreaterThan(0);
        expect((await f.post("/api/work-items/first/restore-worktree", {})).status).toBe(200);
        await f.restart();
        expect((await f.item()).stints).toHaveLength(1);
        expect((await f.item()).nextStart?.state).toBe("started");
        expect(await f.open()).toHaveLength(0);
        return;
      }
      await expect
        .poll(async () => (await f.open()).filter((s) => s.waiting).map((s) => s.ticket))
        .toEqual([3]);
    } finally {
      await f.close();
    }
  },
);

test("an ineligible single-ticket reservation records a failed start and allows another authorization", async () => {
  const f = await fixture([1, 3]);
  try {
    await f.authorize({ kind: "ticket", ticket: 1 });
    await expect.poll(async () => (await f.open())[0]?.waiting).toBe(true);
    const [first] = await f.open();
    await f.restart(async () => {
      const intent = required(readStartIntent(f.root, "first"));
      writeStartIntent(f.root, { ...intent, state: "starting", stintId: undefined });
      await rm(join(f.root, ".stintwork/local/stints", `${first.id}.jsonl`));
      command(f.root, "worktree", "remove", first.worktree.path);
      command(f.root, "branch", "-d", first.worktree.branch);
      await writeFile(join(f.tree, issue(1)), content(1, "deferred"));
      command(f.tree, "commit", "-qam", "Defer first ticket");
    });
    await expect
      .poll(async () => (await f.item()).stints.find((s) => s.ticket === 1)?.status)
      .toBe("preparation-failed");
    await f.authorize({ kind: "ticket", ticket: 3 });
    await expect
      .poll(async () => (await f.open()).some((s) => s.ticket === 3 && s.waiting))
      .toBe(true);
  } finally {
    await f.close();
  }
});

test.each(["reopened", "approved"])(
  "only the current Implement visit schedules and recovers tickets after %s",
  async (boundary) => {
    const f = await fixture([1, 3]);
    try {
      await f.authorize({ kind: "all" });
      await expect.poll(async () => (await f.open()).filter((s) => s.waiting)).toHaveLength(2);
      const previous = await f.open();
      for (const stint of previous) await f.finish(stint);
      await f.restart(async () => {
        const at = new Date().toISOString();
        const record = `${boundary}: {by: Developer, at: '${at}', commit: ${f.head()} }`;
        await writeFile(
          join(f.tree, ".scratch/first/workflow.yaml"),
          `workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n${boundary === "approved" ? "  tickets:\n" : ""}    ${record}\n`,
        );
        for (const n of [1, 3]) await writeFile(join(f.tree, issue(n)), content(n));
        command(f.tree, "commit", "-qam", "New Implement visit");
      });
      expect((await f.project()).warnings).toEqual([]);
      expect(await f.open()).toHaveLength(0);
      await f.authorize({ kind: "all" });
      await expect
        .poll(async () =>
          (await f.open())
            .filter((s) => s.waiting)
            .map((s) => s.ticket)
            .sort(),
        )
        .toEqual([1, 3]);
      const ids = (await f.open()).map((s) => s.id).sort();
      await f.restart();
      await expect
        .poll(async () =>
          (await f.open())
            .filter((s) => s.recovery?.state === "resumed")
            .map((s) => s.id)
            .sort(),
        )
        .toEqual(ids);
      expect((await f.item()).stints).toHaveLength(4);
    } finally {
      await f.close();
    }
  },
);

test.each(["unstarted", "orphan"])(
  "recover a reserved ticket only with proven inactivity (%s)",
  async (scenario) => {
    const f = await fixture([1, 3]);
    try {
      await f.authorize({ kind: "ticket", ticket: 1 });
      await expect.poll(async () => (await f.open())[0]?.waiting).toBe(true);
      const [s] = await f.open();
      await f.restart(async () => {
        const intent = required(readStartIntent(f.root, "first"));
        writeStartIntent(f.root, { ...intent, state: "starting", stintId: undefined });
        await rm(join(f.root, ".stintwork/local/stints", `${s.id}.jsonl`));
        if (scenario === "unstarted") {
          command(f.root, "worktree", "remove", s.worktree.path);
          command(f.root, "branch", "-d", s.worktree.branch);
        }
      });
      if (scenario === "unstarted") {
        await expect.poll(async () => (await f.open())[0]?.waiting).toBe(true);
        expect((await f.open()).map((s) => s.ticket)).toEqual([1]);
        expect((await f.open())[0].id).not.toBe(s.id);
        expect((await f.item()).nextStart?.scope).toEqual({ kind: "ticket", ticket: 1 });
      } else {
        expect(
          (await f.project()).warnings.some((w) => w.message.includes(s.worktree.branch)),
        ).toBe(true);
        expect((await f.trace()).filter((r) => r.method === "session/new")).toHaveLength(1);
        expect(f.head(s.worktree.path)).toBe(s.baseCommit);
      }
    } finally {
      await f.close();
    }
  },
);

test("a conflicted ticket retry survives restart and can finish", async () => {
  const f = await fixture([1, 2, 3]);
  const verifyRecovery = f.agent.verifyRecovery;
  try {
    await f.authorize({ kind: "round" });
    await expect.poll(async () => (await f.open()).length).toBe(3);
    const original = required((await f.open()).find((s) => s.ticket === 2));
    await expect
      .poll(
        async () =>
          pendingStintPermissions(required((await f.open()).find((s) => s.ticket === 2))).length,
      )
      .toBe(1);
    await expect
      .poll(async () => (await f.open()).find((s) => s.ticket === 2)?.recovery?.sessionId)
      .toBeTruthy();
    await writeFile(join(original.worktree.path, "shared.txt"), "ticket\n");
    f.agent.verifyRecovery = async () => {
      throw new Error("interrupt first attempt");
    };
    await f.restart();
    await expect
      .poll(async () => (await f.item()).stints.find((s) => s.id === original.id)?.status)
      .toBe("interrupted");
    const failed = required((await f.item()).stints.find((s) => s.id === original.id));
    const tip = required(failed.checkpointCommit);
    f.agent.verifyRecovery = verifyRecovery;
    await writeFile(join(f.tree, "shared.txt"), "peer\n");
    command(f.tree, "commit", "-qam", "peer");
    const base = f.head();
    const response = await f.post("/api/stints", {
      workItem: "first",
      ticket: 2,
      conversational: true,
      retryStintId: failed.id,
    });
    expect(response.status, await response.text()).toBe(201);
    await expect
      .poll(async () => (await f.open()).find((s) => s.ticket === 2)?.retryConflict?.tip)
      .toBe(tip);
    const retry = required((await f.open()).find((s) => s.ticket === 2));
    await f.restart();
    await expect
      .poll(async () => (await f.open()).find((s) => s.id === retry.id)?.recovery?.state)
      .toBe("resumed");
    expect(command(retry.worktree.path, "rev-parse", "MERGE_HEAD")).toBe(tip);
    await writeFile(join(retry.worktree.path, "shared.txt"), "combined\n");
    const restored = required((await f.open()).find((s) => s.id === retry.id));
    const request = pendingStintPermissions(restored)[0];
    expect(
      (
        await f.post(`/api/stints/${retry.id}/permissions/${request.requestId}`, {
          optionId: "allow",
          attemptId: request.attemptId,
        })
      ).status,
    ).toBe(200);
    await f.finish(restored);
    expect(
      command(
        f.tree,
        "show",
        "-s",
        "--format=%P",
        required((await f.item()).stints.find((s) => s.id === retry.id)?.checkpointCommit),
      ),
    ).toBe(`${base} ${tip}`);
  } finally {
    await f.close();
  }
}, 60000);
