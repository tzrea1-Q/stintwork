// SPDX-License-Identifier: Apache-2.0
import type { StintEvent } from "@stintwork/core";

// Shape emitted by claude-agent-acp 0.88.0 for a non-AIR ExitPlanMode request.
const plan = "### Proposed plan\n\n- Update the decision.\n";
export const claudePlan: Extract<StintEvent, { type: "permission_request" }> = {
  type: "permission_request",
  requestId: "claude-plan",
  toolCallId: "toolu_plan",
  kind: "switch_mode",
  title: "Approve Plan",
  details: JSON.stringify({
    toolCallId: "toolu_plan",
    name: "ExitPlanMode",
    status: "pending",
    rawInput: { plan },
    title: "Approve Plan",
    kind: "switch_mode",
    content: [{ type: "content", content: { type: "text", text: plan } }],
  }),
  automatic: false,
  options: [
    {
      optionId: "exit-plan-clear-auto",
      name: "Yes, clear context (22% used) and use auto mode",
      kind: "allow_always",
    },
    { optionId: "exit-plan-auto", name: "Yes, and use auto mode", kind: "allow_always" },
    { optionId: "exit-plan-bypass", name: "Yes, and bypass permissions", kind: "allow_always" },
    { optionId: "exit-plan-default", name: "Yes, manually approve edits", kind: "allow_once" },
    { optionId: "reject", name: "No, keep planning", kind: "reject_once" },
  ],
};
