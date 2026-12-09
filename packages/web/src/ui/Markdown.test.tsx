// SPDX-License-Identifier: Apache-2.0
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { Markdown } from "./Markdown";

test("developer Markdown keeps GFM, omits HTML and gives code keyboard scroll access", async () => {
  const { container } = render(
    <Markdown>
      {
        '# Developer 原文\n\n- [x] Done\n\n<script>unsafe()</script>\n\n```json\n{"command": "long unbroken original command"}\n```'
      }
    </Markdown>,
  );
  expect(screen.getByRole("heading", { name: "Developer 原文" })).toBeInTheDocument();
  expect(screen.getByRole("checkbox")).toBeChecked();
  expect(container.querySelector("script")).not.toBeInTheDocument();
  const code = container.querySelector("pre");
  expect(code).toHaveTextContent('"long unbroken original command"');
  expect(code).toHaveClass("overflow-auto", "whitespace-pre", "[overflow-wrap:normal]");
  code?.focus();
  expect(code).toHaveFocus();
});

test("Markdown headings retain their source styles at accessible detail levels", () => {
  const { container } = render(
    <Markdown>{"# One\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six"}</Markdown>,
  );
  for (const [index, name] of ["One", "Two", "Three", "Four", "Five", "Six"].entries()) {
    expect(screen.getByRole("heading", { name, level: Math.min(index + 3, 6) })).toHaveAttribute(
      "data-markdown-heading",
      `h${index + 1}`,
    );
  }
  expect(container.firstChild).toHaveClass(
    "[&_[data-markdown-heading=h1]]:text-xl",
    "[&_[data-markdown-heading=h2]]:text-lg",
    "[&_[data-markdown-heading=h3]]:text-base",
  );
});

test("code fallback, copy, wrap and table copy remain accessible", async () => {
  const user = userEvent.setup();
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const { container, rerender } = render(
    <Markdown streaming>
      {"```ts\nconst x = 1;\n```\n\n| Name | Value |\n| --- | --- |\n| A | B |"}
    </Markdown>,
  );
  expect(screen.getByText("const x = 1;")).toBeVisible();
  const pre = screen.getByRole("region", { name: "Code block" });
  expect(pre).toHaveClass("whitespace-pre");
  await user.click(screen.getByRole("button", { name: "Wrap lines" }));
  expect(pre).toHaveClass("whitespace-pre-wrap");
  await user.click(screen.getByRole("button", { name: "Copy code" }));
  expect(write).toHaveBeenCalledWith("const x = 1;");
  await user.click(screen.getByRole("button", { name: "Copy table" }));
  expect(write).toHaveBeenCalledWith("Name\tValue\nA\tB");
  expect(container.querySelector("table")).toBeInTheDocument();
  rerender(<Markdown>{"```unknown\nraw fallback\n```"}</Markdown>);
  expect(screen.getByText("raw fallback")).toBeVisible();
  write.mockRestore();
});

test("known code highlights after loading and returns to plain text while streaming", async () => {
  const { container, rerender } = render(<Markdown>{"```ts\nconst value = 1\n```"}</Markdown>);
  expect(screen.getByText("const value = 1")).toBeVisible();
  await vi.waitFor(() =>
    expect(container.querySelector('code[data-highlighted="true"]')).toBeInTheDocument(),
  );
  rerender(<Markdown streaming>{"```ts\nconst value = 12\n```"}</Markdown>);
  expect(container.querySelector('code[data-highlighted="true"]')).toBeNull();
  expect(screen.getByText("const value = 12")).toBeVisible();
});
