// SPDX-License-Identifier: Apache-2.0
import type { ProjectSnapshot } from "@stintwork/core";

export const longPath = `/worktrees/${"long-directory-工程/".repeat(14)}example.ts`;
export const wideCode = `const longExample = "${"unbroken-code-原文".repeat(100)}";`;

export function prepareDrawerFixture(snapshot: ProjectSnapshot) {
  const item = snapshot.workItems.find((entry) => entry.slug === "long-title");
  if (!item?.spec || !item.tickets[0]) throw new Error("The shared long-title fixture is required");
  item.worktreePath = longPath;
  item.spec.text += `\n\n${"Long specification with developer content 原文.\n\n".repeat(30)}\n\n\`\`\`ts\n${wideCode}\n\`\`\``;
  item.tickets[0].title = "A long ticket name 工单标题 ".repeat(12);
  item.tickets[0].path = longPath;
  item.tickets[0].body += `\n\n${"Ticket details 原文.\n\n".repeat(20)}\n\n\`\`\`ts\n${wideCode}\n\`\`\``;
  return item;
}
