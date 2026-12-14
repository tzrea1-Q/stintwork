// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createAgentRegistry,
  type RegisteredAgent,
  readExecutableIdentity,
  systemProcesses,
} from "@stintwork/agents";
import { createFakeAgentLauncher, fakeAgentProfiles } from "@stintwork/agents/testing";
import { type ProjectSnapshot, parseRoadmap } from "@stintwork/core";
import { ensureWorktree } from "@stintwork/git";
import { afterEach, expect, test, vi } from "vitest";
import { WebSocket } from "ws";
import { createProjectServer } from "./index.js";
import { readStartIntent, writeStartIntent } from "./next-start.js";

const roadmap =
  "# Roadmap\nHand-written introduction.\n\n## First\nId: first\nStatus: active\nOwner: Developer\n\nNotes remain.\n";
const fixtures: { parent: string; project: ReturnType<typeof createProjectServer> }[] = [];
const clients: WebSocket[] = [];
function git(root: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
function fixture(secondModel = false) {
  const parent = mkdtempSync(join(tmpdir(), "stintwork-create-"));
  const root = join(parent, "project");
  mkdirSync(join(root, ".stintwork"), { recursive: true });
  mkdirSync(join(root, "web"));
  writeFileSync(join(root, "web/index.html"), "<!doctype html><title>Stintwork</title>");
  writeFileSync(join(root, ".gitignore"), ".stintwork/local/\n");
  writeFileSync(join(root, ".stintwork/roadmap.md"), roadmap);
  git(root, "init", "-q", "--initial-branch=main");
  git(root, "config", "user.name", "Developer Tests");
  git(root, "config", "user.email", "tests@example.invalid");
  git(root, "add", ".");
  git(root, "commit", "-qm", "Fixture");
  const agent: RegisteredAgent = {
    ...fakeAgentProfiles.codex,
    launch: createFakeAgentLauncher(
      [
        {
          type: "expect-prompt",
          includes: "What the developer asked for:\nKeep the current look.",
        },
        { type: "expect-prompt", includes: ".scratch/new-idea/" },
        { type: "message", text: "Intent received." },
      ],
      [
        {
          type: "message",
          text: "## Where I stopped\nClarified the idea.\n## Unresolved\nNone\n## Suggested next\nWrite the spec.",
        },
      ],
      { settingsControls: true },
    ),
  };
  const claude = {
    ...fakeAgentProfiles.claude,
    launch: createFakeAgentLauncher(
      [],
      [
        {
          type: "message",
          text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nSpec",
        },
      ],
      { settingsControls: true, profile: "claude" },
    ),
  };
  const registry = createAgentRegistry(secondModel ? [agent, claude] : [agent]);
  const modelCatalogPath = join(parent, "catalog.json");
  writeFileSync(
    modelCatalogPath,
    JSON.stringify({
      codex: {
        options: [
          {
            id: "model",
            name: "Model",
            type: "select",
            currentValue: "model-a",
            options: (secondModel ? ["model-a"] : ["model-a", "model-b"]).map((value) => ({
              value,
              name: value,
            })),
          },
          {
            id: "reasoning_effort",
            name: "Effort",
            type: "select",
            currentValue: "low",
            options: ["low", "high"].map((value) => ({ value, name: value })),
          },
          {
            id: "fast-mode",
            name: "Speed",
            type: "select",
            currentValue: "off",
            options: ["off", "on"].map((value) => ({ value, name: value })),
          },
        ],
        effortsByModel: {},
      },
      claude: {
        options: [
          {
            id: "model",
            name: "Model",
            type: "select",
            currentValue: "model-b",
            options: [{ value: "model-b", name: "Claude model" }],
          },
        ],
        effortsByModel: {},
      },
    }),
  );
  const project = createProjectServer(root, join(root, "web"), {
    agentRegistry: registry,
    modelCatalogPath,
  });
  fixtures.push({ parent, project });
  return { root, project, agent, registry, parent };
}

test("creation with a second agent's model carries that agent and model to the next stage", async () => {
  const { project } = fixture(true);
  const post = (path: string, body: unknown) =>
    project.app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const created = await action(project, {
    title: "New Idea",
    workflow: "feature",
    start: { model: "model-b", startId: "model-choice" },
  });
  expect(created.status, await created.clone().text()).toBe(201);
  expect((await created.json()).nextStart).toMatchObject({
    agent: "claude",
    settings: { model: "model-b" },
  });
  await expect
    .poll(
      async () => {
        const intent = await (
          await project.app.request("/api/work-items/new-idea/next-start")
        ).json();
        return { state: intent?.state, lastFailure: intent?.lastFailure ?? null };
      },
      { timeout: 10000 },
    )
    .toEqual({ state: "started", lastFailure: null });
  await expect
    .poll(
      async () =>
        (await (await project.app.request("/api/project")).json()).workItems.find(
          (item: { slug: string }) => item.slug === "new-idea",
        )?.activeStint?.waiting,
      { timeout: 10000 },
    )
    .toBe(true);
  const preview = await (await project.app.request("/api/work-items/new-idea/close-stage")).json();
  expect(preview.next).toMatchObject({ stage: "spec", agent: "claude" });
  const approved = await post("/api/work-items/new-idea/close-stage", {
    decisions: {},
    previewHashes: {},
    unresolvedConfirmed: false,
  });
  expect(approved.status, await approved.clone().text()).toBe(200);
  await expect
    .poll(
      async () => await (await project.app.request("/api/work-items/new-idea/next-start")).json(),
      { timeout: 10000 },
    )
    .toMatchObject({
      agent: "claude",
      settings: { model: "model-b" },
      targetStage: "spec",
      state: "started",
    });
});

test("a work item without a model choice starts the next stage with its configured agent", async () => {
  const { root, project } = fixture(true);
  mkdirSync(join(root, ".stintwork/workflows"), { recursive: true });
  writeFileSync(
    join(root, ".stintwork/workflows/feature.yaml"),
    `id: feature
name: Feature
defaultAgent: codex
stages:
  - { id: clarify, name: Clarify, column: clarify, skill: /clarify, gate: manual }
  - { id: spec, name: Spec, column: spec, skill: /spec, gate: manual, agent: claude }
  - { id: ship, name: Ship, column: ship, skill: null, gate: merge }
`,
  );
  git(root, "add", ".stintwork/workflows/feature.yaml");
  git(root, "commit", "-qm", "Configure workflow");
  const created = await action(project, {
    title: "New Idea",
    workflow: "feature",
    intent: "Keep the current look.",
    start: { agent: "codex", startId: "no-choice" },
  });
  expect(created.status, await created.clone().text()).toBe(201);
  await expect
    .poll(
      async () =>
        (await (await project.app.request("/api/project")).json()).workItems.find(
          (item: { slug: string }) => item.slug === "new-idea",
        )?.activeStint?.waiting,
      { timeout: 10000 },
    )
    .toBe(true);
  const preview = await (await project.app.request("/api/work-items/new-idea/close-stage")).json();
  expect(preview.next).toMatchObject({ stage: "spec", agent: "claude" });
  const approved = await project.app.request("/api/work-items/new-idea/close-stage", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ decisions: {}, previewHashes: {}, unresolvedConfirmed: false }),
  });
  expect(approved.status, await approved.clone().text()).toBe(200);
  await expect
    .poll(
      async () => await (await project.app.request("/api/work-items/new-idea/next-start")).json(),
      { timeout: 10000 },
    )
    .toMatchObject({ agent: "claude", targetStage: "spec" });
});

test("a selected second agent requiring sign-in keeps the authorized creation start", async () => {
  const { project, registry } = fixture(true);
  const agent = registry.get("claude");
  expect(agent).toBeDefined();
  if (!agent) throw new Error("Missing Claude fixture");
  agent.availability = { available: false, canStart: true, kind: "login-required" };
  const created = await action(project, {
    title: "New Idea",
    workflow: "feature",
    start: { model: "model-b", startId: "login-choice" },
  });
  expect(created.status, await created.clone().text()).toBe(201);
  await expect
    .poll(
      async () => await (await project.app.request("/api/work-items/new-idea/next-start")).json(),
      { timeout: 10000 },
    )
    .toMatchObject({ agent: "claude", state: "failed", lastFailure: { code: "login-required" } });
});
function action(
  project: ReturnType<typeof createProjectServer>,
  input: unknown = {
    title: "New Idea",
    workflow: "feature",
    milestone: "first",
    intent: "Keep the current look.",
  },
  preview = false,
) {
  return project.app.request(preview ? "/api/work-items/preview" : "/api/work-items", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}
afterEach(async () => {
  vi.restoreAllMocks();
  for (const client of clients.splice(0)) client.terminate();
  for (const { parent, project } of fixtures.splice(0)) {
    await project.stop();
    rmSync(parent, { recursive: true, force: true });
  }
});

test("previews and creates a Chinese-only title with an explicit slug in one commit", async () => {
  const { root, project } = fixture();
  const input = { title: "修复登录", slug: "fix-login", workflow: "bug", milestone: "first" };
  const before = git(root, "rev-parse", "HEAD");
  const preview = await action(project, input, true);
  expect(preview.status).toBe(200);
  expect(await preview.json()).toEqual({ slug: "fix-login" });
  expect(git(root, "rev-parse", "HEAD")).toBe(before);
  const created = await action(project, input);
  expect(created.status).toBe(201);
  expect(await created.json()).toMatchObject({
    slug: "fix-login",
    commit: git(root, "rev-parse", "HEAD"),
  });
  expect(git(root, "rev-list", "--count", `${before}..HEAD`)).toBe("1");
  expect(git(root, "log", "-1", "--format=%s")).toBe("Create work item fix-login");
  expect(readFileSync(join(root, ".scratch/fix-login/workflow.yaml"), "utf8")).toContain(
    "title: 修复登录",
  );
  expect(readFileSync(join(root, ".stintwork/roadmap.md"), "utf8")).toContain("- fix-login\n");
  const snapshot = (await (await project.app.request("/api/project")).json()) as ProjectSnapshot;
  expect(snapshot.workItems.find(({ slug }) => slug === "fix-login")?.title).toBe("修复登录");
});

test.each([true, false])(
  "public creation validates an invalid folder name (preview=%s)",
  async (preview) => {
    const { project } = fixture();
    for (const input of [{ title: "修复登录", slug: "bad--name", workflow: "bug" }]) {
      const response = await action(project, input, preview);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        reasonMessage: { code: "creation.invalidSlug" },
      });
    }
  },
);

test("GitHub tracker refuses local creation without changing the repository", async () => {
  const { root, project } = fixture();
  mkdirSync(join(root, "docs/agents"), { recursive: true });
  writeFileSync(join(root, "docs/agents/issue-tracker.md"), "# Issue tracker: GitHub\n");
  git(root, "add", "docs/agents/issue-tracker.md");
  git(root, "commit", "-qm", "Configure GitHub tracker");
  writeFileSync(join(root, "unrelated.txt"), "Developer work\n");
  git(root, "add", "unrelated.txt");
  writeFileSync(join(root, "untracked.txt"), "Untracked work\n");
  const before = git(root, "rev-parse", "HEAD");
  const status = git(root, "status", "--porcelain");
  for (const preview of [true, false]) {
    const response = await action(project, undefined, preview);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      reasonMessage: { code: "creation.githubTracker" },
    });
  }
  expect(existsSync(join(root, ".scratch"))).toBe(false);
  expect(readFileSync(join(root, ".stintwork/roadmap.md"), "utf8")).toBe(roadmap);
  expect(git(root, "rev-parse", "HEAD")).toBe(before);
  expect(git(root, "status", "--porcelain")).toBe(status);
});

test.each(["Local Markdown", "External tracker"])(
  "%s tracker still permits local creation",
  async (tracker) => {
    const { root, project } = fixture();
    mkdirSync(join(root, "docs/agents"), { recursive: true });
    writeFileSync(join(root, "docs/agents/issue-tracker.md"), `# Issue tracker: ${tracker}\n`);
    expect((await action(project)).status).toBe(201);
    expect(existsSync(join(root, ".scratch/new-idea/workflow.yaml"))).toBe(true);
  },
);

test.each(["", "修复登录", "Fix-login", "fix--login", "../login", "a".repeat(49), null, 42])(
  "preview and create refuse invalid explicit slug %j without writes",
  async (slug) => {
    const { root, project } = fixture();
    const before = git(root, "rev-parse", "HEAD");
    for (const preview of [true, false]) {
      const refused = await action(project, { title: "修复登录", slug, workflow: "bug" }, preview);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({
        reason:
          "Folder name must use lowercase English letters, digits and single hyphens, with at most 48 characters.",
        reasonMessage: { code: "creation.invalidSlug" },
      });
    }
    expect(existsSync(join(root, ".scratch"))).toBe(false);
    expect(git(root, "rev-parse", "HEAD")).toBe(before);
    expect(git(root, "status", "--porcelain")).toBe("");
  },
);

test.each(["work-item", "worktree", "path"])(
  "preview and create refuse an explicit slug owned by a %s",
  async (owner) => {
    const { root, project } = fixture();
    const input = { title: "修复登录", slug: "fix-login", workflow: "bug" };
    if (owner === "work-item") expect((await action(project, input)).status).toBe(201);
    if (owner === "worktree") await ensureWorktree(root, "fix-login");
    if (owner === "path") {
      mkdirSync(join(root, ".scratch"));
      writeFileSync(join(root, ".scratch/fix-login"), "Developer file\n");
    }
    const before = git(root, "rev-parse", "HEAD");
    for (const preview of [true, false]) {
      const refused = await action(project, input, preview);
      expect(refused.status).toBe(409);
      expect(await refused.json()).toEqual({
        reason: "Work item fix-login already exists.",
        reasonMessage: { code: "creation.exists", params: { slug: "fix-login" } },
      });
    }
    expect(git(root, "rev-parse", "HEAD")).toBe(before);
    if (owner === "path")
      expect(readFileSync(join(root, ".scratch/fix-login"), "utf8")).toBe("Developer file\n");
  },
);

test("creation broadcasts a first-stage card over the live connection without a reload", async () => {
  const { project } = fixture();
  const server = await project.start();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP address");
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/api/live`);
  clients.push(socket);
  const messages: ProjectSnapshot[] = [];
  socket.on("message", (data) => messages.push(JSON.parse(data.toString())));
  await once(socket, "open");
  expect((await action(project)).status).toBe(201);
  await expect
    .poll(() =>
      messages.find((snapshot) => snapshot.workItems.some(({ slug }) => slug === "new-idea")),
    )
    .toBeDefined();
  const item = messages.find((snapshot) => snapshot.workItems.length)?.workItems[0];
  expect(item).toMatchObject({
    slug: "new-idea",
    stage: "clarify",
    column: "clarify",
    milestone: "first",
  });
});

test("preview is read-only; confirmation creates the files, one commit and a fresh first-stage card", async () => {
  const { root, project } = fixture();
  const before = git(root, "rev-parse", "HEAD");
  const preview = await action(project, undefined, true);
  expect(preview.status).toBe(200);
  expect(await preview.json()).toEqual({ slug: "new-idea" });
  expect(existsSync(join(root, ".scratch"))).toBe(false);
  expect(git(root, "rev-parse", "HEAD")).toBe(before);
  writeFileSync(join(root, "unrelated.txt"), "Staged developer work\n");
  git(root, "add", "unrelated.txt");
  writeFileSync(join(root, "untracked.txt"), "Untracked developer work\n");
  const created = await action(project);
  expect(created.status).toBe(201);
  expect(await created.json()).toEqual({
    slug: "new-idea",
    commit: git(root, "rev-parse", "HEAD"),
  });
  expect(git(root, "rev-list", "--count", `${before}..HEAD`)).toBe("1");
  expect(git(root, "log", "-1", "--format=%s")).toBe("Create work item new-idea");
  expect(git(root, "diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD").split("\n")).toEqual(
    [".scratch/new-idea/workflow.yaml", ".stintwork/roadmap.md"],
  );
  expect(git(root, "diff", "--cached", "--name-only")).toBe("unrelated.txt");
  expect(git(root, "status", "--porcelain")).toContain("?? untracked.txt");
  const text = readFileSync(join(root, ".stintwork/roadmap.md"), "utf8");
  expect(parseRoadmap(text).milestones[0].workItemSlugs).toEqual(["new-idea"]);
  expect(text).toContain("Owner: Developer");
  expect(text).toContain("Notes remain.");
  const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
  expect(snapshot.workItems[0]).toMatchObject({
    slug: "new-idea",
    title: "New Idea",
    workflow: "feature",
    stage: "clarify",
    spec: null,
    tickets: [],
    milestone: "first",
    intent: "Keep the current look.",
  });
  expect(git(root, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1);
  const brief = await project.app.request("/api/work-items/new-idea/brief-preview");
  expect(brief.status).toBe(200);
  expect((await brief.json()).prompt).toContain(
    "What the developer asked for:\nKeep the current look.",
  );
});

test("the fake ACP agent receives the intent in the first stint", async () => {
  const { project } = fixture();
  expect((await action(project)).status).toBe(201);
  const started = await project.app.request("/api/stints", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workItem: "new-idea", agent: "codex" }),
  });
  expect(started.status).toBe(201);
  const { stint } = await started.json();
  await expect
    .poll(async () => {
      const response = await project.app.request(`/api/stints/${stint.id}`);
      return (await response.json()).stint.status;
    })
    .toBe("finished");
});

test("create and start returns a durable intent and repeated submission does not start twice", async () => {
  const { project } = fixture();
  const input = {
    title: "New Idea",
    workflow: "feature",
    milestone: "first",
    intent: "Keep the current look.",
    start: { agent: "codex", startId: "creation-request-1" },
  };
  const created = await action(project, input);
  expect(created.status).toBe(201);
  expect(await created.json()).toMatchObject({
    slug: "new-idea",
    nextStart: { stage: "clarify", agent: "codex" },
  });
  const repeated = await action(project, input);
  expect(repeated.status).toBe(200);
  expect(await repeated.json()).toMatchObject({
    slug: "new-idea",
    nextStart: { stage: "clarify", agent: "codex" },
  });
  await expect
    .poll(async () => {
      const snapshot = (await (
        await project.app.request("/api/project")
      ).json()) as ProjectSnapshot;
      return snapshot.workItems.find(({ slug }) => slug === "new-idea")?.nextStart?.state;
    })
    .toBe("started");
});

test.each([
  { workflow: "bug", stage: "diagnose", skill: "/diagnosing-bugs" },
  { workflow: "quick", stage: "do", skill: "/implement" },
  { workflow: "team", stage: "triage", skill: "/triage" },
])(
  "create and start uses the first YAML stage for $workflow",
  async ({ workflow, stage, skill }) => {
    const { root, project, agent } = fixture();
    if (workflow === "team") {
      mkdirSync(join(root, ".stintwork/workflows"));
      writeFileSync(
        join(root, ".stintwork/workflows/team.yaml"),
        `id: team
name: Team
defaultAgent: codex
stages:
  - { id: triage, name: Triage, column: clarify, skill: /triage, gate: manual }
  - { id: build, name: Build, column: implement, skill: /build, gate: manual }
  - { id: check, name: Check, column: review, skill: /check, gate: evidence }
  - { id: release, name: Release, column: ship, skill: null, gate: merge }
`,
      );
      git(root, "add", ".stintwork/workflows/team.yaml");
      git(root, "commit", "-qm", "Add workflow");
    }
    writeFileSync(join(root, ".stintwork/config"), "permissionLevel: ask\n");
    git(root, "add", ".stintwork/config");
    git(root, "commit", "-qm", "Set permissions");
    const options: Parameters<typeof agent.launch>[0][] = [];
    const launch = createFakeAgentLauncher(
      [],
      [
        {
          type: "message",
          text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nContinue",
        },
      ],
      { settingsControls: true },
    );
    agent.launch = (value) => {
      options.push(value);
      return launch(value);
    };
    const response = await action(project, {
      title: "New Idea",
      workflow,
      start: { agent: "codex", startId: `first-${workflow}` },
    });
    expect(response.status, await response.clone().text()).toBe(201);
    expect((await response.json()).nextStart).toMatchObject({ stage, agent: "codex" });
    await expect.poll(() => options.length, { timeout: 10000 }).toBe(1);
    expect(options[0].prompt).toContain(skill);
    expect(options[0].permissionLevel).toBe("ask");
    expect(git(root, "remote")).toBe("");
    expect(git(root, "for-each-ref", "--format=%(refname)", "refs/remotes")).toBe("");
  },
);

test("creation applies chosen settings, retains defaults, and compares retries", async () => {
  const { project } = fixture();
  const input = {
    title: "New Idea",
    workflow: "feature",
    intent: "Keep the current look.",
    start: {
      agent: "codex",
      startId: "chosen",
      model: "model-b",
      reasoning_effort: "high",
      permissionLevel: "autonomous",
    },
  };
  const created = await action(project, input);
  expect(created.status).toBe(201);
  expect((await created.json()).nextStart.settings).toMatchObject({
    model: "model-b",
    reasoning_effort: "high",
    speed: "off",
    permissionLevel: "autonomous",
  });
  expect((await action(project, input)).status).toBe(200);
  expect(
    (await action(project, { ...input, start: { ...input.start, permissionLevel: "ask" } })).status,
  ).toBe(409);
  expect(
    (await action(project, { ...input, start: { ...input.start, permissionLevel: "invalid" } }))
      .status,
  ).toBe(400);
  expect(
    (await action(project, { ...input, start: { agent: "codex", startId: "chosen" } })).status,
  ).toBe(409);
  expect(
    (await action(project, { ...input, start: { ...input.start, model: "model-a" } })).status,
  ).toBe(409);
  await expect
    .poll(
      async () =>
        (await (await project.app.request("/api/work-items/new-idea/next-start")).json())?.state,
    )
    .toBe("started");
  const snapshot = await (await project.app.request("/api/project")).json();
  const stint = snapshot.workItems.find((item: { slug: string }) => item.slug === "new-idea")
    .stints[0];
  await expect
    .poll(async () =>
      JSON.stringify(
        (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.events,
      ),
    )
    .toContain('"kind":"settings_applied","update":{"setting":"reasoning_effort","value":"high"}');
  const events = (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.events;
  expect(events).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: "settings_applied",
        update: expect.objectContaining({ setting: "model", value: "model-b" }),
      }),
      expect.objectContaining({
        kind: "settings_applied",
        update: expect.objectContaining({ setting: "reasoning_effort", value: "high" }),
      }),
    ]),
  );
});

test("creation rejects an invalid chosen model without creating an item", async () => {
  const { root, project } = fixture();
  const response = await action(project, {
    title: "New Idea",
    workflow: "feature",
    start: { agent: "codex", startId: "invalid", model: "invalid" },
  });
  expect(response.status).toBe(400);
  expect(existsSync(join(root, ".scratch/new-idea"))).toBe(false);
});

test("concurrent submissions with the same start id create one item and one stint", async () => {
  const { root, project } = fixture();
  const input = {
    title: "New Idea",
    workflow: "feature",
    intent: "Keep the current look.",
    start: { agent: "codex", startId: "same-request" },
  };
  const responses = await Promise.all([action(project, input), action(project, input)]);
  expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
  await expect
    .poll(
      async () =>
        (await (await project.app.request("/api/work-items/new-idea/next-start")).json())?.state,
    )
    .toBe("started");
  const snapshot = (await (await project.app.request("/api/project")).json()) as ProjectSnapshot;
  expect(snapshot.workItems.filter(({ slug }) => slug === "new-idea")).toHaveLength(1);
  expect(snapshot.workItems.find(({ slug }) => slug === "new-idea")?.stints).toHaveLength(1);
  expect(
    git(root, "log", "--oneline", "--all", "--grep=Create work item new-idea").split("\n"),
  ).toHaveLength(1);
  expect(
    (
      await action(project, {
        ...input,
        slug: "new-idea",
        start: { ...input.start, startId: "other-request" },
      })
    ).status,
  ).toBe(409);
});

test("restart discards a pending creation intent when creation never committed", async () => {
  const { root, project } = fixture();
  const parent = git(root, "rev-parse", "HEAD");
  writeStartIntent(root, {
    workItem: "new-idea",
    cause: { create: true, stage: "clarify", commit: parent },
    targetStage: "clarify",
    agent: "codex",
    startId: "crash-before",
    settings: { permissionLevel: "edit-freely" },
    state: "close-pending",
    attempts: [],
  });
  await project.app.request("/api/project");
  expect(readStartIntent(root, "new-idea")).toBeUndefined();
});

test("restart leaves an existing work item without a create intent inert", async () => {
  const { root, project } = fixture();
  mkdirSync(join(root, ".scratch/new-idea"), { recursive: true });
  writeFileSync(
    join(root, ".scratch/new-idea/workflow.yaml"),
    "title: New Idea\nworkflow: feature\nstage: clarify\n",
  );
  git(root, "add", ".scratch/new-idea/workflow.yaml");
  git(root, "commit", "-qm", "Existing item");
  const snapshot = (await (await project.app.request("/api/project")).json()) as ProjectSnapshot;
  expect(snapshot.workItems.find(({ slug }) => slug === "new-idea")?.stints).toHaveLength(0);
  expect(
    await (await project.app.request("/api/work-items/new-idea/next-start")).json(),
  ).toBeNull();
});

test("a failed creation commit removes its pending intent", async () => {
  const { root, project } = fixture();
  const hook = join(root, ".git/hooks/pre-commit");
  writeFileSync(
    hook,
    "#!/bin/sh\ncp .stintwork/local/next-start/new-idea.json .git/pending-create.json\nexit 1\n",
  );
  chmodSync(hook, 0o755);
  const response = await action(project, {
    title: "New Idea",
    workflow: "feature",
    start: { agent: "codex", startId: "failed-commit" },
  });
  expect(response.status).toBe(503);
  expect(JSON.parse(readFileSync(join(root, ".git/pending-create.json"), "utf8"))).toMatchObject({
    state: "close-pending",
    startId: "failed-commit",
    cause: { create: true },
  });
  expect(existsSync(join(root, ".scratch/new-idea"))).toBe(false);
  expect(readStartIntent(root, "new-idea")).toBeUndefined();
});

test("restart starts a committed pending creation once and does not start another stint on another restart", async () => {
  const { root, project, registry, parent } = fixture();
  const base = git(root, "rev-parse", "HEAD");
  writeStartIntent(root, {
    workItem: "new-idea",
    cause: { create: true, stage: "clarify", commit: base },
    targetStage: "clarify",
    agent: "codex",
    startId: "crash-after",
    settings: { permissionLevel: "edit-freely" },
    state: "close-pending",
    attempts: [],
  });
  mkdirSync(join(root, ".scratch/new-idea"), { recursive: true });
  writeFileSync(
    join(root, ".scratch/new-idea/workflow.yaml"),
    "title: New Idea\nworkflow: feature\nstage: clarify\nintent: Keep the current look.\n",
  );
  git(root, "add", ".scratch/new-idea/workflow.yaml");
  git(
    root,
    "commit",
    "-qm",
    "Create work item new-idea",
    "-m",
    "Stintwork-Create-Start: crash-after",
  );
  await project.app.request("/api/project");
  await expect
    .poll(
      async () =>
        (await (await project.app.request("/api/work-items/new-idea/next-start")).json())?.state,
      { timeout: 10000 },
    )
    .toBe("started");
  const intent = await (await project.app.request("/api/work-items/new-idea/next-start")).json();
  await project.stop();
  const restarted = createProjectServer(root, join(root, "web"), { agentRegistry: registry });
  fixtures.push({ parent, project: restarted });
  const snapshot = (await (await restarted.app.request("/api/project")).json()) as ProjectSnapshot;
  expect(snapshot.workItems.find(({ slug }) => slug === "new-idea")?.stints).toHaveLength(1);
  expect(
    await (await restarted.app.request("/api/work-items/new-idea/next-start")).json(),
  ).toMatchObject({ state: "started", stintId: intent.stintId });
});

test("create and start prepares an agent when no source confirmation is needed", async () => {
  const { project, agent } = fixture();
  agent.availability = { available: false, canStart: true, kind: "not-prepared" };
  const prepare = vi.fn(async () => ({
    source: "installed" as const,
    reason: "compatible" as const,
  }));
  agent.prepare = prepare;
  expect(
    (
      await action(project, {
        title: "New Idea",
        workflow: "feature",
        intent: "Keep the current look.",
        start: { agent: "codex", startId: "prepare-create" },
      })
    ).status,
  ).toBe(201);
  await expect
    .poll(
      async () =>
        (await (await project.app.request("/api/work-items/new-idea/next-start")).json())?.state,
      { timeout: 10000 },
    )
    .toBe("started");
  expect(prepare).toHaveBeenCalledTimes(1);
  const snapshot = (await (await project.app.request("/api/project")).json()) as ProjectSnapshot;
  expect(snapshot.workItems.find(({ slug }) => slug === "new-idea")?.stints).toHaveLength(1);
});

test("create and start waits for source confirmation before preparation", async () => {
  const { project, agent } = fixture();
  agent.availability = { available: false, canStart: true, kind: "not-prepared" };
  const download = vi.fn();
  let releasePreparation!: () => void;
  const preparationGate = new Promise<void>((resolve) => {
    releasePreparation = resolve;
  });
  let elapsedMs = 0;
  agent.prepare = async (options) => {
    const selection = {
      source: "installed" as const,
      reason: "missing" as const,
      executable: {
        path: process.execPath,
        version: "1.0.0",
        identity: readExecutableIdentity(process.execPath)?.identity,
        elapsedMs: ++elapsedMs,
      },
    };
    await options.beforePrepare?.(
      { ...selection, agent: "codex", adapterVersion: "1.0.0", phase: "selected" },
      options.signal as AbortSignal,
    );
    download();
    await preparationGate;
    return selection;
  };
  expect(
    (
      await action(project, {
        title: "New Idea",
        workflow: "feature",
        intent: "Keep the current look.",
        start: { agent: "codex", startId: "confirm-create" },
      })
    ).status,
  ).toBe(201);
  await expect
    .poll(
      async () =>
        (await (await project.app.request("/api/work-items/new-idea/next-start")).json())
          ?.lastFailure?.code,
      { timeout: 10000 },
    )
    .toBe("agent-not-prepared");
  expect(download).not.toHaveBeenCalled();
  const blockedSnapshot = (await (
    await project.app.request("/api/project")
  ).json()) as ProjectSnapshot;
  const original = await (await project.app.request("/api/work-items/new-idea/next-start")).json();
  vi.spyOn(systemProcesses, "read").mockReturnValue([]);
  const retry = (body: unknown) =>
    project.app.request("/api/work-items/new-idea/next-start/retry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const preview = await retry({});
  expect(preview.status).toBe(409);
  const { preparation } = await preview.json();
  expect(preparation).toMatchObject({
    source: "installed",
    reason: "missing",
    agent: "codex",
    adapterVersion: "1.0.0",
  });
  expect(download).not.toHaveBeenCalled();
  const responses = await Promise.all([
    retry({ confirm: true, preparation }),
    retry({ confirm: true, preparation }),
  ]);
  expect(responses.map((response) => response.status).sort()).toEqual([202, 409]);
  expect(await responses.find((response) => response.status === 409)?.json()).toEqual({
    code: "intent-not-retryable",
  });
  releasePreparation();
  await expect
    .poll(
      async () =>
        (await (await project.app.request("/api/work-items/new-idea/next-start")).json())?.state,
      { timeout: 10000 },
    )
    .toBe("started");
  expect(blockedSnapshot.workItems.find(({ slug }) => slug === "new-idea")?.stints).toHaveLength(0);
  expect(download).toHaveBeenCalledTimes(1);
  expect(
    await (await project.app.request("/api/work-items/new-idea/next-start")).json(),
  ).toMatchObject({
    startId: original.startId,
    state: "started",
  });
  const snapshot = (await (await project.app.request("/api/project")).json()) as ProjectSnapshot;
  expect(snapshot.workItems.find(({ slug }) => slug === "new-idea")?.stints).toHaveLength(1);
});

test.each(["login-required", "start-failed"] as const)(
  "a %s create start can be retried",
  async (kind) => {
    const { project, agent } = fixture();
    const launch = agent.launch;
    if (kind === "login-required") agent.availability = { available: false, canStart: true, kind };
    else agent.launch = createFakeAgentLauncher([], [], { startupError: "Startup failed" });
    const input = {
      title: "New Idea",
      workflow: "feature",
      intent: "Keep the current look.",
      start: { agent: "codex", startId: `retry-${kind}` },
    };
    expect((await action(project, input)).status).toBe(201);
    await expect
      .poll(
        async () =>
          (await (await project.app.request("/api/work-items/new-idea/next-start")).json())?.state,
        { timeout: 10000 },
      )
      .toBe("failed");
    expect(
      await (await project.app.request("/api/work-items/new-idea/next-start")).json(),
    ).toMatchObject({ lastFailure: { code: kind } });
    agent.availability = { available: true };
    agent.launch = launch;
    vi.spyOn(systemProcesses, "read").mockReturnValue([]);
    const retry = await project.app.request("/api/work-items/new-idea/next-start/retry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(retry.status).toBe(202);
    await expect
      .poll(
        async () =>
          (await (await project.app.request("/api/work-items/new-idea/next-start")).json())?.state,
        { timeout: 10000 },
      )
      .toBe("started");
    const snapshot = (await (await project.app.request("/api/project")).json()) as ProjectSnapshot;
    const stints = snapshot.workItems.find(({ slug }) => slug === "new-idea")?.stints ?? [];
    expect(stints.filter(({ status }) => status !== "preparation-failed")).toHaveLength(1);
    expect(stints.filter(({ status }) => status === "preparation-failed")).toHaveLength(
      kind === "start-failed" ? 1 : 0,
    );
  },
);

test.each([
  { skill: "/design", expected: { stage: "design", agent: "codex" } },
  { skill: null, expected: null },
])("creation follows the custom first stage with skill $skill", async ({ skill, expected }) => {
  const { root, project } = fixture();
  mkdirSync(join(root, ".stintwork/workflows"));
  writeFileSync(
    join(root, ".stintwork/workflows/team.yaml"),
    JSON.stringify({
      id: "team",
      name: "Team",
      defaultAgent: "codex",
      stages: [
        { id: "design", name: "Design", column: "spec", skill, gate: "manual" },
        { id: "deliver", name: "Deliver", column: "ship", skill: null, gate: "merge" },
      ],
    }),
  );
  const response = await action(project, {
    title: "New Idea",
    workflow: "team",
    intent: "Keep the current look.",
    start: { agent: "codex", startId: "custom-start" },
  });
  expect(response.status).toBe(201);
  const body = await response.json();
  if (expected) expect(body.nextStart).toMatchObject(expected);
  else {
    expect(body).toMatchObject({ nextStart: null, firstStageSkill: null });
    const repeated = await action(project, {
      title: "New Idea",
      workflow: "team",
      intent: "Keep the current look.",
      start: { agent: "codex", startId: "custom-start" },
    });
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toMatchObject({
      slug: "new-idea",
      commit: body.commit,
      nextStart: null,
      firstStageSkill: null,
    });
  }
});

test("plain creation keeps its existing response shape", async () => {
  const { project } = fixture();
  const response = await action(project);
  expect(response.status).toBe(201);
  expect(Object.keys(await response.json()).sort()).toEqual(["commit", "slug"]);
});

test("creation uses custom loaded workflows and may omit milestone and intent", async () => {
  const { root, project } = fixture();
  mkdirSync(join(root, ".stintwork/workflows"));
  writeFileSync(
    join(root, ".stintwork/workflows/team.yaml"),
    JSON.stringify({
      id: "team",
      name: "Team",
      defaultAgent: "codex",
      stages: [
        { id: "design", name: "Design", column: "spec", skill: "/design", gate: "manual" },
        { id: "deliver", name: "Deliver", column: "ship", skill: null, gate: "merge" },
      ],
    }),
  );
  expect((await action(project, { title: "New Idea", workflow: "team" })).status).toBe(201);
  expect(readFileSync(join(root, ".stintwork/roadmap.md"), "utf8")).toBe(roadmap);
  const snapshot: ProjectSnapshot = await (await project.app.request("/api/project")).json();
  expect(snapshot.workItems[0]).toMatchObject({
    workflow: "team",
    stage: "design",
    column: "spec",
    spec: null,
    tickets: [],
  });
  expect(snapshot.workItems[0].intent).toBeUndefined();
  expect(git(root, "diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD")).toBe(
    ".scratch/new-idea/workflow.yaml",
  );
});

test.each(["", "Title\nBreak"])("refuses invalid titles before any writes: %s", async (title) => {
  const { root, project } = fixture();
  for (const preview of [true, false])
    expect((await action(project, { title, workflow: "feature" }, preview)).status).toBe(400);
  expect(existsSync(join(root, ".scratch"))).toBe(false);
  expect(git(root, "status", "--porcelain")).toBe("");
});

test.each(["中文", "---"])(
  "creates a valid title that formerly had no ASCII name: %s",
  async (title) => {
    const { root, project } = fixture();
    const now = new Date();
    const date = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");
    const slug = title === "中文" ? "zhong-wen" : `work-item-${date}`;
    const input = { title, workflow: "feature" };
    expect(await (await action(project, input, true)).json()).toEqual({ slug });
    const created = await action(project, input);
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ slug });
    expect(readFileSync(join(root, `.scratch/${slug}/workflow.yaml`), "utf8")).toContain(
      `title: ${title}`,
    );
  },
);

test("automatic naming refuses dirty existing work items", async () => {
  const { root, project } = fixture();
  const input = { title: "New Idea", workflow: "feature" };
  expect((await action(project, input)).status).toBe(201);
  writeFileSync(
    join(root, ".scratch/new-idea/workflow.yaml"),
    "title: changed\nworkflow: feature\nstage: clarify\n",
  );
  for (const preview of [true, false])
    expect((await action(project, input, preview)).status).toBe(409);
  expect(existsSync(join(root, ".scratch/new-idea-2"))).toBe(false);
});

test("duplicates and concurrent confirmations never overwrite an existing work item", async () => {
  const { root, project } = fixture();
  const input = {
    title: "New Idea",
    slug: "new-idea",
    workflow: "feature",
    milestone: "first",
    intent: "Keep the current look.",
  };
  const responses = await Promise.all([action(project, input), action(project, input)]);
  expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
  const original = readFileSync(join(root, ".scratch/new-idea/workflow.yaml"), "utf8");
  const refused = await action(project, input, true);
  expect(refused.status).toBe(409);
  expect((await refused.json()).reason).toContain("already exists");
  expect(readFileSync(join(root, ".scratch/new-idea/workflow.yaml"), "utf8")).toBe(original);
  expect(git(root, "rev-list", "--count", "HEAD")).toBe("2");
});

test("a slug already owned by a worktree cannot be created again in the main checkout", async () => {
  const { root, project } = fixture();
  const worktree = await ensureWorktree(root, "new-idea");
  mkdirSync(join(worktree.path, ".scratch/new-idea"), { recursive: true });
  writeFileSync(
    join(worktree.path, ".scratch/new-idea/workflow.yaml"),
    "workflow: feature\nstage: clarify\n",
  );
  for (const preview of [true, false]) {
    expect(
      (await action(project, { title: "New Idea", workflow: "feature" }, preview)).status,
    ).toBe(409);
    const refused = await action(
      project,
      { title: "New Idea", slug: "new-idea", workflow: "feature" },
      preview,
    );
    expect(refused.status).toBe(409);
    expect((await refused.json()).reason).toContain("already exists");
  }
  expect(existsSync(join(root, ".scratch/new-idea"))).toBe(false);
  expect(readFileSync(join(worktree.path, ".scratch/new-idea/workflow.yaml"), "utf8")).toBe(
    "workflow: feature\nstage: clarify\n",
  );
});

test.each(["working", "staged", "untracked", "skip-worktree"])(
  "refuses a %s dirty roadmap without creating a folder",
  async (kind) => {
    const { root, project } = fixture();
    if (kind === "untracked") git(root, "rm", "--cached", ".stintwork/roadmap.md");
    if (kind === "skip-worktree")
      git(root, "update-index", "--skip-worktree", ".stintwork/roadmap.md");
    writeFileSync(join(root, ".stintwork/roadmap.md"), `${roadmap}Hand edit\n`);
    if (kind === "staged") git(root, "add", ".stintwork/roadmap.md");
    const before = git(root, "status", "--porcelain");
    for (const preview of [true, false])
      expect((await action(project, undefined, preview)).status).toBe(409);
    expect(existsSync(join(root, ".scratch/new-idea"))).toBe(false);
    expect(readFileSync(join(root, ".stintwork/roadmap.md"), "utf8")).toBe(`${roadmap}Hand edit\n`);
    expect(git(root, "status", "--porcelain")).toBe(before);
  },
);

test("a deleted dirty workflow path and an existing empty directory are refused", async () => {
  const { root, project } = fixture();
  mkdirSync(join(root, ".scratch/new-idea"), { recursive: true });
  expect((await action(project)).status).toBe(409);
  writeFileSync(
    join(root, ".scratch/new-idea/workflow.yaml"),
    "workflow: feature\nstage: clarify\n",
  );
  git(root, "add", ".scratch/new-idea/workflow.yaml");
  git(root, "commit", "-qm", "Existing item");
  rmSync(join(root, ".scratch/new-idea"), { recursive: true });
  for (const preview of [true, false])
    expect((await action(project, undefined, preview)).status).toBe(409);
  expect(git(root, "status", "--porcelain")).toContain("D .scratch/new-idea/workflow.yaml");
});

test.each([".scratch", ".stintwork", ".stintwork/roadmap.md"])(
  "refuses symlink creation paths: %s",
  async (relative) => {
    const { root, project } = fixture();
    const outside = join(root, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "roadmap.md"), roadmap);
    rmSync(join(root, relative), { recursive: true, force: true });
    symlinkSync(
      relative.endsWith(".md") ? join(outside, "roadmap.md") : outside,
      join(root, relative),
    );
    expect((await action(project)).status).toBe(409);
    expect(readFileSync(join(outside, "roadmap.md"), "utf8")).toBe(roadmap);
    expect(existsSync(join(outside, "new-idea"))).toBe(false);
  },
);

test("commit failure rolls back both owned files and preserves unrelated staged work", async () => {
  const { root, project } = fixture();
  writeFileSync(join(root, "unrelated.txt"), "Developer work\n");
  git(root, "add", "unrelated.txt");
  const before = git(root, "rev-parse", "HEAD");
  const hook = join(root, ".git/hooks/pre-commit");
  writeFileSync(hook, "#!/bin/sh\nexit 1\n");
  chmodSync(hook, 0o755);
  expect((await action(project)).status).toBe(503);
  expect(readFileSync(join(root, ".stintwork/roadmap.md"), "utf8")).toBe(roadmap);
  expect(existsSync(join(root, ".scratch/new-idea"))).toBe(false);
  expect(git(root, "diff", "--cached", "--name-only")).toBe("unrelated.txt");
  expect(git(root, "rev-parse", "HEAD")).toBe(before);
});

test("creation without a milestone leaves a dirty roadmap untouched", async () => {
  const { root, project } = fixture();
  writeFileSync(join(root, ".stintwork/roadmap.md"), `${roadmap}Hand edit\n`);
  expect((await action(project, { title: "New Idea", workflow: "feature" })).status).toBe(201);
  expect(readFileSync(join(root, ".stintwork/roadmap.md"), "utf8")).toBe(`${roadmap}Hand edit\n`);
  expect(git(root, "diff", "--name-only")).toBe(".stintwork/roadmap.md");
});

test("ignored creation files fail safely without leaving a folder or a partial roadmap edit", async () => {
  const { root, project } = fixture();
  writeFileSync(join(root, ".gitignore"), ".stintwork/local/\n.scratch/\n");
  git(root, "add", ".gitignore");
  git(root, "commit", "-qm", "Ignore scratch");
  const before = git(root, "rev-parse", "HEAD");
  expect((await action(project)).status).toBe(503);
  expect(existsSync(join(root, ".scratch/new-idea"))).toBe(false);
  expect(readFileSync(join(root, ".stintwork/roadmap.md"), "utf8")).toBe(roadmap);
  expect(git(root, "rev-parse", "HEAD")).toBe(before);
  expect(git(root, "status", "--porcelain")).toBe("");
});

test("JSON and same-origin boundaries refuse malformed and cross-origin actions", async () => {
  const { root, project } = fixture();
  for (const path of ["/api/work-items/preview", "/api/work-items"]) {
    const send = (headers: Record<string, string>, body: string) =>
      project.app.request(path, { method: "POST", headers, body });
    expect((await send({ "Content-Type": "text/plain" }, "{}")).status).toBe(400);
    expect((await send({ "Content-Type": "application/json" }, "{")).status).toBe(400);
    expect(
      (await send({ "Content-Type": "application/json", Origin: "https://other.invalid" }, "{}"))
        .status,
    ).toBe(403);
    expect(
      (await send({ "Content-Type": "application/json" }, '{"title":"Idea","workflow":"missing"}'))
        .status,
    ).toBe(400);
  }
  expect(git(root, "status", "--porcelain")).toBe("");
});

test("preview and create give a Git-only duplicate its code without writes", async () => {
  const { root, project } = fixture();
  const path = ".scratch/fix-login/workflow.yaml";
  mkdirSync(join(root, ".scratch/fix-login"), { recursive: true });
  writeFileSync(join(root, path), "workflow: bug\nstage: diagnose\n");
  git(root, "add", path);
  git(root, "commit", "-qm", "Track work item");
  git(root, "update-index", "--skip-worktree", path);
  rmSync(join(root, ".scratch/fix-login"), { recursive: true });
  const before = git(root, "rev-parse", "HEAD");
  for (const preview of [true, false]) {
    const refused = await action(
      project,
      { title: "修复登录", slug: "fix-login", workflow: "bug" },
      preview,
    );
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      reason: "Work item fix-login already exists in Git.",
      reasonMessage: { code: "creation.existsInGit", params: { slug: "fix-login" } },
    });
  }
  expect(git(root, "rev-parse", "HEAD")).toBe(before);
  expect(git(root, "status", "--porcelain")).toBe("");
});

test("automatic names are reselected if the previewed path is taken", async () => {
  const { root, project } = fixture();
  const input = { title: "修复登录", workflow: "bug" };
  expect(await (await action(project, input, true)).json()).toEqual({ slug: "xiu-fu-deng-lu" });
  expect((await action(project, input)).status).toBe(201);
  const created = await action(project, input);
  expect(created.status).toBe(201);
  expect(await created.json()).toMatchObject({ slug: "xiu-fu-deng-lu-2" });
  expect(existsSync(join(root, ".scratch/xiu-fu-deng-lu-2/workflow.yaml"))).toBe(true);
});

test("automatic suffixes shorten long names and skip taken paths while edited names remain exact", async () => {
  const { project } = fixture();
  const title = "a".repeat(48);
  expect((await action(project, { title, workflow: "bug" })).status).toBe(201);
  expect((await action(project, { title, workflow: "bug" })).status).toBe(201);
  const preview = await action(project, { title, workflow: "bug" }, true);
  expect(await preview.json()).toEqual({ slug: `${"a".repeat(46)}-3` });
  const conflict = await action(project, { title, slug: title, workflow: "bug" }, true);
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ reasonMessage: { code: "creation.exists" } });
});

test("retrying a suffixed creation with the same start ID returns the original item", async () => {
  const { root, project } = fixture();
  expect((await action(project, { title: "New Idea", workflow: "feature" })).status).toBe(201);
  const input = {
    title: "New Idea",
    workflow: "feature",
    start: { agent: "codex", startId: "suffixed-retry" },
  };
  const first = await action(project, input);
  expect(first.status).toBe(201);
  expect(await first.json()).toMatchObject({ slug: "new-idea-2" });
  const retry = await action(project, input);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toMatchObject({ slug: "new-idea-2" });
  const mismatch = await action(project, { ...input, start: { ...input.start, model: "model-b" } });
  expect(mismatch.status).toBe(409);
  expect(existsSync(join(root, ".scratch/new-idea-3"))).toBe(false);
});
