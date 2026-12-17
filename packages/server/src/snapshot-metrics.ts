// SPDX-License-Identifier: Apache-2.0
// Enabled explicitly by the in-process performance harness.
export const snapshotMetrics = { enabled: false, rebuilds: 0, milliseconds: 0, maxMilliseconds: 0 };

export function measureSnapshot<T>(read: () => T): T {
  if (!snapshotMetrics.enabled) return read();
  const start = performance.now();
  try {
    return read();
  } finally {
    snapshotMetrics.rebuilds++;
    const elapsed = performance.now() - start;
    snapshotMetrics.milliseconds += elapsed;
    snapshotMetrics.maxMilliseconds = Math.max(snapshotMetrics.maxMilliseconds, elapsed);
  }
}
