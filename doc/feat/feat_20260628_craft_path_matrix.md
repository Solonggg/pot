# 做装路径矩阵求解器交付记录

日期：2026-06-28

## 交付内容

- 新增 `solvePaths(input, { topN })`，在保留旧 `solve()` 兼容接口的基础上输出 Top-N 做装候选路径。
- 候选路径包含 `rank`、`title`、`steps`、`mustSucceed`、`successRate`、`currency`、`score`、`warnings`、`slotOverflow`。
- RNG 概率按可用词缀池权重估算，并支持 `SolverTarget.maxTier` 限定目标 tier。
- RNG 路径会区分普通、1 词魔法、2 词魔法和稀有状态，覆盖 `Orb of Transmutation`、`Orb of Augmentation`、`Regal Orb`、`Exalted Orb` 的填充顺序。
- 候选生成覆盖 deterministic anchor + RNG remainder、pure RNG、Perfect Essence 风险路径、Desecrate 路径。
- 候选路径会追加与旧求解器一致的终调建议，包括 Catalyst、品质通货、Divine Orb。
- 做装模拟 UI 改为消费 `solvePaths()`，右侧结果面板展示候选路径列表，并继续展示推荐路径步骤和成本明细。

## 修改文件

- `src/shared/craft-solver/index.ts`
- `src/renderer/src/views/CraftSimView.tsx`
- `src/renderer/src/styles/craftsim.css`
- `src/renderer/src/lexicon/craft.ts`
- `src/renderer/src/i18n/locales/cn.ts`
- `src/renderer/src/i18n/locales/tw.ts`
- `src/renderer/src/i18n/locales/en.ts`
- `test/shared/craft-solver/craft-paths.test.ts`
- `test/renderer/views/CraftSimView.test.tsx`

## 验证

- `npm test -- --run test/shared/craft-solver/craft-paths.test.ts test/shared/craft-solver/craft-solver.test.ts test/renderer/views/CraftSimView.test.tsx`
- `npm test -- --run test/shared/craft-model/craft-model.test.ts test/shared/craft-sim/craft-sim.test.ts test/shared/craft-solver/craft-solver.test.ts test/shared/craft-solver/craft-paths.test.ts test/renderer/views/CraftSimView.test.tsx`
- `npm run typecheck`

## 已知限制

- Omen、Alloy、Vaal implicit、fracture/corrupt 等高级联动还没有完整建模。
- Perfect Essence 目前按随机移除风险做保守估算，没有追踪每一条已有词缀身份。
- Desecrate 目前按三选一近似概率估算，未引入强制命中预兆。
- UI 当前展示 Top 3 候选路径，候选详情仍以推荐路径的完整步骤和成本为主。
