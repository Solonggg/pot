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

## 对 Pot 过滤器页的结论

- 应用：把每份过滤器写成目录下的独立文件（如 `Pot-剧情阶段.filter`），不动用户自己的过滤器和在线过滤器。游戏内用下拉或 `/itemfilter Pot-剧情阶段` 切换；覆盖正在使用的那份后，需要在游戏里点「重载」或输入 `/reloaditemfilter` 才生效。
- 一批过滤器共用同一套分类规则，每份只存差异（哪些档位显示、隐藏，样式与声音），便于同时调整。
- 规则里的物品名称从 `game.db` 取英文名写入，界面显示中文。

## 待验证

- `/itemfilter` 能否接受中文或带空格的文件名；不能时文件名改用英文（如 `Pot-Story`）。
- 过滤器文件被外部改写后，游戏是否会自动重载。
