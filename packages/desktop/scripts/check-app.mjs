// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const app = join(root, "packages/desktop/release/mac-arm64/Stintwork.app");
const resources = join(app, "Contents/Resources/runtime");
const electron = join(app, "Contents/MacOS/Stintwork");
const helper = join(
  app,
  "Contents/Frameworks/Stintwork Helper.app/Contents/MacOS/Stintwork Helper",
);
assert.match(execFileSync("file", [electron], { encoding: "utf8" }), /arm64/);
assert.equal(
  execFileSync(electron, ["-p", "process.versions.electron"], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
  }).trim(),
  "44.10.1",
);
assert.deepEqual(
  await readFile(join(resources, "THIRD_PARTY_NOTICES.md")),
  await readFile(join(root, "THIRD_PARTY_NOTICES.md")),
);
for (const path of [
  "web/index.html",
  "workflows/feature.yaml",
  "agent-profiles/download-sizes.json",
  "agent-profiles/codex",
  "agent-profiles/claude",
  "LICENSE",
])
  assert(existsSync(join(resources, path)), `Missing ${path}`);
async function inspect(path) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    assert.notEqual(entry.name, "node_modules", `Unexpected node_modules in ${path}`);
    if (entry.isDirectory()) await inspect(join(path, entry.name));
  }
}
await inspect(resources);
const temp = await mkdtemp(join(tmpdir(), "stintwork-desktop-check-"));
let child;
try {
  const project = join(temp, "project");
  const issue = join(project, ".scratch/example/issues/01-example.md");
  await mkdir(join(project, ".scratch/example/issues"), { recursive: true });
  await writeFile(join(project, ".scratch/example/spec.md"), "# Example\n");
  await writeFile(issue, "# 01 — Example\n\nStatus: ready-for-agent\nBlocked by: none\n");
  execFileSync("git", ["init", "-q", "--initial-branch=main", project]);
  execFileSync("git", [
    "-C",
    project,
    "-c",
    "user.name=Desktop check",
    "-c",
    "user.email=desktop@example.invalid",
    "commit",
    "--allow-empty",
    "-qm",
    "Fixture",
  ]);
  child = spawn(helper, [join(resources, "server.mjs"), project], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      HOME: temp,
      STINTWORK_AGENT_CACHE: join(temp, "cache"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  assert.equal(
    execFileSync("ps", ["-p", String(child.pid), "-o", "comm="], { encoding: "utf8" }).trim(),
    helper,
  );
  let output = "";
  child.stderr.on("data", (data) => {
    output += data;
  });
  const url = await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`Server startup timed out: ${output}`)),
      30000,
    );
    child.stdout.once("data", (data) => {
      clearTimeout(timeout);
      try {
        resolve(JSON.parse(data.toString().split("\n")[0]).url);
      } catch (error) {
        reject(error);
      }
    });
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`Server exited ${code}: ${output}`)));
  });
  assert.equal((await fetch(url)).status, 200);
  const board = await fetch(`${url}/api/project`);
  assert.equal(board.status, 200);
  assert.equal((await board.json()).name, "project");
  const socket = new WebSocket(`${url.replace("http", "ws")}/api/live`, { origin: url });
  await once(socket, "open");
  const changed = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("No ticket update received")), 10000);
    socket.on("message", (message) => {
      if (
        JSON.parse(message.toString()).workItems?.some((item) =>
          item.tickets?.some((ticket) => ticket.status === "resolved"),
        )
      ) {
        clearTimeout(timeout);
        resolve();
      }
    });
  });
  await writeFile(issue, "# 01 — Example\n\nStatus: resolved\nBlocked by: none\n");
  await changed;
  socket.close();
  assert(!existsSync(join(temp, "cache")), "Board startup prepared an adapter");
  child.kill("SIGTERM");
  const [code, signal] = await once(child, "exit");
  assert.equal(code, 0, `Server exit: ${code ?? signal}`);
  child = undefined;
  console.log(
    "App inspection passed: arm64, Electron, notices, resources, HTTP, WebSocket update and shutdown.",
  );
} finally {
  child?.kill("SIGKILL");
  await rm(temp, { recursive: true, force: true });
}
