# 模拟做装环节重设计需求

## 背景

当前项目已经有模拟做装相关模块：

- `src/shared/craft-model`：声明式通货合法性与结构状态转移。
- `src/shared/craft-sim`：基于权重的蒙特卡洛估算。
- `src/shared/craft-solver`：目标来源标注、贪心锚点分配和轻量 Top-N 候选。
- `src/renderer/src/views/CraftSimView.tsx`：基底、目标和候选路径 UI。

但现有 `solvePaths()` 仍是若干候选生成函数的拼装，不是真正的状态矩阵搜索。它能覆盖简单 Essence、RNG、Desecrate、Perfect Essence 风险提示，但不能系统回答：

- 当前物品到目标物品有哪些可行路径。
- 哪条路径成功率最高、哪条成本最低。
- 哪些 Omen、临时填充、Annul/Chaos 清理能降低风险。
- 某条路径为什么不可达。

本次重设计参考：

- `WladHD/pyoe2-craftpath`：状态矩阵传播 + 统计分析器。
- `frankthetank001/POE2-PathOfCrafting`：通货、精髓、亵渎、预兆、互斥组的数据驱动机制。

## 调研结论

### pyoe2-craftpath

该项目核心不是蒙特卡洛，而是状态图搜索：

1. `ItemSnapshot` 保存物品等级、稀有度、基底、词缀集合、腐化、孔位和 socket 词缀。
2. `Item` 在 `ItemSnapshot` 外派生 helper：
   - prefix/suffix 数量。
   - blocked modgroups。
   - unwanted affixes。
   - target proximity。
   - 是否已有 desecrated / essence target / Abyssal Mark。
3. 每个通货是一个 `MatrixPropagator`：
   - 输入当前 `Item` 和目标 `ItemSnapshot`。
   - 输出若干 `CraftCurrencyList -> PropagationTarget[]`。
   - 每个 target 包含下一物品、概率和技术 meta。
4. `HappyPathMatrixBuilderImpl` 只传播“让物品更接近目标”的 sensible 状态。
5. 统计器在矩阵上遍历路径，按最高成功率、最低成本、效率等指标排序。
6. 通过路径内状态去重过滤循环，例如 `Exalted -> Annulment -> Exalted`。
7. Perfect Essence 有特殊处理：如果直接使用会删除目标词，算法会插入临时非目标词缀，再用 Perfect Essence + Crystallisation Omen 替换临时词。

可借鉴点：

- 用状态签名去重，而不是手写少量路径模板。
- 每个动作独立成 propagator，避免 `solvePaths()` 越写越分叉。
- `target_proximity` 作为“是否更接近目标”的统一剪枝指标。
- 搜索和排序分离：先建可达边，再按指标选 Top-N。
- Perfect Essence 的临时填充是必须建模的真实路径，不应只做 warning。

### POE2-PathOfCrafting

该项目更像机制模拟器：

1. `currency_configs.json` 定义通货名字、等级、栈大小、机制类和配置。
2. `UnifiedCraftingFactory` 按配置创建具体 mechanic，并可包裹 Omen 逻辑。
3. `ModifierPool` 统一处理：
   - item level。
   - base category / item slot / weight key。
   - mod_group 和 exclusion group。
   - essence-only / desecrated-only。
   - weighted random。
4. `EssenceMechanic` 区分：
   - Lesser/Normal/Greater：Magic -> Rare + 保证词缀。
   - Perfect/Corrupted：Rare 上移除 1 条再加保证词缀。
   - Essence of the Abyss 与 Desecrated / Abyssal Mark 互斥。
5. `OmenModifiedMechanic` 修改通货行为：
   - Exalted：强制 prefix/suffix、同标签、加两条、催化剂联动。
   - Chaos：强制删 prefix/suffix、删最低 ilvl。
   - Annulment：强制删 prefix/suffix、只删 desecrated。
   - Essence：Perfect/Corrupted Essence 强制删 prefix/suffix。
   - Desecration：强制 prefix/suffix、Boss 特定词池、Abyssal Echoes。
6. `DesecrationMechanic` 先加 unrevealed modifier，占前/后缀槽；带 Mark of the Abyssal Lord 时替换 Mark。

可借鉴点：

- 动作规则要能解释“为什么可用/不可用”。
- Omen 不是 UI 附加文本，而是动作的条件和概率变体。
- Modifier pool 过滤必须集中，不应散落在每个求解函数。
- 亵渎、精髓、合金、crafted/desecrated 槽位必须显式建模。

## 目标

把模拟做装从“候选模板拼装”重设计为“目标驱动的状态搜索 + 动作传播 + 多指标排序”。

## 功能需求

1. 输入继续兼容当前 `SolverInput`，但允许扩展成更完整的 `CraftSearchInput`。
2. 输出 Top-N 候选路径，每条路径包含：
   - 步骤列表。
   - 总成功率。
   - 期望通货消耗。
   - 估算分数。
   - 是否必成。
   - 不可达原因和风险说明。
3. 每个路径步骤必须能解释：
   - 使用什么通货或通货组合。
   - 目标是什么。
   - 命中概率。
   - 为什么该动作当前合法。
   - 它改变了哪些状态。
4. MVP 必须覆盖当前已有能力：
   - Transmutation。
   - Augmentation。
   - Regal。
   - Exalted。
   - Chaos。
   - Annulment。
   - Normal/Greater Essence。
   - Perfect/Corrupted Essence。
   - Desecration。
   - Socket / Rune。
   - Final quality / Divine 建议。
5. MVP 必须显式处理：
   - prefix/suffix 上限。
   - Rare 总词缀上限 6。
   - Magic 最多 1 prefix + 1 suffix。
   - family / mod group 互斥。
   - item level。
   - target maxTier。
   - crafted 槽位 1。
   - desecrated 槽位 1。
   - fractured 词缀不可删除。
   - corrupted 后不可继续做装。
6. 概率必须至少覆盖：
   - 权重命中概率。
   - 移除目标/坏词概率。
   - Chaos = 删除概率 × 新增命中概率。
   - Annulment = 删除坏词概率。
   - Perfect Essence = 安全删除概率 × 保证新增。
   - Desecration 默认等权或已知权重，并标记数据来源。
7. UI 继续保持当前页面结构，但右侧结果区要能显示：
   - 推荐路径。
   - Top-N 路径切换。
   - 每条路径的概率、成本、风险。
   - 不可达原因。
   - 关键前置建议。

## 非目标

1. 不直接移植 Rust 或 Python 代码。
2. 不新增后端服务。
3. 不在本阶段重写 `pipeline/build-craft`。
4. 不在本阶段完整实现所有 Omen。
5. 不在本阶段追求与 CraftOfExile 完全一致，只要求规则可解释、概率可测试。
6. 不改动价格服务；求解器只输出通货数量，价格折算仍在 UI。

## 验收标准

1. 新核心求解器能通过单元测试覆盖：
   - 纯 RNG 单目标。
   - Essence 必成目标。
   - 双目标 Essence + RNG。
   - crafted 槽位冲突。
   - Perfect Essence 删除风险。
   - Perfect Essence 临时填充保护目标。
   - Chaos 清理坏词后补目标。
   - Annulment 清理坏词。
   - Desecration 非必成。
   - maxTier 改变命中概率。
   - family 冲突不可达。
2. 旧 `solve()` 或旧 UI 依赖不能被一次性破坏；新增接口先并存。
3. `CraftSimView` 至少能展示 Top 3 路径，并能切换查看步骤。
4. 完成实现后运行：
   - `npm test -- --run test/shared/craft-model/craft-model.test.ts test/shared/craft-sim/craft-sim.test.ts test/shared/craft-solver/craft-solver.test.ts test/shared/craft-solver/craft-paths.test.ts test/renderer/views/CraftSimView.test.tsx`
   - `npm run typecheck`

## 关键风险

1. 当前 `craft.json` 缺少完整 Omen 与每种通货高级版本的数据，需要分阶段扩展。
2. 现有粘贴解析只能推断 statId 和前后缀数量，无法完整恢复每条已存在词缀的 family/tier/fractured 状态。
3. 亵渎真实揭示机制和权重仍有不确定性，MVP 必须明确标注近似。
4. 状态搜索可能爆炸，需要使用 target proximity、beam width、深度上限和状态签名剪枝。
