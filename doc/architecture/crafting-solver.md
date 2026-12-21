# 做装规则层与有界最优规划架构

> 状态：现行。作者：wangjie。在保留规则层零 I/O 契约的基础上，新增赛季通货插件注册表（`plugins/`）、有界成本最优规划器（`planner/`）与交互试做沙盒，全部满足本地内存增量 ≤ 100MB、单次 6 词缀求解毫秒级、实时物价联动与赛季插拔要求。

## 现状

做装工坊（`CraftSimView`，原“模拟做装”升级）提供三大顶层页签（**盈利推荐 / 自定义模拟 / 实操 HUD 与账本**），打通「社区热门选品 → 三起点底材对比与双向查价 → 止损残值与降本防爆规划 → 游戏内键鼠/手柄合规 HUD 实操与实盘账本」全闭环：

1. **选基底与目标词缀**：支持 1–6 条词缀目标（含 T 阶要求与底材自带词缀）、实时可行性检查。
2. **赛季通货插拔（`plugins/`）**：将通货/机制拆为 8 个可独立开关的插件包（`core` 锁定基础、`essences`、`omens`、`abyss`、`fracture`、`sockets`、`expedition`、`delirium`）；后续新赛季新增或下架通货机制只需增删/切换插件包，无需改动求解器内核。
3. **实时物价与可编辑底材价（`planner/prices.ts`）**：接入主进程 `poe.ninja` 缓存物价，支持行内覆写通货单价与白装底材价（离线自动回退内置参考价）。
4. **有界最优路径规划器（`planner/solver.ts`）**：
   - 相比已废弃的全枚举 MDP（3.3 万态 / 630 万边 / 470MB / 27s），新规划器改为**成本引导分层束搜索（`gCost` + 按命中层配额 `perHitCap`，目标态永不截断）** + 零损失支配剪枝 + 稠密 `Float64Array` **直接达标概率更新定理值迭代** $V_{\text{start}} = C_{\text{attempt}} / Q_{\text{start}}$（彻底消除低概率镜像做装下 `1 - pRestart` 浮点抵消）。
   - 严格对齐 PoE2 1.0.0 基底与通货规则（并与 iOS `ios/Sources/Craft/` 双向同步一致）：同 `family` 多 `statId` 精确匹配（`modMatchesTarget`）、复合 `+` 多词缀族拆分互斥（`splitFamilies`）、`baseSideCap()`（珠宝/石板 2P2S、药剂/圣物纯魔法 1P1S）、无孔基底禁用瑟雷/阿斯垂德、不可亵渎基底（药剂/圣物/碑牌/护符）`bonePartFor === null`、高阶/完美蜕变/增幅/富豪石（44/70、35/50）与物等门槛、完美混沌+削切/抹除、完美崇高+同化、完美精华/1.0.0 探险合金左/右旋结晶双向删词保护、深渊前后缀巫妖领主预兆、实库精华精确 T 阶、魔法物品点金重掷保留分裂词与光明之兆洗亵渎。
   - 一次建图同时输出 3 套策略路线：**期望最低成本（optimal）**、**低波动稳健（stable）**、**经济亲民路线（budget）**，附带期望总成本、中位 P50、稳妥 P90、期望重开次数、分步决策树与逐通货期望消耗明细。
   - **实测基准（真实 `game.db` 52 组主流装备攻略与全技巧用例 + 满 6 条 T1 目标、三策略同算）**：p50 耗时 `3.9–334.4 ms`（满 6 词 T1 物理弓 `167.7 ms`），单次峰值堆内存增量 `4.4–39.2 MB`，30 轮连续压测 GC 后净残留 `-0.64 MB`（零泄漏），多场景蒙特卡洛对拍均值误差 `< 5%`。
5. **交互试做沙盒（`planner/sandbox.ts`）**：真实加权随机滚词缀，实时联动规划器策略推荐下一步，支持一键执行推荐步、手动点选任意通货、重开底材、撤销与操作明细回放。
6. **做装工坊盈利雷达与实操引擎（`workshop/` + `main/craft-workshop/`）**：
   - **选品雷达（`workshop/profit-radar.ts`）**：聚合 42 套 1.0 当季热门 BD 天梯占比，覆盖异界初期 / 100D 后期 / 镜子级三档，并行求解「白底 / 蓝底 / 分裂底」三起点成本、期望净利、ROI、P90 安全线、底材最高收购红线与可用本金爆仓过滤；支持止损残值（`salvageValueEx`）建模与高方差 T1 自动降本建议（`suggestCostDowngrades`）。
   - **双向 `trade2` 查价（`workshop/trade-query.ts` + `main/craft-workshop/index.ts`）**：同时支持白名单一键打开官网精确筛选页，以及严格单次点击触发的限流拉取前 10 单去钓鱼中位价（5 分钟缓存 + 403/429 优雅回退官网直链）与本地估价记忆。
   - **键鼠/手柄双触发实操 HUD 与歪货雷达（`workshop/clipboard-parser.ts` + `collateral.ts` + `batch-regex.ts` + `hud/CraftHud.tsx`）**：严格遵守 GGG 单次按键单次动作与零读内存合规边界，支持键鼠全局热键（默认 `Alt+C`）与 Web Gamepad API 手柄组合键（默认 `LB+RB+Y`，支持 Xbox / DualSense）单次解析剪贴板装备精确 T 阶；出货 / 跨 42 套 BD 歪货副产物 / 止损时触发高对比指令横幅 + 提示音 + 手柄双马达震动；配套 ≤250 字符批量洗底仓库高亮正则与 `userData/craft-workshop.json` 实盘做装账本。

## 产品约束

任何做装自动方案都必须同时满足：

- 本地内存增量不超过 100MB，单个 CPU 核心占用不超过 10%（通过有界状态展开与快速闭式求解保障）。
- 支持满 6 条词缀的目标组合。
- 方案要从全部可行路径中推理并计算消耗与稳定性，不能只套用固定的几条路线。
- 赛季机制通货支持插件化插拔，避免新赛季硬编码扩散到求解内核。

## 模块边界

```text
desktop/src/shared/craft-solver/
├── types.ts / state.ts / pool.ts     领域输入、目标分析和词缀池
├── feasibility.ts                     目标组合可行性检查（页面在用）
├── catalog.ts / omens.ts             通货变体参数与定向预兆常量（含 Omen of Light）
├── plugins/                           赛季通货插件注册表（可插拔启用/禁用）
│   ├── types.ts                       CraftPluginPack / CraftPluginFilter
│   ├── packs.ts                       8 个内置插件包定义（core / essences / omens / abyss / ...）
│   └── index.ts                       enumeratePluginActions / mergePluginFilter
├── planner/                           有界成本最优规划器与试做沙盒（零 I/O）
│   ├── prices.ts                      实时/离线通货价表与单步动作成本核算
│   ├── solver.ts                      有界 Best-First 建图 + 稠密值迭代 + 重开/止损残值闭式解 + 三策略生成
│   ├── sandbox.ts                     真实加权随机试做沙盒与实时推荐步联动
│   └── index.ts                       公共导出
├── workshop/                          做装工坊纯领域层（零 I/O）
│   ├── profit-radar.ts                42 套 BD 需求聚合、三起点底材对比、本金排序与降本防爆建议
│   ├── clipboard-parser.ts            EN/TW/CN 剪贴板装备文本解析与精确 T 阶反推
│   ├── collateral.ts                  跨 42 套热门 BD 歪货副产物变现雷达
│   ├── batch-regex.ts                 ≤250 字符批量洗底仓库高亮正则生成器
│   ├── trade-query.ts                 官方 trade2 双向查询构造与前 10 单去钓鱼中位价
│   └── index.ts                       公共导出
└── mdp/                               通货单步规则（目录名沿用）
    ├── state.ts                       抽象状态与签名
    ├── actions.ts                     某状态下的合法动作枚举
    ├── behaviors/                     按通货纵切的单步行为（含魔法 1P/1S 上限、亵渎重洗 Omen of Light 计费、裸崇高支持）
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

重点测试：`meta-guides.test.ts`（20 组最新主流做装攻略）、`mirror-endgame-cases.test.ts`（12 组真实 100D 与镜子级热门 BD 毕业装备）、`workshop.test.ts`（止损残值、三起点对比、降本建议、剪贴板解析、歪货雷达、批量正则与 trade2 中位价）、`techniques-coverage.test.ts`（32 组全通货/全预兆/全技巧/全基底深度覆盖与蒙特卡洛闭环）、`planner.test.ts`（6 词缀红线与插件隔离）、`CraftWorkshop.test.tsx`（做装工坊三页签 UI 交互）、`mdp/behaviors/effect-consistency.test.ts`（效果与转移一致）、`mdp/actions.test.ts`、`transition.test.ts`、`macro.test.ts`、`omens.test.ts`、`cost.test.ts`（动作、概率与通货组合）、`mdp/real-item-cases/`（按类目的真实满词缀状态分析）、`craft-feasibility.test.ts`（可行性检查）。iOS 同步对拍：`ios/Tests/CraftEngineTests.swift`、`CraftChanceTests.swift`、`CraftPoolsTests.swift`、`CraftStepsTests.swift`（消费 `shared/fixtures/ios/craft-steps.json`）。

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
