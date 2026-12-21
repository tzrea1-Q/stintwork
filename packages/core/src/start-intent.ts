// SPDX-License-Identifier: Apache-2.0
import type { PermissionLevel } from "./permission-levels.js";

export type TicketScope =
  | { kind: "all" }
  | { kind: "round"; tickets: number[]; round: number }
  | { kind: "ticket"; ticket: number };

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
    reReview?: { fixStintId: string };
  };
  targetStage: string;
  kind?: "fix";
  findingIds?: string[];
  ticket?: number;
  scope?: TicketScope;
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
