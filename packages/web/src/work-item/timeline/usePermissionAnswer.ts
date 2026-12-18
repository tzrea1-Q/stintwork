// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { CoreTextError, readResponseJson, useErrorText, useLanguage } from "../../i18n/language";

type AnswerState = "waiting" | "answering" | "failed";
const answers = new Map<
  string,
  { state: AnswerState; locked: boolean; settled: boolean; listeners: Set<() => void> }
>();
function entry(key: string) {
  let value = answers.get(key);
  if (!value) {
    value = { state: "waiting", locked: false, settled: false, listeners: new Set() };
    answers.set(key, value);
  }
  return value;
}

export function usePermissionAnswer(
  stintId: string,
  request: { requestId: string; attemptId?: string },
  {
    notify = true,
    onError,
    onSuccess,
  }: { notify?: boolean; onError?: (reason: string | Error) => void; onSuccess?: () => void } = {},
) {
  const { t } = useLanguage();
  const key = JSON.stringify([stintId, request.requestId, request.attemptId]);
  const subscribe = useCallback(
    (listener: () => void) => {
      const current = entry(key);
      current.listeners.add(listener);
      return () => {
        current.listeners.delete(listener);
        if (!current.listeners.size && (!current.locked || current.settled)) answers.delete(key);
      };
    },
    [key],
  );
  const state = useSyncExternalStore(
    subscribe,
    () => entry(key).state,
    () => "waiting" as const,
  );
  useEffect(
    () => () => {
      const current = answers.get(key);
      if (current && !current.listeners.size && (!current.locked || current.settled))
        answers.delete(key);
    },
    [key],
  );
  const shared = entry(key);
  const setState = (state: AnswerState) => {
    shared.state = state;
    shared.listeners.forEach((listener) => {
      listener();
    });
  };
  const [error, setError] = useErrorText();
  async function answer(optionId: string): Promise<boolean> {
    if (shared.locked) return false;
    shared.locked = true;
    setState("answering");
    setError("");
    onError?.("");
    try {
      const response = await fetch(
        `/api/stints/${encodeURIComponent(stintId)}/permissions/${encodeURIComponent(request.requestId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            optionId,
            ...(request.attemptId ? { attemptId: request.attemptId } : {}),
          }),
        },
      );
      if (!response.ok)
        throw new CoreTextError(await readResponseJson(response), t.needsYou.permissionFailed);
      onSuccess?.();
      if (notify) toast.success(t.actionToast.permissionAnswered);
      shared.settled = true;
      if (!shared.listeners.size) answers.delete(key);
      return true;
    } catch (cause) {
      if (notify) toast.error(t.actionToast.failed);
      const reason =
        cause instanceof CoreTextError && cause.reasonMessage !== undefined
          ? cause
          : cause instanceof Error
            ? cause.message
            : t.needsYou.permissionFailed;
      if (onError) onError(reason);
      else setError(reason);
      shared.locked = false;
      setState("failed");
      if (!shared.listeners.size) answers.delete(key);
      return false;
    }
  }
  return { state, error, answer };
}
