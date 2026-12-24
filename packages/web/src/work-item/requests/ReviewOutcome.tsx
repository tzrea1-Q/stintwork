// SPDX-License-Identifier: Apache-2.0
import type { ReviewFinding } from "@stintwork/core";
import { useLanguage } from "../../i18n/language";
import { Checkbox } from "../../ui/Checkbox";
import { Badge } from "../../ui/Badge";
import { findingTone } from "../../ReviewFindings";

type Earlier = { finding: ReviewFinding; status: "fixed" | "not-fixed"; note: string };
export function ReviewOutcome({
  open,
  followUps,
  earlier,
  limited,
  selected,
  onSelect,
  newCount,
}: {
  open: ReviewFinding[];
  followUps: ReviewFinding[];
  earlier: Earlier[];
  limited: boolean;
  selected: string[];
  onSelect: (id: string, checked: boolean) => void;
  newCount: number;
}) {
  const { t } = useLanguage();
  const labels = t.review.findings;
  const fixed = earlier.filter((entry) => entry.status === "fixed").length;
  return (
    <div className="space-y-2 wrap-anywhere">
      <p>
        {limited
          ? labels.fixLimit
          : earlier.length
            ? labels.fixResult(fixed, earlier.length, newCount)
            : labels.reviewFound(open.length + followUps.length)}
      </p>
      {!!followUps.length && (
        <details>
          <summary>{labels.followUps(followUps.length)}</summary>
          <p>{labels.followUpsDescription}</p>
          {followUps.map((finding) => (
            <div
              key={finding.id}
              className="flex min-w-0 flex-wrap gap-2 border-t border-border py-2"
            >
              <Checkbox
                aria-label={finding.title}
                checked={selected.includes(finding.id)}
                onChange={(event) => onSelect(finding.id, event.target.checked)}
              />
              <Badge variant={findingTone[finding.severity].badge}>
                {labels.severities[finding.severity]}
              </Badge>
              <strong>{finding.title}</strong>
              <code className="w-full break-all">
                {finding.path}:{finding.line}
              </code>
              <details className="w-full">
                <summary>{finding.title}</summary>
                <p>{finding.body}</p>
              </details>
            </div>
          ))}
        </details>
      )}
      {!!earlier.length && (
        <details>
          <summary>{labels.earlier(fixed, earlier.length - fixed)}</summary>
          {earlier.map(({ finding, status, note }) => (
            <p key={finding.id}>
              <strong>{finding.title}</strong> ·{" "}
              {status === "fixed" ? labels.fixed : labels.notFixed} · {note}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
