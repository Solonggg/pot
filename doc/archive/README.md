# 历史归档

这里保存已被当前实现替代、但仍有设计决策追溯价值的文档。归档内容不是实现入口，引用前先阅读对应现行架构文档。

## 旧系统设计

| 文档 | 被什么替代 |
|---|---|
| [2026-07-01 全枚举状态图 MDP 方案](designs/20260701-crafting-solver-mdp.md) | [当前做装求解器架构](../architecture/crafting-solver.md)与现行测试；旧文中的价值迭代等描述已过时 |
| [2026-07-04 游戏数据 SQLite v1](designs/20260704-game-data-sqlite-v1.md) | [当前数据库设计](../architecture/database/design.md)与 Schema v4 |
| [2026-07-14 物品中心重设计定稿与修正](designs/20260714-game-db-redesign.md) | [当前数据库设计](../architecture/database/design.md)；原文保留方案演进和落地依据 |

## 旧需求草稿

| 文档 | 状态 |
|---|---|
| [2026-06-30 做装候选案例](requirements/20260630-crafting-candidate-cases.md) | 早期评审草稿；当前行为由真实物品测试覆盖 |
