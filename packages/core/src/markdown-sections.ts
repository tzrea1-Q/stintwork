// SPDX-License-Identifier: Apache-2.0
/** Read a top-level Markdown section while ignoring comments and fenced code. */
export function markdownSection(text: string, name: string): string {
  const lines = text.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/);
  let fence = "";
  let found = false;
  const result: string[] = [];
  for (const line of lines) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1][0];
      else if (marker[1][0] === fence) fence = "";
      if (found) result.push(line);
      continue;
    }
    const heading = !fence && line.match(/^\s*##\s+(.+?)\s*#*\s*$/);
    if (heading) {
      if (found) break;
      found = heading[1].trim().toLowerCase() === name.toLowerCase();
      continue;
    }
    if (found) result.push(line);
  }
  if (found) return result.join("\n").trim();
  // The to-tickets template writes `**What to build:** text` instead of a heading.
  const label = `**${name.toLowerCase()}:**`;
  const start = lines.findIndex((line) => line.trim().toLowerCase().startsWith(label));
  return start < 0
    ? ""
    : [lines[start].trim().slice(label.length), ...lines.slice(start + 1)].join("\n").trim();
}
export function plainParagraph(text: string): string {
  return (text.split(/\n\s*\n/).find((part) => part.trim()) ?? "")
    .replace(/!?(?:\[([^\]]+)\])\([^)]*\)/g, "$1")
    .replace(/[`*_~#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
export function markdownBody(text: string): string {
  return text
    .replace(/^\s*#\s+[^\n]*\n/, "")
    .replace(/^(?:[ \t]*(?:Status|Blocked by):[^\n]*\n|[ \t]*\n)*/i, "")
    .trim();
}
