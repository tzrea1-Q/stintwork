// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { LanguageProvider } from "../../i18n/language";
import { ReviewOutcome } from "./ReviewOutcome";
import { en } from "../../i18n/en";
import { zhCN } from "../../i18n/zh-CN";

const finding = {
  id: "one",
  axis: "Spec" as const,
  severity: "minor" as const,
  path: "src/a.ts",
  line: 4,
  title: "Finding one",
  body: "Details",
};
afterEach(() => localStorage.clear());
test("uses singular wording for one new finding", () => {
  expect(en.review.findings.fixResult(3, 4, 1)).toBe(
    "The fix resolved 3 of 4 findings. The re-review found 1 new one.",
  );
});
test.each([
  [
    "en",
    "Follow-ups · 1",
    "Earlier findings · 1 fixed",
    "Three fixes in a row left 0 findings. Fix them once more, or accept them.",
  ],
  [
    "zh-CN",
    "后续事项 · 1 条",
    "此前的发现 · 1 条已修复",
    "已连续自动修复 3 次，仍有 0 条发现，由你决定：再修一次，或接受它们。",
  ],
])("shows results and allows selecting follow-ups in %s", (language, followUp, earlier, limit) => {
  localStorage.setItem("stintwork.language", language);
  const select = vi.fn();
  render(
    <LanguageProvider>
      <ReviewOutcome
        open={[]}
        followUps={[finding]}
        earlier={[{ finding, status: "fixed", note: "Reviewer note" }]}
        newCount={1}
        limited
        selected={[]}
        onSelect={select}
      />
    </LanguageProvider>,
  );
  expect(screen.getByText((text) => text.includes(limit))).toBeVisible();
  fireEvent.click(screen.getByText(followUp));
  fireEvent.click(screen.getByRole("checkbox", { name: finding.title }));
  expect(select).toHaveBeenCalledWith("one", true);
  fireEvent.click(screen.getByText(earlier));
  expect(screen.getByText(/Reviewer note/)).toBeVisible();
});

test.each([
  [
    "en",
    "The review found 1 problem.",
    "The fix resolved 1 finding, and 1 is open after the re-review.",
  ],
  ["zh-CN", "审查发现了 1 条问题。", "修复解决了 1 条发现，再审查后还有 1 条。"],
])("describes the review and fix in %s", (language, first, fixed) => {
  localStorage.setItem("stintwork.language", language);
  const props = {
    open: [finding],
    followUps: [],
    earlier: [],
    newCount: 2,
    limited: false,
    selected: [],
    onSelect: vi.fn(),
  };
  const { rerender } = render(
    <LanguageProvider>
      <ReviewOutcome {...props} />
    </LanguageProvider>,
  );
  expect(screen.getByText(first)).toBeVisible();
  rerender(
    <LanguageProvider>
      <ReviewOutcome {...props} earlier={[{ finding, status: "fixed", note: "Done" }]} />
    </LanguageProvider>,
  );
  expect(screen.getByText(fixed)).toBeVisible();
});

test.each([
  [
    "en",
    "The review found 1 problem. Send it back to Codex.",
    "Three fixes in a row left 1 finding. Fix it once more, or accept it.",
    "Nothing is open. You can approve and move to Ship.",
  ],
  [
    "zh-CN",
    "审查发现了 1 条问题。建议全部退回给 Codex 修复。",
    "已连续自动修复 3 次，仍有 1 条发现，由你决定：再修一次，或接受它们。",
    "没有未处理的问题，可以批准并进入交付。",
  ],
])("summary and recommendation in %s", (language, found, limit, empty) => {
  localStorage.setItem("stintwork.language", language);
  const labels = language === "en" ? en : zhCN;
  const props = {
    open: [finding],
    followUps: [],
    earlier: [],
    limited: false,
    selected: [],
    onSelect: vi.fn(),
    recommendation: labels.review.findings.sendRecommendation("Codex", 1),
  };
  const view = render(
    <LanguageProvider>
      <ReviewOutcome {...props} />
    </LanguageProvider>,
  );
  expect(screen.getByText(found)).toBeVisible();
  view.rerender(
    <LanguageProvider>
      <ReviewOutcome {...props} limited />
    </LanguageProvider>,
  );
  expect(screen.getByText(limit)).toBeVisible();
  view.rerender(
    <LanguageProvider>
      <ReviewOutcome
        {...props}
        open={[]}
        recommendation={labels.review.findings.recommendApprove}
      />
    </LanguageProvider>,
  );
  expect(screen.getByText(empty)).toBeVisible();
});

test.each([
  ["en", en],
  ["zh-CN", zhCN],
] as const)("plural review, checks, and current-commit recommendations in %s", (language, t) => {
  localStorage.setItem("stintwork.language", language);
  const props = {
    open: [finding, { ...finding, id: "two" }],
    followUps: [],
    earlier: [],
    limited: false,
    selected: [],
    onSelect: vi.fn(),
  };
  const separator = language === "en" ? " " : "";
  const view = render(
    <LanguageProvider>
      <ReviewOutcome {...props} recommendation={t.review.findings.sendRecommendation("Codex", 2)} />
    </LanguageProvider>,
  );
  expect(
    screen.getByText(
      `${t.review.findings.reviewFound(2)}${separator}${t.review.findings.sendRecommendation("Codex", 2)}`,
    ),
  ).toBeVisible();
  view.rerender(
    <LanguageProvider>
      <ReviewOutcome {...props} open={[]} recommendation={t.review.findings.recommendChecks} />
    </LanguageProvider>,
  );
  expect(screen.getByText(t.review.findings.recommendChecks)).toBeVisible();
  view.rerender(
    <LanguageProvider>
      <ReviewOutcome {...props} open={[]} recommendation={t.review.findings.recommendReview} />
    </LanguageProvider>,
  );
  expect(screen.getByText(t.review.findings.recommendReview)).toBeVisible();
  view.rerender(
    <LanguageProvider>
      <ReviewOutcome {...props} limited />
    </LanguageProvider>,
  );
  expect(screen.getByText(t.review.findings.limitCount(2))).toBeVisible();
});

test.each([
  [
    en,
    "2 checks failed: Test, Lint. Run the checks again first.",
    "The checks have not run yet. Run them first.",
    "Checks also failed: Test.",
  ],
  [
    zhCN,
    "2 项检查未通过：Test, Lint。建议先重新运行检查。",
    "检查还没有运行。请先运行检查。",
    "另有检查未通过：Test。",
  ],
])("check summaries use the requested wording", (t, failed, notRun, also) => {
  expect(t.conversation.closeStage.failedCheckSummary(2, "Test, Lint")).toBe(failed);
  expect(t.conversation.closeStage.checksNotRunSummary).toBe(notRun);
  expect(t.conversation.closeStage.checksAlsoFailed("Test")).toBe(also);
});
