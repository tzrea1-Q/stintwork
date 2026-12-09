// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { questionsFromSchema } from "./structured-questions.js";

test("maps form fields without confusing option labels with wire values", () => {
  expect(
    questionsFromSchema({
      required: ["choice", "many"],
      properties: {
        choice: {
          type: "string",
          title: "Choice",
          description: "Pick one",
          oneOf: [{ const: "a", title: "Alpha", description: "First" }],
        },
        many: { type: "array", items: { type: "string", enum: ["a", "b"] } },
        note: { type: "string" },
      },
    }),
  ).toEqual([
    {
      id: "choice",
      title: "Choice",
      prompt: "Pick one",
      options: [{ value: "a", label: "Alpha", description: "First" }],
      multiSelect: false,
      allowOther: false,
      required: true,
    },
    {
      id: "many",
      title: "many",
      prompt: "",
      options: [
        { value: "a", label: "a" },
        { value: "b", label: "b" },
      ],
      multiSelect: true,
      allowOther: false,
      required: true,
    },
    {
      id: "note",
      title: "note",
      prompt: "",
      options: [],
      multiSelect: false,
      allowOther: true,
      required: false,
    },
  ]);
});

test("maps anyOf, booleans and provider Other fields without losing wire keys", () => {
  const questions = questionsFromSchema({
    properties: {
      reply: {
        type: "string",
        title: "Reply",
        _meta: { codex: { isOther: true } },
        oneOf: [{ const: "yes", title: "Yes" }],
      },
      reply_note: {
        type: "string",
        title: "Additional answer or note",
        _meta: { codex: { questionId: "reply", role: "user_note" } },
      },
      question_0: {
        type: "string",
        title: "Choice",
        anyOf: [{ const: "Option A", title: "A", description: "First" }],
      },
      question_0_custom: { type: "string", title: "Other" },
      multi: { type: "array", items: { anyOf: [{ const: "x", title: "Ex" }] } },
      enabled: { type: "boolean", title: "Enabled" },
    },
    required: ["enabled", "reply"],
  });
  expect(questions.map(({ id }) => id)).toEqual([
    "reply",
    "reply_note",
    "question_0",
    "question_0_custom",
    "multi",
    "enabled",
  ]);
  expect(questions[0]).toMatchObject({ title: "Reply", allowOther: true, required: true });
  expect(questions[2]).toMatchObject({
    allowOther: true,
    options: [{ value: "Option A", label: "A", description: "First" }],
  });
  expect(questions[4]).toMatchObject({ multiSelect: true, options: [{ value: "x", label: "Ex" }] });
  expect(questions[5]).toMatchObject({
    required: true,
    options: [
      { value: true, label: "true" },
      { value: false, label: "false" },
    ],
  });
});

test("preserves every Codex probe schema field", () => {
  const schema = {
    type: "object",
    properties: {
      reply_format: {
        title: "How would you like me to acknowledge your response?",
        description: "Reply format",
        _meta: {
          codex: {
            isOther: true,
            isSecret: false,
          },
        },
        type: "string",
        oneOf: [
          {
            const: "Echo my answers (Recommended)",
            title: "Echo my answers (Recommended)",
            description: "I’ll repeat what I received so you can check both inputs.",
          },
          {
            const: "Confirm receipt",
            title: "Confirm receipt",
            description: "I’ll acknowledge your response without repeating it.",
          },
          {
            const: "None of the above",
            title: "None of the above",
            description: "Provide a different answer in the note field.",
          },
        ],
      },
      reply_format_note: {
        type: "string",
        title: "Additional answer or note",
        _meta: {
          codex: {
            questionId: "reply_format",
            role: "user_note",
            isSecret: false,
          },
        },
      },
      test_phrase: {
        title:
          "What phrase would you like to send through the form? Use the free-text field to enter it in your own words.",
        description: "Free text",
        _meta: {
          codex: {
            isOther: true,
            isSecret: false,
          },
        },
        type: "string",
        oneOf: [
          {
            const: "Use a sample (Recommended)",
            title: "Use a sample (Recommended)",
            description: "Send “Hello from the form” instead of typing a custom phrase.",
          },
          {
            const: "Skip the phrase",
            title: "Skip the phrase",
            description: "Leave this part of the response empty.",
          },
          {
            const: "None of the above",
            title: "None of the above",
            description: "Provide a different answer in the note field.",
          },
        ],
      },
      test_phrase_note: {
        type: "string",
        title: "Additional answer or note",
        _meta: {
          codex: {
            questionId: "test_phrase",
            role: "user_note",
            isSecret: false,
          },
        },
      },
    },
    required: ["reply_format", "test_phrase"],
  };
  const result = questionsFromSchema(schema);
  expect(result.map(({ id }) => id)).toEqual(Object.keys(schema.properties));
  for (const question of result) {
    const property = schema.properties[question.id as keyof typeof schema.properties];
    expect(question.title).toEqual(property.title);
    expect(question.required).toEqual(schema.required.includes(question.id));
  }
});

test("preserves every Claude probe schema field", () => {
  const schema = {
    type: "object",
    properties: {
      question_0: {
        type: "string",
        title: "Choice",
        description: "Which option do you prefer for this probe?",
        oneOf: [
          {
            const: "Option A",
            title: "Option A",
            description: "First choice",
          },
          {
            const: "Option B",
            title: "Option B",
            description: "Second choice",
          },
          {
            const: "Option C",
            title: "Option C",
            description: "Third choice",
          },
        ],
      },
      question_0_custom: {
        type: "string",
        title: "Other",
        description:
          "Type your own answer, or add a note to the option you chose above (optional).",
      },
      question_1: {
        type: "string",
        title: "Free text",
        description: "Any additional notes or free-text thoughts you'd like to share?",
        oneOf: [
          {
            const: "No notes",
            title: "No notes",
            description: "Nothing further to add",
          },
          {
            const: "Add notes",
            title: "Add notes",
            description: "Select Other to type your notes",
          },
        ],
      },
      question_1_custom: {
        type: "string",
        title: "Other",
        description:
          "Type your own answer, or add a note to the option you chose above (optional).",
      },
    },
  };
  const result = questionsFromSchema(schema);
  expect(result.map(({ id }) => id)).toEqual(Object.keys(schema.properties));
  for (const question of result) {
    const property = schema.properties[question.id as keyof typeof schema.properties];
    expect(question.title).toEqual(property.title);
    expect(question.required).toEqual(false);
  }
});
