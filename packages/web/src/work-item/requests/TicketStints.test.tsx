// SPDX-License-Identifier: Apache-2.0
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { Board } from "../../Board";
import { en } from "../../i18n/en";
import { recoveryPermission } from "../../recovery-test-fixtures";
import { ticketProgressFixture, ticketStintFixture } from "../../ticket-stint-fixture";

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
  sessionStorage.clear();
});

test("switching requests selects the originating ticket, keeps history read-only and isolates drafts, queues and decisions", async () => {
  const { snapshot, earlier, permission, question, plan, busy } = ticketStintFixture();
  question.cause = {
    stage: "implement",
    commit: "b".repeat(40),
    ticketResolution: { stintId: "previous", tip: "a".repeat(40) },
  };
  const calls: { path: string; body: unknown }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (init?.method === "POST")
      calls.push({ path: String(url), body: init.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ stint: earlier }));
  });
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  const view = render(<Board snapshot={snapshot} />);
  const input = () => screen.getByRole("textbox", { name: en.conversation.reply });
  const button = (name: string | RegExp) => screen.getByRole("button", { name });
  const history = within(screen.getByRole("region", { name: en.conversation.title }));
  expect(button(/^Ticket 01 · Stint/)).toBeVisible();
  expect(history.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(history.queryByText("Progress on ticket 2")).toBeNull();
  const oldApproval = button("Approve");
  await user.type(input(), "First draft");
  await user.click(button("Next request"));
  expect(button(/^Ticket 02 · Resolving merge · Stint/)).toBeVisible();
  expect(await history.findByText("Earlier attempt")).toBeVisible();
  expect(history.getByText("Progress on ticket 2")).toBeVisible();
  fireEvent.click(oldApproval);
  expect(calls).toEqual([]);
  await user.type(input(), "Second answer");
  await user.click(button("Next request"));
  expect(button(/^Ticket 03 · Stint/)).toBeVisible();
  expect(input()).toHaveValue("");
  await user.click(button("Implement"));
  await waitFor(() =>
    expect(calls).toEqual([
      {
        path: `/api/stints/${plan.id}/plans/permission`,
        body: { action: "implement", attemptId: "third", optionId: "exit-plan-default" },
      },
    ]),
  );
  await user.click(button(/^Ticket 03 · Stint/));
  await user.click(screen.getByRole("menuitem", { name: /^Ticket 04/ }));
  await user.type(input(), "Queued for four{Enter}");
  await waitFor(() =>
    expect(calls[1]).toMatchObject({
      path: `/api/stints/${busy.id}/replies`,
      body: { text: "Queued for four" },
    }),
  );
  await user.click(button(en.conversation.stopTurn));
  expect(calls[2].path).toBe(`/api/stints/${busy.id}/interrupt`);
  await user.click(button("Requests (2)"));
  expect(input()).toHaveValue("First draft");
  await user.click(button("Next request"));
  expect(input()).toHaveValue("Second answer");
  await user.type(input(), "{Enter}");
  await waitFor(() =>
    expect(calls[3]).toEqual({
      path: `/api/stints/${question.id}/questions/question`,
      body: { answers: { choice: "Second answer" } },
    }),
  );
  await user.click(button("Requests (1)"));
  const previous = button("Approve");
  permission.events = [recoveryPermission("reconnecting")];
  view.rerender(<Board snapshot={{ ...snapshot }} />);
  fireEvent.click(previous);
  expect(button("Approve")).toHaveAttribute("aria-disabled", "true");
  expect(calls).toHaveLength(4);
  permission.events = [{ ...recoveryPermission("live"), attemptId: "new" }];
  view.rerender(<Board snapshot={{ ...snapshot }} />);
  await user.click(button("Approve"));
  expect(calls[4]).toEqual({
    path: `/api/stints/${permission.id}/permissions/permission`,
    body: { optionId: "yes", attemptId: "new" },
  });
}, 15000);

test("Needs you identifies simultaneous ticket requests and opens the corresponding stint", async () => {
  const { snapshot, earlier } = ticketStintFixture();
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response(JSON.stringify({ stint: earlier })),
  );
  window.history.replaceState(null, "", "/?view=overview");
  const user = userEvent.setup();
  render(<Board snapshot={snapshot} />);
  await user.click(screen.getByRole("button", { name: /^Needs you/ }));
  const queue = screen.getByRole("dialog", { name: /Needs you/ });
  const entries = within(queue).getAllByRole("article");
  for (const number of [1, 2, 3]) {
    const row = entries.find((node) => node.textContent?.includes(`ticket-${number}-`));
    expect(row).toHaveTextContent(new RegExp(`Ticket 0?${number}`));
    if (number === 2 && row)
      await user.click(within(row).getByRole("button", { name: /Recovery/ }));
  }
  expect(await screen.findByRole("button", { name: /^Ticket 02 · Stint/ })).toBeVisible();
});

test("a change on a busy ticket uses its own settings and process attempt without touching pending requests", async () => {
  const { snapshot, busy, permission, question, plan } = ticketStintFixture();
  busy.recovery = {
    version: 1,
    state: "resumed",
    attempt: {
      id: "live-four",
      pid: 100,
      marker: null,
      owner: { pid: 99, startedAt: busy.startedAt },
    },
  };
  busy.events.push({
    type: "other",
    kind: "config_option_update",
    update: {
      configOptions: [
        {
          id: "model",
          name: "Model",
          currentValue: "a",
          options: [
            { value: "a", name: "Model A" },
            { value: "b", name: "Model B" },
          ],
        },
        {
          id: "reasoning_effort",
          name: "Effort",
          currentValue: "low",
          options: [
            { value: "low", name: "Low" },
            { value: "high", name: "High" },
          ],
        },
      ],
    },
  });
  const peers = structuredClone([permission, question, plan]);
  const calls: unknown[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (init?.method === "POST")
      calls.push([
        url,
        new Headers(init.headers).get("X-Stint-Attempt"),
        JSON.parse(String(init.body)),
      ]);
    return new Response("{}");
  });
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  render(<Board snapshot={snapshot} />);
  await user.click(screen.getByRole("button", { name: /^Ticket 01 · Stint/ }));
  await user.click(screen.getByRole("menuitem", { name: /^Ticket 04/ }));
  await user.click(screen.getByRole("button", { name: en.stints.modelPicker.model }));
  await user.click(screen.getByText("Model B"));
  await user.click(screen.getByRole("radio", { name: "High" }));
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: en.conversation.settingsPermission }));
  await user.click(screen.getByRole("menuitemradio", { name: /^Ask/ }));
  const path = `/api/stints/${busy.id}/settings`;
  expect(calls).toEqual([
    [path, "live-four", { setting: "model", value: "b" }],
    [path, "live-four", { setting: "reasoning_effort", value: "high" }],
    [path, "live-four", { setting: "permissionLevel", value: "ask" }],
  ]);
  expect([permission, question, plan]).toEqual(peers);
  expect(screen.getByRole("button", { name: "Requests (3)" })).toBeVisible();
});

test("switching away during a decline does not send a delayed redirect to either ticket", async () => {
  const { snapshot, permission, earlier } = ticketStintFixture();
  let finish!: (response: Response) => void;
  const receipt = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const sent: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (init?.method !== "POST") return new Response(JSON.stringify({ stint: earlier }));
    sent.push(String(url));
    return receipt;
  });
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  render(<Board snapshot={snapshot} />);
  await user.type(
    screen.getByRole("textbox", { name: en.conversation.reply }),
    "Use another path{Enter}",
  );
  await user.click(screen.getByRole("button", { name: "Next request" }));
  await act(async () => {
    finish(new Response("{}"));
    await receipt;
  });
  expect(sent).toEqual([`/api/stints/${permission.id}/permissions/permission`]);
  expect(screen.getByRole("textbox", { name: en.conversation.reply })).toHaveValue("");
});

test("the progress list separates open requests, pending merges and verified tickets", async () => {
  const { snapshot, item, earlier } = ticketProgressFixture();
  const running = item.stints.find((s) => s.ticket === 4);
  if (!running) throw new Error("Missing active ticket");
  const merged = item.stints.find((s) => s.ticket === 6)?.ticketMerge;
  if (merged?.state !== "verified") throw new Error("Missing merged ticket");
  merged.retainedAttempts = [
    { stintId: "prior", path: "/prior/path", branch: "prior-branch", reason: "branch" },
  ];
  running.worktree = { path: "/ticket-04", branch: "stintwork-tickets/recovery/04-active" };
  item.tickets[3].resolved = true;
  item.tickets[6].blockedBy = [4, 5];
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response(JSON.stringify({ stint: earlier })),
  );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  render(<Board snapshot={snapshot} />);
  const labels = en.conversation.sequence;
  const trigger = screen.getByRole("button", { name: labels.progress });
  expect(trigger.parentElement).toHaveTextContent("Active 4/5");
  expect(trigger.parentElement).toHaveTextContent("Verified 1/8");
  trigger.focus();
  await user.keyboard("{Enter}");
  const progress = screen.getByRole("dialog", { name: labels.progress });
  const rows = within(progress).getAllByRole("listitem");
  [
    labels.permissionWait,
    labels.replyWait,
    labels.planWait,
    en.stints.statuses.running,
    labels.pendingMerge,
    labels.verified,
    "Blocked by 04, 05",
    labels.paused,
  ].forEach((text, i) => {
    expect(rows[i]).toHaveTextContent(text);
  });
  const kept = within(rows[5]).getByRole("button", { name: new RegExp(labels.keptWorktree) });
  kept.focus();
  await user.keyboard("{Enter}");
  expect(rows[5]).toHaveTextContent(labels.retention.ignored);
  expect(rows[5]).toHaveTextContent("/projects/long-directory/");
  expect(rows[5]).toHaveTextContent("stintwork-tickets/recovery/06-");
  await user.click(within(rows[5]).getByRole("button", { name: new RegExp(labels.keptBranch) }));
  expect(rows[5]).toHaveTextContent("Stint prior");
  expect(rows[5]).toHaveTextContent(labels.retention.branch);
  expect(rows[5]).toHaveTextContent("prior-branch");
  expect(rows[5]).not.toHaveTextContent("/prior/path");
  const fetcher = vi.mocked(globalThis.fetch);
  fetcher.mockResolvedValueOnce(
    new Response(JSON.stringify({ reason: "Attempt changed" }), { status: 409 }),
  );
  const retry = within(progress).getByRole("button", { name: labels.retryTicket("08") });
  expect(rows[7]).toHaveTextContent("Connection lost");
  retry.focus();
  await user.keyboard("{Enter}");
  expect(await within(progress).findByRole("alert")).toHaveTextContent("Attempt changed");
  expect(fetcher).toHaveBeenCalledWith(
    "/api/stints",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        workItem: "recovery",
        ticket: 8,
        retryStintId: "failed-8",
        conversational: true,
      }),
    }),
  );
  expect(retry).toBeEnabled();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
});

test("a paused ticket can be retried from the request queue while peers work", async () => {
  const { snapshot, item, earlier } = ticketProgressFixture();
  item.stints = item.stints.filter((s) => s.ticket !== 5);
  const failed = item.stints.find((s) => s.ticket === 8);
  if (!failed) throw new Error("Missing failed ticket");
  item.stints.push({
    ...failed,
    id: "failed-5",
    ticket: 5,
    worktree: { branch: "stintwork-tickets/recovery/05-failed", path: "/ticket-5" },
  });
  item.sequence = { state: "paused", reason: "stint-failed", ticket: 8 };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(JSON.stringify({ stint: earlier })));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  render(<Board snapshot={snapshot} />);
  for (let i = 0; i < 3; i++)
    await user.click(screen.getByRole("button", { name: en.conversation.nextRequest }));
  await user.click(screen.getByRole("button", { name: en.conversation.nextRequest }));
  expect(
    screen.getByRole("button", { name: en.conversation.sequence.retryTicket("05") }),
  ).toBeEnabled();
  await user.click(screen.getByRole("button", { name: en.conversation.previousRequest }));
  const retry = screen.getByRole("button", { name: en.conversation.sequence.retryTicket("08") });
  expect(retry).toBeEnabled();
  retry.focus();
  await user.keyboard("{Enter}");
  expect(fetcher).toHaveBeenCalledWith(
    "/api/stints",
    expect.objectContaining({
      body: JSON.stringify({
        workItem: "recovery",
        ticket: 8,
        retryStintId: "failed-8",
        conversational: true,
      }),
    }),
  );
  await user.click(screen.getByRole("button", { name: en.conversation.previousRequest }));
  expect(
    screen.queryByRole("button", { name: en.conversation.sequence.retryTicket("08") }),
  ).toBeNull();
});

test("a start failure alongside live peers retries the recorded attempt without resuming the sequence", async () => {
  const { snapshot, item, earlier } = ticketProgressFixture();
  item.stints = item.stints.filter((s) => s.ticket !== 5);
  item.sequence = { state: "paused", reason: "start-failed", ticket: 8 };
  item.nextStart = {
    workItem: item.slug,
    agent: "codex",
    state: "failed",
    startId: "start",
    targetStage: "implement",
    ticket: 8,
    cause: { stage: "tickets", commit: "base" },
    attempts: [{ id: "failed-8" }],
    settings: { permissionLevel: "ask" },
    lastFailure: { code: "start-failed" },
  };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(JSON.stringify({ stint: earlier })));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  render(<Board snapshot={snapshot} />);
  for (let i = 0; i < 3; i++)
    await user.click(screen.getByRole("button", { name: en.conversation.nextRequest }));
  await user.click(screen.getByRole("button", { name: en.conversation.nextStart.retry }));
  expect(fetcher).toHaveBeenCalledWith(
    "/api/work-items/recovery/next-start/retry",
    expect.objectContaining({
      headers: expect.objectContaining({
        "X-Stintwork-Start": encodeURIComponent(JSON.stringify(["start", "failed-8"])),
      }),
    }),
  );
});

test("conversation history identifies a retained branch after the worktree was removed", async () => {
  const { snapshot, item, earlier } = ticketProgressFixture();
  const result = item.stints.find((stint) => stint.ticket === 6);
  if (!result?.worktree || result.ticketMerge?.state !== "verified")
    throw new Error("Missing merge");
  result.ticketMerge.retained = "branch";
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (url) =>
      new Response(JSON.stringify({ stint: String(url).endsWith(result.id) ? result : earlier })),
  );
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  render(<Board snapshot={snapshot} />);
  const history = within(screen.getByRole("region", { name: en.conversation.title }));
  await user.click(history.getByRole("button", { name: en.conversation.allTicketHistory }));
  const labels = en.conversation.sequence;
  await user.click(history.getByRole("button", { name: new RegExp(labels.keptBranch) }));
  expect(history.getByText(labels.retention.branch)).toBeVisible();
  expect(history.getByText(result.worktree.branch)).toBeVisible();
  expect(history.queryByText(result.worktree.path)).toBeNull();
});

test("acceptance sends to the selected stint and preserves its draft on failure", async () => {
  const { snapshot, item, busy } = ticketStintFixture();
  busy.waiting = true;
  item.activeStint = busy;
  item.additionalActiveStints = [];
  item.sequence = { state: "waiting", ticket: 4 };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("{}", { status: 500 }));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  render(<Board snapshot={snapshot} />);
  const input = screen.getByRole("textbox", { name: en.conversation.reply });
  await user.type(input, "Draft stays");
  await user.click(
    screen.getByRole("button", { name: en.conversation.sequence.acceptTicket("04") }),
  );
  await waitFor(() =>
    expect(fetcher.mock.calls.some(([url]) => String(url).endsWith("/replies"))).toBe(true),
  );
  const [url, options] = fetcher.mock.calls.find(([url]) => String(url).endsWith("/replies"))!;
  expect(url).toBe(`/api/stints/${busy.id}/replies`);
  expect(JSON.parse(String(options?.body))).toMatchObject({
    text: en.conversation.sequence.acceptReply("04"),
  });
  expect(input).toHaveValue("Draft stays");
  expect(await screen.findByRole("alert")).toBeVisible();
});

test("waiting tickets show their own excerpt and send to their own stint", async () => {
  const { snapshot, item, busy, question } = ticketStintFixture();
  busy.waiting = true;
  question.waiting = true;
  question.events = [{ type: "message", id: "last", text: "Second ticket result" }];
  item.activeStint = question;
  item.additionalActiveStints = [busy];
  item.sequence = { state: "waiting", ticket: 2 };
  const calls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (init?.method === "POST") calls.push(String(url));
    return new Response("{}", { status: 200 });
  });
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  render(<Board snapshot={snapshot} />);
  expect(screen.getByText("“Second ticket result”")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Next request" }));
  expect(screen.getByText("“Progress on ticket 4”")).toBeVisible();
  await user.click(
    screen.getByRole("button", { name: en.conversation.sequence.acceptTicket("04") }),
  );
  await waitFor(() => expect(calls).toContain(`/api/stints/${busy.id}/replies`));
});

test("both retry surfaces disable a ticket while its dependency is unresolved", async () => {
  const { snapshot, item } = ticketProgressFixture();
  const ticket = item.tickets.find((entry) => entry.number === 8);
  if (!ticket) throw new Error("Missing ticket");
  ticket.blockedBy = [7];
  item.sequence = { state: "paused", reason: "stint-failed", ticket: 8 };
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 503 }));
  window.history.replaceState(null, "", "/?view=pipeline&item=recovery");
  const user = userEvent.setup();
  render(<Board snapshot={snapshot} />);
  await user.click(screen.getByRole("button", { name: en.conversation.sequence.progress }));
  const progress = screen.getByRole("dialog", { name: en.conversation.sequence.progress });
  expect(
    within(progress).getByRole("button", { name: en.conversation.sequence.retryTicket("08") }),
  ).toBeDisabled();
  await user.keyboard("{Escape}");
  for (let i = 0; i < 3; i++)
    await user.click(screen.getByRole("button", { name: en.conversation.nextRequest }));
  expect(
    screen.getByRole("button", { name: en.conversation.sequence.retryTicket("08") }),
  ).toBeDisabled();
});
