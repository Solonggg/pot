# 异界重做：词缀高亮

作者：wangjie

日期：2026-09-26

状态：已实现（2026-09-27），待游戏内实测（见「限制与风险」1、2）

界面原型：[异界（重做）（画布）](https://claude.ai/artifact/ACj3CCawLrYVfMxwUR5N7z)

## 背景

旧版异界（八机制攻略、推荐组合、天赋节点、策略存档、仓库过滤正则）基本用不上。补丁工具现在有四个文本类开关：简中化、用户校准、T¹ 标记 T1 词缀、T² 标记 T2 词缀。其中简中化和用户校准已经强制停用。玩家在终局真正需要的，是一眼认出**高价值的碑牌和换界石词缀**，以及**看懂探险日志的岛屿传言**：「荒涼又糟糕……」指的是白化淺灘，这张图值不值得放高价值石板。

## 目标

1. 从补丁工具移除简中化、用户校准、T¹、T² 四个开关及其实现。
2. 推翻旧版异界，整页改为「词缀高亮」（2026-09-26 确认）。页签按标记对象划分：地图（2026-09-27 新增，排第一），换界石，加 8 种碑牌（辐照为通用碑牌，其余每种对应一个玩法：裂隙、深渊、仪式、迷雾、神庙、霸主、探险）。岛屿传言放在「探险」页内。
   - 换界石词缀、碑牌词缀：标记为「高价值」，可以给数值设下限；两者分开设置。
   - 只做「高价值」一种标记，不做「危险」标记（2026-09-26 画布评论确认）。
   - Pot 提供一套预设，玩家可以关闭预设或添加自定义词缀；预设词缀带「预设」标签，玩家添加的不带标签，不提供多套预设可选（2026-09-26 画布评论确认）。
   - 岛屿传言：在传言后追加「评级地图名 备注」，高评级（默认 A 及以上）变亮绿。
   - 地图：玩家指定的重点地图在异界上未完成时加光柱，提示框标题与备注变亮绿，方便进入异界时想起要换的碑牌组合（调研：[异界地图光柱](../research/game/atlas-map-beacon.md)）。
3. 旧版异界的内置攻略数据、策略存档和正则输出全部删除，正则需求由「正则工具」承担。
4. 语言工坊随「用户校准」一起下线（2026-09-26 确认）：删除侧栏入口、`LangWorkshopView`、`l10n:user-*` 与扫描 IPC、`userData/l10n-user-overrides.json` 与 `l10n-scan.json` 的读写；`plan.ts` 导出的 `L10N_PATHS` 如只剩物价注入使用则就地收拢。
5. 这三类标记与物价注入、去迷雾合并成同一个 Pot 补丁，一次写回。

## 非目标

- 不改换界石顶部的汇总行（物品稀有度 +41% 这类）。
- 界面不显示任何价格（行情波动大，玩家只需知道哪些词缀有用）。

## 调研结论

详见[游戏文件目录地图](../research/game/game-files-layout.md)、[岛屿传言与地图对照](../research/game/expedition-rumours.md)与[换界石与碑牌词缀的描述规则](../research/game/affix-marks-csd.md)。

- **传言 → 地图可以从游戏数据推导。** `endgamemaps.datc64` 偏移 227 是传言文本，偏移 0 是外键，指向 `worldareas`（偏移 8 为地图名）。目前 20 条，与社区速查图完全对应。
- **数字不靠文字匹配。** 游戏按 stat 的规则行代入实际数值来显示词缀。同一个 stat 按数值分多条规则（`1`、`2|#`、`#`、`#|-1`），数值为 1 时常常没有数字（「額外一道深淵」）。所以标记要按 stat 改全部正数规则；数值下限用插入 `N|#` 规则实现。
- **换界石和碑牌可以分开标记。** include 链是 `stat_descriptions` ← `map_stat_descriptions` ← `tablet_stat_descriptions`，同一个 stat 在碑牌文件里常有单独一份定义。碑牌文件里没有的，复制进去再改即可。
- **游戏词缀 Id 与数据库 `modifier.family` 不一致**（碑牌带 `Tower` 前缀，部分还改了名）。列表与匹配直接以游戏的 `mods` → `stats` → csd 为准；csd 自带繁中、简中、英文三语文本。
- **可复用的现成能力：**
  - `main/l10n/datc64.ts`：追加式改写字符串单元格。
  - csd 编解码。
  - `csd-tier-mark.ts` 的注入思路：插入带数值区间的条件规则行、计数加一、用 `<rgb(r,g,b)>{{…}}` 包裹整句。
  - `apply.ts` 的「恢复基线 → 合并计划 → 一次写回」流程。
- **高价值参考：** poe2lens `js/high_value_affixes/data.json` 按游戏词缀 Id 组织，覆盖 8 种碑牌，没有换界石数据。只作为整理预设时的线索之一，不直接导入，也不展示其价格。
- **换界石高价值的依据：** 游戏词缀本身。
  - 渎灵前缀「区域中含有额外(2—3)道深渊」「此区域被深渊占据」可作为高价值预设。

## 方案

### 数据

| 数据 | 性质 | 存放位置 |
|---|---|---|
| 可标记词缀池：游戏词缀 Id、标记用 stat、所在 csd、三语规则模板、取值范围、前后缀 | 游戏内容 | game.db 新表 `atlas_mark_affix`（`target` 为 waystone 或 tablet），由管线从解包的 `mods` / `stats` / csd 生成；同步更新 `check:data` |
| 传言 ↔ 区域 Id ↔ 地图名（英 / 繁 / 简） | 游戏内容 | game.db 新表 `expedition_rumour`，由管线从解包文件生成；同步更新 `check:data` |
| 预设：换界石与碑牌的高价值词缀（含默认数值下限）、传言社区评级、国服译名 | Pot 维护的攻略数据 | 维护在 `desktop/pipeline/build-atlas-marks/presets.mjs`，由管线写进上面两张表的 `preset`、`preset_min`、`grade`、`alias_cn` 列 |
| 玩家的修改：关闭的预设、自定义词缀、数值下限、传言评级与备注、重点地图（光柱、备注） | 用户配置 | `settings.json` 的 `atlasMarks`；应用后另存 `appliedAtlasMarks` 和实际写入内容的快照 `appliedAtlasSnapshot`（生效标记 + 各区域传言评级），用于提示「有改动未应用」；预设数据更新（新增预设、下限、取值范围或评级变化）也按快照算作改动 |

`atlasMarks` 结构（键为 `target:statId`，例如 `tablet:map_number_of_additional_mods`；类型与纯逻辑在 `desktop/src/shared/atlas-marks.ts`）：

```ts
interface AtlasMarksConfig {
  presetOff: string[] // 被玩家关闭的预设
  presetMin: Record<string, number | null> // 玩家改过的预设下限；null 表示任意数值
  custom: Record<string, { min: number | null; off?: boolean }> // 玩家自定义添加的词缀
  rumour: {
    grades: Record<string /* worldarea Id */, RumourGrade>
    showMap: boolean
    showGrade: boolean
    colorFrom: 'S' | 'A' | 'B' | null // 该档及以上整条变色；null = 不变色
  }
  style: {
    withLabel: boolean
  }
}
```

「上次实际应用」的配置由 main 写入 `appliedAtlasMarks` 与 `appliedAtlasSnapshot`；renderer 保存设置时不能覆盖任何 `applied*` 字段（设置保存 IPC 保留 main 侧现值）。

### 补丁生成（main，并入 l10n 计划）

1. **词缀标记**
   - 按 `target` 选描述文件：换界石改 `map_stat_descriptions.csd`（stat 只在总表里时改 `stat_descriptions.csd`），碑牌改 `tablet_stat_descriptions.csd`；碑牌文件里没有该 stat 时，把总表里的块复制进去再改。
   - 定位客户端语言段：`Traditional Chinese`，客户端为英文时则是英文基准段。
   - 改写规则行：
     - 改该段里覆盖词缀取值范围的规则（取值为负的词缀显示在带 `negate` 的「減少」规则上，同样要改）；没有取值范围时改全部正数规则。
     - 整句包 `<rgb(77,255,106)>{{…}}`（亮绿，固定不可选；2026-09-26 画布评论确认）；`withLabel` 开启时在句末追加 `【高價】`（英文客户端追加 ` [Value]`）。
     - 有 `min` 时不改原规则，而是在前面插入 `min|#` 的着色规则并把计数加一，低于阈值的数值落到原规则保持原样。
   - 单测覆盖：数值 1 的无数字文案、`2|#` 与下限 3 的组合、`#|-1` 反向规则不受影响、`[Token|文字]` 标记在 `{{ }}` 内保持原样。
2. **传言注释**
   - 每次应用时从游戏读取 `endgamemaps`（客户端语言版）和 `worldareas`，以区域 Id 为键拼出 `原文 评级地图名 备注`，如「殞落群星…… S+殞空荒原 boss戰」（评级与地图名之间不加空格，备注为玩家自填；2026-09-27 画布评论确认），调用 `rewriteCells` 改写偏移 227。
   - 不信任数据库里的行号。
   - 评级达到 `colorFrom`（默认 A，即 S+、S、A+、A）时只给追加部分包 `<rgb(77,255,106)>{…}`，传言原文不变色（2026-09-27 画布评论确认）。游戏文本里颜色标记是单层花括号（如风味文字的 `<i>{…}`），csd 描述文件里才用双层。对话框是否支持富文本需要实测。
4. **重点地图**（`main/atlas/maps.ts`，2026-09-27）
   - 光柱：按重点地图原来的图钉复制一份，未完成各状态的 `.ao` 换成青铜城塞的闪电光柱图钉，光柱换成全局颜色（暂为亮绿，自建材质 `pot_marked_lightbeam*.mat`），闪电保持橙色（保留原硬币颜色；腐化区域的节点用偏移 108 的腐化图钉，一并替换；新增 `pot_marked_*.ao`，传奇与隐藏地图挂光柱模型 `pot_marked_beam.ao`，并追加 `miscanimated`、`endgamemappins` 行），把重点地图在 `endgamemaps`（英文与客户端语言版）偏移 60 的「未完成图钉」指向新行；偏移 132「已完成图钉」不动，打完后光柱消失。异界塔本身就有光柱，不再处理。详见[异界地图光柱](../research/game/atlas-map-beacon.md)。
   - 标题与备注：客户端语言版 `worldareas` 地图名改为 `<rgb(77,255,106)>{★地图名 备注}`，如「★河畔 抓猿神」，没有备注时只加 ★；风味文字不动（2026-09-27 画布评论确认）。地图名在进入地图时的区域名等处也会带上备注。
   - 失败只跳过重点地图并给出非致命提示。
3. **合并**：新增应用域 `atlas`，与 l10n / fx / fxSkills 并列：异界页只提交本页配置，其余页沿用上次实际应用状态，还原也可以只撤 `atlas` 域。本功能改的 csd 和 `endgamemaps` 与物价注入、去迷雾、特效改的文件不重叠，合并后仍一次写回。传言列偏移校验失败只跳过传言注释，结果里带非致命提示，其他补丁照常写回。

### 界面

原型见文首画布（1440×900）。

界面不放说明性注释文案（开关下的说明、面板副标题、表格底部说明等）；确需添加时先征得产品同意（2026-09-26 画布评论确认）。

- 入口：侧栏「异界」不变，整页内容替换。
- 页签（`.tabs`）：地图 · 换界石 · 辐照 · 裂隙 · 深渊 · 仪式 · 迷雾 · 神庙 · 霸主 · 探险，页签之间不加竖分隔线（2026-09-27 画布评审）。辐照石板只有通用词缀，相当于通用碑牌，放在碑牌第一位。每个页签前放 22px 图标：碑牌页用对应玩法的异界地图图标（游戏 `art/textures/interface/2d/2dart/uiimages/ingame/atlasscreen/atlasiconcontent/atlasiconcontent{breach,abyss,ritual,delirium,incursion,mapboss,irradiated,expedition}.dds`，BC7，104×104；转为 webp 放入 `shared/assets/ui/atlas-*.webp`；BC7 解码不在管线内，游戏更新图标时需手动重新导出），换界石页用「换界石（阶级 1）」的物品图标 `item-icons/endgamemap1.webp`（2026-09-27 确认，同编年史），地图页用游戏的地图图钉图标 `art/2dart/skillicons/gamepadactions/mappingicon.dds`（BC1，导出为 `ui/atlas-maps.png`）；均经 `pot-icon://` 读取。异界默认打开地图页。不用碑牌物品图标，8 种碑牌外观相近，不易识别（2026-09-26 画布评论确认）。
  - 碑牌页先列该碑牌的专属词缀，再列通用词缀，通用词缀带「通用」标签。通用词缀在任一页开关都会同步到全部碑牌。
  - 辐照石板没有专属词缀，页内只有通用词缀。
  - 探险页用一级 `.seg-btn` 切换「石板词缀 / 岛屿传言」。
- 布局：沿用 `.atlas-layout` 左宽右窄；页签与面板、左右两栏、上下面板之间的间距统一 6px，页面四周留白统一 12px，面板内边距 12px（2026-09-27 画布评论确认，原 12～14px 与 22px 边距偏松）。应用里 `.view` 有 `scrollbar-gutter: stable`，会在右侧预留 9px 滚动条宽度，实现时右内边距取 3px，让右侧视觉间距也是 12px。
  - **左栏**：列出该页全部可标记词缀，分两块面板（2026-09-27 画布评审确认）。
    - 「{碑牌名} · 高价值 {n}」：已标记的词缀，列为 词缀 / 来源 / 数值条件 / 标记；标题行右侧放搜索框（同时匹配简中、繁中、英文）和「恢复预设」，搜索同时过滤两块。
    - 「其余词缀 {n}」：未标记的词缀，只有 词缀 / 标记 两列。
    - 两块内都按「前缀 · n」「后缀 · n」分组。点「高价值」让词缀在两块之间移动：预设关闭后仍可重新打开，非预设词缀标记即加入自定义、取消即移除。
    - 每行只显示界面语言（标题栏右上角切换）的词缀；不并列简繁两种文本。游戏内原文只用于匹配，不在表内显示（2026-09-26 画布评论确认）。
    - 数值范围直接写进词缀，格式同编年史：「怪物伤害提高 (5—24)%」，单值直接写数字。「降低 / 减慢」类（描述规则带 negate）显示为正数，如「贡品降低 (20—30)%」；不带 negate 的负值保留负号，如「玩家的抗性上限 (-10—-3)%」；带除数的按游戏显示，如「有 (3—6)% 几率不消耗贡品」（2026-09-27 确认）。
    - 「来源」列：预设显示「预设」标签，玩家添加的留空。
    - 「数值条件」列：输入下限（按显示的数值填写），留空表示任意数值；无数值的词缀显示「无数值」。
  - **岛屿传言**：评级用 `Select`（S+ 到 D），传言、地图名只显示界面语言，提供「恢复预设」；最后一列为「备注」输入框，内容接在游戏内注释的地图名后（取代原「注释效果」列，右侧已有游戏内效果预览；2026-09-27 画布评论确认）。不显示国服译名；搜索框同时匹配简中、繁中、英文传言与地图名、国服译名和备注。
  - **地图**（2026-09-27 画布评审）：两块面板。「重点地图 {n}」列为 地图 / 光柱（开关）/ 备注 / 标记，标题行右侧放搜索框（匹配简中、繁中、英文和备注）；「其余地图 {n}」以 chip 列出，点一下加入重点地图（默认开光柱）。按地图种类标记，不显示、不判断生物群系；重名地图（如 Fortress、Bastille 繁中都是「堡壘」）后面带英文名。收 `atlas_map` 里的 103 张（普通地图、异界塔、传奇地图、隐藏地图），不做碑牌组合。
  - **右栏**：
    - 「游戏内效果」：按客户端语言实时渲染的示意 tooltip 或对话框；地图页显示第一张重点地图的提示框标题（亮绿「★地图名 备注」）。
    - 岛屿传言页另有「注释内容」开关。
    - 「追加标记」开关放在应用面板里，全页共用，控制高价值词缀句末是否追加【高價】（2026-09-27 画布评论改名）。
    - 「应用到游戏」：复用 `useGamePatch` 和补丁状态。新增 `.gp-badge.warn`「{n} 项改动未应用」状态。
- 补丁工具页：去掉四个开关，加一行只读的「异界标记」摘要和「在异界中修改」按钮。

## 移除清单

- **旧版异界**：
  - 视图：`views/AtlasStrategyView.tsx` 的机制攻略、推荐组合 `PresetCard`、天赋 `PassivesCard`、策略存档、想要/排除词缀、仓库过滤串；`styles/atlas.css` 中对应样式；相关 i18n `atlas.*`。
  - 数据：`pipeline/build-atlas-strategies/`（含 `recommend.mjs`、`snapshot/`）、`npm run pipeline:atlas`、game.db `atlas_payload` 表及 `check:data` 第 6 项；`shared/atlas.ts`、`renderer/modifier/atlas.ts`、`gamedb/load.ts` 的 `loadAtlas`、`GameData.atlas`。
  - 存档：IPC `atlas:list/save/remove`、`main/atlas/`、store 的 `strategies`；userData/atlas.json 不再读取，也不迁移。
  - 保留：补丁工具的「异界地图去迷雾」（`qol` 域，与本页无关）。正则工具只在注释里写了「仿 atlas」，没有数据依赖。
- **界面**：
  - `L10nView.tsx` 中的 `PATCH_TOGGLES`、`DISABLED_TOGGLES`；
  - 三份 i18n 中的 `l10nView.toggle.{simplified,tierGold,tierGold2,userText}.*`。
- **类型**：
  - `shared/gamefiles.ts` 的 `L10nOptions`；
  - `main/l10n/plan.ts` 的 `L10nToggles`；
  - `shared/auth.ts` 中的对应字段。旧 `settings.json` 里残留的键读取时忽略。
- **主进程**：
  - `tier-mark.ts`、`csd-tier-mark.ts`、`tier-routing.ts`、`probe-markup.ts`；
  - `convert.ts` 的 Converter；
  - `resources/terms.json`；
  - `gamefiles/index.ts` 中 `makeL10nIo` 的 opencc、terms、markGold、itPaths 等参数；
  - `apply.ts` 中的 `L10N_ALL_OFF`。
- **保留**：
  - `opencc.ts`（`datasync/modifier-domain.ts` 在用）；
  - csd 编解码；
  - `rewriteCells`。
  - 删除前先把「插入条件规则、计数加一」的函数抽成通用工具，供词缀标记复用。
- **测试**：`test/main/l10n` 下的 plan、convert、tier-mark、csd-tier-mark、tier-routing、probe，以及 `gamefiles/apply.test` 和 `fixtures/build-mods.ts`。
- **文档**：`doc/product/README.md`、`doc/product/mvp-requirements-20260612.md` 中对这些开关的描述。已完成需求只加「已下线」注记，不改正文。

## 限制与风险

1. 物品类别到描述文件的对应（换界石走 map、碑牌走 tablet）由引擎决定，`.it` 里没有声明。这是按 include 链和规则文字推断的，**需要进游戏实测**。如果推断不成立，就回退到按基底 `.it` 路由（参考原 tier-routing）。
2. 探险日志对话框对 `<rgb>` 富文本的支持**未证实**，需要在游戏里实测。
3. 赛季更新可能增删岛屿或改列偏移：
   - 应用前先校验 `endgamemaps` 行宽和偏移 227 的内容是否为传言；
   - 不符合时跳过传言注释，并在结果里提示，不中断其他补丁。
4. 修改客户端文件违反 ToS 的风险与现有汉化补丁相同，不因本功能变大。

## 待确认

1. 碑牌预设取自社区「高价值石板词缀」表，表中每条都映射到官方词缀，组合条目拆开分别标记，映射见[碑牌预设调研](../research/game/tablet-presets.md)（2026-09-27 确认）。下限按游戏内显示的数值填写。
2. 换界石预设目前是 4 条深渊类词缀（额外深渊 ≥3、被深渊占据、通往深渊头目、深渊坑洞总是含有奖励），尚未按碑牌的方法做证据核验。

## 验收

- 补丁工具不再出现四个开关。应用后游戏里 T 标记消失，物价与去迷雾不受影响。
- 换界石「区域中含有额外 # 道深渊」设「数值 ≥ 3」后应用：游戏内 3 道的换界石整行变为亮绿并带【高價】，2 道的保持原色；碑牌上的「地圖內含有額外#道深淵」不受影响。
- 碑牌「传奇怪物会拥有 1 个额外的词缀」标记后，碑牌上变色，换界石上的同类词缀不变。
- 自定义添加一条词缀、关闭一条预设、点「恢复预设」，列表的来源标记与启用状态都正确。
- 「荒涼又糟糕……」在对话框里显示为「荒涼又糟糕…… · 白化淺灘 D」；把白化淺灘改评为 S 并开启 S 档变色后，重新应用即可生效（或已按限制 2 降级为纯文本）。
- 修改标记后，异界和补丁工具都显示「{n} 项改动未应用」；应用后恢复为「已应用」。
- `npm run typecheck`、`npm test`、`npm run check:data` 通过。界面改动通过 `POT_SHOT` 截图核验简中、繁中、英文三种文案。
