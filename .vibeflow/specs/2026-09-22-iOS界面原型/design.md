# 设计：iOS 界面原型（M1）

## 方案

逐屏结构、字段来源和状态以 `research-screens.md` 第 1 节为准，原型只实现页面结构和主要交互：

| 屏 | 原型实现 | 截图启动参数 |
|---|---|---|
| 实时物价 | 分段（通货/暗金）→ 横滚分类 chip → 列表（图标、三语名、现价、7 天涨跌、24h 成交）→ 点行弹 tooltip sheet | `-proto.tab prices`，`-proto.detail YES` 直接弹首行详情 |
| 词缀 | 可折叠基底 chip 面板（组名 + 自动换行 chip，防具展开属性变体）→ 前缀/后缀 → 独立词缀块，展开看 T 阶 | `-proto.tab mods`，`-proto.modsLayout segment/sections`，`-proto.expand N`，`-proto.panel NO`，`-proto.modsBase "Body Armour|str_dex"` |
| 物品 | 横滚十大组分段 → 子分类 chip（带计数，传奇四分组）→ 分节列表 → 点行弹 tooltip | `-proto.tab items`，`-proto.itemsLayout list/grid`，`-proto.itemsGroup unique`，`-proto.detail YES` |
| 设置 | 原生 Form：显示语言 / 联盟 / 物价同步 / 数据版本 / 关于 | `-proto.tab settings` |

- 配色取自桌面 `tokens.css`，tooltip 头框用 `shared/assets/ui` 三段切片，正文逐行按 `k` 着色（`research-screens.md` 第 4 节）。
- 字体：Fontin 三个 TTF、Cinzel（woff2）、Fontin SmallCaps（woff）运行时用 CoreText 注册，设置页「原型信息」显示注册结果，
  用来回答调研稿 R6「woff/woff2 能否直接用」。
- 文案由 `scratchpad/ios-prototype/tools/export-strings.py` 从桌面三语文案表抽取（M2 改为 Node 脚本）。

## 取舍

| 备选 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| SwiftUI 原型 + 真实数据 | 截图就是真机观感；数据真实，能提前暴露长名、空数据等问题 | 比静态图多写代码 | 采用（D12） |
| HTML 静态稿 | 出得快 | 与 SwiftUI 原生控件观感差别大，做完还要再写一遍 | 放弃 |

## 影响面

- 只新增 `scratchpad/ios-prototype/`；不动 `desktop/`、`shared/` 的现有内容（仅新增 `shared/fixtures/poe2scout/` 实测样例）。

## 测试策略（验收标准 → 测试层）

| 验收标准 | 测试层 | 怎么验 | 证据形式 |
|---|---|---|---|
| 1 编译运行 | 实机冒烟 | `xcodebuild` 编译，模拟器安装启动 | `evidence/build.log` |
| 2 页面与切换可用 | 实机冒烟 | 模拟器里逐屏点开、切换两处布局；启动参数 `-proto.*` 仍可直达指定状态 | `evidence/run.log`（启动日志含字体注册结果） |
| 3 用户评审 | 用户评审 | 用户在模拟器实时面板里自己看，附方案说明，记录回复原文 | decisions.md 留档 |
