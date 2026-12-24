// SPDX-License-Identifier: Apache-2.0
import type { ReviewFinding } from "@stintwork/core";
import { useLanguage } from "../../i18n/language";
import { findingTone } from "../../ReviewFindings";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import type { Dispatch, SetStateAction } from "react";

export function FindingChoices({
  findings,
  selectedFindings,
  excludedFindings,
  setExcludedFindings,
  locked,
  setFindingReason,
  setAcceptingFinding,
  showFixNote,
  setShowFixNote,
  fixNote,
  setFixNote,
  references,
}: {
  findings: ReviewFinding[];
  selectedFindings: ReviewFinding[];
  excludedFindings: string[];
  setExcludedFindings: Dispatch<SetStateAction<string[]>>;
  locked: boolean;
  setFindingReason: Dispatch<SetStateAction<string>>;
  setAcceptingFinding: Dispatch<SetStateAction<{ id: string; title: string } | null>>;
  showFixNote: boolean;
  setShowFixNote: Dispatch<SetStateAction<boolean>>;
  fixNote: string;
  setFixNote: Dispatch<SetStateAction<string>>;
  references: Map<string, string>;
}) {
  const { t } = useLanguage();
  return (
    <section
      aria-label={t.stints.reviewFindings}
      className="max-h-48 overflow-y-auto overscroll-contain"
    >
      <div className="flex flex-wrap gap-2">
        <Button size="xs" onClick={() => setExcludedFindings([])}>
          {t.review.findings.selectAll}
        </Button>
        <Button size="xs" onClick={() => setExcludedFindings(findings.map(({ id }) => id))}>
          {t.review.findings.selectNone}
        </Button>
        <Button
          size="xs"
          disabled={locked || !selectedFindings.length}
          onClick={() => {
            setFindingReason("");
            setAcceptingFinding({
              id: selectedFindings[0].id,
              title: selectedFindings.map((finding) => finding.title).join(", "),
            });
          }}
        >
          {t.review.findings.acceptSelected}
        </Button>
        <Button size="xs" onClick={() => setShowFixNote(!showFixNote)}>
          {t.review.findings.addNote}
        </Button>
      </div>
      {showFixNote && (
        <label>
          {t.review.findings.addNote}
          <textarea
            className="w-full rounded-sm border border-border bg-background p-2"
            value={fixNote}
            onChange={(event) => setFixNote(event.target.value)}
          />
        </label>
      )}
      {findings.map((finding) => {
        const title = references.get(finding.id) ?? finding.id;
        return (
          <article
            key={finding.id}
            aria-label={title}
            className="flex min-w-0 flex-wrap items-center gap-2 border-t border-border py-2"
          >
            <Checkbox
              aria-label={finding.title}
              checked={!excludedFindings.includes(finding.id)}
              disabled={locked}
              onChange={(event) =>
                setExcludedFindings((old) =>
                  event.target.checked
                    ? old.filter((id) => id !== finding.id)
                    : [...old, finding.id],
                )
              }
            />
            <Badge variant={findingTone[finding.severity].badge}>
              {t.review.findings.severities[finding.severity]}
            </Badge>
            <strong className="min-w-0 break-words">{finding.title}</strong>
            <code className="w-full min-w-0 break-all text-muted-foreground">
              {finding.path}:{finding.line}
            </code>
            <details className="w-full min-w-0 wrap-anywhere">
              <summary aria-label={t.review.findings.findingDetails(finding.title)} />
              <p className="text-muted-foreground">{title}</p>
              <p className="whitespace-pre-wrap">{finding.body}</p>
            </details>
          </article>
        );
      })}
    </section>
  );
}
