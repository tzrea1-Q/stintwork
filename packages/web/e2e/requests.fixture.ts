// SPDX-License-Identifier: Apache-2.0
import { deriveAttentionItems, summarizeStint } from "@stintwork/core";
import { codexProfile } from "../../agents/src/profiles";
import { recoveryPermission, recoverySnapshot, recoveryStint } from "../src/recovery-test-fixtures";
import { dialogSnapshot } from "./dialogs.fixture";
import { fixtureEvents } from "./timeline.fixture";

export function largeRequestFixture() {
  const snapshot = structuredClone(dialogSnapshot);
  const item = snapshot.workItems[0];
  const failed = {
    ...recoveryStint("resumed"),
    id: "failed",
    workItem: item.slug,
    status: "preparation-failed" as const,
    endedAt: "2026-10-01T00:00:01Z",
    startedAt: "2026-10-01T00:00:00Z",
  };
  const active = {
    ...recoveryStint("resumed"),
    id: "large-live",
    workItem: item.slug,
    waiting: true,
    events: fixtureEvents(),
  };
  item.activeStint = active;
  item.stints = [summarizeStint(failed), summarizeStint(active)];
  return { snapshot, active };
}

export function requestPanelFixture() {
  const pending = {
    ...recoveryStint("resumed"),
    id: "panel",
    stage: "clarify",
    waiting: true,
    events: [
      {
        type: "message" as const,
        id: "question",
        text: `Question? ${"long message ".repeat(100)}`,
      },
      {
        ...recoveryPermission("live"),
        details: JSON.stringify({ rawInput: { command: `echo ${"long-command ".repeat(100)}` } }),
      },
    ],
  };
  const snapshot = recoverySnapshot(pending);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "clarify";
  item.column = "clarify";
  item.activeStint = pending;
  item.stints = [summarizeStint(pending)];
  return { snapshot, pending, liveQueue: ["permission", "close-stage"] };
}

export function finishRequestPanel(
  snapshot: ReturnType<typeof recoverySnapshot>,
  pending: ReturnType<typeof requestPanelFixture>["pending"],
) {
  const finished = {
    ...pending,
    status: "finished" as const,
    endedAt: "2026-10-26T11:00:00Z",
    checkpointCommit: "abcdef0",
    handoff: {
      stint: pending.id,
      agent: "codex" as const,
      stoppedAt: "Done",
      unresolved: "Long unresolved question.\n\n".repeat(100),
      nextStep: "Approve",
    },
  };
  const item = snapshot.workItems[0];
  item.activeStint = null;
  item.stints = [summarizeStint(finished)];
  item.memoryProposals = ["GLOSSARY.md", "AGENTS.md"].map((path) => ({
    kind: "memory-proposal" as const,
    id: path,
    workItem: item.slug,
    stintId: pending.id,
    agent: pending.agent,
    ticket: null,
    title: path,
    details:
      "Accept this project memory change, or reject it to restore the file to the stint's base commit.",
    raisedAt: finished.endedAt,
    path,
    diff: "+change",
    baseCommit: "base",
    checkpointCommit: "head",
  }));
  snapshot.attentionItems = deriveAttentionItems(snapshot);
  return finished;
}

export function memoryRequestFixture() {
  const snapshot = structuredClone(dialogSnapshot);
  const item = snapshot.workItems[0];
  const stints = [0, 1].map((index) => ({
    ...recoveryStint("resumed"),
    id: `memory-${index}`,
    workItem: item.slug,
    status: "finished" as const,
    startedAt: `2026-10-0${index + 1}T00:00:00Z`,
    endedAt: `2026-10-0${index + 1}T01:00:00Z`,
    checkpointCommit: "a".repeat(40),
  }));
  item.activeStint = null;
  item.stints = stints.map(summarizeStint);
  item.memoryProposals = stints.map((stint, index) => ({
    kind: "memory-proposal" as const,
    id: stint.id,
    workItem: item.slug,
    stintId: stint.id,
    agent: stint.agent,
    ticket: null,
    title: `Memory ${index}`,
    details: "",
    raisedAt: stint.endedAt,
    path: index ? "AGENTS.md" : "GLOSSARY.md",
    diff: `@@ -1 +1 @@\n-old ${index}\n+new ${index} ${"x".repeat(300)}`,
    baseCommit: "base",
    checkpointCommit: "head",
  }));
  snapshot.attentionItems = deriveAttentionItems(snapshot);
  return { snapshot, stints };
}

export function decideFixtureProposal(
  snapshot: ReturnType<typeof memoryRequestFixture>["snapshot"],
  id: string,
) {
  const item = snapshot.workItems[0];
  item.memoryProposals = item.memoryProposals?.filter((proposal) => proposal.id !== id);
  snapshot.attentionItems = deriveAttentionItems(snapshot);
}

export function recoveryBrowserFixture(risky = false) {
  const stint = recoveryStint();
  stint.events.push(recoveryPermission());
  const snapshot = recoverySnapshot(stint);
  snapshot.agents = [codexProfile];
  if (risky) {
    snapshot.workItems[0].headCommit = "b".repeat(40);
    snapshot.workItems[0].riskyPaths = [
      { path: "secret.env", blob: "a".repeat(40), reasons: ["likely-secret"] },
    ];
  }
  return { snapshot, stint };
}

export function publishRecoveryFixture(
  snapshot: ReturnType<typeof recoverySnapshot>,
  stint: ReturnType<typeof recoveryStint> | import("@stintwork/core").Stint,
) {
  snapshot.workItems[0].activeStint = stint.status === "running" ? stint : null;
  snapshot.workItems[0].stints = [summarizeStint(stint)];
  snapshot.attentionItems = deriveAttentionItems(snapshot);
}
