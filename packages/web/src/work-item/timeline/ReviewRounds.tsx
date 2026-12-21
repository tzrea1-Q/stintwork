// SPDX-License-Identifier: Apache-2.0
import {
  evidenceStale,
  hasUnresolvedHandoff,
  latestReviewStint,
  type ReviewFindings,
  type StintSummary,
} from "@stintwork/core";
import type { ReactNode } from "react";
import { eventError } from "../../i18n/language";
import { CheckRows } from "../../LatestChecks";
import { findingDecision, findingTone, ReportDetails } from "../../ReviewFindings";
import { shortHash } from "../../short-id";
import { Badge } from "../../ui/Badge";
import { reviewProgress } from "../requests/ReviewRound";
import type { DrawerState } from "../useDrawerState";

type Round = { number: number; stints: StintSummary[] };
type Reference = { round: number; number: number; anchor: string };

export function reviewRounds(stints: StintSummary[], current: boolean) {
  const rounds: Round[] = [];
  const reviews = new Map<string, Round>();
  const fixes = new Map<string, Round>();
  const references = new Map<string, Reference>();
  const reReviewed = new Set<string>();
  for (const stint of stints) {
    const fix = stint.kind === "fix";
    const { automaticFix, reReview } = stint.cause ?? {};
    let round = fix
      ? automaticFix && reviews.get(automaticFix.reviewStintId)
      : reReview && fixes.get(reReview.fixStintId);
    if (round && !fix && reReview) reReviewed.add(reReview.fixStintId);
    if (!round) {
      round = { number: rounds.length + 1, stints: [] };
      rounds.push(round);
    }
    round.stints.push(stint);
    (fix ? fixes : reviews).set(stint.id, round);
    if (!fix) {
      for (const finding of stint.findings?.findings ?? []) {
        references.set(finding.id, {
          round: round.number,
          number: references.size + 1,
          anchor: `conversation-${stint.id}-${finding.id}`,
        });
      }
    }
  }
  const latest = current
    ? latestReviewStint([...stints].reverse(), stints[0]?.stage)?.id
    : undefined;
  return { rounds, references, reReviewed, latest };
}

export function ReviewCard({
  round,
  references,
  state,
  current,
  children,
}: {
  round: Round;
  references: Map<string, Reference>;
  state: DrawerState;
  current: boolean;
  children: ReactNode;
}) {
  const { t } = state;
  const copy = t.conversation.reviewRound;
  const first = round.stints[0];
  const requested = first.kind === "fix" && first.cause?.reviewNote;
  const progress = current && reviewProgress(state);
  return (
    <section
      aria-label={copy.title(round.number)}
      className="my-3 min-w-0 rounded-2xl border border-border bg-card px-3 py-2 text-sm shadow-sm wrap-anywhere sm:px-4"
    >
      <div className="flex flex-wrap items-center gap-2 py-1">
        <h4 className="font-semibold">{copy.title(round.number)}</h4>
        {requested && <span>{copy.requested}</span>}
        {(first.cause?.automaticFix || first.cause?.reReview) && (
          <Badge variant="warning">{copy.unlinked}</Badge>
        )}
        {progress && (
          <span role="status">
            <Badge variant="accent">{progress}</Badge>
          </span>
        )}
      </div>
      {requested && (
        <div className="flex flex-wrap gap-2 pb-2">
          {first.findingIds?.map((id) => {
            const ref = references.get(id);
            return ref && ref.round < round.number ? (
              <a className="underline underline-offset-2" key={id} href={`#${ref.anchor}`}>
                {copy.reference(ref.round, ref.number)}
              </a>
            ) : (
              <code key={id}>{id}</code>
            );
          })}
        </div>
      )}
      <ol>{children}</ol>
    </section>
  );
}

// An interrupted correction can leave the first attempt in both saved fields.
// Only remove complete collection messages matching the saved first attempt.
// A resumed stream may contain just the correction, even with a similar prefix.
function reportReply(report: ReviewFindings, messages: readonly string[]) {
  const { firstRawReply, rawReply } = report;
  if (
    firstRawReply !== undefined &&
    report.findings === null &&
    (rawReply === undefined || rawReply === firstRawReply) &&
    (messages.length || report.errorDetail)
  ) {
    let length = 0;
    for (const [index, message] of messages.entries()) {
      length += message.length;
      if (length > firstRawReply.length) break;
      if (
        length === firstRawReply.length &&
        messages.slice(0, index + 1).join("") === firstRawReply
      )
        return messages.slice(index + 1).join("") || undefined;
    }
    return messages.join("") || undefined;
  }
  return rawReply ?? (messages.join("") || undefined);
}

export function ReviewReport({
  stint,
  state,
  current,
  references,
  raw,
  baseCommit,
}: {
  stint: StintSummary;
  state: Pick<DrawerState, "item" | "t">;
  current: boolean;
  references: Map<string, Reference>;
  raw: readonly string[];
  baseCommit?: string;
}) {
  const { t, item } = state;
  const labels = t.review.findings;
  const copy = t.conversation.reviewRound;
  const report = stint.findings;
  const commit = report?.commit ?? baseCommit;
  const findings = report?.findings;
  const unknown = !findings && stint.status !== "running";
  const failed = unknown || stint.status === "failed";
  return (
    <section aria-label={t.stints.reviewFindings} className="mt-2 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        {commit && (
          <span>
            {labels.reviewedCommit}
            <code title={commit}>{shortHash(commit)}</code>
          </span>
        )}
        {unknown ? (
          <Badge variant="danger">{copy.unknown}</Badge>
        ) : (
          findings && (
            <Badge variant={findings.length ? "warning" : "secondary"}>
              {t.conversation.nextStart.findingCount(findings.length)}
            </Badge>
          )
        )}
        {!current ? (
          <span className="text-muted-foreground">{labels.history}</span>
        ) : (
          report &&
          evidenceStale(item, report.commit) && (
            <span className="text-attention-foreground">{labels.stale}</span>
          )
        )}
      </div>
      {failed && stint.cause?.reReview && (
        <p className="font-medium text-blocked-foreground">{copy.failed}</p>
      )}
      {unknown && !report?.error && <p>{copy.missing}</p>}
      {failed && stint.error && (
        <p className="whitespace-pre-wrap">{eventError(stint.errorMessage, stint.error, t)}</p>
      )}
      {report && (
        <ReportDetails timeline report={{ ...report, rawReply: reportReply(report, raw) }} />
      )}
      {findings?.map((finding) => {
        const decision = findingDecision(item.reviewDecisions, finding.id);
        const ref = references.get(finding.id);
        return (
          <article
            key={finding.id}
            aria-label={finding.title}
            id={ref?.anchor}
            tabIndex={-1}
            className="space-y-1 rounded-lg bg-muted p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <strong>#{ref?.number}</strong>
              <strong>{finding.title}</strong>
              <Badge variant={findingTone[finding.severity].badge}>
                {labels.severities[finding.severity]}
              </Badge>
              <span>{labels.statuses[decision?.status ?? "open"]}</span>
            </div>
            <p className="text-muted-foreground">
              {labels.axes[finding.axis]} ·{" "}
              <code>
                {finding.path}:{finding.line}
              </code>
            </p>
            <p className="whitespace-pre-wrap">{finding.body}</p>
            {decision?.reason && (
              <p className="whitespace-pre-wrap">
                {labels.reasonPrefix}
                {decision.reason}
              </p>
            )}
          </article>
        );
      })}
    </section>
  );
}

export function FixProgress({
  stint,
  state,
  linked,
}: {
  stint: StintSummary;
  state: DrawerState;
  linked: boolean;
}) {
  const { item, t } = state;
  const copy = t.conversation.reviewRound;
  const unresolved = stint.handoff?.unresolved;
  const intent = item.nextStart;
  const execution = item.checkExecution;
  if (unresolved && hasUnresolvedHandoff(unresolved))
    return (
      <p className="whitespace-pre-wrap text-attention-foreground">
        {copy.unresolved} {unresolved}
      </p>
    );
  const startId = intent?.cause.reReview?.fixStintId === stint.id ? intent.startId : undefined;
  if (startId && execution?.id === startId && !execution.endedAt)
    return item.reviewRound?.phase === "checking" ? null : <p role="status">{copy.checking}</p>;

  const results = item.reviewChecks?.find((entry) => entry.fixStintId === stint.id)?.results;
  const moved = startId && intent?.lastFailure?.code === "checkpoint-moved";
  if (results?.length || moved)
    return (
      <div className="mt-2">
        {moved && (
          <p className="text-attention-foreground">{t.conversation.nextStart.checkpointMoved}</p>
        )}
        {!!results?.length && (
          <>
            <h5 className="font-medium">{copy.checks}</h5>
            <CheckRows
              item={item}
              history={copy.checks}
              rows={results.map((result) => ({ command: result, result }))}
            />
          </>
        )}
      </div>
    );
  if (startId && execution?.id === startId && execution.endedAt) return <p>{copy.checked}</p>;
  return linked ? <p className="text-muted-foreground">{copy.checksUnknown}</p> : null;
}
