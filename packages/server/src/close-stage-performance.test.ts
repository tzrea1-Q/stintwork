// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createFakeAgentLauncher } from "@stintwork/agents/testing";
import { expect, test } from "vitest";
import { createProjectServer } from "./index.js";
import { snapshotMetrics } from "./snapshot-metrics.js";

async function measure(
  items: number,
  worktrees: number,
  logs: number,
  events: number,
  count = 2,
  rejectLast = false,
) {
  const root = await mkdtemp(join(tmpdir(), "close-perf-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const write = async (path: string, text: string) => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  };
  let server: ReturnType<typeof createProjectServer> | undefined;
  try {
    git("init", "-q");
    git("config", "user.name", "Developer");
    git("config", "user.email", "developer@example.invalid");
    await write("web/index.html", "<title>Test</title>");
    await write("GLOSSARY.md", "Original\n");
    await write("AGENTS.md", "Original\n");
    await write("docs/adr/0001-example.md", "Original\n");
    const paths = ["GLOSSARY.md", "AGENTS.md", "docs/adr/0001-example.md"].slice(0, count);
    for (let i = 0; i < items; i++) {
      const slug = i === 0 ? "first" : `item-${i}`;
      await write(`.scratch/${slug}/workflow.yaml`, "workflow: feature\nstage: clarify\n");
      await write(`.scratch/${slug}/spec.md`, `# ${slug}\n\nA realistic specification.\n`);
      await write(
        `.scratch/${slug}/issues/01-ticket.md`,
        "# 01 — Ticket\n\nStatus: ready-for-agent\nBlocked by: none\n",
      );
    }
    git("add", ".");
    git("commit", "-qm", "fixture");
    const base = git("rev-parse", "HEAD");
    for (let i = 1; i <= worktrees; i++)
      git("worktree", "add", "-qb", `stintwork/item-${i}`, join(root, `worktree-${i}`));
    for (let i = 0; i < logs; i++) {
      const id = `historical-${i}`;
      const started = {
        type: "started",
        at: "2026-12-01T00:00:00Z",
        stint: {
          id,
          workItem: `item-${1 + (i % (items - 1))}`,
          stage: "spec",
          ticket: null,
          agent: "codex",
          worktree: { path: root, branch: "main" },
          baseCommit: base,
          brief: {
            skill: null,
            pointers: [],
            lastHandoff: null,
            changedPaths: [],
            prompt: "Brief",
          },
        },
      };
      const history = Array.from({ length: events }, (_, n) => ({
        type: "event",
        at: "2026-12-01T00:00:01Z",
        event: {
          type: "developer_message",
          id: `message-${n}`,
          text: "A realistic conversation message with implementation context and details.",
        },
      }));
      await write(
        `.stintwork/local/stints/${id}.jsonl`,
        `${[started, ...history, { type: "ended", at: "2026-12-01T00:01:00Z", status: "finished" }]
          .map((entry) => JSON.stringify(entry))
          .join("\n")}\n`,
      );
    }
    const fake = createFakeAgentLauncher(
      paths.map((path) => ({ type: "write" as const, path, content: "Proposed\n" })),
      [
        {
          type: "message",
          text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nReview",
        },
      ],
    );
    const next = createFakeAgentLauncher([]);
    let launches = 0;
    server = createProjectServer(root, join(root, "web"), {
      launchAgent: (options) => (launches++ ? next(options) : fake(options)),
      handoffTimeoutMs: 5000,
    });
    const app = server.app;
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const start = await post("/api/stints", {
      workItem: "first",
      ticket: null,
      agent: "codex",
      conversational: true,
    });
    expect(start.status).toBe(201);
    const { stint } = await start.json();
    await expect
      .poll(
        async () => (await (await app.request(`/api/stints/${stint.id}`)).json()).stint.waiting,
        { timeout: 30000 },
      )
      .toBe(true);
    const preview = await (await app.request("/api/work-items/first/close-stage")).json();
    expect(preview.proposals).toHaveLength(count);
    snapshotMetrics.rebuilds = 0;
    snapshotMetrics.milliseconds = 0;
    snapshotMetrics.maxMilliseconds = 0;
    snapshotMetrics.enabled = true;
    let lastTick = performance.now();
    let maxTickGap = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      maxTickGap = Math.max(maxTickGap, now - lastTick);
      lastTick = now;
    }, 10);
    const startTime = performance.now();
    let response: Response;
    let wall: number;
    try {
      response = await post("/api/work-items/first/close-stage", {
        decisions: Object.fromEntries(
          paths.map((path, i) => [
            path,
            rejectLast && i === paths.length - 1 ? "reject" : "accept",
          ]),
        ),
        previewHashes: Object.fromEntries(
          preview.proposals.map((p: { path: string; hash: string }) => [p.path, p.hash]),
        ),
        unresolvedConfirmed: false,
      });
      wall = performance.now() - startTime;
      snapshotMetrics.enabled = false;
      await new Promise((resolve) => setTimeout(resolve, 10));
    } finally {
      clearInterval(timer);
    }
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      stage: "spec",
      next: { state: "starting", stage: "spec" },
    });
    const commits = execFileSync(
      "git",
      ["log", "--format=%H", "--grep=^Record memory-proposal", `${stint.baseCommit}..HEAD`],
      { cwd: stint.worktree.path, encoding: "utf8" },
    )
      .trim()
      .split("\n");
    expect(commits).toHaveLength(1);
    const message = execFileSync("git", ["show", "-s", "--format=%B", commits[0]], {
      cwd: stint.worktree.path,
      encoding: "utf8",
    });
    expect(message.match(/Record memory-proposal /g)).toHaveLength(count);
    for (const [index, path] of paths.entries()) {
      const status = rejectLast && index === paths.length - 1 ? "rejected" : "accepted";
      expect(message).toContain(
        `Record memory-proposal memory-proposal:${JSON.stringify([stint.id, path])} as ${status} for first`,
      );
      expect(await readFile(join(stint.worktree.path, path), "utf8")).toBe(
        rejectLast && index === paths.length - 1 ? "Original\n" : "Proposed\n",
      );
    }
    const result = {
      wall,
      rebuilds: snapshotMetrics.rebuilds,
      milliseconds: snapshotMetrics.milliseconds,
      maxSnapshot: snapshotMetrics.maxMilliseconds,
      maxTickGap,
    };
    console.log("close-stage performance:", JSON.stringify(result));
    return result;
  } finally {
    snapshotMetrics.enabled = false;
    await server?.stop();
    await rm(root, { recursive: true, force: true });
  }
}

test("snapshot rebuilds remain bounded as memory proposals increase", async () => {
  const one = await measure(3, 1, 2, 5, 1);
  const three = await measure(3, 1, 2, 5, 3, true);
  expect(three.rebuilds).toBe(one.rebuilds);
  // The fixed approval and next-start flow currently needs 13 rebuilds; allow two for lifecycle variation.
  expect(three.rebuilds).toBeLessThanOrEqual(15);
}, 60000);

test.skipIf(process.env.STINTWORK_PERF !== "1")(
  "measures a walkthrough-scale stage approval",
  async () => {
    const result = await measure(30, 10, 35, 1000);
    expect(result.maxTickGap).toBeLessThan(250);
  },
  300000,
);
