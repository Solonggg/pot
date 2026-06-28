# 做装路径矩阵求解器设计

## 推荐方案

采用“轻量路径矩阵”方案：在当前 TypeScript 共享层中新增路径枚举器，不移植参考项目的完整架构。

理由：

- 当前项目已经有 `craft.json`、`SolverInput`、`CraftSimView` 和测试体系。
- `pyoe2-craftpath` 的矩阵传播思想值得复用，但完整 Rust 架构过重。
- `POE2-PathOfCrafting` 的机制策略拆分值得复用，但当前项目不需要引入 Python 后端。

## 方案对比

### 方案 A：继续扩展现有贪心 `solve()`

优点：改动小。

缺点：无法自然输出 Top-N；每加一种前置都会继续堆条件分支；难以解释为什么某条路径优于另一条。

结论：不推荐。

### 方案 B：完整移植参考项目架构

优点：能力最强。

缺点：工程量大，数据模型差异大，容易引入不可控回归。

结论：不作为本阶段目标。

### 方案 C：轻量路径矩阵

优点：保留现有数据和 UI，补上状态枚举、概率和成本排序；可以逐步增加动作传播器。

缺点：MVP 概率模型仍是近似，需要持续补机制。

结论：推荐。

## 核心模型

新增 `PathState`：

```ts
interface PathState {
  rarity: Rarity
  prefix: PlannedAffix[]
  suffix: PlannedAffix[]
  craftedUsed: boolean
  desecratedUsed: boolean
  fracturedFamilies: Set<string>
  corrupted: boolean
}
```

新增 `PlannedAffix`：

```ts
interface PlannedAffix {
  family: string
  gen: 'prefix' | 'suffix'
  tier: number
  ilvl: number
  weight: number
  statId: string | null
  source: 'existing' | 'target' | 'filler' | 'crafted' | 'desecrated'
}
```

新增 `PathEdge`：

```ts
interface PathEdge {
  action: string
  noteKey: string
  chance: number
  currency: Record<string, number>
  next: PathState
  deterministic: boolean
  preconditions: string[]
}
```

新增 `CraftPathCandidate`：

```ts
interface CraftPathCandidate {
  steps: CraftStep[]
  successRate: number
  currency: Record<string, number>
  mustSucceed: boolean
  rank: number
  score: number
  warnings: string[]
}
```

## 算法流程

1. 从 `SolverInput` 构建初始 `PathState`。
2. 从目标构建 `TargetSpec[]`，包含 family、gen、statId、maxTier。
3. 对当前状态调用一组 `ActionPropagator`：
   - `TransmutePropagator`
   - `AugmentPropagator`
   - `RegalPropagator`
   - `EssencePropagator`
   - `PerfectEssencePropagator`
   - `DesecratePropagator`
   - `ExaltPropagator`
   - `ChaosPropagator`
   - `AnnulPropagator`
4. 每个 propagator 只返回会让状态更接近目标的边。
5. 使用 BFS/优先队列扩展状态，限制：
   - 最大深度默认 8。
   - 每层最多保留 80 个状态。
   - 相同状态签名保留 score 更优路径。
6. 到达目标或无可扩展边时收集候选。
7. 根据成功率、期望通货数量和 deterministic 优先级排序。
8. 返回 Top-N，默认 3。

## 状态签名

状态签名必须忽略无关顺序，但保留关键约束：

```text
rarity|P:family:tier:source...|S:family:tier:source...|crafted|desecrated|corrupted
```

这用于去重和防止 `Exalt -> Annul -> Exalt` 之类循环。

## 概率模型

### Exalted Orb

命中目标概率：

```text
targetWeight / totalEligibleWeight
```

eligible 过滤：

- itemLevel 足够。
- family 未占用。
- 前后缀有空间。
- 若目标指定 maxTier，则只累计 `tier <= maxTier` 的权重。

### Chaos Orb

近似为：

```text
safeRemoveChance * addTargetChance
```

`safeRemoveChance` 为随机移除非目标、非 crafted、非 desecrated、非 fractured 词缀的概率。

### Annulment Orb

只作为清理坏词动作。概率为移除坏词数除以可移除词数。

### Essence

普通 Essence：

- Magic 起点：确定升级到 Rare 并添加目标 crafted mod。
- Normal 起点：需要前置 `Orb of Transmutation`。
- crafted 已占用时不可用。

Perfect Essence：

- Rare 起点。
- crafted 未占用。
- 先随机移除一条可移除词缀，再添加目标。
- 如果可移除池中包含已命中目标，成功率低于 1。
- 若能通过“填充对侧”降低风险，输出前置说明。

### Desecration

MVP 默认三选一等权：

```text
1 / eligibleDesecratedOptions
```

如果当前数据无法确认候选数，最低按 `1/3` 处理，并输出 warning。

## 与现有 `solve()` 的关系

保留 `solve(input, rng)`，新增：

```ts
export interface SolvePathsOptions {
  maxDepth?: number
  topN?: number
  beamWidth?: number
}

export function solvePaths(input: SolverInput, options?: SolvePathsOptions): CraftPathCandidate[]
```

`solve()` 可以继续返回旧 `SolverPlan`，避免一次性破坏测试。`CraftSimView` 改为优先使用 `solvePaths()`，并把第一条候选映射为当前 summary 展示。

## UI 设计

`CraftSimView` 右侧结果区改为：

- 顶部显示推荐方案摘要。
- 下方显示候选方案列表。
- 每条候选显示：
  - `#1 推荐`
  - 必成/概率。
  - 预计通货数量。
  - 步骤数。
  - 警告标签。
- 展开后显示步骤。

不做大幅视觉重构，沿用现有 `.sim-step` 和 `.sim-cur-table`。

## 测试计划

### 核心测试

新增 `test/shared/craft-solver/craft-paths.test.ts`：

1. Essence 单目标返回必成候选。
2. RNG 单目标返回非必成候选。
3. 双目标返回多条候选。
4. crafted 冲突不输出双 Essence 必成。
5. desecrated 单目标不是必成。
6. Perfect Essence 移除风险影响成功率。
7. maxTier 改变成功率。

### UI 测试

更新 `test/renderer/views/CraftSimView.test.tsx`：

1. 勾选目标后结果区出现候选方案列表。
2. 方案步骤序号仍连续。
3. 切换稀有度后重新求解不报错。

## 风险

1. 概率模型仍是近似，尤其是 Chaos、Desecrate 和 Perfect Essence 的实际机制。
2. 当前 `craft.json` 缺 Omen 数据，MVP 只能输出前置说明，不能完整计算 Omen 成本。
3. UI 如果一次展示过多方案会变复杂，默认 Top-3 控制信息密度。
4. 旧 `solve()` 和新 `solvePaths()` 并存期间会有少量重复类型，后续可以合并。

## 交付记录要求

实现完成后补充 `/doc/feat/feat_20260628_craft_path_matrix.md`。
