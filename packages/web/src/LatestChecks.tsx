// SPDX-License-Identifier: Apache-2.0
import {
  type CheckCommand,
  type CheckResult,
  evidenceStale,
  type ProjectSnapshot,
} from "@stintwork/core";
import { useEffect, useState } from "react";
import { type Catalog, en } from "./i18n/en";
import { useLanguage } from "./i18n/language";
import { shortHash } from "./short-id";
import { Badge } from "./ui/Badge";
import { CodeBlock } from "./ui/CodeBlock";
import { SegmentedProgress } from "./ui/SegmentedProgress";
import { AnimatedDisclosure } from "./work-item/timeline/AnimatedDisclosure";
import { formatDuration } from "./work-item/timeline/duration";
import { SystemEvent } from "./work-item/timeline/SystemEvent";

type Item = Pick<
  ProjectSnapshot["workItems"][number],
  | "merged"
  | "slug"
  | "github"
  | "headCommit"
  | "evidenceChangedPaths"
  | "checks"
  | "checkCommands"
  | "reviewEvidenceError"
>;

// The server appends its diagnostic as the last line. Never translate command output.
function excerptText(result: CheckResult, t: Catalog) {
  const { outputExcerpt, status } = result;
  if (status !== "failed" && status !== "cancelled") return outputExcerpt;
  const copy = t.review.checks;
  const start = outputExcerpt.lastIndexOf("\n") + 1;
  const last = outputExcerpt.slice(start);
  const original = outputExcerpt.slice(0, start);
  if (status === "cancelled") {
    return last === en.review.checks.interrupted && result.outputLength !== outputExcerpt.length
      ? original + copy.interrupted
      : outputExcerpt;
  }
  if (last === en.coreText["checks.worktreeChanged"])
    return original + t.coreText["checks.worktreeChanged"];
  const exit = /^Command exited with status (\d+|signal)\.$/.exec(last);
  if (!exit) return outputExcerpt;
  return original + (exit[1] === "signal" ? copy.signal : copy.exited(exit[1]));
}

function CheckOutput({ slug, result }: { slug: string; result: CheckResult }) {
  const { t } = useLanguage();
  const copy = t.review.checks;
  const { executionId, name, commit, status, outputExcerpt, outputLength } = result;
  const [output, setOutput] = useState<string | null>();
  const live = status === "running" || status === "pending";
  useEffect(() => {
    if (!executionId || live) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ name, commit, execution: executionId });
    void fetch(`/api/work-items/${encodeURIComponent(slug)}/checks/output?${query}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const text = response.ok ? await response.text() : null;
        if (!controller.signal.aborted) setOutput(text);
      })
      .catch(() => {
        if (!controller.signal.aborted) setOutput(null);
      });
    return () => controller.abort();
  }, [slug, executionId, live, name, commit]);

  if (live && !outputExcerpt) return <p>{copy.noOutput}</p>;
  if (output === "" && outputLength === 0 && status !== "cancelled")
    return <p>{copy.emptyOutput}</p>;
  if (!live && executionId && output === undefined) return <p>{copy.loadingOutput}</p>;
  const text = output || excerptText(result, t);
  let label = copy.unavailable;
  if (live) label = copy.excerpt;
  else if (output) {
    if (outputLength === undefined) label = copy.unverified;
    else if (status === "cancelled" || output.length !== outputLength) label = copy.partial;
    else label = copy.fullOutput(name);
  }
  return (
    <div role="log" aria-label={copy.output(name)} aria-live={live ? "polite" : "off"}>
      <p className="text-muted-foreground">{label}</p>
      {text && <CodeBlock className="my-1 max-h-60">{text}</CodeBlock>}
    </div>
  );
}

export function LatestChecks({ item }: { item: Item }) {
  const { t } = useLanguage();
  const copy = t.review.checks;
  const { checks = [], checkCommands } = item;
  const remaining = new Map(checks.map((check) => [check.name, check]));
  const rows = (checkCommands ?? []).map((command) => {
    const latest = remaining.get(command.name);
    const result = latest?.command === command.command ? latest : undefined;
    if (result) remaining.delete(command.name);
    return { command, result, configured: true };
  });
  const total = rows.length;
  const passedCount = rows.filter(
    ({ result }) => result?.status === "passed" && !evidenceStale(item, result.commit),
  ).length;
  const progress = `${passedCount} ${t.review.visualRefresh07.of} ${total} ${t.review.visualRefresh07.passing}`;
  for (const check of remaining.values())
    rows.push({ command: check, result: check, configured: false });
  const content = (
    <div className="my-3 w-full min-w-0 space-y-2 text-left text-sm wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!item.merged && <h3 className="font-medium">{copy.latest}</h3>}
        {!item.merged && total > 0 && (
          <span className="text-xs text-muted-foreground">{progress}</span>
        )}
      </div>
      {total > 0 && (
        <SegmentedProgress value={passedCount} total={total} label={progress} tone="success" />
      )}
      {item.reviewEvidenceError && <p className="text-attention-foreground">{copy.readError}</p>}
      {!checkCommands && !checks.length && !item.reviewEvidenceError && (
        <p>{copy.configurationUnknown}</p>
      )}
      {checkCommands?.length === 0 && <p>{copy.notConfigured}</p>}
      {total > 0 && !checks.length && <p>{copy.noEvidence}</p>}
      <CheckRows item={item} rows={rows} />
    </div>
  );
  return item.merged ? (
    <SystemEvent
      label={total > 0 ? `${copy.whenShipped} · ${progress}` : copy.whenShipped}
      warning={passedCount !== total}
    >
      {content}
    </SystemEvent>
  ) : (
    content
  );
}

export function CheckRows({
  item,
  rows,
  history,
}: {
  item: Item;
  rows: { command: CheckCommand; result?: CheckResult; configured?: boolean }[];
  history?: string;
}) {
  const { t } = useLanguage();
  const copy = t.review.checks;
  return (
    <ul aria-label={history ?? copy.latest} className="divide-y divide-border">
      {rows.map(({ command, result, configured }) => {
        const status = result?.status ?? "notRun";
        const stale = !history && result && evidenceStale(item, result.commit);
        const failed = status === "failed";
        const passing = status === "passed" && (history || configured) && !stale;
        const excerpt =
          failed &&
          result &&
          Array.from(excerptText(result, t).trimEnd().split("\n").slice(-4).join("\n"))
            .slice(-320)
            .join("");
        return (
          <li
            key={JSON.stringify([item.slug, command.name, command.command, result?.executionId])}
            className="space-y-1 py-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <strong className="whitespace-pre-wrap">{command.name}</strong>
              <Badge
                variant={
                  failed
                    ? "danger"
                    : passing
                      ? "success"
                      : status === "running"
                        ? "accent"
                        : "secondary"
                }
              >
                {copy.statuses[status]}
              </Badge>
              {result && (
                <>
                  {!history && !item.merged && (
                    <span className={stale ? "text-attention-foreground" : "text-muted-foreground"}>
                      {stale ? copy.stale : copy.current}
                    </span>
                  )}
                  {!history && !configured && (
                    <span className="text-attention-foreground">
                      {item.checkCommands ? copy.excluded : copy.configurationUnknown}
                    </span>
                  )}
                  <code title={result.commit} className="text-xs text-muted-foreground">
                    {shortHash(result.commit)}
                  </code>
                  {(result.durationMs > 0 || failed || status === "passed") && (
                    <span className="text-xs tabular-nums">
                      {formatDuration(result.durationMs, t)}
                    </span>
                  )}
                </>
              )}
            </div>
            {failed &&
              (excerpt ? (
                <div className="rounded-md bg-blocked-soft p-2 text-xs">
                  <p className="text-blocked-foreground">{copy.excerpt}</p>
                  <pre className="whitespace-pre-wrap wrap-anywhere">{excerpt}</pre>
                </div>
              ) : (
                <p>{copy.noExcerpt}</p>
              ))}
            <AnimatedDisclosure label={copy.commandOutput(command.name)} className="text-xs">
              <code className="block whitespace-pre-wrap py-1">{command.command}</code>
              {result && <CheckOutput key={status} slug={item.slug} result={result} />}
            </AnimatedDisclosure>
          </li>
        );
      })}
    </ul>
  );
}
