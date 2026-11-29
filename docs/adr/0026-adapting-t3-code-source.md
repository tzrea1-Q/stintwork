<!-- SPDX-License-Identifier: Apache-2.0 -->
# Adapting T3 Code source

Status: accepted 2026-11-28 by the maintainer

T3 Code is an MIT-licensed reference for the v0.4 desktop app. Reusing source can save work, but its provenance and licence must remain clear after this repository is public.

## Decision

Implementation may read, port and adapt code from `pingdotgg/t3code` at a pinned commit. Stintwork does not fork T3 Code.

- A file that copies or closely adapts its code starts with `SPDX-License-Identifier: Apache-2.0 AND MIT`, `SPDX-FileCopyrightText: 2026 T3 Tools Inc.`, and `Adapted from pingdotgg/t3code <path> @ <sha>` lines.
- Once the first adapted file lands, root `THIRD_PARTY_NOTICES.md` carries the full MIT text and ships in the npm package and desktop app. The licence-header check accepts the adapted-file header.
- Keep the reference checkout outside the repo or in a gitignored directory, never vendored. Ticket comments name the upstream files adapted by a change.
- Never use the T3 Code name, logos, icons, screenshots, marketing, UI copy or distinctive visual identity, or imply affiliation. Stintwork keeps Variant D (ADR 0019) and its own vocabulary: work item and stint, not thread and turn.

## Consequences

Each adapted file and its upstream revision can be traced. Packaging and licence checks must carry the notices when adaptation begins. The interface can follow the reference's structure while retaining Stintwork's identity.
