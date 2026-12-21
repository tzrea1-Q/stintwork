// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const parent = await mkdtemp(join(tmpdir(), "stintwork-conflict-flow-"));
const root = join(parent, "project");
process.env.STINTWORK_SKIP_AGENT_DETECTION = "1";
process.env.STINTWORK_AGENT_CACHE = join(parent, "cache", "agents");
let project: { stop(): Promise<void> } | undefined;
let stopping: Promise<void> | undefined;
function stop() {
  stopping ??= (async () => {
    try {
      await project?.stop();
    } finally {
      await rm(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  })();
  return stopping;
}
process.once("SIGTERM", () => void stop());
process.once("SIGINT", () => void stop());
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  }).trim();
const write = async (base: string, path: string, value: string) => {
  await mkdir(dirname(join(base, path)), { recursive: true });
  await writeFile(join(base, path), value);
};
try {
  const { createProjectServer } = await import("../../../server/src/index.js");
  const { createAgentRegistry } = await import("../../../agents/src/index.js");
  const { createFakeAgentLauncher, fakeAgentProfiles } = await import(
    "../../../agents/src/testing.js"
  );
  const { createCheckpoint, ensureWorktree } = await import("@stintwork/git");
  git(parent, "init", "-q", "--initial-branch=main", root);
  git(root, "config", "user.name", "Browser fixture");
  git(root, "config", "user.email", "e2e@example.invalid");
  for (const [path, text] of Object.entries({
    "AGENTS.md": "Conventions\n",
    "GLOSSARY.md": "Glossary\n",
    ".gitignore": ".stintwork/local/\n",
    ".stintwork/config": "checks:\n  - name: Test\n    command: node check.cjs\n",
    "check.cjs": "console.log('passed')\n",
    ".scratch/first/spec.md": "# First\nResolve both sides.",
    ".scratch/first/issues/01-first.md": "# Ticket\nStatus: resolved\nBlocked by: none\n",
    ".scratch/first/workflow.yaml": "workflow: feature\nstage: ship\n",
    "one.txt": "base one\n",
    "two.txt": "base two\n",
  }))
    await write(root, path, text);
  git(root, "add", ".");
  git(root, "commit", "-qm", "base");
  const worktree = await ensureWorktree(root, "first");
  await write(worktree.path, "one.txt", "work one\n");
  await write(worktree.path, "two.txt", "work two\n");
  git(worktree.path, "add", "one.txt", "two.txt");
  git(worktree.path, "commit", "-qm", "work");
  const workCommit = git(worktree.path, "rev-parse", "HEAD");
  await write(
    worktree.path,
    ".scratch/first/workflow.yaml",
    `workflow: feature\nstage: ship\nstages:\n  implement:\n    approved: {by: Developer, at: '2020-01-01T00:00:00Z', commit: ${workCommit}}\n`,
  );
  await createCheckpoint(worktree.path, {
    id: "fixture",
    workItem: "first",
    ticket: null,
    status: "finished",
  });
  await write(root, "one.txt", "main one\n");
  await write(root, "two.txt", "main two\n");
  git(root, "add", "one.txt", "two.txt");
  git(root, "commit", "-qm", "main");
  const main = git(root, "rev-parse", "HEAD");
  const handoff = "## Where I stopped\nFinished.\n## Unresolved\nNone\n## Suggested next\nReview.";
  const first = createFakeAgentLauncher(
    [{ type: "write", path: "one.txt", content: "work one + main one\n" }],
    [],
    { afterTurnRequests: [[{ type: "message", text: handoff }]] },
  );
  const second = createFakeAgentLauncher(
    [
      { type: "expect-prompt", includes: "two.txt" },
      { type: "write", path: "two.txt", content: "work two + main two\n" },
    ],
    [],
    { afterTurnRequests: [[{ type: "message", text: handoff }]] },
  );
  const review = createFakeAgentLauncher([], [], {
    afterTurnRequests: [
      [{ type: "message", text: handoff }],
      [{ type: "message", text: "No findings" }],
    ],
  });
  let launches = 0;
  const serverProject = createProjectServer(root, undefined, {
    agentRegistry: createAgentRegistry([
      { ...fakeAgentProfiles.codex, launch: createFakeAgentLauncher([]) },
    ]),
    launchAgent: (options) =>
      ++launches === 1 ? first(options) : launches === 2 ? second(options) : review(options),
    handoffTimeoutMs: 3000,
    modelCatalogPath: join(parent, "model-catalog.json"),
    sourceConfirmationDirectory: join(parent, "confirmations"),
  });
  project = serverProject;
  const server = await serverProject.start();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected local server port");
  process.stdout.write(
    `${JSON.stringify({ url: `http://127.0.0.1:${address.port}`, root, worktree: worktree.path, main })}\n`,
  );
} catch (error) {
  console.error(error);
  await stop();
  process.exitCode = 1;
}
