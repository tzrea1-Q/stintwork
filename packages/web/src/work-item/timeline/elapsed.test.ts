// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { en } from "../../i18n/en";
import { zhCN } from "../../i18n/zh-CN";
import { formatElapsed } from "./elapsed";

test.each([
  [0, "0s", "0 秒"],
  [59000, "59s", "59 秒"],
  [61000, "1m 01s", "1 分 01 秒"],
  [3601000, "1h 00m", "1 小时 00 分"],
])("formats live elapsed time at %i ms", (milliseconds, english, chinese) => {
  expect(formatElapsed(milliseconds, en)).toBe(english);
  expect(formatElapsed(milliseconds, zhCN)).toBe(chinese);
});
