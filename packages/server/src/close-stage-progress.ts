// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { approvalReopenState } from "@stintwork/core";
import { ensureLocalIgnore } from "./stint-repo-writes.js";

export type CloseStepId = "handoff" | "checkpoint" | "memory" | "approval";
export type CloseProgress = {
  workItem: string;
  stage: string;
  stintId: string;
  stintIds?: string[];
  previewHashes: Record<string, string>;
  decisions: Record<string, "accept" | "reject">;
  unresolvedConfirmed: boolean;
  errorPath?: string;
  steps: { id: CloseStepId; status: "pending" | "done" | "failed"; error?: string }[];
  startedAt: string;
  updatedAt: string;
};
export function staleCloseProgress(
  progress: CloseProgress,
  item: { stage: string | undefined; stages: Parameters<typeof approvalReopenState>[0] },
  stages: Parameters<typeof approvalReopenState>[1],
) {
  return (
    progress.stage === item.stage &&
    progress.steps.some((step) => step.id === "approval" && step.status === "done") &&
    (!item.stages[progress.stage]?.approved ||
      approvalReopenState(item.stages, stages, progress.stage) !== "current")
  );
}
const stepIds = ["handoff", "checkpoint", "memory", "approval"] as const;
function pathFor(root: string, slug: string, create: boolean) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug)) throw new Error("Invalid work item");
  if (create) ensureLocalIgnore(root);
  let directory = root;
  for (const part of [".stintwork", "local", "close-stage"]) {
    directory = join(directory, part);
    const stat = lstatSync(directory, { throwIfNoEntry: false });
    if (!stat) {
      if (!create) return undefined;
      mkdirSync(directory);
    } else if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new Error("Invalid close progress directory");
  }
  return join(directory, `${slug}.json`);
}
export function readCloseProgress(root: string, slug: string): CloseProgress | undefined {
  const path = pathFor(root, slug, false);
  if (!path) return;
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("Invalid close progress file");
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  const isRecord = (item: unknown): item is Record<string, unknown> =>
    !!item && typeof item === "object" && !Array.isArray(item);
  if (
    !isRecord(value) ||
    value.workItem !== slug ||
    typeof value.stage !== "string" ||
    typeof value.stintId !== "string" ||
    (value.stintIds !== undefined &&
      (!Array.isArray(value.stintIds) ||
        value.stintIds.length === 0 ||
        value.stintIds.some((id) => typeof id !== "string") ||
        new Set(value.stintIds).size !== value.stintIds.length ||
        !value.stintIds.includes(value.stintId))) ||
    !isRecord(value.previewHashes) ||
    !isRecord(value.decisions) ||
    Object.values(value.previewHashes).some(
      (v) => typeof v !== "string" || !/^[a-f\d]{64}$/.test(v),
    ) ||
    Object.values(value.decisions).some((v) => v !== "accept" && v !== "reject") ||
    typeof value.unresolvedConfirmed !== "boolean" ||
    (value.errorPath !== undefined && typeof value.errorPath !== "string") ||
    typeof value.startedAt !== "string" ||
    typeof value.updatedAt !== "string" ||
    !Array.isArray(value.steps) ||
    value.steps.length !== stepIds.length ||
    value.steps.some(
      (step, i) =>
        !isRecord(step) ||
        step.id !== stepIds[i] ||
        (step.status !== "pending" && step.status !== "done" && step.status !== "failed") ||
        (step.error !== undefined && typeof step.error !== "string"),
    )
  )
    throw new Error("Invalid close progress");
  return value as CloseProgress;
}
export function writeCloseProgress(root: string, progress: CloseProgress) {
  const path = pathFor(root, progress.workItem, true);
  if (!path) throw new Error("Missing close progress path");
  const existing = lstatSync(path, { throwIfNoEntry: false });
  if (existing && (!existing.isFile() || existing.isSymbolicLink()))
    throw new Error("Invalid close progress file");
  const temporary = `${path}-${randomUUID()}`;
  try {
    writeFileSync(temporary, `${JSON.stringify(progress)}\n`, { flag: "wx", mode: 0o600 });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}
export function discardCloseProgress(root: string, slug: string) {
  const path = pathFor(root, slug, false);
  if (path) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || stat.isSymbolicLink()))
      throw new Error("Invalid close progress file");
    if (stat) rmSync(path);
  }
}
