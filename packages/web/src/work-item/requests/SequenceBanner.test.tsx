// SPDX-License-Identifier: Apache-2.0
import { ticketConflictFixture } from "../../ticket-stint-fixture";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { en } from "../../i18n/en";
import { zhCN } from "../../i18n/zh-CN";
import type { DrawerState } from "../useDrawerState";
import { SequenceBanner } from "./SequenceBanner";

afterEach(() => vi.restoreAllMocks());

test.each([
  [
    en,
    "Waiting for your reply",
    "Ticket 02 is not resolved yet. Reply below to continue this stint.",
  ],
  [zhCN, "等待你的回复", "工单 02 尚未解决，请在下方回复以继续当前 Stint。"],
] as const)("waiting explains how to continue", (t, title, label) => {
  render(
    <SequenceBanner
      state={
        {
          t,
          item: { slug: "first", sequence: { state: "waiting", ticket: 2 }, activeStint: {} },
        } as unknown as DrawerState
      }
    />,
  );
  expect(screen.getByText(label)).toBeVisible();
  expect(screen.getByText(title)).toHaveClass("text-base", "font-medium");
  expect(screen.getByRole("status")).toHaveAttribute("data-composer-banner-surface", "attached");
  expect(screen.queryByRole("button")).toBeNull();
});

test("resume sends the explicit sequence action", async () => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 202 }));
  render(
    <SequenceBanner
      state={
        {
          t: en,
          item: {
            slug: "first",
            tickets: [
              {
                number: 2,
                status: "ready-for-agent",
                blockedBy: [],
                resolved: false,
                title: "Second",
              },
            ],
            sequence: { state: "paused", reason: "stint-ended", ticket: 2 },
            activeStint: null,
          },
        } as unknown as DrawerState
      }
    />,
  );
  expect(screen.getByText("Ticket sequence paused")).toHaveClass("text-base", "font-medium");
  expect(screen.getByRole("button", { name: en.conversation.sequence.continueAll(1) })).toHaveClass(
    "bg-primary",
  );
  await userEvent.click(
    screen.getByRole("button", { name: en.conversation.sequence.continueAll(1) }),
  );
  expect(fetcher).toHaveBeenCalledWith(
    "/api/work-items/first/sequence/resume",
    expect.objectContaining({ method: "POST" }),
  );
});

test.each([
  [
    { state: "paused", reason: "no-eligible", selection: "blocked", ticket: 3, tickets: [2] },
    "工单 03 被工单 02 阻塞。",
  ],
  [
    { state: "paused", reason: "no-eligible", selection: "cycle", tickets: [2, 4] },
    "工单 02 与 04 循环依赖。",
  ],
  [
    {
      state: "paused",
      reason: "no-eligible",
      selection: "unknown-blocker",
      ticket: 5,
      tickets: [9],
    },
    "工单 05 依赖不存在的工单 9。",
  ],
  [{ state: "paused", reason: "tracker-unavailable" }, "无法读取工单。"],
] as const)("explains paused tracker and dependency reasons", (sequence, message) => {
  render(
    <SequenceBanner
      state={
        { t: zhCN, item: { slug: "first", sequence, activeStint: null } } as unknown as DrawerState
      }
    />,
  );
  expect(screen.getByText(`${message}修改工单状态或依赖后继续。`)).toBeVisible();
  expect(screen.getByText("工单序列已暂停")).toBeVisible();
  expect(screen.getByRole("button", { name: "继续" })).toBeDisabled();
});

test.each([
  ["All tickets (3)", "Continue all tickets (3)", { kind: "all" }],
  ["This round (01, 03)", "Continue round · tickets 01, 03", { kind: "round", tickets: [1, 3] }],
  ["One ticket (01)", "Continue ticket 01", { kind: "ticket", ticket: 1 }],
] as const)("continues with %s", async (choice, label, scope) => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 202 }));
  const ticket = (number: number, blockedBy: number[]) => ({
    number,
    blockedBy,
    status: "ready-for-agent",
    resolved: false,
    blocked: false,
    slug: String(number),
    title: String(number),
    path: String(number),
    body: "",
    comments: [],
  });
  render(
    <SequenceBanner
      state={
        {
          t: en,
          item: {
            slug: "first",
            tickets: [ticket(1, []), ticket(2, [1]), ticket(3, [])],
            sequence: { state: "paused", reason: "round-done", round: 1 },
          },
        } as unknown as DrawerState
      }
    />,
  );
  expect(screen.getByText("Round 1 done")).toBeVisible();
  await userEvent.click(screen.getByRole("radio", { name: choice }));
  await userEvent.click(screen.getByRole("button", { name: "Included tickets" }));
  expect(screen.getByRole("button", { name: "Included tickets" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await userEvent.click(screen.getByRole("button", { name: label }));
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({ scope });
});

test("local scope lists eligible peers first while GitHub previews sequential execution", async () => {
  const item = {
    slug: "first",
    tickets: [1, 2, 3].map((number) => ({
      number,
      title: `Work ${number}`,
      status: "ready-for-agent",
      resolved: false,
      blockedBy: number === 2 ? [1] : [],
    })),
    sequence: { state: "paused", reason: "round-done", round: 1 },
  };
  const banner = (github?: object) => (
    <SequenceBanner state={{ t: en, item: { ...item, github } } as unknown as DrawerState} />
  );
  const { rerender } = render(banner());
  expect(screen.getByText("Eligible now · 01, 03")).toBeVisible();
  expect(screen.getByText(/Up to five tickets.*blockers merge/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Included tickets" }));
  const list = () => screen.getAllByRole("listitem").map((row) => row.textContent);
  expect(list()).toEqual(["01 Work 1", "03 Work 3", "02 Work 2"]);
  rerender(banner({}));
  expect(screen.getByRole("button", { name: "Continue 3 tickets in order" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Execution order" })).toBeVisible();
  expect(list()).toEqual(["01 Work 1", "02 Work 2", "03 Work 3"]);
});

test("explains a completed ticket", () => {
  render(
    <SequenceBanner
      state={
        {
          t: zhCN,
          item: { slug: "first", sequence: { state: "paused", reason: "ticket-done", ticket: 2 } },
        } as unknown as DrawerState
      }
    />,
  );
  expect(screen.getByText("工单 02 已完成")).toBeVisible();
});

test("blocked tickets include instructions in English", () => {
  render(
    <SequenceBanner
      state={
        {
          t: en,
          item: {
            slug: "first",
            sequence: {
              state: "paused",
              reason: "no-eligible",
              selection: "blocked",
              ticket: 3,
              tickets: [2],
            },
            activeStint: null,
          },
        } as unknown as DrawerState
      }
    />,
  );
  expect(
    screen.getByText(
      "Ticket 03 is blocked by ticket 02. Fix the tickets' status or dependencies, then resume.",
    ),
  ).toBeVisible();
});

test("an eligibility update keeps the chosen ticket visible and refuses substitution", async () => {
  const user = userEvent.setup();
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 202 }));
  const state = (deferred: boolean) =>
    ({
      t: en,
      item: {
        slug: "first",
        stage: "implement",
        nextStart: {
          targetStage: "implement",
          scope: { kind: "round", round: 1, tickets: [1, 3] },
        },
        tickets: [1, 2, 3, 4].map((number) => ({
          number,
          title: `Ticket ${number}`,
          blockedBy: [],
          resolved: number === 1,
          status:
            number === 1 ? "resolved" : deferred && number === 4 ? "deferred" : "ready-for-agent",
        })),
        sequence: { state: "paused", reason: "stint-ended", ticket: 3 },
      },
    }) as unknown as DrawerState;
  const view = render(<SequenceBanner state={state(false)} />);
  expect(screen.getByText("Authorized · This round (01, 03)")).toBeVisible();
  expect(screen.getByText("Unresolved tickets · 02, 03, 04")).toBeVisible();
  await user.click(screen.getByRole("radio", { name: "One ticket (02)" }));
  const picker = screen.getByRole("combobox", { name: en.conversation.sequence.chooseTicket });
  await user.click(picker);
  await user.click(screen.getByRole("option", { name: "04 · Ticket 4" }));
  view.rerender(<SequenceBanner state={state(true)} />);
  expect(screen.getByText(en.conversation.sequence.changed)).toBeVisible();
  expect(screen.getByRole("button", { name: "Continue ticket 04" })).toBeDisabled();
  expect(fetcher).not.toHaveBeenCalled();
  await user.click(picker);
  expect(screen.queryByRole("option", { name: /Ticket 4/ })).toBeNull();
  await user.click(screen.getByRole("option", { name: "02 · Ticket 2" }));
  await user.click(screen.getByRole("button", { name: "Continue ticket 02" }));
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
    scope: { kind: "ticket", ticket: 2 },
  });
});

test("when only a failed ticket is eligible, retry keeps the existing authorization", async () => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 201 }));
  const state = {
    t: en,
    item: {
      slug: "first",
      stage: "implement",
      tickets: [{ number: 1, status: "ready-for-agent", blockedBy: [], resolved: false }],
      stints: [
        {
          id: "attempt",
          workItem: "first",
          stage: "implement",
          ticket: 1,
          status: "failed",
          worktree: { branch: "stintwork-tickets/first/01-attempt" },
          error: "Lost connection",
        },
      ],
      sequence: { state: "paused", reason: "stint-failed", ticket: 1 },
    },
  } as unknown as DrawerState;
  render(<SequenceBanner state={state} />);
  expect(screen.getByText("Lost connection")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Retry ticket 01" }));
  expect(fetcher.mock.calls[0][0]).toBe("/api/stints");
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
    workItem: "first",
    ticket: 1,
    retryStintId: "attempt",
    conversational: true,
  });
});

test.each([en, zhCN])(
  "blocked merges explain the problem and keep raw output in details",
  async (t) => {
    const { item } = ticketConflictFixture();
    const sequence = item.sequence;
    if (sequence?.state !== "paused" || sequence.reason !== "merge-blocked" || !sequence.conflict)
      throw new Error("Missing merge");
    sequence.verification = { ...sequence.conflict, problem: "dirty" };
    delete sequence.conflict;
    sequence.paths = [];
    sequence.error = "Error: Uncommitted changes in /item";
    const fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response('{"verified":true}'));
    render(<SequenceBanner state={{ item, t } as unknown as DrawerState} />);
    const labels = t.conversation.sequence;
    expect(screen.getByText(labels.mergeProblems.dirty)).toBeVisible();
    expect(screen.getByText(sequence.error)).not.toBeVisible();
    await userEvent.click(screen.getByText(labels.mergeDetails));
    expect(screen.getByText(sequence.error)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: labels.verifyMerge }));
    expect(fetcher).toHaveBeenCalledWith(
      "/api/stints/result-5/ticket-merge/verify",
      expect.objectContaining({ body: "{}" }),
    );
  },
);

test("manual verification targets the conflicted stint and never changes scope", async () => {
  const { item, paths, branch, before, conflict } = ticketConflictFixture();
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response("{}", { status: 409 }))
    .mockResolvedValueOnce(new Response('{"verified":false}'));
  render(<SequenceBanner state={{ item, t: en } as unknown as DrawerState} />);
  const labels = en.conversation.sequence;
  expect(screen.getByText(labels.mergeProblems.missingTicket)).toBeVisible();
  expect(screen.getByText(new RegExp(paths[0]))).toBeVisible();
  expect(screen.getByText(new RegExp(branch))).toHaveTextContent(conflict.tip);
  expect(screen.getByText(new RegExp(before))).toHaveTextContent(conflict.target);
  expect(screen.queryByRole("radio")).toBeNull();
  const user = userEvent.setup();
  const button = screen.getByRole("button", { name: labels.verifyMerge });
  await user.tab();
  expect(button).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent(labels.verifyFailed);
  await user.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent(labels.stillPaused);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/stints/result-5/ticket-merge/verify",
    expect.objectContaining({ method: "POST", body: "{}" }),
  );
});

test("only a stopped attempt offers retry, bound to that resolution and original merge", async () => {
  const { item } = ticketConflictFixture();
  const sequence = item.sequence;
  if (sequence?.state !== "paused" || sequence.reason !== "merge-blocked" || !sequence.conflict)
    throw new Error("Missing conflict");
  const labels = en.conversation.sequence;
  const banner = () => <SequenceBanner state={{ item, t: en } as unknown as DrawerState} />;
  const conflict = sequence.conflict;
  conflict.problem = "unfinished";
  conflict.resolution = { state: "waiting" };
  const view = render(banner());
  expect(screen.getByText(labels.resolution.waiting)).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
  conflict.resolution = { state: "running", id: "resolver" };
  view.rerender(banner());
  expect(screen.getByText(/Stint resolver/)).toHaveTextContent(labels.resolution.running);
  expect(screen.queryByRole("button")).toBeNull();
  conflict.resolution = { state: "abandoned", id: "resolver" };
  view.rerender(banner());
  expect(screen.getByText(/Stint resolver/)).toHaveTextContent(labels.resolution.abandoned);
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 409 }));
  await userEvent.click(screen.getByRole("button", { name: labels.retryResolution }));
  expect(await screen.findByRole("alert")).toHaveTextContent(labels.retryResolutionFailed);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/stints/result-5/ticket-merge/retry",
    expect.objectContaining({ method: "POST", body: JSON.stringify({ resolutionId: "resolver" }) }),
  );
});

test.each([en, zhCN])("waiting ticket uses its own excerpt and acceptance action", async (t) => {
  const { recoveryStint } = await import("../../recovery-test-fixtures");
  const stint = {
    ...recoveryStint("resumed"),
    ticket: 12,
    waiting: true,
    events: [{ type: "message" as const, id: "last", text: "Earlier.\n\nClosing message" }],
  };
  const accept = vi.fn();
  render(
    <SequenceBanner
      state={
        {
          t,
          item: {
            sequence: { state: "waiting", ticket: 12 },
            activeStint: stint,
            tickets: [{ number: 12, resolved: false, status: "ready-for-agent", blockedBy: [] }],
          },
        } as unknown as DrawerState
      }
      waitingStint={stint}
      onAccept={accept}
    />,
  );
  expect(screen.getByText("“Closing message”")).toBeVisible();
  expect(screen.getByRole("button", { name: t.conversation.viewFullMessage })).toBeVisible();
  await userEvent.click(
    screen.getByRole("button", { name: t.conversation.sequence.acceptTicket("12") }),
  );
  expect(accept).toHaveBeenCalledWith(t.conversation.sequence.acceptReply("12"));
});

test("does not offer acceptance for a resolved or non-waiting ticket", async () => {
  const { recoveryStint } = await import("../../recovery-test-fixtures");
  const stint = { ...recoveryStint("resumed"), ticket: 12, waiting: true };
  const state = {
    t: en,
    item: {
      sequence: { state: "waiting", ticket: 12 },
      activeStint: stint,
      tickets: [{ number: 12, resolved: true, status: "resolved", blockedBy: [] }],
    },
  } as unknown as DrawerState;
  const view = render(<SequenceBanner state={state} waitingStint={stint} onAccept={vi.fn()} />);
  expect(
    screen.queryByRole("button", { name: en.conversation.sequence.acceptTicket("12") }),
  ).toBeNull();
  state.item.tickets[0].resolved = false;
  view.rerender(
    <SequenceBanner state={state} waitingStint={{ ...stint, waiting: false }} onAccept={vi.fn()} />,
  );
  expect(
    screen.queryByRole("button", { name: en.conversation.sequence.acceptTicket("12") }),
  ).toBeNull();
});

test.each([
  [
    en,
    "The ticket files could not be read, so the sequence stopped. They can be read again. Continue when you are ready.",
  ],
  [zhCN, "之前无法读取工单文件，工单序列已停止。现在可以读取了，准备好后请继续。"],
])("offers continuation when ticket files recover", (t, message) => {
  render(
    <SequenceBanner
      state={
        {
          t,
          item: {
            slug: "first",
            tickets: [
              {
                number: 5,
                status: "ready-for-agent",
                blockedBy: [],
                resolved: false,
                title: "Fifth",
              },
            ],
            sequence: { state: "paused", reason: "tracker-recovered" },
            activeStint: null,
          },
        } as unknown as DrawerState
      }
    />,
  );
  expect(screen.getByText(message)).toBeVisible();
  expect(
    screen.getByRole("button", { name: t.conversation.sequence.continueAll(1) }),
  ).toBeEnabled();
});
