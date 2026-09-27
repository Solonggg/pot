# 异界地图重点标记：光柱与提示框（2026-09-27 调研）

目标：在游戏的异界地图界面标出玩家指定的地图种类（如河畔），加光柱并在提示框里显示备注。结论来自 0.5 Steam 客户端解包文件；进游戏实测前均为文件层面结论。

## 地图节点由哪些数据决定

`data/balance/endgamemaps.datc64`（每行一种地图，行长 241，列偏移与社区 schema 一致）：

| 偏移 | 列 | 说明 |
|---|---|---|
| 0 | WorldArea → `worldareas` | 区域 Id（如 `MapRiverside`）与地图名（worldareas 偏移 8，本地化） |
| 32 | FlavourText | 提示框和放换界石窗口里的橙色风味文字（本地化，如「奔騰的水流威脅著要改動地貌。」） |
| 60 | MapPin → `endgamemappins` | 未完成时的图钉 |
| 76 | Decorations → `endgamemapdecorations` | 地图种类的装饰模型（如 `Riverside01.ao`） |
| 108 | CorruptedPin | 腐化后的图钉 |
| 132 | MapPinCompleted → `endgamemappins` | 完成后的图钉 |
| 227 | 岛屿传言文本 | 见 [expedition-rumours.md](expedition-rumours.md) |

- 同一种地图的所有节点共用一行，标记按地图种类生效，不能只标单个节点；生物群系随节点位置变化，与地图种类无关。
- 173 行里，未完成 / 已完成图钉都是 `DefaultMap` 的普通地图 92 种（区域 Id 以 `Map` 开头，排除 `_Quest`、藏身处、城塞），写入 `game.db` 的 `atlas_map`。
- 异界塔用 `MapPin=DefaultTower`、`MapPinCompleted=CleansedTower`，完成后换样子即靠这两列。

## 光柱

`endgamemappins` 每行按状态引用 `miscanimated`（再指向 `.ao`）：Unavailable / Available / Active / Failed / Complete，另有 HighlightEPK 等字符串。

- 普通图钉 `DefaultMap`：`endgamemap_pin_available_01.ao`（蓝色硬币）、`endgamemap_pin_complete_01.ao`（绿色硬币）。
- 城塞图钉 `IronCitadel`：Available = `CitadelBeaconEndgameMap_pin_available_01.ao`，模型带 `grp_lightbeam3` 光柱面，材质 `lightbeam_Blue.mat`；Active 为黄色、Complete 为绿色。Unavailable 是城塞建筑模型 `EzomyteCitadelMap_pin_01.ao`，不能直接给普通地图用。
- 异界塔的橙色光柱：塔图钉 `endgamemap_towerpin_available_01.ao` 以 `AttachedAnimatedObject` 挂 `Metadata/Effects/Environment/EndGame_World_Map/Tower/TowerAvailable_BeaconFX.ao`。

方案（只在未完成时显示光柱）：在 `endgamemappins` 末尾追加一行，未完成各状态指向城塞光柱图钉的 `miscanimated` 行，Complete 指向普通完成图钉；把重点地图那一行的 `MapPin` 改为新行，`MapPinCompleted` 保持 `DefaultMap`。不新增文件，只改两张表。光柱颜色受限于现成图钉，只做开关。

备选（已放弃）：在地图装饰 `.ao`（如 `Riverside01.ao`，`extends "Metadata/FmtParent"`）加 `AttachedAnimatedObject { attached_object = "<root> …/TowerAvailable_BeaconFX.ao" }`，写法同燃烧巨石 `SacredFlame01.ao`；但装饰不区分完成状态，打完仍会有光柱。92 种里 5 种（三座闸门、奥尔巴拉渡口、天选之所）没有独立装饰。

## 提示框文字

- 标题：`worldareas` 本地化 Name。计划改为 ★ + 亮绿色（同【高價】词缀 77,255,106）；需实测标题是否支持 `<rgb(…)>{{…}}`，以及改名是否影响进入地图时的区域名等其他位置。
- 备注：插在 `endgamemaps` 本地化 FlavourText 前面；该表已由岛屿传言改写，共用同一套 datc64 改写。
- 放换界石的窗口同样显示地图名与风味文字。

## 待实测

- 光柱高度、迷雾中是否可见；完成后是否换回普通图钉。
- 标题与风味文字是否支持变色；不支持时只加 ★，不写颜色代码。
- 异界搜索框输入 ★ 能否高亮全部重点地图。
