// SPDX-License-Identifier: Apache-2.0
import {
  type CheckCommand,
  type CheckExecution,
  type CheckResult,
  evidenceStale,
  type ProjectSnapshot,
} from "@stintwork/core";
import { CheckCircle2, CircleAlert, CircleMinus, LoaderCircle } from "lucide-react";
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

export function ChecksLine({
  item,
  execution,
  history,
}: {
  item: Item;
  execution: CheckExecution;
  history?: boolean;
}) {
  const { t } = useLanguage();
  const copy = t.review.checks;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (execution.endedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [execution.endedAt]);
  const results = execution.results;
  const failed = results.filter((result) => result.status === "failed");
  const notRun = results.filter((result) => result.status === "not-run").length;
  const passed = results.filter((result) => result.status === "passed").length;
  const done = results.filter((result) => !["pending", "running"].includes(result.status)).length;
  const running = !execution.endedAt;
  const current = results.find((result) => result.status === "running");
  const stale = evidenceStale(item, execution.commit);
  const duration = execution.endedAt
    ? Date.parse(execution.endedAt) - Date.parse(execution.startedAt)
    : now - Date.parse(execution.startedAt);
  const names =
    failed
      .slice(0, 3)
      .map((result) => result.name)
      .join(", ") + (failed.length > 3 ? ` +${failed.length - 3}` : "");
  const rows = [...results].sort(
    (a, b) => Number(b.status === "failed") - Number(a.status === "failed"),
  );
  const summary = running
    ? current?.retry?.status === "running"
      ? copy.lineRetrying(done, results.length, current.name)
      : copy.lineRunning(done, results.length, current?.name ?? "")
    : failed.length
      ? copy.lineFailed(failed.length)
      : passed === results.length
        ? copy.linePassed(passed, results.length)
        : `${copy.linePassed(passed, results.length)}${results.length - passed - notRun ? ` · ${copy.lineCancelled(results.length - passed - notRun)}` : ""}`;
  const retryCount = results.filter((result) => result.retry?.status === "passed").length;
  const retryNote = retryCount ? copy.linePassedOnRetry(retryCount) : "";
  const displaySummary =
    summary +
    (!running && notRun ? ` · ${copy.lineNotRun(notRun)}` : "") +
    (retryNote ? ` · ${retryNote}` : "");
  const suffix = ` · ${shortHash(execution.commit)} · ${formatDuration(duration, t)}${stale ? ` · ${copy.lineOutdated}` : ""}`;
  const fullLine = `${copy.line} · ${displaySummary}${failed.length && !running ? ` · ${names}` : ""}${suffix}`;
  return (
    <SystemEvent
      label={
        <span
          data-checks-line
          className="flex min-w-0 items-center whitespace-nowrap"
          title={fullLine}
        >
          <span className="mr-2 shrink-0" aria-hidden="true">
            {running ? (
              <LoaderCircle aria-hidden="true" className="size-icon-sm" />
            ) : failed.length ? (
              <CircleAlert aria-hidden="true" className="size-icon-sm text-destructive" />
            ) : passed === results.length ? (
              <CheckCircle2 aria-hidden="true" className="size-icon-sm" />
            ) : (
              <CircleMinus aria-hidden="true" className="size-icon-sm" />
            )}
          </span>
          <span
            className={failed.length && !running ? "shrink-0" : "min-w-0 truncate"}
            data-truncate
            title={fullLine}
          >
            {copy.line} ·{" "}
            <span className={failed.length && !running ? "text-destructive" : undefined}>
              {displaySummary}
            </span>
          </span>
          {failed.length > 0 && !running && (
            <>
              <span className="shrink-0"> · </span>
              <span className="min-w-0 truncate" data-truncate title={fullLine}>
                {names}
              </span>
            </>
          )}
          <span className="shrink-0">{suffix}</span>
        </span>
      }
    >
      <CheckRows
        item={item}
        history={history ? copy.line : undefined}
        rows={rows.map((result) => ({ command: result, result, configured: true }))}
      />
    </SystemEvent>
  );
}

// The server appends its diagnostic as the last line. Never translate command output.
function excerptText(result: CheckResult, t: Catalog) {
  const { status } = result;
  const outputExcerpt = result.outputExcerpt ?? "";
  if (status !== "failed" && status !== "cancelled") return outputExcerpt;
  const copy = t.review.checks;
  const start = outputExcerpt.lastIndexOf("\n") + 1;
  const last = outputExcerpt.slice(start);
  const original = outputExcerpt.slice(0, start);
  if (last === en.coreText["checks.worktreeChanged"])
    return original + t.coreText["checks.worktreeChanged"];
  if (status === "cancelled") {
    return last === en.review.checks.interrupted && result.outputLength !== outputExcerpt.length
      ? original + copy.interrupted
      : outputExcerpt;
  }
  const exit = /^Command exited with status (\d+|signal)\.$/.exec(last);
  if (!exit) return outputExcerpt;
  return original + (exit[1] === "signal" ? copy.signal : copy.exited(exit[1]));
}

export function CheckOutput({
  slug,
  result,
  attempt,
}: {
  slug: string;
  result: CheckResult;
  attempt?: "first" | "retry";
}) {
  const { t } = useLanguage();
  const copy = t.review.checks;
  const { executionId, name, commit, status } = result;
  const selected = attempt === "retry" && result.retry ? result.retry : result;
  const { outputLength } = selected;
  const outputExcerpt = selected.outputExcerpt ?? "";
  const [output, setOutput] = useState<string | null>();
  const live =
    (status === "running" || status === "pending") && !(attempt === "first" && result.retry);
  useEffect(() => {
    if (!executionId || live) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ name, commit, execution: executionId });
    if (attempt) query.set("attempt", attempt);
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
  }, [slug, executionId, live, name, commit, attempt]);

  if (live && !outputExcerpt) return <p>{copy.noOutput}</p>;
  if (output === "" && outputLength === 0 && status !== "cancelled")
    return <p>{copy.emptyOutput}</p>;
  if (!live && executionId && output === undefined) return <p>{copy.loadingOutput}</p>;
  const text = output || excerptText({ ...result, ...selected }, t);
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
      label={
        total > 0
          ? `${copy.whenShipped} · ${progress}${rows.some(({ result }) => result?.retry?.status === "passed") ? ` · ${copy.passedOnRetry}` : ""}`
          : copy.whenShipped
      }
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
        const showExcerpt = failed || result?.notRun === "command-missing";
        const excerpt =
          showExcerpt &&
          result &&
          Array.from(
            (result.retry?.status === "failed"
              ? excerptText({ ...result, ...result.retry }, t)
              : excerptText(result, t)
            )
              .trimEnd()
              .split("\n")
              .slice(-4)
              .join("\n"),
          )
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
              {result?.retry && (
                <span className="text-xs text-muted-foreground">
                  {result.retry.status === "passed"
                    ? copy.passedOnRetry
                    : result.retry.status === "running"
                      ? copy.retrying
                      : result.retry.status === "failed"
                        ? copy.retryFailed
                        : null}
                </span>
              )}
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
            {result?.notRun === "worktree-changed" && <p>{copy.notRunReason}</p>}
            {result?.notRun === "command-missing" && (
              <p>
                {result.missingCommand
                  ? copy.commandMissing(result.missingCommand)
                  : copy.checkStartFailed}
              </p>
            )}
            {showExcerpt &&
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
              {result?.retry
                ? (result.retry.status === "failed"
                    ? (["retry", "first"] as const)
                    : (["first", "retry"] as const)
                  ).map((attempt) => (
                    <div key={attempt}>
                      <p>
                        {attempt === "first" ? copy.firstRun : copy.retry} ·{" "}
                        {formatDuration(
                          attempt === "first"
                            ? result.retry!.firstDurationMs
                            : result.retry!.durationMs,
                          t,
                        )}
                      </p>
                      {attempt === "retry" && (
                        <code className="block whitespace-pre-wrap py-1">
                          {result.retry!.command}
                        </code>
                      )}
                      <CheckOutput slug={item.slug} result={result} attempt={attempt} />
                    </div>
                  ))
                : result && <CheckOutput key={status} slug={item.slug} result={result} />}
            </AnimatedDisclosure>
          </li>
        );
      })}
    </ul>
  );
}
