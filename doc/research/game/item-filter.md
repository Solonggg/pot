# 物品过滤器（2026-09-27 调研）

目标：在「工具」下新增过滤器页，自定义一批过滤器（至少剧情阶段、异界升级、异界后期、速刷），随时调整、一键写进游戏，并支持语音包。

来源：官方过滤器语法页 https://www.pathofexile.com/item-filter/about（PoE1 / PoE2 共用，标 PoE2-only 的条件为二代专有）；PoE2 0.5 Steam 客户端 `data/balance/commands.datc64` 与 `clientstrings.datc64`；本机 `Documents/My Games/Path of Exile 2` 目录。

## 作用

过滤器决定地上掉落物品的显示：隐藏不要的物品，按规则改标签的文字、边框、背景颜色和字号，在小地图上加图标，在物品上方加光柱，掉落时播放提示音或自定义语音。它只影响显示，不影响掉落本身。

## 文件与加载

- 目录：`%USERPROFILE%/Documents/My Games/Path of Exile 2/`，扩展名 `.filter`，UTF-8 文本（本机文件为 UTF-8 无 BOM、CRLF 换行）。
- 选择：选项 → 游戏 → 物品过滤器下拉，列出该目录下的 `.filter` 和官网订阅的在线过滤器；旁边有「重载」按钮（`OptionsReloadItemFiltersButton`）。当前选择写在 `poe2_production_Config.ini` 的 `item_filter=`（本机为 `自定义过滤器.filter`），加载成功后写 `item_filter_loaded_successfully=`。
- 聊天命令（`commands.datc64`）：
  - `/itemfilter 名称`：按名称立即切换到某个过滤器。
  - `/reloaditemfilter`：重新读取当前过滤器文件。
- 在线过滤器：官网订阅的过滤器下载到 `OnlineFilters/`，文件名是官网 Id（如 `4M8nNjuJ`），文件头带 `#name:`、`#version:`、`#realm:poe2` 等信息。本机订阅了剑影流心 2.异界、3.进阶、4.速刷、5.打宝四份和 NeverSink 两个严格度，已经是「按阶段一批过滤器」的用法。
- 声音音量另有全局设置：`[SOUND] item_filter_sound_volume2`。

## 语法要点

- 由 `Show` / `Hide` 块组成，自上而下匹配，物品命中第一个块即停止；块内的多个条件须同时满足。块末加 `Continue` 则命中后继续往下匹配（用于叠加样式）。
- `Import "文件.filter"`（可加 `Optional`）把另一个过滤器文件的内容并入，可用来共用公共段落。
- 常用条件：`Class`（物品类别，英文，如 `"Stackable Currency"`）、`BaseType`（基底名，英文）、`Rarity`、`ItemLevel`、`AreaLevel`（按掉落区域等级区分阶段）、`Quality`、`Sockets`、`StackSize`、`WaystoneTier`、`UnidentifiedItemTier`、`Corrupted`、`Identified`、`Width` / `Height` 等；比较符 `= ! != < <= > >= ==`（`==` 为全字匹配）。
- 动作：
  - 标签：`SetTextColor` / `SetBorderColor` / `SetBackgroundColor`（RGB 加可选透明度）、`SetFontSize`（1–45）。
  - 小地图图标：`MinimapIcon 大小(0–2) 颜色 形状`，颜色 11 种（Red、Green、Blue、Brown、White、Yellow、Cyan、Grey、Orange、Pink、Purple），形状 12 种（Circle、Diamond、Hexagon、Square、Star、Triangle、Cross、Moon、Raindrop、Kite、Pentagon、UpsideDownHouse）。
  - 光柱：`PlayEffect 颜色 [Temp]`，`Temp` 为只在掉落时出现。
  - 声音：`PlayAlertSound 编号(1–16) 音量(0–300)` 播放内置提示音；`CustomAlertSound "路径" 音量` 播放自定义文件（覆盖内置提示音，多个文件用分号分隔则随机播放一个）；`CustomAlertSoundOptional` 在文件不存在时忽略；`DisableDropSound` 关掉物品落地声。
- 名称用英文：本机剑影流心的过滤器在中文客户端下 `BaseType`、`Class` 一律写英文名，能正常加载。`game.db` 的 `item.base_type_en` 与 `item_class.name_en` 可直接用。写错名称时游戏报 `No {0} found matching "{1}"`，整个过滤器加载失败。

## 语音包

- 语音包就是过滤器目录下的一个子目录，放若干 `.mp3`；过滤器里写相对路径，如 `CustomAlertSound "剑心音效/神圣石.mp3" 300`。
- 本机 6 个目录（`剑心.默认音效` 为空）：

| 目录 | 文件数 | 命名体系 |
|---|---|---|
| 剑心音效 | 149 | 剑心 |
| 音效 | 153 | 通用 |
| 可爱妹妹版音效 / 小结巴版音效 / 抖音呆哈拿音效 / 温柔姐姐版音效 | 各 151 | 通用（与「音效」同名，只少 2 个） |

- 同一体系内文件名一致，换语音包只需改目录前缀；两套体系之间只有 81 个同名（如 神圣石、卡兰德的魔镜），其余名称不同（如 剑心「先祖秘藏日志」对通用「先祖密藏日志」，剑心按「超级 / 高级 / 稀有」分档，通用按「高阶 / 完美」分档）。
- 文件名是中文物品名或档位名，不带编号，可以按名称匹配：Pot 定义自己的声音槽位（如「神圣石」「传奇装备」「高价通货」），每个槽位按名称到所选语音包里找文件，找不到时退回内置提示音（`CustomAlertSoundOptional` + `PlayAlertSound` 兜底）。

## 现有过滤器怎么做深

拆解了三份：本机 `自定义过滤器.filter`（剑影流心，221 块）、剑心四个阶段的在线版（2.异界 / 3.进阶 / 4.速刷 / 5.打宝）、NeverSink 4 级严格（`OnlineFilters/nN3jOauR`，约 590 块）。

剑心（逐物品写规则）：
- 按物品种类分段：全局通货、插槽通货、品质通货、神庙、高价传奇、咒符、药剂、碎片、精华、液化情感、催化剂、预兆、深渊、增幅器（符文 / 灵核 / 雕像）、先祖秘藏（探险）、技能宝石、地图、升华（试炼）、珠宝、全局装备、开荒装备、全局配置。
- 价值档位靠配色：红底黄字 > 粉 > 紫 > 橙 > 绿（背景与边框同色、白字），再往下是黑底彩字；通货用星形小地图图标、装备用菱形，高档图标大小 0、低档 1；每档配同色光柱，大部分块带专属语音。
- 细分手段：`StackSize`（崇高石 ≥ 3、金币 ≥ 1000、维金 ≥ 1000）、`AreaLevel`（知识卷轴 < 20、开荒装备 < 40 / < 20）、`Sockets` 按双手 3 孔 / 单手 2 孔分类别、`Quality`（咒符 ≥ 21、药剂 ≥ 25、装备 ≥ 25）、`ItemLevel ≥ 82` 的热门底材、`UnidentifiedItemTier`、`Identified True` + `HasExplicitMod >= 2 "词缀名"…`、`TwiceCorrupted` / `IsVaalUnique` / `Mirrored`、遗物按 `Width` / `Height`、宝石按 `BaseType "Uncut Skill Gem (Level 20)"`。
- 四个阶段版本规则完全相同（各 221 块），只有 68 块在显示与隐藏之间切换：阶段越后隐藏的低价通货、开荒装备、低级宝石越多。

NeverSink（分层分档）：
- 目录 37 段，顺序即优先级：金币 → 特殊底材 → 超品质 / 超孔 → 已鉴定词缀 → 稀有装饰层 → 经济底材 → 未鉴定词缀阶级 → 药剂 / 咒符 → 普通魔法装备 → 隐藏层 → 稀有装备 → 隐藏层 → 新赛季未知物品 → 符文灵核 → 珠宝 → 遗物 → 宝石 → 换界石 → 通货（开荒例外 / 常规分档 / 情感 / 催化剂 / 精华 / 预兆）→ 类地图物品 → 传奇（T1–T4 与例外）→ 碎片石板 → 试炼 → 剩余通货 → 开荒（回收、药剂换代、稀有按防御类型与武器类别、魔法小件）→ 兜底显示未知物品。
- 每类物品预先分成 S / A / B / C / D / E 档（块注释 `$type->currency $tier->b`），一档一套样式；严格度只决定哪些档被隐藏。
- `AreaLevel` 把开荒（≤ 64）与异界（≥ 65）放进同一文件：金币按区域调堆叠门槛，药剂按区域换代并隐藏旧的，未切割宝石等级门槛随区域升高。
- `Continue` 做装饰层：先给命中物品加边框或字号，再继续匹配后面的分档规则。
- 最后一条显示所有未归类物品（粉色五边形），新赛季出现的新物品不会被误藏。

## 对 Pot 过滤器页的结论

- 规则模型：规则 = 条件 + 档位；一批过滤器共用同一套规则和顺序，每份只存每条规则的档位或隐藏（剑心的阶段差异就是这种形式）。多物品分档的类别（精华、情感、催化剂、预兆、骨骸、符文灵核、血脉宝石、石板、传奇等）做成分档组，每份只选显示下限。
- 档位配色沿用剑心：S 红、A 粉、B 紫、C 橙、D 绿、E 黑底原色，另有弱化与隐藏。档位名称：S 顶级、A 稀有、B 高价、C 中价、D 常用、E 普通。
- 评审已定（2026-09-27）：
  - 分档组按 Pot 预设分档，暂不接实时物价。
  - 不做按构筑选武器类别和防御类型的开荒规则。
  - 任务物品单独成组放在最前：`Class "Quest Items"`、`Class "Instance Local Items"`（剧情阶段 S，其余 A），试炼钥匙 `BaseType "Bronze Key" "Silver Key" "Gold Key"`（A）。剑心与 NeverSink 都把任务物品单独放在前面并加最大字号和光柱。
  - 规则详情尽量开放：条件可改比较符和值、可删、可添加（基底、类别、稀有度、物品等级、区域等级、掉落等级、堆叠、品质、孔数、换界石阶级、宝石等级、未鉴定词缀阶级、已鉴定、词缀、词缀数量、腐化、双重腐化、瓦尔传奇、镜像、附魔、宽高、护甲、闪避、能量护盾）；样式默认跟随档位，可逐条改写文字、边框、背景颜色、字号、小地图图标大小颜色形状、光柱颜色与时机、语音、音量、落地声，可恢复档位样式；分档组可逐项改档。
  - 不开放新建规则。

- 应用：把每份过滤器写成目录下的独立文件（如 `Pot-剧情阶段.filter`），不动用户自己的过滤器和在线过滤器。游戏内用下拉或 `/itemfilter Pot-剧情阶段` 切换；覆盖正在使用的那份后，需要在游戏里点「重载」或输入 `/reloaditemfilter` 才生效。
- 一批过滤器共用同一套分类规则，每份只存差异（哪些档位显示、隐藏，样式与声音），便于同时调整。
- 规则里的物品名称从 `game.db` 取英文名写入，界面显示中文。

## 待验证

- `/itemfilter` 能否接受中文或带空格的文件名；不能时文件名改用英文（如 `Pot-Story`）。
- 过滤器文件被外部改写后，游戏是否会自动重载。
