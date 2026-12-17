// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { en } from "../../i18n/en";
import {
  getQuestionAnswerPreview,
  getQuestionAnswerText,
  getQuestionTextPreview,
  hasQuestionAnswer,
} from "./question-answer";

test("question previews omit empty notes and normalize answers", () => {
  const request = {
    type: "question_request" as const,
    requestId: "q",
    schema: {},
    message: "",
    questions: [
      {
        id: "q",
        title: "",
        prompt: "Choose layout",
        options: [],
        multiSelect: false,
        allowOther: true,
        required: true,
      },
      {
        id: "q_note",
        title: "Additional answer or note",
        prompt: "",
        options: [],
        multiSelect: false,
        allowOther: true,
        required: false,
      },
    ],
  };
  expect(getQuestionTextPreview(request, en)).toBe("Choose layout");
  expect(getQuestionAnswerPreview({ q: "A", q_note: "Note" }, en)).toBe("A · Note");
  expect(getQuestionAnswerPreview({ q: ["A (Recommended)", "B"], q_note: "" }, en)).toBe("A, B");
  expect(getQuestionAnswerText(undefined, en)).toBe("");
  expect(hasQuestionAnswer({ q: "" }, en)).toBe(false);
});
