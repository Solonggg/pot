# T1 词缀金色修复设计

## 根因

现实现把 `<rgb(...)>` 写入 `Mods.datc64.Name`。普通物品 tooltip 的“攻击附加 43 至 68 火焰伤害”等数值行由 `data/statdescriptions/*.csd` 渲染，因此补丁虽成功写回，游戏内没有可见效果。

## 数据流

1. 解析英文 `Mods.datc64`：读取 `Level`、`Domain`、`GenerationType`、`Families`、当前已校准的 `Stat1..4` 与各 stat 的 Min/Max。
2. 解析英文 `Stats.datc64`：把 Mods 中的 foreign-row id 映射为 CSD 使用的 stat id 字符串。
3. 以 `Domain + GenerationType + Families + 有序 stat id 组合` 建立梯度，最高 `Level` 行作为 T1 候选；无名称、无 stat、无有效区间的行跳过。
4. 扫描 CSD description：当 description 的 stat id 集合可由某个 T1 mod 提供时，按 description 顺序生成 Min/Max 条件。
5. 在 `lang "Traditional Chinese"` 段中复制能覆盖该 T1 区间的原始显示规则，把引号内文本包为金色，并把语言段规则数同步增加。
6. 同时启用简中化时，对已注入金色规则的 CSD 再执行现有繁转简转换。

## 安全策略

- 只复制能同时覆盖区间两端、且文本模板一致的原始规则；复杂分支无法确定时跳过。
- 相同 description/条件去重，输出顺序稳定。
- CSD 没有 Traditional Chinese 段、stat 对不上或区间非法时保持原文件不变。
- 金色规则插在原规则之前，保证更具体的 T1 区间优先于 `#` 通配规则。
- 本方案只影响 tooltip 属性文本；旧的 `Mods.Name` 金色写入移除。

## 文件

- 修改 `src/main/l10n/tier-gold.ts`：读取 Mods stat/区间并产出 T1 条件。
- 新增 `src/main/l10n/csd-tier-gold.ts`：CSD description 解析、条件匹配与金色规则注入。
- 修改 `src/main/l10n/plan.ts`：提取 Stats/CSD，组合金色与简中转换。
- 修改 `test/main/l10n/fixtures/build-mods.ts`：支持 stat foreign row 与区间 fixture。
- 新增/修改 `test/main/l10n/*`：覆盖 RED/GREEN、计划产物与回归。
- 更新 `doc/requirements/completed/20260705-localization-effects.md`：记录根因与修正后的实现/验收状态。

## 非目标

- 不保证解决不同物品类别共享 stat 且数值区间重叠造成的所有 CSD 粒度限制；本次通过精确多 stat 条件与保守跳过减少误标。
- 不改特效多规则组合、应用事务回滚和全文本汉化覆盖范围。
