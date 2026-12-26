// SPDX-License-Identifier: Apache-2.0

import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProjectSnapshot } from "@stintwork/core";
import {
  type CheckExecution,
  type CheckLiveMessage,
  type CheckStatus,
  CoreTextError,
  coreText,
  coreTextWire,
  defaultCheckCommands,
  errorText,
  isCheckExecution,
  isOwnRecordPath,
  latestCheckResults,
  readProjectConfig,
  type WorkItemChecks,
} from "@stintwork/core";

import type { Hono } from "hono";
import { resolveProjectSnapshot } from "./project-snapshot.js";
import { createNodeRepoFiles } from "./repo-files.js";
import { readEvidenceChangedPaths, sameWork } from "./review-evidence.js";
import { ensureLocalIgnore } from "./stint-repo-writes.js";
import type { ProjectFilesReader } from "./work-item-files.js";

const excerptLimit = 8192;
function git(worktree: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd: worktree,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
function readRegular(root: string, path: string) {
  let absolute = root;
  for (const [index, part] of path.split("/").entries()) {
    absolute = join(absolute, part);
    const stat = lstatSync(absolute, { throwIfNoEntry: false });
    if (!stat) return undefined;
    if (
      stat.isSymbolicLink() ||
      (index < path.split("/").length - 1 ? !stat.isDirectory() : !stat.isFile())
    )
      throw new Error(`${path} must be a regular file in real directories.`);
  }
  return readFileSync(absolute, "utf8");
}
function commands(root: string) {
  const config = readProjectConfig(readRegular(root, ".stintwork/config"));
  if (config.checks !== undefined) return config.checks;
  const text = readRegular(root, "package.json");
  const declared = text === undefined ? undefined : JSON.parse(text)?.packageManager;
  const manager =
    typeof declared === "string" && /^(pnpm|npm|yarn)@/.test(declared)
      ? declared.split("@")[0]
      : readRegular(root, "pnpm-lock.yaml") !== undefined
        ? "pnpm"
        : readRegular(root, "yarn.lock") !== undefined
          ? "yarn"
          : "npm";
  return defaultCheckCommands(text, manager);
}
function prepareLog(root: string, id: string) {
  ensureLocalIgnore(root);
  let directory = root;
  for (const part of [".stintwork", "local", "checks"]) {
    directory = join(directory, part);
    const stat = lstatSync(directory, { throwIfNoEntry: false });
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink()))
      throw new CoreTextError({ code: "checks.logDirectories" });
    if (!stat) mkdirSync(directory);
  }
  return join(directory, `${id}.jsonl`);
}

export function createChecks(
  root: string,
  broadcast: (message: CheckLiveMessage) => void,
  refresh: () => void,
  refreshPath?: () => Promise<string | undefined>,
) {
  const files = createNodeRepoFiles(root);
  const active = new Map<
    string,
    { execution: CheckExecution; cancel: () => void; completion: Promise<void> }
  >();
  let closing = false;
  let knownPath = process.env.PATH;

  function history() {
    // ponytail: scan local logs per read; index them if long histories make refreshes slow.
    const executions: CheckExecution[] = [];
    for (const path of files
      .list(".stintwork/local/checks/")
      .filter((path) => path.endsWith(".jsonl"))) {
      let latest: CheckExecution | undefined;
      for (const line of (files.read(path) ?? "").split("\n").filter(Boolean)) {
        const entry: unknown = JSON.parse(line);
        if (isCheckExecution(entry)) latest = entry;
      }
      if (latest) {
        // Older logs carry the execution identity only on the enclosing record.
        for (const result of latest.results) result.executionId = latest.id;
        executions.push(latest);
      }
    }
    return executions.sort((first, second) => first.startedAt.localeCompare(second.startedAt));
  }
  function evidence(slug: string, item?: ProjectSnapshot["workItems"][number], all = history()) {
    const executions = all.filter((execution) => execution.workItem === slug);
    const current = active.get(slug)?.execution;
    if (current) {
      const index = executions.findIndex(({ id }) => id === current.id);
      if (index >= 0) executions[index] = current;
      else executions.push(current);
    }
    const latest = {
      checks: latestCheckResults(executions),
      checkExecution: current ?? null,
      latestCheckExecution: current ?? executions.at(-1) ?? null,
    };
    if (!item) return latest;
    const fixes = new Map(
      item.stints
        .filter((stint) => stint.kind === "fix")
        .map((stint) => [stint.id, stint.checkpointCommit]),
    );
    const intent = item.nextStart;
    const reviewChecks = executions.flatMap((entry) => {
      // Before checks recorded the fix, only the matching re-review intent can identify it.
      const fixStintId =
        entry.fixStintId ??
        (entry.id === intent?.startId && entry.commit === intent.cause.commit
          ? intent.cause.reReview?.fixStintId
          : undefined);
      const movedFrom =
        entry.id === intent?.startId && entry.commit === intent.cause.commit
          ? intent.cause.reReview?.movedFrom
          : item.stints.find(
              (stint) =>
                stint.cause?.commit === entry.commit &&
                stint.cause.reReview?.fixStintId === fixStintId,
            )?.cause?.reReview?.movedFrom;
      return entry.endedAt &&
        fixStintId &&
        (fixes.get(fixStintId) === entry.commit ||
          (movedFrom !== undefined && fixes.get(fixStintId) === movedFrom))
        ? [{ ...entry, fixStintId }]
        : [];
    });
    return { ...latest, reviewChecks };
  }
  function output(slug: string, name: string, commit: string, id?: string, attempt?: string) {
    const matches = history().filter(
      (entry) =>
        (id === undefined || entry.id === id) &&
        entry.workItem === slug &&
        entry.commit === commit &&
        entry.results.some((result) => result.name === name),
    );
    // A legacy request without an execution ID is safe only for a unique match.
    if (matches.length !== 1) return undefined;
    const execution = matches[0];
    const log = readRegular(root, `.stintwork/local/checks/${execution.id}.jsonl`);
    if (log === undefined) return undefined;
    const chunks: string[] = [];
    for (const line of log.split("\n").filter(Boolean)) {
      const entry: unknown = JSON.parse(line);
      if (isCheckExecution(entry)) {
        if (entry.id !== execution.id || entry.workItem !== slug || entry.commit !== commit)
          return undefined;
        // Resuming a cancelled check reuses its execution file.
        if (entry.results.some((result) => result.name === name && result.status === "pending"))
          chunks.length = 0;
      } else if (
        entry &&
        typeof entry === "object" &&
        "type" in entry &&
        entry.type === "output" &&
        "name" in entry &&
        entry.name === name &&
        "text" in entry &&
        typeof entry.text === "string"
      )
        if (
          attempt === undefined ||
          (attempt === "retry"
            ? "attempt" in entry && entry.attempt === "retry"
            : !("attempt" in entry) || entry.attempt !== "retry")
        )
          chunks.push(entry.text);
    }
    return chunks.join("");
  }
  function recover() {
    for (const execution of history()) {
      if (execution.endedAt !== null || active.has(execution.workItem)) continue;
      execution.endedAt = new Date().toISOString();
      for (const result of execution.results)
        if (["pending", "running"].includes(result.status)) {
          result.status = "cancelled";
          if (result.retry?.status === "running") result.retry.status = "cancelled";
          result.outputExcerpt =
            `${result.outputExcerpt}\nChecks interrupted by a project server restart.`.slice(
              -excerptLimit,
            );
        }
      appendFileSync(prepareLog(root, execution.id), `${JSON.stringify(execution)}\n`);
    }
  }
  function start(
    slug: string,
    worktree: string,
    resume?: { id: string; commit: string; fixStintId?: string },
    github?: { repository: string; number: number },
  ): CheckExecution {
    if (closing) throw new CoreTextError({ code: "server.stopping" });
    if (active.has(slug)) throw new CoreTextError({ code: "checks.alreadyActive" });
    if (git(worktree, "symbolic-ref", "--short", "HEAD") !== `stintwork/${slug}`)
      throw new CoreTextError({ code: "checks.worktreeBranch" });
    const item = { slug, github };
    function dirty() {
      const entries = execFileSync(
        "git",
        ["status", "--porcelain", "-z", "--untracked-files=all"],
        { cwd: worktree, encoding: "utf8" },
      ).split("\0");
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!entry) continue;
        if (!isOwnRecordPath(item, entry.slice(3))) return true;
        if (entry[0] === "R" || entry[1] === "R" || entry[0] === "C" || entry[1] === "C") {
          if (!isOwnRecordPath(item, entries[++i] ?? "")) return true;
        }
      }
      return false;
    }
    if (dirty()) throw new CoreTextError({ code: "checks.commitChanges" });
    const configured = commands(root);
    if (!configured.length) throw new CoreTextError({ code: "checks.noneConfigured" });
    const head = git(worktree, "rev-parse", "HEAD");
    const commit = resume?.commit ?? head;
    if (resume && !sameWork(worktree, item, commit, head))
      throw new CoreTextError({ code: "checks.worktreeChanged" });
    const lastExecution = history()
      .filter((entry) => entry.workItem === slug)
      .at(-1);
    const previous = resume && history().find((entry) => entry.id === resume.id);
    if (
      previous &&
      (previous.workItem !== slug ||
        previous.commit !== commit ||
        (previous.fixStintId && previous.fixStintId !== resume?.fixStintId))
    )
      throw new Error("Recorded checks no longer match this intent.");
    if (
      previous?.endedAt &&
      previous.results.every((result) => result.status === "passed" || result.status === "failed")
    )
      return previous;
    const id = resume?.id ?? randomUUID();
    const execution: CheckExecution = previous ?? {
      id,
      workItem: slug,
      ...(resume?.fixStintId ? { fixStintId: resume.fixStintId } : {}),
      commit,
      startedAt: new Date().toISOString(),
      endedAt: null,
      results: configured.map((command) => ({
        ...command,
        executionId: id,
        outputLength: 0,
        commit,
        status: "pending",
        durationMs: 0,
        outputExcerpt: "",
      })),
    };
    const path = prepareLog(root, execution.id);
    if (previous) {
      execution.endedAt = null;
      for (const result of execution.results)
        if (
          result.status === "cancelled" ||
          result.status === "running" ||
          result.status === "not-run"
        ) {
          result.status = "pending";
          delete result.retry;
          delete result.notRun;
          delete result.missingCommand;
          result.durationMs = 0;
          result.outputExcerpt = "";
          result.outputLength = 0;
        }
      appendFileSync(path, `${JSON.stringify(execution)}\n`);
    } else writeFileSync(path, `${JSON.stringify(execution)}\n`, { flag: "wx", mode: 0o600 });
    let cancelled = false;
    let child: ChildProcess | undefined;
    let forceKilled = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    function kill(signal: NodeJS.Signals) {
      if (!child?.pid) return;
      if (signal === "SIGKILL") {
        if (forceKilled) return;
        forceKilled = true;
      }
      try {
        if (process.platform === "win32") child.kill(signal);
        else process.kill(-child.pid, signal);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    }
    function cancel() {
      cancelled = true;
      kill("SIGTERM");
      killTimer ??= setTimeout(() => kill("SIGKILL"), 500);
    }
    function publish(persist = true) {
      if (persist) appendFileSync(path, `${JSON.stringify(execution)}\n`);
      broadcast({ type: "checks", execution });
    }
    function unchanged() {
      try {
        return sameWork(worktree, item, commit, git(worktree, "rev-parse", "HEAD")) && !dirty();
      } catch {
        return false;
      }
    }
    async function executeChecks() {
      let changed = false;
      if (lastExecution?.results.some((result) => result.notRun === "command-missing")) {
        try {
          knownPath = (await refreshPath?.()) ?? knownPath;
        } catch {
          // Keep the last usable PATH when refresh fails.
        }
      }
      for (const result of execution.results) {
        if (result.status === "passed" || result.status === "failed") continue;
        if (cancelled) {
          result.status = "cancelled";
          continue;
        }
        if (changed || !unchanged()) {
          changed = true;
          result.status = "not-run";
          result.notRun = "worktree-changed";
          result.durationMs = 0;
          publish();
          continue;
        }
        const runCommand = async (command: string, retry: boolean) => {
          const started = performance.now();
          forceKilled = false;
          let spawnFailed = false;
          try {
            result.status = "running";
            publish();
            child = spawn(command, {
              cwd: worktree,
              env: { ...process.env, PATH: knownPath },
              shell: true,
              detached: process.platform !== "win32",
              stdio: ["ignore", "pipe", "pipe"],
            });
            let outputError: unknown;
            const output = (text: string) => {
              const target = retry ? result.retry! : result;
              target.outputLength = (target.outputLength ?? 0) + text.length;
              target.outputExcerpt = (target.outputExcerpt + text).slice(-excerptLimit);
              try {
                appendFileSync(
                  path,
                  `${JSON.stringify({ type: "output", name: result.name, text, ...(retry ? { attempt: "retry" } : {}) })}\n`,
                );
                publish(false);
              } catch (error) {
                outputError = error;
                cancel();
              }
            };
            child.stdout?.setEncoding("utf8").on("data", output);
            child.stderr?.setEncoding("utf8").on("data", output);
            const code = await new Promise<number | null>((resolve, reject) => {
              child?.once("error", (error) => {
                spawnFailed = !child?.pid;
                reject(error);
              });
              child?.once("close", resolve);
            });
            if (outputError) throw outputError;
            if (!cancelled) {
              if (!unchanged()) {
                changed = true;
                result.status = "cancelled";
                const target = retry ? result.retry! : result;
                target.outputExcerpt =
                  `${target.outputExcerpt}\n${new CoreTextError({ code: "checks.worktreeChanged" }).message}`.slice(
                    -excerptLimit,
                  );
                return;
              }
              const first = command.trim().match(/^[^\s;&|<>]+/)?.[0];
              const lines = result.outputExcerpt.replace(/\r?\n$/, "").split(/\r?\n/);
              const escaped = first?.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
              if (
                !retry &&
                code === 127 &&
                result.outputLength === result.outputExcerpt.length &&
                first &&
                escaped &&
                lines.length === 1 &&
                new RegExp(
                  `^(?:(?:[^:]+):\\s*(?:(?:line )?\\d+:\\s*)?)?(?:${escaped}: command not found|${escaped}: not found|command not found: ${escaped})$`,
                ).test(lines[0])
              ) {
                result.status = "not-run";
                result.notRun = "command-missing";
                result.missingCommand = first;
                return;
              }
              if (code !== 0) throw new Error(`Command exited with status ${code ?? "signal"}.`);
            }
            result.status = cancelled ? "cancelled" : "passed";
          } catch (error) {
            result.status = cancelled ? "cancelled" : "failed";
            if (!cancelled && spawnFailed && !retry) {
              result.status = "not-run";
              result.notRun = "command-missing";
            }
            const target = retry ? result.retry! : result;
            target.outputExcerpt =
              `${target.outputExcerpt}\n${error instanceof Error ? error.message : String(error)}`.slice(
                -excerptLimit,
              );
          } finally {
            if (cancelled) kill("SIGKILL");
            clearTimeout(killTimer);
            killTimer = undefined;
            child = undefined;
            if (retry) result.retry!.durationMs = Math.round(performance.now() - started);
            else result.durationMs = Math.round(performance.now() - started);
            if (retry)
              result.retry!.status =
                result.status === "passed"
                  ? "passed"
                  : result.status === "cancelled"
                    ? "cancelled"
                    : "failed";
            publish();
          }
        };
        await runCommand(result.command, false);
        if ((result.status as CheckStatus) === "failed" && result.retryCommand && !cancelled) {
          if (!unchanged()) {
            changed = true;
            result.status = "cancelled";
            publish();
            continue;
          }
          result.retry = {
            command: result.retryCommand,
            status: "running",
            durationMs: 0,
            firstDurationMs: result.durationMs,
            outputExcerpt: "",
            outputLength: 0,
          };
          result.status = "running";
          publish();
          await runCommand(result.retryCommand, true);
          publish();
        }
      }
    }
    const state = { execution, cancel, completion: Promise.resolve() };
    active.set(slug, state);
    publish(false);
    refresh();
    state.completion = executeChecks()
      .catch((error) => {
        for (const result of execution.results)
          if (["pending", "running"].includes(result.status)) {
            result.status = "failed";
            result.outputExcerpt = String(error).slice(-excerptLimit);
          }
      })
      .finally(() => {
        clearTimeout(killTimer);
        execution.endedAt = new Date().toISOString();
        try {
          publish();
        } finally {
          active.delete(slug);
          refresh();
        }
      });
    void state.completion.catch((error) => console.error("Could not record checks:", error));
    return execution;
  }
  return {
    evidence,
    history,
    recover,
    start,
    commands: () => commands(root),
    wait: (slug: string) => active.get(slug)?.completion ?? Promise.resolve(),
    output,
    isActive: (slug: string) => active.has(slug),
    cancel: (slug: string) => {
      const state = active.get(slug);
      state?.cancel();
      return state?.execution;
    },
    stop: async () => {
      closing = true;
      for (const state of active.values()) state.cancel();
      await Promise.allSettled([...active.values()].map(({ completion }) => completion));
    },
  };
}

export function addCheckRoutes(
  app: Hono,
  checks: ReturnType<typeof createChecks>,
  readProjectFiles: ProjectFilesReader,
  isStintActive: (slug: string) => boolean,
  getSnapshot?: () => ProjectSnapshot,
) {
  app.use("/api/work-items/:slug/checks*", async (context, next) => {
    context.header("Cache-Control", "no-store");
    const origin = context.req.header("origin");
    if (context.req.method !== "GET" && origin && origin !== new URL(context.req.url).origin)
      return context.json(
        coreTextWire({ reason: coreText({ code: "server.originMismatch" }) }),
        403,
      );
    await next();
  });
  function locate(slug: string) {
    const project = readProjectFiles();
    const failure = project.warnings.find(({ path }) => path === ".git");
    if (failure) return { reason: failure.message, status: 503 as const };
    const item = resolveProjectSnapshot(project, getSnapshot).workItems.find(
      (item) => item.slug === slug,
    );
    if (!item)
      return { reason: coreText({ code: "server.workItemNotFound" }), status: 404 as const };
    if (item.merged) return { merged: item.merged };
    const worktree = project.worktreePaths.get(slug);
    return worktree
      ? { worktree, item }
      : { reason: coreText({ code: "checks.worktreeMissing" }), status: 409 as const };
  }
  app.get("/api/work-items/:slug/checks", (context) => {
    const slug = context.req.param("slug");
    const located = locate(slug);
    if ("reason" in located)
      return context.json(coreTextWire({ reason: located.reason }), located.status);
    if (located.merged)
      return context.json(
        coreTextWire({
          headCommit: located.merged.commit,
          commands: checks.commands(),
          ...checks.evidence(slug),
        }),
      );
    try {
      const body: WorkItemChecks = {
        headCommit: git(located.worktree, "rev-parse", "HEAD"),
        commands: checks.commands(),
        ...checks.evidence(slug),
      };
      body.evidenceChangedPaths = readEvidenceChangedPaths(
        located.worktree,
        body.headCommit,
        body.checks.map((result) => result.commit),
      );
      return context.json(coreTextWire(body));
    } catch (error) {
      return context.json(coreTextWire({ reason: errorText(error, true) }), 503);
    }
  });
  app.get("/api/work-items/:slug/checks/output", (context) => {
    const slug = context.req.param("slug");
    const located = locate(slug);
    if ("reason" in located)
      return context.json(coreTextWire({ reason: located.reason }), located.status);
    const name = context.req.query("name");
    const commit = context.req.query("commit");
    if (!name || !commit || !/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(commit))
      return context.text("Invalid check", 400);
    try {
      const text = checks.output(
        slug,
        name,
        commit,
        context.req.query("execution"),
        context.req.query("attempt"),
      );
      if (text === undefined) return context.text("Check output not found", 404);
      context.header("X-Content-Type-Options", "nosniff");
      return context.text(text);
    } catch (error) {
      return context.json(coreTextWire({ reason: errorText(error, true) }), 503);
    }
  });
  app.post("/api/work-items/:slug/checks", (context) => {
    const slug = context.req.param("slug");
    const located = locate(slug);
    if ("reason" in located)
      return context.json(coreTextWire({ reason: located.reason }), located.status);
    if ("merged" in located)
      return context.json(coreTextWire({ reason: coreText({ code: "workItem.shipped" }) }), 409);
    if (isStintActive(slug))
      return context.json(coreTextWire({ reason: coreText({ code: "checks.activeStint" }) }), 409);
    try {
      return context.json(
        coreTextWire({
          execution: checks.start(slug, located.worktree, undefined, located.item.github),
        }),
        202,
      );
    } catch (error) {
      return context.json(coreTextWire({ reason: errorText(error, true) }), 409);
    }
  });
  app.post("/api/work-items/:slug/checks/cancel", (context) => {
    const execution = checks.cancel(context.req.param("slug"));
    return execution
      ? context.json(coreTextWire({ execution }), 202)
      : context.json(coreTextWire({ reason: coreText({ code: "checks.notActive" }) }), 409);
  });
}
