<!-- SPDX-License-Identifier: Apache-2.0 -->
# Stintwork is a desktop app

Status: accepted 2026-11-28 by the maintainer

The maintainer wants a desktop-first agent workbench while retaining the existing local server and developer entry point.

## Decision

Ship an Electron app, macOS first. Its main process starts the existing Node server and loads the existing web UI over HTTP and WebSocket. Pin the Electron version. The desktop app and `npx stintwork` share the server and UI code; keep `npx stintwork` for developers and CI.

## Consequences

This supersedes [ADR 0007](0007-local-web-app-launched-with-npx.md). Packaging, signing and updates become work. Native modules such as `node-pty` become viable in the desktop app, so the terminal fallback can return.
