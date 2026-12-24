// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cleanupProcesses } from "./processes.mjs";
import { once } from "node:events";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, stop } from "esbuild";
import { _electron as electron } from "playwright";

const desktop = fileURLToPath(new URL("../", import.meta.url));
const root = join(desktop, "../..");
const resources = join(desktop, "release/mac-arm64/Stintwork.app/Contents/Resources");
const temp = await realpath(await mkdtemp(join(tmpdir(), "stintwork-desktop-e2e-")));
const run = randomUUID();
process.env.STINTWORK_E2E_RUN = run;
process.env.HOME = temp;
const pidFile = join(temp, "server-pids");
const userData = join(temp, "user-data");
const cache = join(temp, "cache");
const projectA = join(temp, "project-a");
const projectB = join(temp, "project-b");
const invalid = join(temp, "not-git");
const executablePath = join(
  desktop,
  "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
);
let app;
const logs = [];
const processes = new Set();
function capture(child) {
  processes.add(child);
  const path = join(temp, `electron-${logs.length + 1}.log`);
  logs.push(path);
  for (const stream of [child.stdout, child.stderr]) {
    stream?.on("data", (data) => appendFileSync(path, data));
  }
}
const timeout = 30000;
async function waitFor(predicate, label) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out: ${label}`);
}
async function fixture(path, slug, title) {
  await mkdir(join(path, `.scratch/${slug}/issues`), { recursive: true });
  await writeFile(join(path, `.scratch/${slug}/spec.md`), `# ${title}\n`);
  await writeFile(
    join(path, `.scratch/${slug}/issues/01-first.md`),
    "# First ticket\n\nStatus: ready-for-agent\nBlocked by: none\n",
  );
  await writeFile(join(path, ".gitignore"), ".stintwork/local/\n");
  const git = (...args) =>
    execFileSync("git", ["-C", path, ...args], {
      env: {
        ...process.env,
        HOME: temp,
        STINTWORK_E2E_RUN: run,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
      },
    });
  git("init", "-q", "--initial-branch=main");
  git("config", "user.name", "Desktop test");
  git("config", "user.email", "desktop@example.invalid");
  git("add", ".");
  git(
    "-c",
    "user.name=Desktop test",
    "-c",
    "user.email=desktop@example.invalid",
    "commit",
    "-qm",
    "Fixture",
  );
}
function launchOptions(answers) {
  return {
    args: ["-r", join(desktop, "e2e/stub.cjs"), join(resources, "app.asar")],
    env: {
      ...process.env,
      PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
      HOME: temp,
      STINTWORK_E2E_RUN: run,
      STINTWORK_E2E_PIDS: pidFile,
      STINTWORK_E2E_PORT: "24317",
      STINTWORK_AGENT_CACHE: cache,
      STINTWORK_SKIP_AGENT_DETECTION: "1",
      STINTWORK_DESKTOP_SERVER: join(temp, "server.mjs"),
      STINTWORK_E2E_RUNTIME: join(resources, "runtime"),
      STINTWORK_E2E_USER_DATA: userData,
      STINTWORK_E2E_EXITS: join(temp, "exits.jsonl"),
      STINTWORK_E2E_CALLS: join(temp, "calls.json"),
      STINTWORK_E2E_ANSWERS: JSON.stringify(answers),
    },
  };
}
async function launch(answers, overrides = {}) {
  const options = launchOptions(answers);
  const instance = await electron.launch({
    executablePath,
    ...options,
    env: { ...options.env, ...overrides },
    timeout,
  });
  capture(instance.process());
  return instance;
}
async function menu() {
  await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().getMenuItemById("open-project").click(),
  );
}
async function state() {
  return app.evaluate(() => globalThis.desktopTest);
}
async function windowFor(title) {
  await waitFor(
    async () =>
      (await Promise.all(app.windows().map((w) => w.title()))).some((t) => t.startsWith(title)),
    `window ${title}`,
  );
  return (await Promise.all(app.windows().map(async (w) => [w, await w.title()]))).find(([, t]) =>
    t.startsWith(title),
  )[0];
}
async function close() {
  if (!app) return;
  const instance = app;
  app = undefined;
  const child = instance.process();
  let timer;
  try {
    await Promise.race([
      instance.close(),
      new Promise((resolve) => {
        timer = setTimeout(resolve, 45_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    await killElectron(child);
  }
}
async function killElectron(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  if (child.kill("SIGKILL")) console.log(`Killed Electron process ${child.pid}.`);
  await exited;
}
let cleanupPromise;
function cleanup() {
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    await close().catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
    try {
      stop();
      await Promise.all([...processes].map(killElectron));
      const pids = new Set(
        (await readFile(pidFile, "utf8").catch(() => "")).split(/\s+/).filter(Boolean).map(Number),
      );
      const remaining = await cleanupProcesses(pids, temp, run);
      if (remaining.length) {
        console.error("Processes still alive after 5 seconds:", remaining);
        process.exitCode = 1;
      }
    } catch (error) {
      console.error(error);
      process.exitCode = 1;
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  })();
  return cleanupPromise;
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    console.error(`Interrupted by ${signal}`);
    process.exitCode = 1;
    void cleanup().finally(() => process.exit(1));
  });
}
try {
  await Promise.all([
    mkdir(userData),
    mkdir(invalid),
    mkdir(cache),
    fixture(projectA, "first", "Project A work item"),
    fixture(projectB, "second", "Project B work item"),
  ]);
  const common = {
    bundle: true,
    platform: "node",
    format: "esm",
    conditions: ["development"],
    banner: {
      js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
    },
  };
  await build({
    ...common,
    entryPoints: [join(desktop, "e2e/server.ts")],
    outfile: join(temp, "server.mjs"),
  });
  await build({
    ...common,
    entryPoints: [join(root, "packages/agents/src/fake-agent.ts")],
    outfile: join(temp, "fake-agent.js"),
  });
  await cp(join(resources, "runtime/agent-profiles"), join(temp, "agent-profiles"), {
    recursive: true,
  });
  await writeFile(join(temp, "package.json"), '{"type":"module"}');
  app = await launch([invalid, projectA, projectB, "cancel", invalid, "cancel"]);
  const a = await windowFor("project-a");
  await a.getByText("Project A work item").first().waitFor({ timeout });
  assert.match(a.url(), /^http:\/\/127\.0\.0\.1:\d+\/$/);
  const originA = new URL(a.url()).origin;
  assert.deepEqual(await a.evaluate(() => [typeof globalThis.require, typeof globalThis.process]), [
    "undefined",
    "undefined",
  ]);
  assert.equal((await state()).chooser, 2);
  assert.match((await state()).messages[0], /Git/);
  assert.equal((await readdir(cache)).length, 0);
  await writeFile(
    join(projectA, ".scratch/first/issues/01-first.md"),
    "# First ticket\n\nStatus: resolved\nBlocked by: none\n",
  );
  await waitFor(async () => {
    const snapshot = await (await a.request.get(`${originA}/api/project`)).json();
    return snapshot.workItems
      .find((item) => item.slug === "first")
      ?.tickets.some((ticket) => ticket.number === 1 && ticket.resolved);
  }, "resolved ticket API");
  const stages = a.locator('[data-slot="card"]').filter({ hasText: "Where the work is" });
  await stages
    .getByText("Review", { exact: true })
    .locator("..")
    .getByRole("img", { name: "1", exact: true })
    .waitFor({ timeout });
  console.log("Passed ticket 02: chooser retry, secure board, empty cache, live ticket edit.");
  // Later scenarios start an implementation stint on this ticket.
  await writeFile(
    join(projectA, ".scratch/first/issues/01-first.md"),
    "# First ticket\n\nStatus: ready-for-agent\nBlocked by: none\n",
  );
  await a.getByText("0/1", { exact: true }).first().waitFor({ timeout });
  const response = await a.request.post(`${originA}/api/stints`, {
    data: { workItem: "first", ticket: 1, agent: "codex" },
    timeout,
  });
  assert.equal(response.status(), 201, await response.text());
  const { stint } = await response.json();
  const history = async () =>
    (await (await a.request.get(`${originA}/api/stints/${stint.id}`)).json()).stint;
  const running = a.locator('[data-slot="card"]').filter({ hasText: "Running now" });
  await running.waitFor({ timeout });
  await running.getByText("Codex · Implement").click({ timeout });
  await a.getByText("Before opening B").first().waitFor({ timeout });
  await menu();
  const b = await windowFor("project-b");
  await b.getByText("Project B work item").first().waitFor({ timeout });
  const originB = new URL(b.url()).origin;
  assert.notEqual(new URL(originA).port, new URL(originB).port);
  const boardA = JSON.stringify(await (await a.request.get(`${originA}/api/project`)).json());
  const boardB = JSON.stringify(await (await b.request.get(`${originB}/api/project`)).json());
  assert(boardA.includes("Project A work item") && !boardA.includes("Project B work item"));
  assert(boardB.includes("Project B work item") && !boardB.includes("Project A work item"));
  assert.equal(await b.getByText("Project A work item").count(), 0);
  await a.getByText("After opening B").first().waitFor({ timeout });
  assert.equal((await history()).id, stint.id);
  await waitFor(
    async () => existsSync(join(projectA, `.stintwork/local/stints/${stint.id}.jsonl`)),
    "local stint log",
  );
  console.log("Passed side by side: separate boards and ports, continued stint and local log.");
  const prefs = join(userData, "preferences.json");
  await waitFor(
    async () => JSON.parse(await readFile(prefs, "utf8")).lastProject === projectB,
    "remember B",
  );
  const saved = await readFile(prefs, "utf8");
  await menu();
  await waitFor(async () => (await state()).chooser === 4, "cancel");
  await menu();
  await waitFor(async () => (await state()).chooser === 6, "invalid then cancel");
  assert.equal(app.windows().length, 2);
  assert.equal(await readFile(prefs, "utf8"), saved);
  assert.equal((await state()).messages.length, 2);
  await close();
  app = await launch([]);
  await windowFor("project-b");
  assert.equal((await state()).chooser, 0);
  console.log("Passed relaunch and cancellation: B reopened and preferences unchanged.");
  // A hard crash must close its project server through the IPC disconnect.
  const beforeCrash = new Set((await readFile(pidFile, "utf8")).trim().split(/\s+/).map(Number));
  await close();
  app = await launch([]);
  await windowFor("project-b");
  const crashPids = (await readFile(pidFile, "utf8"))
    .trim()
    .split(/\s+/)
    .map(Number)
    .filter((pid) => !beforeCrash.has(pid));
  assert.equal(crashPids.length, 1);
  const crashed = app.process();
  app = undefined;
  await killElectron(crashed);
  await waitFor(async () => {
    const entries = (await readFile(join(temp, "exits.jsonl"), "utf8").catch(() => ""))
      .trim()
      .split("\n")
      .filter(Boolean)
      .map(JSON.parse);
    return entries.some((entry) => entry.pid === crashPids[0] && entry.code === 0);
  }, "server exits after Electron is killed");
  const missing = join(temp, "deleted");
  const missingPreferences = JSON.stringify({ lastProject: missing });
  await writeFile(prefs, missingPreferences);
  const { args, env } = launchOptions(["cancel"]);
  const child = spawn(executablePath, args, { env });
  capture(child);
  const exitCode = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Timed out waiting for cancelled launch to quit"));
    }, timeout);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
  assert.equal(exitCode, 0);
  assert.equal(JSON.parse(await readFile(join(temp, "calls.json"), "utf8")).chooser, 1);
  assert.equal(await readFile(prefs, "utf8"), missingPreferences);
  app = await launch([projectA]);
  await windowFor("project-a");
  assert.equal((await state()).chooser, 1);
  await waitFor(
    async () => JSON.parse(await readFile(prefs, "utf8")).lastProject === projectA,
    "remember replacement",
  );
  console.log("Passed missing project: cancel preserved preference and replacement saved A.");
  await close();
  {
    const projectA = join(temp, "reconnect-a");
    const projectB = join(temp, "reconnect-b");
    await Promise.all([
      fixture(projectA, "first", "Project A work item"),
      fixture(projectB, "second", "Project B work item"),
    ]);
    await writeFile(prefs, JSON.stringify({ lastProject: projectA }));
    app = await launch([projectB, projectA]);
    let reopened = await windowFor("reconnect-a");
    const origin = new URL(reopened.url()).origin;
    const started = await reopened.request.post(`${origin}/api/stints`, {
      data: { workItem: "first", ticket: 1, agent: "codex" },
      timeout,
    });
    assert.equal(started.status(), 201, await started.text());
    const active = (await started.json()).stint;
    const log = join(projectA, `.stintwork/local/stints/${active.id}.jsonl`);
    await reopened
      .locator('[data-slot="card"]')
      .filter({ hasText: "Running now" })
      .getByText("Codex · Implement")
      .click({ timeout });
    await reopened.getByText("Before opening B").first().waitFor({ timeout });
    await menu();
    await windowFor("reconnect-b");
    const children = () =>
      execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" })
        .split("\n")
        .filter(
          (line) =>
            line.trim().split(/\s+/)[1] === String(app.process().pid) &&
            line.includes("server.mjs"),
        );
    const assertServers = async () => {
      const processes = children();
      assert.equal(processes.length, 2);
      assert.equal(processes.filter((line) => line.endsWith(projectA)).length, 1);
      assert.equal(processes.filter((line) => line.endsWith(projectB)).length, 1);
    };
    await assertServers();
    const windowId = await app.evaluate(
      ({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().find((win) => win.getTitle().startsWith("reconnect-a")).id,
    );
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).close(), windowId);
    await waitFor(
      () =>
        app.evaluate(({ BrowserWindow }, id) => !BrowserWindow.fromId(id).isVisible(), windowId),
      "window hidden",
    );
    await reopened.evaluate(() => window.open("stintwork:show"));
    await waitFor(
      () => app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).isVisible(), windowId),
      "notification restores window",
    );
    await reopened.evaluate(() => navigator.setAppBadge(2));
    await waitFor(() => app.evaluate(({ app }) => app.dock.getBadge() === "2"), "Dock badge");
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).close(), windowId);
    await waitFor(
      () =>
        app.evaluate(({ BrowserWindow }, id) => !BrowserWindow.fromId(id).isVisible(), windowId),
      "window hidden again",
    );
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await menu();
    reopened = await windowFor("reconnect-a");
    assert.equal(new URL(reopened.url()).origin, origin);
    await waitFor(
      () => app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).isVisible(), windowId),
      "window restored",
    );
    await assertServers();
    // The hidden page was kept, so the conversation is still open.
    await reopened.getByText("After reopening A").first().waitFor({ timeout });
    let info = (await (await reopened.request.get(`${origin}/api/stints/${active.id}`)).json())
      .stint;
    assert.equal(info.id, active.id);
    assert.equal(info.status, "running");
    await app.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) win.close();
    });
    await waitFor(
      () =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().every((win) => !win.isVisible()),
        ),
      "all windows hidden",
    );
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await waitFor(
      () =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().every((win) => !win.isVisible()),
        ),
      "windows remain hidden",
    );
    await app.evaluate(({ app }) => app.emit("did-become-active"));
    await waitFor(
      () => app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).isVisible(), windowId),
      "active app restores window",
    );
    await app.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) win.close();
    });
    await waitFor(
      () =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().every((win) => !win.isVisible()),
        ),
      "all windows hidden before Dock activation",
    );
    await app.evaluate(({ app }) => app.emit("activate"));
    await waitFor(
      () => app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).isVisible(), windowId),
      "window restored",
    );
    reopened = await windowFor("reconnect-a");
    assert.equal(new URL(reopened.url()).origin, origin);
    await assertServers();
    // The hidden page was kept, so the conversation is still open.
    await reopened.getByText("After Dock activation").first().waitFor({ timeout });
    info = (await (await reopened.request.get(`${origin}/api/stints/${active.id}`)).json()).stint;
    assert.equal(info.id, active.id);
    assert.equal(info.status, "running");
    // B remains open as a server even though its window is closed.
    const pids = children().map((line) => Number(line.trim().split(/\s+/)[0]));
    const exitFile = join(temp, "exits.jsonl");
    let logAtExit;
    app.process().once("exit", () => {
      logAtExit = readFileSync(log, "utf8");
    });
    await close();
    const exits = (await readFile(exitFile, "utf8")).trim().split("\n").map(JSON.parse);
    assert.deepEqual(
      exits
        .filter((entry) => pids.includes(entry.pid))
        .map((entry) => entry.code)
        .sort(),
      [0, 0],
    );
    assert.equal(typeof logAtExit, "string");
    const entries = logAtExit.trim().split("\n").map(JSON.parse);
    const ended = entries.find((entry) => entry.type === "ended");
    assert.equal(ended?.status, "interrupted");
    assert.match(ended.checkpointCommit, /^[a-f0-9]{40,64}$/);
    const worktree = entries.find((entry) => entry.type === "started").stint.worktree;
    execFileSync("git", [
      "-C",
      worktree.path,
      "cat-file",
      "-e",
      `${ended.checkpointCommit}^{commit}`,
    ]);
    execFileSync("git", [
      "-C",
      worktree.path,
      "merge-base",
      "--is-ancestor",
      ended.checkpointCommit,
      worktree.branch,
    ]);
    const stintFiles = (await readdir(join(projectA, ".stintwork/local/stints")))
      .filter((name) => name.endsWith(".jsonl"))
      .sort();
    app = await launch([]);
    reopened = await windowFor("reconnect-a");
    assert.equal((await state()).chooser, 0);
    const newOrigin = new URL(reopened.url()).origin;
    const recovered = (
      await (await reopened.request.get(`${newOrigin}/api/stints/${active.id}`)).json()
    ).stint;
    assert.equal(recovered.id, active.id);
    assert.equal(recovered.status, "interrupted");
    assert.equal(recovered.checkpointCommit, ended.checkpointCommit);
    assert.deepEqual(
      (await readdir(join(projectA, ".stintwork/local/stints")))
        .filter((name) => name.endsWith(".jsonl"))
        .sort(),
      stintFiles,
    );
    assert.deepEqual(stintFiles, [`${active.id}.jsonl`]);
    console.log(
      "Passed close/reopen, Dock activation, graceful shutdown and checkpoint persistence.",
    );
  }
  const bin = join(temp, "fixture-bin");
  const npmLog = join(temp, "npm-invocations.json");
  const npmEntry = join(bin, "node_modules/npm/bin/npm-cli.js");
  const shellPath = join(temp, "login-shell");
  await mkdir(join(bin, "node_modules/npm/bin"), { recursive: true });
  await writeFile(join(bin, "npm"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  await writeFile(
    npmEntry,
    `require("node:fs").writeFileSync(${JSON.stringify(npmLog)}, JSON.stringify(process.argv.slice(2))); process.exit(1);`,
  );
  // The fixture shell receives -ilc and a command; set its PATH as a real profile would.
  await writeFile(
    shellPath,
    `#!/bin/sh\nPATH=${bin}:/usr/bin:/bin:/usr/sbin:/sbin\nexport PATH\neval "$2"\n`,
    { mode: 0o755 },
  );
  const realEnv = {
    SHELL: shellPath,
    npm_execpath: "",
    STINTWORK_SKIP_AGENT_DETECTION: "",
    STINTWORK_E2E_REAL_AGENTS: "1",
  };
  async function prepareFromBoard(page) {
    return page.evaluate(async () => {
      const response = await fetch("/api/stints", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        body: JSON.stringify({ workItem: "first", ticket: 1, agent: "codex" }),
      });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      const events = [];
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return events;
        pending += decoder.decode(value, { stream: true });
        const lines = pending.split("\n");
        pending = lines.pop();
        for (const line of lines.filter(Boolean)) {
          const event = JSON.parse(line);
          events.push(event);
          if (event.type === "preparation" && event.progress?.phase === "confirm")
            await fetch(`/api/stints/${event.stintId}/confirm-agent`, { method: "POST" });
        }
      }
    });
  }
  await writeFile(prefs, JSON.stringify({ lastProject: projectA }));
  app = await launch([], realEnv);
  const finder = await windowFor("project-a");
  await finder.getByText("Project A work item").first().waitFor({ timeout });
  await finder.request.get(`${new URL(finder.url()).origin}/api/agents?refresh=true`);
  assert.equal(existsSync(npmLog), false);
  const failedInstall = await prepareFromBoard(finder);
  assert(failedInstall.some((event) => event.progress?.phase === "installing"));
  const npmArgs = JSON.parse(await readFile(npmLog, "utf8"));
  assert.equal(npmArgs[0], "ci");
  assert(npmArgs.includes("--ignore-scripts") && npmArgs.includes("--package-lock=true"));
  await close();
  await writeFile(
    shellPath,
    `#!/bin/sh\nPATH=/usr/bin:/bin:/usr/sbin:/sbin\nexport PATH\neval "$2"\n`,
    { mode: 0o755 },
  );
  await writeFile(prefs, JSON.stringify({ lastProject: projectA }));
  app = await launch([], realEnv);
  const missingNpm = await windowFor("project-a");
  const failure = await prepareFromBoard(missingNpm);
  assert(JSON.stringify(failure).includes("agent.npmMissing"));
  assert(JSON.stringify(failure).includes("Install Node.js with npm"));
  await missingNpm.getByText("Project A work item").first().waitFor({ timeout });
  assert.equal(
    (await missingNpm.request.get(`${new URL(missingNpm.url()).origin}/api/project`)).status(),
    200,
  );
  console.log(
    "Passed Finder PATH: read-only board, frozen npm invocation and missing-npm recovery.",
  );
} catch (error) {
  await close().catch(() => {});
  for (const path of logs) {
    const output = await readFile(path, "utf8").catch(() => "");
    console.error(`Electron log ${path} (tail):\n${output.slice(-12000)}`);
  }
  console.error(error);
  process.exitCode = 1;
} finally {
  await cleanup();
}
if (process.exitCode) process.exit(1);
process.exit(0);
