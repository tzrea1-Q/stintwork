// SPDX-License-Identifier: Apache-2.0
import type { ReviewFinding } from "@stintwork/core";
import { useLanguage } from "../../i18n/language";
import { findingTone } from "../../ReviewFindings";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import { useState, type Dispatch, type SetStateAction } from "react";
import { ChevronDown } from "lucide-react";
import { Markdown } from "../../ui/Markdown";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../ui/Tooltip";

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
  hideControls = false,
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
  hideControls?: boolean;
}) {
  const { t } = useLanguage();
  const excludedCount = findings.filter(({ id }) => excludedFindings.includes(id)).length;
  return (
    <section aria-label={t.stints.reviewFindings} className="min-w-0">
      <div className="flex flex-wrap gap-2">
        {!!findings.length && (
          <div className="flex w-full items-center gap-2 py-2 text-sm font-medium text-muted-foreground">
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              aria-label={t.stints.reviewFindings}
              checked={findings.every(({ id }) => !excludedFindings.includes(id))}
              ref={(element) => {
                if (element)
                  element.indeterminate = excludedCount > 0 && excludedCount < findings.length;
              }}
              disabled={locked}
              onChange={(event) =>
                setExcludedFindings(event.target.checked ? [] : findings.map(({ id }) => id))
              }
            />
            {t.stints.reviewFindings} · {findings.length}
            {excludedCount > 0 && (
              <span className="ms-auto text-xs font-normal text-muted-foreground">
                {t.review.findings.selectedCount(findings.length - excludedCount, findings.length)}
              </span>
            )}
          </div>
        )}
        {!hideControls && (
          <>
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
          </>
        )}
      </div>
      {!hideControls && showFixNote && (
        <label>
          {t.review.findings.addNote}
          <textarea
            ref={(element) => element?.focus()}
            className="w-full rounded-sm border border-border bg-background p-2"
            value={fixNote}
            onChange={(event) => setFixNote(event.target.value)}
          />
        </label>
      )}
      {findings.map((finding) => (
        <FindingRow
          key={finding.id}
          finding={finding}
          reference={references.get(finding.id) ?? finding.id}
          checked={!excludedFindings.includes(finding.id)}
          locked={locked}
          onChange={(checked) =>
            setExcludedFindings((old) =>
              checked ? old.filter((id) => id !== finding.id) : [...old, finding.id],
            )
          }
        />
      ))}
    </section>
  );
}

export function FindingRow({
  finding,
  reference,
  checked,
  locked,
  onChange,
}: {
  finding: ReviewFinding;
  reference: string;
  checked: boolean;
  locked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <article aria-label={reference} className="flex min-w-0 gap-2 border-t border-border py-2">
      <Checkbox
        className="mt-1"
        aria-label={finding.title}
        checked={checked}
        disabled={locked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <div className="min-w-0 flex-1">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-start gap-x-2">
          <button
            type="button"
            className="col-start-1 row-start-1 min-w-0 text-left text-sm font-medium text-foreground line-clamp-2"
            aria-expanded={open}
            data-truncate
            title={finding.title}
            onClick={() => setOpen(!open)}
          >
            {finding.title}
          </button>
          <span className="col-start-2 row-start-2 sm:row-start-1">
            <Badge variant={findingTone[finding.severity].badge}>
              {t.review.findings.severities[finding.severity]}
            </Badge>
          </span>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="col-start-3 row-start-1"
                  aria-label={t.review.findings.findingDetails(finding.title)}
                  aria-expanded={open}
                  onClick={() => setOpen(!open)}
                >
                  <ChevronDown className={`size-4 ${open ? "rotate-180" : ""}`} />
                </button>
              </TooltipTrigger>
              <TooltipContent>{t.review.findings.findingDetails(finding.title)}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <code
            className="col-start-1 row-start-2 block min-w-0 truncate text-left text-xs text-muted-foreground"
            dir="rtl"
            data-truncate
            title={`${finding.path}:${finding.line}`}
          >
            <bdi>
              {finding.path}:{finding.line}
            </bdi>
          </code>
        </div>
        {open && (
          <div className="pt-2">
            <p className="text-muted-foreground">{reference}</p>
            <Markdown>{finding.body}</Markdown>
          </div>
        )}
      </div>
    </article>
  );
}
