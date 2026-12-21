// SPDX-License-Identifier: Apache-2.0

import {
  type CoreText,
  coreTextEnglish,
  isCoreTextMessage,
  readCoreTextWire,
} from "@stintwork/core";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { type Catalog, en } from "./en";
import { zhCN } from "./zh-CN";

export type Language = "en" | "zh-CN";
export const languageStorageKey = "stintwork.language";

function storedLanguage(): Language | null {
  try {
    const stored = localStorage.getItem(languageStorageKey);
    if (stored === "en" || stored === "zh-CN") return stored;
  } catch {}
  return null;
}

function detectLanguage(): Language {
  return navigator.languages.some((language) => language.split("-")[0].toLowerCase() === "zh")
    ? "zh-CN"
    : "en";
}

function saveProjectLanguage(language: Language) {
  void fetch("/api/project/language", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ language }),
  }).catch(() => {});
}

const LanguageContext = createContext<{
  t: Catalog;
  language: Language;
  setLanguage: (language: Language) => void;
}>({ t: en, language: "en", setLanguage: () => {} });

export function LanguageProvider({
  children,
  syncProject = false,
}: {
  children: ReactNode;
  syncProject?: boolean;
}) {
  const [stored] = useState(storedLanguage);
  const [language, updateLanguage] = useState(() => stored ?? detectLanguage());
  const changed = useRef(false);

  useEffect(() => {
    if (!syncProject) return;
    let mounted = true;
    void fetch("/api/project/language")
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((value: unknown) => {
        if (!mounted || changed.current) return;
        const preference =
          value &&
          typeof value === "object" &&
          "language" in value &&
          (value.language === "en" || value.language === "zh-CN")
            ? value.language
            : null;
        if (stored) {
          if (stored !== preference) saveProjectLanguage(stored);
        } else if (preference) {
          updateLanguage(preference);
          try {
            localStorage.setItem(languageStorageKey, preference);
          } catch {}
        }
      });
    return () => {
      mounted = false;
    };
  }, [stored, syncProject]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  function setLanguage(choice: Language) {
    changed.current = true;
    updateLanguage(choice);
    if (syncProject) saveProjectLanguage(choice);
    try {
      localStorage.setItem(languageStorageKey, choice);
    } catch {}
  }

  return (
    <LanguageContext.Provider value={{ t: language === "en" ? en : zhCN, language, setLanguage }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}

export function stintEventKind(kind: string, labels: Record<string, string>) {
  return Object.hasOwn(labels, kind) ? labels[kind] : kind;
}

export function ticketStatus(status: string, t: Catalog, gateResolved = false) {
  if (gateResolved) return t.stints.resolved;
  const labels = t.stints.ticketStatuses;
  return Object.hasOwn(labels, status)
    ? labels[status as keyof typeof labels]
    : t.stints.otherTicketStatus;
}

export function renderCoreText(message: unknown, english: string, t: Catalog): string {
  if (t === en || !isCoreTextMessage(message)) return english;
  const entry = t.coreText[message.code];
  return typeof entry === "string"
    ? entry
    : "params" in message
      ? Reflect.apply(entry, undefined, [message.params])
      : english;
}

// Only system diagnostics may use the exact English copy from older logs.
export function eventError(message: unknown, original: string, t: Catalog): string {
  if (isCoreTextMessage(message)) return renderCoreText(message, original, t);
  const timeout =
    /^(Could not resume stint: )?Recovery setup exceeded (\d+(?:\.\d+)?) seconds\.$/.exec(original);
  if (timeout) {
    const detail = t.stints.recovery.setupTimeout(timeout[2]);
    return timeout[1] && t !== en
      ? t.coreText["server.recoveryFailed"]({ detail })
      : (timeout[1] ?? "") + detail;
  }
  const code = Object.entries(coreTextEnglish).find(([, text]) => text === original)?.[0];
  return code ? renderCoreText({ code }, original, t) : original;
}

export class CoreTextError extends Error {
  readonly reasonMessage: unknown;

  constructor(response: { reason?: unknown; reasonMessage?: unknown }, fallback: string) {
    const entry = isCoreTextMessage(response.reasonMessage)
      ? en.coreText[response.reasonMessage.code]
      : undefined;
    super(
      typeof response.reason === "string"
        ? response.reason
        : typeof entry === "string"
          ? entry
          : fallback,
    );
    this.reasonMessage = response.reasonMessage;
  }
}

export function useErrorText<Key extends string = never>(labels?: Record<Key, string>) {
  const { t } = useLanguage();
  const [failure, setFailure] = useState<string | Error | { key: Key }>("");
  const error =
    typeof failure === "string"
      ? failure
      : failure instanceof CoreTextError
        ? renderCoreText(failure.reasonMessage, failure.message, t)
        : failure instanceof SyntaxError
          ? t.connection.errors.invalidResponse
          : failure instanceof Error || failure instanceof DOMException
            ? failure.name === "NetworkError" ||
              (failure instanceof TypeError &&
                [
                  "Failed to fetch",
                  "Load failed",
                  "NetworkError when attempting to fetch resource.",
                ].includes(failure.message))
              ? t.connection.errors.unreachable
              : failure.message
            : (labels?.[failure.key] ?? "");
  return [error, setFailure] as const;
}

export function translateCoreText(value: CoreText | null, t: Catalog): string {
  return renderCoreText(value, value?.text ?? "", t);
}

export async function readResponseJson(response: Response) {
  if (response.ok) return readCoreTextWire(await response.json()) as ReturnType<typeof JSON.parse>;
  const raw = await response.text();
  try {
    const body = JSON.parse(raw);
    return body &&
      typeof body === "object" &&
      !Array.isArray(body) &&
      (typeof body.reason === "string" || isCoreTextMessage(body.reasonMessage))
      ? body
      : { reason: raw || response.statusText, code: body?.code };
  } catch {
    return { reason: raw || response.statusText };
  }
}
