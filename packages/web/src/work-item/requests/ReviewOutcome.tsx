// SPDX-License-Identifier: Apache-2.0
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { FindingRow } from "./FindingChoices";
import type { ReviewFinding } from "@stintwork/core";
import { useLanguage } from "../../i18n/language";
import { Badge } from "../../ui/Badge";

type Earlier = { finding: ReviewFinding; status: "fixed" | "not-fixed"; note: string };
export function ReviewOutcome({
  open,
  followUps,
  earlier,
  limited,
  selected,
  onSelect,
  children,
  recommendation,
  checksAlsoFailed,
  locked = false,
  references,
  part = "all",
}: {
  open: ReviewFinding[];
  followUps: ReviewFinding[];
  earlier: Earlier[];
  limited: boolean;
  selected: string[];
  onSelect: (id: string, checked: boolean) => void;
  children?: ReactNode;
  newCount?: number;
  recommendation?: string;
  checksAlsoFailed?: string;
  locked?: boolean;
  references?: Map<string, string>;
  part?: "all" | "summary" | "details";
}) {
  const { t, language } = useLanguage();
  const labels = t.review.findings;
  const [followUpsOpen, setFollowUpsOpen] = useState(false);
  const [earlierOpen, setEarlierOpen] = useState(false);
  const fixed = earlier.filter((entry) => entry.status === "fixed").length;
  return (
    <div className="w-full min-w-0 space-y-2 wrap-anywhere">
      {part !== "details" && (
        <p className="shrink-0 text-sm text-foreground">
          {earlier.length
            ? labels.fixOpen(fixed, open.length)
            : !limited && open.length
              ? labels.reviewFound(open.length)
              : null}
          {limited &&
            `${earlier.length && language === "en" ? " " : ""}${labels.limitCount(open.length)}`}
          {!limited &&
            recommendation &&
            `${(open.length || earlier.length) && language === "en" ? " " : ""}${recommendation}`}
          {checksAlsoFailed && `${language === "en" ? " " : ""}${checksAlsoFailed}`}
        </p>
      )}
      {part !== "summary" && (
        <div>
          {children}
          {!!followUps.length && (
            <div>
              <button
                type="button"
                className="flex w-full items-center justify-between py-2 text-sm"
                aria-expanded={followUpsOpen}
                onClick={() => setFollowUpsOpen(!followUpsOpen)}
              >
                {labels.followUps(followUps.length)}
                <ChevronDown className="size-4" />
              </button>
              {followUpsOpen && (
                <div>
                  {followUps.map((finding) => (
                    <FindingRow
                      key={finding.id}
                      finding={finding}
                      reference={references?.get(finding.id) ?? finding.id}
                      checked={selected.includes(finding.id)}
                      locked={locked}
                      onChange={(checked) => onSelect(finding.id, checked)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
          {!!earlier.length && (
            <div>
              <button
                type="button"
                className="flex w-full items-center justify-between py-2 text-sm"
                aria-expanded={earlierOpen}
                onClick={() => setEarlierOpen(!earlierOpen)}
              >
                {labels.earlier(fixed, earlier.length - fixed)}
                <ChevronDown className="size-4" />
              </button>
              {earlierOpen && (
                <div>
                  {earlier.map(({ finding, status, note }) => (
                    <div key={finding.id} className="border-t border-border py-2">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-medium">{finding.title}</span>
                        <Badge variant={status === "fixed" ? "success" : "warning"}>
                          {status === "fixed" ? labels.fixed : labels.notFixed}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">{note}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
