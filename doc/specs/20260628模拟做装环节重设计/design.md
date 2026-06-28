# 模拟做装环节重设计设计

## 推荐方案

采用“轻量状态矩阵 + 动作传播器”方案。

不完整移植两个参考项目，也不继续在现有 `solvePaths()` 上堆分支。新设计在 TypeScript 共享层引入一套小型状态搜索内核，复用当前 `craft.json`、`CATALOG`、价格服务和 UI。

## 方案对比

### 方案 A：继续补现有 `solvePaths()`

优点：改动小。

缺点：每个新机制都会新增一个路径模板；Chaos、Annul、Omen、Perfect Essence 临时填充很难自然组合；无法解释完整不可达原因。

结论：不推荐。

### 方案 B：完整移植 pyoe2-craftpath

优点：状态图和统计能力完整。

缺点：Rust 数据模型、CraftOfExile 数据、Python 绑定和当前 Electron/TypeScript 项目差异很大；工程量和回归风险过高。

结论：不做。

### 方案 C：轻量状态矩阵

优点：吸收 `pyoe2-craftpath` 的搜索结构和 `POE2-PathOfCrafting` 的机制拆分，同时保持当前项目架构。

缺点：第一阶段只能覆盖核心动作和少量 Omen，概率仍是近似。

结论：推荐。

## 新增核心类型

### CraftSearchInput

```ts
interface CraftSearchInput extends SolverInput {
  existingAffixes?: PlannedAffix[]
  prices?: Record<string, number>
  options?: CraftSearchOptions
}
```

旧 `SolverInput.used` 仍支持。若 `existingAffixes` 缺失，则按当前前/后缀数量生成 unknown affix，占槽但不参与 family 命中。

### PlannedAffix

```ts
interface PlannedAffix {
  id: string
  statId: string | null
  family: string | null
  gen: 'prefix' | 'suffix'
  tier?: number
  ilvl?: number
  weight?: number
  source: 'existing' | 'target' | 'filler' | 'essence' | 'crafted' | 'desecrated' | 'socket'
  fractured?: boolean
  crafted?: boolean
  desecrated?: boolean
  target?: boolean
}
```

### CraftState

```ts
interface CraftState {
  rarity: Rarity
  prefix: PlannedAffix[]
  suffix: PlannedAffix[]
  sockets: PlannedAffix[]
  craftedUsed: boolean
  desecratedUsed: boolean
  corrupted: boolean
  quality: number
}
```

状态必须能回答：

- 当前是否满足目标。
- 哪些目标缺失。
- 哪些已有词是坏词。
- 哪些 family 被占用。
- prefix/suffix 是否还有空间。

### CraftEdge

```ts
interface CraftEdge {
  action: string
  actionGroup?: string[]
  method: Method
  targetLabel: string
  chance: number
  currency: Record<string, number>
  next: CraftState
  deterministic: boolean
  noteKey: string
  warnings: string[]
  reasons: string[]
}
```

`actionGroup` 用于表达通货 + Omen，例如 `['Exalted Orb', 'Omen of Dextral Exaltation']`。

### CraftPathCandidate

沿用现有输出，并补充解释字段：

```ts
interface CraftPathCandidate {
  rank: number
  title: string
  steps: CraftStep[]
  successRate: number
  currency: Record<string, number>
  score: number
  mustSucceed: boolean
  warnings: string[]
  blockedReasons: string[]
  slotOverflow: boolean
}
```

## 模块边界

建议在 `src/shared/craft-solver` 内拆分：

- `types.ts`：状态、边、目标、候选类型。
- `state.ts`：状态构建、签名、目标命中、proximity。
- `pool.ts`：统一词缀池过滤和权重统计。
- `propagators/*.ts`：动作传播器。
- `search.ts`：优先队列 / beam search。
- `rank.ts`：路径评分和排序。
- `index.ts`：保留旧导出，新增 `solveMatrixPaths()`。

## 状态构建

1. 从 `SolverInput` 生成基础池：
   - `normal`
   - `desecrated`
   - `essence`
   - `socket`
2. 从 `targets` 生成 `TargetSpec[]`：
   - `statId`
   - `family`
   - `gen`
   - `maxTier`
3. 从 `existingAffixes` 或 `used` 生成初始 `CraftState`。
4. 若只有计数没有身份：
   - 生成 unknown affix。
   - unknown affix 只占槽，可被 Annul/Chaos 移除。
   - unknown affix 不占 family，避免误判目标 family 冲突。

## 状态签名

签名忽略顺序，保留语义：

```text
rarity|P:family:tier:source:flags...|S:family:tier:source:flags...|crafted|desecrated|corrupted|sockets
```

用途：

- 防循环。
- 同状态保留更优路径。
- 限制搜索规模。

## target proximity

借鉴 `pyoe2-craftpath`，但适配当前目标模型：

```text
missingTargets + badAffixes + slotPressure + blockedFamilyPenalty
```

规则：

- 缺一个目标 +2。
- 一个坏词 +1。
- 目标侧无空位 +2。
- family 冲突 +4。
- corrupted 且目标未完成 = 不可扩展。

搜索默认只保留 proximity 不变或下降的边。少数例外由 propagator 明确声明，例如 Perfect Essence 临时填充。

## 统一词缀池过滤

`pool.ts` 提供：

```ts
eligibleMods(state, input, gen, options): SolMod[]
targetWeight(pool, target): number
totalWeight(pool): number
hitChance(pool, target): number
```

过滤条件：

- `m.ilvl <= itemLevel`
- 前/后缀有空位。
- family 未被已有词占用。
- statId 命中 target 时尊重 `maxTier`。
- 过滤已被 crafted / desecrated 独占的目标来源。
- 后续扩展 exclusion group 时只改这里。

## 动作传播器

每个 propagator 只负责一种动作，返回 0..N 条边。

### Transmutation

适用：

- Normal。
- 0 显式词缀。

输出：

- 命中任一缺失目标的 Magic 状态。
- 概率 = targetWeight / totalEligibleWeight。

### Augmentation

适用：

- Magic。
- 总词缀 < 2。
- 目标侧有空位。

输出：

- 补一个缺失目标。
- 概率 = targetWeight / totalEligibleWeight。

### Regal

适用：

- Magic。
- 可升级 Rare。

输出：

- Rare + 一个缺失目标。
- 概率同权重池。

### Exalted

适用：

- Rare。
- 有空位。

输出：

- 普通 Exalted：可命中 prefix 或 suffix。
- 可选 Omen：Sinistral/Dextral Exaltation 强制侧。

MVP 可先实现普通 Exalted，Omen 作为第二步扩展。

### Chaos

适用：

- Rare。
- 有可移除词缀。

输出：

- 删除一个坏词，再添加一个缺失目标。
- 概率 = removeBadChance × addTargetChance。
- 若 Omen of Whittling 可建模，remove pool 只保留最低 ilvl 词。
- 若 Sinistral/Dextral Erasure 可建模，remove pool 限定前/后缀。

### Annulment

适用：

- Magic/Rare。
- 有坏词或需要腾槽。

输出：

- 删除一个坏词。
- 概率 = removableBad / removableTotal。
- fractured 不可删除。

### Normal Essence

适用：

- Magic。
- crafted 槽空。
- 目标存在匹配 essence。

输出：

- Rare + 保证目标。
- 概率 1。
- craftedUsed = true。

### Perfect / Corrupted Essence

适用：

- Rare。
- crafted 槽空。
- 至少 1 个可移除词。
- 目标存在匹配 essence。

输出三类边：

1. 安全删除坏词再加目标：
   - 概率 = safeRemovable / removableTotal。
2. 使用 Sinistral/Dextral Crystallisation 限定删除侧：
   - 概率 = safeRemovableSameSide / removableSameSide。
3. 临时填充保护目标：
   - 如果所有可删词都是目标词，先允许 Exalted 添加一个对侧 filler。
   - filler 状态标记 `allowTemporary = true`，下一步只允许 Perfect Essence。

### Desecration

适用：

- Rare。
- desecrated 槽空。
- 有目标 desecrated 词。
- 未 corrupted。

输出：

- 加一个 desecrated 目标。
- 概率默认 `1 / eligibleDesecratedOptions`。
- 如果只知道三选一，使用 `1/3` 并加 warning。
- MVP 不把 desecrated 当必成，除非显式 Omen 强制池收敛到单目标。

### Socket / Rune

适用：

- 目标存在 socket 来源。

输出：

- 概率 1。
- 不占 prefix/suffix。

## 搜索算法

默认使用 beam search：

```text
frontier = [initial]
for depth in 0..maxDepth:
  expand each state with propagators
  discard invalid edges
  keep edges that improve or explain temporary exception
  merge by state signature
  keep best beamWidth states
  collect states that satisfy targets
rank candidates
```

默认参数：

- `maxDepth = 8`
- `beamWidth = 80`
- `topN = 3`

排序：

1. 非溢出优先。
2. 成功率高优先。
3. 估算成本低优先。
4. 步骤少优先。
5. warning 少优先。

`score`：

```text
(1 - successRate) * 1000 + expectedCurrencyCount + warnings * 50 + steps * 2 + slotOverflowPenalty
```

后续接入价格后可把 `expectedCurrencyCount` 替换成 `priceExalted` 成本。

## 与旧接口兼容

新增：

```ts
export function solveMatrixPaths(input: SolverInput, options?: CraftSearchOptions): CraftPathCandidate[]
```

保留：

- `solve()`
- `solvePaths()`

第一阶段让 `solvePaths()` 调用新搜索器；如新搜索器无结果，再回退旧候选逻辑。这样 UI 和测试可以渐进迁移。

## UI 调整

`CraftSimView` 维持左右布局：

- 左侧：输入不大改。
- 右侧：
  - 顶部显示推荐路径摘要。
  - 候选列表支持点击切换。
  - 步骤区显示当前候选的完整步骤。
  - 成本表随当前候选切换。
  - warnings / blockedReasons 单独显示，不混在 note 里。

不做视觉重构，只增强信息结构。

## 测试计划

### 状态与池

1. unknown affix 只占槽，不占 family。
2. family 已占用时同 family 目标不可再次添加。
3. maxTier 会改变 targetWeight。
4. fractured 词不会进入 removable pool。

### 动作传播器

1. Transmutation 只作用 Normal 空装。
2. Augmentation 只补 Magic 空侧。
3. Regal 把 Magic 变 Rare。
4. Exalted 尊重前后缀上限。
5. Chaos 删除坏词并补目标，概率为乘积。
6. Annulment 只把坏词删除作为正向边。
7. Normal Essence 必成。
8. Perfect Essence 删除坏词概率进入路径。
9. Perfect Essence 临时 filler 路径可达。
10. Desecration 不默认必成。

### 搜索

1. 单目标 RNG 能找到路径。
2. 双目标输出多条候选。
3. crafted 冲突时第二个 Essence 不会被判必成。
4. 不会出现重复状态循环。
5. 不可达目标输出 blockedReasons。

### UI

1. 勾选两个目标后显示 Top-N。
2. 点击候选切换步骤和成本。
3. warning 和 blockedReasons 可见。
4. 旧手动输入和粘贴解析仍可用。

## 实施顺序

1. 新增核心类型、状态构建、签名和目标判断。
2. 新增统一词缀池过滤。
3. 实现 Transmutation / Augmentation / Regal / Exalted propagator。
4. 实现 Essence / Perfect Essence / Desecration propagator。
5. 实现 Chaos / Annulment propagator。
6. 实现 beam search 和排序。
7. 让 `solvePaths()` 使用新搜索器并保留回退。
8. 更新 `CraftSimView` 候选切换。
9. 补齐测试和交付记录。

## 自检

- 没有引入后端服务。
- 没有要求移植 Rust/Python。
- 没有把 Omen 全量实现放入 MVP。
- 保留旧接口兼容策略。
- 明确了当前 `craft.json` 数据不足带来的近似边界。
