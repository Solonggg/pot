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
- 173 行不都是会出现在异界上的地图。`endgamemaplocations`（偏移 0 → endgamemaps，偏移 20 为可生成的生物群系数组）列出异界随机生成时可用的地图；群系非空、且图钉为普通地图（`DefaultMap`）、异界塔（`DefaultTower`）、传奇地图（`UniqueMap*`，商人营地除外）或隐藏地图（`HiddenSandstorm/Mansion/Vault`）的共 103 张，写入 `game.db` 的 `atlas_map`。三座闸门、天選之所等任务区域不在生成池里，藏身处、商人营地、城塞、玩法枢纽和探险日志岛屿不收（2026-09-27 按实际地图池修正，原先只按图钉筛出 92 张，漏了异界塔、传奇与隐藏地图，并误收了任务区域）。
- 两张不同地图在繁中客户端同名「堡壘」：Fortress（頭目 被遺忘的囚犯．帕拉薩）与 Bastille（頭目 霜禍．維納），游戏数据如此，界面带英文名区分。
- 异界塔用 `MapPin=DefaultTower`、`MapPinCompleted=CleansedTower`，完成后换样子即靠这两列。

## 光柱

`endgamemappins` 每行按状态引用 `miscanimated`（再指向 `.ao`）：Unavailable / Available / Active / Failed / Complete，另有 HighlightEPK 等字符串。

- 普通图钉 `DefaultMap`：`endgamemap_pin_available_01.ao`（蓝色硬币）、`endgamemap_pin_complete_01.ao`（绿色硬币）。
- 城塞图钉 `IronCitadel`：Available = `CitadelBeaconEndgameMap_pin_available_01.ao`，模型带 `grp_lightbeam3` 光柱面，材质 `lightbeam_Blue.mat`；Active 为黄色、Complete 为绿色。Unavailable 是城塞建筑模型 `EzomyteCitadelMap_pin_01.ao`，不能直接给普通地图用。
- 异界塔的橙色光柱：塔图钉 `endgamemap_towerpin_available_01.ao` 以 `AttachedAnimatedObject` 挂 `Metadata/Effects/Environment/EndGame_World_Map/Tower/TowerAvailable_BeaconFX.ao`。

第一版（已放弃）：追加一行图钉，未完成各状态指向城塞光柱图钉。实测只有「未到达」状态显示白色光柱，可到达、选中时没有光柱，且颜色太淡（2026-09-27 进游戏验证）。

第二版（已放弃）：复制原图钉各未完成状态的 `.ao`，挂异界塔的 `TowerAvailable_BeaconFX.ao`。实测完全不显示光柱：塔的橙色光柱是塔模型自带的网格（`EGM_TowerBeacon12` + `TowerAvailable.mat`），这个特效只是塔顶的粒子。新增文件本身已正确写进游戏（按路径哈希注册，`pot-bundle list` 列不出，`extract` 按路径能取到）。

第三版（已放弃）：新增只有光柱的模型（城塞光柱网格 + 橙色 `lightbeam_Ezomyte.mat`，硬币透明），以 `<root>` 挂到各状态图钉上。实测仍完全不显示，挂载方式本身可能不生效。

第四版（已修正）：普通图钉换成城塞光柱图钉网格 `CitadelBeaconEndgameMap_pin_02.fmt` + 白色光柱。实测未腐化区域的河畔出现「城塞底座 + 淡白光柱」，腐化区域（异界上的紫色区域）的河畔不变——腐化区域的节点用 `endgamemaps` 偏移 108 的 `CorruptedPin`，当时只换了偏移 60。前几版在紫色区域看不到效果，也有这个原因。

城塞的闪电光柱来自各城塞的未到达图钉（如 `FarudinCitadelMap_pin_01.ao`）：网格 `CitadelPins/*CitadelMap_pin_01.fmt` 的三片光柱面用 `lightbeam_{Ezomyte,Farudin,Vaal}.mat` 与对应 `_Secondary`，并以 `<root>` 挂 `Citadel_Themes/*/{主题}_midline.ao`（粒子）和一个音效，不是单独的特效。三种颜色由材质的 Color Look Up RGB 曲线决定：钢铁城塞 Ezomyte 为冷色蓝白（粒子 cold_midline），青铜城塞 Farudin 为橙色（R 满、G 0.14–0.48、B 0，粒子 loopbolts 闪电），岩石城塞 Vaal 偏红。第五版照搬了钢铁城塞，实测为蓝白光柱，已改为青铜城塞。

现行方案（只在未完成时显示光柱，2026-09-27 第五版）：
- 重点地图的「未完成图钉」（偏移 60）和「腐化图钉」（偏移 108）各复制一份，未完成各状态的 `.ao` 复制为 `pot_marked_*.ao`：带标准硬币（`MapCoin01_*`）的直接照搬青铜城塞未到达图钉（网格、三片橙色光柱材质、闪电粒子，不挂音效），硬币保留原状态的颜色（未到达白、可到达蓝、选中黄）；没有标准硬币的图钉挂只有光柱的模型 `pot_marked_beam.ao`（同样的城塞光柱，硬币透明）。
- 光柱颜色（2026-09-27 第六版，全局一个颜色，暂为亮绿 77,255,106）：以青铜城塞的 `lightbeam_Farudin.mat` / `lightbeam_Farudin_Secondary.mat` 为模板生成 `pot_marked_lightbeam.mat` / `pot_marked_lightbeam_secondary.mat`（新文件，UTF-16 LE 无 BOM 的 JSON），只改 `Channel_LookUpColor` 的 `Color Look Up RGB` 曲线（在原文上只替换 R/G/B 三条曲线的 value 数字，其余字节不动，浮点一律带小数点；第一次整体 JSON 重新序列化把 `0.0`/`500.0` 写成 `0`/`500`，实测光柱消失、只剩闪电）：目标色最大的通道用原 R 曲线（主色：中段 0.85、之后满值），其余通道用原 G 曲线（缓升，归一化）乘以目标分量；透明度曲线、`Final Color Multiplier`、贴图不动。闪电粒子不改，仍是青铜城塞的橙色。第五版（原色橙色闪电光柱）已实测：普通区域的河畔显示橙色闪电光柱。
- 新文件走 sidecar 的 additions（按路径哈希注册，`pot-bundle list` 列不出，`extract` 按路径能取到）。
- `miscanimated` 末尾追加对应行（Id 前缀 `PotMarked`，HASH32 另取不重复值），`endgamemappins` 末尾追加复制出的图钉行（完成状态不动）。
- 重点地图在 `endgamemaps`（英文与客户端语言版）的 `MapPin`、`CorruptedPin` 改为新行，`MapPinCompleted` 不动，打完后换回普通完成图钉。
- 异界塔（`DefaultTower`）未完成时本来就有光柱，不再处理。
- 玩法区域（2026-09-27 第七版）：有光柱时把布局表 `endgamemapatlas` 里覆盖图钉为 `Ritual` / `Breach` / `Abyss` / `Delirium` / `Incursion` 的格子（约 186 格）置空（偏移 104，16 字节全 0xFE），节点退回地图自己的图钉，光柱的显示逻辑与普通区域一致。先驱者城区不处理。

备选（已放弃）：在地图装饰 `.ao`（如 `Riverside01.ao`，`extends "Metadata/FmtParent"`）加 `AttachedAnimatedObject { attached_object = "<root> …/TowerAvailable_BeaconFX.ao" }`，写法同燃烧巨石 `SacredFlame01.ao`；但装饰不区分完成状态，打完仍会有光柱。92 种里 5 种（三座闸门、奥尔巴拉渡口、天选之所）没有独立装饰。

## 提示框文字

- 标题：`worldareas` 本地化 Name，改为 `<rgb(77,255,106)>{★地图名 备注}`（单层花括号），已实测显示为亮绿。备注接在地图名后，不再插进风味文字（2026-09-27 画布评论）。
- 放换界石的窗口同样显示地图名。

## 实测结果（2026-09-27）

- 标题 `<rgb(77,255,106)>{★河畔}` 在异界提示框里显示为亮绿「★河畔」；风味文字前的亮绿备注正常显示。
- 城塞光柱图钉方案只在未到达时显示淡白光柱；挂异界塔光柱特效、挂自建橙色光柱模型的方案都完全不显示。
- 现行方案（第六版）实测成功：普通区域的河畔显示亮绿光柱 + 橙色闪电。新增的 .mat 材质文件可以被游戏加载，前提是保持原文的浮点格式。
- 第七版实测成功：布局表格子置空后，祭祀紫色区域的河畔也显示光柱。

## 已知限制

- 玩法区域的格子置空覆盖图钉后，区域里所有节点的玩法主题图钉（祭祀、裂隙、深渊、迷雾、神庙）都变成普通硬币，不只是重点地图。
- 先驱者城区（`PrecursorMap` / `PrecursorNotable`）、燃烧巨石、陨石坑仍用共用图钉，重点地图在这些格子上没有光柱。

## 特殊区域（2026-09-27 调研）

跟地图种类挂钩的图钉只有两列：`endgamemaps` 偏移 60（未完成）和 108（腐化）。玩法区域的图钉来自异界固定布局表 `data/balance/endgamemapatlas.datc64`（1242 行，每行一个节点格子），格子上的 `MapPin` 列覆盖该格节点的图钉，与格子里随机到哪种地图无关：

| 格子 MapPin | 格子数 |
|---|---|
| 空（用地图自己的图钉） | 188 + 固定地图格若干 |
| `PrecursorMap` / `PrecursorNotable` / `PrecursorGate` | 687 / 137 / 3 |
| `Ritual`（带 `RitualLocusts` 装饰） | 44 |
| `Incursion` | 38 |
| `Delirium` | 37 |
| `Abyss` | 35 |
| `Breach` | 32 |

| 区域 / 节点 | 图钉 | 按图钉加光柱 |
|---|---|---|
| 普通、净化（Sanctified）、辐照（Irradiated） | 地图自己的 `MapPin`（净化只有塔有专用图钉 `CleansedTower`） | 可以（普通已实测，净化、辐照待实测） |
| 腐化区域 | 地图自己的 `CorruptedPin`：普通地图 87 张共用 `CorruptedMap`，传奇与隐藏地图各有专用行 | 可以（已替换，待实测） |
| 祭祀：虚无之核（`CruxofNothingness`）影响的紫色区域 | 格子覆盖为 `Ritual` | 按图钉不行；第七版置空格子后可以（均已实测） |
| 裂隙、深渊、迷雾、神庙区域 | 格子覆盖为 `Breach` / `Abyss` / `Delirium` / `Incursion` | 同上，第七版置空格子后可以（待实测） |
| 探险 | `Expedition` / `ExpeditionNotable`（模型直接用迷雾的），布局表里没有格子引用 | 不行 |
| 先驱者城区 | 格子覆盖为 `PrecursorMap` / `PrecursorNotable` | 不行 |
| 燃烧巨石、陨石坑 | 共用 `BurningMonolith` / `MeteorImpact` | 不行 |

- 玩法图钉的模型和普通图钉同构：硬币 `EGM_MapPin01Shape` 加三片光柱面 `loftedSurfaceShape4–6`，可到达时是蓝光柱、未到达时透明。
- 唯一跟地图种类挂钩、并且在所有区域都显示的是地图装饰：`endgamemaps` 偏移 76 → `endgamemapdecorations`（如 `MapRiverside` → `Riverside01.ao`，纯 FixedMesh）。103 张地图里 97 张各有一行独立装饰，没有共用；缺装饰的 6 张是 5 座异界塔（失落之塔、高山山脊、沉溺尖塔、平顶荒漠、绝壁，本身就有光柱）和奥尔巴拉渡口。
- 装饰 `.ao` 可以用 `AttachedAnimatedObject` 挂模型：`VoidReliquary01.ao` 挂粒子，`SacredFlame01.ao` 挂整张 FixedMesh 图钉 `Maps_HubWaypoint_01.ao` 并带位移、缩放。第三版挂载失败时，看的节点正好在紫色区域，所以挂载本身未必无效。
- 装饰不区分节点状态：打完后仍显示。装饰表其余列是摆放参数（距离、数量、旋转 ±10°），没有完成状态相关的列。`.ao` 脚本能读任务标记（`IfLeagueQuestFlagSet`），没有找到读取节点完成状态的办法。
- 保留「未完成才显示」的办法（已采用，见现行方案第七版）：把玩法区域格子的 `MapPin` 置空，节点退回地图自己的图钉，重点地图就走现行的未完成 / 腐化图钉光柱。代价是这些格子里所有节点（不只是重点地图）都失去玩法主题的图钉模型（如裂隙图钉挂的 `MapPin_Breach.ao` 特效），变成普通硬币；区域底色和内容图标不在图钉里，不受影响。第七版实测：紫色区域的河畔已显示光柱。

## 待实测

- 打完后光柱是否消失；腐化区域、传奇与隐藏地图的光柱尚未单独验证。
- 裂隙、深渊、迷雾、神庙区域的光柱（第七版，与紫色区域同一机制）。
- 异界搜索框输入 ★ 能否高亮全部重点地图。
