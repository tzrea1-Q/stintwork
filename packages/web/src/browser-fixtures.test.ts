// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { prepareDrawerFixture } from "../e2e/drawer.fixture";
import {
  decideFixtureProposal,
  finishRequestPanel,
  largeRequestFixture,
  memoryRequestFixture,
  publishRecoveryFixture,
  recoveryBrowserFixture,
  requestPanelFixture,
} from "../e2e/requests.fixture";
import {
  badgeSnapshot,
  emptyOverviewFixture,
  overviewFixture,
  overviewStatesFixture,
  richSnapshot,
  richSnapshotWithEveryKind,
} from "../e2e/rich.fixture";
import { attentionSnapshot } from "./attention-test-fixtures";
import { recoveryPermission } from "./recovery-test-fixtures";
import { readSnapshot } from "./useProjectSnapshot";
import {
  additionalRequests,
  conversationAttentionItems,
  developerRequests,
} from "./work-item/requests/queue";

function valid(snapshot: unknown) {
  expect(() => readSnapshot(JSON.parse(JSON.stringify(snapshot)))).not.toThrow();
}

test("request browser snapshots are accepted in live and completed states", () => {
  valid(largeRequestFixture().snapshot);
  const { snapshot, pending, liveQueue } = requestPanelFixture();
  expect(snapshot.workItems[0]).toMatchObject({
    workflow: "feature",
    stage: "clarify",
    column: "clarify",
  });
  snapshot.workItems[0].hasCloseStageProgress = true;
  snapshot.workItems[0].recoveryCleanupBlocked = true;
  valid(snapshot);
  const invalidProgress = JSON.parse(JSON.stringify(snapshot));
  invalidProgress.workItems[0].hasCloseStageProgress = "true";
  expect(() => readSnapshot(invalidProgress)).toThrow();
  const invalidRecovery = JSON.parse(JSON.stringify(snapshot));
  invalidRecovery.workItems[0].recoveryCleanupBlocked = "true";
  expect(() => readSnapshot(invalidRecovery)).toThrow();
  snapshot.workItems[0].hasCloseStageProgress = false;
  expect(
    developerRequests(snapshot.workItems[0], snapshot.workflows).map(({ kind }) => kind),
  ).toEqual(liveQueue);
  finishRequestPanel(snapshot, pending);
  valid(snapshot);
  expect(
    developerRequests(snapshot.workItems[0], snapshot.workflows).map(({ kind }) => kind),
  ).toEqual(["close-stage"]);
  const broken = structuredClone(snapshot);
  broken.workItems[0].column = "spec";
  expect(() => readSnapshot(broken)).toThrow();
});

test("drawer fixture built from a server snapshot passes the reader", () => {
  const snapshot = attentionSnapshot();
  const item = snapshot.workItems[0];
  item.slug = "long-title";
  expect(() => readSnapshot(structuredClone(snapshot))).toThrow();
  for (const stint of item.stints) stint.workItem = item.slug;
  if (item.activeStint) item.activeStint.workItem = item.slug;
  prepareDrawerFixture(snapshot);
  valid(snapshot);
});

test("memory browser snapshots stay valid as proposals are decided", () => {
  const { snapshot } = memoryRequestFixture();
  valid(snapshot);
  decideFixtureProposal(snapshot, "memory-0");
  valid(snapshot);
  decideFixtureProposal(snapshot, "memory-1");
  valid(snapshot);
});

test("Needs you rich and badge browser snapshots pass the reader", () => {
  valid(richSnapshot);
  const overviewBase = overviewFixture(structuredClone(richSnapshot));
  valid(overviewBase);
  valid(emptyOverviewFixture(overviewBase));
  const overview = overviewStatesFixture();
  valid(overview.snapshot);
  overview.snapshot.workItems[0].github = {
    ...overview.github,
    ticketsStale: false,
    ticketsKnown: false,
  };
  valid(overview.snapshot);
  valid(richSnapshotWithEveryKind());
  for (const count of [7, 42, 150]) {
    const snapshot = badgeSnapshot(count);
    expect(conversationAttentionItems(snapshot).length + additionalRequests(snapshot).length).toBe(
      count,
    );
    valid(snapshot);
  }
});

test.each([false, true])(
  "recovery browser snapshots stay valid across binding renewal (risky=%s)",
  (risky) => {
    const { snapshot, stint } = recoveryBrowserFixture(risky);
    valid(snapshot);
    stint.events = stint.events.filter((event) => event.type !== "permission_request");
    stint.events.push(recoveryPermission("live"));
    if (stint.recovery) stint.recovery.state = "resumed";
    publishRecoveryFixture(snapshot, stint);
    valid(snapshot);
    stint.events = stint.events.filter((event) => event.type !== "permission_request");
    publishRecoveryFixture(snapshot, stint);
    valid(snapshot);
    const fallback = {
      ...stint,
      status: "interrupted" as const,
      endedAt: "2026-10-26T10:05:00Z",
      checkpointCommit: "abc123",
      recovery: {
        ...stint.recovery,
        state: "fallback" as const,
        reason: "Missing recovery metadata (legacy or incomplete stint log).",
      },
    };
    publishRecoveryFixture(snapshot, fallback);
    valid(snapshot);
    publishRecoveryFixture(snapshot, {
      ...stint,
      status: "stopped",
      endedAt: "2026-10-26T10:05:00Z",
      events: [],
    });
    valid(snapshot);
  },
);

test("snapshot accepts and validates an in-progress conflict merge", () => {
  const snapshot = attentionSnapshot();
  snapshot.workItems[0].conflictMerge = {
    mainBranch: "main",
    mainCommit: "a".repeat(40),
    unresolved: ["file"],
  };
  valid(snapshot);
  const invalid = structuredClone(snapshot);
  invalid.workItems[0].conflictMerge!.mainCommit = "bad";
  expect(() => readSnapshot(invalid)).toThrow();
});
