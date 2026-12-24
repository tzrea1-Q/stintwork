// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createFakeAgentLauncher } from "@stintwork/agents/testing";
import {
  readExecutableIdentity,
  readSourceConfirmations,
  recordSourceConfirmation,
  createAgentRegistry,
  type AgentLauncher,
  type AgentPreparationOptions,
  type PreparedAgent,
} from "@stintwork/agents";
import type { ProjectSnapshot, Stint } from "@stintwork/core";
import { afterEach, expect, test, vi } from "vitest";
import type { WebSocket } from "ws";
import type { StintServerOptions } from "./stints.js";
import { createProjectServer } from "./index.js";
import { codexProfile } from "../../agents/src/profiles.js";
import { writeStartIntent } from "./next-start.js";
const fixtures: {
  parent: string;
  project: ReturnType<typeof createProjectServer>;
  socket?: WebSocket;
}[] = [];
const ticketPath = ".scratch/first/issues/01-first.md";
async function fixture(
  launchAgent: AgentLauncher = createFakeAgentLauncher([
    { type: "message", text: "Hello " },
    { type: "delay", milliseconds: 200 },
    { type: "message", text: "world" },
    { type: "end" },
  ]),
  options: StintServerOptions = {},
) {
  const parent = await mkdtemp(join(tmpdir(), "stintwork-stints-"));
  const root = join(parent, "project");
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", root]);
  for (const [path, content] of Object.entries({
    "web/index.html": "<!doctype html><title>Stintwork</title>",
    "AGENTS.md": "Conventions",
    ".gitignore": ".stintwork/local/\n",
    ".scratch/first/workflow.yaml":
      "workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n",
    ".scratch/first/spec.md": "# First",
    [ticketPath]: "# First\nStatus: ready-for-agent\nBlocked by: none",
  })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  execFileSync("git", ["add", "."], { cwd: root });
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Tests",
      "-c",
      "user.email=tests@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "Fixture",
    ],
    { cwd: root },
  );
  const project = createProjectServer(root, join(root, "web"), {
    launchAgent,
    modelCatalogPath: join(parent, "model-catalog.json"),
    sourceConfirmationDirectory: join(parent, "confirmations"),
    ...options,
  });
  const tracked = { parent, project, socket: undefined as WebSocket | undefined };
  fixtures.push(tracked);
  return { root, project, tracked };
}
afterEach(async () => {
  for (const { parent, project, socket } of fixtures.splice(0)) {
    socket?.terminate();
    await project.stop();
    await rm(parent, { recursive: true, force: true });
  }
  vi.unstubAllEnvs();
});

const selectedPreparation = {
  agent: "codex",
  source: "bundled",
  reason: "below-tested-range",
  adapterVersion: "2.1.1",
  executable: {
    path: process.execPath,
    version: "0.159.3",
    identity: readExecutableIdentity(process.execPath)?.identity ?? "fixture",
  },
  adapterEntry: "/fixture/cache/adapter.js",
  cacheKey: "a".repeat(64),
  lockDigest: "b".repeat(64),
} satisfies PreparedAgent;

async function streamedStart(
  project: ReturnType<typeof createProjectServer>,
  signal?: AbortSignal,
) {
  const response = await project.app.request("/api/stints", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    body: JSON.stringify({ workItem: "first", ticket: 1, agent: "codex" }),
  });
  if (!response.body) throw new Error("Expected a start stream");
  const reader = response.body.getReader();
  let pending = "";
  const decoder = new TextDecoder();
  const messages: {
    type: string;
    stintId?: string;
    progress?: { phase: string };
    status?: number;
    body?: unknown;
  }[] = [];
  async function until(type: string, phase?: string) {
    for (;;) {
      const found = messages.find(
        (event) => event.type === type && (!phase || event.progress?.phase === phase),
      );
      if (found) return found;
      const { value, done } = await reader.read();
      if (done) throw new Error("Stream ended before expected event");
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      messages.push(...lines.filter(Boolean).map((line) => JSON.parse(line)));
    }
  }
  return { until, messages };
}

async function finished(project: ReturnType<typeof createProjectServer>, id: string) {
  await expect
    .poll(
      async () => {
        const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
        return snapshot.workItems[0].stints.find((stint) => stint.id === id)?.status;
      },
      { timeout: 10_000 },
    )
    .toBe("finished");
}

test("a confirmed source is reused by a new server", async () => {
  const launch: AgentLauncher = () => ({
    ready: Promise.resolve(),
    done: Promise.resolve({ stopReason: "end_turn" }),
    cancel: async () => {},
  });
  const prepareAgent = vi.fn(async (options: AgentPreparationOptions) => {
    await options.beforePrepare?.(
      { ...selectedPreparation, phase: "selected" },
      options.signal as AbortSignal,
    );
    return selectedPreparation;
  });
  const { root, project, tracked } = await fixture(launch, { prepareAgent });
  // Both servers use a private machine store for this test.
  // The first server must be recreated to inject the directory before confirmation.
  await project.stop();
  const opts = {
    launchAgent: launch,
    prepareAgent,
    sourceConfirmationDirectory: join(tracked.parent, "confirmations"),
    modelCatalogPath: join(tracked.parent, "catalog.json"),
  };
  const firstServer = createProjectServer(root, join(root, "web"), opts);
  tracked.project = firstServer;
  const first = await streamedStart(firstServer);
  const confirmation = await first.until("preparation", "confirm");
  expect(
    (
      await firstServer.app.request(`/api/stints/${confirmation.stintId}/confirm-agent`, {
        method: "POST",
      })
    ).status,
  ).toBe(200);
  expect((await first.until("result")).status).toBe(201);
  await finished(firstServer, confirmation.stintId as string);
  await firstServer.stop();
  const restarted = createProjectServer(root, join(root, "web"), opts);
  tracked.project = restarted;
  const second = await streamedStart(restarted);
  const result = await second.until("result");
  expect(result.status).toBe(201);
  expect(second.messages.some((message) => message.progress?.phase === "confirm")).toBe(false);
  await finished(restarted, (result.body as { stint: Stint }).stint.id);
});

async function retryFixture(warm = false, nextStage = false) {
  const event = {
    ...selectedPreparation,
    source: "installed" as const,
    phase: "selected" as const,
  };
  const prepareAgent = vi.fn(async (options: AgentPreparationOptions) => {
    if (!warm) await options.beforePrepare?.(event, options.signal ?? new AbortController().signal);
    else await options.beforeUseCached?.(event, options.signal ?? new AbortController().signal);
    return { ...selectedPreparation, source: "installed" as const };
  });
  const launchAgent: AgentLauncher = () => ({
    ready: Promise.resolve(),
    done: Promise.resolve({ stopReason: "end_turn" }),
    cancel: async () => {},
  });
  const { root, project, tracked } = await fixture(launchAgent, { prepareAgent });
  await project.stop();
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  execFileSync(
    "git",
    ["worktree", "add", "-b", "stintwork/first", join(tracked.parent, "project-worktrees/first")],
    { cwd: root, stdio: "ignore" },
  );
  if (nextStage) {
    await writeFile(
      join(tracked.parent, "project-worktrees/first/.scratch/first/workflow.yaml"),
      `workflow: feature\nstage: implement\nstages:\n  clarify:\n    approved: {by: You, at: '2020-01-01T00:00:00Z', commit: ${commit}}\n  implement:\n    agent: codex\n`,
    );
    execFileSync("git", ["add", ".scratch/first/workflow.yaml"], {
      cwd: join(tracked.parent, "project-worktrees/first"),
    });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Tests",
        "-c",
        "user.email=tests@example.invalid",
        "commit",
        "-qm",
        "Approve clarify",
      ],
      {
        cwd: join(tracked.parent, "project-worktrees/first"),
      },
    );
  }
  writeStartIntent(root, {
    workItem: "first",
    cause: {
      stage: nextStage ? "clarify" : "implement",
      ...(nextStage ? {} : { ticket: 1 }),
      commit,
    },
    targetStage: "implement",
    ...(nextStage ? {} : { ticket: 1 }),
    agent: "codex",
    settings: { permissionLevel: "ask" },
    startId: "retry-1",
    state: "blocked",
    attempts: [],
    lastFailure: { code: "agent-not-prepared" },
  });
  const directory = join(tracked.parent, "confirmations");
  const agent = {
    ...codexProfile,
    launch: launchAgent,
    availability: { available: false, canStart: true, kind: "not-prepared" as const },
    detectAvailability: async () => ({
      available: false,
      canStart: true,
      kind: "not-prepared" as const,
    }),
  };
  const restarted = createProjectServer(root, join(root, "web"), {
    launchAgent,
    prepareAgent,
    agentRegistry: createAgentRegistry([agent]),
    sourceConfirmationDirectory: directory,
    modelCatalogPath: join(tracked.parent, "model-catalog.json"),
  });
  tracked.project = restarted;
  const retry = () =>
    restarted.app.request("/api/work-items/first/next-start/retry", {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
  return { event, directory, restarted, retry };
}

async function expectStarted(project: ReturnType<typeof createProjectServer>) {
  await expect
    .poll(
      async () =>
        (await (await project.app.request("/api/work-items/first/next-start")).json()).state,
      { timeout: 10000 },
    )
    .toBe("started");
}

test("automatic retry after relaunch uses the matching confirmation", async () => {
  const { event, directory, restarted, retry } = await retryFixture();
  await recordSourceConfirmation(directory, event);
  const response = await retry();
  expect(response.status, await response.clone().text()).toBe(202);
  await expectStarted(restarted);
});

test.each([
  "identity",
  "path",
  "version",
  "source",
  "adapterVersion",
  "cacheKey",
  "lockDigest",
] as const)("automatic retry requires confirmation when %s changes", async (field) => {
  const { event, directory, retry } = await retryFixture();
  const old =
    field === "identity" || field === "path" || field === "version"
      ? { ...event, executable: { ...event.executable, [field]: "old" } }
      : field === "source"
        ? { ...event, source: "bundled" as const }
        : { ...event, [field]: "old" };
  await recordSourceConfirmation(directory, old);
  const response = await retry();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ code: "agent-not-prepared", preparation: event });
});

test("automatic retry rejects corrupt confirmations", async () => {
  const { event, directory, retry } = await retryFixture();
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "source-confirmations.json"), "not json");
  const response = await retry();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ code: "agent-not-prepared", preparation: event });
});

test("a cold cache without a record still requires confirmation", async () => {
  const { event, retry } = await retryFixture();
  const response = await retry();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ code: "agent-not-prepared", preparation: event });
});

test("automatic retry accepts a warm verified cache", async () => {
  const { event, directory, restarted, retry } = await retryFixture(true);
  const response = await retry();
  expect(response.status, await response.clone().text()).toBe(202);
  await expectStarted(restarted);
  expect(await readSourceConfirmations(directory)).toHaveLength(1);
  expect(await readSourceConfirmations(directory)).toEqual(
    expect.arrayContaining([expect.objectContaining({ cacheKey: event.cacheKey })]),
  );
});

test("a next-stage start after relaunch accepts a warm cache without a record", async () => {
  const { directory, restarted, retry } = await retryFixture(true, true);
  const response = await retry();
  expect(response.status, await response.clone().text()).toBe(202);
  await expectStarted(restarted);
  expect(await readSourceConfirmations(directory)).toHaveLength(1);
});

test("one confirmation starts a changed warm selection", async () => {
  const { event, directory, restarted, retry } = await retryFixture(true);
  await recordSourceConfirmation(directory, { ...event, cacheKey: "old" });
  const response = await retry();
  expect(response.status).toBe(409);
  const { preparation } = await response.json();
  const confirmed = await restarted.app.request("/api/work-items/first/next-start/retry", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ confirm: true, preparation }),
  });
  expect(confirmed.status).toBe(202);
  await expectStarted(restarted);
  expect(await readSourceConfirmations(directory)).toEqual(
    expect.arrayContaining([expect.objectContaining({ cacheKey: event.cacheKey })]),
  );
});

test.each([
  "identity",
  "path",
  "version",
  "source",
  "adapterVersion",
  "cacheKey",
  "lockDigest",
] as const)("warm retry asks when %s changes", async (field) => {
  const { event, directory, retry } = await retryFixture(true);
  const old =
    field === "identity" || field === "path" || field === "version"
      ? { ...event, executable: { ...event.executable, [field]: "old" } }
      : field === "source"
        ? { ...event, source: "bundled" as const }
        : { ...event, [field]: "old" };
  await recordSourceConfirmation(directory, old);
  expect((await retry()).status).toBe(409);
});

test("a record write failure is logged and does not prevent a warm start", async () => {
  const { directory, restarted, retry } = await retryFixture(true);
  await writeFile(directory, "not a directory");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await retry()).status).toBe(202);
    await expectStarted(restarted);
    expect(log).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
  }
});
