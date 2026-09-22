# 做装求解器架构

> 状态：现行。作者：wangjie。当前产品路径使用 MDP 求解器并在 Web Worker 中执行。

## 用途

做装求解器把物品当前状态、目标词缀、可用词缀池和通货机制建模为有限状态决策问题，输出不同首动作下的候选方案及期望成本。

## 模块边界

```text
desktop/src/shared/craft-solver/
├── types.ts / state.ts / pool.ts     领域输入、目标分析和词缀池
├── catalog.ts / omens.ts             通货变体参数与定向预兆常量
├── search.ts                          旧候选路线搜索公共入口
├── guaranteed.ts                      确定性/保底建议公共入口
└── mdp/
    ├── state.ts                       抽象状态与签名
    ├── actions.ts                     动作枚举薄入口
    ├── behaviors/                     按通货纵切的行为模块
    ├── transition.ts / macro.ts       随机转移与确定性宏边薄入口
    ├── cost.ts                        通货成本项
    ├── step.ts                        单步状态转移
    ├── solve.ts                       状态图构建与策略求解
    ├── plan.ts                        策略转用户可读方案
    └── explain.ts                     过程详解:期望到访 μ + 阶段聚合
```

`desktop/src/shared/craft-solver/index.ts` 是公共 API 出口。新代码不要跨层读取内部实现，除非对应模块已经明确导出。

## 产品执行链

```mermaid
flowchart LR
  UI["CraftSimView"] --> W["mdp.worker.ts"]
  W --> S["solveMdp"]
  S --> P["extractTopPlans"]
  P --> UI
```

1. `CraftSimView` 组装当前物品、目标、词缀池、价格和禁用项。
2. `mdp.worker.ts` 在独立线程执行求解，避免阻塞渲染；请求只带 state、targets、pools、prices 和 disabled。
3. 有价格时，`mdpCostItems` 把动作拆成“通货 × 期望数量”，求解目标是期望价格；无价格时退回期望操作次数。
4. `solveMdp` 构建可达状态图并求策略。
5. `extractTopPlans` 按不同首动作输出最多三条方案，步骤中携带结构化效果。
6. `extractExplain` 在最优策略诱导子图上解期望到访次数 μ，按（动作种类×定向侧×通货组合）聚合成阶段序列（结果分布、期望轮数与花费、通货账单），呈现全部概率质量而非最幸运主线；恒等式 Σ阶段花费 = V(start) 是自校验。UI 侧由 `CraftExplainRail` 渲染为单轨阶段图。

`extractTopPlans` 与 `extractExplain` 依赖求解过程中的动作引用，因此必须和 `solveMdp` 在同一线程执行，worker 只回传纯数据方案。

## 状态与动作

状态通过 `mdp/state.ts` 抽象并生成稳定签名。抽象只保留影响合法动作、概率和目标判定的信息，避免把具体显示文本放入求解状态。

动作由 `behaviors/registry.ts` 中的固定注册顺序枚举。当前包含 14 类行为：蜕变、增幅、富豪、点金、普通精髓、崇高、混沌、无效、完美精髓、亵渎、分裂、镶嵌、瑟尔莱、阿斯特丽。

每个通货实现同一个接口：

```ts
interface CurrencyBehavior {
  kind: MdpActionKind
  enumerate(state: AbstractState, context: EnumerateCtx): MdpAction[]
  transitions(state: AbstractState, action: MdpAction, context: MdpContext): Transition[]
  costItems(action: MdpAction, context: CostItemsCtx): MdpCostItem[]
  effect(action: MdpAction): StructuredEffect
}
```

- `enumerate` 只生成当前状态下合法的动作变体。
- `transitions` 返回完整概率分布；确定性复杂过程可以折成宏边。
- `costItems` 只表达通货数量，不读取 UI 价格。
- `effect` 描述稀有度、增删词缀方向、数量、池过滤器和占用槽位，供 UI 与一致性测试消费。

新增或修改通货行为时，语义应集中在对应 behavior 文件；`actions.ts`、`transition.ts`、`macro.ts` 和 `cost.ts` 保持分发薄层。

## 数据来源

通货机制参数不入库：行为规则在 `mdp/behaviors/*.ts`，配套的崇高/混沌变体、遗骨变体与部位映射在 `catalog.ts`，预兆名与方向在 `omens.ts`，均为代码常量并注明出处。词缀与权重来自 `modifier`、`modifier_weight`、`modifier_exclusion` 和 `modifier_tag`。

边界：

- 数据管线负责抓取、归一化和持久化事实。
- solver 负责基于输入计算合法动作、转移概率和策略。
- UI 价格只通过 `costOf` 注入，不写回机制数据。
- 含缺价通货的动作不参与求解（`costOf` 返回非有限值的动作不入图），缺价名单经 `missingPrices` 回传，界面逐项列出。

## 不变式

- 行为注册顺序不能随意调整；并列价值时顺序会影响稳定排序和策略粘性。
- 每个转移分布的概率和必须满足数值约束，目标状态不得继续产生无意义动作。
- `StructuredEffect` 必须与实际转移一致，不能只作为显示文案。
- MDP 求解核心保持无 I/O，可由测试直接输入固定数据。
- 性能优化不能通过未声明的有损剪枝改变最优解语义。
- 修改成本模型时必须使用真实价格量级验证，单位成本测试不能证明真实价格下的收敛性能。

## 验证

```bash
cd desktop
npm run typecheck
npm test -- test/shared/craft-solver
```

重点测试：

- `mdp/behaviors/effect-consistency.test.ts`：结构化效果与转移一致。
- `mdp/actions.test.ts`、`transition.test.ts`、`macro.test.ts`：动作和概率模型。
- `mdp/solve.test.ts`、`plan.test.ts`：策略求解和方案输出。
- `mdp/real-item-cases/`：按物品类别拆分的真实满词缀状态。
- `mdp/warstaff-real.test.ts`：高强度真实价格基线。
- `mdp/worker-unit-cost.test.ts`：无价格时的单位成本契约。

## 历史设计

[2026-07-01 全枚举状态图方案](../archive/designs/20260701-crafting-solver-mdp.md)记录了状态抽象形成过程，但其中价值迭代、早期动作和实现清单已经被当前策略求解与 behavior 架构替代，只用于追溯。

## 参考

- `desktop/src/shared/craft-solver/index.ts`
- `desktop/src/shared/craft-solver/mdp/`
- `desktop/src/shared/craft-solver/mdp/behaviors/types.ts`
- `desktop/src/shared/craft-solver/mdp/behaviors/registry.ts`
- `desktop/src/renderer/src/workers/mdp.worker.ts`
- `desktop/src/shared/craft-solver/catalog.ts`
- `desktop/src/shared/craft-solver/omens.ts`
- `desktop/test/shared/craft-solver/`
