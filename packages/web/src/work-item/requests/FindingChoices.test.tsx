// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { LanguageProvider } from "../../i18n/language";
import { FindingChoices } from "./FindingChoices";
const findings = ["first", "second"].map((id) => ({
  id,
  axis: "Spec" as const,
  severity: "major" as const,
  path: "src/test.ts",
  line: 1,
  title: id,
  body: "Details",
}));
function Example() {
  const [excluded, setExcluded] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [accept, setAccept] = useState<{ id: string; title: string } | null>(null);
  const [shown, setShown] = useState(false);
  const [note, setNote] = useState("");
  return (
    <>
      <FindingChoices
        findings={findings}
        selectedFindings={findings.filter((finding) => !excluded.includes(finding.id))}
        excludedFindings={excluded}
        setExcludedFindings={setExcluded}
        locked={false}
        setFindingReason={setReason}
        setAcceptingFinding={setAccept}
        showFixNote={shown}
        setShowFixNote={setShown}
        fixNote={note}
        setFixNote={setNote}
        references={new Map()}
      />
      <output>
        {excluded.length}:{reason}:{accept?.title}:{note}
      </output>
    </>
  );
}
afterEach(() => localStorage.clear());
test.each([
  ["en", "Review findings", "Add a note", "Accept selected…"],
  ["zh-CN", "审查发现", "添加备注", "接受选中项…"],
])("selection, note and bulk acceptance in %s", (language, header, note, accept) => {
  localStorage.setItem("stintwork.language", language);
  render(
    <LanguageProvider>
      <Example />
    </LanguageProvider>,
  );
  expect(screen.getByRole("checkbox", { name: "first" })).toBeChecked();
  fireEvent.click(screen.getByRole("checkbox", { name: header }));
  expect(screen.getByRole("button", { name: accept })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: header }));
  fireEvent.click(screen.getByRole("checkbox", { name: "first" }));
  expect(screen.getByRole("checkbox", { name: header })).toHaveProperty("indeterminate", true);
  fireEvent.click(screen.getByRole("checkbox", { name: "first" }));
  expect(screen.getByRole("checkbox", { name: header })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: accept }));
  expect(screen.getByText(/first, second/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: note }));
  expect(screen.getByRole("textbox", { name: note })).toHaveFocus();
  fireEvent.change(screen.getByRole("textbox", { name: note }), {
    target: { value: "Please fix" },
  });
  expect(screen.getByRole("textbox", { name: note })).toHaveValue("Please fix");
});
