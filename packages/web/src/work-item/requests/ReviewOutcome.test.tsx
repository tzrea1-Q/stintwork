// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { LanguageProvider } from "../../i18n/language";
import { ReviewOutcome } from "./ReviewOutcome";
import { en } from "../../i18n/en";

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
    "Earlier findings · 1 fixed, 0 not fixed",
    "3 automatic fixes were made in a row. These findings remain, so the decision is yours.",
  ],
  [
    "zh-CN",
    "后续事项 · 1 条",
    "此前的发现 · 1 条已修复，0 条未修复",
    "已连续自动修复 3 次，仍有这些发现，由你决定下一步。",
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
  expect(screen.getByText(limit)).toBeVisible();
  fireEvent.click(screen.getByText(followUp));
  fireEvent.click(screen.getByRole("checkbox", { name: finding.title }));
  expect(select).toHaveBeenCalledWith("one", true);
  fireEvent.click(screen.getByText(earlier));
  expect(screen.getByText(/Reviewer note/)).toBeVisible();
});

test.each([
  [
    "en",
    "The review found 1 finding.",
    "The fix resolved 1 of 1 finding. The re-review found 2 new ones.",
  ],
  ["zh-CN", "审查发现了 1 条问题。", "修复解决了 1 条发现中的 1 条，再审查又发现 2 条新的。"],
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
