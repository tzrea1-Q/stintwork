// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { en } from "../../i18n/en";
import { zhCN } from "../../i18n/zh-CN";
import { recoveryStint } from "../../recovery-test-fixtures";
import { sequenceMessage } from "./sequence-message";

test.each([
  [en, /Ticket 01.*shared.txt.*Retry.*\/worktree.*retry/],
  [zhCN, /工单 01.*shared.txt.*重试.*\/worktree.*提交后重试/],
])("explains retry conflicts in both languages", (catalog, expected) => {
  const stint = {
    ...recoveryStint(),
    ticket: 1,
    checkpointCommit: null,
    worktree: { path: "/worktree", branch: "ticket" },
    retryConflict: { tip: "a".repeat(40), paths: ["shared.txt"] },
  };
  expect(
    sequenceMessage(
      { state: "paused", reason: "stint-failed", ticket: 1 },
      catalog.conversation.sequence,
      stint,
    ),
  ).toMatch(expected);
});
