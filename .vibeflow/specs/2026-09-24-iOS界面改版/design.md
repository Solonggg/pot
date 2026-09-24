# 设计：iOS 界面改版

## 1. 物品卡片（方案 B）

- 新组件 `ItemCardView`（`ios/Sources/UI/ItemCardView.swift`）替换 `TooltipView`：输入沿用 `TooltipCard`（名字、基底、图标、稀有度样式、正文行），外加类别名、宝石标签。
- 正文行按 `k` 分组的纯函数 `ItemCardLogic.sections(lines)`（放 `Logic/`，可单测）：
  - `prop` → 属性组（「名称: 数值」拆成左右两列；没有冒号的首行当类别名，如传奇的「护甲」「腰带」）；宝石首个 prop 为标签串，拆成标签。
  - `req` → 需求小标签（去掉「需求：」前缀，按逗号拆）。
  - `implicit` → 固有词缀组；`explicit`/`mod`/`corrupted`/`enchant`/`rune` → 词缀组；`title` 开新小节，`qhead` 作为小节标题。
  - `desc` → 说明组；`flavour` → 底部居中；`hint`、`sep` 丢弃。
- 物价页 `PriceDetail` 改用 `ItemCardView`，三格统计不变。

## 2. 词缀页一页全来源

- `GameDataApi` 新增 `craftModsAll(classCode)`（normal / desecrated / corrupted 三池，带 pool）与 `craftEffects(classCode)`（精髓、镶嵌效果，带通货英文名与 is_perfect）。
- `ModsScreen` 列表改为段：基础、亵渎、精髓、完美精髓·合金、增幅器、瓦尔宝珠；段头可折叠（段内前缀/后缀子头沿用现有样式），基础段默认展开，其余默认折叠。
- 精髓与增幅器按「去掉 Lesser/Greater/Perfect 档位词后的英文名 + 侧」合并成一行：行标题用效果文本模板（`CraftLogic.modTemplate`），右侧「种类译名 · n 档」，点开列各档（通货译名 + 效果）。
- 亵渎、瓦尔宝珠段沿用 `groupByMod` 分块，行尾不显示权重。
- 行尾格式改为「n 阶 · a–b 级」。

## 3. 做装

### 3.1 内核

- `CraftCatalog` 增 `transmutes`、`augments`、`regals` 三张档位表（名、最低词缀等级），出处 game.db 通货说明「最低词缀等级」。
- `CraftAction.transmute/augment/regal` 增 `grade`；三处 `rollAdd` 传 floor；`checkTransmute/Augment` 补池空判断。
- 新增 `CraftEngine.addChances(item)`：两侧有空位时，各侧 `candidates(floor: 0)` 合并按权重归一，返回 [(SimMod, 几率)]。
- 新增 `CraftEngine.outcomeChance(action, before, events)`：这一步结果（新增词缀同族同阶）的几率——单条加词（蜕变、增幅、富豪、崇高）= 该词条权重 / 当次候选池总权重；混沌 = Σ 删除项 1/n × 删后加该词的几率；大幅提升按实际两条的先后连乘；其他操作返回 nil。
- 中位次数 `CraftEngine.medianTries(p) = ⌈ln 0.5 / ln(1−p)⌉`（p ≥ 1 为 1）。

### 3.2 界面

- 工具栏格子改为 (通货种类, 档位)：蜕变/增幅/富豪/崇高/混沌各 3 格，带档位角标；整组都不能用时收成一行。
- 点格子：该通货此刻没有可用预兆 → 直接用；否则弹使用界面（`CraftUseSheet`）：只列能用的预兆（规则见 decisions D7），定向二选一 + 其余开关，叠用后不合法的项置灰写原因；精髓、完美精髓、遗骨、增幅器仍是列表 + 预兆。
- 物品卡下「还能出的词缀」：可折叠，按侧分，族行显示几率 + 条形，点开看各阶。
- 导航栏：撤销、重试、标题、重来、批量。`CraftStep` 记录 action、重试次数、累计花费、几率。
- 做装物品卡 `CraftItemCard` 改方案 B 样式，行尾「T 阶 · 词缀等级」。

## 测试策略

| 层 | 内容 | 位置 |
|----|------|------|
| 单测 | 卡片分组函数：四类样例行 → 分组结果 | `ios/Tests/ItemCardLogicTests.swift` |
| 单测 | 词缀页效果合并：精髓三档合一行、增幅器按种类合并 | `ios/Tests/CraftLogicTests.swift` |
| 单测 | 新档位最低词缀等级、池空；addChances 归一与排除；outcomeChance 手算样例；medianTries | `ios/Tests/CraftEngineTests.swift` |
| 截图 | 物品卡四类、物价卡、词缀页展开/折叠、做装主页/使用弹层/叠用预兆 | `scripts/shot.sh` 输出到 evidence |
| 回归 | `scripts/test.sh` 全绿 | evidence 日志 |
