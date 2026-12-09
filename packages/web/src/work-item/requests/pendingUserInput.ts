// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/pendingUserInput.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397
// Adapted from pingdotgg/t3code packages/client-runtime/src/state/pendingUserInput.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import type { StructuredQuestion } from "@stintwork/core";

export type Answers = Record<string, string | boolean | string[]>;

export function derivePendingUserInputProgress(
  questions: StructuredQuestion[],
  answers: Answers,
  index: number,
) {
  const currentIndex = Math.min(Math.max(0, index), Math.max(0, questions.length - 1));
  const answered = (question: StructuredQuestion) => {
    const value = answers[question.id];
    return (
      value !== undefined &&
      (typeof value !== "string" || !!value.trim()) &&
      (!Array.isArray(value) || value.length > 0)
    );
  };
  return {
    currentIndex,
    question: questions[currentIndex],
    answeredCount: questions.filter(answered).length,
    complete: questions.every((question) =>
      answers[question.id] === undefined ? !question.required : answered(question),
    ),
    canAdvance:
      !!questions[currentIndex] &&
      (answers[questions[currentIndex].id] === undefined
        ? !questions[currentIndex].required
        : answered(questions[currentIndex])),
  };
}
