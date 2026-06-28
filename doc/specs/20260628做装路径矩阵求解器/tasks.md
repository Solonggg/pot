# 做装路径矩阵求解器实现计划

> **给代理式执行者：** 必须使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans`，按任务逐项执行本计划。步骤统一使用复选框语法 `- [x]` 进行追踪。代码写完后先评审、先验证，不要直接 `git commit`。

**目标：** 在当前 Electron/React/TypeScript 项目中实现 `solvePaths()`，让做装模拟从单条贪心方案升级为 Top-N 候选路径、概率和成本排序，并在 UI 中展示多方案。

**架构：** 保留现有 `solve()` 和 `SolverPlan` 兼容接口，在 `src/shared/craft-solver/index.ts` 中新增路径候选类型和 `solvePaths()`。UI 先消费新接口，测试覆盖核心概率、槽位冲突、亵渎非必成、Perfect Essence 风险和多方案渲染。

**技术栈：** TypeScript、Vitest、React Testing Library、Electron Vite。

---

## 文件结构

- 修改 `src/shared/craft-solver/index.ts`：新增 `SolverTarget.maxTier`、`solvePaths()`、候选排序和概率辅助函数。
- 新增 `test/shared/craft-solver/craft-paths.test.ts`：覆盖新路径求解行为。
- 修改 `src/renderer/src/views/CraftSimView.tsx`：使用 `solvePaths()` 并渲染候选方案列表。
- 修改 `test/renderer/views/CraftSimView.test.tsx`：验证多方案 UI。
- 新增 `/doc/feat/feat_20260628_craft_path_matrix.md`：记录交付、接口、测试、限制。

## 任务 1：核心路径求解器红测

**文件：**
- 新增：`test/shared/craft-solver/craft-paths.test.ts`
- 修改：`src/shared/craft-solver/index.ts`

- [x] **步骤 1：写失败测试**

新增测试覆盖：
- `solvePaths` 导出存在。
- Essence 单目标返回必成候选。
- RNG 单目标返回非必成候选。
- 双目标返回多条候选。
- desecrated 目标不是必成。
- `maxTier` 改变 RNG 成功率。

- [x] **步骤 2：运行测试并确认失败**

运行：
```powershell
rtk npm test -- --run test/shared/craft-solver/craft-paths.test.ts
```

预期：失败原因是 `solvePaths` 未导出或行为未实现。

## 任务 2：实现 `solvePaths()` 最小可用版本

**文件：**
- 修改：`src/shared/craft-solver/index.ts`
- 测试：`test/shared/craft-solver/craft-paths.test.ts`

- [x] **步骤 1：新增类型**

新增：
- `SolvePathsOptions`
- `CraftPathCandidate`
- `PathWarning`

- [x] **步骤 2：实现候选生成**

生成候选：
- deterministic anchor + RNG remainder。
- pure RNG。
- Perfect Essence 风险候选。
- Desecrate 候选。

- [x] **步骤 3：实现概率与排序**

规则：
- RNG 概率按目标 tier 权重除以可用池总权重。
- Essence 必成仅在 Magic/Normal 前置合法且 crafted 未占用时成立。
- Desecrate 默认按 `1 / max(3, availableDesecratedOptions)`。
- Perfect Essence 依据可移除目标风险输出低于 1 的成功率或 warning。
- 排序按 `mustSucceed`、`successRate`、估算通货数量。

- [x] **步骤 4：运行核心测试并确认通过**

运行：
```powershell
rtk npm test -- --run test/shared/craft-solver/craft-paths.test.ts test/shared/craft-solver/craft-solver.test.ts
```

## 任务 3：UI 多方案集成

**文件：**
- 修改：`src/renderer/src/views/CraftSimView.tsx`
- 修改：`test/renderer/views/CraftSimView.test.tsx`

- [x] **步骤 1：写/更新 UI 测试**

更新测试确认：
- 勾选目标后出现候选方案列表。
- 至少有 `#1` 方案。
- 步骤序号仍连续。

- [x] **步骤 2：运行 UI 测试并确认失败**

运行：
```powershell
rtk npm test -- --run test/renderer/views/CraftSimView.test.tsx
```

- [x] **步骤 3：实现 UI**

`CraftSimView` 用 `solvePaths(input, { topN: 3 })` 获取候选；结果区展示推荐方案摘要、候选列表、步骤和通货消耗。成本表使用推荐方案的 `currency`。

- [x] **步骤 4：运行 UI 测试并确认通过**

运行：
```powershell
rtk npm test -- --run test/renderer/views/CraftSimView.test.tsx
```

## 任务 4：交付记录与回归验证

**文件：**
- 新增：`doc/feat/feat_20260628_craft_path_matrix.md`

- [x] **步骤 1：补交付记录**

记录：
- 新增 `solvePaths()`。
- UI 多候选展示。
- 已验证命令。
- 已知限制：Omen/Catalyst/Alloy/Vaal implicit 未完整建模。

- [x] **步骤 2：运行完整相关验证**

运行：
```powershell
rtk npm test -- --run test/shared/craft-model/craft-model.test.ts test/shared/craft-sim/craft-sim.test.ts test/shared/craft-solver/craft-solver.test.ts test/shared/craft-solver/craft-paths.test.ts test/renderer/views/CraftSimView.test.tsx
rtk npm run typecheck
```

- [x] **步骤 3：启动本地 UI**

运行：
```powershell
rtk npm run dev
```

打开做装模拟页面，选择基底并勾选两个目标，确认结果区展示多条候选方案。

