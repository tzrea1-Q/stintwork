// SPDX-License-Identifier: Apache-2.0

import type { MemoryProposalAttentionItem } from "@stintwork/core";
import { FileText } from "lucide-react";
import { useState } from "react";
import { CoreTextError, readResponseJson, useLanguage } from "./i18n/language";
import { Button } from "./ui/Button";
import { Card, CardContent, CardHeader } from "./ui/Card";
import { CodeBlock } from "./ui/CodeBlock";
import { IconChip } from "./ui/IconChip";
import { Disclosure } from "./ui/Disclosure";

export function MemoryProposal({
  item,
  onError,
  onSuccess,
  variant = "card",
  showDetails = true,
  collapsibleDiff = false,
  requestPanel = false,
}: {
  item: MemoryProposalAttentionItem;
  onError: (reason: string | Error) => void;
  onSuccess?: () => void;
  variant?: "card" | "inline";
  showDetails?: boolean;
  collapsibleDiff?: boolean;
  requestPanel?: boolean;
}) {
  const { t } = useLanguage();
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  let inHunk = false;
  let offset = 0;
  const diffLines = item.diff.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  async function decide(status: "accepted" | "rejected") {
    setSending(true);
    onError("");
    try {
      const response = await fetch(
        `/api/work-items/${encodeURIComponent(item.workItem)}/memory-proposals/decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: item.id, status, reason: "" }),
        },
      );
      if (!response.ok) {
        const body = await readResponseJson(response);
        throw new CoreTextError(body, t.review.memory.error);
      }
      setSubmitted(true);
      onSuccess?.();
    } catch (error) {
      onError(
        error instanceof CoreTextError && error.reasonMessage !== undefined
          ? error
          : error instanceof Error
            ? error.message
            : t.review.memory.error,
      );
    } finally {
      setSending(false);
    }
  }
  const content = (
    <>
      {showDetails && <p>{item.details}</p>}
      <p className="muted text-muted-foreground">{t.review.memory.rejectWarning}</p>
      {collapsibleDiff ? (
        <Disclosure label={t.review.memory.diff(item.path)}>
          <section aria-label={t.review.memory.diff(item.path)}>
            <CodeBlock className="permission-details">
              <code className="block min-w-max">
                {diffLines.map((line) => {
                  offset += line.length;
                  if (line.startsWith("diff --git ")) inHunk = false;
                  if (line.startsWith("@@ ")) inHunk = true;
                  const kind =
                    inHunk && line.startsWith("+")
                      ? "added"
                      : inHunk && line.startsWith("-")
                        ? "removed"
                        : undefined;
                  return (
                    <span
                      key={offset}
                      data-diff-kind={kind}
                      className={`block ${kind === "added" ? "bg-success-soft text-success-foreground" : kind === "removed" ? "bg-destructive/10 text-destructive" : ""}`}
                    >
                      {line}
                    </span>
                  );
                })}
              </code>
            </CodeBlock>
          </section>
        </Disclosure>
      ) : (
        <section aria-label={t.review.memory.diff(item.path)}>
          <CodeBlock className="permission-details">
            <code className="block min-w-max">
              {diffLines.map((line) => {
                offset += line.length;
                if (line.startsWith("diff --git ")) inHunk = false;
                if (line.startsWith("@@ ")) inHunk = true;
                const kind =
                  inHunk && line.startsWith("+")
                    ? "added"
                    : inHunk && line.startsWith("-")
                      ? "removed"
                      : undefined;
                return (
                  <span
                    key={offset}
                    data-diff-kind={kind}
                    className={`block ${kind === "added" ? "bg-success-soft text-success-foreground" : kind === "removed" ? "bg-destructive/10 text-destructive" : ""}`}
                  >
                    {line}
                  </span>
                );
              })}
            </code>
          </CodeBlock>
        </section>
      )}
      <div
        data-request-actions={requestPanel ? "" : undefined}
        className={`stint-permission-actions flex flex-wrap gap-2 [&_span]:text-xs ${requestPanel ? "sticky bottom-0 z-10 border-t border-border bg-card py-2" : ""}`}
      >
        <Button
          type="button"
          variant="primary"
          disabled={sending || submitted}
          onClick={() => void decide("accepted")}
        >
          {t.review.memory.accept}
        </Button>
        <Button
          type="button"
          disabled={sending || submitted}
          onClick={() => void decide("rejected")}
        >
          {t.review.memory.reject}
        </Button>
      </div>
      {submitted && <p role="status">{t.review.memory.recorded}</p>}
    </>
  );
  if (variant === "inline") return content;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center gap-3">
        <IconChip icon={FileText} tone="attention" />
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{t.review.memory.label}</p>
          <h4 className="break-all font-mono font-semibold">{item.path}</h4>
        </div>
      </CardHeader>
      <CardContent>{content}</CardContent>
    </Card>
  );
}
