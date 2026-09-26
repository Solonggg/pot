# 岛屿传言与地图对照

作者：wangjie

日期：2026-09-26

快照：Forbidden Rites 赛季，Steam 客户端，index sha256 `cd43745c…a610a`。解包方法见[游戏文件目录地图](game-files-layout.md)。

## 结论

- 在「世界地图 > 未知海域」用探险日志探索时，弹窗「島嶼傳言」会列出几条隐晦文本，每条对应一张具体地图。
- 这组对应关系**写在游戏数据里，可以自动推导，不需要手工维护**：
  - 传言文本在 `data/balance/endgamemaps.datc64` 行内偏移 227 的字符串列。英文版和 `traditional chinese/` 版同行同列。
  - 同一行偏移 0 是外键（行号），指向 `worldareas.datc64`。
  - `worldareas` 偏移 0 是区域 Id，偏移 8 是地图名。
  - 所以「传言 → 地图」就是 `endgamemaps.row[227] → worldareas[endgamemaps.row[0]].Name`。
- 同一行偏移 24 和 32 是地图风味描述，例如「生命在層層白骨之上翻湧流動。」，就是地图悬浮框里的那行橙色文字。
- 偏移 218 在部分行里也指向传言文本（如第 142 行），用途**未证实**，注入时只改 227。
- 目前共 20 条传言，与社区速查图的 20 组一一对应。
- 评级（S+ 到 D）来自社区速查图，属于主观攻略数据，游戏里没有，需要允许用户修改。

## 对照表

「国服译名」取自社区速查图，那张图用的是国服客户端译名，与繁中客户端的地图名不同，可以作为搜索别名。

| 行 | 区域 Id | 繁中地图名 | 国服译名 | 英文地图名 | 繁中传言 | 英文传言 | 社区评级 |
|---:|---|---|---|---|---|---|---|
| 83 | MapUberBoss_JadeCitadel | 翠玉群島 | 青玉群岛 | The Jade Isles | 瘋狂酋長…… | Crazed Chieftain... | S+ |
| 154 | ExpeditionLogBook_Heath | 殞空荒原 | 天陨荒原 | Moor of Fallen Skies | 殞落群星…… | Fallen stars... | S+ |
| 159 | ExpeditionLogBook_Tundra | 寒風峭壁 | 凛风悬崖 | Frigid Bluffs | 冷如寒冰…… | Cold as ice... | A+ |
| 144 | ExpeditionSubArea_OlrothBoss | 幽隱島嶼 | 无名之岛 | Obscure Island | 墮落的起源…… | Origin of the fall... | A |
| 143 | ExpeditionSubArea_UhtredBoss | 隱密神廟 | 静谧神庙 | Secluded Temple | 飲星者…… | Stardrinker... | A |
| 155 | ExpeditionLogBook_Peninsula | 崎嶇半島 | 乱石半岛 | Craggy Peninsula | 無盡懸崖…… | Endless cliffs... | A |
| 160 | ExpeditionLogBook_Wastes | 焦灼孤島 | 焦灼小岛 | Scorched Cay | 硫酸！ | Sulphite! | A |
| 151 | ExpeditionLogBook_Basin | 靜滯盆地 | 死水盆地 | Stagnant Basin | 沒東西可喝…… | Nothin' to drink... | A |
| 78 | MapUniqueLake | 破裂迷湖 | 千裂泽 | The Fractured Lake | 映照水域…… | Reflective waters... | A |
| 47 | MapUniqueCastaway | 漂流者之所 | 颠沛领域 | Castaway | 閃光的未必是金…… | All that glitters... | A |
| 127 | ExpeditionLogBook_Atoll | 貧瘠環礁 | 贫瘠环礁 | Barren Atoll | 有點可疑…… | Somethin' fishy... | B+ |
| 142 | ExpeditionSubArea_VoranaBoss | 哀泣崖壁 | 恸哭悬崖 | Mournful Cliffside | 最後倒下者…… | The last to fall... | B |
| 141 | ExpeditionSubArea_MedvedBoss | 蔓延叢林 | 蔓生丛林 | Sprawling Jungle | 圓環的終點…… | End of the circle... | B |
| 152 | ExpeditionLogBook_Digsite | 廢棄挖掘場 | 掘尸遗迹 | Exhumed Ruins | 未知的遺跡…… | Unknown ruins... | B |
| 158 | ExpeditionLogBook_Tropical | 蓊鬱群島 | 笼葱海岛 | Lush Isle | 野性自由遊蕩…… | Wild roaming free... | B |
| 57 | MapUniqueMerchant03_Raft | 禪意時刻 | 顿悟时刻 | Moment of Zen | 好人一個…… | A good fellow... | C |
| 48 | MapUniqueUntaintedParadise | 純淨樂園 | 纯净乐园 | Untainted Paradise | 近乎天堂。 | Almost paradise. | C |
| 157 | ExpeditionLogBook_Reef | 白化淺灘 | 褪色浅滩 | Bleached Shoals | 荒涼又糟糕…… | Bleak and awful... | D |
| 153 | ExpeditionLogBook_Gully | 滑塌溪谷 | 脱落沟壑 | Sloughed Gully | 至少很乾燥…… | It's dry at least... | D |
| 156 | ExpeditionLogBook_Prairie | 闊牧遼原 | 牧野荒原 | Grazed Prairie | 溫暖但危險…… | Warm but risky... | D |

## 复核方法

1. 按[游戏文件目录地图](game-files-layout.md)解包 `data/`。
2. 在英文和繁中的 `endgamemaps.datc64` 里读取偏移 227 的非空字符串列；用偏移 0 的行号去查 `worldareas.datc64`，取偏移 0（Id）和 8（Name）。
3. 新赛季如果增删了岛屿，行号会变，但「区域 Id → 传言」的关系不变。注入时应以区域 Id 为键，不能写死行号。
