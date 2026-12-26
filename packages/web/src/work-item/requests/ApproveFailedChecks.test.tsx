// SPDX-License-Identifier: Apache-2.0
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { en } from "../../i18n/en";
import { zhCN } from "../../i18n/zh-CN";
import { ApproveFailedChecks } from "./ApproveFailedChecks";

for (const [language, t] of [
  ["en", en],
  ["zh-CN", zhCN],
] as const) {
  test.each([0, 1, 2, 3])(`${language} records reason %i and details`, async (index) => {
    const approve = vi.fn();
    const user = userEvent.setup();
    render(
      <ApproveFailedChecks
        slug="first"
        open
        onOpenChange={() => {}}
        checks={[
          {
            name: "test",
            command: "test",
            status: "failed",
            commit: "abc",
            durationMs: 1,
            outputExcerpt: "FAIL example\nfull output",
          },
        ]}
        total={5}
        findings={2}
        busy={false}
        error=""
        t={t}
        onApprove={approve}
        onRun={() => {}}
      />,
    );
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText(t.conversation.closeStage.failedSummary(1, 5, "test")),
    ).toBeVisible();
    expect(within(dialog).getByText("FAIL example")).toBeVisible();
    expect(within(dialog).queryByText("abc")).toBeNull();
    expect(within(dialog).getByText(t.conversation.closeStage.failedEffect(2))).toBeVisible();
    const button = within(dialog).getByRole("button", {
      name: t.conversation.closeStage.approveAnyway,
    });
    expect(button).toBeDisabled();
    await user.click(
      within(dialog).getByRole("radio", { name: t.conversation.closeStage.failedReasons[index] }),
    );
    if (index === 3) expect(button).toBeDisabled();
    await user.type(within(dialog).getByRole("textbox"), "detail");
    await user.click(button);
    expect(approve).toHaveBeenCalledWith(
      index === 3 ? "detail" : `${t.conversation.closeStage.failedReasons[index]} — detail`,
    );
  });
  test.each([0, 1, 2])(`${language} records preset %i without details`, async (index) => {
    const approve = vi.fn();
    render(
      <ApproveFailedChecks
        slug="first"
        open
        onOpenChange={() => {}}
        checks={[]}
        total={1}
        findings={0}
        busy={false}
        error=""
        t={t}
        onApprove={approve}
        onRun={() => {}}
      />,
    );
    await userEvent.click(
      screen.getByRole("radio", { name: t.conversation.closeStage.failedReasons[index] }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: t.conversation.closeStage.approveAnyway }),
    );
    expect(approve).toHaveBeenCalledWith(t.conversation.closeStage.failedReasons[index]);
  });
  test(`${language} resets reason and details when reopened`, async () => {
    const props = {
      slug: "first",
      open: true,
      onOpenChange: vi.fn(),
      checks: [],
      total: 1,
      findings: 0,
      busy: false,
      error: "",
      t,
      onApprove: vi.fn(),
      onRun: vi.fn(),
    };
    const { rerender } = render(<ApproveFailedChecks {...props} />);
    await userEvent.click(
      screen.getByRole("radio", { name: t.conversation.closeStage.failedReasons[3] }),
    );
    expect(screen.getByRole("textbox")).toHaveFocus();
    await userEvent.type(screen.getByRole("textbox"), "reason");
    rerender(<ApproveFailedChecks {...props} open={false} />);
    rerender(<ApproveFailedChecks {...props} />);
    expect(
      screen.getByRole("radio", { name: t.conversation.closeStage.failedReasons[3] }),
    ).not.toBeChecked();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  test(`${language} shows progress, errors and retry`, async () => {
    const run = vi.fn();
    const props = {
      slug: "first",
      open: true,
      onOpenChange: vi.fn(),
      checks: [],
      total: 1,
      findings: 0,
      busy: true,
      error: "",
      t,
      onApprove: vi.fn(),
      onRun: run,
    };
    const { rerender } = render(<ApproveFailedChecks {...props} busy={false} />);
    await userEvent.click(
      screen.getByRole("radio", { name: t.conversation.closeStage.failedReasons[3] }),
    );
    await userEvent.type(screen.getByRole("textbox"), "detail");
    rerender(<ApproveFailedChecks {...props} />);
    expect(
      screen.getByRole("button", { name: t.conversation.closeStage.approvingAnyway }),
    ).toBeDisabled();
    rerender(<ApproveFailedChecks {...props} busy={false} error="error" />);
    expect(screen.getByRole("alert")).toHaveTextContent("error");
    expect(screen.getByRole("textbox")).toHaveValue("detail");
    expect(
      screen.getByRole("radio", { name: t.conversation.closeStage.failedReasons[3] }),
    ).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: t.review.findings.runAgain }));
    expect(run).toHaveBeenCalledOnce();
  });
}

test("failed retry opens both complete outputs, retry first", async () => {
  const fetchOutput = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    return new Response(url.includes("attempt=retry") ? "complete retry" : "complete first");
  });
  try {
    render(
      <ApproveFailedChecks
        slug="first"
        open
        onOpenChange={() => {}}
        checks={[
          {
            name: "test",
            command: "test",
            status: "failed",
            commit: "abc",
            executionId: "id",
            durationMs: 2,
            outputExcerpt: "first",
            outputLength: 14,
            retry: {
              command: "retry",
              status: "failed",
              durationMs: 1,
              firstDurationMs: 2,
              outputExcerpt: "retry",
              outputLength: 14,
            },
          },
        ]}
        total={1}
        findings={0}
        busy={false}
        error=""
        t={en}
        onApprove={() => {}}
        onRun={() => {}}
      />,
    );
    expect(screen.getByText(/retry · retry failed too/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: /test/ }));
    expect(await screen.findByText("complete retry")).toBeVisible();
    expect(await screen.findByText("complete first")).toBeVisible();
    expect(
      screen
        .getByText("complete retry")
        .compareDocumentPosition(screen.getByText("complete first")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  } finally {
    fetchOutput.mockRestore();
  }
});
