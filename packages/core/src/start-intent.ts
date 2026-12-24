// SPDX-License-Identifier: Apache-2.0
import type { PermissionLevel } from "./permission-levels.js";

export type TicketScope =
  | { kind: "all" }
  | { kind: "round"; tickets: number[]; round: number }
  | { kind: "ticket"; ticket: number };

export function isTicketScope(value: unknown): value is TicketScope {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const scope = value as Record<string, unknown>;
  const positive = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
  return (
    scope.kind === "all" ||
    (scope.kind === "ticket" && positive(scope.ticket)) ||
    (scope.kind === "round" &&
      positive(scope.round) &&
      Array.isArray(scope.tickets) &&
      scope.tickets.length > 0 &&
      scope.tickets.every(positive) &&
      new Set(scope.tickets).size === scope.tickets.length)
  );
}

export type StartIntent = {
  workItem: string;
  cause: {
    stage: string;
    commit: string;
    create?: true;
    ticket?: number;
    resume?: true;
    reviewNote?: string;
    mergeConflicts?: { mainBranch: string; mainCommit: string; paths: string[] };
    automaticFix?: { reviewStintId: string; reportCommit: string; reportDigest: string };
    reReview?: { fixStintId: string; movedFrom?: string };
  };
  targetStage: string;
  kind?: "fix";
  findingIds?: string[];
  ticket?: number;
  scope?: TicketScope;
  resolvedBeforeImplement?: number[];
  ticketTrackerPaused?: true;
  agent: string;
  settings: {
    permissionLevel: PermissionLevel;
    model?: string;
    reasoning_effort?: string;
    speed?: string;
    modelFallback?: string;
  };
  creationChoice?: {
    model?: string;
    reasoning_effort?: string;
    speed?: string;
    permissionLevel?: PermissionLevel;
  };
  startId: string;
  state:
    | "close-pending"
    | "ready"
    | "starting"
    | "started"
    | "blocked"
    | "failed"
    | "uncertain"
    | "superseded";
  attempts: { id: string; marker?: string }[];
  stintId?: string;
  lastFailure?: { code: string };
};
