# 做装词缀权重 / 数据来源调研 + 真实权重接入

作者：wangjie ｜ 日期：2026-06-28

## 目标

「每个词缀、做装方案都必须经过实际验证」——调研 PoE2 做装数据的权威来源，把真实（社区逆向）权重接入工具，修正之前 poe2db 占位权重（大量 1000/0）导致的概率失真。

## 关键调研结论

1. **官方游戏文件不含词缀权重。** poe2db、Craft of Exile、Path of Crafting 一致确认：PoE2 客户端文件（`Bundles2/` Oodle 包内的 Mods.dat）**不包含 spawn weight**。poe2db 页面原文：「Modifier weight information cannot be obtained from game files.」所以谁都拿不到「官方权重」。
2. **社区用重铸器（recombinator）逆向出了权重。** Prohibited Library 社区 + Krakenbul 通过重铸概率反推权重，覆盖约 99% 可做装词缀；Craft of Exile / Path of Crafting 以此为主、官方残缺值兜底。
3. **现成开源数据**：`frankthetank001/POE2-PathOfCrafting`（PoE2 TradeCraft）后端 `backend/source_data/` 提供了完整且带测试的权威数据：
   - `weights.csv`：53 个基底（含属性变体 BOOTS (DEX/INT) 等）× 前后缀 × 词条模板 × 各 T 阶权重。**7745 个权重格，其中 3592 个为真实非 1000 值（≈46%）**，其余 1000 为占位。
   - `exclusion_groups.json`：词缀互斥组（按文本模式，如 力敏/力智 混合属性互斥、异常状态互斥、翻滚类互斥）。
   - `omens.json`：预兆全集 + 效果。
   - `currency_configs.json` / `alloys.json` / `desecration_bones.json` / `catalysts.json`：通货、合金、亡骨、催化剂机制。
   - 大量后端测试（`test_crafting_mechanics.py` 等）= 已验证机制的事实库。
4. **属性变体决定词缀集合**：例如敏智(DEX/INT)护甲的本地防御词只有「闪避和能量护盾」**混合**那一条，纯 %闪避 / %能护是纯敏 / 纯智基底的，不会同时在敏智上 roll。weights.csv 即按变体给出可 roll 集合，比「poe2db 类级列表 + 防御属性启发式过滤」更准。

来源：poe2db、Craft of Exile（weightings?game=poe2）、Path of Crafting（attribution）、PyPoE、POE2-PathOfCrafting 仓库。

## 本次接入（已落地）

- 新增 `src/renderer/src/assets/craft-weights.json`（由 weights.csv 转换的紧凑查表：`{基底: {prefix|suffix: {归一化模板: [T1..Tn]}}}`，78KB）。
- `craft.ts`：`normWeightKey()` 文本归一化（数值/范围→#，去逗号大写）、`weightsBaseFor(code, category)`（物品类别+属性→weights 基底名）、`weightFor(base, gen, textEn, tier)`（取真实权重，未命中返回 null）。
- 求解池 `solverPools` 与左栏权重展示改用 `weightFor(...) ?? 占位权重`：**命中社区数据的词缀用真实权重，未命中回退占位**（诚实，不假装）。
- 校验：`weightFor('BOOTS (INT)','suffix','#% reduced Attribute Requirements',1)` = 750（真实值）；敏智上「+ to maximum Energy Shield」返回 null（该基底不 roll，回退占位）。

## 仍是估算 / 后续可做（按价值）

- ~54% 权重仍是社区占位 1000（真实值未逆向出），概率为相对参考——UI 已加「概率为估算」提示。
- 用 `exclusion_groups.json` 替换/增强当前 family 互斥启发式（更准的互斥）。
- 用 weights.csv 的「每变体可 roll 集合」过滤左栏词缀（敏智只显示混合防御词），并据此修正 essence/desecrate 可得性。
- 武器中 剑/斧/匕首/爪 不在该社区数据内（无 weights），回退占位。
- 接 `omens.json` / `currency_configs.json` 做版本兼容的预兆/通货 catalog。

## 数据出处与署名

权重与机制数据来自社区逆向工程（Prohibited Library / Craft of Exile）经 `frankthetank001/POE2-PathOfCrafting` 整理。本项目仅做格式转换接入，原始 `.research/` 不入库（已 gitignore），衍生 `craft-weights.json` 供本工具使用，归属原社区。
