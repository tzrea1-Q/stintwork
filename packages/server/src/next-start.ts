// SPDX-License-Identifier: Apache-2.0
import { isMergeConflicts, isPermissionLevel, type PermissionLevel } from "@stintwork/core";
import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureLocalIgnore } from "./stint-repo-writes.js";

export type { StartIntent } from "@stintwork/core";
import type { StartIntent } from "@stintwork/core";

type StartEvent =
  | { type: "approved" }
  | { type: "superseded"; stintId: string }
  | { type: "found"; stintId: string }
  | { type: "inactive" }
  | { type: "reserve"; attemptId: string }
  | { type: "started"; stintId: string }
  | { type: "blocked" | "failed" | "uncertain"; code: string }
  | { type: "retry"; inactive: boolean };

export function transitionStartIntent(intent: StartIntent, event: StartEvent): StartIntent {
  if (
    event.type === "superseded" &&
    (intent.state === "blocked" || intent.state === "failed") &&
    event.stintId
  )
    return { ...intent, state: "superseded", stintId: event.stintId };
  if (event.type === "found" && intent.state === "uncertain" && event.stintId)
    return { ...intent, state: "started", stintId: event.stintId };
  if (event.type === "inactive" && intent.state === "uncertain")
    return { ...intent, state: "ready" };
  if (event.type === "approved" && intent.state === "close-pending")
    return { ...intent, state: "ready" };
  if (
    event.type === "reserve" &&
    intent.state === "ready" &&
    event.attemptId &&
    !intent.attempts.some(({ id }) => id === event.attemptId)
  )
    return {
      ...intent,
      state: "starting",
      attempts: [
        ...intent.attempts,
        { id: event.attemptId, marker: `stintwork-${event.attemptId}` },
      ],
    };
  if (event.type === "started" && intent.state === "starting" && event.stintId)
    return { ...intent, state: "started", stintId: event.stintId };
  if (
    (event.type === "blocked" || event.type === "failed") &&
    (intent.state === "ready" ||
      intent.state === "starting" ||
      (event.type === "failed" &&
        event.code === "checkpoint-moved" &&
        ["close-pending", "blocked", "failed"].includes(intent.state))) &&
    event.code
  )
    return { ...intent, state: event.type, lastFailure: { code: event.code } };
  if (event.type === "uncertain" && intent.state === "starting" && event.code)
    return { ...intent, state: "uncertain", lastFailure: { code: event.code } };
  if (
    event.type === "retry" &&
    (intent.state === "blocked" || intent.state === "failed") &&
    intent.lastFailure?.code !== "checkpoint-moved" &&
    event.inactive
  )
    return { ...intent, state: "ready" };
  throw new Error(`Invalid start intent transition: ${intent.state} -> ${event.type}`);
}

function pathFor(
  root: string,
  slug: string,
  create: boolean,
  name = "next-start",
): string | undefined {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug)) throw new Error("Invalid work item");
  if (create) ensureLocalIgnore(root);
  let directory = root;
  for (const part of [".stintwork", "local", name]) {
    directory = join(directory, part);
    const stat = lstatSync(directory, { throwIfNoEntry: false });
    if (!stat) {
      if (!create) return;
      mkdirSync(directory);
    } else if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new Error("Invalid intent directory");
  }
  return join(directory, `${slug}.json`);
}

export function readWorkItemPermission(root: string, slug: string): PermissionLevel | undefined {
  const path = pathFor(root, slug, false, "permission-level");
  if (!path) return;
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("Invalid permission file");
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isPermissionLevel(value)) throw new Error("Invalid permission level");
  return value;
}

export function writeWorkItemPermission(root: string, slug: string, value: PermissionLevel): void {
  const path = pathFor(root, slug, true, "permission-level");
  if (!path) throw new Error("Missing permission path");
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw new Error("Invalid permission file");
  const temporary = `${path}-${randomUUID()}`;
  try {
    writeFileSync(temporary, `${JSON.stringify(value)}\n`, { flag: "wx", mode: 0o600 });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function readStartIntent(root: string, slug: string): StartIntent | undefined {
  const path = pathFor(root, slug, false);
  if (!path) return;
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("Invalid intent file");
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  const record = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object" && !Array.isArray(v);
  const string = (v: unknown) => typeof v === "string" && v.length > 0;
  const safeId = (v: unknown) => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(v);
  if (
    !record(value) ||
    value.workItem !== slug ||
    !record(value.cause) ||
    !string(value.cause.stage) ||
    !string(value.cause.commit) ||
    (value.cause.create !== undefined && value.cause.create !== true) ||
    (value.cause.reviewNote !== undefined && !string(value.cause.reviewNote)) ||
    (value.cause.reReview !== undefined &&
      (!record(value.cause.reReview) ||
        !string(value.cause.reReview.fixStintId) ||
        value.kind !== undefined ||
        typeof value.startId !== "string" ||
        !/^[a-f\d-]{36}$/i.test(value.startId))) ||
    (value.cause.automaticFix !== undefined &&
      (!record(value.cause.automaticFix) ||
        !string(value.cause.automaticFix.reviewStintId) ||
        !string(value.cause.automaticFix.reportCommit) ||
        typeof value.cause.automaticFix.reportDigest !== "string" ||
        !/^[a-f0-9]{64}$/.test(value.cause.automaticFix.reportDigest))) ||
    (value.cause.mergeConflicts !== undefined &&
      (!isMergeConflicts(value.cause.mergeConflicts) ||
        value.kind !== "fix" ||
        value.cause.automaticFix !== undefined ||
        (value.findingIds !== undefined &&
          (!Array.isArray(value.findingIds) || value.findingIds.length !== 0)))) ||
    (value.kind !== undefined && value.kind !== "fix") ||
    (value.kind === "fix" &&
      ((!string(value.cause.reviewNote) &&
        !record(value.cause.automaticFix) &&
        !record(value.cause.mergeConflicts)) ||
        (value.cause.reviewNote !== undefined && value.cause.automaticFix !== undefined) ||
        (value.cause.mergeConflicts === undefined &&
          (!Array.isArray(value.findingIds) || value.findingIds.length === 0)) ||
        (value.findingIds !== undefined &&
          (!Array.isArray(value.findingIds) || value.findingIds.some((id) => !string(id)))))) ||
    (value.kind !== "fix" &&
      (value.findingIds !== undefined ||
        value.cause.reviewNote !== undefined ||
        value.cause.automaticFix !== undefined)) ||
    (value.cause.resume !== undefined && value.cause.resume !== true) ||
    (value.cause.ticket !== undefined &&
      (!Number.isSafeInteger(value.cause.ticket) || (value.cause.ticket as number) < 1)) ||
    !string(value.targetStage) ||
    (value.ticket !== undefined &&
      (!Number.isSafeInteger(value.ticket) || (value.ticket as number) < 1)) ||
    (value.scope !== undefined &&
      (!record(value.scope) ||
        (value.scope.kind !== "all" &&
          !(
            value.scope.kind === "ticket" &&
            Number.isSafeInteger(value.scope.ticket) &&
            (value.scope.ticket as number) > 0
          ) &&
          !(
            value.scope.kind === "round" &&
            Number.isSafeInteger(value.scope.round) &&
            (value.scope.round as number) > 0 &&
            Array.isArray(value.scope.tickets) &&
            value.scope.tickets.length > 0 &&
            value.scope.tickets.every(
              (n: unknown) => Number.isSafeInteger(n) && (n as number) > 0,
            ) &&
            new Set(value.scope.tickets).size === value.scope.tickets.length
          )))) ||
    !string(value.agent) ||
    !record(value.settings) ||
    !isPermissionLevel(value.settings.permissionLevel) ||
    ["model", "reasoning_effort", "speed", "modelFallback"].some(
      (key) =>
        value.settings &&
        record(value.settings) &&
        value.settings[key] !== undefined &&
        !string(value.settings[key]),
    ) ||
    (value.creationChoice !== undefined &&
      (!record(value.creationChoice) ||
        (value.creationChoice.permissionLevel !== undefined &&
          !isPermissionLevel(value.creationChoice.permissionLevel)) ||
        ["model", "reasoning_effort", "speed"].some(
          (key) =>
            record(value.creationChoice) &&
            value.creationChoice[key] !== undefined &&
            !string(value.creationChoice[key]),
        ))) ||
    !safeId(value.startId) ||
    ![
      "close-pending",
      "ready",
      "starting",
      "started",
      "blocked",
      "failed",
      "uncertain",
      "superseded",
    ].includes(String(value.state)) ||
    !Array.isArray(value.attempts) ||
    value.attempts.some(
      (attempt) =>
        !record(attempt) ||
        !safeId(attempt.id) ||
        (attempt.marker !== undefined && attempt.marker !== `stintwork-${attempt.id}`),
    ) ||
    new Set(value.attempts.map((attempt) => attempt.id)).size !== value.attempts.length ||
    (["started", "superseded"].includes(String(value.state))
      ? !string(value.stintId)
      : value.stintId !== undefined) ||
    (value.lastFailure !== undefined &&
      (!record(value.lastFailure) || !string(value.lastFailure.code)))
  )
    throw new Error("Invalid start intent");
  return value as StartIntent;
}

export function writeStartIntent(root: string, intent: StartIntent): void {
  const path = pathFor(root, intent.workItem, true);
  if (!path) throw new Error("Missing intent path");
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw new Error("Invalid intent file");
  const temporary = `${path}-${randomUUID()}`;
  try {
    writeFileSync(temporary, `${JSON.stringify(intent)}\n`, { flag: "wx", mode: 0o600 });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function removeStartIntent(root: string, slug: string): void {
  const path = pathFor(root, slug, false);
  if (!path) return;
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw new Error("Invalid intent file");
  rmSync(path, { force: true });
}
