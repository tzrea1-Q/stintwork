// SPDX-License-Identifier: Apache-2.0
import type { StintEvent } from "@stintwork/core";
import { useEffect, useRef, useState } from "react";
import { PermissionDetails } from "../../PermissionDetails";
import { useLanguage } from "../../i18n/language";
import { Dialog, DialogContent, DialogTitle } from "../../ui/Dialog";
import { permissionSubject } from "../permission-subject";
import { PendingPermissionRow } from "./PendingPermissionRow";
import { usePermissionAnswer } from "./usePermissionAnswer";

export function PendingPermissionStep({
  stintId,
  request,
  tool,
  agent,
  arrived = false,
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
  useEffect(() => {
    const row = root.current?.querySelector<HTMLElement>("[data-permission-id]");
    if (row?.dataset.permissionId !== request.requestId) return;
    row.scrollIntoView?.({ block: "nearest" });
    const composer = document.querySelector<HTMLTextAreaElement>("[data-composer-reply]");
    if (
      arrived &&
      request.binding !== "reconnecting" &&
      composer &&
      !composer.value &&
      document.activeElement === document.body &&
      !document.querySelector(
        'dialog[open], [role="dialog"]:not([data-state="closed"]), [role="menu"]:not([data-state="closed"]), [data-radix-popper-content-wrapper]',
      )
    )
      row
        ?.querySelector<HTMLButtonElement>("[data-permission-primary]")
        ?.focus({ preventScroll: true });
  }, [request.requestId, request.binding, arrived]);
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
        options={request.options.map((option) => ({
          id: option.optionId,
          label: option.name,
          kind: option.kind.replaceAll("_", "-"),
        }))}
        onAnswer={(optionId) => {
          void answer(optionId).then((ok) => {
            if (ok) setSubmitted(optionId);
          });
        }}
        onDetails={request.details ? () => setOpen(true) : undefined}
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
