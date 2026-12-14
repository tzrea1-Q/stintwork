## Finding
Axis: Spec
Severity: minor
Path: packages/core/src/reading-time.ts
Line: 3
Title: 词内软连字符和小型连字符会把一个英文词计为两个

### Body

`readingTime("co\u00ADoperate", { wpm: 1 })` 和 `readingTime("re﹣read", { wpm: 1 })` 均返回 `2`，按规格都应返回 `1`。前者含排版用的软连字符（U+00AD），后者含小型连字符（U+FE63）。这也会影响默认速度下的 CLI 输出：文件含 299 个汉字和一个带软连字符的 `cooperate` 时，共有 300 个阅读单位，实测输出 `2` 分钟，应为 `1` 分钟。

## Finding
Axis: Spec
Severity: minor
Path: packages/core/src/reading-time.ts
Line: 18
Title: 极小的合法速度会使阅读时长返回 Infinity

### Body

`readingTime("one", { wpm: 1e-309 })` 实测返回 `Infinity`。`1e-309` 满足规格对速度的有限正数要求，但计算所得的整数分钟数超出 `number` 的有限范围，最后一步 `Number(...)` 转换发生溢出。调用方因此收到无穷值，无法按约定将结果作为整数分钟使用。
