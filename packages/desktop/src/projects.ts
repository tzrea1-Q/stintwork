// SPDX-License-Identifier: Apache-2.0
import type { ChildProcess } from "node:child_process";

type Window = {
  focus(): void;
  show(): void;
  once(event: "closed", listener: () => void): unknown;
  destroy(): void;
};
type Entry<W> = { child: ChildProcess; url: string; window?: W };

export function projectRegistry<W extends Window>(options: {
  spawn(root: string): { child: ChildProcess; ready: Promise<string> };
  window(root: string, url: string): Promise<W>;
  exited(root: string, window: W | undefined): void;
  timeout?: number;
}) {
  const entries = new Map<string, Entry<W>>();
  const opening = new Map<string, Promise<void>>();
  const children = new Set<ChildProcess>();
  let quitting = false;
  async function open(root: string): Promise<void> {
    if (quitting) return;
    const pending = opening.get(root);
    if (pending) return pending;
    const task = (async () => {
      let entry = entries.get(root);
      if (!entry) {
        const { child, ready } = options.spawn(root);
        children.add(child);
        child.once("error", () => children.delete(child));
        child.once("exit", () => {
          children.delete(child);
          const current = entries.get(root);
          if (current?.child === child) {
            entries.delete(root);
            if (!quitting) options.exited(root, current.window);
          }
        });
        try {
          const url = await ready;
          if (quitting || child.exitCode !== null || child.signalCode !== null) return;
          entry = { child, url };
          entries.set(root, entry);
        } catch (error) {
          child.kill("SIGTERM");
          throw error;
        }
      }
      if (entry.window) {
        entry.window.show();
        return entry.window.focus();
      }
      const current = entry;
      const window = await options.window(root, current.url);
      if (quitting || entries.get(root) !== current) {
        window.destroy();
        return;
      }
      current.window = window;
      window.once("closed", () => {
        if (current.window === window) current.window = undefined;
      });
    })();
    opening.set(root, task);
    try {
      await task;
    } finally {
      opening.delete(root);
    }
  }
  async function quit() {
    quitting = true;
    await Promise.all(
      [...children].map(
        (child) =>
          new Promise<void>((resolve) => {
            if (child.exitCode !== null || child.signalCode !== null) return resolve();
            const timer = setTimeout(() => {
              console.error(`Project server ${child.pid} did not exit; sending SIGKILL`);
              child.kill("SIGKILL");
              resolve();
            }, options.timeout ?? 30_000);
            child.once("exit", () => {
              clearTimeout(timer);
              resolve();
            });
            child.kill("SIGTERM");
          }),
      ),
    );
  }
  return {
    open,
    quit,
    get size() {
      return entries.size;
    },
  };
}
