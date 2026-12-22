// SPDX-License-Identifier: Apache-2.0
import { MessageCircle } from "lucide-react";
import { gateReadiness, type Stint } from "@stintwork/core";
import { agentName } from "../../agent-name";
import { renderCoreText } from "../../i18n/language";
import { stageName } from "../../i18n/workflow-names";
import { Button } from "../../ui/Button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/DropdownMenu";
import type { DrawerState } from "../useDrawerState";
import { unmetStageConditions } from "./queue";

export function ReplyPanel({
  state,
  stint,
  onApprove,
  pager,
}: {
  state: DrawerState;
  stint: Stint;
  onApprove?: () => void;
  pager?: React.ReactNode;
}) {
  const { item, t } = state;
  const name = agentName(stint.agent, state.agents);
  const condition = unmetStageConditions(gateReadiness(item, state.workflows))[0];
  const missing =
    state.stage?.gate === "tickets" && item.tickets.length === 0
      ? t.conversation.noTicketsYet
      : condition
        ? renderCoreText(condition.label, condition.label.text, t)
        : "";
  const stageIndex = state.workflow.stages.findIndex((stage) => stage.id === item.stage);
  const nextStage = state.workflow.stages[stageIndex + 1];
  const message = [...stint.events].reverse().find((event) => event.type === "message");
  // ponytail: simple inline Markdown only; use a Markdown AST for nested formatting.
  const excerpt =
    message?.type === "message"
      ? message.text
          .trim()
          .split(/\n\s*\n/)
          .at(-1)
          ?.replace(/!?\[([^\]]+)\]\([^)]*\)/g, "$1")
          .replace(/(^|\s)[#>*_`~]+/g, "$1")
          .replace(/[*_`~]+/g, "")
      : "";
  return (
    <div data-reply-panel className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 items-start gap-2">
        <MessageCircle aria-hidden="true" className="size-4 shrink-0" />
        <p className="min-w-0 flex-1">
          {t.conversation.replyWaiting(name)}
          {missing && ` · ${missing}`}
        </p>
        {pager}
        {onApprove && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline">
                {t.conversation.replyMore}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top">
              <DropdownMenuItem onSelect={onApprove}>
                {t.conversation.closeStage.title(
                  nextStage ? stageName(state.workflow, nextStage, t) : "",
                )}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {excerpt && (
        <blockquote
          title={excerpt}
          className="line-clamp-4 whitespace-pre-wrap text-base text-foreground"
        >
          “{excerpt}”
        </blockquote>
      )}
      {message?.type === "message" && (
        <button
          type="button"
          className="self-start underline"
          onClick={() => {
            const row = document.getElementById(`message-${stint.id}-${message.id}`);
            row?.scrollIntoView({ block: "center" });
            row?.focus({ preventScroll: true });
          }}
        >
          {t.conversation.viewFullMessage}
        </button>
      )}
    </div>
  );
}
