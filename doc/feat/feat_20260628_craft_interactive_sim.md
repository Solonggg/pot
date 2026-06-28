# 模拟做装：交互式模拟器交付记录

作者：wangjie

日期：2026-06-28

## 背景

此前模拟做装是「填目标 T 阶 → 出推荐路线」的规划器。参考 `frankthetank001/POE2-PathOfCrafting`
（可回放的物品状态 + 历史 + 逐步施法）与 `WladHD/pyoe2-craftpath`（状态转移 + 概率），本次把模块
重点改为**交互式模拟**：选基底 → 逐颗施加通货 → 物品状态实时演变（游戏内 tooltip 卡片）→ 撤销/重做/
回退任意步 → 目标命中概率与花费明细；同时保留智能路线推荐作为次要面板。

## 新增 / 重构内容

### 1. 交互式做装引擎（新增 `src/shared/craft-engine/index.ts`，纯函数可测）

`applyCurrency(state, action, pools, rng?, options?)`：对当前状态**真实掷一次骰子**，按权重 / 槽位 /
family 互斥 / ilvl 规则抽样出一件具体下一状态，并返回结构化事件（`add/remove/rarity/fracture/
corrupt/quality/reroll/noop`）。区别于 `craft-solver`（搜索「可能状态 + 概率」），引擎执行单次随机结果。

覆盖通货：蜕变石、增幅石、富豪石、崇高石、点金石、混沌石、无效石、神圣石、瓦尔宝珠、分裂石、
普通精华、完美精华、亵渎（亡骨）、品质（磨刀石/护甲片/催化剂）。

规则要点：

- 稀有度决定前后缀位上限（魔法 1+1、稀有 3+3，总数 ≤ 6）。
- 新增只从「有空位的一侧 + 未占用 family + ilvl 达标」的池按权重抽取。
- 删除池排除裂界词缀；混沌 = 删 1 + 加 1；无效 = 删 1；完美精华 = 删 1 + 保证 1。
- 分裂石锁定一条非裂界词缀；瓦尔腐化后禁止后续一切操作；品质封顶 20%。
- `canApplyAction()` 仅判定可用性（不掷骰），供 UI 灰显与原因提示。
- RNG 可注入，便于种子化测试。

### 2. 物品 tooltip 卡（新增 `src/renderer/src/components/ItemTooltipCard.tsx`）

把 `CraftItemState` 渲染成游戏内 tooltip：稀有度配色名称 / 物等 / 品质、前后缀分组、T 阶徽标、
裂界/亵渎/精华/制造标记、空词缀位占位、腐化态。词缀文本以英文模板存储、渲染时按语言翻译
（新增 `modText()`）。

### 3. 页面重构（`src/renderer/src/views/CraftSimView.tsx`）

三栏：

- 左：基底/物等设置 + 通货架（每颗通货带价格、可用性灰显、不可用原因 hover；精华弹出选择子面板）。
- 中：物品 tooltip 卡 + 撤销/重做/重置 + 步骤计数 + 「本次结果」事件。
- 右：目标 & 命中概率（添加目标、T≤ 控件、概率条、是否已满足）+ 操作历史（点选回退任意步、
  截断 redo 分支）+ 花费明细（按物价合计）+ 可折叠「智能路线推荐」（复用 `solveCraftRoutes`）。

撤销/重做/历史回退用 `useReducer` 的时间线（`timeline[] + cursor + log[]`）实现。

## 数据 / 近似边界（诚实清单）

- 不 roll 具体数值，词缀显示官方数值区间 + T 阶（与「不追踪精确数值」一致）。
- 亵渎按当前 `craft.json` 池近似（事件标「近似」），未建模亡骨三选一强制命中预兆。
- 瓦尔腐化为简化的几种结果（无变化 / 数值重随 / 删一条），未建模腐化 implicit 与全部结果分布。
- 未建模 Omen 定向、合金、官方完整 exclusion group——与既有 solver 边界一致。

## 测试与验证

由于本机 npm registry 对原生包（`@rollup/*`、`@esbuild/*`）限流，无法直接跑 `vitest`。
为此搭建了**离线测试臺**（`tools/`，仅存于调试环境，不入库）：用 `typescript` 转译 TS/TSX +
解析 `@shared/@/@main` 别名 + `vitest` API 垫片 + `jsdom`，绕过 Vite/Rollup/esbuild 原生依赖，
忠实跑通现有测试文件。

结果：

- 新增 `test/shared/craft-engine/craft-engine.test.ts`（17 用例，种子化 RNG 覆盖增/删/精华/亵渎/
  瓦尔/品质/分裂 + 守门）。
- 重写 `test/renderer/views/CraftSimView.test.tsx`（8 用例，覆盖选基底、蜕变/富豪/崇高逐步加词缀、
  普通装崇高禁用提示、撤销/重做、历史回退与重置、目标概率条、点金石、路线展开）。
- 做装相关全套：**90 / 90 通过**（craft-engine + craft-model + craft-sim + craft-solver + CraftSimView）。
- 单文件隔离跑全仓非真实接口测试：**21 / 23 文件通过**；仅 `trade/client.test.ts`（需 `vi.mock` 模拟
  fetch，垫片不支持）与 `MarketView.test.tsx`（3 例需模拟 `window.pot` 异步数据）未过，均为离线测试臺
  限制，与本次改动无关（市场 i18n 仅新增键、未改动）。
- `npm run typecheck` 等价的 `tsc --noEmit`：`tsconfig.web.json` 与 `tsconfig.node.json` 均 exit 0。

> Windows 实机仍需执行：`npm test`（真实 vitest）、`npm run typecheck`、`npm run dist:win` 完成打包验证。

## 修改 / 新增文件

- 新增 `src/shared/craft-engine/index.ts`
- 新增 `src/renderer/src/components/ItemTooltipCard.tsx`
- 重构 `src/renderer/src/views/CraftSimView.tsx`
- 修改 `src/shared/craft-solver/types.ts`（`CraftItemState` 增可选 `quality`）
- 修改 `src/renderer/src/lexicon/craft.ts`（`modText()` 导出 + 瓦尔宝珠通货名）
- 修改 `src/renderer/src/styles/craftsim.css`（`.cs2-*` 新布局样式）
- 修改 `src/renderer/src/i18n/locales/{cn,tw,en}.ts`（各 +50 键）
- 新增 `test/shared/craft-engine/craft-engine.test.ts`
- 重写 `test/renderer/views/CraftSimView.test.tsx`

## 迭代二：自动方案推算 + 词缀选择重做（2026-06-28）

按反馈把「自动做装方案推算（概率 + 消耗）」做成模块重点，并重做词缀选择。

### 词缀选择

- 左栏按基底把**全部可选词缀**分「前缀 / 后缀」两列完整列出，点击即设为目标（默认 T1），
  再点 T 阶按钮改档；每行「已有」开关把该词缀标记为底材当前已带（进入起始物品状态与物品卡）。
- 已选目标在中栏以彩色标签呈现，前/后缀一眼可分。

### 自动做装方案（新增 `src/shared/craft-planner`）

- 蒙特卡洛：对每种通货组合策略用真实引擎模拟数百~上千次，得出**单次成功率 / 期望次数(1/p) /
  期望通货消耗**，按尽量接近 100% 排序，展示步骤与花费。
- 贪心策略熟练运用：点金/蜕变/富豪/崇高/混沌/无效 + **完美精髓（保证顶阶 = T1）** + **破裂石锁定** +
  **亵渎（深渊）** + **预兆**（崇高定向 / 无效定向 / 磨损 / 混沌定向 / 结晶），并会先清理堵住目标
  family 的错阶同名词缀再保证/重 roll。
- 引擎新增预兆支持（`applyCurrency` 的 `omen` 选项）：定向新增侧、定向/磨损删除、混沌删除侧、
  完美精髓删除侧。完美精髓改为保证最佳 tier（贴近 PoE2）。
- 精华与目标的匹配：完美精华 statId 常与池内不同，已用「同名词根回推 family」解析，确保完美精华
  能正确命中目标 family 的顶阶。

实测：单个 T1 目标，完美精华方案≈100%；双 T1 目标（含一个高权重词缀）最优≈20–25%/次、期望约 4–5 次，
且明确给出「蜕变→富豪→完美精华→崇高×N」这类步骤——符合「尽量接近 100%、熟练用通货」的目标。

### 测试

- 新增 `test/shared/craft-planner/craft-planner.test.ts`（4 例）+ `test/shared/craft-engine` 预兆 3 例。
- 做装相关全套 **96/96 通过**；`tsc` web/node 均 exit 0。

### 数据近似边界（补充）

- 概率为真实抽样估计，受 `craft.json` 数据完整度影响；预兆/亵渎/精华按当前版本近似。
- 期望次数模型为「每次从相同起点独立重试」，破裂锁定在单次流程内体现；跨次不复用已破裂底材。

## 后续可扩展

- 精华子面板按 stat 分组 / 搜索；亵渎三选一交互（亡骨揭示 3 选 1）。
- Omen 定向（左/右前后缀、Whittling 等）作为通货变体接入引擎。
- 粘贴物品 → 还原为显式词缀实例，从真实物品续做。
- 可选：roll 具体数值并支持神圣石数值区间动画。
