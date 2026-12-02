<!-- SPDX-License-Identifier: Apache-2.0 -->
# Structured agent questions: ACP probe, 2026-12-02

The coordinator ran the probe on macOS arm64, Node v22.22.3, using SDK 1.7.0 and existing authentication. The fixture was a disposable git repository. The probe advertises form elicitation and automatically answers with first options and placeholder text. Results are observations of these particular runs, not a general compatibility guarantee. The run summaries and JSONL are local, gitignored evidence under `spikes/acp-probe/runs/`.

The Codex adapter was `@agentclientprotocol/codex-acp` 2.1.1. The coordinator identified Codex as 0.172, but the recorded runtime identifies the bundled launcher and native executable as **0.159.3** (`codex-cli 0.159.3`); the initial bundled runs do not establish 0.172 behavior. Subsequent installed runs below explicitly verified 0.172.0. Claude used `@agentclientprotocol/claude-agent-acp` 0.88.0, Claude Agent SDK 0.3.293, and installed Claude Code 2.1.332 (the SDK advertises bundled CLI 2.1.293). Lock SHA-256: `5fbc826bdc5a105c27be8e538fdf2aae700a266e36c23152cb508ba31fca949a`.

Commands from the repository root:

```sh
node spikes/acp-probe/probe.mjs --agent codex --scenario questions --question-variant default
node spikes/acp-probe/probe.mjs --agent codex --scenario questions --question-variant plan
node spikes/acp-probe/probe.mjs --agent claude --scenario questions --question-variant default
node spikes/acp-probe/probe.mjs --agent codex --scenario questions --question-variant plan-edit
node spikes/acp-probe/probe.mjs --agent codex --scenario questions --question-variant plan-then-default
```

- `09-49-29-839Z-codex`: default collaboration mode sent no form request; the reply said the structured tool was unavailable in Default mode. It ended normally.
- `09-50-29-430Z-codex`: after `session/set_config_option` selected `collaboration_mode=plan`, an `elicitation/create` form reached the client and the agent described the automatic selections in its reply.
- `09-51-19-366Z-claude`: default mode sent an `elicitation/create` form; the agent acknowledged the automatic selections.
- `09-56-17-742Z-codex`: Plan mode did not immediately edit. It requested permission with kind `switch_mode`, title `Implement this plan?`, Markdown in `toolCall.rawInput.plan`, and options `implement_plan` (`allow_once`) and `revise_plan` (`reject_once`). The probe automatically selected `implement_plan`; the agent then wrote the file. Revise was not exercised.
- `09-57-45-184Z-codex`: after a form question, switching `collaboration_mode` to `default` returned successfully, but the edit turn hit 429 and did not verify behavior. `09-58-53-367Z-codex` also hit 429, including on the question turn. The returned stop reason and probe status are not evidence that the edit succeeded.

## Installed Codex 0.172.0 follow-up

The coordinator reran with `CODEX_PATH=/Users/tzrea1/.codex/packages/standalone/releases/0.172.0-aarch64-apple-darwin/bin/codex` (the executable version output was `codex-cli 0.172.0`), retaining codex-acp 2.1.1. The commands were:

```sh
CODEX_PATH=/Users/tzrea1/.codex/packages/standalone/releases/0.172.0-aarch64-apple-darwin/bin/codex node spikes/acp-probe/probe.mjs --agent codex --scenario questions --question-variant default --timeout-sec 240
CODEX_PATH=/Users/tzrea1/.codex/packages/standalone/releases/0.172.0-aarch64-apple-darwin/bin/codex node spikes/acp-probe/probe.mjs --agent codex --scenario questions --question-variant plan --timeout-sec 240
```

- `2026-12-02T10-12-23-870Z-codex`: default timed out after 240 seconds without a question; this does not establish a completed-turn behavior.
- `2026-12-02T10-16-24-543Z-codex`: Plan produced a form question and completed with `end_turn`.


## Exact observed request parameters

These full `elicitation/create` params are copied from the corresponding summaries. Session and tool-call IDs identify the individual runs; they are not stable across runs.

### Codex Plan

```json
{
  "sessionId": "01a23629-afe4-7f73-8281-5889cd71e1eb",
  "toolCallId": "call_1lCEEE95wHNcGx22CVmbmP5L",
  "mode": "form",
  "message": "Codex needs your input to continue.",
  "requestedSchema": {
    "type": "object",
    "properties": {
      "reply_format": {
        "title": "How would you like me to acknowledge your response?",
        "description": "Reply format",
        "_meta": {
          "codex": {
            "isOther": true,
            "isSecret": false
          }
        },
        "type": "string",
        "oneOf": [
          {
            "const": "Echo my answers (Recommended)",
            "title": "Echo my answers (Recommended)",
            "description": "I’ll repeat what I received so you can check both inputs."
          },
          {
            "const": "Confirm receipt",
            "title": "Confirm receipt",
            "description": "I’ll acknowledge your response without repeating it."
          },
          {
            "const": "None of the above",
            "title": "None of the above",
            "description": "Provide a different answer in the note field."
          }
        ]
      },
      "reply_format_note": {
        "type": "string",
        "title": "Additional answer or note",
        "_meta": {
          "codex": {
            "questionId": "reply_format",
            "role": "user_note",
            "isSecret": false
          }
        }
      },
      "test_phrase": {
        "title": "What phrase would you like to send through the form? Use the free-text field to enter it in your own words.",
        "description": "Free text",
        "_meta": {
          "codex": {
            "isOther": true,
            "isSecret": false
          }
        },
        "type": "string",
        "oneOf": [
          {
            "const": "Use a sample (Recommended)",
            "title": "Use a sample (Recommended)",
            "description": "Send “Hello from the form” instead of typing a custom phrase."
          },
          {
            "const": "Skip the phrase",
            "title": "Skip the phrase",
            "description": "Leave this part of the response empty."
          },
          {
            "const": "None of the above",
            "title": "None of the above",
            "description": "Provide a different answer in the note field."
          }
        ]
      },
      "test_phrase_note": {
        "type": "string",
        "title": "Additional answer or note",
        "_meta": {
          "codex": {
            "questionId": "test_phrase",
            "role": "user_note",
            "isSecret": false
          }
        }
      }
    },
    "required": [
      "reply_format",
      "test_phrase"
    ]
  },
  "_meta": {
    "codex": {
      "autoResolutionMs": null
    }
  }
}
```

### Claude default

```json
{
  "mode": "form",
  "sessionId": "c36799e2-9344-4259-aa19-1e0de54ec14f",
  "toolCallId": "toolu_01Pyq1SSNgF6LmDjQX2Uqhaw",
  "message": "Please answer the following questions.",
  "requestedSchema": {
    "type": "object",
    "properties": {
      "question_0": {
        "type": "string",
        "title": "Choice",
        "description": "Which option do you prefer for this probe?",
        "oneOf": [
          {
            "const": "Option A",
            "title": "Option A",
            "description": "First choice"
          },
          {
            "const": "Option B",
            "title": "Option B",
            "description": "Second choice"
          },
          {
            "const": "Option C",
            "title": "Option C",
            "description": "Third choice"
          }
        ]
      },
      "question_0_custom": {
        "type": "string",
        "title": "Other",
        "description": "Type your own answer, or add a note to the option you chose above (optional)."
      },
      "question_1": {
        "type": "string",
        "title": "Free text",
        "description": "Any additional notes or free-text thoughts you'd like to share?",
        "oneOf": [
          {
            "const": "No notes",
            "title": "No notes",
            "description": "Nothing further to add"
          },
          {
            "const": "Add notes",
            "title": "Add notes",
            "description": "Select Other to type your notes"
          }
        ]
      },
      "question_1_custom": {
        "type": "string",
        "title": "Other",
        "description": "Type your own answer, or add a note to the option you chose above (optional)."
      }
    }
  }
}
```

## Limits

The fake-agent selftest only checks the harness. The automatic answers are not a human usability test. These runs do not prove other versions, platforms, models, modes, URL elicitation, multi-select behavior, cancellation, restart recovery, or the rejected-plan path. The Plan-to-default follow-up remains unverified due to rate limiting. Real-agent runs were performed by the coordinator outside the sandbox; this record does not infer behavior from adapter source.
