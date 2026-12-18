// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code packages/client-runtime/src/work-log/userInput.ts @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import type { StintEvent } from "@stintwork/core";
import type { Catalog } from "../../i18n/en";

type Request = Extract<StintEvent, { type: "question_request" }>;
type Answers = Extract<StintEvent, { type: "question_answer" }>["answers"];

export function questionDisplayText(text: string, t: Catalog): string {
  const fixed: Record<string, string> = {
    "Codex needs your input to continue.": t.conversation.codexInputMessage,
    "None of the above": t.conversation.codexNone,
    "Provide a different answer in the note field.": t.conversation.codexNoneDescription,
    "Additional answer or note": t.conversation.codexNote,
  };
  return fixed[text] ?? text;
}

export function getQuestionAnswerText(value: unknown, t: Catalog): string {
  if (Array.isArray(value))
    return value
      .map((item) => getQuestionAnswerText(item, t))
      .filter(Boolean)
      .join(", ");
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean")
    return "";
  return questionDisplayText(String(value).replace(/ \(Recommended\)$/, ""), t).trim();
}

export function hasQuestionAnswer(answers: Answers, t: Catalog): boolean {
  return Object.values(answers).some((value) => !!getQuestionAnswerText(value, t));
}

export function getQuestionTextPreview(request: Request | undefined, t: Catalog): string {
  return (request?.questions ?? [])
    .filter((question) => !question.id.endsWith("_note"))
    .map((question) =>
      questionDisplayText(question.title || question.prompt, t)
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean)
    .join(" · ");
}

export function getQuestionAnswerPreview(answers: Answers, t: Catalog): string {
  return Object.values(answers)
    .map((value) => getQuestionAnswerText(value, t))
    .filter(Boolean)
    .join(" · ")
    .replace(/\s+/g, " ")
    .trim();
}
