// SPDX-License-Identifier: Apache-2.0
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { en } from "../../i18n/en";
import { zhCN } from "../../i18n/zh-CN";
import { recoverySnapshot } from "../../recovery-test-fixtures";
import { RestoreWorktreeCard } from "./RestoreWorktreeCard";

test("counts handle zero and singular in both languages", () => {
  expect(en.conversation.missingWorktree.details("branch", 0, 0)).toBe(
    "branch · 0 commits of its own",
  );
  expect(en.conversation.missingWorktree.details("branch", 1, 1)).toBe(
    "branch · 1 commit of its own · 1 commit behind main",
  );
  expect(en.conversation.missingWorktree.details("branch", 2, 2)).toContain("2 commits behind");
  expect(zhCN.conversation.missingWorktree.details("branch", 0, 0)).not.toContain("落后");
});

test("a refusal remains visible and restoration can be retried", async () => {
  const user = userEvent.setup();
  const item = recoverySnapshot().workItems[0];
  item.missingWorktree = { ownCommits: 1, behind: 0 };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ reason: "Path occupied" }), { status: 409 }),
    )
    .mockResolvedValueOnce(new Response("{}"));
  const refresh = vi.fn();
  window.addEventListener("stintwork:refresh-project", refresh);
  const view = render(<RestoreWorktreeCard state={{ item, t: en }} />);
  await user.click(screen.getByRole("button", { name: "Restore worktree" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Path occupied");
  await user.click(screen.getByRole("button", { name: "Restore worktree" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  view.unmount();
  window.removeEventListener("stintwork:refresh-project", refresh);
  fetcher.mockRestore();
});
