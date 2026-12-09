// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { createFakeAgentLauncher, type FakeAgentStep } from "@stintwork/agents/testing";
import { createAgentRegistry } from "@stintwork/agents";
import { fakeAgentProfiles } from "@stintwork/agents/testing";
import { expect, test, vi } from "vitest";
import { createProjectServer } from "./index.js";

test("starting, streaming and replies leave the server responsive with 100 work items and ten worktrees", async () => {
  vi.stubEnv("CHOKIDAR_USEPOLLING", "true");
  const parent = await mkdtemp(join(tmpdir(), "stintwork-stream-"));
  const root = join(parent, "project");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", root]);
  for (const [path, text] of Object.entries({
    "web/index.html": "<title>Fixture</title>",
    "AGENTS.md": "Rules",
    ".gitignore": ".stintwork/local/\n",
    "package.json": JSON.stringify({ name: "start-fixture", version: "1.0.0", private: true }),
    "pnpm-lock.yaml":
      "lockfileVersion: '9.0'\nsettings:\n  autoInstallPeers: true\n  excludeLinksFromLockfile: false\nimporters:\n  .: {}\n",
    ...Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => [
        `.scratch/item-${i}/workflow.yaml`,
        i === 10
          ? "workflow: feature\nstage: implement\n"
          : "workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n",
      ]),
    ),
    ...Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => [`.scratch/item-${i}/spec.md`, `# Item ${i}`]),
    ),
    ...Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => [
        `.scratch/item-${i}/issues/01-work.md`,
        "# Work\nStatus: ready-for-agent\nBlocked by: none\n",
      ]),
    ),
  })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  git("config", "user.name", "Tests");
  git("config", "user.email", "tests@example.invalid");
  git("add", ".");
  git("commit", "--quiet", "-m", "Fixture");
  for (let i = 0; i < 10; i++)
    git(
      "worktree",
      "add",
      "--quiet",
      "-b",
      `stintwork/item-${i}`,
      join(parent, `project-worktrees/item-${i}`),
    );
  const steps: FakeAgentStep[] = Array.from({ length: 220 }, () => [
    { type: "message" as const, text: "chunk " },
    { type: "delay" as const, milliseconds: 4 },
  ]).flat();
  let count = 0;
  let streaming!: () => void;
  let complete!: () => void;
  const startedStreaming = new Promise<void>((resolve) => {
    streaming = resolve;
  });
  const completed = new Promise<void>((resolve) => {
    complete = resolve;
  });
  const fake = createFakeAgentLauncher(steps, [], { afterTurnRequests: [[{ type: "hang" }]] });
  const project = createProjectServer(root, join(root, "web"), {
    agentRegistry: createAgentRegistry([
      {
        ...fakeAgentProfiles.codex,
        launch: (options) =>
          fake({
            ...options,
            onEvent: (event) => {
              options.onEvent(event);
              if (event.type === "message_delta") {
                if (++count === 10) streaming();
                if (count === 220) complete();
              }
            },
          }),
      },
    ]),
  });
  try {
    await project.start();
    const startDelay = monitorEventLoopDelay({ resolution: 10 });
    startDelay.enable();
    await new Promise((resolve) => setTimeout(resolve, 30));
    const startTime = performance.now();
    const response = await project.app.request("/api/stints", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workItem: "item-10", agent: "codex", conversational: true }),
    });
    const startMs = performance.now() - startTime;
    await new Promise((resolve) => setTimeout(resolve, 30));
    startDelay.disable();
    const startP99 = startDelay.percentile(99) / 1e6;
    console.log(`start responsiveness: p99=${startP99.toFixed(1)}ms start=${startMs.toFixed(1)}ms`);
    const body = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(201);
    const { stint } = body;
    await startedStreaming;
    const readActive = async () => {
      const snapshot = await (await project.app.request("/api/project")).json();
      return snapshot.workItems.find((item: { slug: string }) => item.slug === "item-10")
        .activeStint;
    };
    expect(
      (await readActive()).events.some((event: { type: string }) => event.type === "message"),
    ).toBe(true);
    const histogram = monitorEventLoopDelay({ resolution: 10 });
    histogram.enable();
    await new Promise((resolve) => setTimeout(resolve, 30));
    const before = performance.now();
    const reply = await project.app.request(`/api/stints/${stint.id}/replies`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "reply", text: "Queued reply" }),
    });
    const replyMs = performance.now() - before;
    await appendFile(
      join(root, `.stintwork/local/stints/${stint.id}.jsonl`),
      `${JSON.stringify({ type: "event", at: new Date().toISOString(), event: { type: "message", id: "external", text: "External update" } })}\n`,
    );
    await expect
      .poll(async () =>
        (await readActive()).events.some((event: { id?: string }) => event.id === "external"),
      )
      .toBe(true);
    expect(count).toBeLessThan(220);
    await completed;
    await new Promise((resolve) => setTimeout(resolve, 30));
    histogram.disable();
    const p99 = histogram.percentile(99) / 1e6;
    console.log(
      `stream responsiveness: p99=${p99.toFixed(1)}ms reply=${replyMs.toFixed(1)}ms chunks=${count}`,
    );
    expect(reply.status).toBe(202);
    expect(p99).toBeLessThan(100);
    expect(replyMs).toBeLessThan(200);
    const recorded = await readActive();
    expect(
      recorded.events.find(
        (event: { type: string; text?: string }) =>
          event.type === "message" && event.text?.startsWith("chunk "),
      ).text,
    ).toBe("chunk ".repeat(220));
    expect(
      recorded.events.some(
        (event: { message?: { code?: string } }) =>
          event.message?.code === "stream.dependenciesReady",
      ),
    ).toBe(true);
    expect(
      recorded.events.some(
        (event: { message?: { code?: string } }) => event.message?.code === "stream.wroteWorkflow",
      ),
    ).toBe(true);
    expect(
      recorded.events.some(
        (event: { type: string; id?: string }) =>
          event.type === "developer_message" && event.id === "reply",
      ),
    ).toBe(true);
    // Regression guard (ticket 26): 140–215 ms measured with 100 work items; ticket 27 targets 100 ms.
    expect(startP99).toBeLessThan(250);
  } finally {
    await project.stop();
    await rm(parent, { recursive: true, force: true });
    vi.unstubAllEnvs();
  }
}, 90000);
