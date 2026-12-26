// SPDX-License-Identifier: Apache-2.0
import type { CheckCommand } from "./project-config.js";

export type CheckStatus = "pending" | "running" | "passed" | "failed" | "cancelled" | "not-run";
export type CheckResult = CheckCommand & {
  retry?: {
    command: string;
    status: "running" | "passed" | "failed" | "cancelled";
    durationMs: number;
    firstDurationMs: number;
    outputExcerpt: string;
    outputLength: number;
  };
  executionId?: string;
  outputLength?: number;
  status: CheckStatus;
  notRun?: "worktree-changed" | "command-missing";
  missingCommand?: string;
  commit: string;
  durationMs: number;
  outputExcerpt: string;
};
export type CheckExecution = {
  id: string;
  workItem: string;
  fixStintId?: string;
  commit: string;
  startedAt: string;
  endedAt: string | null;
  results: CheckResult[];
};
export type CheckLiveMessage = { type: "checks"; execution: CheckExecution };
export type WorkItemChecks = {
  evidenceChangedPaths?: Record<string, string[] | null>;
  headCommit: string;
  commands: CheckCommand[];
  checks: CheckResult[];
  checkExecution: CheckExecution | null;
};

export function failureExcerpt(result: CheckResult): string {
  return result.retry?.status === "failed" ? result.retry.outputExcerpt : result.outputExcerpt;
}

export function failureLine(result: CheckResult): string | undefined {
  const lines = (failureExcerpt(result) ?? "")
    // ANSI escape sequences are control characters by definition.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: strip terminal styling
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^Command exited with status\b/.test(line));
  return (
    lines.find((line) => /^(?:FAIL\b|✗|×|●|not ok\b)|Error:|error TS/.test(line)) ?? lines.at(-1)
  )?.slice(0, 200);
}

export function isCheckExecution(value: unknown): value is CheckExecution {
  if (!value || typeof value !== "object") return false;
  const execution = value as CheckExecution;
  return (
    typeof execution.id === "string" &&
    /^[a-f\d-]{36}$/i.test(execution.id) &&
    (execution.fixStintId === undefined ||
      (typeof execution.fixStintId === "string" && !!execution.fixStintId.trim())) &&
    typeof execution.workItem === "string" &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(execution.workItem) &&
    typeof execution.commit === "string" &&
    /^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(execution.commit) &&
    typeof execution.startedAt === "string" &&
    Number.isFinite(Date.parse(execution.startedAt)) &&
    (execution.endedAt === null ||
      (typeof execution.endedAt === "string" && Number.isFinite(Date.parse(execution.endedAt)))) &&
    Array.isArray(execution.results) &&
    execution.results.every(
      (result) =>
        result &&
        (result.retryCommand === undefined ||
          (typeof result.retryCommand === "string" &&
            !!result.retryCommand.trim() &&
            !result.retryCommand.includes("\0"))) &&
        (result.retry === undefined ||
          (result.retry !== null &&
            typeof result.retry === "object" &&
            typeof result.retry.command === "string" &&
            !!result.retry.command.trim() &&
            ["running", "passed", "failed", "cancelled"].includes(result.retry.status) &&
            Number.isFinite(result.retry.durationMs) &&
            result.retry.durationMs >= 0 &&
            Number.isFinite(result.retry.firstDurationMs) &&
            result.retry.firstDurationMs >= 0 &&
            typeof result.retry.outputExcerpt === "string" &&
            Number.isSafeInteger(result.retry.outputLength) &&
            result.retry.outputLength >= 0)) &&
        typeof result.name === "string" &&
        typeof result.command === "string" &&
        ["pending", "running", "passed", "failed", "cancelled", "not-run"].includes(
          result.status,
        ) &&
        (result.notRun === undefined ||
          result.notRun === "worktree-changed" ||
          result.notRun === "command-missing") &&
        (result.missingCommand === undefined || typeof result.missingCommand === "string") &&
        result.commit === execution.commit &&
        (result.executionId === undefined || result.executionId === execution.id) &&
        (result.outputLength === undefined ||
          (Number.isSafeInteger(result.outputLength) && result.outputLength >= 0)) &&
        Number.isFinite(result.durationMs) &&
        result.durationMs >= 0 &&
        typeof result.outputExcerpt === "string",
    )
  );
}

export function latestCheckResults(executions: readonly CheckExecution[]): CheckResult[] {
  const latest = new Map<string, CheckResult>();
  for (const execution of executions)
    for (const result of execution.results) latest.set(result.name, result);
  return [...latest.values()];
}
