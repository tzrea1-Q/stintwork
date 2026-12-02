# 18 — Tidy creation, details and brief preview

Status: ready-for-agent
Blocked by: none

## What to build

Fix `deriveWorkItemSlug` in `packages/core/src/create-work-item.ts` and `packages/web/src/CreateWorkItem.tsx`, the work item details panel and the Start stint brief preview. Inspect the reference `apps/web/src/components/DevReplayHost.tsx` and `apps/server/src/provider/ProviderInstanceRegistryHydration.ts` for the comparison scenes; no reference implementation is required for these Stintwork-specific fixes.

Use Variant D and Stintwork's vocabulary. For source copied or closely adapted from the pinned reference `f98130d9b5518d36d789b0c718ba7e96a55c4397`, add the headers and attribution required by [ADR 0026](../../../docs/adr/0026-adapting-t3-code-source.md); name adapted files in Comments. Do not use reference branding or product copy.

## Acceptance criteria

- [ ] A title with no ASCII letters prompts for the existing folder-name field instead of showing an ASCII-slug error under the title. Validate that field at its boundary and retain the title unchanged. Unit and public server tests cover valid and invalid folder names and ASCII and non-ASCII titles.
- [ ] While a stint runs, hide “Last handoff: none yet”; show checkpoint warnings only for the current work item. Unit and public server tests cover two work items and running and ended stints.
- [ ] Apply the coordinator's audit findings in Comments to the brief preview layout. Cover its loading, long-content and error states in unit and Playwright tests.
- [ ] Playwright exercises the changed states with the existing large timeline fixture at 1440, 1024, 768 and 390 px in en and zh-CN; check keyboard access, long content, no page overflow, and screenshots. Follow the [frontend guide](../../../docs/agents/frontend.md), including both colour schemes at 1440 and 390 px.
- [ ] Before merge, the coordinator captures the same relevant scene in the reference dev replay agent (`apps/web/src/components/DevReplayHost.tsx`, `apps/server/src/provider/ProviderInstanceRegistryHydration.ts`) and Stintwork, compares them side by side, and records screenshots, differences and disposition in Comments. Use the existing large timeline fixture for Stintwork and a corresponding replay scene; explain any scene the reference cannot represent.

## Comments


**Coordinator, 2026-12-02 — brief preview audit** (real-data clone, `conversation-surface` in Clarify, 1440 and 390 px, zh-CN and en; screenshots in the coordinator's scratchpad):

1. The header names the folder (`conversation-surface · 澄清`), not the work item title.
2. What the stint will do (stage, skill and the developer's intent) appears only inside the raw prompt at the bottom. The dialog opens on settings.
3. Section headings use three styles: icon with a muted inline label (Agent, permission level), a bold heading with no icon (Skill), and a bold heading inside a bordered card (Read first, Changes since the last handoff, Full prompt). The cards have about 40 px of top padding and stack with uneven gaps.
4. Uneven spacing: "Choose the agent for this stint." touches the warning box, while about 50 px of empty space follows the box. The shield icon sits above its label's baseline.
5. The sandbox warning is cut to one line with an ellipsis, so its key content is hidden. The "Not prepared" badge has no explanation.
6. "Project default: Free edit" and "Set as project default" still show when the chosen level already is the default.
7. Read first lists 30+ paths in a nested scrolling card. Each takes two lines, with English ADR titles inside the zh-CN interface.
8. The skill shows as a raw command (`/grill-with-docs .scratch/…/`). The full prompt sits in a nested scroll box that also scrolls sideways. At 390 px the skill path breaks mid-path.

Target layout:
- The header shows the title and stage.
- The first block says in one sentence what the agent will do, followed by the developer's intent.
- One compact settings row holds the agent and the permission level, with any warnings in full below it.
- Read first collapses to a count ("Reads 31 files"). The full prompt is collapsed by default.
- Use one heading style, even 16/24 px spacing and no nested cards.
- Keep Start pinned.
