// SPDX-License-Identifier: Apache-2.0
import type { StintEvent } from "@stintwork/core";
import { useState } from "react";
import { useLanguage } from "../../i18n/language";
import { Button } from "../../ui/Button";
import { permissionSubject } from "../permission-subject";
import { usePermissionAnswer } from "../timeline/usePermissionAnswer";

type Request = Extract<StintEvent, { type: "permission_request" }> & { answering?: boolean };

export function permissionReason(details: string | undefined, worktree: string | undefined) {
  try {
    const input = JSON.parse(details ?? "{}").rawInput;
    if (!input || typeof input !== "object") return undefined;
    const root = typeof input.cwd === "string" && input.cwd.startsWith("/") ? input.cwd : worktree;
    const paths: unknown[] = Array.isArray(input.paths) ? [...input.paths] : [];
    if (typeof input.command === "string") {
      // Only recognize literal, unquoted absolute targets; shell expansion is not inferred.
      const targets = input.command.matchAll(
        /(?:^|[\s;&|])(?:\d?>{1,2}|&>|tee(?:\s+-a)?)\s*(\/[^\s;&|<>"'`$()]+)/g,
      );
      for (const match of targets) paths.push(match[1]);
    }
    const outside = [
      ...new Set(
        paths.filter((value): value is string => {
          if (
            typeof value !== "string" ||
            !value.startsWith("/") ||
            !root ||
            value.split("/").includes("..")
          )
            return false;
          const base = root.replace(/\/$/, "");
          return base !== "" && value !== base && !value.startsWith(`${base}/`);
        }),
      ),
    ];
    if (outside.length)
      return {
        kind: "outside" as const,
        path: outside.slice(0, 2).join(", ") + (outside.length > 2 ? ", …" : ""),
      };
    if (input.network === true) return { kind: "network" as const };
    if (input.sandbox_permissions === "require_escalated") return { kind: "escalated" as const };
  } catch {
    /* Older requests may contain plain text. */
  }
  return undefined;
}

export function PermissionPanel({
  stintId,
  request,
  agent,
  worktree,
  events,
  pager,
}: {
  stintId: string;
  request: Request;
  agent: string;
  worktree?: string;
  events: StintEvent[];
  pager?: React.ReactNode;
}) {
  const { t } = useLanguage();
  const { state, error, answer } = usePermissionAnswer(stintId, request);
  const approve = request.options.find((option) => option.kind === "allow_once");
  const decline = request.options.find((option) => option.kind === "reject_once");
  const remaining = request.options.filter((option) => option !== approve && option !== decline);
  const prefixes = remaining
    .filter((option) => option.kind === "allow_always")
    .map((option) => ({ option, prefix: option.name.match(/`([^`]+)`/)?.[1] }));
  const disabled = state === "answering" || request.answering || request.binding === "reconnecting";
  const reason = permissionReason(request.details, worktree);
  const [submitted, setSubmitted] = useState<string>();
  function respond(id: string) {
    if (disabled) return;
    void answer(id).then((ok) => {
      if (!ok) return;
      setSubmitted(id);
      document.querySelector<HTMLTextAreaElement>("[data-composer-reply]")?.focus();
    });
  }
  return (
    <section
      data-permission-panel
      aria-label={t.conversation.permissionPanelTitle(agent)}
      className="flex min-h-0 min-w-0 flex-col gap-2 text-(length:--conversation-row-font-size) [&>*]:shrink-0"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-foreground">{t.conversation.permissionPanelTitle(agent)}</p>
        {pager}
      </div>
      {reason && (
        <p>
          {reason.kind === "outside"
            ? t.conversation.permissionOutside(reason.path)
            : reason.kind === "network"
              ? t.conversation.permissionNetwork
              : t.conversation.permissionEscalated}
        </p>
      )}
      <pre className="block max-h-[min(9rem,20dvh)] min-h-[4.25rem] shrink! overflow-x-hidden overflow-y-auto whitespace-pre-wrap rounded-md bg-muted p-2 font-mono leading-5 [overflow-wrap:anywhere]">
        {permissionSubject(request, undefined, events)}
      </pre>
      {submitted ? (
        <p role="status" className="text-muted-foreground">
          {t.stints.permissionAnswered}{" "}
          {request.options.find((option) => option.optionId === submitted)?.name ?? submitted}
        </p>
      ) : (
        <>
          <div data-request-actions className="flex flex-wrap gap-2">
            {approve && (
              <Button
                data-permission-primary
                aria-keyshortcuts="Alt+A"
                aria-description={approve.name}
                variant="primary"
                className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                disabled={disabled && request.binding !== "reconnecting"}
                aria-disabled={disabled || undefined}
                onClick={() => respond(approve.optionId)}
              >
                {t.conversation.permissionApprove} <span aria-hidden="true">⌥A</span>
              </Button>
            )}
            {decline && (
              <Button
                data-permission-decline
                aria-keyshortcuts="Alt+D"
                aria-description={decline.name}
                disabled={disabled && request.binding !== "reconnecting"}
                aria-disabled={disabled || undefined}
                onClick={() => respond(decline.optionId)}
              >
                {t.conversation.decline} <span aria-hidden="true">⌥D</span>
              </Button>
            )}
            {remaining.map((option) => (
              <Button
                key={option.optionId}
                title={option.name}
                className="text-left"
                disabled={disabled && request.binding !== "reconnecting"}
                aria-disabled={disabled || undefined}
                onClick={() => respond(option.optionId)}
              >
                {prefixes.find((entry) => entry.option === option)?.prefix
                  ? t.conversation.permissionAlwaysPrefix
                  : option.name}
              </Button>
            ))}
          </div>
          {prefixes.map(
            ({ option, prefix }) =>
              prefix && (
                <p
                  key={option.optionId}
                  data-truncate
                  title={prefix}
                  className="min-w-0 truncate font-mono text-xs text-muted-foreground"
                >
                  {prefix}
                </p>
              ),
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
