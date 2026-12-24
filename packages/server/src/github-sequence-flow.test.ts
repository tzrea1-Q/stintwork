// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentRegistry, type AgentStintOptions } from "@stintwork/agents";
import { createFakeAgentLauncher, fakeAgentProfiles } from "@stintwork/agents/testing";
import { pendingStintQuestions } from "@stintwork/core";
import { expect, test } from "vitest";
import { fakeGh } from "../test/fake-gh.js";
import { createProjectServer } from "./index.js";

test("GitHub ticket sequence pauses on unavailable dependencies and resumes from fresh tracker state", async () => {
  const root = mkdtempSync(join(tmpdir(), "github-sequence-"));
  const oldPath = process.env.PATH;
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  let server: ReturnType<typeof createProjectServer> | undefined;
  // Hold 12's completion until the tracker becomes unavailable.
  let releaseSecond!: () => void;
  const holdSecond = new Promise<void>((resolve) => {
    releaseSecond = resolve;
  });
  try {
    git("init", "-q", "--initial-branch=main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.invalid");
    git("remote", "add", "origin", "https://github.com/Example/Project.git");
    const remote = `${root}-remote.git`;
    execFileSync("git", ["init", "--bare", "-q", remote]);
    git("remote", "set-url", "--push", "origin", remote);
    mkdirSync(join(root, "docs/agents"), { recursive: true });
    mkdirSync(join(root, ".stintwork/workflows"), { recursive: true });
    mkdirSync(join(root, "web"));
    writeFileSync(join(root, "web/index.html"), "Test");
    writeFileSync(join(root, ".gitignore"), ".stintwork/local/\nbin/\n");
    writeFileSync(join(root, ".stintwork/config"), "permissionLevel: ask\n");
    writeFileSync(join(root, "docs/agents/issue-tracker.md"), "# Issue tracker: GitHub\n");
    writeFileSync(
      join(root, ".stintwork/workflows/feature.yaml"),
      "id: feature\nname: Feature\ndefaultAgent: codex\nstages:\n  - { id: implement, name: Implement, column: implement, skill: /implement, gate: manual }\n  - { id: ship, name: Ship, column: ship, skill: null, gate: merge }\n",
    );
    git("add", ".");
    git("commit", "-qm", "fixture");
    const initialHead = git("rev-parse", "main");
    const gh = await fakeGh(join(root, "bin"));
    process.env.PATH = gh.path;
    const url = (n: number) => `https://github.com/Example/Project/issues/${n}`;
    const issue = (n: number) => ({
      node_id: `I_${n}`,
      number: n,
      title: `Issue ${n}`,
      body: n === 10 ? "Spec" : "Ticket",
      html_url: url(n),
      repository_url: "https://api.github.com/repos/Example/Project",
      state: "open",
      state_reason: null as string | null,
      labels: [],
      comments: 0,
      sub_issues_summary: { total: n === 10 ? 3 : 0 },
      issue_dependencies_summary: { total_blocked_by: n === 13 ? 1 : 0 },
    });
    const parent = issue(10);
    const children = [issue(11), issue(12), issue(13)];
    const connection = (nodes: unknown[]) => ({
      nodes,
      pageInfo: { hasNextPage: false, endCursor: null },
    });
    const page = {
      data: {
        repository: {
          id: "R_1",
          nameWithOwner: "Example/Project",
          issues: connection(
            [parent, ...children].map((entry) => ({
              id: entry.node_id,
              number: entry.number,
              title: entry.title,
              url: entry.html_url,
              parent: entry.number === 10 ? null : { id: "I_10" },
              labels: connection([]),
              subIssues: {
                ...connection(
                  entry.number === 10
                    ? children.map(() => ({
                        repository: { id: "R_1" },
                        subIssues: { totalCount: 0 },
                      }))
                    : [],
                ),
                totalCount: entry.number === 10 ? 3 : 0,
              },
            })),
          ),
        },
        rateLimit: { cost: 1, remaining: 4999, resetAt: "2099-01-01T00:00:00Z" },
      },
    };
    const path = (n: number) => `api repos/Example/Project/issues/${n}`;
    let mode: "fresh" | "stale" | "incomplete" | "incomplete-dependency" | "ambiguous" = "fresh";
    const replies = () => ({
      "auth status": {},
      "config get": { stdout: "101" },
      "api user": { stdout: { id: 101, login: "101" } },
      "api repos/Example/Project": {
        stdout: {
          node_id: "R_1",
          full_name: "Example/Project",
          html_url: "https://github.com/Example/Project",
        },
      },
      "api graphql": { stdout: page },
      [path(10)]: {
        stdout: mode === "incomplete" ? { ...parent, sub_issues_summary: { total: 4 } } : parent,
      },
      [`${path(10)}/sub_issues?per_page=100&page=1`]:
        mode === "stale"
          ? { code: 1, effect: "process.stderr.write('network is unreachable')" }
          : {
              stdout: children.map((child, index) =>
                mode === "ambiguous" && index === 2
                  ? {
                      ...child,
                      body: "Blocked by: perhaps later",
                      issue_dependencies_summary: { total_blocked_by: 0 },
                    }
                  : mode === "incomplete-dependency" && index === 2
                    ? { ...child, issue_dependencies_summary: { total_blocked_by: 2 } }
                    : child,
              ),
            },
      [`${path(10)}/comments?per_page=100&page=1`]: { stdout: [] },
      ...Object.fromEntries(
        children.flatMap((child, index) => [
          [
            path(child.number),
            {
              stdout:
                mode === "ambiguous" && index === 2
                  ? {
                      ...child,
                      body: "Blocked by: perhaps later",
                      issue_dependencies_summary: { total_blocked_by: 0 },
                    }
                  : mode === "incomplete-dependency" && index === 2
                    ? { ...child, issue_dependencies_summary: { total_blocked_by: 2 } }
                    : child,
            },
          ],
          [
            `${path(child.number)}/labels?per_page=100&page=1`,
            { stdout: [{ name: "ready-for-agent" }] },
          ],
          [`${path(child.number)}/comments?per_page=100&page=1`, { stdout: [] }],
          [
            `${path(child.number)}/dependencies/blocked_by?per_page=100&page=1`,
            {
              stdout: index < 2 || mode === "ambiguous" ? [] : [children[index - 1]],
            },
          ],
        ]),
      ),
    });
    await gh.script(replies());
    const launched: AgentStintOptions[] = [];
    const launch = (entry: AgentStintOptions) => {
      launched.push(entry);
      const agent = createFakeAgentLauncher(
        [{ type: "question", mode: "form", expected: { action: "decline" } }],
        [
          {
            type: "message",
            text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nContinue",
          },
        ],
        { settingsControls: true },
      )(entry);
      if (launched.length !== 2) return agent;
      return {
        ...agent,
        done: agent.done.then(async (result) => {
          await holdSecond;
          return result;
        }),
      };
    };
    const options = {
      handoffTimeoutMs: 30000,
      agentRegistry: createAgentRegistry([{ ...fakeAgentProfiles.codex, launch }]),
    };
    server = createProjectServer(root, join(root, "web"), options);
    let project = server;
    const get = async () => (await project.app.request("/api/project")).json();
    const post = (path: string, body: unknown = {}) =>
      project.app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const refresh = async (expected = 200) => {
      const response = await post("/api/github/items/10/refresh");
      expect(response.status).toBe(expected);
      return response.json();
    };
    const safe = async () => {
      const permissionLevel = (await get()).permissionLevel;
      expect(permissionLevel).toBe("ask");
      expect(launched.every((entry) => entry.permissionLevel === permissionLevel)).toBe(true);
      expect(git("rev-parse", "main")).toBe(initialHead);
      expect(git("for-each-ref", "--format=%(refname)", "refs/remotes")).toBe("");
      expect(
        execFileSync("git", ["--git-dir", remote, "for-each-ref", "--format=%(refname)"], {
          encoding: "utf8",
        }).trim(),
      ).toBe("");
      for (const { args } of await gh.calls()) {
        expect(["auth", "config", "api"]).toContain(args[0]);
        if (args[0] === "api" && args[1] === "graphql") {
          expect(args.find((arg) => arg.startsWith("query="))).toMatch(/^query=\s*query\b/);
        } else {
          expect(args).not.toContain("--method");
          expect(args).not.toContain("-X");
          expect(args).not.toContain("-f");
          expect(args).not.toContain("-F");
        }
      }
    };
    let snapshot = await get();
    expect(snapshot.workItems[0].stints).toHaveLength(0);
    await server.stop();
    server = createProjectServer(root, join(root, "web"), options);
    project = server;
    snapshot = await get();
    expect(snapshot.workItems[0].stints).toHaveLength(0);
    expect(snapshot.workItems[0].nextStart).toBeUndefined();
    expect(launched).toHaveLength(0);
    await safe();
    await refresh();
    const start = await post("/api/stints", {
      workItem: "github-10",
      ticket: 11,
      agent: "codex",
      conversational: true,
    });
    expect(start.status, await start.clone().text()).toBe(201);
    const first = (await start.json()).stint;
    await expect.poll(() => launched.length, { timeout: 10000 }).toBe(1);
    expect(launched[0].prompt).toContain(url(11));
    // Tickets 11 and 12 are independent, but GitHub Issues still has one writer.
    const question = async (id: string) =>
      pendingStintQuestions(
        (await (await project.app.request(`/api/stints/${id}`)).json()).stint,
      )[0];
    const answer = async (id: string) => {
      await expect.poll(() => question(id)).toBeDefined();
      const request = await question(id);
      expect(
        (await post(`/api/stints/${id}/questions/${request.requestId}`, { decline: true })).status,
      ).toBe(200);
    };
    await expect.poll(() => question(first.id)).toBeDefined();
    const concurrent = await post("/api/stints", {
      workItem: "github-10",
      ticket: 12,
      agent: "codex",
      conversational: true,
    });
    expect(concurrent.status).toBe(409);
    children[0].state = "closed";
    children[0].state_reason = "completed";
    await gh.script(replies());
    await refresh();
    await safe();
    expect(launched).toHaveLength(1);
    await answer(first.id);
    await expect.poll(() => launched.length, { timeout: 55000 }).toBe(2);
    expect(launched[1].prompt).toContain(url(12));
    const finishedFirst = (await (await project.app.request(`/api/stints/${first.id}`)).json())
      .stint;
    expect(finishedFirst).toMatchObject({
      status: "finished",
      checkpointCommit: expect.any(String),
    });
    expect(finishedFirst.events).toContainEqual(
      expect.objectContaining({ type: "other", kind: "sequence_unattended_finish" }),
    );
    expect(
      await (await project.app.request("/api/work-items/github-10/next-start")).json(),
    ).toMatchObject({ ticket: 12, cause: { stage: "implement", ticket: 11 } });
    children[1].state = "closed";
    children[1].state_reason = "completed";
    await gh.script(replies());
    await refresh();
    await safe();
    const second = (await get()).workItems[0].stints.find(
      (entry: { ticket: number }) => entry.ticket === 12,
    );
    await answer(second.id);
    await expect
      .poll(
        async () =>
          (await (await project.app.request(`/api/stints/${second.id}`)).json()).stint.events.some(
            (event: { type: string; state?: string }) =>
              event.type === "conversation_state" && event.state === "finishing",
          ),
        { timeout: 35000 },
      )
      .toBe(true);
    mode = "stale";
    await gh.script(replies());
    await refresh(503);
    releaseSecond();
    await expect
      .poll(async () => (await get()).workItems[0].sequence?.reason, { timeout: 30000 })
      .toBe("tracker-unavailable");
    expect(launched).toHaveLength(2);
    const selection = () =>
      readFileSync(join(root, `.stintwork/local/stints/${second.id}.jsonl`), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .find(
          (entry) => entry.type === "event" && entry.event.kind === "sequence_selection_evaluated",
        )?.event;
    await expect.poll(selection, { timeout: 30000 }).toMatchObject({
      type: "other",
      kind: "sequence_selection_evaluated",
      update: { selection: { kind: "tracker-unavailable" } },
    });
    const finishedSecond = (await (await project.app.request(`/api/stints/${second.id}`)).json())
      .stint;
    expect(finishedSecond.status).toBe("finished");
    await safe();
    for (const next of ["incomplete", "incomplete-dependency", "ambiguous"] as const) {
      mode = next;
      await gh.script(replies());
      const current = await refresh(next === "ambiguous" ? 200 : 503);
      expect(current.workItems[0].github.ticketsStale).toBe(true);
      if (next === "incomplete-dependency") expect(current.github.error).toContain("blocked_by");
      if (next === "ambiguous") {
        expect(current.github.items[0].detail.complete).toBe(false);
        expect(current.github.items[0].detail.warnings).toContain(
          "Issue #13: text blockers unknown.",
        );
      }
      const paused = await post("/api/work-items/github-10/sequence/resume");
      expect(paused.status).toBe(409);
      expect(await paused.json()).toMatchObject({ state: "paused", reason: "tracker-unavailable" });
      expect(launched).toHaveLength(2);
      await safe();
    }
    mode = "fresh";
    await gh.script(replies());
    await refresh();
    expect(launched).toHaveLength(2);
    await safe();
    const resumed = await post("/api/work-items/github-10/sequence/resume");
    expect(resumed.status, await resumed.clone().text()).toBe(202);
    await expect.poll(() => launched.length, { timeout: 15000 }).toBe(3);
    expect(launched[2].prompt).toContain(url(13));
    await safe();
  } finally {
    releaseSecond();
    await server?.stop();
    process.env.PATH = oldPath;
    rmSync(root, { recursive: true, force: true });
    rmSync(`${root}-worktrees`, { recursive: true, force: true });
    rmSync(`${root}-remote.git`, { recursive: true, force: true });
  }
}, 240000);
