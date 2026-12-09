// SPDX-License-Identifier: Apache-2.0
// Schemas captured by the 2026-12-02 ACP probe.
export const codexSchema = {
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
} as const;
export const claudeSchema = {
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
      description: "Type your own answer, or add a note to the option you chose above (optional).",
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
      description: "Type your own answer, or add a note to the option you chose above (optional).",
    },
  },
} as const;
