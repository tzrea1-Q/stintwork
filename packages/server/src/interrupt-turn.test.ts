// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createFakeAgentLauncher } from "@stintwork/agents/testing";
import type { Stint } from "@stintwork/core";
import { expect, test } from "vitest";
import { createProjectServer } from "./index.js";

test("interrupt keeps queued replies and the same session", async () => {
  const parent = await mkdtemp(join(tmpdir(), "interrupt-server-"));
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
  const interruptLauncher = createFakeAgentLauncher(
    [
      { type: "message", text: "Working" },
      { type: "delay", milliseconds: 10000 },
    ],
    [],
    {
      afterTurnRequests: [
        [
          { type: "expect-prompt", includes: "After stop" },
          { type: "message", text: "Continued" },
          { type: "delay", milliseconds: 2000 },
        ],
      ],
    },
  );
  let failFirst = true;
  let launches = 0;
  const naturalLauncher = createFakeAgentLauncher([
    { type: "message", text: "About to finish" },
    { type: "delay", milliseconds: 300 },
  ]);
  const project = createProjectServer(root, join(root, "web"), {
    launchAgent: (options) => {
      const natural = ++launches === 2;
      const handle = (natural ? naturalLauncher : interruptLauncher)(options);
      return {
        ...handle,
        interruptTurn: () => {
          if (natural)
            return new Promise<boolean>((resolve, reject) => {
              setTimeout(
                () =>
                  void (handle.interruptTurn?.() ?? Promise.resolve(false)).then(resolve, reject),
                600,
              );
            });
          if (failFirst) {
            failFirst = false;
            return Promise.reject(new Error("cancel failed"));
          }
          return handle.interruptTurn?.() ?? Promise.resolve(false);
        },
      };
    },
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
  const start = async () => {
    const response = await post("/api/stints", {
      workItem: "first",
      ticket: 1,
      agent: "codex",
      conversational: true,
    });
    expect(response.status).toBe(201);
    return (await response.json()).stint as Stint;
  };
  try {
    const interrupted = await start();
    await expect
      .poll(
        async () =>
          (await read(interrupted.id)).events.some(
            (event) => event.type === "message" && event.text === "Working",
          ),
        { timeout: 10000 },
      )
      .toBe(true);
    const before = git(interrupted.worktree.path, "rev-parse", "HEAD");
    const failed = await post(`/api/stints/${interrupted.id}/interrupt`);
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ code: "interrupt-failed" });
    expect((await read(interrupted.id)).waiting).toBe(false);
    expect(
      (
        await post(`/api/stints/${interrupted.id}/replies`, {
          id: "after-stop",
          text: "After stop",
        })
      ).status,
    ).toBe(202);
    const stop = () =>
      project.app.request(`/api/stints/${interrupted.id}/interrupt`, {
        method: "POST",
        headers: { "Idempotency-Key": "same-stop" },
      });
    const [stopTurn, duplicateStop] = await Promise.all([stop(), stop()]);
    expect([stopTurn.status, duplicateStop.status]).toEqual([202, 202]);
    await expect
      .poll(async () =>
        (await read(interrupted.id)).events.some(
          (event) => event.type === "message" && event.text === "Continued",
        ),
      )
      .toBe(true);
    expect((await stop()).status).toBe(202);
    expect((await read(interrupted.id)).waiting).toBe(false);
    await expect
      .poll(async () => (await read(interrupted.id)).waiting, { timeout: 10000 })
      .toBe(true);
    const resumed = await read(interrupted.id);
    expect(resumed.status).toBe("running");
    expect(resumed.events).toContainEqual(
      expect.objectContaining({ type: "message", text: "Continued" }),
    );
    expect(resumed.events).toContainEqual(
      expect.objectContaining({
        type: "developer_message",
        id: "after-stop",
        delivery: "delivered",
      }),
    );
    expect(git(interrupted.worktree.path, "rev-parse", "HEAD")).toBe(before);
    const interruptedLog = (
      await readFile(join(root, `.stintwork/local/stints/${interrupted.id}.jsonl`), "utf8")
    )
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(interruptedLog.filter((entry) => entry.type === "interrupted")).toHaveLength(1);
    await post(`/api/stints/${interrupted.id}/stop`);
    await expect
      .poll(async () => (await read(interrupted.id)).status, { timeout: 10000 })
      .toBe("stopped");
    const natural = await start();
    await expect
      .poll(async () =>
        (await read(natural.id)).events.some(
          (event) => event.type === "message" && event.text === "About to finish",
        ),
      )
      .toBe(true);
    expect((await post(`/api/stints/${natural.id}/interrupt`)).status).toBe(202);
    expect((await read(natural.id)).waiting).toBe(true);
    const naturalLog = (
      await readFile(join(root, `.stintwork/local/stints/${natural.id}.jsonl`), "utf8")
    )
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(naturalLog.filter((entry) => entry.type === "interrupted")).toHaveLength(1);
    await post(`/api/stints/${natural.id}/stop`);
    await expect.poll(async () => (await read(natural.id)).status).toBe("stopped");
  } finally {
    await project.stop();
    await rm(parent, { recursive: true, force: true });
  }
});
