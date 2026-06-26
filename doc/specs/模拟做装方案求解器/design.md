# 模拟做装方案求解器 设计文档

> 状态：设计稿（待评审）
> 作者：wangjie
> 目标版本：PoE2 0.5「Return of the Ancients」

## 1. 目标与范围

### 1.1 用户真实目标（原话）
> 方便地知道手上的物品适合什么流程去做装，具体的**成功概率**、**总消耗**、**是否必成**、**需要 roll 出什么才能必成**、**最优的做装方案**。

### 1.2 本模块要回答的五个问题
对「一件物品 + 一组目标词缀」，输出：
1. **能用哪些流程**：每个目标词缀可由哪些方法获得（精华保证 / 墓园三选一 / 镶嵌 / RNG）。
2. **成功概率**：每条流程达成全部目标的概率。
3. **总消耗**：各通货期望用量 × 实时物价 → 崇高石汇总。
4. **是否必成**：该流程能否 100% 达成（确定性锚定足够覆盖目标）。
5. **必成前置**：若需特定前置（如"先填满后缀再用前缀完美精华"），明确列出"需要先 roll 出什么 / 先做什么"。
6. **最优方案**：多流程对比，推荐成本最低且达成率满足的，给出操作序列。

### 1.3 与已实现 CraftSimView 的关系（重要）
现有 `CraftSimView` + `shared/craft-sim`（蒙特卡洛随机消耗）**方向不完整**：只覆盖"基础通货 RNG 填充"，缺确定性机制（精华/墓园/预兆），而"必成"恰恰来自确定性机制。
- 处置：`shared/craft-sim` 蒙特卡洛引擎**降级为"RNG 剩余部分"子引擎**保留并扩展（支持预兆定向、锚定后剩余池）；`CraftSimView` 重构为本求解器的 UI。

## 2. PoE2 0.5 做装体系（调研结论）

### 2.1 两条铁律（决定必成分析）
1. crafted modifier 现在**保证生效**，但**一件物品只能有 1 个 crafted mod**。
2. **Essence 工艺 / Perfect Essence / Runic Alloy / Runic Ward 抢同一个 crafted 槽**（四选一）；**Desecrated mod 不占 crafted 槽**（故可"精华锚 + 墓园锚"两个确定词缀并存）。

### 2.2 做装方法 × 确定性 × 数据来源
| 方法 | 机制 | 确定性 | poe2db 池 | 槽位占用 |
|---|---|---|---|---|
| 基础通货（蜕变/改造/富豪/崇高/混沌/点金/瓦尔/神圣/机会/虚空 + Greater/Perfect） | RNG 加/换/洗；**无洗练石** | RNG | `normal` | 词缀位 |
| 精华 Essence | magic→rare 加 1 个**保证 mod** | 确定 | `essence` | crafted 槽 |
| 完美精华 Perfect Essence | 移除随机 + 加保证强力 mod | 半确定 | `perfect_essence` | crafted 槽 |
| 墓园 Desecration（亡骨按部位） | 加隐藏 desecrated mod，Well of Souls **三选一** | 半确定 | `desecrated` | desecrated 槽 |
| 预兆 Omen | 元控制（Sinistral/Dextral 前后缀定向、定向 Annul/Exalt…） | 提升确定性 | 需单独抓 | — |
| 符文 Rune / 魂晶 Soul Core | socket enchant，不可移除 | 确定 | `socketable`/`bonded` | socket（不占词缀位） |
| 催化剂 Catalyst | 戒指/项链定向品质 | 确定 | 需单独抓 | 品质 |
| 重组器 / Runic Alloy / Liquid Emotion / Distilled | 0.5 进阶系统 | 各异 | 部分在 `destruction` 等 | crafted 槽等 |

### 2.3 数据缺口
- 已抓：仅 `normal` 池（4735 词缀，已上线词缀库与旧版模拟）。
- 待抓：`essence` / `perfect_essence` / `desecrated` / `corrupted` / `socketable` 5 池（poe2db 基底页已内嵌，含 `IsPerfect`/`Removes`/保证 mod/部位 等机制字段，实抓已确认）。
- 待定数据源：Omen 列表、Catalyst（poe2db 独立页，待确认抓取方式）。

## 3. 数据层设计

### 3.1 craft.json 扩展为多池
现 `classes[code] = { label, prefix[], suffix[] }`（仅 normal）。扩展为：
```
classes[code] = {
  label,
  pools: {
    normal:        { prefix:[mod], suffix:[mod] },   // 基础通货 RNG，含 weight
    essence:       [ { gen, mod, essenceName, isPerfect } ],   // 保证 mod → 精华名
    desecrated:    { prefix:[mod], suffix:[mod] },    // 墓园池
    corrupted:     [ mod ],                            // 瓦尔
    socketable:    [ { mod, source } ]                // 符文/魂晶 enchant
  }
}
```
紧凑行沿用 `[family, name, tier, ilvl, weight, textEn, statId]`，各池按需增列（essence 增 essenceName/isPerfect，desecrated 增部位）。

### 3.2 管线扩展（pipeline/build-craft）
- `extractBlocks` 已能定位任意池；改为提取全部 8 池而非仅 `normal`。
- 各池清洗 + tier 推导（normal/desecrated 有 tier；essence 无 tier 概念，按保证 mod 列）。
- 三语关联沿用 statId 回查 lexicon。

### 3.3 物品输入（粘贴 + 手动，二者都要）
- **粘贴**：复用 `shared/parser/parseItemText` → ParsedItem（itemClass/rarity/baseType/itemLevel/mods）。把 mods 映射到 craft.json 的 family（用 statId / 模板匹配），还原"已占用前/后缀 + 空位"。
- **手动**：选基底类别 + ilvl + 勾已有词缀（family）。
- 统一内部模型 `ItemState`：{ classCode, ilvl, prefix: Slot[], suffix: Slot[] }，Slot = 已知 family 或空位。

## 4. 核心算法

### 4.1 词缀来源标注（L1）
对每个目标词缀 t（gen + family + 可选 maxTier）：
```
sources(t) = []
若 essence 池有保证 t 的精华  → 加 {method:'essence', cost: 精华价, deterministic:true, slot:'crafted'}
若 perfect_essence 有          → 加 {method:'perfectEssence', ...}
若 desecrated 池有 t          → 加 {method:'desecrate', p: 三选一命中, slot:'desecrated'}
若 socketable 有 t            → 加 {method:'socket', deterministic:true, slot:'socket'}
若 normal 池有 t              → 加 {method:'rng', weight: t.weight}
```

### 4.2 单流程：成功率 / 必成 / 必成前置 / 成本（L2）
给定目标集合 T 与一套"锚点分配"（哪些 t 用哪种确定性方法）：
1. **槽位约束校验**：crafted 槽 ≤1、desecrated 槽 ≤1、前缀 ≤3、后缀 ≤3、socket 数按部位。冲突 → 该分配不可行。
2. **必成判定**：若 T 全部由确定性方法覆盖（精华/墓园选中/镶嵌）且槽位满足 → `mustSucceed = true`，概率 100%。
3. **RNG 剩余**：未锚定的 t 用崇高石（可 Omen 定向前/后缀）填空位，概率由 `shared/craft-sim` 子引擎算（可解析或蒙特卡洛）。整体成功率 = ∏ 确定步成功 × RNG 部分成功率。
4. **必成前置（roll 出什么）**：
   - 完美精华"移除随机+加保证"：需保证不误删已锚词缀 → 前置"先填满对侧（前/后缀）"或"用 Omen of Sinistral/Dextral Crystallisation 定向"。
   - 墓园三选一：揭示需含目标，否则用 Omen 定向前/后缀提升命中 / 重铸。
   - 输出结构化前置步骤列表（条件 + 操作）。
5. **成本**：确定方法消耗固定（1 精华 + N 亡骨 + 符文…），RNG 部分期望消耗（子引擎）；× 实时物价（prices currency）→ 崇高石汇总。

### 4.3 最优方案求解（L3，后续）
枚举可行锚点分配（目标词缀 → 方法的组合，受槽位约束剪枝），对每个算 (达成率, 期望成本, 是否必成)，按"必成优先 → 成本最低"排序，输出 Top-N 方案 + 操作序列。

## 5. UI / 交互

```
┌ 物品 ────────────────┐  ┌ 方案分析 ───────────────┐
│ [粘贴游戏文本] / 手动  │  │ 流程A 精华+墓园锚定       │
│ 基底:弓  ilvl:82       │  │   必成 ✓  成本 ~12 ex     │
│ 已有: P1 P2 _ / S1 _ _ │  │   前置: 先填满后缀再...    │
│ 目标: [+生命][+暴击]…  │  │ 流程B 崇高填充(RNG)       │
│                        │  │   达成率 23% 期望 ~40 ex  │
└────────────────────────┘  │ ★推荐: 流程A（必成最省）  │
                            └──────────────────────────┘
```
- 左：物品输入（粘贴/手动）+ 目标词缀勾选（来自该基底全池）。
- 右：每条流程一卡片（必成/达成率/成本/前置步骤），高亮推荐。
- 通货消耗表 + 实时物价折算（复用现有 prices 联动）。

## 6. 分阶段计划与验收

| 阶段 | 范围 | 验收 |
|---|---|---|
| **3a 数据** | 管线抓全 8 池，craft.json 多池结构 | 抽 3 基底，essence/desecrated 池与 poe2db 逐条一致 |
| **3b 输入** | 粘贴解析 + 手动 → ItemState | 粘贴 5 个真实物品，基底/ilvl/已有词缀解析正确 |
| **3c L1+L2** | 词缀来源标注 + 单流程必成/概率/成本/前置 | 已知案例（如纯精华锚定）判定必成且成本正确；RNG 案例概率与社区计算器同量级 |
| **3d L3** | 组合最优求解 | 多目标推荐方案合理，必成优先、成本最低 |
| 3e Omen/Catalyst | 抓 Omen/Catalyst 数据，纳入前置与品质 | — |

## 7. 风险
- PoE2 0.5 机制仍在 hotfix，通货行为/槽位规则可能变 → 机制建模集中在 `shared/craft-sim` 便于维护，UI 标注"按当前版本"。
- Omen/Catalyst 数据源未定，3e 前不阻塞主流程。
- L3 组合求解是 NP 味道的组合优化，用槽位约束 + 贪心剪枝控制规模（目标词缀通常 ≤6）。

## 8. 数据来源
- [PoE2 Crafting Codex (0.5)](https://domistae.github.io/poe2-leveling/poe2_crafting_codex.html)
- [poe-vault: Currency and Crafting](https://www.poe-vault.com/poe2/guides/currency-and-crafting)
- [maxroll: PoE2 Crafting Overview](https://maxroll.gg/poe2/resources/path-of-exile-2-crafting-overview)
- [timesaver.gg: 0.5 Crafting Guide](https://timesaver.gg/blog/poe2-0-5-crafting-guide)
- poe2db.tw 各基底页内嵌词缀池（normal/essence/perfect_essence/desecrated/corrupted/socketable…）
