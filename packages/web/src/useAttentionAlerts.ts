// SPDX-License-Identifier: Apache-2.0
import type { AttentionItem, ProjectSnapshot } from "@stintwork/core";
import { useEffect, useRef, useState } from "react";
import { agentName } from "./agent-name";
import { type Catalog, en } from "./i18n/en";
import { type Language, useLanguage } from "./i18n/language";
import { stageName } from "./i18n/workflow-names";
import { additionalRequests, conversationAttentionItems } from "./work-item/requests/queue";

const preferenceKey = "stintwork.attention-notifications";

export function attentionTitle(
  item: AttentionItem,
  t: Catalog,
  language: Language,
  agent = item.agent ?? "",
  stage = item.kind === "gate-ready" || item.kind === "approval-stale" ? item.stage : "",
) {
  if (item.kind === "memory-proposal") return t.needsYou.memoryProposalTitle(item.path);
  if (item.kind === "approval-stale" && language === "en")
    return stage === item.stage ? item.title : t.needsYou.staleApprovalTitle(stage);
  if (language === "en") return item.title;
  switch (item.kind) {
    case "permission":
      return item.title === en.needsYou.permissionRequested
        ? t.needsYou.permissionRequested
        : t.needsYou.permissionRequest(item.title);
    case "handoff-unresolved":
      return t.needsYou.unresolvedHandoff;
    case "approval-stale":
      return t.needsYou.staleApprovalTitle(stage);
    case "gate-ready":
      return t.needsYou.stageReady(stage);
    case "login-required":
      return t.needsYou.loginTitle(agent);
    case "checkpoint-warning":
      return item.warnings.some((warning) => !warning.excluded)
        ? t.needsYou.riskyCommitted
        : t.needsYou.riskyExcluded;
    default:
      return (item as AttentionItem).title;
  }
}

export function attentionStageName(
  item: AttentionItem,
  snapshot: Pick<ProjectSnapshot, "workItems" | "workflows">,
  t: Catalog,
) {
  if (item.kind !== "gate-ready" && item.kind !== "approval-stale") return undefined;
  const workItem = snapshot.workItems.find(({ slug }) => slug === item.workItem);
  const workflow = workItem && snapshot.workflows[workItem.workflow];
  const stage = workflow?.stages.find(({ id }) => id === item.stage);
  return workflow && stage ? stageName(workflow, stage, t) : item.stage;
}

export function alerts(snapshot: ProjectSnapshot, t: Catalog, language: Language) {
  const result = new Map<string, { key: string; body: string }>();
  const add = (slug: string | undefined, id: string, title: string) => {
    const key = JSON.stringify([slug ?? "", id]);
    const name = snapshot.workItems.find((item) => item.slug === slug)?.title ?? snapshot.name;
    result.set(key, { key, body: `${name} · ${title}` });
  };
  for (const item of conversationAttentionItems(snapshot))
    add(
      item.workItem ?? undefined,
      item.id,
      attentionTitle(item, t, language, undefined, attentionStageName(item, snapshot, t)),
    );
  for (const { workItem, request } of additionalRequests(snapshot)) {
    const workflow = snapshot.workflows[workItem.workflow];
    const stage = workflow.stages.find((entry) => entry.id === workItem.stage);
    const current = stage ? stageName(workflow, stage, t) : (workItem.stage ?? "");
    let title: string;
    switch (request.kind) {
      case "question":
        title = t.conversation.inputRequested;
        break;
      case "reply":
        title = t.conversation.agentWaiting(
          agentName(workItem.activeStint?.agent ?? "", snapshot.agents),
        );
        break;
      case "ship":
        title = t.review.ship.ship;
        break;
      case "conflict-merge":
        title = t.review.ship.conflicts;
        break;
      case "restart":
        title =
          request.stint.status === "preparation-failed"
            ? t.conversation.nextStart.preparationFailed
            : t.stints.startNewStint;
        break;
      case "recovery":
        title =
          workItem.sequence?.state === "paused"
            ? t.conversation.sequence.pausedTitle
            : t.conversation.nextStart.failed(
                current,
                agentName(workItem.nextStart?.agent ?? "", snapshot.agents),
              );
        break;
      case "close-stage": {
        const next = workflow.stages.find((entry) => entry.id === request.gate.nextStage);
        title = workItem.recoveryCleanupBlocked
          ? t.conversation.closeStage.recoveryTitle
          : t.conversation.closeStage.title(next ? stageName(workflow, next, t) : "");
        break;
      }
      default:
        continue;
    }
    add(workItem.slug, request.id, title);
  }
  return [...result.values()];
}

export function isDesktopApp(userAgent: string) {
  return /\bElectron\//.test(userAgent);
}

export function notificationPreference(value: string | null, userAgent: string) {
  return value === "enabled" || (value !== "disabled" && isDesktopApp(userAgent));
}

export function useAttentionAlerts(snapshot: ProjectSnapshot) {
  const { attentionItems: items, name: projectName } = snapshot;
  const { t, language } = useLanguage();
  const [enabled, setEnabled] = useState(() => {
    try {
      return notificationPreference(localStorage.getItem(preferenceKey), navigator.userAgent);
    } catch {
      return notificationPreference(null, navigator.userAgent);
    }
  });
  const [error, setError] = useState("");
  const [requesting, setRequesting] = useState(false);
  const seen = useRef<Set<string>>();
  const supported = typeof Notification !== "undefined";

  useEffect(() => {
    const original = document.title;
    return () => {
      document.title = original;
    };
  }, []);

  useEffect(() => {
    document.title = `${items.some((item) => item.kind === "permission") ? `${t.needsYou.pendingPermissions} · ` : ""}${t.needsYou.tabTitle(items.length, projectName)}`;
  }, [items, projectName, t]);

  useEffect(() => {
    if (!isDesktopApp(navigator.userAgent)) return;
    const count = enabled ? alerts({ ...snapshot, attentionItems: items }, t, language).length : 0;
    try {
      const result = count ? navigator.setAppBadge?.(count) : navigator.clearAppBadge?.();
      void result?.catch(() => {});
    } catch {}
  }, [snapshot, items, enabled, t, language]);

  useEffect(() => {
    return () => {
      if (!isDesktopApp(navigator.userAgent)) return;
      try {
        void navigator.clearAppBadge?.().catch(() => {});
      } catch {}
    };
  }, []);

  useEffect(() => {
    const previous = seen.current;
    let bounce = false;
    seen.current ??= new Set();
    for (const item of alerts({ ...snapshot, attentionItems: items }, t, language)) {
      if (previous && !previous.has(item.key) && enabled && !document.hasFocus()) {
        bounce = true;
        if (supported && Notification.permission === "granted")
          try {
            const notification = new Notification(t.needsYou.notificationTitle(projectName), {
              body: item.body,
              tag: item.key,
            });
            notification.onclick = () => {
              if (isDesktopApp(navigator.userAgent)) window.open("stintwork:show");
              else window.focus();
            };
          } catch {
            setError(t.needsYou.notificationsUnavailable);
          }
      }
      seen.current.add(item.key);
    }
    if (bounce && isDesktopApp(navigator.userAgent)) window.open("stintwork:attention");
  }, [
    snapshot,
    items,
    snapshot.workItems,
    snapshot.workflows,
    enabled,
    supported,
    projectName,
    t,
    language,
  ]);

  async function toggle() {
    if (!supported || requesting) return;
    setError("");
    let next = false;
    if (!enabled) {
      setRequesting(true);
      try {
        next = (await Notification.requestPermission()) === "granted";
        if (!next) setError(t.needsYou.notificationsDenied);
      } catch {
        setError(t.needsYou.notificationsFailed);
      } finally {
        setRequesting(false);
      }
    }
    setEnabled(next);
    try {
      if (next) localStorage.setItem(preferenceKey, "enabled");
      else localStorage.setItem(preferenceKey, "disabled");
    } catch {
      setError(t.needsYou.preferenceFailed);
    }
  }

  return { enabled, supported, requesting, error, toggle };
}
