// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentRegistry, type AgentStintOptions } from "@stintwork/agents";
import { createFakeAgentLauncher, fakeAgentProfiles } from "@stintwork/agents/testing";
import { expect, test } from "vitest";
import { createProjectServer } from "./index.js";

test.each([
  {
    workflow: "team",
    steps: [
      ["triage", "codex", "/triage", "build"],
      ["build", "claude", "/build", "check"],
    ],
    evidence: "check",
    reviewSkill: "/check",
    ship: "release",
  },
  {
    workflow: "bug",
    steps: [
      ["diagnose", "codex", "/diagnosing-bugs", "fix"],
      ["fix", "codex", "/tdd", "review"],
    ],
    evidence: "review",
    reviewSkill: "/code-review",
    ship: "ship",
  },
  {
    workflow: "quick",
    steps: [["do", "codex", "/implement", "review"]],
    evidence: "review",
    reviewSkill: "/code-review",
    ship: "ship",
  },
])(
  "$workflow YAML controls agents, skills and the no-skill release gate",
  async ({ workflow, steps, evidence, reviewSkill, ship }) => {
    const root = await mkdtemp(join(tmpdir(), "workflow-yaml-flow-"));
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
    let server: ReturnType<typeof createProjectServer> | undefined;
    try {
      git("init", "-q", "--initial-branch=main");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.invalid");
      await mkdir(join(root, ".stintwork/workflows"), { recursive: true });
      await mkdir(join(root, "web"));
      await writeFile(join(root, "web/index.html"), "Test");
      await writeFile(join(root, ".gitignore"), ".stintwork/local/\n");
      await writeFile(join(root, ".stintwork/config"), "permissionLevel: ask\n");
      await writeFile(
        join(root, ".stintwork/workflows/team.yaml"),
        `id: team
name: Team
defaultAgent: codex
stages:
  - { id: triage, name: Triage, column: clarify, skill: /triage, gate: manual, agent: codex }
  - { id: build, name: Build, column: implement, skill: /build, gate: manual, agent: claude }
  - { id: check, name: Check, column: review, skill: /check, gate: evidence, agent: codex }
  - { id: release, name: Release, column: ship, skill: null, gate: merge }
`,
      );
      git("add", ".");
      git("commit", "-qm", "fixture");
      const launched: AgentStintOptions[] = [];
      const launch = (options: AgentStintOptions) => {
        launched.push(options);
        return createFakeAgentLauncher(
          [],
          [
            {
              type: "message",
              text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nContinue",
            },
          ],
          {
            profile: options.agent === "claude" ? "claude" : "codex",
            settingsControls: true,
            ...(options.prompt.includes(reviewSkill)
              ? {
                  afterTurnRequests: [
                    [
                      {
                        type: "message" as const,
                        text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nContinue",
                      },
                    ],
                    [{ type: "message" as const, text: "No findings" }],
                  ],
                }
              : {}),
          },
        )(options);
      };
      server = createProjectServer(root, join(root, "web"), {
        agentRegistry: createAgentRegistry([
          { ...fakeAgentProfiles.codex, launch },
          { ...fakeAgentProfiles.claude, launch },
        ]),
      });
      const project = server;
      const post = (path: string, body: unknown) =>
        project.app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      const created = await post("/api/work-items", {
        title: "New Idea",
        workflow,
        start: { agent: "codex", startId: "team-start" },
      });
      expect(created.status, await created.clone().text()).toBe(201);
      const mainAfterCreation = git("rev-parse", "main");
      const endpoint = "/api/work-items/new-idea/close-stage";
      for (const [index, [stage, agent, skill, next]] of steps.entries()) {
        await expect.poll(() => launched.length, { timeout: 10000 }).toBe(index + 1);
        expect(launched[index]).toMatchObject({ agent, permissionLevel: "ask" });
        expect(launched[index].prompt).toContain(skill);
        await expect
          .poll(
            async () => {
              const item = (await (await project.app.request("/api/project")).json()).workItems[0];
              const id = item.stints.find((stint: { stage: string }) => stint.stage === stage)?.id;
              return id
                ? (await (await project.app.request(`/api/stints/${id}`)).json()).stint.waiting
                : false;
            },
            { timeout: 10000 },
          )
          .toBe(true);
        const preview = await (await project.app.request(endpoint)).json();
        expect(preview.stage).toBe(stage);
        expect(preview.next).toMatchObject({ stage: next, willStart: true });
        const closed = await post(endpoint, {
          decisions: {},
          previewHashes: {},
          unresolvedConfirmed: false,
        });
        expect(closed.status, await closed.clone().text()).toBe(200);
      }
      await expect.poll(() => launched.length, { timeout: 10000 }).toBe(steps.length + 1);
      expect(launched[steps.length]).toMatchObject({ agent: "codex", permissionLevel: "ask" });
      expect(launched[steps.length].prompt).toContain(reviewSkill);
      await expect
        .poll(
          async () => {
            const item = (await (await project.app.request("/api/project")).json()).workItems[0];
            return item.stints.find((stint: { stage: string }) => stint.stage === evidence)?.status;
          },
          { timeout: 10000 },
        )
        .toBe("finished");
      const review = await (await project.app.request(endpoint)).json();
      expect(review.next).toEqual({
        stage: ship,
        agent: null,
        willStart: false,
        reason: "no-skill",
      });
      const closed = await post(endpoint, {
        decisions: {},
        previewHashes: {},
        unresolvedConfirmed: false,
      });
      expect(closed.status, await closed.clone().text()).toBe(200);
      expect((await closed.json()).next).toEqual({
        state: "not-started",
        stage: ship,
        reason: "no-skill",
      });
      expect(launched).toHaveLength(steps.length + 1);
      expect(git("rev-parse", "main")).toBe(mainAfterCreation);
      expect(git("remote")).toBe("");
      expect(git("for-each-ref", "--format=%(refname)", "refs/remotes")).toBe("");
    } finally {
      await server?.stop();
      await rm(root, { recursive: true, force: true });
      await rm(`${root}-worktrees`, { recursive: true, force: true });
    }
  },
);

test.each([false, true])(
  "a custom implementation column sequences dependent tickets after approval: %s",
  async (approveFirst) => {
    const root = await mkdtemp(join(tmpdir(), "workflow-yaml-tickets-"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
    let server: ReturnType<typeof createProjectServer> | undefined;
    try {
      git("init", "-q", "--initial-branch=main");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.invalid");
      await mkdir(join(root, ".stintwork/workflows"), { recursive: true });
      await mkdir(join(root, ".scratch/first/issues"), { recursive: true });
      await mkdir(join(root, "web"));
      await writeFile(join(root, "web/index.html"), "Test");
      await writeFile(join(root, ".stintwork/config"), "permissionLevel: ask\n");
      await writeFile(
        join(root, ".stintwork/workflows/team.yaml"),
        `id: team\nname: Team\ndefaultAgent: codex\nstages:\n${approveFirst ? "  - { id: triage, name: Triage, column: clarify, skill: /triage, gate: manual }\n" : ""}  - { id: build, name: Build, column: implement, skill: /build, gate: manual }\n  - { id: release, name: Release, column: ship, skill: null, gate: merge }\n`,
      );
      await writeFile(
        join(root, ".scratch/first/workflow.yaml"),
        `workflow: team\nstage: ${approveFirst ? "triage" : "build"}\n`,
      );
      await writeFile(join(root, ".scratch/first/spec.md"), "# First\n");
      await writeFile(
        join(root, ".scratch/first/issues/01-first.md"),
        "# First\nStatus: ready-for-agent\nBlocked by: none\n",
      );
      await writeFile(
        join(root, ".scratch/first/issues/02-second.md"),
        "# Second\nStatus: ready-for-agent\nBlocked by: 01\n",
      );
      git("add", ".");
      git("commit", "-qm", "fixture");
      const mainBefore = String(git("rev-parse", "main")).trim();
      const launched: AgentStintOptions[] = [];
      const launch = (options: AgentStintOptions) => {
        launched.push(options);
        const work =
          launched.length === (approveFirst ? 2 : 1)
            ? [
                {
                  type: "write" as const,
                  path: ".scratch/first/issues/01-first.md",
                  content: "# First\nStatus: resolved\nBlocked by: none\n",
                },
              ]
            : [];
        return createFakeAgentLauncher(work, [
          {
            type: "message",
            text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nContinue",
          },
        ])(options);
      };
      server = createProjectServer(root, join(root, "web"), {
        agentRegistry: createAgentRegistry([{ ...fakeAgentProfiles.codex, launch }]),
      });
      const project = server;
      const started = await project.app.request("/api/stints", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          workItem: "first",
          ticket: approveFirst ? null : 1,
          agent: "codex",
          conversational: true,
        }),
      });
      expect(started.status, await started.clone().text()).toBe(201);
      if (approveFirst) {
        const { stint } = await started.json();
        await expect
          .poll(
            async () =>
              (await (await project.app.request(`/api/stints/${stint.id}`)).json()).stint.waiting,
            { timeout: 10000 },
          )
          .toBe(true);
        const preview = await (
          await project.app.request("/api/work-items/first/close-stage")
        ).json();
        expect(preview.next).toMatchObject({ stage: "build", ticket: 1, willStart: true });
        const closed = await project.app.request("/api/work-items/first/close-stage", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ decisions: {}, previewHashes: {}, unresolvedConfirmed: false }),
        });
        expect(closed.status, await closed.clone().text()).toBe(200);
      }
      await expect.poll(() => launched.length, { timeout: 15000 }).toBe(approveFirst ? 3 : 2);
      expect(launched.map((entry) => entry.permissionLevel)).toEqual(
        approveFirst ? ["ask", "ask", "ask"] : ["ask", "ask"],
      );
      expect(launched[approveFirst ? 1 : 0].prompt).toContain(
        "/build .scratch/first/issues/01-first.md",
      );
      expect(launched[approveFirst ? 2 : 1].prompt).toContain(
        "/build .scratch/first/issues/02-second.md",
      );
      const snapshot = await (await project.app.request("/api/project")).json();
      expect(
        snapshot.workItems[0].stints
          .map((stint: { ticket: number | null }) => stint.ticket)
          .filter((ticket: number | null) => ticket !== null)
          .sort(),
      ).toEqual([1, 2]);
      expect(String(git("rev-parse", "main")).trim()).toBe(mainBefore);
      expect(String(git("remote")).trim()).toBe("");
      expect(String(git("for-each-ref", "--format=%(refname)", "refs/remotes")).trim()).toBe("");
    } finally {
      await server?.stop();
      await rm(root, { recursive: true, force: true });
      await rm(`${root}-worktrees`, { recursive: true, force: true });
    }
  },
);
