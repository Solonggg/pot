# 做装规则层架构

> 状态：现行。作者：wangjie。2026-09-22 起做装页不再自动求解方案，MDP 求解器已删除；本文描述保留下来的规则层。

## 现状

做装页（`CraftSimView`）只做三件事：选基底与物等、点选目标词缀（含 T 阶与底材自带词缀）、检查目标组合是否可做。页面不再计算方案和花费。

MDP 求解器（全枚举状态图 + 策略求解）因资源占用被放弃：满 6 条 T1 目标有约 3.3 万个状态、630 万条转移，单次求解约 400–470MB 内存，真实物价下约 27 秒整核 CPU，多个会话同时跑测试时导致电脑卡死。求解器、后台计算线程、方案卡片、过程详解及对应测试已全部删除。

## 产品约束

任何做装自动方案都必须同时满足：

- 本地内存增量不超过 100MB，单个 CPU 核心占用不超过 10%。
- 支持满 6 条词缀的目标组合。
- 方案要从全部可行路径中推理并计算消耗与稳定性，不能只套用固定的几条路线。

## 模块边界

```text
desktop/src/shared/craft-solver/
├── types.ts / state.ts / pool.ts     领域输入、目标分析和词缀池
├── feasibility.ts                     目标组合可行性检查（页面在用）
├── catalog.ts / omens.ts             通货变体参数与定向预兆常量
├── search.ts / guaranteed.ts / markov.ts / propagators.ts   早期路线搜索与保底建议（页面未使用）
└── mdp/                               通货单步规则（目录名沿用）
    ├── state.ts                       抽象状态与签名
    ├── actions.ts                     某状态下的合法动作枚举
    ├── behaviors/                     按通货纵切的单步行为
    ├── transition.ts / macro.ts       随机转移与确定性宏边分发
    ├── step.ts                        单步状态转移入口
    └── cost.ts                        动作的通货组合（通货 × 期望数量）
```

`desktop/src/shared/craft-solver/index.ts` 是公共 API 出口。

## 通货单步规则

动作由 `behaviors/registry.ts` 中的固定注册顺序枚举，共 14 类：蜕变、增幅、富豪、点金、普通精髓、崇高、混沌、无效、完美精髓、亵渎、分裂、镶嵌、瑟尔莱、阿斯特丽。每个通货实现同一接口：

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
- `transitions` 返回用一次该通货后的完整概率分布；确定性复杂过程折成宏边。
- `costItems` 只表达通货数量，不读取价格。
- `effect` 描述稀有度、增删词缀方向、数量、池过滤器和占用槽位。

新增或修改通货行为时，语义集中在对应 behavior 文件；`actions.ts`、`transition.ts`、`macro.ts`、`cost.ts` 保持分发薄层。

## 数据来源

通货机制参数不入库：行为规则在 `mdp/behaviors/*.ts`，崇高/混沌变体、遗骨变体与部位映射在 `catalog.ts`，预兆名与方向在 `omens.ts`，均为代码常量并注明出处。词缀与权重来自 `modifier`、`modifier_weight`、`modifier_exclusion` 和 `modifier_tag`。poe2db 对部分类目（珠宝、圣物、石板、药剂、地图石及未上线武器）只给 0/1 占位权重，页面按等权处理并不显示权重数字。

## 不变式

- 行为注册顺序不能随意调整。
- 每个转移分布的概率和为 1，目标已全部命中的状态不再产生动作。
- `StructuredEffect` 必须与实际转移一致。
- 规则层无 I/O，可由测试直接输入固定数据。

## 验证

```bash
cd desktop
npm run typecheck
npm test -- test/shared/craft-solver
```

重点测试：`mdp/behaviors/effect-consistency.test.ts`（效果与转移一致）、`mdp/actions.test.ts`、`transition.test.ts`、`macro.test.ts`、`omens.test.ts`、`cost.test.ts`（动作、概率与通货组合）、`mdp/real-item-cases/`（按类目的真实满词缀状态分析）、`craft-feasibility.test.ts`（可行性检查）。

## 历史设计

- [2026-07-01 全枚举状态图方案](../archive/designs/20260701-crafting-solver-mdp.md)：MDP 状态抽象的形成过程。
- 放弃 MDP 的经过与实测数据见 `.vibeflow/specs/2026-09-22-做装方案非AI修复/decisions.md`（D7）。

## 参考

- `desktop/src/shared/craft-solver/index.ts`
- `desktop/src/shared/craft-solver/mdp/behaviors/types.ts`
- `desktop/src/shared/craft-solver/mdp/behaviors/registry.ts`
- `desktop/src/shared/craft-solver/catalog.ts`
- `desktop/src/shared/craft-solver/omens.ts`
- `desktop/test/shared/craft-solver/`
