# 做装 MDP 求解器原型（Ring）

把做装建模成马尔可夫决策过程，用改进策略迭代求「到目标的最小期望通货成本 + 每个状态的最优动作」。

## 跑法

```bash
cd scratchpad/craft-mdp-prototype
node run2.mjs      # 13 组用例的复杂度实测表
node verify.mjs    # 蒙特卡洛验证（2 万次模拟 vs 价值迭代期望）
node policy2.mjs   # 打印最优做装步骤与开局对比
```

`ring_pool.json` 由 `resources/game.db` 导出：

```sql
select family,tier,weight,ilvl,text_en from modifier
where pool='normal' and stat_scope='explicit' and ifnull(weight,0)>0 and class_code='Ring';
```

## 建模范围

已建模：蜕变、增幅、点金、富豪（3 变体 × 3 预兆）、崇高（3 变体 × 3 预兆）、
混沌（3 变体 × 3 预兆）、无效（× 3 预兆）、精髓（8 种 Ring 可用）、弃材重开，共 45 个动作。

未建模（会让骨架状态从 34 涨到 130）：亵渎/遗骨、分裂石、腐化、催化剂。

## 已知近似

- 无效石降到 3 词缀以下时不掉回蓝装（简化为保持稀有）
- 精髓词缀受保护不可移除，但状态未记录「受保护的是哪一条」，按「优先保护一条已达标目标」近似
- 通货价格是估值，见 `solver.mjs` 顶部 `PRICE`，需接真实市场数据
