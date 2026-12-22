// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { attentionSnapshot } from "./attention-test-fixtures";
import { en } from "./i18n/en";
import { LanguageProvider } from "./i18n/language";
import { alerts, notificationPreference, useAttentionAlerts } from "./useAttentionAlerts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});
test("desktop default and explicit preferences", () => {
  expect(notificationPreference(null, "App Electron/44")).toBe(true);
  expect(notificationPreference(null, "browser")).toBe(false);
  expect(notificationPreference("disabled", "App Electron/44")).toBe(false);
  expect(notificationPreference("enabled", "browser")).toBe(true);
});
test("alerts deduplicate stable request ids", () => {
  const snapshot = attentionSnapshot();
  snapshot.attentionItems.push(snapshot.attentionItems[0]);
  const result = alerts(snapshot, en, "en");
  expect(result.filter((item) => item.body.includes("Check project request"))).toHaveLength(1);
  expect(result[0].body).toContain("First work item · ");
});
test("only new unfocused requests notify, focused requests stay seen and click focuses", () => {
  localStorage.setItem("stintwork.attention-notifications", "enabled");
  const notify = vi.fn(function (this: { onclick?: () => void }) {});
  vi.stubGlobal("Notification", Object.assign(notify, { permission: "granted" }));
  const focused = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const focus = vi.spyOn(window, "focus").mockImplementation(() => {});
  function App({ ids }: { ids: string[] }) {
    const state = useAttentionAlerts(attentionSnapshot(ids));
    return (
      <button type="button" onClick={state.toggle}>
        toggle
      </button>
    );
  }
  const view = render(
    <LanguageProvider>
      <App ids={["a"]} />
    </LanguageProvider>,
  );
  view.rerender(
    <LanguageProvider>
      <App ids={["a", "b"]} />
    </LanguageProvider>,
  );
  expect(notify).not.toHaveBeenCalled();
  focused.mockReturnValue(false);
  view.rerender(
    <LanguageProvider>
      <App ids={["a", "b", "c"]} />
    </LanguageProvider>,
  );
  expect(notify).toHaveBeenCalledTimes(1);
  const notification = notify.mock.instances[0] as unknown as { onclick: () => void };
  notification.onclick();
  expect(focus).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button"));
  expect(localStorage.getItem("stintwork.attention-notifications")).toBe("disabled");
});

test("conversation question, reply and close-stage requests produce alerts", async () => {
  const { recoverySnapshot, recoveryStint } = await import("./recovery-test-fixtures");
  const active = {
    ...recoveryStint("resumed"),
    stage: "tickets",
    waiting: true,
    events: [
      {
        type: "question_request" as const,
        requestId: "q",
        message: "Choose",
        questions: [],
        schema: {},
      },
    ],
  };
  const snapshot = recoverySnapshot(active);
  const item = snapshot.workItems[0];
  item.workflow = "feature";
  item.stage = "tickets";
  item.tickets = [];
  expect(
    alerts(snapshot, en, "en").some((alert) => alert.body.includes(en.conversation.inputRequested)),
  ).toBe(true);
  item.activeStint = { ...active, events: [] };
  expect(alerts(snapshot, en, "en").some((alert) => alert.key.includes("reply:"))).toBe(true);
  item.stage = "spec";
  item.activeStint = { ...active, stage: "spec", events: [] };
  expect(alerts(snapshot, en, "en").some((alert) => alert.key.includes("gate-ready:"))).toBe(true);
});

test.each(["desktop", "browser"] as const)("Dock alerts in %s mode", (mode) => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
    mode === "desktop" ? "Electron/44" : "Browser",
  );
  const set = vi.fn().mockResolvedValue(undefined);
  const clear = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "setAppBadge", { configurable: true, value: set });
  Object.defineProperty(navigator, "clearAppBadge", { configurable: true, value: clear });
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  const focused = vi.spyOn(document, "hasFocus").mockReturnValue(false);
  vi.stubGlobal("Notification", undefined);
  localStorage.setItem("stintwork.attention-notifications", "enabled");
  function App({ ids }: { ids: string[] }) {
    useAttentionAlerts(attentionSnapshot(ids));
    return null;
  }
  const element = (ids: string[]) => (
    <LanguageProvider>
      <App ids={ids} />
    </LanguageProvider>
  );
  const view = render(element(["a"]));
  expect(open).not.toHaveBeenCalled();
  if (mode === "desktop") expect(set).toHaveBeenLastCalledWith(1);
  view.rerender(element(["a", "b", "c"]));
  if (mode === "desktop") {
    expect(set).toHaveBeenLastCalledWith(3);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith("stintwork:attention");
  } else {
    expect(set).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  }
  focused.mockReturnValue(true);
  view.rerender(element(["a", "b", "c", "d"]));
  expect(open).toHaveBeenCalledTimes(mode === "desktop" ? 1 : 0);
  view.rerender(element([]));
  if (mode === "desktop") expect(clear).toHaveBeenCalled();
  view.unmount();
  if (mode === "desktop") expect(clear).toHaveBeenCalledTimes(2);
  Reflect.deleteProperty(navigator, "setAppBadge");
  Reflect.deleteProperty(navigator, "clearAppBadge");
});

test("disabled desktop alerts clear the badge and do not bounce", () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Electron/44");
  const clear = vi.fn().mockRejectedValue(new Error("unavailable"));
  Object.defineProperty(navigator, "clearAppBadge", { configurable: true, value: clear });
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  localStorage.setItem("stintwork.attention-notifications", "disabled");
  function App({ ids }: { ids: string[] }) {
    useAttentionAlerts(attentionSnapshot(ids));
    return null;
  }
  const view = render(
    <LanguageProvider>
      <App ids={["a"]} />
    </LanguageProvider>,
  );
  view.rerender(
    <LanguageProvider>
      <App ids={["a", "b"]} />
    </LanguageProvider>,
  );
  expect(open).not.toHaveBeenCalled();
  expect(clear).toHaveBeenCalled();
  view.unmount();
  Reflect.deleteProperty(navigator, "clearAppBadge");
});

test("desktop notification click asks the main process to show its window", () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Electron/44");
  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  const notify = vi.fn(function (this: { onclick?: () => void }) {});
  vi.stubGlobal("Notification", Object.assign(notify, { permission: "granted" }));
  function App({ ids }: { ids: string[] }) {
    useAttentionAlerts(attentionSnapshot(ids));
    return null;
  }
  const view = render(
    <LanguageProvider>
      <App ids={["a"]} />
    </LanguageProvider>,
  );
  view.rerender(
    <LanguageProvider>
      <App ids={["a", "b"]} />
    </LanguageProvider>,
  );
  (notify.mock.instances[0] as unknown as { onclick: () => void }).onclick();
  expect(open).toHaveBeenCalledWith("stintwork:show");
});
