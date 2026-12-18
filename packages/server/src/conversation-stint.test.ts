// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createFakeAgentLauncher, type FakeAgentStep } from "@stintwork/agents/testing";
import { type Stint, stintSettings } from "@stintwork/core";
import { expect, test } from "vitest";
import { createProjectServer } from "./index.js";

test("conversation replies, finish, stop and failure through project actions", async () => {
  const parent = await mkdtemp(join(tmpdir(), "conversation-server-"));
  const root = join(parent, "project");
  const git = (dir: string, ...args: string[]) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", root]);
  git(root, "config", "user.name", "Developer");
  git(root, "config", "user.email", "developer@example.invalid");
  for (const [path, text] of Object.entries({
    "web/index.html": "<title>Fixture</title>",
    "AGENTS.md": "Rules",
    ".gitignore": ".stintwork/local/\n",
    ".scratch/first/workflow.yaml":
      "workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n",
    ".scratch/first/spec.md": "# First",
    ".scratch/first/issues/01-first.md": "# First\nStatus: ready-for-agent\nBlocked by: none",
  })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  git(root, "add", "--all");
  git(root, "commit", "--quiet", "-m", "Fixture");
  const turn: FakeAgentStep[] = [
    { type: "expect-prompt", includes: "Simplified Chinese" },
    { type: "delay", milliseconds: 500 },
    { type: "write", path: "result.txt", content: "Changed" },
    { type: "message", text: "Question" },
  ];
  const handoff: FakeAgentStep[] = [
    { type: "expect-prompt", includes: "## Where I stopped" },
    {
      type: "message",
      text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nReview",
    },
  ];
  let launches = 0;
  const replyLauncher = createFakeAgentLauncher(turn, [], {
    settingsControls: true,
    afterTurnRequests: [
      [
        { type: "expect-prompt", includes: "Early" },
        { type: "expect-prompt", includes: "Simplified Chinese" },
        { type: "expect-mode", mode: "agent-full-access" },
        {
          type: "permission",
          toolCall: {
            toolCallId: "setting-permission",
            kind: "edit",
            rawInput: { path: "result.txt" },
          },
          options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
        },
        { type: "delay", milliseconds: 300 },
        { type: "message", text: "Received" },
      ],
      [
        { type: "expect-prompt", includes: "Answer" },
        { type: "expect-prompt", includes: "Simplified Chinese" },
        { type: "message", text: "Received again" },
      ],
      [{ type: "expect-prompt", includes: "Simplified Chinese" }, ...handoff],
    ],
  });
  const stopLauncher = createFakeAgentLauncher([], handoff, { settingsControls: true });
  const failureLauncher = createFakeAgentLauncher([{ type: "error", message: "Failure" }]);
  const permissionLauncher = createFakeAgentLauncher(
    [
      {
        type: "permission",
        toolCall: { toolCallId: "permission" },
        options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
      },
    ],
    handoff,
  );
  const project = createProjectServer(root, join(root, "web"), {
    launchAgent: (options) =>
      (++launches === 1
        ? replyLauncher
        : launches === 3
          ? failureLauncher
          : launches === 5
            ? permissionLauncher
            : stopLauncher)(options),
    handoffTimeoutMs: 5000,
  });
  const post = (url: string, body?: unknown) =>
    project.app.request(url, {
      method: "POST",
      ...(body === undefined
        ? {}
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  const read = async (id: string): Promise<Stint> =>
    (await (await project.app.request(`/api/stints/${id}`)).json()).stint;
  const start = async (permissionLevel?: "ask") => {
    const response = await post("/api/stints", {
      workItem: "first",
      ticket: 1,
      agent: "codex",
      conversational: true,
      ...(permissionLevel ? { permissionLevel } : {}),
    });
    expect(response.status).toBe(201);
    return (await response.json()).stint as Stint;
  };
  try {
    expect((await post("/api/project/language", { language: "zh-CN" })).status).toBe(200);
    const stint = await start();
    expect(
      (
        await post(`/api/stints/${stint.id}/settings`, {
          setting: "permissionLevel",
          value: "autonomous",
        })
      ).status,
    ).toBe(202);
    expect(stint.brief.language).toBe("zh-CN");
    expect(
      (
        await post(`/api/stints/${stint.id}/settings`, {
          setting: "permissionLevel",
          value: "edit-freely",
        })
      ).status,
    ).toBe(202);
    expect(stintSettings((await read(stint.id)).events, "edit-freely").pending).toEqual({});
    expect(
      (
        await post(`/api/stints/${stint.id}/settings`, {
          setting: "permissionLevel",
          value: "autonomous",
        })
      ).status,
    ).toBe(202);
    expect((await post("/api/project/language", { language: "en" })).status).toBe(200);
    const [busy, concurrentDuplicate] = await Promise.all([
      post(`/api/stints/${stint.id}/replies`, { id: "early", text: "Early" }),
      post(`/api/stints/${stint.id}/replies`, { id: "early", text: "Early" }),
    ]);
    expect(busy.status).toBe(202);
    expect(concurrentDuplicate.status).toBe(202);
    const conflict = await post(`/api/stints/${stint.id}/replies`, {
      id: "early",
      text: "Different",
    });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ code: "duplicate-id" });
    expect(
      (await read(stint.id)).events.filter(
        (event) => event.type === "developer_message" && event.id === "early",
      ),
    ).toEqual([{ type: "developer_message", id: "early", text: "Early", delivery: "queued" }]);
    const firstReply = await post(`/api/stints/${stint.id}/replies`, { id: "one", text: "Answer" });
    expect(firstReply.status).toBe(202);
    expect((await post(`/api/stints/${stint.id}/finish`)).status).toBe(409);
    expect(
      (await read(stint.id)).events
        .filter((event) => event.type === "developer_message")
        .map((event) => event.delivery),
    ).toEqual(["queued", "queued"]);
    await expect.poll(async () => (await read(stint.id)).waiting, { timeout: 10000 }).toBe(true);
    const updated = await read(stint.id);
    expect(updated.events).toContainEqual(
      expect.objectContaining({
        type: "permission_request",
        toolCallId: "setting-permission",
        automatic: true,
      }),
    );
    expect(stintSettings(updated.events, "edit-freely")).toEqual({
      applied: { permissionLevel: "autonomous" },
      pending: {},
    });
    expect(
      (await post(`/api/stints/${stint.id}/settings`, { setting: "model", value: "model-b" }))
        .status,
    ).toBe(202);
    await expect
      .poll(async () => {
        const snapshot = await (await project.app.request("/api/project")).json();
        return snapshot.workItems[0].activeStint?.waiting;
      })
      .toBe(true);
    const initial = git(stint.worktree.path, "rev-parse", "HEAD");
    const duplicate = await post(`/api/stints/${stint.id}/replies`, { id: "one", text: "Answer" });
    expect(duplicate.status).toBe(202);
    expect(await duplicate.json()).toEqual(await firstReply.json());
    await expect.poll(async () => (await read(stint.id)).waiting).toBe(true);
    expect(git(stint.worktree.path, "rev-parse", "HEAD")).toBe(initial);
    expect((await post(`/api/stints/${stint.id}/finish`)).status).toBe(202);
    expect((await post(`/api/stints/${stint.id}/finish`)).status).toBe(202);
    const late = await post(`/api/stints/${stint.id}/replies`, { id: "late", text: "Late" });
    expect(late.status).toBe(409);
    expect(["finishing", "ended"]).toContain((await late.json()).code);
    await expect
      .poll(async () => (await read(stint.id)).status, { timeout: 10000 })
      .toBe("finished");
    expect((await post(`/api/stints/${stint.id}/finish`)).status).toBe(202);
    expect(git(stint.worktree.path, "rev-list", "--count", `${initial}..HEAD`)).toBe("1");
    const log = (await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(log.filter((entry) => entry.event?.type === "developer_message")).toHaveLength(2);
    expect(
      log.filter(
        (entry) => entry.event?.type === "developer_message" && entry.event.id === "early",
      ),
    ).toHaveLength(1);
    expect(
      log.filter(
        (entry) =>
          entry.event?.type === "reply_delivery" &&
          entry.event.id === "early" &&
          entry.event.delivery === "delivered",
      ),
    ).toHaveLength(1);
    expect(log.filter((entry) => entry.type === "ended")).toHaveLength(1);
    const events = (await read(stint.id)).events;
    expect(events.findIndex((event) => event.type === "developer_message")).toBeLessThan(
      events.findIndex((event) => event.type === "message" && event.text === "Received"),
    );
    expect((await read(stint.id)).handoff?.stoppedAt).toBe("Done");
    const stopped = await start();
    expect(stopped.brief.permissionLevel).toBe("autonomous");
    await expect
      .poll(
        async () =>
          (await read(stopped.id)).events.some(
            (event) =>
              event.type === "other" &&
              event.kind === "settings_applied" &&
              event.update.setting === "model" &&
              event.update.value === "model-b",
          ),
        { timeout: 10000 },
      )
      .toBe(true);
    await expect.poll(async () => (await read(stopped.id)).waiting, { timeout: 10000 }).toBe(true);
    const cleanHead = git(stopped.worktree.path, "rev-parse", "HEAD");
    expect((await post(`/api/stints/${stopped.id}/stop`)).status).toBe(202);
    await expect
      .poll(async () => (await read(stopped.id)).status, { timeout: 10000 })
      .toBe("stopped");
    expect((await read(stopped.id)).checkpointCommit).toBe(cleanHead);
    expect((await read(stopped.id)).handoff?.stoppedAt).toBe("Done");
    const failed = await start();
    await expect
      .poll(async () => (await read(failed.id)).status, { timeout: 10000 })
      .toBe("failed");
    expect((await read(failed.id)).error).toContain("Failure");
    expect((await read(failed.id)).checkpointCommit).toBe(
      git(failed.worktree.path, "rev-parse", "HEAD"),
    );
    const clean = await start();
    await expect.poll(async () => (await read(clean.id)).waiting, { timeout: 10000 }).toBe(true);
    const head = git(clean.worktree.path, "rev-parse", "HEAD");
    expect((await post(`/api/stints/${clean.id}/finish`)).status).toBe(202);
    await expect
      .poll(async () => (await read(clean.id)).status, { timeout: 10000 })
      .toBe("finished");
    expect((await read(clean.id)).checkpointCommit).toBe(head);
    const permission = await start("ask");
    await expect
      .poll(
        async () =>
          (await read(permission.id)).events.some((event) => event.type === "permission_request"),
        { timeout: 10000 },
      )
      .toBe(true);
    expect(
      (await post(`/api/stints/${permission.id}/replies`, { id: "pending", text: "Keep this" }))
        .status,
    ).toBe(202);
    const blocked = await post(`/api/stints/${permission.id}/finish`);
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toEqual({ code: "replies-queued" });
    expect((await post(`/api/stints/${permission.id}/stop`)).status).toBe(202);
    await expect
      .poll(async () => (await read(permission.id)).status, { timeout: 10000 })
      .toBe("stopped");
    expect((await read(permission.id)).events).toContainEqual({
      type: "developer_message",
      id: "pending",
      text: "Keep this",
      delivery: "undelivered",
    });
    const racing = await start();
    await expect.poll(async () => (await read(racing.id)).waiting, { timeout: 10000 }).toBe(true);
    const [submission, finish] = await Promise.all([
      post(`/api/stints/${racing.id}/replies`, { id: "race", text: "Race reply" }),
      post(`/api/stints/${racing.id}/finish`),
    ]);
    if (submission.status === 202) {
      expect(finish.status).toBe(409);
      expect((await read(racing.id)).events).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: "developer_message", id: "race", text: "Race reply" }),
        ]),
      );
      await post(`/api/stints/${racing.id}/stop`);
    } else {
      expect(finish.status).toBe(202);
      expect(submission.status).toBe(409);
      expect(["finishing", "ended"]).toContain((await submission.json()).code);
    }
    await expect
      .poll(async () => (await read(racing.id)).status, { timeout: 10000 })
      .not.toBe("running");
  } finally {
    await project.stop();
    await rm(parent, { recursive: true, force: true });
  }
});

test("queued replies can be edited or withdrawn before delivery", async () => {
  const parent = await mkdtemp(join(tmpdir(), "queue-actions-"));
  const root = join(parent, "project");
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", root]);
  execFileSync("git", ["config", "user.name", "Developer"], { cwd: root });
  execFileSync("git", ["config", "user.email", "developer@example.invalid"], { cwd: root });
  for (const [path, text] of Object.entries({
    "web/index.html": "Fixture",
    ".gitignore": ".stintwork/local/\n",
    ".scratch/first/workflow.yaml":
      "workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n",
    ".scratch/first/spec.md": "# First",
    ".scratch/first/issues/01-first.md": "# First\nStatus: ready-for-agent\nBlocked by: none",
  })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  execFileSync("git", ["add", "--all"], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "Fixture"], { cwd: root });
  const project = createProjectServer(root, join(root, "web"), {
    launchAgent: createFakeAgentLauncher([{ type: "delay", milliseconds: 1500 }], [], {
      afterTurnRequests: [
        [
          { type: "expect-prompt", includes: "Edited second" },
          { type: "delay", milliseconds: 300 },
        ],
        [{ type: "expect-prompt", includes: "Third" }],
      ],
    }),
  });
  const request = (url: string, method: string, body?: unknown) =>
    project.app.request(url, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  try {
    const started = await request("/api/stints", "POST", {
      workItem: "first",
      ticket: 1,
      agent: "codex",
      conversational: true,
    });
    expect(started.status).toBe(201);
    const { stint } = await started.json();
    const path = `/api/stints/${stint.id}/replies`;
    for (const [id, text] of [
      ["a", "First"],
      ["b", "Second"],
      ["c", "Third"],
    ])
      expect((await request(path, "POST", { id, text })).status).toBe(202);
    expect((await request(`${path}/b`, "PATCH", { text: "Edited second" })).status).toBe(202);
    expect((await request(`${path}/a`, "DELETE")).status).toBe(202);
    const read = async (): Promise<Stint> =>
      (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint;
    expect((await read()).events.filter((event) => event.type === "developer_message")).toEqual([
      { type: "developer_message", id: "a", text: "First", delivery: "withdrawn" },
      { type: "developer_message", id: "b", text: "Edited second", delivery: "queued" },
      { type: "developer_message", id: "c", text: "Third", delivery: "queued" },
    ]);
    await expect
      .poll(
        async () =>
          (await read()).events.some(
            (event) =>
              event.type === "developer_message" &&
              event.id === "b" &&
              event.delivery === "delivered",
          ),
        { timeout: 10000 },
      )
      .toBe(true);
    for (const method of ["PATCH", "DELETE"]) {
      const response = await request(
        `${path}/b`,
        method,
        method === "PATCH" ? { text: "Too late" } : undefined,
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: "reply-delivered" });
    }
    await expect
      .poll(
        async () =>
          (await read()).events.some(
            (event) =>
              event.type === "developer_message" &&
              event.id === "c" &&
              event.delivery === "delivered",
          ),
        { timeout: 10000 },
      )
      .toBe(true);
    expect((await read()).events).toContainEqual({
      type: "developer_message",
      id: "b",
      text: "Edited second",
      delivery: "delivered",
    });
  } finally {
    await project.stop();
    await rm(parent, { recursive: true, force: true });
  }
});
