// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ProposedPlanCard.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { useRef, useState } from "react";
import { ListChecks } from "lucide-react";
import { useLanguage } from "../../i18n/language";
import { Button } from "../../ui/Button";
import { Markdown } from "../../ui/Markdown";
import { Textarea } from "../../ui/Textarea";
import type { DeveloperRequest } from "./queue";

type Permission = Extract<DeveloperRequest, { kind: "permission" }>["request"];

export function PlanCard({
  stintId,
  request,
  stage,
}: {
  stintId: string;
  request: Permission;
  stage?: { name: string; column: string };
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
    <div className="space-y-3 py-3">
      {request.binding && (
        <p role="status">
          {request.binding === "reconnecting"
            ? t.needsYou.reconnectingPermission
            : t.needsYou.waitingPermission}
        </p>
      )}
      <section className="px-1" aria-label={t.conversation.plan}>
        <p className="font-semibold">
          {documents ? t.conversation.planDocumentsQuestion : t.conversation.planImplementQuestion}
        </p>
        <p className="text-xs text-muted-foreground">
          {documents
            ? t.conversation.writeDocumentsHint(stage.name)
            : t.conversation.planImplementHint}
        </p>
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">{t.conversation.agentWording}</summary>
          <p>{request.title}</p>
          {request.options.map((option) => (
            <p key={option.optionId}>{option.name}</p>
          ))}
        </details>
        <div className="mt-3 flex items-center gap-2 text-sm font-semibold">
          <ListChecks className="size-icon-sm" aria-hidden="true" />
          {t.stints.plan}
        </div>
        <Markdown className="[&_[data-markdown-heading]]:my-2 [&_[data-markdown-heading=h1]]:text-sm [&_[data-markdown-heading=h2]]:text-sm [&_[data-markdown-heading=h3]]:text-sm [&_:is(p,ul,ol,pre,blockquote,table)]:my-2">
          {plan.replace(/^\s*#\s+Plan\s*(?:\r?\n|$)/i, "")}
        </Markdown>
      </section>
      <div className="sticky bottom-0 flex items-end gap-2 border-t border-border bg-card py-2">
        <Textarea
          rows={1}
          className="field-sizing-content max-h-44 min-h-10 resize-none"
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
          variant="primary"
          disabled={
            unavailable || !request.options.some((option) => option.optionId === "implement_plan")
          }
          onClick={() => void act("implement")}
        >
          {documents ? t.conversation.writeDocuments : t.conversation.implement}
        </Button>
        <Button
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
    </div>
  );
}
