// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { en } from "./i18n/en";
import { zhCN } from "./i18n/zh-CN";
import { sourceLabel } from "./source-label";

test.each([en, zhCN])("formats a ticket resolution source", (t) => {
  expect(sourceLabel(t, 2, "source-id", false, true)).toBe(
    [
      t.stints.briefTicket(2, false),
      t.conversation.sequence.resolving,
      t.conversation.closeStage.stintLabel("source-id"),
    ].join(" · "),
  );
});
