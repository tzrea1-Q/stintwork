// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ProposedPlanCard.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ListChecks, Maximize2, Minimize2 } from "lucide-react";
import { permissionPlanDetails, type PermissionLevel } from "@stintwork/core";
import { useLanguage } from "../../i18n/language";
import { Button } from "../../ui/Button";
import { ComposerBanner } from "../ComposerBanner";
import { Markdown } from "../../ui/Markdown";
import { Textarea } from "../../ui/Textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../ui/Tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../ui/DropdownMenu";
import type { DeveloperRequest } from "./queue";

type Permission = Extract<DeveloperRequest, { kind: "permission" }>["request"];

export function PlanCard({
  stintId,
  request,
  stage,
  pager,
  onAnswered,
  expanded = true,
  onToggleSize,
  permissionLevel = "ask",
}: {
  stintId: string;
  request: Permission;
  stage?: { name: string; column: string };
  pager?: ReactNode;
  onAnswered?: () => void;
  expanded?: boolean;
  onToggleSize?: () => void;
  permissionLevel?: PermissionLevel;
}) {
  const { t } = useLanguage();
  const storageKey = `stintwork.reply.${stintId}`;
  const [text, setText] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      return typeof saved?.text === "string" ? saved.text : "";
    } catch {
      return "";
    }
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [wordingOpen, setWordingOpen] = useState(false);
  const [revising, setRevising] = useState(false);
  const [revisionOption, setRevisionOption] = useState<string>();
  const revisionField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (revising) revisionField.current?.focus({ preventScroll: true });
  }, [revising]);
  function revealRevision(field: HTMLTextAreaElement) {
    const area = field.closest<HTMLElement>("[data-request-section]");
    if (!area) return;
    const bounds = area.getBoundingClientRect();
    const actions = field.closest<HTMLElement>("[data-request-actions]")?.getBoundingClientRect();
    const target =
      actions && actions.height > 0 && actions.height <= bounds.height - 8
        ? actions
        : field.getBoundingClientRect();
    if (target.bottom > bounds.bottom - 4) area.scrollTop += target.bottom - bounds.bottom + 4;
    else if (target.top < bounds.top + 4) area.scrollTop += target.top - bounds.top - 4;
  }
  const sending = useRef(false);
  const unavailable = pending || request.binding === "reconnecting" || request.answering;
  const documents = !!stage && stage.column !== "implement";
  const allows = request.options.filter(
    (option) => option.kind === "allow_once" || option.kind === "allow_always",
  );
  const preferredIds =
    permissionLevel === "autonomous"
      ? ["exit-plan-auto", "exit-plan-bypass", "exit-plan-accept-edits", "exit-plan-default"]
      : permissionLevel === "edit-freely"
        ? ["exit-plan-accept-edits", "exit-plan-default"]
        : ["exit-plan-default"];
  const approve =
    preferredIds.map((id) => allows.find((option) => option.optionId === id)).find(Boolean) ??
    allows.find((option) => option.kind === "allow_once") ??
    allows[0];
  const decline =
    request.options.find((option) => option.kind === "reject_once") ??
    request.options.find((option) => option.kind === "reject_always");
  const otherOptions = request.options.filter((option) => option !== approve && option !== decline);
  const plan = permissionPlanDetails(request.details) ?? "";
  async function act(
    action: "implement" | "revise",
    optionId = action === "implement" ? approve?.optionId : (revisionOption ?? decline?.optionId),
  ) {
    if (sending.current || unavailable || (action === "revise" && !text.trim())) return;
    sending.current = true;
    setPending(true);
    setError(false);
    try {
      const response = await fetch(
        `/api/stints/${encodeURIComponent(stintId)}/plans/${encodeURIComponent(request.requestId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            optionId,
            attemptId: request.attemptId,
            ...(action === "revise" ? { text } : {}),
          }),
        },
      );
      if (!response.ok) throw new Error();
      onAnswered?.();
      if (action === "revise") {
        try {
          sessionStorage.removeItem(storageKey);
        } catch {
          /* Optional draft storage. */
        }
      }
    } catch {
      sending.current = false;
      setPending(false);
      setError(true);
    }
  }
  return (
    <section
      data-plan-approval
      data-plan-expanded={expanded}
      aria-label={t.conversation.plan}
      className="flex min-h-0 flex-1 flex-col"
    >
      <ComposerBanner.Row layout="approval">
        <ComposerBanner.Icon>
          <ListChecks />
        </ComposerBanner.Icon>
        <ComposerBanner.Content className="flex-col items-start gap-0.5">
          <span className="text-base font-medium text-foreground">
            {documents
              ? t.conversation.planDocumentsQuestion
              : t.conversation.planImplementQuestion}
          </span>
          <span className="text-muted-foreground">
            {documents
              ? t.conversation.writeDocumentsHint(stage.name)
              : t.conversation.planImplementHint}
          </span>
          {request.binding === "reconnecting" && (
            <span role="status">{t.needsYou.reconnectingPermission}</span>
          )}
        </ComposerBanner.Content>
        <ComposerBanner.Actions>
          {pager}
          {onToggleSize && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="xs"
                    className="w-6 px-0"
                    variant="ghost"
                    aria-label={expanded ? t.conversation.collapsePlan : t.conversation.expandPlan}
                    aria-expanded={expanded}
                    onClick={onToggleSize}
                  >
                    {expanded ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {expanded ? t.conversation.collapsePlan : t.conversation.expandPlan}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
        </ComposerBanner.Actions>
      </ComposerBanner.Row>
      <section
        data-request-scroll
        aria-label={t.conversation.planContent}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users must be able to scroll the plan independently.
        tabIndex={0}
        data-plan-scroll
        className="mt-2 min-h-0 max-h-full flex-1 overflow-y-auto overscroll-contain border-t border-border ps-9 pt-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-ring sm:ps-8"
      >
        <Button
          size="xs"
          variant="ghost"
          className="-ms-2 shrink-0 self-start"
          aria-expanded={wordingOpen}
          onClick={() => setWordingOpen(!wordingOpen)}
        >
          {t.conversation.agentWording}
          <ChevronDown className={wordingOpen ? "rotate-180" : ""} />
        </Button>
        {
          <div hidden={!wordingOpen} className="shrink-0 text-xs text-muted-foreground">
            <p>{request.title}</p>
            {request.options.map((option) => (
              <p key={option.optionId}>{option.name}</p>
            ))}
          </div>
        }
        <Markdown className="[&_[data-markdown-heading]]:my-2 [&_[data-markdown-heading=h1]]:text-base [&_[data-markdown-heading=h2]]:text-base [&_[data-markdown-heading=h3]]:text-base [&_:is(p,ul,ol,pre,blockquote,table)]:my-2">
          {plan}
        </Markdown>
      </section>
      <div
        data-composer-banner-revise
        data-request-actions
        className="flex shrink-0 flex-wrap items-center gap-2 ps-9 py-2 sm:ps-8"
      >
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="primary"
                data-request-approve
                aria-keyshortcuts="Alt+A"
                disabled={unavailable || !approve}
                onClick={() => void act("implement")}
              >
                {documents ? t.conversation.writeDocuments : t.conversation.implement}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {documents ? t.conversation.writeDocuments : t.conversation.implement} (Alt+A)
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        {revising && (
          <Textarea
            ref={revisionField}
            data-plan-revising
            rows={1}
            className="min-h-8 resize-none text-base"
            aria-label={t.conversation.revisePlaceholder}
            placeholder={t.conversation.revisePlaceholder}
            value={text}
            disabled={pending}
            onFocus={(event) => revealRevision(event.currentTarget)}
            onChange={(event) => {
              const next = event.target.value;
              setText(next);
              try {
                sessionStorage.setItem(
                  storageKey,
                  JSON.stringify({ text: next, id: crypto.randomUUID() }),
                );
              } catch {
                /* Optional draft storage. */
              }
            }}
          />
        )}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                data-request-decline
                aria-keyshortcuts="Alt+D"
                disabled={unavailable || (revising && !text.trim()) || !decline}
                onClick={() => (revising ? void act("revise") : setRevising(true))}
              >
                {t.conversation.revise}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t.conversation.revise} (Alt+D)</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        {otherOptions.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" disabled={unavailable}>
                {t.conversation.approvalMore}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start">
              {otherOptions.map((option) => (
                <DropdownMenuItem
                  key={option.optionId}
                  onSelect={() => {
                    if (option.kind === "reject_once" || option.kind === "reject_always") {
                      setRevisionOption(option.optionId);
                      setRevising(true);
                    } else void act("implement", option.optionId);
                  }}
                >
                  {option.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {error && <p role="alert">{t.conversation.actionFailed}</p>}
    </section>
  );
}
