// SPDX-License-Identifier: Apache-2.0
import type { PermissionLevel } from "./permission-levels.js";

export type StartIntent = {
  workItem: string;
  cause: { stage: string; commit: string; ticket?: number; resume?: true };
  targetStage: string;
  ticket?: number;
  agent: string;
  settings: {
    permissionLevel: PermissionLevel;
    model?: string;
    reasoning_effort?: string;
    speed?: string;
    modelFallback?: string;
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
