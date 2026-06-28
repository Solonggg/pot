# 做装路径矩阵求解器需求

## 背景

当前模拟做装已经有 `craft-model`、`craft-sim`、`craft-solver` 和 `CraftSimView`，但核心逻辑仍是单方案贪心和局部蒙特卡洛。它能说明“这个目标大概能通过精华/亵渎/RNG 获得”，不能系统回答“从当前物品到目标物品有哪些可行路径、哪条最便宜、哪条成功率最高、哪些前置能把随机风险降下来”。

本次需求参考两个项目：

- `WladHD/pyoe2-craftpath`：用状态矩阵传播所有合理下一步，再用统计分析器排序路径。
- `frankthetank001/POE2-PathOfCrafting`：把通货、精华、亵渎、预兆、互斥组等机制拆成独立策略，并由数据配置驱动。

## 目标

把当前做装求解从“贪心单方案”升级为“可枚举路径矩阵 + 概率/成本排序”的 MVP。

## 功能需求

1. 输入仍复用当前 `SolverInput`，包含基底词缀池、物品等级、目标词缀、已占前后缀、稀有度和基底标签。
2. 输出必须包含多条候选方案，而不是只有一条方案。
3. 每条方案必须包含：
   - 有序步骤。
   - 是否必成。
   - 总成功率。
   - 期望通货消耗。
   - 槽位溢出和不可达原因。
   - 简短前置说明。
4. MVP 至少枚举这些动作：
   - `Orb of Transmutation`
   - `Orb of Augmentation`
   - `Regal Orb`
   - `Essence`
   - `Perfect Essence`
   - `Abyssal Bone`
   - `Exalted Orb`
   - `Chaos Orb`
   - `Orb of Annulment`
5. MVP 必须显式处理：
   - 前缀/后缀上限。
   - crafted 槽位上限 1。
   - desecrated 槽位上限 1。
   - family 互斥。
   - ilvl 过滤。
   - 目标 tier 上限。
6. MVP 必须修正当前明显错误：
   - 亵渎三选一不能被判定为必成，除非后续明确引入强制命中前置。
   - Perfect Essence 的随机移除风险必须进入概率或前置说明。
   - RNG 目标不能默认命中任意 tier，必须尊重目标 tier 阈值。
7. UI 必须能展示 Top-N 方案：
   - 推荐方案。
   - 成功率。
   - 期望成本。
   - 步骤列表。
   - 不可达/溢出提示。
8. 现有 `solve()` 调用方应保持可用；可以新增 `solvePaths()` 并让 UI 使用新接口。

## 非目标

1. 不直接移植 Rust 或 Python 参考项目代码。
2. 不在本阶段引入新后端服务。
3. 不在本阶段重写 `pipeline/build-craft`。
4. 不在本阶段完整实现所有 Omen、Catalyst、Alloy、Vaal implicit。
5. 不在本阶段追求与 CraftOfExile 完全一致的概率，只要求本项目数据可解释、可测试、可迭代。

## 数据与兼容性

1. 继续使用当前 `craft.json` 多池结构。
2. 新增类型必须放在 `src/shared/craft-solver` 或相邻共享模块，避免 UI 层持有算法细节。
3. 价格折算仍由 UI 层使用现有价格服务完成；核心求解器只输出通货用量。
4. 不破坏现有 `craft-model`、`craft-sim`、`craft-solver` 测试。

## 验收标准

1. 新增核心测试覆盖：
   - 单目标 Essence 必成方案。
   - 单目标 RNG 方案成功率小于 1。
   - 双目标时能够同时输出 Essence+RNG 和纯 RNG 候选，并按成本/成功率排序。
   - crafted 槽位冲突时第二个 Essence 目标转为 RNG 或不可达。
   - desecrated 目标不是必成。
   - Perfect Essence 在无可安全移除目标时输出前置或低于 1 的成功率。
   - tier 阈值影响 RNG 命中率。
2. 新增/更新 UI 测试，确认 `CraftSimView` 能渲染多条方案并保留现有交互。
3. 运行：
   - `rtk npm test -- test/shared/craft-model/craft-model.test.ts test/shared/craft-sim/craft-sim.test.ts test/shared/craft-solver/craft-solver.test.ts test/renderer/views/CraftSimView.test.tsx`
   - `rtk npm run typecheck`
4. UI 验证：
   - 启动 `rtk npm run dev`。
   - 打开做装模拟页面。
   - 选择戒指或胸甲基底，勾选两个目标，确认结果区展示多条候选方案。

## 交付记录

本需求完成后需要补充 `/doc/feat/feat_20260628_craft_path_matrix.md`，记录：

- 新增接口。
- 修改的测试。
- UI 展示变化。
- 已知限制。
- 未实现机制。
