# T1/T2 词缀游戏内标记设计

## 根因

全局 CSD 只知道 stat 与最终数值，不知道当前装备基底。裹手专属抗性、单双手武器变体等区间会污染其他装备；首饰普通 tooltip 还会把带属性的品质加成计入最终数值。仅做全局区间匹配无法同时避免漏标和误标。

具体装备基底通常也没有独立 `.it` 文件。`BaseItemTypes.InheritsFrom` 指向共享的抽象模板，因此不能按 `BaseItemTypes.Id + .it` 猜文件路径。

## 数据流

1. 解析当前客户端 `BaseItemTypes/ItemClasses/ArmourTypes/Tags`，取得基底 Id、装备类型、护甲属性组合与原始 `InheritsFrom`；同时提取 `metadata/items` 全部官方 `.it` 并解析继承链。基底 tag 集 = dat `Tags` 列 ∪ 继承链上 `Base { tag = "..." }` 声明（只用 dat 列会漏 `armour`/`ring`/`default` 等链上 tag，戒指等 dat 列为空的装备会完全失去路由，2026-07-19 实证）。
2. 解析 `Mods/Stats`，按 domain、generation、family、stat 组合与词缀 Id 词干建立独立梯度。
3. 对每个基底按 SpawnWeight 的首个命中 tag 过滤可出现词缀，再在过滤后的池内编号 T1、T2、T3+。
4. 以“装备类型 + 护甲子型 + 原始父模板 + 完整候选池”为签名合并相同路由。
5. 每条路由新增一个最小 `.it` 模板，继承原父模板，并把普通/详情描述列表分别指向该路由的 CSD。
6. 同时改写英文与繁中 `BaseItemTypes.InheritsFrom`，使具体基底进入对应模板。
7. CSD 注入只在含候选首 stat 的 description 中执行；多 stat 使用 N 维闭区间裁剪，T3+ 只参与冲突排除、不打点。
8. 普通首饰 CSD展开 0～20 品质后的可能范围，详情 CSD保留基础范围。无法从最终数值区分的品质歧义区域不标。

## CSD 体积控制

每条路由不能复制约 30 MiB 的完整基础 CSD。游戏原生 `advanced_mod_stat_descriptions.csd` 已采用“include 基础表 + 重复 description 覆盖”的结构，本功能沿用该机制：

- 路由 CSD include 官方基础 CSD；
- 只写入实际新增 T1/T2 条件的 description 块；
- advanced 路由继续 include 独立的基础值覆盖 CSD。

真实客户端当前生成 133 条路由、532 个新增逻辑文件，总大小约 39.4 MiB。

## 写回与恢复

- `PatchPlan.additions` 表示 index 原本不存在的逻辑文件。
- Rust sidecar 把 additions 与 replacements 写入同一个 Pot bundle，并向 index 文件表加入路径 hash 记录。
- additions 不写入官方目录枚举块；运行时资源引用直接按路径 hash 解析。
- 应用仍先恢复基线、备份 index、一次写回；恢复时写回基线 index 并删除 Pot bundle。

## 安全策略

- 继承链上没有 `Mods` 组件的基底一律不路由：路由 `.it` 附加 `Mods` 会触发引擎
  「Dependency LocalStats of Mods not satisfied」启动崩溃（`Four*Gamble` 赌博 HiddenItems
  基底实证，2026-07-19 游戏日志）。链上任何 `.it` 缺失同样视为不可路由，宁缺勿错。
- 精华、魂灵影响等特殊来源不进入普通掉落梯度。
- 只复制能覆盖目标区间的原显示分支，保留引号前限制 token。
- 不同阶范围重叠时做逐维矩形相减；无法安全表达则跳过。
- 已生成的 `data/statdescriptions/pot/` 不参与下一次官方 CSD 枚举，避免从基线提取不存在的旧 additions。
- 首饰品质属性在 CSD 层无法直接读取；实现对各属性品质的可能范围取保守并集并裁掉低阶冲突，可能少标但不误标。

## 主要文件

- `src/main/l10n/tier-routing.ts`：基底路由、护甲子型、品质范围与最小 `.it` 模板。
- `src/main/l10n/tier-gold.ts`：当前客户端 Mods/SpawnWeight 梯度推导。
- `src/main/l10n/csd-tier-gold.ts`：多维条件、单行标记、冲突裁剪与差异 CSD。
- `src/main/l10n/plan.ts`：表改写、路由 CSD/additions 组装。
- `tools/bundle-compress/`：新增逻辑文件的 index 与 Pot bundle 写回。
