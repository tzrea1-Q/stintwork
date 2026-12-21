// SPDX-License-Identifier: Apache-2.0
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { recoveryPermission } from "../../recovery-test-fixtures";
import { PermissionPanel, permissionReason } from "./PermissionPanel";

test("derives only explicit reasons", () => {
  expect(permissionReason('{"rawInput":{"paths":["/tmp/a"]}}', "/work")).toEqual({
    kind: "outside",
    path: "/tmp/a",
  });
  expect(permissionReason('{"rawInput":{"network":true}}', "/work")).toEqual({ kind: "network" });
  expect(
    permissionReason('{"rawInput":{"sandbox_permissions":"require_escalated"}}', "/work"),
  ).toEqual({ kind: "escalated" });
  expect(permissionReason('{"rawInput":{"cwd":"/tmp"}}', "/work")).toBeUndefined();
});

test("shows the command, waiting count and always allow option", async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetcher);
  const request = {
    ...recoveryPermission("live"),
    details: JSON.stringify({ rawInput: { command: "echo long command", network: true } }),
    options: [
      { optionId: "yes", name: "Allow once", kind: "allow_once" as const },
      { optionId: "always", name: "Always allow echo", kind: "allow_always" as const },
      { optionId: "no", name: "Decline", kind: "reject_once" as const },
    ],
  };
  render(
    <PermissionPanel
      stintId="s"
      request={request}
      agent="Codex"
      pager={<span role="status">Request 1 of 2</span>}
      events={[]}
    />,
  );
  expect(screen.getByText("echo long command")).toBeVisible();
  expect(screen.getByText("Request 1 of 2")).toBeVisible();
  expect(screen.getByText("Network access")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Always allow echo" }));
  expect(fetcher).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ body: expect.stringContaining('"always"') }),
  );
  vi.unstubAllGlobals();
});

test("derives outside redirect targets from the request cwd", () => {
  const reason = (command: string) =>
    permissionReason(JSON.stringify({ rawInput: { cwd: "/work/project", command } }), "/other");
  expect(
    reason(
      "cd packages/web && test > /private/tmp/ct04-e2e.log 2>&1; tail -15 /private/tmp/ct04-e2e.log",
    ),
  ).toEqual({ kind: "outside", path: "/private/tmp/ct04-e2e.log" });
  expect(reason("echo ok >> /tmp/a 2> /tmp/b &> /tmp/c | tee /tmp/d")).toEqual({
    kind: "outside",
    path: "/tmp/a, /tmp/b, …",
  });
  expect(reason("echo ok > /work/project/result && tee /work/project/file")).toBeUndefined();
});

test("shows a localized always-allow label and the prefix separately", () => {
  const name = "Yes, and don't ask again for `npm test`";
  const request = {
    ...recoveryPermission("live"),
    options: [{ optionId: "always", name, kind: "allow_always" as const }],
  };
  render(<PermissionPanel stintId="s" request={request} agent="Codex" events={[]} />);
  expect(
    screen.getByRole("button", { name: "Always allow commands starting with this" }),
  ).toHaveAttribute("title", name);
  expect(screen.getByText("npm test")).toHaveAttribute("data-truncate");
  expect(screen.getByText("npm test")).toHaveAttribute("title", "npm test");
});

test("reconnecting options remain focusable but cannot answer", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const request = recoveryPermission("reconnecting");
  render(<PermissionPanel stintId="reconnecting" request={request} agent="Codex" events={[]} />);
  for (const name of ["Approve", "Decline"]) {
    const button = screen.getByRole("button", { name });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toHaveAttribute("disabled");
    button.focus();
    expect(button).toHaveFocus();
    await userEvent.click(button);
    await userEvent.keyboard("{Enter}");
  }
  expect(fetcher).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
