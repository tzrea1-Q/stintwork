// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ProposedPlanCard.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { useRef, useState, type ReactNode } from "react";
import { ChevronDown, ListChecks } from "lucide-react";
import { useLanguage } from "../../i18n/language";
import { Button } from "../../ui/Button";
import { ComposerBanner } from "../ComposerBanner";
import { Markdown } from "../../ui/Markdown";
import { Textarea } from "../../ui/Textarea";
import type { DeveloperRequest } from "./queue";

type Permission = Extract<DeveloperRequest, { kind: "permission" }>["request"];

export function PlanCard({
  stintId,
  request,
  stage,
  pager,
}: {
  stintId: string;
  request: Permission;
  stage?: { name: string; column: string };
  pager?: ReactNode;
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
  const sending = useRef(false);
  const unavailable = pending || request.binding === "reconnecting" || request.answering;
  const documents = !!stage && stage.column !== "implement";
  let plan = "";
  try {
    const value: unknown = JSON.parse(request.details ?? "{}").rawInput?.plan;
    if (typeof value === "string") plan = value;
  } catch {
    /* Old details may not be JSON. */
  }
  async function act(action: "implement" | "revise") {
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
            attemptId: request.attemptId,
            ...(action === "revise" ? { text } : {}),
          }),
        },
      );
      if (!response.ok) throw new Error();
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
    <section aria-label={t.conversation.plan} className="flex min-h-min flex-col">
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
          <Button
            size="sm"
            variant="primary"
            disabled={
              unavailable || !request.options.some((option) => option.optionId === "implement_plan")
            }
            onClick={() => void act("implement")}
          >
            {documents ? t.conversation.writeDocuments : t.conversation.implement}
          </Button>
        </ComposerBanner.Actions>
      </ComposerBanner.Row>
      <ComposerBanner.Scroll className="ps-9 pt-2 sm:ps-8 text-base text-foreground">
        <Button
          size="xs"
          variant="ghost"
          className="-ms-2"
          aria-expanded={wordingOpen}
          onClick={() => setWordingOpen(!wordingOpen)}
        >
          {t.conversation.agentWording}
          <ChevronDown className={wordingOpen ? "rotate-180" : ""} />
        </Button>
        {
          <div hidden={!wordingOpen} className="text-xs text-muted-foreground">
            <p>{request.title}</p>
            {request.options.map((option) => (
              <p key={option.optionId}>{option.name}</p>
            ))}
          </div>
        }
        <Markdown className="[&_[data-markdown-heading]]:my-2 [&_[data-markdown-heading=h1]]:text-base [&_[data-markdown-heading=h2]]:text-base [&_[data-markdown-heading=h3]]:text-base [&_:is(p,ul,ol,pre,blockquote,table)]:my-2">
          {plan.replace(/^\s*#\s+Plan\s*(?:\r?\n|$)/i, "")}
        </Markdown>
      </ComposerBanner.Scroll>
      <div
        data-composer-banner-revise
        className="flex shrink-0 items-center gap-2 ps-9 py-2 sm:ps-8"
      >
        <Textarea
          rows={1}
          className="min-h-8 resize-none text-base"
          aria-label={t.conversation.revisePlaceholder}
          placeholder={t.conversation.revisePlaceholder}
          value={text}
          disabled={pending}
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
        <Button
          size="sm"
          variant="outline"
          disabled={
            unavailable ||
            !text.trim() ||
            !request.options.some((option) => option.optionId === "revise_plan")
          }
          onClick={() => void act("revise")}
        >
          {t.conversation.revise}
        </Button>
      </div>
      {error && <p role="alert">{t.conversation.actionFailed}</p>}
    </section>
  );
}
