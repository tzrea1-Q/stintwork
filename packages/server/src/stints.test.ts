// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import {
  type AgentLauncher,
  type AgentPreparationOptions,
  type AgentStintOptions,
  type AgentStintResult,
  adapterPins,
  createAgentRegistry,
  createClaudeCodeAgent,
  createCodexAgent,
  type PreparedAgent,
  ProcessOwnershipError,
  readExecutableIdentity,
} from "@stintwork/agents";
import { createFakeAgentLauncher, sourceNodeArgs } from "@stintwork/agents/testing";
import {
  type Brief,
  foldStintLog,
  pendingStintQuestions,
  pendingStintPermissions,
  isStintLogEntry,
  type ProjectSnapshot,
  type Stint,
  type StintLiveMessage,
  type StintLogEntry,
} from "@stintwork/core";
import * as git from "@stintwork/git";
import { afterEach, expect, test, vi } from "vitest";
import { WebSocket } from "ws";
import { codexProfile } from "../../agents/src/profiles.js";
import { claudeSchema, codexSchema } from "../test/question-schemas.js";
import * as briefPreview from "./brief-preview.js";
import { createProjectServer } from "./index.js";
import * as repoFiles from "./repo-files.js";
import * as stintHistory from "./stint-history.js";
import type { StintServerOptions } from "./stints.js";
import * as workflowWrites from "./workflow-writes.js";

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
    sourceConfirmationDirectory: parent,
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

test("model loading requires explicit confirmation before preparing a missing adapter", async () => {
  let prepares = 0;
  let launches = 0;
  const detectAvailability = vi.fn(async () => ({ available: true }));
  const entry = {
    ...codexProfile,
    detectAvailability,
    prepare: async (options: Omit<AgentPreparationOptions, "agent">) => {
      prepares++;
      await options.beforePrepare?.(
        {
          agent: "codex",
          adapterVersion: "2.1.1",
          source: "bundled",
          reason: "missing",
          phase: "selected",
          downloadBytes: 1234,
        },
        options.signal ?? new AbortController().signal,
      );
      return {
        source: "installed" as const,
        reason: "native" as const,
        executable: { path: process.execPath, version: "test", identity: "test" },
      };
    },
    launch: (options: AgentStintOptions) => {
      launches++;
      options.onEvent({
        type: "other",
        kind: "config_option_update",
        update: {
          configOptions: [
            {
              id: "model",
              category: "model",
              name: "Model",
              currentValue: "m",
              options: [{ value: "m", name: "M" }],
            },
          ],
        },
      });
      return { done: Promise.resolve({ stopReason: "end_turn" }), cancel: async () => {} };
    },
  };
  const { project } = await fixture(undefined, { agentRegistry: createAgentRegistry([entry]) });
  const send = (confirm: boolean) =>
    project.app.request("/api/agents/codex/models", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm }),
    });
  expect((await (await project.app.request("/api/agents/models")).json()).agents).toEqual({});
  expect(detectAvailability).not.toHaveBeenCalled();
  const missing = await send(false);
  expect(missing.status).toBe(409);
  expect(await missing.json()).toMatchObject({
    code: "download-required",
    download: { downloadBytes: 1234, source: "bundled" },
  });
  expect(launches).toBe(0);
  expect((await send(true)).status).toBe(200);
  expect(prepares).toBe(2);
  expect(launches).toBe(1);
  expect(
    (await (await project.app.request("/api/agents/models")).json()).agents.codex.options[0]
      .currentValue,
  ).toBe("m");
});

test("cached model loading is single flight and never requires a download confirmation", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  let cancelled = 0;
  const entry = {
    ...codexProfile,
    prepare: async () => {
      calls++;
      await gate;
      return {
        source: "installed" as const,
        reason: "native" as const,
        executable: { path: process.execPath, version: "test", identity: "test" },
      };
    },
    launch: (options: AgentStintOptions) => {
      options.onEvent({
        type: "other",
        kind: "config_option_update",
        update: {
          configOptions: [
            { id: "model", name: "Model", currentValue: "a", options: [{ value: "a", name: "A" }] },
          ],
        },
      });
      return {
        done: Promise.resolve({ stopReason: "end_turn" }),
        cancel: async () => {
          cancelled++;
        },
      };
    },
  };
  const { project } = await fixture(undefined, { agentRegistry: createAgentRegistry([entry]) });
  const load = () =>
    project.app.request("/api/agents/codex/models", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
  const first = load();
  const second = load();
  try {
    await expect.poll(() => calls).toBe(1);
    release();
    expect((await first).status).toBe(200);
    expect((await second).status).toBe(200);
    expect(cancelled).toBe(1);
  } finally {
    release();
  }
});

test("confirmed model preparation records the source and changed warm sources ask again", async () => {
  let selected = selectedPreparation;
  let cold = true;
  const agent = {
    ...codexProfile,
    prepare: async (options: Omit<AgentPreparationOptions, "agent">) => {
      const event = { ...selected, phase: "selected" as const };
      if (cold)
        await options.beforePrepare?.(event, options.signal ?? new AbortController().signal);
      else await options.beforeUseCached?.(event, options.signal ?? new AbortController().signal);
      return selected;
    },
    launch: () => ({ done: Promise.resolve({ stopReason: "end_turn" }), cancel: async () => {} }),
  };
  const { project, tracked } = await fixture(undefined, {
    agentRegistry: createAgentRegistry([agent]),
  });
  const load = (confirm: boolean) =>
    project.app.request("/api/agents/codex/models", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm }),
    });
  expect((await load(false)).status).toBe(409);
  expect((await load(true)).status).toBe(200);
  expect(
    JSON.parse(await readFile(join(tracked.parent, "source-confirmations.json"), "utf8")),
  ).toHaveLength(1);
  cold = false;
  selected = { ...selected, cacheKey: "c".repeat(64) };
  expect((await load(false)).status).toBe(409);
  expect((await load(true)).status).toBe(200);
});

test("starting a stint cancels and awaits the same agent's quiet model load", async () => {
  let started = false;
  let cleaned = false;
  const entry = {
    ...codexProfile,
    prepare: async ({ signal }: Omit<AgentPreparationOptions, "agent">) => {
      started = true;
      await new Promise<void>((resolve) =>
        signal?.addEventListener(
          "abort",
          () => {
            cleaned = true;
            resolve();
          },
          { once: true },
        ),
      );
      throw new Error("cancelled");
    },
    launch: vi.fn(),
  };
  const launch: AgentLauncher = () => {
    expect(cleaned).toBe(true);
    return { done: Promise.resolve({ stopReason: "end_turn" }), cancel: async () => {} };
  };
  const { project } = await fixture(launch, { agentRegistry: createAgentRegistry([entry]) });
  const load = project.app.request("/api/agents/codex/models", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ quiet: true }),
  });
  await expect.poll(() => started).toBe(true);
  const response = await start(project);
  expect(response.status).toBe(201);
  expect(cleaned).toBe(true);
  expect((await load).status).toBe(409);
});

test("starting a stint waits for the quiet model probe process to be cleaned up", async () => {
  let running = false;
  let cleaned = false;
  let cancelled = false;
  let finish!: (result: AgentStintResult) => void;
  const done = new Promise<AgentStintResult>((resolve) => {
    finish = resolve;
  });
  const entry = {
    ...codexProfile,
    launch: () => {
      running = true;
      return {
        done,
        cancel: async () => {
          cancelled = true;
        },
      };
    },
  };
  const launch: AgentLauncher = () => {
    expect(cleaned).toBe(true);
    return { done: Promise.resolve({ stopReason: "end_turn" }), cancel: async () => {} };
  };
  const { project } = await fixture(launch, { agentRegistry: createAgentRegistry([entry]) });
  const load = project.app.request("/api/agents/codex/models", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ quiet: true }),
  });
  await expect.poll(() => running).toBe(true);
  const starting = start(project);
  await expect.poll(() => cancelled).toBe(true);
  expect(cleaned).toBe(false);
  cleaned = true;
  finish({ stopReason: "cancelled" });
  expect((await starting).status).toBe(201);
  expect(cleaned).toBe(true);
  expect((await load).status).toBe(409);
});

test("confirmed model loading waits for an unconfirmed request and retries preparation", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const entry = {
    ...codexProfile,
    prepare: async (options: Omit<AgentPreparationOptions, "agent">) => {
      calls++;
      if (calls === 1) await gate;
      await options.beforePrepare?.(
        {
          agent: "codex",
          adapterVersion: "test",
          source: "bundled",
          reason: "missing",
          phase: "selected",
          downloadBytes: 1234,
        },
        options.signal ?? new AbortController().signal,
      );
      return {
        source: "installed" as const,
        reason: "native" as const,
        executable: { path: process.execPath, version: "test", identity: "test" },
      };
    },
    launch: () => ({ done: Promise.resolve({ stopReason: "end_turn" }), cancel: async () => {} }),
  };
  const { project } = await fixture(undefined, { agentRegistry: createAgentRegistry([entry]) });
  const send = (confirm: boolean) =>
    project.app.request("/api/agents/codex/models", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm }),
    });
  const first = send(false);
  await expect.poll(() => calls).toBe(1);
  const second = send(true);
  release();
  expect((await first).status).toBe(409);
  expect((await second).status).toBe(200);
  expect(calls).toBe(2);
});
function start(
  project: ReturnType<typeof createProjectServer>,
  body: unknown = { workItem: "first", ticket: 1, agent: "codex" },
) {
  return project.app.request("/api/stints", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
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

test("an injected agent-neutral launcher records messages and a finished stint without sockets", async () => {
  const { root, project } = await fixture(({ onEvent }) => ({
    done: Promise.resolve().then(() => {
      onEvent({ type: "message_delta", id: "1", text: "Recorded message" });
      return { stopReason: "end_turn" };
    }),
    cancel: async () => {},
  }));
  const response = await start(project);
  expect(response.status).toBe(201);
  const { stint }: { stint: Stint } = await response.json();
  await finished(project, stint.id);
  const log = await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8");
  expect(
    foldStintLog(
      log
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    ),
  ).toMatchObject({
    status: "finished",
    events: [{ type: "message", text: "Recorded message" }],
  });
});

test("starting settings are logged before launch and passed to the agent", async () => {
  let options: AgentStintOptions | undefined;
  const { root, project } = await fixture((request) => {
    options = request;
    return { done: Promise.resolve({ stopReason: "end_turn" }), cancel: async () => {} };
  });
  const response = await start(project, {
    workItem: "first",
    ticket: 1,
    agent: "codex",
    model: "m",
    reasoning_effort: "high",
    speed: "on",
  });
  expect(response.status).toBe(201);
  const { stint }: { stint: Stint } = await response.json();
  expect(options?.pendingSettings).toMatchObject({
    model: "m",
    reasoning_effort: "high",
    speed: "on",
  });
  const text = await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8");
  const events =
    foldStintLog(
      text
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    )?.events ?? [];
  expect(
    events.filter((event) => event.type === "other" && event.kind === "settings_requested"),
  ).toEqual([
    {
      type: "other",
      kind: "settings_requested",
      update: { setting: "model", value: "m", source: "manual" },
    },
    {
      type: "other",
      kind: "settings_requested",
      update: { setting: "reasoning_effort", value: "high", source: "manual" },
    },
    {
      type: "other",
      kind: "settings_requested",
      update: { setting: "speed", value: "on", source: "manual" },
    },
  ]);
});

test("a fresh catalog backfills the newest recorded stint without launching an agent", async () => {
  const { root, project } = await fixture(({ onEvent }) => ({
    done: Promise.resolve().then(() => {
      onEvent({
        type: "other",
        kind: "config_option_update",
        update: {
          configOptions: [
            {
              id: "model",
              category: "model",
              name: "Model",
              currentValue: "saved",
              options: [{ value: "saved", name: "Saved" }],
            },
          ],
        },
      });
      return { stopReason: "end_turn" };
    }),
    cancel: async () => {},
  }));
  const response = await start(project);
  const { stint }: { stint: Stint } = await response.json();
  await finished(project, stint.id);
  const launch = vi.fn();
  const other = createProjectServer(root, join(root, "web"), {
    agentRegistry: createAgentRegistry([{ ...codexProfile, launch }]),
    modelCatalogPath: join(root, "missing-model-cache.json"),
  });
  try {
    const catalog = await (await other.app.request("/api/agents/models")).json();
    expect(catalog.agents.codex.options[0].currentValue).toBe("saved");
    expect(launch).not.toHaveBeenCalled();
  } finally {
    await other.stop();
  }
});

test("a complete model catalog does not read stint logs", async () => {
  const { root } = await fixture();
  const cachePath = join(root, "catalog-test.json");
  await writeFile(
    cachePath,
    JSON.stringify({
      codex: {
        options: [
          { id: "model", name: "Model", currentValue: "a", options: [{ value: "a", name: "A" }] },
        ],
        effortsByModel: {},
      },
    }),
  );
  const server = createProjectServer(root, join(root, "web"), {
    agentRegistry: createAgentRegistry([{ ...codexProfile, launch: vi.fn() }]),
    modelCatalogPath: cachePath,
  });
  const read = vi.spyOn(repoFiles, "createNodeRepoFiles");
  try {
    expect((await server.app.request("/api/agents/models")).status).toBe(200);
    expect(read).not.toHaveBeenCalled();
  } finally {
    read.mockRestore();
    await server.stop();
  }
});

test("the workflow setup note persists its code and agent without translating the agent stream", async () => {
  const { root, project } = await fixture(({ onEvent }) => ({
    done: Promise.resolve().then(() => {
      onEvent({ type: "message", id: "agent-note", text: "Agent text 原文" });
      return { stopReason: "end_turn" };
    }),
    cancel: async () => {},
  }));
  await writeFile(
    join(root, ".scratch/first/workflow.yaml"),
    "workflow: feature\nstage: implement\n",
  );
  execFileSync("git", ["add", ".scratch/first/workflow.yaml"], { cwd: root });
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
      "Unassigned stage fixture",
    ],
    { cwd: root },
  );
  const { stint } = await (await start(project)).json();
  await finished(project, stint.id);
  const entries = (await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const expected = {
    type: "message",
    id: "setup-1",
    text: "Wrote workflow.yaml with the workflow, stage and Codex for this stage.\n",
    message: { code: "stream.wroteWorkflow", params: { agent: "Codex" } },
  };
  expect(entries.find((entry) => entry.event?.id === "setup-1")?.event).toEqual(expected);
  const recorded = await (await project.app.request(`/api/stints/${stint.id}`)).json();
  // Indexed events carry their log timestamp (ticket 23); the setup note itself is unchanged.
  expect(recorded.stint.events.find((event: { id?: string }) => event.id === "setup-1")).toEqual({
    ...expected,
    at: expect.any(String),
  });
  expect(recorded.stint.events.find((event: { id?: string }) => event.id === "agent-note")).toEqual(
    { type: "message", id: "agent-note", text: "Agent text 原文", at: expect.any(String) },
  );
});

test("an agent that ends its own turn as cancelled finishes rather than reading as stopped", async () => {
  const { root, project } = await fixture(() => ({
    done: Promise.resolve({ stopReason: "cancelled" }),
    cancel: async () => {},
  }));
  const response = await start(project);
  const { stint }: { stint: Stint } = await response.json();
  await finished(project, stint.id);
  const log = await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8");
  const entries = log
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(foldStintLog(entries)?.status).toBe("finished");
  expect(entries.at(-1)).toMatchObject({ type: "ended", stopReason: "cancelled" });
});

test("an authored stop-reason diagnostic persists its code and unchanged English", async () => {
  const { root, project } = await fixture(() => ({
    done: Promise.resolve({ stopReason: "max_tokens" }),
    cancel: async () => {},
  }));
  const { stint } = await (await start(project)).json();
  await expect
    .poll(
      async () =>
        (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.status,
    )
    .toBe("failed");
  const entries = (await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(entries.at(-1).error).toBe("Agent ended the stint with stop reason: max_tokens.");
  expect(entries.at(-1).errorMessage).toEqual({
    code: "stint.stopReason",
    params: { reason: "max_tokens" },
  });
});

test("fills the preview with the ticket worktree at launch and preserves it across stints", async () => {
  const { root, project } = await fixture();
  const preview: Brief = await (
    await project.app.request("/api/work-items/first/tickets/1/brief-preview")
  ).json();
  const response = await start(project);
  expect(response.status).toBe(201);
  const { stint }: { stint: Stint } = await response.json();
  expect(stint.status).toBe("running");
  expect(stint.brief).toEqual({
    ...preview,
    prompt: preview.prompt.replace(
      "Stintwork will assign the ticket branch and working directory at start.",
      `Work and run checks in the ticket worktree at ${stint.worktree.path} on branch ${stint.worktree.branch}. Stintwork will merge the ticket. Do not merge it yourself.`,
    ),
  });
  const conflict = await start(project);
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toEqual({
    reason: "A stint is already active for this work item.",
    reasonMessage: { code: "stint.alreadyActive" },
  });
  await finished(project, stint.id);
  const log = await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8");
  const entries: StintLogEntry[] = log
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(entries.filter((entry) => entry.type !== "recovery").map((entry) => entry.type)).toEqual([
    "started",
    "event",
    "event",
    "ended",
  ]);
  expect(foldStintLog(entries)).toMatchObject({
    status: "finished",
    events: [{ type: "message", text: "Hello world" }],
  });
  expect(
    execFileSync("git", ["branch", "--show-current"], {
      cwd: stint.worktree.path,
      encoding: "utf8",
    }).trim(),
  ).toBe(stint.worktree.branch);
  expect(stint.worktree.branch).not.toBe("stintwork/first");
  expect(
    execFileSync("git", ["check-ignore", ".stintwork/local/stints/example.jsonl"], {
      cwd: root,
      encoding: "utf8",
    }).trim(),
  ).toBe(".stintwork/local/stints/example.jsonl");
  const edit = join(stint.worktree.path, "uncommitted.txt");
  await writeFile(edit, "Preserve me");
  // An unresolved ending only permits retry. Protect edits in the previous worktree.
  const verify = await project.app.request(`/api/stints/${stint.id}/ticket-merge/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  expect(verify.status).toBe(409);
  const unsafe = await start(project);
  expect(unsafe.status).toBe(409);
  expect(await unsafe.json()).toMatchObject({ reasonMessage: { code: "brief.retryUnsafe" } });
  expect(await readFile(edit, "utf8")).toBe("Preserve me");
  const saved = join(dirname(root), "saved.txt");
  renameSync(edit, saved);
  const retry = await start(project);
  expect(retry.status).toBe(201);
  const next: { stint: Stint } = await retry.json();
  expect(next.stint.worktree.path).not.toEqual(stint.worktree.path);
  renameSync(saved, edit);
  await finished(project, next.stint.id);
  expect(await readFile(join(stint.worktree.path, "uncommitted.txt"), "utf8")).toBe("Preserve me");
  const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
  expect(snapshot.workItems[0].activeStint).toBeNull();
  expect(snapshot.workItems[0].stints).toHaveLength(2);
  expect(await readdir(join(root, ".stintwork/local/stints"))).toHaveLength(2);
});

test.each(["allow", "cancel"])(
  "permission %s waits without a UI, reaches ACP and is logged",
  async (optionId) => {
    const { root, project } = await fixture(
      createFakeAgentLauncher([
        { type: "message", text: "Before permission. " },
        {
          type: "permission",
          toolCall: { toolCallId: "git-add", title: "Escalate git add", kind: "execute" },
          options: [
            { optionId: "allow", name: "Yes, proceed", kind: "allow_once" },
            {
              optionId: "cancel",
              name: "No, and tell Codex what to do differently",
              kind: "reject_once",
            },
          ],
          expectedOptionId: optionId,
        },
        { type: "message", text: "Allowed to continue." },
        { type: "end" },
      ]),
    );
    const response = await start(project);
    expect(response.status).toBe(201);
    const { stint }: { stint: Stint } = await response.json();
    let pending: Extract<Stint["events"][number], { type: "permission_request" }> | undefined;
    await expect
      .poll(async () => {
        const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
        pending = snapshot.workItems[0].activeStint?.events.find(
          (event) => event.type === "permission_request",
        );
        return pending?.requestId;
      })
      .toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const waiting = await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8");
    expect(waiting).not.toContain('"type":"ended"');
    expect(waiting).not.toContain("Allowed to continue.");
    expect(pending).toMatchObject({
      automatic: false,
      title: "Escalate git add",
      kind: "execute",
      options: [
        { optionId: "allow", name: "Yes, proceed" },
        { optionId: "cancel", kind: "reject_once" },
      ],
    });
    const url = `/api/stints/${stint.id}/permissions/${pending?.requestId}`;
    const answer = (body: unknown, path = url) =>
      project.app.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(body as object), attemptId: pending?.attemptId }),
      });
    expect((await answer({ optionId: "invented" })).status).toBe(400);
    expect((await answer({})).status).toBe(400);
    expect((await answer({ optionId }, url.replace(stint.id, "another-stint"))).status).toBe(409);
    expect(
      (
        await project.app.request(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: "https://untrusted.example" },
          body: JSON.stringify({ optionId }),
        })
      ).status,
    ).toBe(403);
    expect((await project.app.request(url, { method: "POST", body: "{}" })).status).toBe(400);
    expect(
      (
        await project.app.request(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{",
        })
      ).status,
    ).toBe(400);
    expect((await answer({ optionId })).status).toBe(200);
    expect((await answer({ optionId })).status).toBe(409);
    await finished(project, stint.id);
    const entries: StintLogEntry[] = (
      await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8")
    )
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const permission = {
      type: "permission",
      requestId: pending?.requestId,
      attemptId: pending?.attemptId,
      toolCallId: "git-add",
      title: "Escalate git add",
      kind: "execute",
      automatic: false,
      decision: {
        outcome: "selected",
        optionId,
        kind: optionId === "allow" ? "allow_once" : "reject_once",
      },
    };
    if (!pending) throw new Error("Expected the pending permission request.");
    const { raisedAt, ...loggedRequest } = pending;
    expect(
      entries.find((entry) => entry.type === "event" && entry.event.type === "permission_request"),
    ).toEqual({ type: "event", at: raisedAt, event: loggedRequest });
    expect(foldStintLog(entries)?.events).toContainEqual(pending);
    expect(
      entries.find((entry) => entry.type === "event" && entry.event.type === "permission"),
    ).toMatchObject({ type: "event", event: permission });
    expect(entries.at(-1)).toMatchObject({
      type: "ended",
      status: "finished",
      stopReason: optionId === "allow" ? "end_turn" : "cancelled",
    });
    expect(foldStintLog(entries)?.events).toContainEqual(permission);
    expect(
      entries.some(
        (entry) =>
          entry.type === "event" &&
          entry.event.type === "message_delta" &&
          entry.event.text === "Allowed to continue.",
      ),
    ).toBe(optionId === "allow");
  },
);

test("server shutdown cancels a pending permission rather than hanging or retaining an answerable request", async () => {
  const { root, project } = await fixture(
    createFakeAgentLauncher([
      {
        type: "permission",
        toolCall: { toolCallId: "git" },
        options: [{ optionId: "allow", name: "Yes", kind: "allow_once" }],
      },
    ]),
  );
  const { stint }: { stint: Stint } = await (await start(project)).json();
  let requestId: string | undefined;
  await expect
    .poll(async () => {
      const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
      const event = snapshot.workItems[0].activeStint?.events.find(
        (entry) => entry.type === "permission_request",
      );
      requestId = event?.requestId;
      return requestId;
    })
    .toBeTruthy();
  await project.stop();
  const entries: StintLogEntry[] = (
    await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8")
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(entries.at(-1)).toMatchObject({ type: "ended", status: "interrupted" });
  expect(foldStintLog(entries)?.events).toContainEqual(
    expect.objectContaining({
      type: "permission",
      automatic: false,
      decision: { outcome: "cancelled" },
    }),
  );
  expect(
    (
      await project.app.request(`/api/stints/${stint.id}/permissions/${requestId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optionId: "allow" }),
      })
    ).status,
  ).toBe(409);
});

test("N ACP chunks persist as N bounded delta entries and fold to the full message", async () => {
  const count = 200;
  const text = "small chunk ";
  const { root, project } = await fixture(
    createFakeAgentLauncher([
      ...Array.from({ length: count }, () => ({ type: "message" as const, text })),
      { type: "end" },
    ]),
  );
  const response = await start(project);
  expect(response.status).toBe(201);
  const { stint }: { stint: Stint } = await response.json();
  await finished(project, stint.id);
  const lines = (await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8"))
    .trim()
    .split("\n");
  const entries: StintLogEntry[] = lines.map((line) => JSON.parse(line));
  const events = entries.filter((entry) => entry.type === "event");
  expect(entries.filter((entry) => entry.type !== "recovery")).toHaveLength(count + 2);
  expect(events).toHaveLength(count);
  expect(events.map((entry) => entry.event)).toEqual(
    Array.from({ length: count }, () => ({ type: "message_delta", id: "1", text })),
  );
  expect(events.every((entry) => JSON.stringify(entry).length < 150)).toBe(true);
  expect(foldStintLog(entries)).toMatchObject({
    status: "finished",
    events: [{ type: "message", id: "1", text: text.repeat(count) }],
  });
});

test("HTTP start streams ACP messages over WebSocket in durable log order and ends finished", async () => {
  const { root, project, tracked } = await fixture();
  const server = await project.start();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected TCP address");
  const url = `http://127.0.0.1:${address.port}`;
  const socket = new WebSocket(`${url.replace("http", "ws")}/api/live`);
  tracked.socket = socket;
  const messages: StintLiveMessage[] = [];
  let resolveEnded: () => void = () => {};
  const ended = new Promise<void>((resolve) => {
    resolveEnded = resolve;
  });
  socket.on("message", (data) => {
    const message = JSON.parse(data.toString());
    if (message.type === "stint") {
      messages.push(message);
      if (message.entry.type === "ended") resolveEnded();
    }
  });
  await once(socket, "open");
  const response = await fetch(`${url}/api/stints`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workItem: "first", ticket: 1, agent: "codex" }),
  });
  expect(response.status).toBe(201);
  const { stint }: { stint: Stint } = await response.json();
  await ended;
  expect(messages.map((message) => message.sequence)).toEqual(
    messages.map((_, index) => index + 1),
  );
  expect(
    messages.filter((message) => message.entry.type === "recovery").map((message) => message.entry),
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "session", sessionId: expect.any(String) }),
      expect.objectContaining({
        kind: "phase",
        progress: expect.objectContaining({ phase: "work" }),
      }),
    ]),
  );
  expect(
    messages.every((message) => message.stintId === stint.id && message.workItem === "first"),
  ).toBe(true);
  expect(
    messages
      .filter((message) => message.entry.type === "event")
      .map((message) => message.entry.type === "event" && message.entry.event),
  ).toEqual([
    { type: "message_delta", id: "1", text: "Hello " },
    { type: "message_delta", id: "1", text: "world" },
  ]);
  expect(messages.at(-1)?.entry).toMatchObject({ type: "ended", status: "finished" });
  const log = await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8");
  expect(
    log
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)),
  ).toEqual(messages.map((message) => message.entry));
  const snapshot: ProjectSnapshot = await (await fetch(`${url}/api/project`)).json();
  expect(snapshot.workItems[0].stints[0]).toMatchObject({ id: stint.id, status: "finished" });
});

test("rich events and pending permission frames broadcast in durable order and a live HTTP answer reaches ACP", async () => {
  const { root, project, tracked } = await fixture(
    createFakeAgentLauncher([
      {
        type: "update",
        update: {
          sessionUpdate: "plan",
          entries: [{ content: "Edit greeting", priority: "high", status: "in_progress" }],
        },
      },
      {
        type: "update",
        update: {
          sessionUpdate: "tool_call",
          toolCallId: "edit",
          title: "Write greeting",
          kind: "edit",
          status: "in_progress",
        },
      },
      {
        type: "update",
        update: {
          sessionUpdate: "tool_call_update",
          toolCallId: "edit",
          status: "completed",
          content: [{ type: "diff", path: "/worktree/hello.ts", oldText: null, newText: "Hello" }],
        },
      },
      {
        type: "permission",
        toolCall: { toolCallId: "git", title: "git add", kind: "execute" },
        options: [{ optionId: "allow", name: "Yes, proceed", kind: "allow_once" }],
        expectedOptionId: "allow",
      },
      {
        type: "update",
        update: {
          sessionUpdate: "plan",
          entries: [{ content: "Edit greeting", priority: "high", status: "completed" }],
        },
      },
    ]),
  );
  const server = await project.start();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected TCP address");
  const url = `http://127.0.0.1:${address.port}`;
  const socket = new WebSocket(`${url.replace("http", "ws")}/api/live`);
  tracked.socket = socket;
  const messages: StintLiveMessage[] = [];
  let permissionReady: (requestId: string) => void = () => {};
  const permission = new Promise<string>((resolve) => {
    permissionReady = resolve;
  });
  let stintEnded: () => void = () => {};
  const ended = new Promise<void>((resolve) => {
    stintEnded = resolve;
  });
  socket.on("message", (data) => {
    const message: StintLiveMessage = JSON.parse(data.toString());
    if (message.type !== "stint") return;
    messages.push(message);
    if (message.entry.type === "event" && message.entry.event.type === "permission_request")
      permissionReady(message.entry.event.requestId);
    if (message.entry.type === "ended") stintEnded();
  });
  await once(socket, "open");
  const response = await fetch(`${url}/api/stints`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workItem: "first", ticket: 1, agent: "codex" }),
  });
  const { stint }: { stint: Stint } = await response.json();
  const requestId = await permission;
  expect(messages.at(-1)?.entry).toMatchObject({
    type: "event",
    event: { type: "permission_request", requestId, automatic: false },
  });
  const answer = await fetch(`${url}/api/stints/${stint.id}/permissions/${requestId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      optionId: "allow",
      attemptId: messages
        .flatMap((message) =>
          message.entry.type === "event" &&
          message.entry.event.type === "permission_request" &&
          message.entry.event.requestId === requestId
            ? [message.entry.event.attemptId]
            : [],
        )
        .at(-1),
    }),
  });
  expect(answer.status).toBe(200);
  await ended;
  expect(messages.map((message) => message.sequence)).toEqual(
    messages.map((_message, index) => index + 1),
  );
  const entries: StintLogEntry[] = (
    await readFile(join(root, `.stintwork/local/stints/${stint.id}.jsonl`), "utf8")
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(entries).toEqual(messages.map((message) => message.entry));
  expect(foldStintLog(entries)).toMatchObject({
    status: "finished",
    events: [
      { type: "plan", entries: [{ status: "completed" }] },
      {
        type: "tool_call",
        toolCallId: "edit",
        title: "Write greeting",
        kind: "edit",
        status: "completed",
      },
      { type: "file_edit", path: "/worktree/hello.ts", newText: "Hello" },
      { type: "permission_request", requestId, automatic: false },
      {
        type: "permission",
        requestId,
        automatic: false,
        decision: { outcome: "selected", optionId: "allow" },
      },
      { type: "permission_delivery", requestId, outcome: "written" },
    ],
  });
});

test("rejects stale eligibility and untrusted or malformed start requests before any log", async () => {
  const { root, project } = await fixture();
  for (const text of [
    "# First\nStatus: resolved\nBlocked by: none",
    "# First\nStatus: open\nBlocked by: 02",
  ]) {
    await writeFile(join(root, ticketPath), text);
    expect((await start(project)).status).toBe(409);
  }
  for (const body of [
    null,
    {},
    { workItem: "first", ticket: 1, agent: "claude" },
    { workItem: "../escape", ticket: 1, agent: "codex" },
  ]) {
    expect((await start(project, body)).ok).toBe(false);
  }
  expect(
    (
      await project.app.request("/api/stints", {
        method: "POST",
        headers: { Origin: "https://untrusted.example", "Content-Type": "application/json" },
        body: "{}",
      })
    ).status,
  ).toBe(403);
  expect((await project.app.request("/api/stints", { method: "POST", body: "{}" })).status).toBe(
    400,
  );
  await expect(readdir(join(root, ".stintwork/local/stints"))).rejects.toMatchObject({
    code: "ENOENT",
  });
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

function fakePreparation(afterConfirmation: () => void = () => {}) {
  return vi.fn(async (options: AgentPreparationOptions) => {
    const event = { ...selectedPreparation, phase: "selected" as const };
    options.onProgress?.(event);
    await options.beforePrepare?.(event, options.signal as AbortSignal);
    options.signal?.throwIfAborted();
    afterConfirmation();
    options.onProgress?.({ ...event, phase: "installing" });
    return selectedPreparation;
  });
}

test("start preparation stores probed model efforts in the catalog", async () => {
  const model = {
    id: "model",
    name: "Model",
    currentValue: "a",
    options: [{ value: "a", name: "A" }],
  };
  const effort = {
    id: "reasoning_effort",
    name: "Effort",
    currentValue: "low",
    options: [{ value: "low", name: "Low" }],
  };
  const prepareAgent = async (options: AgentPreparationOptions) => {
    options.onConfigOptions?.([model, effort]);
    options.onModelOptionsProbe?.("a", [model, effort]);
    return selectedPreparation;
  };
  const launch: AgentLauncher = () => ({
    done: Promise.resolve({ stopReason: "end_turn" }),
    cancel: async () => {},
  });
  const { project } = await fixture(launch, { prepareAgent });
  expect((await start(project)).status).toBe(201);
  const catalog = await (await project.app.request("/api/agents/models")).json();
  expect(catalog.agents.codex.effortsByModel.a.options[0].value).toBe("low");
  expect(catalog.agents.codex.probedAt).toEqual(expect.any(String));
});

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

test("board/API/refresh never prepare; explicit start streams selection and waits before download", async () => {
  const download = vi.fn();
  const prepareAgent = fakePreparation(download);
  const launch = vi.fn<AgentLauncher>(() => ({
    ready: Promise.resolve(),
    done: Promise.resolve({ stopReason: "end_turn" }),
    cancel: async () => {},
  }));
  const registry = createAgentRegistry([
    {
      ...codexProfile,
      launch,
      availability: { available: false, canStart: true, kind: "missing-executable" },
    },
  ]);
  const { project } = await fixture(launch, { prepareAgent, agentRegistry: registry });
  for (const path of [
    "/api/health",
    "/api/project",
    "/api/agents",
    "/api/agents?refresh=true",
    "/api/work-items/first/tickets/1/brief-preview",
  ])
    expect((await project.app.request(path)).status).toBe(200);
  expect(prepareAgent).not.toHaveBeenCalled();
  expect(launch).not.toHaveBeenCalled();
  const stream = await streamedStart(project);
  const confirmation = await stream.until("preparation", "confirm");
  expect(download).not.toHaveBeenCalled();
  expect(launch).not.toHaveBeenCalled();
  const id = confirmation.stintId;
  expect(
    (
      await project.app.request(`/api/stints/${id}/confirm-agent`, {
        method: "POST",
        headers: { origin: "https://other.invalid" },
      })
    ).status,
  ).toBe(403);
  expect(download).not.toHaveBeenCalled();
  expect(
    (await project.app.request(`/api/stints/${id}/confirm-agent`, { method: "POST" })).status,
  ).toBe(200);
  expect((await stream.until("result")).status).toBe(201);
  expect(download).toHaveBeenCalledTimes(1);
  expect(launch).toHaveBeenCalledWith(
    expect.objectContaining({ preparedAgent: selectedPreparation }),
  );
  expect(stream.messages.some((event) => event.progress?.phase === "installing")).toBe(true);
});

test("confirmed adapter source is reused until its pin changes", async () => {
  let version = "2.1.1";
  const prepareAgent = vi.fn(async (options: AgentPreparationOptions) => {
    const event = { ...selectedPreparation, adapterVersion: version, phase: "selected" as const };
    await options.beforePrepare?.(event, options.signal as AbortSignal);
    return { ...selectedPreparation, adapterVersion: version };
  });
  const launch = vi.fn<AgentLauncher>(() => ({
    ready: Promise.resolve(),
    done: Promise.resolve({ stopReason: "end_turn" }),
    cancel: async () => {},
  }));
  const { project } = await fixture(launch, { prepareAgent });
  const first = await streamedStart(project);
  const confirmation = await first.until("preparation", "confirm");
  await project.app.request(`/api/stints/${confirmation.stintId}/confirm-agent`, {
    method: "POST",
  });
  expect((await first.until("result")).status).toBe(201);
  await finished(project, confirmation.stintId as string);
  const second = await streamedStart(project);
  const result = await second.until("result");
  expect(result.status).toBe(201);
  expect(second.messages.some((event) => event.progress?.phase === "confirm")).toBe(false);
  await finished(project, (result.body as { stint: Stint }).stint.id);
  version = "2.1.2";
  const third = await streamedStart(project);
  const changed = await third.until("preparation", "confirm");
  await project.app.request(`/api/stints/${changed.stintId}/confirm-agent`, { method: "POST" });
  expect((await third.until("result")).status).toBe(201);
});

test("installed source confirmation ignores probe timing but tracks path and version", async () => {
  let path = process.execPath;
  let version = "1.0.0";
  let elapsedMs = 0;
  const prepareAgent = vi.fn(async (options: AgentPreparationOptions) => {
    const event = {
      ...selectedPreparation,
      source: "installed" as const,
      phase: "selected" as const,
      executable: { path, version, identity: "package-identity", elapsedMs: ++elapsedMs },
    };
    await options.beforePrepare?.(event, options.signal as AbortSignal);
    return selectedPreparation;
  });
  const launch = vi.fn<AgentLauncher>(() => ({
    ready: Promise.resolve(),
    done: Promise.resolve({ stopReason: "end_turn" }),
    cancel: async () => {},
  }));
  const { project } = await fixture(launch, { prepareAgent });
  for (const change of ["first", "timing", "path", "version"]) {
    if (change === "path") path = "/different/path";
    if (change === "version") version = "2.0.0";
    const stream = await streamedStart(project);
    if (change !== "timing") {
      const confirmation = await stream.until("preparation", "confirm");
      expect(
        (
          await project.app.request(`/api/stints/${confirmation.stintId}/confirm-agent`, {
            method: "POST",
          })
        ).status,
      ).toBe(200);
    }
    const result = await stream.until("result");
    expect(result.status).toBe(201);
    expect(stream.messages.filter((event) => event.progress?.phase === "confirm")).toHaveLength(
      change === "timing" ? 0 : 1,
    );
    await finished(project, (result.body as { stint: Stint }).stint.id);
  }
});

test("preparation cancellation launches nothing and permits retry with unchanged pins", async () => {
  const download = vi.fn();
  const prepareAgent = fakePreparation(download);
  const launch = vi.fn<AgentLauncher>(() => ({
    ready: Promise.resolve(),
    done: Promise.resolve({ stopReason: "end_turn" }),
    cancel: async () => {},
  }));
  const { project, root } = await fixture(launch, { prepareAgent });
  const stream = await streamedStart(project);
  const confirmation = await stream.until("preparation", "confirm");
  expect(
    (await project.app.request(`/api/stints/${confirmation.stintId}/stop`, { method: "POST" }))
      .status,
  ).toBe(202);
  expect((await stream.until("result")).status).toBe(503);
  const cancellation = (
    await readFile(join(root, `.stintwork/local/stints/${confirmation.stintId}.jsonl`), "utf8")
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .at(-1);
  expect(cancellation.errorMessage.code).toBe("agent.preparationCancelled");
  expect(
    execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: root, encoding: "utf8" }).match(
      /^worktree /gm,
    ),
  ).toHaveLength(1);
  expect(download).not.toHaveBeenCalled();
  expect(launch).not.toHaveBeenCalled();
  const retry = await streamedStart(project);
  const again = await retry.until("preparation", "confirm");
  await project.app.request(`/api/stints/${again.stintId}/confirm-agent`, { method: "POST" });
  expect((await retry.until("result")).status).toBe(201);
  expect(prepareAgent).toHaveBeenCalledTimes(2);
});

test("preparation authentication-required records a failure and points to the developer's login", async () => {
  const launch = vi.fn<AgentLauncher>();
  const error = Object.assign(new Error("Authentication required"), { code: -32000 });
  const registry = createAgentRegistry([{ ...codexProfile, launch }]);
  const { project, root } = await fixture(launch, {
    agentRegistry: registry,
    prepareAgent: async () => {
      throw error;
    },
  });
  const response = await start(project);
  expect(response.status).toBe(503);
  expect((await response.json()).reason).toContain("codex login");
  const agents = await (await project.app.request("/api/agents")).json();
  expect(agents.agents[0].availability).toMatchObject({
    available: false,
    canStart: true,
    kind: "login-required",
    checkedAt: expect.any(String),
  });
  expect(launch).not.toHaveBeenCalled();
  const files = await readdir(join(root, ".stintwork/local/stints"));
  const log = await readFile(join(root, ".stintwork/local/stints", files[0]), "utf8");
  expect(log).toContain("codex login");
  const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
  expect(snapshot.workItems[0].stints[0]).toMatchObject({
    status: "preparation-failed",
    error: expect.stringContaining("codex login"),
  });
});

test("preparation records the original and cleanup errors without treating cleanup as authentication", async () => {
  const launch = vi.fn<AgentLauncher>();
  const { project, root } = await fixture(launch, {
    agentRegistry: createAgentRegistry([{ ...codexProfile, launch }]),
    prepareAgent: async () => {
      throw new ProcessOwnershipError("Authentication required\nCleanup ownership failed");
    },
  });
  const response = await start(project);
  expect(response.status).toBe(503);
  const files = await readdir(join(root, ".stintwork/local/stints"));
  const entries = (await readFile(join(root, ".stintwork/local/stints", files[0]), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(entries[0].stint.worktree.path).toBe(root);
  expect(entries.at(-1)).toMatchObject({
    status: "preparation-failed",
    error: "Authentication required\nCleanup ownership failed",
  });
  expect(
    execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: root, encoding: "utf8" }).match(
      /^worktree /gm,
    ),
  ).toHaveLength(1);
  expect(launch).not.toHaveBeenCalled();
});

test("a disconnected start during preparation records a failure with its reason", async () => {
  const prepareAgent = fakePreparation();
  const launch = vi.fn<AgentLauncher>(() => ({
    ready: Promise.resolve(),
    done: Promise.resolve({ stopReason: "end_turn" }),
    cancel: async () => {},
  }));
  const { project, root } = await fixture(launch, { prepareAgent });
  const request = new AbortController();
  const stream = await streamedStart(project, request.signal);
  const confirmation = await stream.until("preparation", "confirm");
  request.abort();
  expect((await stream.until("result")).status).toBe(503);
  const log = await readFile(
    join(root, `.stintwork/local/stints/${confirmation.stintId}.jsonl`),
    "utf8",
  );
  expect(log).not.toContain("stop_requested");
  expect(JSON.parse(log.trim().split("\n").at(-1) as string)).toMatchObject({
    error: expect.stringContaining("Start connection closed"),
    errorMessage: { code: "agent.preparationConnectionClosed" },
  });
  const replay = await (await project.app.request(`/api/stints/${confirmation.stintId}`)).json();
  expect(replay.stint).toMatchObject({
    status: "preparation-failed",
    errorMessage: { code: "agent.preparationConnectionClosed" },
  });
  expect(launch).not.toHaveBeenCalled();
});

test("worktree creation failure remains in history after the start response", async () => {
  const { project } = await fixture();
  const worktree = vi
    .spyOn(git, "ensureWorktree")
    .mockRejectedValueOnce(new Error("Worktree failed"));
  try {
    const response = await start(project);
    expect(response.status).toBe(503);
    expect((await response.json()).reason).toContain("Worktree failed");
    const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
    expect(snapshot.workItems[0].stints[0]).toMatchObject({
      status: "preparation-failed",
      error: expect.stringContaining("Worktree failed"),
    });
  } finally {
    worktree.mockRestore();
  }
});

test("disconnect after launch cancels the agent before ready and records the reason", async () => {
  let finish!: (result: { stopReason: string }) => void;
  const done = new Promise<{ stopReason: string }>((resolve) => {
    finish = resolve;
  });
  const cancel = vi.fn(async () => {
    finish({ stopReason: "cancelled" });
  });
  const launch = vi.fn<AgentLauncher>(() => ({ ready: new Promise(() => {}), done, cancel }));
  const { project } = await fixture(launch);
  const request = new AbortController();
  const stream = await streamedStart(project, request.signal);
  await expect.poll(() => launch.mock.calls.length).toBe(1);
  request.abort();
  expect((await stream.until("result")).status).toBe(503);
  expect(cancel).toHaveBeenCalledOnce();
  const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
  expect(snapshot.workItems[0].stints[0]).toMatchObject({
    status: "preparation-failed",
    error: expect.stringContaining("Start connection closed"),
  });
});

test.each([
  "Offline cold miss",
  "Registry integrity mismatch",
  "Disk full",
  "Permission denied",
  "Provider unavailable",
])("%s during preparation records a failure and permits explicit retry", async (message) => {
  const launch = vi.fn<AgentLauncher>(() => ({
    ready: Promise.resolve(),
    done: Promise.resolve({ stopReason: "end_turn" }),
    cancel: async () => {},
  }));
  const prepareAgent = fakePreparation();
  prepareAgent.mockImplementationOnce(async (options) => {
    options.onProgress?.({ ...selectedPreparation, phase: "installing" });
    throw new Error(message);
  });
  const registry = createAgentRegistry([{ ...codexProfile, launch }]);
  const { root, project } = await fixture(launch, { prepareAgent, agentRegistry: registry });
  const ticket = await readFile(join(root, ticketPath));
  const response = await start(project);
  expect(response.status).toBe(503);
  expect((await response.json()).reason).toContain(message);
  expect(prepareAgent).toHaveBeenCalledTimes(1);
  expect(launch).not.toHaveBeenCalled();
  const agents = await (await project.app.request("/api/agents?refresh=true")).json();
  expect(agents.agents[0].availability).toMatchObject({
    available: false,
    canStart: true,
    kind: "preparation-failed",
  });
  expect(await readFile(join(root, ticketPath))).toEqual(ticket);
  const logs = await readdir(join(root, ".stintwork/local/stints"));
  const record = JSON.parse(
    (await readFile(join(root, ".stintwork/local/stints", logs[0]), "utf8"))
      .trim()
      .split("\n")
      .at(-1) as string,
  );
  expect(record).toMatchObject({ error: expect.stringContaining(message) });
  expect(
    execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: root, encoding: "utf8" }).match(
      /^worktree /gm,
    ),
  ).toHaveLength(1);
  expect((await start(project)).status).toBe(201);
  expect(prepareAgent).toHaveBeenCalledTimes(2);
  expect(launch).toHaveBeenCalledWith(
    expect.objectContaining({ preparedAgent: selectedPreparation }),
  );
});

test("adapter preparation failure preserves existing dependencies on retry", async () => {
  const launch: AgentLauncher = () => ({
    ready: Promise.resolve(),
    done: Promise.resolve({ stopReason: "end_turn" }),
    cancel: async () => {},
  });
  const prepareAgent = fakePreparation();
  prepareAgent.mockRejectedValueOnce(new Error("Adapter unavailable"));
  const registry = createAgentRegistry([{ ...codexProfile, launch }]);
  const { root, project } = await fixture(launch, { prepareAgent, agentRegistry: registry });
  const worktree = await git.ensureWorktree(root, "first");
  await writeFile(join(worktree.path, "package-lock.json"), "{}");
  await mkdir(join(worktree.path, "node_modules"));
  await writeFile(join(worktree.path, "node_modules", "keep"), "usable");
  const bin = join(root, "fake-bin");
  await mkdir(bin);
  await writeFile(join(bin, "npm"), "#!/bin/sh\nrm -rf node_modules\nexit 1\n", { mode: 0o755 });
  vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);

  expect((await start(project)).status).toBe(503);
  const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
  expect(snapshot.workItems[0].stints[0]).toMatchObject({
    status: "preparation-failed",
    dependencySetupStarted: false,
  });
  const retry = await start(project);
  expect(retry.status).toBe(201);
  await finished(project, (await retry.json()).stint.id);
  expect(await readFile(join(worktree.path, "node_modules", "keep"), "utf8")).toBe("usable");
});

test("an install failure survives an intervening adapter preparation failure", async () => {
  const launch: AgentLauncher = () => ({
    ready: Promise.resolve(),
    done: Promise.resolve({ stopReason: "end_turn" }),
    cancel: async () => {},
  });
  const prepareAgent = fakePreparation();
  prepareAgent
    .mockResolvedValueOnce(selectedPreparation)
    .mockRejectedValueOnce(new Error("Adapter unavailable"));
  const registry = createAgentRegistry([{ ...codexProfile, launch }]);
  const { root, project } = await fixture(launch, { prepareAgent, agentRegistry: registry });
  const worktree = await git.ensureWorktree(root, "first");
  await writeFile(join(worktree.path, "package-lock.json"), "{}");
  execFileSync("git", ["add", "package-lock.json"], { cwd: worktree.path });
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-qm",
      "Add lockfile",
    ],
    { cwd: worktree.path },
  );
  const bin = join(root, "fake-bin");
  await mkdir(bin);
  await writeFile(join(bin, "npm"), "#!/bin/sh\nmkdir -p node_modules\nexit 1\n", { mode: 0o755 });
  vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);

  expect((await start(project)).status).toBe(503);
  expect((await start(project)).status).toBe(503);
  const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
  expect(snapshot.workItems[0].stints.slice(0, 2)).toMatchObject([
    { status: "preparation-failed", dependencySetupStarted: false },
    { status: "preparation-failed", dependencySetupStarted: true },
  ]);
  await writeFile(join(bin, "npm"), "#!/bin/sh\nprintf retried > retry-marker\n", { mode: 0o755 });
  const retry = await start(project);
  expect(retry.status).toBe(201);
  const { stint } = await retry.json();
  await finished(project, stint.id);
  expect(await readFile(join(stint.worktree.path, "retry-marker"), "utf8")).toBe("retried");
});

test("package completion is not login readiness; Ready waits for the current launch", async () => {
  let ready!: () => void;
  const readiness = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const launch = vi.fn<AgentLauncher>(() => ({
    ready: readiness,
    done: readiness.then(() => ({ stopReason: "end_turn" })),
    cancel: async () => {
      ready();
    },
  }));
  const registry = createAgentRegistry([
    {
      ...codexProfile,
      launch,
      async detectAvailability() {
        return this.availability ?? { available: false, canStart: true, kind: "not-prepared" };
      },
    },
  ]);
  const { project } = await fixture(launch, {
    prepareAgent: fakePreparation(),
    agentRegistry: registry,
  });
  const stream = await streamedStart(project);
  const confirmation = await stream.until("preparation", "confirm");
  await project.app.request(`/api/stints/${confirmation.stintId}/confirm-agent`, {
    method: "POST",
  });
  await stream.until("preparation", "ready");
  await expect.poll(() => launch.mock.calls.length).toBe(1);
  const agents = await (await project.app.request("/api/agents")).json();
  expect(agents.agents[0].availability).toMatchObject({ available: false, kind: "not-prepared" });
  ready();
  expect((await stream.until("result")).status).toBe(201);
  expect(
    (await (await project.app.request("/api/agents")).json()).agents[0].availability.available,
  ).toBe(true);
});

test("HTTP preparation disconnect cancels before download and a new request retries", async () => {
  let cancelled!: () => void;
  const cancellation = new Promise<void>((resolve) => {
    cancelled = resolve;
  });
  const download = vi.fn();
  const prepareAgent = fakePreparation(download);
  prepareAgent.mockImplementationOnce(async (options) => {
    options.signal?.addEventListener("abort", cancelled, { once: true });
    const event = { ...selectedPreparation, phase: "selected" as const };
    await options.beforePrepare?.(event, options.signal as AbortSignal);
    options.signal?.throwIfAborted();
    download();
    return selectedPreparation;
  });
  const launch = vi.fn<AgentLauncher>(() => ({
    ready: Promise.resolve(),
    done: Promise.resolve({ stopReason: "end_turn" }),
    cancel: async () => {},
  }));
  const { root, project } = await fixture(launch, { prepareAgent });
  const server = await project.start();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected TCP address");
  const url = `http://127.0.0.1:${address.port}`;
  const controller = new AbortController();
  const response = await fetch(`${url}/api/stints`, {
    method: "POST",
    signal: controller.signal,
    headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    body: JSON.stringify({ workItem: "first", ticket: 1, agent: "codex" }),
  });
  if (!response.body) throw new Error("Expected preparation stream");
  const reader = response.body.getReader();
  let data = "";
  while (!data.includes('"phase":"confirm"')) {
    const chunk = await reader.read();
    if (chunk.done) throw new Error("Stream ended before source confirmation");
    data += new TextDecoder().decode(chunk.value);
  }
  controller.abort();
  await cancellation;
  expect(download).not.toHaveBeenCalled();
  expect(launch).not.toHaveBeenCalled();
  await expect
    .poll(async () => {
      try {
        const files = await readdir(join(root, ".stintwork/local/stints"));
        return (await readFile(join(root, ".stintwork/local/stints", files[0]), "utf8")).includes(
          '"status":"preparation-failed"',
        );
      } catch {
        return false;
      }
    })
    .toBe(true);
  // A conflict while cancellation finishes is safe; the first accepted retry must launch once.
  await expect
    .poll(async () => {
      const retry = await fetch(`${url}/api/stints`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workItem: "first", ticket: 1, agent: "codex" }),
      });
      await retry.text();
      return retry.status;
    })
    .toBe(201);
  expect(prepareAgent).toHaveBeenCalledTimes(2);
  expect(launch).toHaveBeenCalledTimes(1);
});

test.each(
  (["claude", "codex"] as const).flatMap((agent) =>
    (["installed", "bundled"] as const).flatMap((source) =>
      [false, true].map((failSession) => ({ agent, source, failSession })),
    ),
  ),
)(
  "$agent/$source: records the selected launch before work (session write failure: $failSession)",
  async ({ agent, source, failSession }) => {
    const override = agent === "claude" ? "CLAUDE_CODE_EXECUTABLE" : "CODEX_PATH";
    const env = {
      ...process.env,
      HOME: "/fixture/configured-agent-home",
      // The fake adapter imports workspace source; CI has no built package exports.
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --conditions=development`,
      [override]: "/nonexistent/agent",
    };
    const registered = agent === "claude" ? createClaudeCodeAgent(env) : createCodexAgent({ env });
    const { root, project, tracked } = await fixture(undefined, {
      launchAgent: undefined,
      agentRegistry: createAgentRegistry([registered]),
    });
    const adapterEntry = join(tracked.parent, "adapter.mjs");
    await writeFile(
      adapterEntry,
      `
      import { writeFileSync } from "node:fs";
      import { register } from ${JSON.stringify(import.meta.resolve("tsx/esm/api"))};
      register();
      writeFileSync("launched-environment.json", JSON.stringify({
        home: process.env.HOME,
        executable: process.env[${JSON.stringify(override)}],
        title: process.title,
      }));
      process.env.STINTWORK_FAKE_OPTIONS = ${JSON.stringify(JSON.stringify({ profile: agent }))};
      process.env.STINTWORK_FAKE_SCRIPT = JSON.stringify([{type:"write",path:"work.txt",content:"Work"}]);
      process.env.STINTWORK_FAKE_HANDOFF = JSON.stringify([{type:"write",path:"after-turn.txt",content:"Handoff edit"},{type:"message",text:"## Where I stopped\\nSaved work.\\n## Unresolved\\nNone\\n## Suggested next\\nReview."}]);
      await import(${JSON.stringify(new URL("../../agents/src/fake-agent.ts", import.meta.url).href)});
    `,
    );
    const preparedAgent = {
      ...selectedPreparation,
      agent,
      source,
      adapterEntry,
      adapterVersion: adapterPins[agent].version,
    };
    registered.prepare = async () => preparedAgent;
    const directory = join(root, ".stintwork/local/stints");
    const entries = () =>
      readFileSync(join(directory, readdirSync(directory)[0]), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
    const launch = registered.launch;
    registered.launch = (options) =>
      launch({
        ...options,
        onSession(id) {
          if (!failSession) {
            options.onSession?.(id);
            return;
          }
          const path = join(directory, readdirSync(directory)[0]);
          renameSync(path, `${path}.saved`);
          mkdirSync(path);
          try {
            options.onSession?.(id);
          } finally {
            rmdirSync(path);
            renameSync(`${path}.saved`, path);
          }
        },
        onPhase(phase, result) {
          options.onPhase?.(phase, result);
          expect(entries().at(-1)).toMatchObject({ kind: "phase", progress: { phase } });
          if (phase === "work") {
            expect(entries().find((entry) => entry.kind === "launch").launch).toMatchObject(
              preparedAgent,
            );
            expect(entries().find((entry) => entry.kind === "session")).toMatchObject({
              sessionId: expect.any(String),
            });
          }
        },
      });
    const response = await start(project, { workItem: "first", ticket: 1, agent });
    if (failSession) {
      expect(response.status).toBe(503);
      expect(entries().some((entry) => entry.kind === "session")).toBe(false);
      expect(entries().at(-1)).toMatchObject({ type: "ended", status: "preparation-failed" });
      const worktree = entries()[0].stint.worktree.path;
      await expect(readFile(join(worktree, "work.txt"))).rejects.toMatchObject({ code: "ENOENT" });
      return;
    }
    expect(response.status, await response.clone().text()).toBe(201);
    const { stint }: { stint: Stint } = await response.json();
    expect(
      JSON.parse(await readFile(join(stint.worktree.path, "launched-environment.json"), "utf8")),
    ).toEqual({
      home: env.HOME,
      executable: selectedPreparation.executable.path,
      title: expect.stringMatching(/^stintwork-/),
    });
    await finished(project, stint.id);
    const log = entries();
    expect(log.every(isStintLogEntry)).toBe(true);
    expect(log.find((entry) => entry.kind === "attempt").attempt.marker).toBe(
      JSON.parse(await readFile(join(stint.worktree.path, "launched-environment.json"), "utf8"))
        .title,
    );
    expect(log.filter((entry) => entry.type === "ended")).toHaveLength(1);
    const replay = await (await project.app.request(`/api/stints/${stint.id}`)).json();
    expect(replay.stint).toMatchObject({
      id: stint.id,
      baseCommit: stint.baseCommit,
      worktree: stint.worktree,
      brief: stint.brief,
      startedAt: stint.startedAt,
      status: "finished",
      handoff: { stoppedAt: "Saved work." },
      recovery: {
        launch: {
          ...preparedAgent,
          host: expect.objectContaining({ os: process.platform, arch: process.arch }),
          permissionLevel: "edit-freely",
        },
        attempt: {
          id: expect.any(String),
          pid: expect.any(Number),
          owner: { pid: process.pid },
          marker: expect.stringMatching(/^stintwork-/),
        },
        sessionId: log.find((entry) => entry.kind === "session").sessionId,
        progress: { phase: "finalization", handoff: { stoppedAt: "Saved work." } },
      },
    });
    expect(JSON.stringify(log)).not.toContain(env.HOME);
    expect(
      execFileSync("git", ["show", `${replay.stint.checkpointCommit}:after-turn.txt`], {
        cwd: stint.worktree.path,
        encoding: "utf8",
      }),
    ).toBe("Handoff edit");
  },
);

test.each([false, true])(
  "Stop intent is durable before cancellation (write fails: %s)",
  async (failWrite) => {
    let complete: (result: { stopReason: string }) => void = () => {};
    let logPath = "";
    const cancel = vi.fn(async () => {
      const entries = readFileSync(logPath, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      expect(entries.at(-1)).toMatchObject({
        type: "recovery",
        version: 1,
        kind: "stop_requested",
      });
      complete({ stopReason: "cancelled" });
    });
    const { root, project } = await fixture(() => ({
      ready: Promise.resolve(),
      done: new Promise((resolve) => {
        complete = resolve;
      }),
      cancel,
    }));
    const { stint } = await (await start(project)).json();
    logPath = join(root, `.stintwork/local/stints/${stint.id}.jsonl`);
    if (failWrite) {
      renameSync(logPath, `${logPath}.saved`);
      mkdirSync(logPath);
      const report = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        expect(
          (await project.app.request(`/api/stints/${stint.id}/stop`, { method: "POST" })).status,
        ).toBe(500);
        expect(cancel).not.toHaveBeenCalled();
      } finally {
        report.mockRestore();
        rmdirSync(logPath);
        renameSync(`${logPath}.saved`, logPath);
      }
    }
    expect(
      (await project.app.request(`/api/stints/${stint.id}/stop`, { method: "POST" })).status,
    ).toBe(202);
    await expect
      .poll(
        async () =>
          (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.status,
      )
      .toBe("stopped");
    expect(cancel).toHaveBeenCalledTimes(1);
    const entries = readFileSync(logPath, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(entries.filter((entry) => entry.kind === "stop_requested")).toHaveLength(1);
    expect(entries.filter((entry) => entry.type === "ended")).toHaveLength(1);
  },
);

test("disconnecting a pending start cancels even while its log is unwritable", async () => {
  const { root } = await fixture();
  const output = execFileSync(
    process.execPath,
    sourceNodeArgs(
      "--input-type=module",
      "--eval",
      `
      import assert from 'node:assert/strict';
      import { mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync } from 'node:fs';
      import { join } from 'node:path';
      import { setImmediate } from 'node:timers/promises';
      import { createProjectServer } from ${JSON.stringify(new URL("./index.ts", import.meta.url).href)};
      const root = ${JSON.stringify(root)};
      let ready, complete, launched;
      let cancellations = 0;
      const launching = new Promise(resolve => { launched = resolve; });
      const reports = [];
      console.error = (...args) => reports.push(args);
      const project = createProjectServer(root, join(root, 'web'), {
        launchAgent() {
          const handle = {
            ready: new Promise(resolve => { ready = resolve; }),
            done: new Promise(resolve => { complete = resolve; }),
            async cancel() { cancellations++; },
          };
          launched();
          return handle;
        },
      });
      const request = new AbortController();
      const starting = project.app.request('/api/stints', {
        method: 'POST', signal: request.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workItem: 'first', ticket: 1, agent: 'codex' }),
      });
      await launching;
      const directory = join(root, '.stintwork/local/stints');
      const path = join(directory, readdirSync(directory)[0]);
      const original = readFileSync(path, 'utf8');
      renameSync(path, path + '.saved');
      mkdirSync(path);
      try {
        request.abort();
        await setImmediate(); // Node rethrows AbortSignal listener errors on the next tick.
        assert.equal(cancellations, 1);
        assert.equal(reports.length, 0);
        assert.equal((await project.app.request('/api/health')).status, 200);
      } finally {
        rmdirSync(path);
        renameSync(path + '.saved', path);
      }
      assert.equal(readFileSync(path, 'utf8'), original);
      complete({ stopReason: 'cancelled' });
      const response = await starting;
      assert.equal(response.status, 503);
      await project.stop();
      const entries = readFileSync(path, 'utf8').trim().split('\\n').map(line => JSON.parse(line));
      assert.equal(entries.filter(entry => entry.kind === 'stop_requested').length, 0);
      assert.equal(entries.filter(entry => entry.type === 'ended').length, 1);
      assert.equal(entries.at(-1).status, 'preparation-failed');
      assert.match(entries.at(-1).error, /Start connection closed/);
      assert.equal(cancellations, 1);
      process.stdout.write('survived');
    `,
    ),
    { encoding: "utf8", timeout: 10_000 },
  );
  expect(output).toBe("survived");
});

test.each(["metadata", "entire log"])(
  "genuine endings checkpoint and clear permissions despite persistent %s write failure",
  async (failure) => {
    let callbacks: AgentStintOptions | undefined;
    let fail: (error: unknown) => void = () => {};
    const cancel = vi.fn(async () => {});
    const { root, project } = await fixture((options) => {
      callbacks = options;
      options.onProcess?.({
        id: "ending-attempt",
        owner: { pid: process.pid, startedAt: new Date().toISOString() },
        pid: process.pid,
        marker: null,
      });
      options.onSession?.("ending-session");
      options.onPhase?.("work", {});
      return {
        ready: Promise.resolve(),
        done: new Promise((_resolve, reject) => {
          fail = reject;
        }),
        cancel,
      };
    });
    const response = await start(project);
    expect(response.status).toBe(201);
    const { stint }: { stint: Stint } = await response.json();
    if (!callbacks?.onPermission) throw new Error("Expected live permission handler");
    const permission = callbacks.onPermission({
      sessionId: "ending-session",
      requestId: "pending-at-end",
      toolCall: { toolCallId: "pending-tool" },
      options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
      forwarded: new Promise<void>(() => {}),
    });
    await writeFile(join(stint.worktree.path, "partial.txt"), "Must be checkpointed");
    const path = join(root, `.stintwork/local/stints/${stint.id}.jsonl`);
    const append = stintHistory.appendStintLog;
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const writes = vi.spyOn(stintHistory, "appendStintLog").mockImplementation((target, entry) => {
      if (target === path && failure === "metadata" && entry.type === "recovery")
        throw new Error("Recovery metadata write failed");
      append(target, entry);
    });
    if (failure === "entire log") {
      renameSync(path, `${path}.saved`);
      mkdirSync(path);
    }
    try {
      try {
        callbacks.onPhase?.("handoff", { stopReason: "end_turn" });
      } catch (error) {
        fail(error);
      }
      await expect
        .poll(
          () =>
            execFileSync("git", ["rev-parse", "HEAD"], {
              cwd: stint.worktree.path,
              encoding: "utf8",
            }).trim(),
          { timeout: 2000 },
        )
        .not.toBe(stint.baseCommit);
      expect(
        execFileSync("git", ["show", "HEAD:partial.txt"], {
          cwd: stint.worktree.path,
          encoding: "utf8",
        }),
      ).toBe("Must be checkpointed");
      await expect(permission).resolves.toEqual({ outcome: { outcome: "cancelled" } });
      await expect.poll(() => stintHistory.activeStintIds.has(stint.id)).toBe(false);
      await project.stop();
      expect(cancel).not.toHaveBeenCalled(); // A dead attempt must not remain in the active map.
      expect(stintHistory.activeStintIds.has(stint.id)).toBe(false);
      expect(report).toHaveBeenCalled();
      if (failure === "metadata") {
        const log = readFileSync(path, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        expect(log.filter((entry) => entry.type === "ended")).toHaveLength(1);
        expect(log.at(-1)).toMatchObject({
          status: "failed",
          checkpointCommit: expect.any(String),
        });
        expect(log.at(-1).error).toContain("Recovery metadata write failed");
      }
    } finally {
      if (failure === "entire log") {
        rmdirSync(path);
        renameSync(`${path}.saved`, path);
      }
      writes.mockRestore();
      report.mockRestore();
    }
  },
);

test.each([
  "worktree",
  "worktree-created",
  "brief",
  "brief-failure",
  "index-check",
  "index-recheck",
] as const)(
  "cancellation during %s setup commits inherited agents and permits retry",
  async (boundary) => {
    const launch = vi.fn<AgentLauncher>(() => ({
      ready: Promise.resolve(),
      done: Promise.resolve({ stopReason: "end_turn" }),
      cancel: async () => {},
    }));
    const { root, project } = await fixture(launch);
    const path = ".scratch/first/workflow.yaml";
    await writeFile(
      join(root, path),
      "workflow: feature\nstage: implement\nstages:\n  implement:\n    agent: codex\n  review:\n    agent: claude\n",
    );
    let entered!: () => void;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalWorktree = git.ensureWorktree;
    const originalBrief = briefPreview.prepareStintBrief;
    const originalIndexCheck = workflowWrites.assertWorkflowUnchanged;
    let indexChecks = 0;
    let calls = 0;
    const worktreeSpy = vi.spyOn(git, "ensureWorktree").mockImplementation(async (...args) => {
      if (boundary === "worktree") {
        entered();
        await blocked;
      }
      const worktree = await originalWorktree(...args);
      if (boundary === "worktree-created") {
        entered();
        await blocked;
      }
      return worktree;
    });
    const briefSpy = vi
      .spyOn(briefPreview, "prepareStintBrief")
      .mockImplementation(async (...args) => {
        const result = await originalBrief(...args);
        if (++calls === 3 && (boundary === "brief" || boundary === "brief-failure")) {
          entered();
          await blocked;
          if (boundary === "brief-failure") throw new Error("Brief failed");
        }
        return result;
      });
    const indexSpy = vi
      .spyOn(workflowWrites, "assertWorkflowUnchanged")
      .mockImplementation(async (...args) => {
        const result = await originalIndexCheck(...args);
        if (
          ++indexChecks === (boundary === "index-check" ? 1 : boundary === "index-recheck" ? 2 : 0)
        ) {
          entered();
          await blocked;
        }
        return result;
      });
    const controller = new AbortController();
    try {
      const request = project.app.request("/api/stints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workItem: "first", ticket: 1, agent: "codex" }),
        signal: controller.signal,
      });
      await pending;
      controller.abort();
      release();
      expect((await request).status).toBe(503);
      expect(launch).not.toHaveBeenCalled();
      const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
      expect(snapshot.workItems[0].stints[0]).toMatchObject({ status: "preparation-failed" });
      const worktree = await git.worktreePath(root, "first");
      const command = (...args: string[]) =>
        execFileSync("git", args, { cwd: worktree, encoding: "utf8" }).trim();
      expect(command("status", "--porcelain", "--", path)).toBe("");
      expect(command("show", `HEAD:${path}`)).toContain("review:\n    agent: claude");
      const retry = await start(project);
      expect(retry.status, await retry.clone().text()).toBe(201);
      const { stint } = await retry.json();
      await finished(project, stint.id);
      expect(launch).toHaveBeenCalledOnce();
      expect(command("show", `HEAD:${path}`)).toContain("review:\n    agent: claude");
    } finally {
      release();
      worktreeSpy.mockRestore();
      briefSpy.mockRestore();
      indexSpy.mockRestore();
    }
  },
);

test("a live form question is persisted, exposed and cancelled by stop", async () => {
  const { root, project } = await fixture(
    createFakeAgentLauncher(
      [{ type: "question", mode: "form", expected: { action: "cancel" } }],
      [],
      { expectElicitation: true },
    ),
  );
  const started = await start(project);
  expect(started.status).toBe(201);
  const { stint }: { stint: Stint } = await started.json();
  let requestId = "";
  await expect
    .poll(async () => {
      const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
      const question = snapshot.workItems[0].activeStint?.events.find(
        (event) => event.type === "question_request",
      );
      if (question?.type === "question_request") requestId = question.requestId;
      return requestId;
    })
    .not.toBe("");
  const before = (await (await project.app.request(`/api/stints/${stint.id}`)).json()) as {
    stint: Stint;
  };
  expect(before.stint.events).toContainEqual(
    expect.objectContaining({
      type: "question_request",
      requestId,
      message: "Choose",
      schema: expect.objectContaining({ required: ["choice"] }),
    }),
  );
  expect(before.stint.events).not.toContainEqual(
    expect.objectContaining({ type: "question_answer", requestId, outcome: "expired" }),
  );
  expect(
    (await project.app.request(`/api/stints/${stint.id}/stop`, { method: "POST" })).status,
  ).toBe(202);
  const path = join(root, `.stintwork/local/stints/${stint.id}.jsonl`);
  await expect
    .poll(async () => (await readFile(path, "utf8")).includes('"outcome":"cancel"'))
    .toBe(true);
});

test.each([
  {
    provider: "codex",
    schema: {
      type: "object" as const,
      properties: {
        reply: {
          type: "string" as const,
          oneOf: [
            { const: "A", title: "A" },
            { const: "None of the above", title: "Other" },
          ],
          _meta: { codex: { isOther: true } },
        },
        reply_note: { type: "string" as const },
      },
      required: ["reply"],
    },
    answers: { reply: "custom" },
    expected: { reply: "None of the above", reply_note: "custom" },
  },
  {
    provider: "claude",
    schema: {
      type: "object" as const,
      properties: {
        question_0: {
          type: "string" as const,
          oneOf: [
            { const: "A", title: "A" },
            { const: "B", title: "B" },
          ],
        },
        question_0_custom: { type: "string" as const },
      },
    },
    answers: { question_0: "custom" },
    expected: { question_0_custom: "custom" },
  },
])(
  "$provider forms validate, deliver exact content and return the recorded answer on duplicate",
  async ({ schema, answers, expected }) => {
    const { project } = await fixture(
      createFakeAgentLauncher(
        [
          {
            type: "question",
            mode: "form",
            schema,
            expected: { action: "accept", content: expected },
          },
          { type: "end" },
        ],
        [],
        { expectElicitation: true },
      ),
    );
    const { stint }: { stint: Stint } = await (await start(project)).json();
    let requestId = "";
    await expect
      .poll(async () => {
        const data = (await (await project.app.request(`/api/stints/${stint.id}`)).json()) as {
          stint: Stint;
        };
        const q = data.stint.events.find((event) => event.type === "question_request");
        if (q?.type === "question_request") requestId = q.requestId;
        return requestId;
      })
      .not.toBe("");
    const path = `/api/stints/${stint.id}/questions/${requestId}`;
    const post = (value: unknown) =>
      project.app.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(value),
      });
    expect((await post({ answers: { bad: "x" } })).status).toBe(400);
    const [response, concurrent] = await Promise.all([post({ answers }), post({ answers })]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ requestId, outcome: "accept", answers: expected });
    expect(concurrent.status).toBe(200);
    expect(await concurrent.json()).toEqual({ requestId, outcome: "accept", answers: expected });
    const duplicate = await post({ answers: { conflicting: "ignored" } });
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toEqual({ requestId, outcome: "accept", answers: expected });
    await finished(project, stint.id);
    const afterEnd = await post({ answers });
    expect(afterEnd.status).toBe(200);
    expect(await afterEnd.json()).toEqual({ requestId, outcome: "accept", answers: expected });
  },
);

test("a form can be declined through the public action", async () => {
  const { project } = await fixture(
    createFakeAgentLauncher([
      { type: "question", mode: "form", expected: { action: "decline" } },
      { type: "end" },
    ]),
  );
  const { stint }: { stint: Stint } = await (await start(project)).json();
  let requestId = "";
  await expect
    .poll(async () => {
      const data = (await (await project.app.request(`/api/stints/${stint.id}`)).json()) as {
        stint: Stint;
      };
      const q = data.stint.events.find((event) => event.type === "question_request");
      if (q?.type === "question_request") requestId = q.requestId;
      return requestId;
    })
    .not.toBe("");
  const result = await project.app.request(`/api/stints/${stint.id}/questions/${requestId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decline: true }),
  });
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ requestId, outcome: "decline", answers: {} });
});

test.each([
  ["implement", "implement_plan", "switch_mode", "reject_once"],
  ["revise", "revise_plan", "switch_mode", "reject_once"],
  ["revise", "agent-reject", "switch_mode", "reject_once"],
  ["revise", "claude-reject", "other", "reject_once"],
  ["revise", "agent-reject-always", "other", "reject_always"],
] as const)(
  "plan %s uses its offered permission option %s and revise sends the next reply",
  async (action, optionId, kind, rejectKind) => {
    const { project } = await fixture(
      createFakeAgentLauncher(
        [
          {
            type: "permission",
            toolCall: {
              toolCallId: "plan",
              kind,
              title: "Implement this plan?",
              rawInput: { plan: "# Proposed plan\n\nMake it work." },
            },
            options: [
              { optionId: "implement_plan", name: "Implement", kind: "allow_once" },
              {
                optionId: action === "revise" ? optionId : "revise_plan",
                name: "Revise",
                kind: rejectKind,
              },
            ],
            expectedOptionId: optionId,
          },
          { type: "end" },
        ],
        [],
        {
          afterTurnRequests: [
            [
              { type: "expect-prompt", includes: "Change the design" },
              { type: "write", path: "revised.txt", content: "received" },
              { type: "end" },
            ],
            [
              { type: "expect-prompt", includes: "Older reply" },
              { type: "write", path: "older.txt", content: "received" },
              { type: "end" },
            ],
          ],
        },
      ),
    );
    const response = await start(project, {
      workItem: "first",
      ticket: 1,
      agent: "codex",
      conversational: action === "revise",
    });
    expect(response.status).toBe(201);
    const { stint }: { stint: Stint } = await response.json();
    let request: Extract<Stint["events"][number], { type: "permission_request" }> | undefined;
    await expect
      .poll(async () => {
        const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
        request = snapshot.workItems[0].activeStint?.events.find(
          (event) => event.type === "permission_request",
        ) as typeof request;
        return request?.requestId;
      })
      .toBeTruthy();
    if (action === "revise") {
      const generic = await project.app.request(
        `/api/stints/${stint.id}/permissions/${request?.requestId}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ optionId, attemptId: request?.attemptId }),
        },
      );
      expect(generic.status).toBe(400);
      expect(await generic.json()).toEqual({ code: "plan-revision-required" });
    }
    if (action === "revise")
      expect(
        (
          await project.app.request(`/api/stints/${stint.id}/replies`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: "older", text: "Older reply" }),
          })
        ).status,
      ).toBe(202);
    const result = await project.app.request(
      `/api/stints/${stint.id}/plans/${request?.requestId}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          optionId,
          attemptId: request?.attemptId,
          ...(action === "revise" ? { text: "Change the design" } : {}),
        }),
      },
    );
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ optionId });
    if (action === "revise")
      await expect
        .poll(async () =>
          readFile(join(stint.worktree.path, "revised.txt"), "utf8").catch(() => ""),
        )
        .toBe("received");
    if (action === "revise")
      await expect
        .poll(async () => readFile(join(stint.worktree.path, "older.txt"), "utf8").catch(() => ""))
        .toBe("received");
  },
);

test("question action refuses missing required and invalid enum or multi-select values", async () => {
  const schema = {
    type: "object" as const,
    properties: {
      choice: { type: "string" as const, enum: ["a", "b"] },
      many: { type: "array" as const, items: { type: "string" as const, enum: ["x", "y"] } },
    },
    required: ["choice", "many"],
  };
  const { project } = await fixture(
    createFakeAgentLauncher([
      {
        type: "question",
        mode: "form",
        schema,
        expected: { action: "accept", content: { choice: "a", many: ["x"] } },
      },
      { type: "end" },
    ]),
  );
  const { stint }: { stint: Stint } = await (await start(project)).json();
  let requestId = "";
  await expect
    .poll(async () => {
      const data = (await (await project.app.request(`/api/stints/${stint.id}`)).json()) as {
        stint: Stint;
      };
      const question = data.stint.events.find((event) => event.type === "question_request");
      if (question?.type === "question_request") requestId = question.requestId;
      return requestId;
    })
    .not.toBe("");
  const post = (answers: unknown) =>
    project.app.request(`/api/stints/${stint.id}/questions/${requestId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
    });
  for (const answers of [
    { choice: "a" },
    { choice: "bad", many: ["x"] },
    { choice: "a", many: ["bad"] },
    { choice: "a", many: "x" },
    { choice: "a", many: ["x", "x"] },
  ])
    expect((await post(answers)).status).toBe(400);
  expect((await post({ choice: "a", many: ["x"] })).status).toBe(200);
});

test("a question left pending at restart is expired and refuses answers", async () => {
  const { root, project } = await fixture();
  const path = join(root, ".stintwork/local/stints/restarted.jsonl");
  await mkdir(dirname(path), { recursive: true });
  const at = new Date().toISOString();
  const records = [
    {
      type: "started",
      at,
      stint: {
        id: "restarted",
        workItem: "first",
        stage: "implement",
        ticket: 1,
        agent: "codex",
        worktree: { path: root, branch: "stintwork/first" },
        baseCommit: "base",
        brief: { skill: null, pointers: [], lastHandoff: null, changedPaths: [], prompt: "Work" },
      },
    },
    {
      type: "event",
      at,
      event: {
        type: "question_request",
        requestId: "old",
        message: "Choose",
        questions: [],
        schema: { type: "object", properties: {} },
      },
    },
    { type: "recovery", version: 1, at, kind: "resume", state: "resuming" },
  ];
  await writeFile(path, `${records.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
  const response = await project.app.request("/api/stints/restarted/questions/old", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ answers: {} }),
  });
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ code: "question-expired" });
});

test.each([
  {
    provider: "Codex",
    schema: codexSchema,
    content: {
      reply_format: "Confirm receipt",
      reply_format_note: "notes",
      test_phrase: "Skip the phrase",
      test_phrase_note: "",
    },
  },
  {
    provider: "Claude",
    schema: claudeSchema,
    content: {
      question_0: "Option A",
      question_0_custom: "notes",
      question_1: "No notes",
      question_1_custom: "",
    },
  },
])("the exact $provider probe form returns unchanged ACP content", async ({ schema, content }) => {
  const { project } = await fixture(
    createFakeAgentLauncher(
      [
        { type: "question", mode: "form", schema, expected: { action: "accept", content } },
        { type: "end" },
      ],
      [],
      { expectElicitation: true },
    ),
  );
  const { stint }: { stint: Stint } = await (await start(project)).json();
  let requestId = "";
  await expect
    .poll(async () => {
      const data = (await (await project.app.request(`/api/stints/${stint.id}`)).json()) as {
        stint: Stint;
      };
      const q = data.stint.events.find((event) => event.type === "question_request");
      if (q?.type === "question_request") requestId = q.requestId;
      return requestId;
    })
    .not.toBe("");
  const result = await project.app.request(`/api/stints/${stint.id}/questions/${requestId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ answers: content }),
  });
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ requestId, outcome: "accept", answers: content });
});

test("a pending form expires after an abrupt restart from the captured log", async () => {
  const { root, project } = await fixture(
    createFakeAgentLauncher([{ type: "question", mode: "form", expected: { action: "cancel" } }]),
  );
  const { stint }: { stint: Stint } = await (await start(project)).json();
  let requestId = "";
  await expect
    .poll(async () => {
      const data = (await (await project.app.request(`/api/stints/${stint.id}`)).json()) as {
        stint: Stint;
      };
      const question = data.stint.events.find((event) => event.type === "question_request");
      if (question?.type === "question_request") requestId = question.requestId;
      return requestId;
    })
    .not.toBe("");
  const logPath = join(root, `.stintwork/local/stints/${stint.id}.jsonl`);
  const crashLog = await readFile(logPath, "utf8");
  await project.stop();
  await writeFile(logPath, crashLog);
  const restarted = createProjectServer(root, join(root, "web"));
  try {
    const history = (await (await restarted.app.request(`/api/stints/${stint.id}`)).json()) as {
      stint: Stint;
    };
    expect(history.stint.events).toContainEqual(
      expect.objectContaining({ type: "question_answer", requestId, outcome: "expired" }),
    );
    const response = await restarted.app.request(`/api/stints/${stint.id}/questions/${requestId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: { choice: "one" } }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: "question-expired" });
  } finally {
    await restarted.stop();
  }
});

test("question action does not report success if the ACP response write fails", async () => {
  let failWrite: (error: Error) => void = () => {};
  const forwarded = new Promise<void>((_resolve, reject) => {
    failWrite = reject;
  });
  void forwarded.catch(() => {});
  const launcher: AgentLauncher = (options) => ({
    done: (async () => {
      await options.onQuestion?.(
        {
          sessionId: "fake",
          mode: "form",
          message: "Choose",
          requestedSchema: {
            type: "object",
            properties: { choice: { type: "string", enum: ["one"] } },
            required: ["choice"],
          },
        },
        { forwarded },
      );
      return { stopReason: "end_turn" };
    })(),
    cancel: async () => {},
  });
  const { project } = await fixture(launcher);
  const { stint }: { stint: Stint } = await (await start(project)).json();
  let requestId = "";
  await expect
    .poll(async () => {
      const data = (await (await project.app.request(`/api/stints/${stint.id}`)).json()) as {
        stint: Stint;
      };
      const q = data.stint.events.find((event) => event.type === "question_request");
      if (q?.type === "question_request") requestId = q.requestId;
      return requestId;
    })
    .not.toBe("");
  const result = project.app.request(`/api/stints/${stint.id}/questions/${requestId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ answers: { choice: "one" } }),
  });
  setTimeout(() => failWrite(new Error("pipe failed")), 20);
  const response = await result;
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ code: "question-delivery-failed" });
});

test("a non-conversational stint sends a plan revision and then finishes normally", async () => {
  const launcher = createFakeAgentLauncher(
    [
      {
        type: "permission",
        toolCall: { toolCallId: "plan", kind: "switch_mode", rawInput: { plan: "# Plan" } },
        options: [{ optionId: "revise_plan", name: "Revise", kind: "reject_once" }],
        expectedOptionId: "revise_plan",
      },
    ],
    [
      { type: "expect-prompt", includes: "Revise this" },
      { type: "write", path: "revision-received", content: "yes" },
      { type: "end" },
    ],
  );
  const { project } = await fixture(launcher);
  const response = await start(project);
  expect(response.status).toBe(201);
  const { stint }: { stint: Stint } = await response.json();
  let request: Extract<Stint["events"][number], { type: "permission_request" }> | undefined;
  await expect
    .poll(async () => {
      const data = (await (await project.app.request(`/api/stints/${stint.id}`)).json()) as {
        stint: Stint;
      };
      request = data.stint.events.find(
        (event) => event.type === "permission_request",
      ) as typeof request;
      return request?.requestId;
    })
    .toBeTruthy();
  const answer = await project.app.request(`/api/stints/${stint.id}/plans/${request?.requestId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "revise", attemptId: request?.attemptId, text: "Revise this" }),
  });
  expect(answer.status).toBe(200);
  await expect
    .poll(async () =>
      readFile(join(stint.worktree.path, "revision-received"), "utf8").catch(() => ""),
    )
    .toBe("yes");
  await finished(project, stint.id);
});

test("conversation targets reach only their own ACP process across simultaneous waits", () =>
  simultaneousWaits("second"));
test("two tickets in the same work item route actions to independent ACP processes", () =>
  simultaneousWaits("first"));

async function simultaneousWaits(peer: "first" | "second") {
  const first = createFakeAgentLauncher(
    [
      {
        type: "question",
        mode: "form",
        expected: { action: "accept", content: { choice: "one" } },
      },
      { type: "message", text: "First answered" },
      { type: "hang" },
    ],
    [],
    {
      settingsControls: true,
      afterTurnRequests: [
        [
          { type: "expect-prompt", includes: "First queued" },
          { type: "expect-setting", setting: "model", value: "model-b" },
          { type: "expect-setting", setting: "reasoning_effort", value: "high" },
          { type: "expect-mode", mode: "workspace-write" },
          { type: "message", text: "First received" },
        ],
        [
          { type: "expect-prompt", includes: "First continued" },
          { type: "message", text: "First continued" },
        ],
      ],
    },
  );
  const second = createFakeAgentLauncher(
    [
      {
        type: "permission",
        toolCall: { toolCallId: "tool", kind: "execute" },
        options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }],
        expectedOptionId: "yes",
      },
      {
        type: "permission",
        toolCall: { toolCallId: "plan", kind: "switch_mode", rawInput: { plan: "# Plan" } },
        options: [{ optionId: "plan-once", name: "Implement", kind: "allow_once" }],
        expectedOptionId: "plan-once",
      },
      { type: "expect-setting", setting: "model", value: "model-a" },
      { type: "expect-setting", setting: "reasoning_effort", value: "low" },
      { type: "expect-mode", mode: "read-only" },
      { type: "message", text: "Second received" },
    ],
    [],
    { settingsControls: true },
  );
  let launches = 0;
  const { root, project } = await fixture((options) =>
    (++launches === 1 ? first : second)(options),
  );
  if (peer === "second") {
    await mkdir(join(root, ".scratch/second/issues"), { recursive: true });
    await writeFile(
      join(root, ".scratch/second/workflow.yaml"),
      "workflow: feature\nstage: implement\n",
    );
    await writeFile(join(root, ".scratch/second/spec.md"), "# Second");
  }
  await writeFile(
    join(root, `.scratch/${peer}/issues/02-second.md`),
    "# Second\nStatus: ready-for-agent\nBlocked by: none",
  );
  execFileSync("git", ["add", `.scratch/${peer}`], { cwd: root });
  execFileSync(
    "git",
    ["-c", "user.name=Tests", "-c", "user.email=tests@example.invalid", "commit", "-qm", "Second"],
    { cwd: root },
  );
  const post = (path: string, body: unknown, attempt?: string) =>
    project.app.request(`/api/stints${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(attempt ? { "X-Stint-Attempt": attempt } : {}),
      },
      body: JSON.stringify(body),
    });
  async function launch(workItem: string, ticket: number) {
    const response = await post("", {
      workItem,
      ticket,
      agent: "codex",
      conversational: true,
      permissionLevel: "ask",
    });
    const data = await response.json();
    expect(response.status, JSON.stringify(data)).toBe(201);
    return data.stint.id as string;
  }
  const read = async (id: string): Promise<Stint> =>
    (await (await project.app.request(`/api/stints/${id}`)).json()).stint;
  const received = async (id: string, text: string) =>
    expect
      .poll(async () =>
        (await read(id)).events.some((event) => event.type === "message" && event.text === text),
      )
      .toBe(true);
  const a = await launch("first", 1);
  const b = await launch(peer, 2);
  expect((await read(a)).worktree.path).not.toBe((await read(b)).worktree.path);
  const question = async () => pendingStintQuestions(await read(a))[0];
  const permission = async () => pendingStintPermissions(await read(b))[0];
  await expect.poll(question).toBeDefined();
  await expect.poll(permission).toBeDefined();
  const q = await question();
  const p = await permission();
  const attempt = (await read(a)).recovery?.attempt?.id;
  expect(attempt).toBeTruthy();
  expect(
    (await post(`/${b}/questions/${q.requestId}`, { answers: { choice: "one" } })).status,
  ).toBe(409);
  expect(
    (await post(`/${b}/permissions/${p.requestId}`, { attemptId: "stale", optionId: "yes" }))
      .status,
  ).toBe(409);
  for (const [action, body] of Object.entries({
    settings: { setting: "permissionLevel", value: "autonomous" },
    replies: { id: "stale", text: "Never deliver" },
    interrupt: {},
  }))
    expect((await post(`/${a}/${action}`, body, "stale")).status).toBe(409);
  expect(await question()).toEqual(q);
  expect((await read(a)).events.some((event) => event.type === "developer_message")).toBe(false);
  for (const [setting, value] of Object.entries({
    model: "model-b",
    reasoning_effort: "high",
    permissionLevel: "edit-freely",
  }))
    expect((await post(`/${a}/settings`, { setting, value }, attempt)).status).toBe(202);
  expect(
    (await post(`/${a}/replies`, { id: "queued", text: "First queued" }, attempt)).status,
  ).toBe(202);
  expect((await read(a)).events).toContainEqual(
    expect.objectContaining({ type: "developer_message", delivery: "queued" }),
  );
  expect(
    (await post(`/${a}/questions/${q.requestId}`, { answers: { choice: "one" } })).status,
  ).toBe(200);
  await received(a, "First answered");
  expect((await post(`/${a}/interrupt`, {}, attempt)).status).toBe(202);
  await received(a, "First received");
  await expect.poll(async () => (await read(a)).waiting).toBe(true);
  expect(await read(a)).toMatchObject({ status: "running", checkpointCommit: null });
  expect(await permission()).toEqual(p);
  expect(
    (await post(`/${b}/permissions/${p.requestId}`, { attemptId: p.attemptId, optionId: "yes" }))
      .status,
  ).toBe(200);
  await expect.poll(async () => (await permission())?.toolCallId).toBe("plan");
  const plan = await permission();
  const decision = { action: "implement", attemptId: plan.attemptId, optionId: "plan-once" };
  expect((await post(`/${a}/plans/${plan.requestId}`, decision)).status).toBe(409);
  expect(
    (await post(`/${b}/plans/${plan.requestId}`, { ...decision, attemptId: "stale" })).status,
  ).toBe(409);
  expect(
    (await post(`/${a}/replies`, { id: "continue", text: "First continued" }, attempt)).status,
  ).toBe(202);
  await received(a, "First continued");
  expect(await permission()).toEqual(plan);
  expect((await post(`/${b}/plans/${plan.requestId}`, decision)).ok).toBe(true);
  await received(b, "Second received");
  expect(launches).toBe(2);
}
