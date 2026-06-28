# 模拟做装环节重构设计

## 推荐方案

采用“状态模拟器 + 动作传播器 + 路径排序”的方案。

不继续修补旧 `solvePaths()`。旧 solver 的问题是输入层就错了：它只知道目标 family 和已占槽数量，不知道目标 tier、已有词缀身份、已有低 T 是否堵目标、删除池里哪些词可以删。继续补分支只会制造更多错误路线。

新设计把 POE2 做装拆成四件事：

1. `CraftItemState`：当前物品真实状态。
2. `TargetAffixSpec`：目标词缀和 tier 约束。
3. `CraftActionPropagator`：通货动作如何把一个状态变成下一个状态。
4. `CraftRouteSearch`：从起始状态找目标状态并排序。

## 方案对比

### 方案 A：继续在旧页面补 tier 下拉

优点：改动小。

缺点：不能解决已有低 T 词缀、Annul/Chaos/Perfect Essence 删除风险、状态回放和不可达原因。用户仍然只能得到看似有步骤但实际不可执行的方案。

结论：不采用。

### 方案 B：完整移植参考项目

优点：理论完整。

缺点：`pyoe2-craftpath` 是 Rust/Python 绑定，依赖 CraftOfExile 数据结构；`POE2-PathOfCrafting` 是后端模拟服务。直接移植会改变项目架构，风险高，数据源也不一致。

结论：不采用。

### 方案 C：在当前 TypeScript 共享层重建轻量状态模拟器

优点：吸收两个参考项目的核心模型，同时保留当前 Electron/React/TypeScript 架构、`craft.json` 数据、价格和翻译能力。

缺点：第一版只能在现有数据范围内精确，官方 exclusion group 和完整 Omen 需要后续补数据。

结论：采用。

## 数据模型

### Tier 约束

```ts
export type TargetTierMode = 'any' | 'minimum' | 'exact'

export interface TargetTierConstraint {
  mode: TargetTierMode
  tier?: number
}
```

语义：

- `any`：同目标 stat/family 的任意 tier 都接受。
- `minimum T2`：T1/T2 都接受。
- `exact T2`：只接受 T2。

### 词缀实例

```ts
export interface CraftAffixInstance {
  instanceId: string
  statId: string | null
  family: string | null
  gen: 'prefix' | 'suffix'
  tier: number | null
  ilvl: number | null
  weight: number | null
  source: 'normal' | 'essence' | 'desecrated' | 'socket' | 'unknown'
  fractured: boolean
  crafted: boolean
  corrupted: boolean
  label: string
}
```

规则：

- `unknown` 只占槽，不占 family。
- `fractured` 不进入删除池。
- `crafted` 用于精髓/合金共享槽判断。
- `desecrated` 走独立来源，但在前/后缀侧仍应显示。

### 起始物品状态

```ts
export interface CraftItemState {
  baseCode: string
  itemLevel: number
  rarity: 'normal' | 'magic' | 'rare'
  corrupted: boolean
  prefix: CraftAffixInstance[]
  suffix: CraftAffixInstance[]
  sockets: CraftAffixInstance[]
  craftedUsed: boolean
  desecratedUsed: boolean
}
```

派生能力：

- prefix/suffix 数量。
- open prefix/suffix。
- occupied family。
- removable affixes。
- target hit/missing/unwanted。
- state signature。

### 目标词缀

```ts
export interface TargetAffixSpec {
  targetId: string
  statId: string
  family: string
  gen: 'prefix' | 'suffix'
  label: string
  tier: TargetTierConstraint
  source: 'normal' | 'essence' | 'desecrated' | 'socket' | 'any'
  required: boolean
}
```

命中判断：

- stat/family 必须匹配。
- gen 必须匹配。
- source 为具体来源时必须匹配；`any` 可接受普通/精髓/亵渎等来源。
- tier 必须满足约束。

### 目标分析结果

```ts
export interface TargetAnalysis {
  satisfied: TargetAffixSpec[]
  missing: TargetAffixSpec[]
  unwanted: CraftAffixInstance[]
  blocked: Array<{ target: TargetAffixSpec; reason: string }>
  proximity: number
}
```

proximity 建议：

- 缺一个目标 +2。
- 一个 unwanted +1。
- 目标侧满槽 +2。
- 同 family 低 T 堵住目标 +4。
- 腐化且目标未达成 = 不可扩展。

## 词缀池

新增 `src/shared/craft-solver/pool.ts`，职责集中化：

```ts
export interface EligiblePoolQuery {
  state: CraftItemState
  target?: TargetAffixSpec
  gen: 'prefix' | 'suffix'
  source: 'normal' | 'desecrated'
  forceMinItemLevel?: number
}

export interface PoolHit {
  totalWeight: number
  targetWeight: number
  chance: number
  matchingMods: SolMod[]
  blockedReasons: string[]
}
```

过滤规则：

- `mod.ilvl <= itemLevel`。
- 前后缀侧有空位。
- family 未被当前状态占用。
- tier 按 `TargetTierConstraint` 计算。
- 当前 `craft.json` 没有完整 exclusion group，因此第一版只用 family 去重，并在结果里标记近似。

## 动作传播器

统一接口：

```ts
export interface CraftActionEdge {
  actionId: string
  currencies: string[]
  chance: number
  next: CraftItemState
  targetIds: string[]
  explanation: string
  formula: string
  warnings: string[]
}

export interface CraftActionPropagator {
  id: string
  label: string
  canApply(state: CraftItemState, ctx: CraftSearchContext): { ok: boolean; reason?: string }
  propagate(state: CraftItemState, ctx: CraftSearchContext): CraftActionEdge[]
}
```

### 加法动作

Transmutation、Augmentation、Regal、Exalted 共用加法池逻辑：

- 只生成命中 missing target 的边。
- 如果已有同 family 但 tier 不满足，不生成加同 family 的边，必须先清理。
- 概率 = 目标 tier 权重 / 当前可用池总权重。
- Dextral/Sinistral Exaltation 限制新增侧。

### 删除动作

Annulment：

- 删除池 = 非 fractured 的前后缀。
- 正向边只保留删除 unwanted 的结果。
- 概率 = 可删 unwanted 数 / 删除池大小。
- Dextral/Sinistral Annulment 限制删除侧。

Chaos：

- 删除池同 Annulment，可被 Erasure/Whittling 改写。
- 只保留删除 unwanted 的结果。
- 删除后立即计算新增目标的命中概率。
- 概率 = 删除命中概率 * 新增命中概率。
- Whittling 删除最低 item level 候选，不按 tier 数字判断。

### 精髓动作

普通/高阶精髓：

- 适用：魔法物品。
- 结果：变稀有并添加保证词。
- 概率：保证词命中目标时为 1。

Perfect/Corrupted Essence：

- 适用：稀有物品，crafted 槽空，至少有一个可删除词。
- 删除池排除 fractured。
- 若删除池有 unwanted，生成“删 unwanted + 加目标”的边。
- 若删除池只有目标词或保护词，生成不可达原因或临时 filler 路径。
- Crystallisation Omen 限制删除前/后缀。
- 概率 = 安全删除概率，保证新增为 1。

临时 filler 路径：

- 当前目标侧满且没有安全删除词时，允许先用 Exalted/Omen 添加对侧或指定侧 filler。
- filler 标记为 `temporaryForEssence`。
- 带该标记的状态下一步只允许 Perfect Essence 类动作。

### 亵渎与孔位

Desecration：

- 使用当前 `craft.json.desecrated` 池。
- 可按目标 tier 过滤。
- 概率先按可用亵渎池近似；若数据只能表示三选一，显示近似提示。

Socket/Rune：

- 作为确定性动作，不占前后缀。

## 搜索算法

新增 `src/shared/craft-solver/search.ts`：

```text
frontier = [initialState]
for depth in 0..maxDepth:
  analyze each state
  collect satisfied target states
  stop expanding if corrupted and not complete
  run propagators
  keep edges with lower or justified equal proximity
  merge same state signature
  keep best beamWidth states
rank complete routes
```

默认参数：

- `maxDepth = 8`
- `beamWidth = 80`
- `topN = 3`

路径去重：

- state signature 包含 rarity、prefix/suffix affix identity、tier、source、flags、crafted/desecrated/corrupted。
- 单条路径内不允许重复 state signature。

排序：

1. 目标全部满足优先。
2. 成功率高优先。
3. 估算通货成本低优先。
4. 步数少优先。
5. warnings 少优先。
6. 数据近似少优先。

## 页面设计

### 左侧：起始物品

- 基底、物等、稀有度、腐化。
- 前缀/后缀槽位列表。
- 每槽支持选择词缀 family/stat 和 T 级。
- 可添加 unknown 槽位。
- 可标记 fractured/crafted/desecrated。
- 粘贴导入后显示识别置信度，未识别词条落为 unknown，允许手动补全。

### 中间：目标物品

- 目标前缀/后缀列表。
- 从词缀库选择目标。
- 每个目标有 tier 控件：
  - 任意。
  - Tn 或更好。
  - 精确 Tn。
- 显示当前目标是否已满足、缺失或被低 T 堵住。

### 右侧：模拟与推荐

- 顶部显示总体结果：可达、不可达、近似、成功率。
- Top 3 路径卡片。
- 当前路径步骤列表。
- 每一步显示：
  - 通货与 Omen。
  - 操作前状态摘要。
  - 命中目标。
  - 概率公式。
  - 失败后建议。
- 不可达原因单独展示，不混在说明文字里。

### 底部：动作历史

- 手动应用一个通货动作。
- 撤销/重做。
- 消耗统计。
- 状态对比。

## 迁移策略

第一步新增新模型与新函数，不立即删除旧接口：

```ts
export function solveCraftRoutes(input: CraftRouteInput, options?: CraftRouteOptions): CraftRouteResult
```

旧 `solvePaths()` 暂时保留，并通过适配器把旧输入转成新输入：

- 旧目标没有 tier 时转成 `tier.mode = 'any'`。
- 旧 `used.prefix/suffix` 转成 unknown affix。
- 旧 UI 可以逐步迁移，避免一次性破坏测试。

第二步重构 `CraftSimView`：

- 页面状态改为 `CraftItemState + TargetAffixSpec[]`。
- 删除只按 family 勾选的目标交互。
- 增加目标 T 级选择。
- 增加已有词缀编辑。

第三步收缩旧逻辑：

- 旧 `solve()` 和 `solvePaths()` 只作为兼容层。
- 新测试覆盖后，再移除重复分支。

## 测试计划

### tier 目标

- `any` 命中所有 tier。
- `minimum T2` 只累计 T1/T2 权重。
- `exact T2` 只累计 T2 权重。
- 已有同 family T4，目标 minimum T2 时判定为 unwanted。
- 已有同 family T1，目标 exact T2 时判定为 unwanted。

### 状态分析

- unknown 只占槽不占 family。
- fractured 不进入删除池。
- crafted 槽被占用时第二个精髓不可用。
- corrupted 未达成目标时不继续扩展。
- 满前缀时前缀目标不可通过普通加法加入。

### 动作传播

- Exalted 按权重池生成目标边。
- Annul 删除 unwanted 的概率正确。
- Chaos 删除 unwanted 后新增目标的乘法概率正确。
- Perfect Essence 删除目标时给风险或不可达。
- Perfect Essence 可通过 filler 进入下一步。
- Crystallisation Omen 正确限制删除侧。
- Whittling 按最低 item level 删除。

### 搜索

- 单目标 T1 能找到路径。
- 双目标 T 级组合能输出多路径。
- 已有坏词时优先输出清理路径。
- 不可达目标输出原因。
- 不出现重复状态循环。

### UI

- 用户能添加起始词缀并设置 T 级。
- 用户能添加目标并设置 tier 模式。
- 目标被低 T 堵住时页面显示清理需求。
- 路径 Top 3 可切换。
- 每步概率公式可见。

## 数据边界

当前 `craft.json` 支持：

- normal prefix/suffix：family、name、tier、ilvl、weight、text、statId。
- desecrated prefix/suffix：同上。
- essence：essence 名称、方向、statId、是否 Perfect、是否 remove。
- socketable：socket 来源。

当前 `craft.json` 不支持或不完整：

- 官方完整 exclusion group。
- Omen 的完整结构化规则。
- 精髓保证词对应的完整 tier/ilvl/weight 元数据。
- 亵渎揭示、Boss Omen、Abyssal Echoes 的完整状态。

设计要求：缺数据时必须显示“近似”或“暂不支持”，不能静默给出精确结论。

## 实施顺序

1. 新增 tier constraint、affix instance、item state、target spec 类型。
2. 实现目标分析和 state signature。
3. 实现统一词缀池与 tier 权重计算。
4. 实现 Transmute/Augment/Regal/Exalt propagator。
5. 实现 Annul/Chaos propagator。
6. 实现 Essence/Perfect Essence/Crystallisation/filler propagator。
7. 实现 Desecration/Socket propagator。
8. 实现 beam search 与路径排序。
9. 重构 `CraftSimView` 页面状态与交互。
10. 补齐测试、交付记录、打包。

## 自检

- 没有继续沿用“只勾 family”的错误核心。
- 指定 T 级是模型一等能力，不是 UI 附加字段。
- 已有低 T 词缀会被判为 unwanted。
- Chaos、Annul、Perfect Essence 均按删除池和目标池计算。
- 明确当前数据缺口，没有把近似概率包装成精确概率。
- 实现完成后需要补 `/doc/feat/feat_20260628_craft_sim_rebuild.md`。
