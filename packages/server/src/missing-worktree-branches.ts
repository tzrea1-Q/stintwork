// SPDX-License-Identifier: Apache-2.0
import { compareWorkItemBranch, compareWorkItemBranchSync } from "@stintwork/git";
import { headIdentity, refIdentity } from "./git-identity.js";

/** Cache comparison results only while both inspected commit IDs are unchanged. */
export function createMissingWorktreeBranches(root: string) {
  const entries = new Map<string, { key: string; value: { ownCommits: number; behind: number } }>();
  function identity(slug: string) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(slug)) return;
    const tip = refIdentity(root, `refs/heads/stintwork/${slug}`);
    const head = headIdentity(root);
    if (tip && head) return { tip, head, key: `${tip}:${head}` };
  }
  function read(slug: string) {
    const current = identity(slug);
    if (!current) {
      entries.delete(slug);
      return;
    }
    const cached = entries.get(slug);
    if (cached?.key === current.key) return cached.value;
    const value = compareWorkItemBranchSync(root, current.tip, current.head);
    if (identity(slug)?.key !== current.key) return;
    entries.set(slug, { key: current.key, value });
    return value;
  }
  async function seed(slug: string) {
    const current = identity(slug);
    if (!current || entries.get(slug)?.key === current.key) return;
    const value = await compareWorkItemBranch(root, current.tip, current.head);
    if (identity(slug)?.key === current.key) entries.set(slug, { key: current.key, value });
  }
  return { read, seed };
}
