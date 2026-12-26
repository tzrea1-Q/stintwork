// SPDX-License-Identifier: Apache-2.0
import { type CheckResult, failureLine } from "@stintwork/core";
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CheckOutput } from "../../LatestChecks";
import { Button } from "../../ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../ui/Dialog";
import type { DrawerState } from "../useDrawerState";

export function ApproveFailedChecks({
  open,
  onOpenChange,
  checks,
  slug,
  total,
  findings,
  busy,
  error,
  t,
  onApprove,
  onRun,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  checks: CheckResult[];
  slug: string;
  total: number;
  findings: number;
  busy: boolean;
  error: string;
  t: DrawerState["t"];
  onApprove: (reason: string) => void;
  onRun: () => void;
}) {
  const [reason, setReason] = useState<number>();
  const [details, setDetails] = useState("");
  const detailRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (open) {
      setReason(undefined);
      setDetails("");
    }
  }, [open]);
  useEffect(() => {
    if (reason === 3) detailRef.current?.focus();
  }, [reason]);
  const labels = t.conversation.closeStage;
  const valid = reason !== undefined && (reason !== 3 || !!details.trim());
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent
        className="space-y-4"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <div>
          <DialogTitle className="text-xl font-medium">{labels.failedTitle}</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-muted-foreground">
            {labels.failedSummary(
              checks.length,
              total,
              checks.map((check) => check.name).join(", "),
            )}
          </DialogDescription>
        </div>
        <ul className="max-h-40 overflow-y-auto rounded-lg border border-border divide-y divide-border wrap-anywhere">
          {checks.map((check) => (
            <li key={check.name}>
              <details className="group">
                {/* biome-ignore lint/a11y/useSemanticElements: summary is the native details control */}
                <summary
                  role="button"
                  className="flex cursor-pointer items-center gap-2 px-3 py-2"
                  aria-disabled={busy}
                  onClick={(event) => {
                    if (busy) event.preventDefault();
                  }}
                >
                  <span className="min-w-0 flex-1">
                    <strong className="text-sm font-medium">{check.name}</strong>
                    <span className="block font-mono text-xs text-muted-foreground">
                      {failureLine(check)}
                      {check.retry?.status === "failed" && ` · ${t.review.checks.retryFailed}`}
                    </span>
                  </span>
                  <ChevronDown className="size-4 shrink-0 group-open:rotate-180" />
                </summary>
                {check.retry ? (
                  <div className="mx-3 mb-2 text-xs">
                    <p>{t.review.checks.retry}</p>
                    <CheckOutput slug={slug} result={check} attempt="retry" />
                    <p>{t.review.checks.firstRun}</p>
                    <CheckOutput slug={slug} result={check} attempt="first" />
                  </div>
                ) : (
                  <div className="mx-3 mb-2 text-xs">
                    <CheckOutput slug={slug} result={check} />
                  </div>
                )}
              </details>
            </li>
          ))}
        </ul>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid && reason !== undefined)
              onApprove(
                reason === 3
                  ? details.trim()
                  : labels.failedReasons[reason] + (details.trim() ? ` — ${details.trim()}` : ""),
              );
          }}
        >
          <fieldset disabled={busy} className="grid gap-2">
            <legend className="text-sm font-medium">{labels.failedWhy}</legend>
            {labels.failedReasons.map((text, index) => (
              <label key={text} className="flex gap-2 text-sm">
                <input
                  type="radio"
                  className="accent-primary"
                  name="failed-check-reason"
                  checked={reason === index}
                  onChange={() => setReason(index)}
                />
                {text}
              </label>
            ))}
            {reason !== undefined && (
              <label className="grid gap-1">
                {reason === 3 ? labels.failedOtherDetails : labels.failedDetails}
                <textarea
                  ref={detailRef}
                  className="min-h-20 rounded-sm border border-border bg-background p-2"
                  value={details}
                  onChange={(event) => setDetails(event.target.value)}
                />
              </label>
            )}
          </fieldset>
          <p className="text-xs text-muted-foreground">{labels.failedEffect(findings)}</p>
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" disabled={busy} onClick={() => onOpenChange(false)}>
              {t.review.findings.cancel}
            </Button>
            <Button type="submit" variant="outline" disabled={busy || !valid}>
              {busy ? labels.approvingAnyway : labels.approveAnyway}
            </Button>
            <Button type="button" variant="primary" disabled={busy} onClick={onRun}>
              {t.review.findings.runAgain}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
