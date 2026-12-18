// SPDX-License-Identifier: Apache-2.0
import { useLayoutEffect, useRef } from "react";

type Layer = { close: () => void };
const layers: Layer[] = [];

export function useEscapeLayer(open: boolean, close: () => void) {
  const layer = useRef<Layer>({ close });
  layer.current.close = close;
  useLayoutEffect(() => {
    if (!open) return;
    const entry = layer.current;
    layers.push(entry);
    return () => {
      const index = layers.indexOf(entry);
      if (index !== -1) layers.splice(index, 1);
    };
  }, [open]);
  return (event: KeyboardEvent) => {
    const top = layers.at(-1);
    if (!event.defaultPrevented && top && top !== layer.current) {
      event.preventDefault();
      top.close();
    }
  };
}
