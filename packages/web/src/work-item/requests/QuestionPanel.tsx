// SPDX-License-Identifier: Apache-2.0 AND MIT
// SPDX-FileCopyrightText: 2026 T3 Tools Inc.
// Adapted from pingdotgg/t3code apps/web/src/components/chat/ComposerPendingUserInputPanel.tsx @ f98130d9b5518d36d789b0c718ba7e96a55c4397

import { questionContent, type StintEvent } from "@stintwork/core";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLanguage } from "../../i18n/language";
import { Button } from "../../ui/Button";
import { Textarea } from "../../ui/Textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../ui/Tooltip";
import { questionDisplayText } from "../timeline/question-answer";
import { type Answers, derivePendingUserInputProgress } from "./pendingUserInput";

type QuestionRequest = Extract<StintEvent, { type: "question_request" }>;

export function QuestionPanel({
  stintId,
  request,
  onReady,
  onInput,
  pager,
  onAnswered,
}: {
  stintId: string;
  request: QuestionRequest;
  onReady?: (ready: boolean) => void;
  pager?: ReactNode;
  onAnswered?: () => void;
  onInput?: (input: {
    value: string;
    disabled: boolean;
    placeholder: string;
    change: (value: string) => void;
  }) => void;
}) {
  const { t } = useLanguage();
  const questions = request.questions.filter(
    (question) =>
      !request.questions.some(
        (parent) =>
          parent.id !== question.id &&
          (question.id === `${parent.id}_custom` || question.id === `${parent.id}_note`) &&
          parent.allowOther,
      ),
  );
  const storageKey = `stintwork.question.${stintId}.${request.requestId}`;
  const [answers, setAnswers] = useState<Answers>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) ?? "{}");
    } catch {
      return {};
    }
  });
  const [other, setOther] = useState<Record<string, boolean>>({});
  const [index, setIndex] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const sending = useRef(false);
  const advanceTimer = useRef<ReturnType<typeof setTimeout>>();
  const arrowKey = useRef(false);
  const progress = derivePendingUserInputProgress(questions, answers, index);
  const question = progress.question;
  const answerable = progress.complete && questionContent(request.schema, answers) !== null;
  function cancelAdvance() {
    clearTimeout(advanceTimer.current);
    advanceTimer.current = undefined;
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing the question or disabling the panel cancels its timer.
  useLayoutEffect(
    () => () => clearTimeout(advanceTimer.current),
    [question?.id, pending, request.requestId, stintId],
  );

  const options =
    question?.options.filter(
      (option) =>
        !(
          question.allowOther &&
          typeof option.value === "string" &&
          /^none of the above$/i.test(option.value)
        ),
    ) ?? [];
  function answer(value: string | boolean | string[]) {
    const next = { ...answers, [question.id]: value };
    setAnswers(next);
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* Optional draft storage. */
    }
  }
  function choose(value: string | boolean, advance = false) {
    setOther((previous) => ({ ...previous, [question.id]: false }));
    if (question.multiSelect && typeof value === "string") {
      const selected = Array.isArray(answers[question.id])
        ? (answers[question.id] as string[])
        : [];
      answer(
        selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value],
      );
    } else {
      answer(value);
      if (advance) {
        cancelAdvance();
        const next = { ...answers, [question.id]: value };
        advanceTimer.current = setTimeout(() => {
          advanceTimer.current = undefined;
          if (index < questions.length - 1) setIndex(index + 1);
          else if (
            derivePendingUserInputProgress(questions, next, index).complete &&
            questionContent(request.schema, next) !== null
          )
            void submit(false, next);
        }, 200);
      }
    }
  }
  function chooseOther() {
    cancelAdvance();
    setOther((previous) => ({ ...previous, [question.id]: true }));
    answer("");
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        !question ||
        (onInput && !target?.closest("[data-request-body]")) ||
        pending ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        target?.matches("input, textarea, select, [contenteditable=true]")
      )
        return;
      if (event.key === "ArrowLeft" && index > 0) {
        event.preventDefault();
        setIndex(index - 1);
        return;
      }
      if (event.key === "ArrowRight" && index < questions.length - 1 && progress.canAdvance) {
        event.preventDefault();
        setIndex(index + 1);
        return;
      }
      const option = options[Number(event.key) - 1];
      if (option && /^[1-9]$/.test(event.key)) {
        event.preventDefault();
        choose(option.value, true);
      } else if (
        question.allowOther &&
        options.length > 0 &&
        Number(event.key) === options.length + 1 &&
        /^[1-9]$/.test(event.key)
      ) {
        event.preventDefault();
        chooseOther();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  async function submit(decline = false, values = answers) {
    if (
      sending.current ||
      (!decline &&
        (!derivePendingUserInputProgress(questions, values, index).complete ||
          questionContent(request.schema, values) === null))
    )
      return;
    cancelAdvance();
    sending.current = true;
    setPending(true);
    setError(false);
    try {
      const response = await fetch(
        `/api/stints/${encodeURIComponent(stintId)}/questions/${encodeURIComponent(request.requestId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(decline ? { decline: true } : { answers: values }),
        },
      );
      if (!response.ok) throw new Error();
      onAnswered?.();
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        /* Optional draft storage. */
      }
    } catch {
      setError(true);
      sending.current = false;
      setPending(false);
    }
  }
  const properties = request.schema.properties as
    | Record<string, { _meta?: { codex?: unknown } }>
    | undefined;
  const codex = !!properties?.[question?.id ?? ""]?._meta?.codex;
  const current = answers[question?.id ?? ""];
  const custom =
    other[question?.id ?? ""] ??
    (typeof current === "string" && !question?.options.some((option) => option.value === current));
  const inputValue =
    question && (question.options.length === 0 || custom) && typeof current === "string"
      ? current
      : "";
  const inputDisabled = pending || (!!question && question.options.length > 0 && !custom);
  const inputPlaceholder =
    !question || question.options.length === 0 || custom
      ? t.conversation.otherPlaceholder
      : t.conversation.chooseOption;
  const answerRef = useRef(answer);
  answerRef.current = answer;
  useLayoutEffect(() => {
    onReady?.(answerable && !pending);
    onInput?.({
      value: inputValue,
      disabled: inputDisabled,
      placeholder: inputPlaceholder,
      change: (value) => answerRef.current(value),
    });
  }, [onReady, onInput, answerable, pending, inputValue, inputDisabled, inputPlaceholder]);
  return (
    <form
      id={`question-${stintId}`}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onKeyDownCapture={(event) => {
        if (
          event.key.startsWith("Arrow") &&
          (event.target as HTMLElement).matches('input[type="radio"]')
        ) {
          arrowKey.current = true;
          cancelAdvance();
        }
      }}
      onKeyUpCapture={(event) => {
        if (event.key.startsWith("Arrow")) arrowKey.current = false;
      }}
      className="flex min-h-0 flex-1 flex-col text-foreground"
    >
      {pager && <div className="flex shrink-0 justify-end">{pager}</div>}
      <div data-request-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
        {question ? (
          <>
            <div
              data-composer-question-header="padded"
              className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
            >
              <span className="min-w-0 text-foreground">
                {questionDisplayText(codex ? question.prompt : question.title, t)}
              </span>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      aria-label={
                        collapsed ? t.conversation.expandQuestion : t.conversation.collapseQuestion
                      }
                      aria-expanded={!collapsed}
                      onClick={() => setCollapsed(!collapsed)}
                    >
                      {collapsed ? (
                        <ChevronDown aria-hidden="true" />
                      ) : (
                        <ChevronUp aria-hidden="true" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {collapsed ? t.conversation.expandQuestion : t.conversation.collapseQuestion}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
            {!collapsed && (
              <>
                <p className="my-3 text-base font-medium">
                  {questionDisplayText(
                    (codex ? question.title : question.prompt) || request.message,
                    t,
                  )}
                </p>
                {questions.length > 1 && (
                  <div className="flex items-center gap-2">
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            className="size-7"
                            aria-label={t.conversation.previousQuestion}
                            disabled={index === 0 || pending}
                            onClick={() => setIndex(index - 1)}
                          >
                            <ChevronLeft aria-hidden="true" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t.conversation.previousQuestion}</TooltipContent>
                      </Tooltip>
                      <span>
                        {t.conversation.questionProgress(
                          progress.currentIndex + 1,
                          questions.length,
                        )}
                      </span>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            className="size-7"
                            aria-label={t.conversation.nextQuestion}
                            disabled={
                              index >= questions.length - 1 || !progress.canAdvance || pending
                            }
                            onClick={() => setIndex(index + 1)}
                          >
                            <ChevronRight aria-hidden="true" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t.conversation.nextQuestion}</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                )}
                {options.map((option, optionIndex) => {
                  const checked = Array.isArray(current)
                    ? current.includes(String(option.value))
                    : !custom && current === option.value;
                  return (
                    <label
                      key={String(option.value)}
                      className="flex min-h-10 cursor-pointer items-start gap-3 rounded-md px-2 py-2 text-base hover:bg-muted"
                    >
                      <input
                        type={question.multiSelect ? "checkbox" : "radio"}
                        aria-label={`${questionDisplayText(option.label.replace(/ \(Recommended\)$/, ""), t)}${option.label.endsWith(" (Recommended)") ? ` (${t.conversation.codexRecommended})` : ""}`}
                        aria-describedby={
                          option.description ? `question-${question.id}-${optionIndex}` : undefined
                        }
                        name={question.id}
                        className="mt-1 size-4 shrink-0"
                        checked={checked}
                        disabled={pending}
                        onChange={() => choose(option.value)}
                        onClick={() => {
                          if (!question.multiSelect && !arrowKey.current)
                            choose(option.value, true);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && !question.multiSelect) {
                            event.preventDefault();
                            choose(option.value, true);
                          }
                        }}
                      />
                      <span className="min-w-0 flex-1">
                        <span>
                          {questionDisplayText(option.label.replace(/ \(Recommended\)$/, ""), t)}
                        </span>
                        {option.label.endsWith(" (Recommended)") && (
                          <small className="ml-2 text-xs text-muted-foreground">
                            {t.conversation.codexRecommended}
                          </small>
                        )}
                        {option.description && (
                          <small
                            id={`question-${question.id}-${optionIndex}`}
                            className="block text-sm text-muted-foreground"
                          >
                            {questionDisplayText(option.description, t)}
                          </small>
                        )}
                      </span>
                      {optionIndex < 9 && (
                        <kbd className="rounded border border-border bg-muted px-1 text-xs text-muted-foreground">
                          {optionIndex + 1}
                        </kbd>
                      )}
                    </label>
                  );
                })}
                {question.options.length > 0 && question.allowOther && (
                  <label className="flex min-h-10 items-center gap-3 px-2 py-2 text-base">
                    <input
                      type="radio"
                      aria-label={t.conversation.other}
                      name={question.id}
                      className="size-4 shrink-0"
                      checked={!!custom}
                      disabled={pending}
                      onChange={chooseOther}
                    />
                    {t.conversation.other}
                    {options.length < 9 && (
                      <kbd className="ml-auto rounded border border-border bg-muted px-1 text-xs text-muted-foreground">
                        {options.length + 1}
                      </kbd>
                    )}
                  </label>
                )}
              </>
            )}
          </>
        ) : (
          <p>{questionDisplayText(request.message, t)}</p>
        )}
      </div>
      {question && !onInput && (
        <div className="sticky bottom-0 flex items-center gap-2 border-t border-border bg-card py-2">
          <Textarea
            aria-label={
              question.options.length === 0 || custom
                ? t.conversation.otherPlaceholder
                : t.conversation.chooseOption
            }
            placeholder={
              question.options.length === 0 || custom
                ? t.conversation.otherPlaceholder
                : t.conversation.chooseOption
            }
            value={
              question.options.length === 0 || custom
                ? typeof current === "string"
                  ? current
                  : ""
                : ""
            }
            disabled={pending || (question.options.length > 0 && !custom)}
            onChange={(event) => answer(event.target.value)}
            rows={1}
          />
        </div>
      )}
      <div data-request-actions className="flex shrink-0 flex-wrap items-center gap-2 py-2">
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="submit"
                variant="primary"
                data-request-approve
                aria-keyshortcuts="Alt+A"
                disabled={pending || (!!question && !answerable)}
              >
                {t.conversation.submit}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t.conversation.submit} (Alt+A)</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                data-request-decline
                aria-keyshortcuts="Alt+D"
                disabled={pending}
                onClick={() => void submit(true)}
              >
                {t.conversation.decline}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t.conversation.decline} (Alt+D)</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
      {error && <p role="alert">{t.conversation.actionFailed}</p>}
    </form>
  );
}
