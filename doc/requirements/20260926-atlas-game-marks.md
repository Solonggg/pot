# 异界策略：游戏内标记

作者：wangjie

日期：2026-09-26

状态：规划完成，待确认后实现

界面原型：[异界策略 · 游戏内标记（画布）](https://claude.ai/artifact/ACj3CCawLrYVfMxwUR5N7z)

## 背景

补丁工具现在有四个文本类开关：简中化、用户校准、T¹ 标记 T1 词缀、T² 标记 T2 词缀。其中简中化和用户校准已经强制停用。玩家在终局真正需要的，是一眼认出**高价值的碑牌和换界石词缀**，以及**看懂探险日志的岛屿传言**：「荒涼又糟糕……」指的是白化淺灘，这张图值不值得放高价值石板。

## 目标

1. 从补丁工具移除简中化、用户校准、T¹、T² 四个开关及其实现。
2. 在「异界策略」新增「游戏内标记」页签，包含三块：
   - 换界石词缀：标记为「高价值」或「危险」，可以给数值设下限。
   - 碑牌词缀：标记为「高价值」，参考 poe2lens 的单条与组合价格。
   - 岛屿传言：在传言后追加真实地图名和评级，高评级可以变色。
3. 这三类标记与物价注入、去迷雾合并成同一个 Pot 补丁，一次写回。

## 非目标

- 不区分换界石和碑牌上的同一条描述（原因见限制 1）。
- 不改换界石顶部的汇总行（物品稀有度 +41% 这类）。
- 不做成交价估算。碑牌价格只作为参考标签显示。

## 调研结论

详见[游戏文件目录地图](../research/game/game-files-layout.md)与[岛屿传言与地图对照](../research/game/expedition-rumours.md)。

- **传言 → 地图可以从游戏数据推导。** `endgamemaps.datc64` 偏移 227 是传言文本，偏移 0 是外键，指向 `worldareas`（偏移 8 为地图名）。目前 20 条，与社区速查图完全对应。
- **词缀描述链。** `tablet_stat_descriptions.csd` 会 `include` `map_stat_descriptions.csd`。
  - 收益类地图词缀在 `map_stat_descriptions.csd`。
  - 部分惩罚类在 `stat_descriptions.csd`，例如 `map_additional_player_maximum_resistances_%`。
  - 定位器要在这三份 csd 里按 stat Id 查找。
- **可复用的现成能力：**
  - `main/l10n/datc64.ts`：追加式改写字符串单元格。
  - csd 编解码。
  - `csd-tier-mark.ts` 的注入思路：插入带数值区间的条件规则行、计数加一、用 `<rgb(r,g,b)>{{…}}` 包裹整句。
  - `apply.ts` 的「恢复基线 → 合并计划 → 一次写回」流程。
- **高价值参考：** poe2lens `js/high_value_affixes/data.json`，按游戏词缀 Id 组织，覆盖 8 种碑牌，没有换界石数据。
- **换界石高价值与危险的依据：** 游戏词缀本身。
  - 渎灵前缀「区域中含有额外(2—3)道深渊」「此区域被深渊占据」可作为高价值预设。
  - 「玩家-X%最大抗性」「每10秒玩家有3秒无法造成伤害」「冷却回复率总降」可作为危险预设。

## 方案

### 数据

| 数据 | 性质 | 存放位置 |
|---|---|---|
| 换界石 / 碑牌词缀列表（三语、前后缀、渎灵） | 游戏内容 | 已有 `modifier` 表（`class_code` 为 `Waystone *` 或 `* Tablet`，按 `family` 聚合） |
| 传言 ↔ 区域 Id ↔ 地图名（英 / 繁 / 简） | 游戏内容 | game.db 新表 `expedition_rumour`，由管线从解包文件生成；同步更新 `check:data` |
| 默认预设：换界石高价值与危险、碑牌单条价与组合、传言社区评级、国服译名 | 社区攻略 | `atlas_payload` 新增 `marks` 段，与现有攻略同源同版本 |
| 用户的标记与评级修改 | 用户配置 | `settings.json` 的 `atlasMarks`；应用后另存 `appliedAtlasMarks`，用于提示「有改动未应用」 |

`atlasMarks` 结构：

```ts
interface AtlasMarks {
  affix: Record<string /* modifier.family */, { mark: 'high' | 'danger'; min?: number }>
  rumour: {
    grades: Record<string /* worldarea Id */, Grade>
    showMap: boolean
    showGrade: boolean
    colorFrom: Grade | null
  }
  style: {
    high: 'gold' | 'cyan' | 'white'
    danger: 'orange' | 'red'
    withLabel: boolean
  }
}
```

### 补丁生成（main，并入 l10n 计划）

1. **词缀标记**
   - 用 `modifier.family` 在游戏 `mods.datc64` 中找到该族的全部阶级行，取出显示用的 stat Id（Stat1）。
   - 在 csd 链里找到含这个 stat 的 description 块，定位客户端语言段：`Traditional Chinese`，客户端为英文时则是英文基准段。
   - 改写规则行：
     - 整句包 `<rgb(r,g,b)>{{…}}`；`withLabel` 开启时在句末追加 `【高價】` 或 `【危險】`（英文客户端追加 ` [Value]` / ` [Danger]`）。
     - 有 `min` 时，在原规则前插入 `min|#` 区间的着色规则并把计数加一，低于阈值的数值保持原样。
2. **传言注释**
   - 每次应用时从游戏读取 `endgamemaps`（客户端语言版）和 `worldareas`，以区域 Id 为键拼出 `原文 · 地图名 评级`，调用 `rewriteCells` 改写偏移 227。
   - 不信任数据库里的行号。
   - 评级达到 `colorFrom` 时整条包 `<rgb>`。对话框是否支持富文本需要实测，不支持时降级为纯文本（由应用前的探针决定，结果写进 oplog）。
3. **合并**：移除简中化和 T 标记后，l10n 计划里只剩物价注入会改 dat 名称列，与本功能改的 csd 和 `endgamemaps` 不重叠，不需要新增应用域。

### 界面

原型见文首画布（1440×900，四张画板）。

- 入口：「异界策略」机制页签末尾加一条竖线分隔，再加「游戏内标记」页签。不新增侧栏项。
- 布局：沿用 `.atlas-layout` 左宽右窄。
  - **左栏**：一级 `.seg-btn` 切换「换界石 / 碑牌 / 岛屿传言」（后面带条数）；工具栏放搜索框和预设下拉；二级 `.chip` 用于筛选或选碑牌类型；主体是标记表。
  - **标记表**：
    - 每行显示简中词缀，下方小字是游戏内繁中原文，方便对照游戏。
    - 行内用三个 `.chip` 单选「不标 / 高价值 / 危险」。
    - 换界石行在标记后出现「数值 ≥」输入框。
    - 碑牌行显示「单条 >2.0d」或「仅组合」参考价标签。
  - **碑牌组合**：单独一块「组合价值」面板，每条组合带「标记两条」按钮。
  - **岛屿传言**：评级用 `Select`（S+ 到 D），右侧显示「游戏内显示为」预览，提供「恢复社区评级」。
  - **右栏**：
    - 「游戏内效果」：按客户端语言实时渲染的示意 tooltip 或对话框。
    - 「标记样式」或「注释内容」。
    - 「应用到游戏」：复用 `useGamePatch` 和补丁状态。新增 `.gp-badge.warn`「{n} 项改动未应用」状态。
- 补丁工具页：去掉四个开关，加一行只读的「异界标记」摘要和「在异界策略中修改」按钮。

## 移除清单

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

1. csd 按 stat 描述。同一条描述同时出现在换界石和碑牌上时会一起变色；要区分只能按基底 `.it` 路由（参考原 tier-routing），第一版不做，界面里用说明文字提示。
2. 探险日志对话框对 `<rgb>` 富文本的支持**未证实**，需要在游戏里实测。
3. 赛季更新可能增删岛屿或改列偏移：
   - 应用前先校验 `endgamemaps` 行宽和偏移 227 的内容是否为传言；
   - 不符合时跳过传言注释，并在结果里提示，不中断其他补丁。
4. 修改客户端文件违反 ToS 的风险与现有汉化补丁相同，不因本功能变大。

## 待确认

1. 去掉「用户校准」后，语言工坊保存的校准写不进游戏。工坊是一起下线，还是保留为只读对照？
2. 换界石默认预设先按上面「调研结论」整理，是否需要再参考其他社区来源？

## 验收

- 补丁工具不再出现四个开关。应用后游戏里 T 标记消失，物价与去迷雾不受影响。
- 标记「区域中含有额外(2—3)道深渊」并设「数值 ≥ 3」后应用：游戏内 3 道的换界石整行变为亮金并带【高價】，2 道的保持原色。
- 「荒涼又糟糕……」在对话框里显示为「荒涼又糟糕…… · 白化淺灘 D」；把白化淺灘改评为 S 并开启 S 档变色后，重新应用即可生效（或已按限制 2 降级为纯文本）。
- 修改标记后，异界策略和补丁工具都显示「{n} 项改动未应用」；应用后恢复为「已应用」。
- `npm run typecheck`、`npm test`、`npm run check:data` 通过。界面改动通过 `POT_SHOT` 截图核验简中、繁中、英文三种文案。
