// SPDX-License-Identifier: Apache-2.0
import { summarizeStint } from "@stintwork/core";
import { render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { HandoffCard } from "./HandoffCard";
import { LanguageProvider, languageStorageKey } from "./i18n/language";
import { recoveryStint } from "./recovery-test-fixtures";

afterEach(() => localStorage.removeItem(languageStorageKey));
test.each([
  ["en", ["Where I stopped", "Unresolved", "Suggested next"], ["Done.", "None", "Review."]],
  ["zh-CN", ["停在哪里", "未解决", "建议的下一步"], ["已完成。", "需确认范围。", "检查结果。"]],
] as const)(
  "%s displays localized headings for structured handoff logs",
  (language, headings, content) => {
    localStorage.setItem(languageStorageKey, language);
    const summary = summarizeStint({
      ...recoveryStint(),
      status: "finished",
      endedAt: "2026-10-26T11:00:00Z",
      handoff: {
        stint: "recovery-stint",
        agent: "codex",
        stoppedAt: content[0],
        unresolved: content[1],
        nextStep: content[2],
      },
    });
    render(
      <LanguageProvider>
        <HandoffCard stint={summary} />
      </LanguageProvider>,
    );
    const article = screen.getByRole("article");
    for (const heading of headings)
      expect(within(article).getByText(heading, { selector: "dt" })).toBeVisible();
    for (const text of content) expect(within(article).getByText(text)).toBeVisible();
  },
);

test("compact handoff is neutral while collecting, then reflects the ended result", async () => {
  const { default: userEvent } = await import("@testing-library/user-event");
  const running = summarizeStint({ ...recoveryStint(), status: "running", handoff: null });
  const view = render(
    <LanguageProvider>
      <HandoffCard stint={running} compact raw="Writing handoff" />
    </LanguageProvider>,
  );
  expect(screen.getByRole("button", { name: "Collecting the handoff…" })).toBeVisible();
  expect(screen.queryByText("Handoff unavailable")).toBeNull();
  expect(screen.queryByRole("img", { name: "Warning" })).toBeNull();
  await userEvent.setup().click(screen.getByRole("button", { name: "Collecting the handoff…" }));
  expect(screen.getByText("Writing handoff")).toBeVisible();
  const ended = {
    ...running,
    status: "finished" as const,
    handoff: {
      stint: running.id,
      agent: "codex" as const,
      stoppedAt: "Done",
      unresolved: "None",
      nextStep: "Review",
    },
  };
  view.rerender(
    <LanguageProvider>
      <HandoffCard stint={ended} compact />
    </LanguageProvider>,
  );
  expect(screen.getByRole("button", { name: "Handoff" })).toBeVisible();
  expect(screen.queryByText("Handoff unavailable")).toBeNull();
  view.rerender(
    <LanguageProvider>
      <HandoffCard stint={{ ...ended, handoff: null, handoffError: "No response" }} compact />
    </LanguageProvider>,
  );
  const missingButton = screen.getByRole("button", { name: /Handoff unavailable/ });
  if (missingButton.getAttribute("aria-expanded") !== "true")
    await userEvent.setup().click(missingButton);
  expect(screen.getByText(/No response/)).toBeVisible();
});
