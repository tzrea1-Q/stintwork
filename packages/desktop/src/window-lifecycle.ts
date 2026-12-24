// SPDX-License-Identifier: Apache-2.0
export function shouldHideWindow(platform: NodeJS.Platform, quitting: boolean) {
  return platform === "darwin" && !quitting;
}
