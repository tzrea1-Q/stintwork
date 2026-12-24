// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFakeAgentLauncher } from "@stintwork/agents/testing";
import type { ProjectSnapshot, TicketScope } from "@stintwork/core";
import { ensureWorktree } from "@stintwork/git";
import { expect, test } from "vitest";
import { createProjectServer } from "./index.js";

const members = [1, 2, 3, 4, 5, 6];
const path = (n: number) => `.scratch/first/issues/0${n}-ticket.md`;
const content = (n: number, status = "ready-for-agent") =>
  `# Ticket ${n}\nStatus: ${status}\nBlocked by: ${n === 7 ? "01" : "none"}\n`;

for (const stage of ["tickets", "implement"]) {
  test.each([
    { kind: "all" },
    { kind: "round", tickets: members },
    { kind: "ticket", ticket: 6 },
  ] as const)(
    `%s authorization from ${stage} stays within the preview`,
    async (scope) => {
      const root = await mkdtemp(join(tmpdir(), "ticket-authorization-"));
      const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
      let server: ReturnType<typeof createProjectServer> | undefined;
      try {
        git("init", "-q");
        git("config", "user.name", "Test");
        git("config", "user.email", "test@example.invalid");
        await mkdir(join(root, "web"));
        await writeFile(join(root, "web/index.html"), "Test");
        await mkdir(join(root, ".scratch/first/issues"), { recursive: true });
        await writeFile(join(root, ".scratch/first/spec.md"), "# First");
        await writeFile(
          join(root, ".scratch/first/workflow.yaml"),
          `workflow: feature\nstage: ${stage}\n`,
        );
        for (const n of [...members, 7])
          await writeFile(
            join(root, path(n)),
            content(n, n === 6 ? "deferred" : "ready-for-agent"),
          );
        git("add", ".");
        git("commit", "-qm", "fixture");
        const worktree = await ensureWorktree(root, "first");
        const sixth = join(worktree.path, path(6));
        await writeFile(sixth, content(6));
        const started: number[] = [];
        // End a previous attempt on 03 so its pause cannot override an explicit choice of 06.
        const endPrevious = stage === "implement" && scope.kind === "ticket";
        server = createProjectServer(root, join(root, "web"), {
          launchAgent: (...args) => {
            const ticket = [...members, 7].find((n) =>
              args[0].prompt.startsWith(`/implement ${path(n)}`),
            );
            const previous = endPrevious && ticket === 3;
            if (ticket && !previous) started.push(ticket);
            return createFakeAgentLauncher(
              ticket && !previous
                ? [{ type: "write", path: path(ticket), content: content(ticket, "resolved") }]
                : [],
              [
                {
                  type: "message",
                  text: "## Where I stopped\nDone\n## Unresolved\nNone\n## Suggested next\nContinue",
                },
              ],
            )(...args);
          },
        });
        const { app } = server;
        const post = (url: string, body: unknown) =>
          app.request(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          });
        const item = async () =>
          ((await (await app.request("/api/project")).json()) as ProjectSnapshot).workItems[0];
        const approve = stage === "tickets";
        const resume = "/api/work-items/first/sequence/resume";
        const close = "/api/work-items/first/close-stage";
        if (approve) {
          const start = await post("/api/stints", {
            workItem: "first",
            agent: "codex",
            conversational: true,
          });
          expect(start.status).toBe(201);
          await expect.poll(async () => (await item()).activeStint?.waiting).toBe(true);
        }
        if (endPrevious) {
          const start = await post("/api/stints", {
            workItem: "first",
            ticket: 3,
            agent: "codex",
            conversational: true,
          });
          expect(start.status).toBe(201);
          const { stint } = await start.json();
          await expect.poll(async () => (await item()).activeStint?.waiting).toBe(true);
          expect((await post(`/api/stints/${stint.id}/finish`, {})).status).toBe(202);
          await expect
            .poll(async () => (await item()).sequence)
            .toEqual({
              state: "paused",
              reason: "stint-ended",
              ticket: 3,
            });
        }
        const authorize = (scope: unknown) =>
          approve
            ? post(close, { scope, decisions: {}, previewHashes: {}, unresolvedConfirmed: false })
            : post(resume, { scope });
        if (scope.kind === "ticket") {
          expect((await authorize({ kind: "ticket", ticket: 7 })).status).toBe(400);
          await writeFile(sixth, content(6, "deferred"));
          expect((await authorize(scope)).status).toBe(400);
          if (!approve) {
            const manual = await post("/api/stints", {
              workItem: "first",
              ticket: 6,
              agent: "codex",
              conversational: true,
            });
            expect(manual.status).toBe(409);
            expect(await manual.json()).toMatchObject({
              reasonMessage: { code: "brief.ticketNotReady" },
            });
          }
          expect((await authorize({ kind: "round", tickets: members })).status).toBe(400);
          await writeFile(sixth, "# Missing status\nBlocked by: none\n");
          const unavailable = await authorize({ kind: "all" });
          expect(unavailable.status).toBe(409);
          if (approve)
            expect((await (await app.request(close)).json()).next.reason).toBe(
              "tracker-unavailable",
            );
          else expect(await unavailable.json()).toMatchObject({ reason: "tracker-unavailable" });
          expect(started).toEqual([]);
          await writeFile(sixth, content(6));
        }
        // The agent starts from the work item branch tip.
        git("-C", worktree.path, "commit", "-am", "Make ticket 06 ready");
        const result = await authorize(scope);
        expect(result.status, await result.clone().text()).toBe(approve ? 200 : 202);
        const expected: TicketScope = scope.kind === "round" ? { ...scope, round: 1 } : scope;
        await expect
          .poll(
            async () => {
              const current = await item();
              const failed = current.stints.filter(
                (s) => s.status !== "running" && s.status !== "finished",
              );
              if (failed.length)
                return failed.map(({ ticket, id, status, error, handoffError }) => ({
                  ticket,
                  id,
                  status,
                  error,
                  handoffError,
                }));
              return current.sequence?.state === "paused"
                ? current.sequence.reason
                : current.sequence?.state;
            },
            { timeout: 60_000 },
          )
          .toBe(
            scope.kind === "all" ? "done" : scope.kind === "round" ? "round-done" : "ticket-done",
          );
        expect((await item()).nextStart?.scope).toEqual(expected);
        expect(started).toEqual(
          scope.kind === "all" ? [...members, 7] : scope.kind === "round" ? members : [6],
        );
        expect(await readFile(join(root, path(6)), "utf8")).toBe(content(6, "deferred"));
        if (scope.kind === "round") {
          expect((await post(resume, {})).status).toBe(409);
          expect((await post(resume, { scope: { kind: "ticket", ticket: 7 } })).status).toBe(202);
          await expect
            .poll(async () => (await item()).sequence)
            .toMatchObject({ state: "paused", reason: "ticket-done", ticket: 7 });
          expect(started).toEqual([...members, 7]);
        }
      } finally {
        await server?.stop();
        await rm(root, { recursive: true, force: true });
        await rm(`${root}-worktrees`, { recursive: true, force: true });
      }
    },
    90_000,
  );
}
