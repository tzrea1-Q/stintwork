// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { questionContent } from "./question-answers.js";

test("schema validation rejects undeclared values and retains wire keys", () => {
  const schema = {
    type: "object",
    required: ["choice", "multiple", "flag"],
    properties: {
      choice: { type: "string", enum: ["a", "b"] },
      multiple: {
        type: "array",
        items: {
          anyOf: [
            { const: "x", title: "X" },
            { const: "y", title: "Y" },
          ],
        },
      },
      flag: { type: "boolean" },
      note: { type: "string", maxLength: 5 },
    },
  };
  expect(questionContent(schema, { choice: "a", multiple: ["x"], flag: true, note: "ok" })).toEqual(
    { choice: "a", multiple: ["x"], flag: true, note: "ok" },
  );
  for (const answer of [
    { choice: "c", multiple: [], flag: true },
    { choice: "a", multiple: ["z"], flag: true },
    { choice: "a", multiple: ["x", "x"], flag: true },
    { choice: "a", multiple: [] },
    { choice: "a", multiple: [], flag: true, note: "too long" },
    { choice: "a", multiple: [], flag: true, extra: "x" },
  ])
    expect(questionContent(schema, answer)).toBeNull();
});

test("empty enumerations do not permit arbitrary answers", () => {
  expect(
    questionContent(
      { properties: { value: { type: "string", enum: [] } }, required: ["value"] },
      { value: "anything" },
    ),
  ).toBeNull();
});

test("validates string formats and counts Unicode characters", () => {
  const schema = {
    required: ["day", "label"],
    properties: {
      day: { type: "string", format: "date" },
      label: { type: "string", maxLength: 1 },
    },
  };
  expect(questionContent(schema, { day: "2024-02-29", label: "😀" })).toEqual({
    day: "2024-02-29",
    label: "😀",
  });
  expect(questionContent(schema, { day: "2023-02-29", label: "😀" })).toBeNull();
  expect(questionContent(schema, { day: "2024-02-29", label: "ab" })).toBeNull();
});

test("rejects a date-time with an invalid calendar date", () => {
  const schema = {
    required: ["when"],
    properties: { when: { type: "string", format: "date-time" } },
  };
  expect(questionContent(schema, { when: "2024-02-29T12:00:00Z" })).not.toBeNull();
  expect(questionContent(schema, { when: "2023-02-29T12:00:00Z" })).toBeNull();
});
