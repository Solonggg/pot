# 做装路径矩阵求解器交付记录

日期：2026-06-28

## 交付内容

- 新增轻量状态矩阵求解器：状态、词缀池过滤、动作传播器和 beam search 拆分到 `matrix-*` 模块。
- `solvePaths(input, { topN })` 优先接入矩阵搜索，并保留旧模板求解器作为兼容回退。
- 候选路径包含 `rank`、`title`、`steps`、`mustSucceed`、`successRate`、`currency`、`score`、`warnings`、`slotOverflow`。
- RNG 概率按可用词缀池权重估算，并支持 `SolverTarget.maxTier` 限定目标 tier。
- 动作传播覆盖 `Orb of Transmutation`、`Orb of Augmentation`、`Regal Orb`、`Exalted Orb`、`Chaos Orb`、`Orb of Annulment`、普通精髓、完美精髓、亵渎和镶嵌。
- 矩阵搜索会在满词缀时尝试清理路径，也会在无来源时返回带 warning 的不可达候选。
- 候选路径会追加与旧求解器一致的终调建议，包括 Catalyst、品质通货、Divine Orb。
- 做装模拟 UI 支持 Top-N 候选点击切换，右侧步骤、成本和风险提示跟随当前候选更新。

## 修改文件

- `src/shared/craft-solver/matrix-types.ts`
- `src/shared/craft-solver/matrix-state.ts`
- `src/shared/craft-solver/matrix-pool.ts`
- `src/shared/craft-solver/matrix-propagators.ts`
- `src/shared/craft-solver/matrix-search.ts`
- `src/shared/craft-solver/index.ts`
- `src/renderer/src/views/CraftSimView.tsx`
- `src/renderer/src/styles/craftsim.css`
- `src/renderer/src/i18n/locales/cn.ts`
- `src/renderer/src/i18n/locales/tw.ts`
- `src/renderer/src/i18n/locales/en.ts`
- `test/shared/craft-solver/craft-matrix.test.ts`
- `test/shared/craft-solver/craft-paths.test.ts`
- `test/renderer/views/CraftSimView.test.tsx`
- `doc/specs/20260628模拟做装环节重设计/requirements.md`
- `doc/specs/20260628模拟做装环节重设计/design.md`
- `doc/specs/20260628模拟做装环节重设计/tasks.md`
- `doc/feat/craft-matrix-app-verify.png`

## 验证

- `npm test -- --run test/shared/craft-solver/craft-matrix.test.ts`
- `npm test -- --run test/shared/craft-solver/craft-paths.test.ts test/shared/craft-solver/craft-solver.test.ts`
- `npm test -- --run test/renderer/views/CraftSimView.test.tsx`
- `npm test -- --run test/shared/craft-model/craft-model.test.ts test/shared/craft-sim/craft-sim.test.ts test/shared/craft-solver/craft-solver.test.ts test/shared/craft-solver/craft-paths.test.ts test/shared/craft-solver/craft-matrix.test.ts test/renderer/views/CraftSimView.test.tsx`
- `npm run typecheck`
- `npm run dev` 启动 Electron App，打开“模拟做装”，选择“弓”，勾选两个目标，点击候选 #2 验证右侧成功率和步骤切换。
- 截图：`doc/feat/craft-matrix-app-verify.png`

## 已知限制

- Omen、Alloy、Vaal implicit、fracture/corrupt 等高级联动还没有完整建模。
- Perfect Essence 目前按随机移除风险做保守估算，未实现 Crystallisation Omen 的强控删除。
- Desecrate 目前按三选一近似概率估算，未引入强制命中预兆。
- UI 当前展示 Top 3 候选路径，暂未提供更大 beam/深度的用户可调参数。
