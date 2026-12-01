// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "vitest";
import { en } from "../../i18n/en";
import { zhCN } from "../../i18n/zh-CN";
import { formatDuration } from "./duration";

test.each([
  [824_000, "13 min 44 s", "13 分 44 秒"],
  [187_000, "3 min 7 s", "3 分 7 秒"],
  [45_000, "45 s", "45 秒"],
  [59_500, "1 min 0 s", "1 分 0 秒"],
  [3_600_000, "1 h", "1 时"],
  [3_667_000, "1 h 1 min 7 s", "1 时 1 分 7 秒"],
  [1_250, "1.3 s", "1.3 秒"],
  [0, "1 ms", "1 毫秒"],
  [-1, "0 ms", "0 毫秒"],
])("formats %i milliseconds", (duration, english, chinese) => {
  expect(formatDuration(duration, en)).toBe(english);
  expect(formatDuration(duration, zhCN)).toBe(chinese);
});
