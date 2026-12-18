// SPDX-License-Identifier: Apache-2.0

import type { CheckExecution, ProjectSnapshot, WorkItemChecks } from "@stintwork/core";
import { useEffect, useState } from "react";
import { CoreTextError, readResponseJson, useErrorText, useLanguage } from "./i18n/language";
import { LatestChecks } from "./LatestChecks";
import { PullRequestChecksPanel } from "./PullRequestChecksPanel";
import { Button } from "./ui/Button";

type ChecksItem = Pick<
  ProjectSnapshot["workItems"][number],
  | "slug"
  | "github"
  | "checkCommands"
  | "reviewEvidenceError"
  | "headCommit"
  | "checks"
  | "checkExecution"
  | "evidenceChangedPaths"
  | "merged"
  | "pullRequest"
  | "pullRequestChecks"
> &
  Partial<Pick<ProjectSnapshot["workItems"][number], "activeStint" | "stints">>;

export function ChecksPanel({
  item,
  shipPaused = false,
}: {
  item: ChecksItem;
  shipPaused?: boolean;
}) {
  const { t } = useLanguage();
  const [data, setData] = useState<WorkItemChecks | null>(null);
  const [error, setError] = useErrorText();
  const [busy, setBusy] = useState(false);
  const endpoint = `/api/work-items/${encodeURIComponent(item.slug)}/checks`;
  const execution = item.checkExecution !== undefined ? item.checkExecution : data?.checkExecution;
  const active = execution != null && execution.endedAt === null;
  const headCommit = item.headCommit ?? data?.headCommit;
  const results = item.checks ?? data?.checks ?? [];
  const evidence = {
    ...item,
    checks: results,
    checkCommands: item.checkCommands ?? data?.commands,
    headCommit,
    evidenceChangedPaths:
      item.evidenceChangedPaths ??
      (data?.headCommit === headCommit ? data?.evidenceChangedPaths : undefined),
  };

  useEffect(() => {
    if (item.merged) return;
    let disposed = false;
    let request: AbortController | undefined;
    async function load() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" });
        const body = await readResponseJson(response);
        if (!response.ok) throw new CoreTextError(body, t.review.checks.readError);
        if (!disposed && !controller.signal.aborted) {
          setData(body);
          setError("");
        }
      } catch (cause) {
        if (!disposed && !controller.signal.aborted)
          setError(cause instanceof Error ? cause : String(cause));
      }
    }
    setData(null);
    void load();
    const poll = setInterval(() => void load(), 5000);
    return () => {
      disposed = true;
      clearInterval(poll);
      request?.abort();
    };
  }, [endpoint, item.merged, t.review.checks.readError, setError]);

  async function action(cancel: boolean) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${endpoint}${cancel ? "/cancel" : ""}`, { method: "POST" });
      const body = await readResponseJson(response);
      if (!response.ok) throw new CoreTextError(body, t.review.checks.updateError);
      const next: CheckExecution = body.execution;
      setData((previous) =>
        previous ? { ...previous, checks: next.results, checkExecution: next } : previous,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="checks-panel">
      <PullRequestChecksPanel item={item} paused={shipPaused} />
      <p className="muted text-muted-foreground">
        {item.merged ? t.review.checks.shippedEvidence : t.review.checks.commandsExplanation}
      </p>
      {!item.merged && (
        <div className="checks-actions my-3 flex flex-wrap gap-2">
          <Button
            type="button"
            variant="primary"
            disabled={
              busy ||
              active ||
              !!item.activeStint ||
              item.stints?.some((stint) => stint.status === "running") ||
              !data?.commands.length
            }
            onClick={() => void action(false)}
          >
            {t.review.checks.run}
          </Button>
          {active && (
            <Button type="button" disabled={busy} onClick={() => void action(true)}>
              {t.review.checks.cancel}
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="warning text-attention-foreground">
          {error}
        </p>
      )}
      {!data && !error && !item.merged && (
        <p className="muted text-muted-foreground">{t.review.checks.reading}</p>
      )}
      {(data || results.length > 0 || item.merged) && <LatestChecks item={evidence} />}
    </div>
  );
}
