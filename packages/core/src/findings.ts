// SPDX-License-Identifier: Apache-2.0
export type FindingAxis = "Standards" | "Spec";
export type FindingSeverity = "blocker" | "major" | "minor" | "nit";
export type ReviewFinding = {
  id: string;
  axis: FindingAxis;
  severity: FindingSeverity;
  path: string;
  line: number;
  title: string;
  body: string;
};
export type ReviewFindings = {
  commit: string;
  findings: ReviewFinding[] | null;
  earlier?: { id: string; status: "fixed" | "not-fixed"; note: string }[];
  error?: string;
  errorDetail?: string;
  rawReply?: string;
  firstRawReply?: string;
};

export function isFindingContent(value: unknown): value is Omit<ReviewFinding, "id"> {
  if (!value || typeof value !== "object") return false;
  const finding = value as Record<string, unknown>;
  return (
    (finding.axis === "Standards" || finding.axis === "Spec") &&
    typeof finding.severity === "string" &&
    ["blocker", "major", "minor", "nit"].includes(finding.severity) &&
    ["path", "title", "body"].every(
      (key) => typeof finding[key] === "string" && !!finding[key].trim(),
    ) &&
    typeof finding.path === "string" &&
    !finding.path.startsWith("/") &&
    !finding.path.includes("\\") &&
    !/^[a-z]:/i.test(finding.path) &&
    !finding.path.split("/").some((part) => !part || part === "." || part === "..") &&
    Number.isSafeInteger(finding.line) &&
    (finding.line as number) > 0
  );
}

export function isReviewFindings(value: unknown): value is ReviewFindings {
  if (!value || typeof value !== "object") return false;
  const report = value as Record<string, unknown>;
  return (
    typeof report.commit === "string" &&
    !!report.commit.trim() &&
    (report.earlier === undefined ||
      (Array.isArray(report.earlier) &&
        report.earlier.every((entry: unknown) => {
          if (!entry || typeof entry !== "object") return false;
          const value = entry as Record<string, unknown>;
          return (
            typeof value.id === "string" &&
            !!value.id.trim() &&
            (value.status === "fixed" || value.status === "not-fixed") &&
            typeof value.note === "string" &&
            !!value.note.trim() &&
            !/[\r\n]/.test(value.note)
          );
        }) &&
        new Set(report.earlier.map((entry) => entry.id)).size === report.earlier.length)) &&
    (report.rawReply === undefined || typeof report.rawReply === "string") &&
    (report.errorDetail === undefined || typeof report.errorDetail === "string") &&
    (report.firstRawReply === undefined || typeof report.firstRawReply === "string") &&
    (report.findings === null
      ? typeof report.error === "string" && !!report.error.trim()
      : report.error === undefined &&
        Array.isArray(report.findings) &&
        report.findings.every(
          (finding) =>
            isFindingContent(finding) &&
            "id" in finding &&
            typeof finding.id === "string" &&
            !!finding.id.trim(),
        ) &&
        new Set(report.findings.map((finding) => finding.id)).size === report.findings.length)
  );
}
