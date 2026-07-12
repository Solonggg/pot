# T1 词缀金色修复需求

## 目标

- 游戏普通物品 tooltip 中，T1 词缀对应的数值属性行自动显示为高亮金色。
- 同一 stat 的 T2 及更低阶词缀保持游戏原有颜色。
- T1 金色可独立于简中化启用；同时启用时先注入金色规则，再执行繁转简。
- 不再通过修改 `Mods.datc64.Name` 实现普通 tooltip 着色。

## 约束

- T1 来源以当前客户端英文 `Mods.datc64` 为准，按独立 stat 组合建立梯度，最高 `Level` 为 T1。
- tooltip 文本来源以 `data/statdescriptions/*.csd` 为准，通过 CSD 数值条件规则着色。
- 保持 UTF-16LE、BOM、换行风格与未修改内容不变。
- 无法安全匹配描述或数值规则时跳过，不生成可能破坏 CSD 的半成品。
- 不在本次修复中扩展全文本汉化范围，也不修改特效屏蔽逻辑。

## 验收

- 合成用例中，`attack_minimum_added_fire_damage/attack_maximum_added_fire_damage` 的 T1 区间生成金色规则，T2 不命中。
- 生成的 CSD 可重新解析，且 Traditional Chinese 文本包含 `<rgb(170,158,120)>`。
- 只开 T1 金色时，计划包含 CSD 替换，不再修改 `Mods.datc64.Name`。
- 真实客户端只读验证能在生成产物中找到目标火伤 T1 金色规则。
- 相关单测、类型检查通过；最终游戏内截图仍需实际应用后验收。
