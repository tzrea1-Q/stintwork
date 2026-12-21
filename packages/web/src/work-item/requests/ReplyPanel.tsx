// SPDX-License-Identifier: Apache-2.0

import { gateReadiness, type Stint } from "@stintwork/core";
import { MessageCircle } from "lucide-react";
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
import { MessageExcerpt } from "./MessageExcerpt";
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
      <MessageExcerpt stint={stint} label={t.conversation.viewFullMessage} />
    </div>
  );
}
