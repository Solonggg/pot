# POE2 做装参考仓库设计与算法分析

## 用途

本文提炼 `frankthetank001/POE2-PathOfCrafting` 与 `WladHD/pyoe2-craftpath` 两个仓库的核心建模、设计取舍和算法逻辑，供 Pot 后续做装模拟、路径求解、保底方案和数据建模参考。

分析基于以下源码快照：

- `frankthetank001/POE2-PathOfCrafting`：`7dd9053098db3fe9dd3228eb65dd28b0a9119292`
- `WladHD/pyoe2-craftpath`：`2afee3d377ca8ff2a81810f94f275bd0a7240144`

## 总体定位

两个项目解决的是相邻但不同的问题。

| 项目 | 核心定位 | 建模重心 | 主要价值 | 主要代价 |
|---|---|---|---|---|
| `POE2-PathOfCrafting` | 交互式做装模拟器 | 当前物品状态 + 单次通货作用结果 | 贴近玩家点击、可视化、导入导出、市场估价 | 不负责完整最优路径搜索 |
| `pyoe2-craftpath` | 做装路径搜索库 / CLI | 起点到目标的状态图 + 概率边 + 统计排序 | 可计算最佳路线、概率、成本和效率 | 需要剪枝，可能漏掉非 happy-path 路线 |

简化理解：前者像“做装沙盒”，后者像“做装路径搜索引擎”。

## POE2-PathOfCrafting

### 核心架构

`POE2-PathOfCrafting` 是一个前后端应用。后端使用 FastAPI，前端使用 React。仓库自己的架构文档把数据源、后端 crafting service、市场 service 和前端 UI 明确分层：

```text
数据源
  -> source_data / PoB data / weights / currency configs / omens
  -> services/crafting
       pob_data_loader
       modifier_pool
       mechanics
       simulator
       unified_factory
       exclusion_service
  -> api/v1/crafting
  -> React crafting UI
```

这个结构说明它的第一目标不是离线批量求解，而是让用户在界面里创建或导入物品，选择通货，得到一次模拟结果。

### 物品与词缀模型

核心模型是 `CraftableItem` 和 `ItemModifier`。

`CraftableItem` 直接承载 UI 和 API 需要展示的完整状态：基底名、基底类别、装备槽、稀有度、物品等级、品质、隐式词缀、前缀、后缀、未揭示词缀、孔内符文、腐化状态、基础属性、计算后属性、催化剂类型和催化剂品质。

`ItemModifier` 同时承担三类信息：

- 展示信息：`name`、`stat_text`、`stat_ranges`、`current_values`
- 规则信息：`mod_type`、`tier`、`required_ilvl`、`weight`、`mod_group`、`tags`
- 特殊状态：`is_essence_only`、`is_desecrated`、`is_fractured`、`is_crafted`、`trade_hash`

这是一种面向产品界面的富对象模型。它便于前端直接展示 PoE2 风格 tooltip，也便于后端返回完整的新物品状态；但它不天然适合作为大规模状态图节点，因为对象字段多、展示语义和求解语义混在一起。

### 通货机制建模

做装动作通过 `CraftingMechanic` 抽象：

```python
class CraftingMechanic(ABC):
    @abstractmethod
    def can_apply(self, item: CraftableItem) -> Tuple[bool, Optional[str]]:
        pass

    @abstractmethod
    def apply(
        self, item: CraftableItem, modifier_pool: ModifierPool
    ) -> Tuple[bool, str, CraftableItem]:
        pass
```

每个通货或机制实现两个动作：

- `can_apply`：判断当前物品是否允许使用该通货
- `apply`：执行一次真实风格的随机模拟，返回新物品

例如蜕变石会校验普通物品，升级为魔法物品，然后按配置决定添加 1-2 条词缀；增幅石会在魔法物品缺失的一侧补一条；富豪石会把魔法物品升级为稀有并补一条词缀。这些机制都调用 `ModifierPool.roll_random_modifier()` 获取随机词缀。

### 词缀池与冲突过滤

`ModifierPool` 是后端规则核心之一。它从全量词缀中拆出 prefix/suffix 池，并在 roll 前做过滤：

- 物品等级：`required_ilvl <= item_level`
- 最低词缀等级：例如高阶 / 完美通货的 `min_mod_level`
- 已有 mod group：同组互斥
- exclusion group：更复杂的冲突组
- tag 和 pattern 排除
- desecrated-only / essence-only 词缀过滤
- 物品类别适配

过滤后 `_weighted_random_choice()` 按权重随机抽取。这个模型贴近“玩家点一次通货看到一个结果”的交互体验。

### 配置与算法分离

`UnifiedCraftingFactory` 把“稳定算法”和“动态内容”拆开：

- 通货、精髓、亡骨、预兆等配置从 `source_data` 读取
- 标准 currency 按 `mechanic_class` 找到对应 Python 类
- essence、alloy、desecration 做特殊装配
- omen 通过 wrapper 包裹已有 mechanic，改写通货效果

这个设计的好处是新增内容时可以优先改配置；只有出现新机制语义时才写新 mechanic。对 Pot 来说，这对应“catalog 数据化 + propagator 规则化”的方向。

### 算法逻辑

`CraftingSimulator.simulate_currency()` 是主入口：

```text
输入 item + currency_name
  -> factory 创建 currency mechanic
  -> can_apply 校验
  -> mechanic.apply(item, modifier_pool)
  -> 成功后重算物品属性
  -> 返回 CraftingSimulationResult
```

`simulate_currency_with_omens()` 只是多了一步：factory 创建 currency 时附带 `omen_names`，最终仍然是一次单步模拟。

因此它不是“路径搜索算法”，而是“状态转移执行器”。路径、历史、重试更偏 UI 工作流：用户可以一步一步试，而不是系统枚举所有可达路径。

### 设计边界

仓库里存在 `CraftingPlan`、`CraftingStep`、`success_probability` 等结构，但从核心调用链看，当前主要能力仍是单步模拟。`calculate_success_probability()` 也只是用目标 mod group 数量除以全量 modifier 数量的粗估，不是基于当前物品、过滤池和多步路径的严格概率。

所以不要把它当作“最优做装路径求解器”参考。它更适合作为以下能力的参考：

- 物品 UI schema
- 通货单步规则
- 配置驱动 mechanic factory
- mod pool 过滤条件
- exclusion group / pattern 冲突处理
- 导入、展示、市场估价工作流

## pyoe2-craftpath

### 核心架构

`pyoe2-craftpath` 的目标更窄：输入起始物品和目标物品，计算最可能、最高效、最便宜的 craft path。README 明确说明它会模拟所有“sensible”通货序列，并收集通向目标的最佳路线。

它把系统拆成两段：

- `MatrixBuilder`：构建物品状态矩阵，枚举“合理”的下一状态
- `StatisticAnalyzer`：在矩阵上遍历路径，按概率、成本或效率排序

这个拆法很关键：路径生成和路径评价分离，后续可以换 builder 或 analyzer。

### 状态模型

`ItemSnapshot` 是图节点，字段很克制：

- `item_level`
- `rarity`
- `base_id`
- `affixes`
- `corrupted`
- `allowed_sockets`
- `sockets`

它还自定义 `Hash`，对 affix set 和 socket set 做无序 hash。这样同一组词缀不受集合顺序影响，可以稳定作为 matrix key。

`Item` 在 `ItemSnapshot` 外包装一层 `ItemSnapshotHelper`，把频繁使用的派生信息预先算好：

- `target_proximity`：当前状态到目标状态的距离
- `prefix_count` / `suffix_count`
- `blocked_modgroups`
- `homogenized_mods`
- `unwanted_affixes`
- 是否已有 desecrated 状态
- 目标中是否存在 desecrated / essence 词缀

这个设计比 `POE2-PathOfCrafting` 更适合搜索：snapshot 保持小而可哈希，helper 专门服务 propagator 剪枝和概率计算。

### 状态图模型

核心图结构定义在 `calculator.rs`：

- `PropagationTarget`：一条转移边，包含 `next: ItemSnapshot`、`chance: Fraction`、`meta`
- `ItemMatrixNode`：一个节点，包含当前 `Item` 和从该节点出发的所有 `propagate`
- `ItemMatrix`：`HashMap<u64, ItemMatrixNode>`
- `ItemRouteNode`：路径上的一步，记录目标节点、该步概率、使用的 `CraftCurrencyList`
- `ItemRoute`：完整路径，包含步骤、统计权重、总概率

`CraftCurrencyList` 用 set 表示一次 craft 动作可能包含多个物品，例如“崇高石 + 右旋预兆”。这比字符串列表更接近领域模型，因为通货和预兆是同一步动作的组合。

### Happy Path 矩阵构建

当前主要 `MatrixBuilder` 是 `HappyPathMatrixBuilderImpl`。它的描述已经点明核心剪枝：只构造从起点出发、会让 `target_proximity` 接近目标的状态。

执行流程：

```text
todo_items = { starting_item }
matrix = {}

while todo_items 非空:
  对每个待处理 snapshot:
    Item::build_with(snapshot, target) 计算 helper
    如果未到目标且未腐化:
      遍历所有 propagator
      propagator.is_applicable(item)
      propagator.propagate_step(item, target)
      收集 currency -> next states
      删除同一 next + chance 下更贵的 currency 组合
    写入 matrix
    把所有 next states 加入 todo
  删除 matrix 中已经处理过的 todo
```

这个过程本质上是从起点构造有向概率图。每条边携带某个 currency 组合及其命中概率。

### Propagator 设计

`MatrixPropagator` 是每类通货的状态传播器：

```rust
pub trait MatrixPropagator {
    fn propagate_step(
        &self,
        item_instance: &Item,
        target_item: &ItemSnapshot,
        provider: &ItemInfoProvider,
    ) -> Result<THashMap<CraftCurrencyList, Vec<PropagationTarget>>>;

    fn is_applicable(&self, item: &Item, provider: &ItemInfoProvider) -> bool;
}
```

它和 `POE2-PathOfCrafting` 的 `CraftingMechanic.apply()` 最大差别是：propagator 不随机 roll 一个结果，而是枚举“有意义的结果集合 + 每个结果概率”。

以 `ExaltedOrbPropagator` 为例，它会：

- 遍历普通 / 高阶 / 完美崇高石
- 遍历左右旋预兆选项
- 按物品等级、base 可用 mod、词缀类型、prefix/suffix 空位、已有词缀、blocked mod group 过滤池
- 计算可用池总权重 `max_weight`
- 只保留目标词缀，或特殊情况下保留临时 unwanted 词缀
- 对每个下一状态计算 `affix_chance / max_weight`

以 `OrbOfAnnulmentPropagator` 为例，它只删除 `unwanted_affixes`，并按可删除词缀数量计算命中概率。也就是说，减法通货只保留“删掉坏词”的分支，不保留删掉好词导致路线失败的分支。

这就是 Happy Path 的具体实现：不是模拟完整随机空间，而是只保留对目标有贡献的随机结果，并把失败概率折算进边概率。

### 路径统计器

矩阵建好后，`StatisticAnalyzerPaths` / `StatisticAnalyzerCurrencyGroups` 负责排序：

- 按完整 unique route 排序
- 按 currency sequence group 排序
- 可定义 higher-is-better 或 lower-is-better
- 可按概率、成本、效率等统计指标分析

`calculate_crafting_paths()` 的遍历逻辑：

```text
stack 从起点开始
heap 保留 Top-N 最优路线

while stack 非空:
  pop 当前 path 和 node
  如果 node.target_proximity == 0:
    计算路线权重
    放入 heap，超过 Top-N 时淘汰最差
    continue

  遍历 node 的所有出边:
    找到 next node
    如果 path 中已出现该 item，跳过 cycle
    如果当前累计权重已不可能优于 heap 最差，剪枝
    push 新 path
```

这是一种 DFS + top-N heap + cycle filter + RAM guard 的组合。它不是一次性存下所有路径再排序，而是边遍历边保留候选，避免深路径时内存爆炸。

### 数据 Provider

`ItemInfoProvider` 把 CraftOfExile / poe.ninja 等外部数据适配成求解器可用的缓存：

- `cache_affix_def`
- `cache_item_affix_table`
- `cache_affix_essence_table`
- `cache_essence_def`
- `cache_base_group_table`
- `base_group_definition`

propagator 不直接关心 JSON 来源，只调用 provider lookup。这个边界很适合 Pot 借鉴：求解器只依赖规范化后的 provider，不依赖抓取格式。

### 设计边界

`pyoe2-craftpath` 的高性能来自主动放弃完整随机空间。README 和实现都体现了这个取舍：

- 加法通货只考虑目标词缀或特殊临时词缀
- 减法通货只考虑删除 unwanted 词缀
- route 中同一 item state 不重复，避免循环
- 同一 next + chance 下删除更贵的 currency 组合
- Perfect Essence 这类必须“先走一步不直接变好”的场景需要特判
- desecration 权重未知时按等权处理

因此它的路线不是数学意义上的“全随机空间全覆盖”，而是“玩家理性做装下的合理路线搜索”。这和 Pot 的目标高度接近，但要在 UI 上明确“求解器搜索的是合理路线，不代表穷尽所有可能烂路线”。

## 两种设计的关键差异

### 状态表示

`POE2-PathOfCrafting` 使用富对象状态，适合 UI 和 REST API：

```text
CraftableItem
  base_name / base_category / slot / rarity / item_level
  implicit_mods / prefix_mods / suffix_mods
  unrevealed_mods / socketed_runes
  base_stats / calculated_stats
  catalyst info
```

`pyoe2-craftpath` 使用小型可哈希 snapshot，适合搜索：

```text
ItemSnapshot
  item_level / rarity / base_id
  affixes / sockets
  corrupted / allowed_sockets

ItemSnapshotHelper
  target_proximity / unwanted_affixes / blocked_modgroups
  prefix_count / suffix_count
```

Pot 如果同时要 UI 和求解器，建议保留两层模型：UI item 可以富，solver state 必须小、稳定、可哈希。

### 通货抽象

`POE2-PathOfCrafting` 的通货是执行器：

```text
can_apply(item) -> apply(item, pool) -> 一个随机结果
```

`pyoe2-craftpath` 的通货是传播器：

```text
is_applicable(item) -> propagate_step(item, target) -> 多个 next state + 概率
```

Pot 的“模拟器”可以用执行器；“推荐路径 / 保底方案”必须用传播器。混用会导致概率和路径难以解释。

### 概率处理

`POE2-PathOfCrafting` 在单次 roll 时使用权重随机抽样，结果是一个具体物品。

`pyoe2-craftpath` 在构图时计算命中目标的分数概率，把失败空间隐含在 `chance` 分母里，但不生成失败状态。

Pot 做推荐时应采用第二种：输出“这一步用什么、命中目标概率是多少、失败后是否重来或替换循环”。如果要做交互模拟，则采用第一种。

### 路径搜索

`POE2-PathOfCrafting` 没有把路径搜索作为核心能力。

`pyoe2-craftpath` 明确分成两步：

```text
MatrixBuilder 生成状态图
StatisticAnalyzer 在图上找 Top-N 路径
```

Pot 的 `solveCraftRoutes` 更应对齐这个结构，而不是把所有通货分支和排序逻辑堆在一个函数里。

## 对 Pot 的直接启发

### 分离 UI 模型和求解状态

UI 层需要展示词缀文本、T 阶、图标、价格、已选状态、警告；求解层只需要：

- base id / class
- item level
- rarity
- affix set
- prefix/suffix count
- blocked groups
- target proximity
- sockets / corrupted 等必要状态

建议求解器内部始终用小状态，进入 UI 前再映射成展示对象。

### 建立统一 Provider

两个项目都说明数据接入很容易污染算法。Pot 应把以下数据规范化成 provider：

- 基底可 roll 词缀表
- 词缀定义
- tier / ilvl / weight
- essence 到 affix 的映射
- currency / omen / desecration / catalyst catalog
- exclusion group
- market price

propagator 只查 provider，不直接读 `craft.json` 或 UI modifier。

### 通货分成两套接口

建议保留两类接口：

```ts
interface CraftExecutor {
  canApply(item): CheckResult
  applyOnce(item, rng): CraftResult
}

interface CraftPropagator {
  isApplicable(state, target, provider): boolean
  propagate(state, target, provider): PropagationEdge[]
}
```

前者服务“模拟做装”，后者服务“推荐路径”。通货规则可以共享 catalog，但不要强行共用同一个执行函数。

### Happy Path 要显式建模

Pot 推荐路线时不应该枚举所有失败状态，否则状态会爆炸。更合理的做法是：

- 加法：只生成命中目标词缀的边
- 减法：只生成删除 unwanted 或安全腾位的边
- 替换循环：生成“最终命中目标”的压缩边，并在说明中写清期望次数
- 特殊绕路：Perfect Essence 垫词、亵渎垫词、分裂锁定等单独实现

这和 `pyoe2-craftpath` 的 Happy Path 一致，也符合玩家实际做装思路。

### 统计器独立于路径生成

同一张状态图可以按不同目标排序：

- 成功率最高
- 期望成本最低
- 最少步骤
- 最稳保底
- 高价值底材风险最小

所以 Pot 不应把“路径生成”和“按省钱排序”绑死。推荐实现是 `buildMatrix()` + 多个 analyzer。

### 保底方案不要只依赖路径搜索

`pyoe2-craftpath` 适合找合理路径，但 Pot 的“给足通货必成 / 最稳方案”更像策略规划器。建议保留单独的 guaranteed planner：

- 给目标分配确定性锚点：精髓、完美精髓、亵渎、分裂、符文、购买已有词缀底材
- 剩余目标用定向预兆循环
- 按失败代价排序
- 输出期望次数和通货预算

路径搜索输出“省钱备选”，保底规划输出“高价值底材优先方案”。两者互补。

## 边界与风险

### 权重数据风险

两个项目都依赖社区整理或外部来源的权重。PoE2 部分权重并非官方公开完整数据，尤其 desecration 权重存在未知或近似。Pot UI 需要区分：

- 使用真实权重
- 使用社区近似权重
- 使用等权或占位回退

不要把近似概率展示成绝对精确值。

### 版本变动风险

通货、预兆、精髓和亡骨机制会随 PoE2 版本变化。硬编码 propagator 容易过期。更稳的方向是：

- catalog 描述通货元信息
- propagator 描述机制类别
- 数据版本记录来源和构建时间
- 版本更新后用测试样例验证关键机制

### 状态爆炸风险

完整搜索所有失败状态不可行。必须接受剪枝，并把剪枝原则写进产品说明：

- 搜索合理做装路线
- 不枚举明显失败后弃材的分支
- 对重复直到成功的步骤用期望次数表达

### 特殊机制风险

Perfect Essence、Desecration、Fracturing、Vaal、Omen 组合都有特殊边界。不能只靠通用“加一条 / 删一条”抽象。应按机制建立测试样例，逐个保护。

## 参考

- [POE2-PathOfCrafting 架构文档](https://github.com/frankthetank001/POE2-PathOfCrafting/blob/7dd9053098db3fe9dd3228eb65dd28b0a9119292/docs/ARCHITECTURE.md)
- [POE2-PathOfCrafting crafting schema](https://github.com/frankthetank001/POE2-PathOfCrafting/blob/7dd9053098db3fe9dd3228eb65dd28b0a9119292/backend/app/schemas/crafting.py)
- [POE2-PathOfCrafting mechanics](https://github.com/frankthetank001/POE2-PathOfCrafting/blob/7dd9053098db3fe9dd3228eb65dd28b0a9119292/backend/app/services/crafting/mechanics.py)
- [POE2-PathOfCrafting modifier pool](https://github.com/frankthetank001/POE2-PathOfCrafting/blob/7dd9053098db3fe9dd3228eb65dd28b0a9119292/backend/app/services/crafting/modifier_pool.py)
- [POE2-PathOfCrafting simulator](https://github.com/frankthetank001/POE2-PathOfCrafting/blob/7dd9053098db3fe9dd3228eb65dd28b0a9119292/backend/app/services/crafting/simulator.py)
- [POE2-PathOfCrafting unified factory](https://github.com/frankthetank001/POE2-PathOfCrafting/blob/7dd9053098db3fe9dd3228eb65dd28b0a9119292/backend/app/services/crafting/unified_factory.py)
- [pyoe2-craftpath README](https://github.com/WladHD/pyoe2-craftpath/blob/2afee3d377ca8ff2a81810f94f275bd0a7240144/README.md)
- [pyoe2-craftpath item model](https://github.com/WladHD/pyoe2-craftpath/blob/2afee3d377ca8ff2a81810f94f275bd0a7240144/src/api/item.rs)
- [pyoe2-craftpath calculator API](https://github.com/WladHD/pyoe2-craftpath/blob/2afee3d377ca8ff2a81810f94f275bd0a7240144/src/api/calculator.rs)
- [pyoe2-craftpath matrix propagator trait](https://github.com/WladHD/pyoe2-craftpath/blob/2afee3d377ca8ff2a81810f94f275bd0a7240144/src/api/matrix_propagator.rs)
- [pyoe2-craftpath Happy Path matrix builder](https://github.com/WladHD/pyoe2-craftpath/blob/2afee3d377ca8ff2a81810f94f275bd0a7240144/src/calc/matrix/happy_path_impl/happy_path_matrix_builder_impl.rs)
- [pyoe2-craftpath Exalted Orb propagator](https://github.com/WladHD/pyoe2-craftpath/blob/2afee3d377ca8ff2a81810f94f275bd0a7240144/src/calc/matrix/happy_path_impl/propagators/exalted_orb.rs)
- [pyoe2-craftpath Annulment propagator](https://github.com/WladHD/pyoe2-craftpath/blob/2afee3d377ca8ff2a81810f94f275bd0a7240144/src/calc/matrix/happy_path_impl/propagators/orb_of_annulment.rs)
- [pyoe2-craftpath unique path collector](https://github.com/WladHD/pyoe2-craftpath/blob/2afee3d377ca8ff2a81810f94f275bd0a7240144/src/calc/statistics/analyzers/collectors/utils/statistic_analyzer_unique_collector.rs)
