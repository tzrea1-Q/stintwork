// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { collectAfterTurnRequests } from "./after-turn.js";
import {
  explainFindings,
  findingsFormat,
  findingsRequest,
  parseFindings,
  reReviewFindingsRequest,
} from "./findings.js";

test("a re-review with no sent findings accepts an empty findings report", () => {
  expect(reReviewFindingsRequest([]).parse("No findings")).toEqual({ findings: [], earlier: [] });
});

test("re-review requires exactly one status for each requested finding", () => {
  const request = reReviewFindingsRequest(["a", "b"]);
  const earlier = (id: string) =>
    `## Earlier finding\nFinding: ${id}\nStatus: not fixed\nNote: Still present\n`;
  expect(request.parse(`${earlier("a")}\n${earlier("b")}\nNo findings`)).toEqual({
    earlier: [
      { id: "a", status: "not-fixed", note: "Still present" },
      { id: "b", status: "not-fixed", note: "Still present" },
    ],
    findings: [],
  });
  expect(request.parse(`${earlier("a")}\nNo findings`)).toBeNull();
  expect(request.parse(`${earlier("a")}\n${earlier("a")}\nNo findings`)).toBeNull();
  expect(request.parse(`${earlier("a")}\n${earlier("c")}\nNo findings`)).toBeNull();
  expect(request.repair?.("bad")).toContain("Finding: <id>");
});

const block = `## Finding
Axis: Standards
Severity: major
Path: src/example.ts
Line: 12
Title: Validate the input
### Body
Unchecked input reaches the writer.

Use the existing validator.`;

test.each(["blocker", "major", "minor", "nit"])("supports %s severity", (severity) => {
  expect(
    parseFindings(block.replace("Severity: major", `Severity: ${severity}`))?.[0].severity,
  ).toBe(severity);
});

test("parses multiple finding blocks and ignores a preamble, including fenced headings", () => {
  const reply = `Let me check the change first.\n\n\`\`\`md\n## Finding\n\`\`\`\n${block}\n\n${block.replace("Standards", "Spec").replace("major", "blocker")}`;
  expect(parseFindings(reply.replaceAll("\n", "\r\n"))).toEqual([
    {
      axis: "Standards",
      severity: "major",
      path: "src/example.ts",
      line: 12,
      title: "Validate the input",
      body: "Unchecked input reaches the writer.\n\nUse the existing validator.",
    },
    {
      axis: "Spec",
      severity: "blocker",
      path: "src/example.ts",
      line: 12,
      title: "Validate the input",
      body: "Unchecked input reaches the writer.\n\nUse the existing validator.",
    },
  ]);
  expect(parseFindings(`${block}\n\n\`\`\`md\n## Finding\n\`\`\``)?.[0].body).toContain(
    "## Finding",
  );
  expect(findingsRequest.prompt).toContain(findingsFormat);
});

test.each(["No findings", "Review complete.\n\nNo findings\n", "No findings\r\n"])(
  "an explicit empty review is valid: %s",
  (reply) => expect(parseFindings(reply)).toEqual([]),
);

test.each([
  "",
  "All looks good",
  "No findings\nExtra text",
  `No findings\n${block}`,
  `${block}\nNo findings`,
  `${block}\n## Finding\nMissing metadata`,
  block.replace("Standards", "Style"),
  block.replace("major", "critical"),
  block.replace("Line: 12", "Line: 0"),
  block.replace("Line: 12", "Line: 1.5"),
  block.replace("Line: 12", "Line: 9007199254740992"),
  block.replace("src/example.ts", "../private.txt"),
  block.replace("src/example.ts", "/tmp/private.txt"),
  block.replace("src/example.ts", "C:\\private.txt"),
  block.slice(0, block.indexOf("### Body") + 8),
])("rejects malformed or contradictory findings: %s", (reply) => {
  expect(parseFindings(reply)).toBeNull();
});

test.each(["Not formatted", "No findings"])(
  "records the raw reply and parse outcome: %s",
  async (reply) => {
    const results = await collectAfterTurnRequests([findingsRequest], {
      timeoutMs: 1000,
      prompt: async () => reply,
      failure: new Promise<never>(() => {}),
      retryAfterCancel: () => false,
      cancel: async () => {},
    });
    expect(results).toEqual({
      findings: reply === "No findings" ? [] : null,
      findingsRawReply: reply,
      ...(reply === "No findings"
        ? {}
        : { findingsError: findingsRequest.parseError, findingsFirstRawReply: reply }),
    });
  },
);

test("accepts the walkthrough report verbatim", async () => {
  const { readFile } = await import("node:fs/promises");
  const reply = await readFile(
    new URL("./fixtures/walkthrough-findings.md", import.meta.url),
    "utf8",
  );
  expect(parseFindings(reply)).toEqual([
    expect.objectContaining({ axis: "Spec", severity: "minor", line: 3 }),
    expect.objectContaining({ axis: "Spec", severity: "minor", line: 18 }),
  ]);
});

test("accepts spaced fields, case-insensitive names, and line ranges", () => {
  const reply = block
    .replace("Axis:", "aXiS:")
    .replace("Severity:", "sEVERITY:")
    .replace("Path:", "pATH:")
    .replace("Line: 12", "lINE: L12-14")
    .replace("Title:", "tITLE:")
    .replaceAll("\n", "  \n\n");
  expect(parseFindings(reply)?.[0]).toMatchObject({
    axis: "Standards",
    severity: "major",
    line: 12,
  });
  expect(parseFindings(block.replace("Line: 12", "Line: 12-14"))?.[0].line).toBe(12);
});

test.each(["Axis", "Severity", "Path", "Line", "Title"])(
  "rejects a missing %s field even with blank lines",
  (field) => {
    expect(parseFindings(block.replace(new RegExp(`^${field}:.*\\n`, "m"), "\n"))).toBeNull();
  },
);

test("rejects an empty body after blank lines", () => {
  expect(parseFindings(block.replace(/### Body[\s\S]*/, "### Body\n  \n"))).toBeNull();
});

test("explains the first invalid block or field to the agent", () => {
  expect(explainFindings(block.replace("Severity: major\n", ""))).toContain(
    "block 1: missing Severity line",
  );
  expect(
    explainFindings(`${block}\n\n${block.replace("Axis: Standards", "Axis: Unknown")}`),
  ).toContain("block 2: invalid Axis");
  expect(findingsRequest.repair?.(block.replace("Severity: major\n", ""))).toContain(
    "block 1: missing Severity line",
  );
  expect(findingsRequest.repair?.("bad")).toContain(findingsFormat);
});
