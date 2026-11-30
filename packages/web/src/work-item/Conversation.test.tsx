// SPDX-License-Identifier: Apache-2.0
import { builtInWorkflows, summarizeStint } from "@stintwork/core";
import { expect, test } from "vitest";
import { missingEvidence } from "../HandoffCard";
import { en } from "../i18n/en";
import { recoveryStint } from "../recovery-test-fixtures";
import { conversationSegments, segmentLabel } from "./Conversation";
import type { DrawerState } from "./useDrawerState";

test("segments sort oldest first and merge the live stint by id", () => {
  const active = recoveryStint();
  const old = { ...summarizeStint(active), id: "old", startedAt: "2025-01-01" };
  const segments = conversationSegments([summarizeStint(active), old], active);
  expect(segments.map((stint) => stint.id)).toEqual(["old", active.id]);
  expect(segments[1]).toBe(active);
});

test("divider names stage, agent and ticket; missing evidence is explicit", () => {
  const stint = { ...summarizeStint(recoveryStint()), stage: "clarify", ticket: 3, handoff: null };
  const state = {
    workflow: builtInWorkflows.feature,
    t: en,
    agents: [],
    item: {},
  } as unknown as DrawerState;
  expect(segmentLabel(stint, state)).toContain("Clarify · Codex · Ticket 03");
  expect(missingEvidence(stint)).toEqual({ handoff: true, checkpoint: true });
  expect(
    missingEvidence({
      ...stint,
      handoff: {
        stint: "old",
        agent: "codex",
        stoppedAt: "Done",
        unresolved: "None",
        nextStep: "Next",
      },
      checkpointCommit: "abc",
    }),
  ).toEqual({ handoff: false, checkpoint: false });
});

test("rerendering a snapshot does not refetch an unchanged historical stint", async () => {
  const { render, screen, waitFor, within } = await import("@testing-library/react");
  const { vi } = await import("vitest");
  const { Board } = await import("../Board");
  const { recoverySnapshot } = await import("../recovery-test-fixtures");
  const ended = {
    ...recoveryStint("resumed"),
    status: "finished" as const,
    endedAt: "2026-10-26T10:05:00Z",
  };
  const snapshot = recoverySnapshot(ended);
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(JSON.stringify({ stint: ended })));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const view = render(<Board snapshot={snapshot} />);
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  const conversation = screen.getByRole("region", { name: "Conversation" });
  const segment = within(conversation).getByRole("listitem");
  expect(within(segment).getByRole("heading", { level: 3 })).toHaveTextContent("Codex");
  expect(segment.querySelector("time")).toHaveAttribute("datetime", ended.startedAt);
  expect(segment).toHaveTextContent("finished");
  expect(within(segment).queryByRole("status", { name: "Stint" })).not.toBeInTheDocument();
  expect(await within(segment).findByText("Stint resumed after server restart")).toBeVisible();
  expect(within(segment).getByText("Recovery details").closest("details")).not.toHaveAttribute(
    "open",
  );
  view.rerender(<Board snapshot={structuredClone(snapshot)} />);
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  view.unmount();
  fetcher.mockRestore();
  window.history.replaceState(null, "", "/");
});
