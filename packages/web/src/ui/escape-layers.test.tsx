// SPDX-License-Identifier: Apache-2.0
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useEscapeLayer } from "./escape-layers";

it("routes Escape to the last open layer and removes closed layers", () => {
  const closeOuter = vi.fn();
  const closeInner = vi.fn();
  const outer = renderHook(() => useEscapeLayer(true, closeOuter));
  const inner = renderHook(({ open }) => useEscapeLayer(open, closeInner), {
    initialProps: { open: true },
  });
  const event = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
  act(() => outer.result.current(event));
  expect(event.defaultPrevented).toBe(true);
  expect(closeInner).toHaveBeenCalledOnce();
  expect(closeOuter).not.toHaveBeenCalled();
  inner.rerender({ open: false });
  const next = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
  act(() => outer.result.current(next));
  expect(next.defaultPrevented).toBe(false);
  expect(closeInner).toHaveBeenCalledOnce();
});
