// SPDX-License-Identifier: Apache-2.0
import type { StintEvent } from "@stintwork/core";
import { useRef, useState } from "react";
import { useLanguage } from "../../i18n/language";
import { PermissionDetails } from "../../PermissionDetails";
import { Dialog, DialogContent, DialogTitle } from "../../ui/Dialog";
import { permissionSubject } from "../permission-subject";
import { PendingPermissionRow } from "./PendingPermissionRow";
import { usePermissionAnswer } from "./usePermissionAnswer";

export function PendingPermissionStep({
  stintId,
  request,
  tool,
  agent,
  arrived: _arrived = false,
}: {
  stintId: string;
  request: Extract<StintEvent, { type: "permission_request" }>;
  tool?: Extract<StintEvent, { type: "tool_call" }>;
  agent: string;
  arrived?: boolean;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const { state, error, answer } = usePermissionAnswer(stintId, request);
  const root = useRef<HTMLDivElement>(null);
  if (submitted)
    return (
      <div data-permission-result>
        <p role="status">
          {t.stints.permissionAnswered}{" "}
          {request.options.find((option) => option.optionId === submitted)?.name ?? submitted}
        </p>
      </div>
    );
  return (
    <div ref={root}>
      <PendingPermissionRow
        requestId={request.requestId}
        requestKey={`permission:${JSON.stringify([stintId, request.logicalRequestId ?? request.requestId])}`}
        disabled={"binding" in request && request.binding === "reconnecting"}
        agent={agent}
        subject={permissionSubject(request, tool)}
        kind={
          ["execute", "shell"].includes(tool?.kind ?? request.kind ?? "")
            ? "command"
            : ["edit", "read", "write"].includes(tool?.kind ?? request.kind ?? "")
              ? "file"
              : "other"
        }
        state={state}
        error={error}
        options={[]}
        onAnswer={(optionId) => {
          void answer(optionId).then((ok) => {
            if (ok) setSubmitted(optionId);
          });
        }}
        onDetails={undefined}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent onKeyDown={(event) => event.stopPropagation()}>
          <DialogTitle>{t.conversation.approvalShowDetails}</DialogTitle>
          <PermissionDetails details={request.details} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
