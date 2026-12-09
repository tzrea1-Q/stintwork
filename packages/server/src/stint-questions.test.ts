// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { type Stint, pendingStintQuestions } from "@stintwork/core";
import { projectStintQuestions } from "./stint-history.js";

test("snapshots expire a request without a live callback and preserve a live request", () => {
  const stint = {
    id: "s",
    status: "running",
    events: [
      {
        type: "question_request",
        requestId: "q",
        message: "Choose",
        questions: [],
        schema: { type: "object", properties: {} },
      },
    ],
  } as unknown as Stint;
  const live = projectStintQuestions(stint, () => true);
  expect(pendingStintQuestions(live)).toHaveLength(1);
  const expired = projectStintQuestions(stint, () => false);
  expect(pendingStintQuestions(expired)).toEqual([]);
  expect(expired.events.at(-1)).toEqual({
    type: "question_answer",
    requestId: "q",
    answers: {},
    outcome: "expired",
  });
  expect(stint.events).toHaveLength(1);
});
