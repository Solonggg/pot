# 通货交换页签加图标

作者：wangjie

日期：2026-09-26

快照：0.5.5（Forbidden Rites），繁中客户端。解包方法见[游戏文件目录地图](game-files-layout.md)。

## 结论

可以做，而且不用改 UI 布局文件，只改文字。

- 通货交换左侧的页签名来自 `data/balance/<语言>/currencyexchangecategories.datc64` 的 Name 列（偏移 8；英文客户端改基准表）。「全部」来自 `clientstrings` 的 `CurrencyExchangeAllCategoryName`。
- 游戏文字原生支持内嵌物品图标：`<<itemvisual:外观Id>>`。游戏自己在 120 处用到，例如：
  - `clientstrings` 里的按钮文字「鑑定 1x<<itemvisual:CurrencyIdentification>>」；
  - 读取提示「Use a <<itemvisual:CurrencyRerollRare>> …」。
- 外观 Id 取自 `itemvisualidentity.datc64` 的 Id，路径是 `CurrencyExchange.Item` → `BaseItemTypes.ItemVisualIdentity` → `ItemVisualIdentity.Id`。
- 所以在页签名前加上 `<<itemvisual:Id>>` 即可，写法与物价注入相同（`rewriteCells` 追加写字符串）。

**未证实**：
- 通货交换页签这个控件是否渲染 `<<…>>` 占位符。按钮文字能渲染是旁证，但仍需进游戏确认。
- 图标的显示尺寸。游戏内嵌图标一般与文字同高。
- 同一张表的名称也用作列表里的分组小标题（如「通貨」「工匠的通貨」），加图标后小标题也会带图标。只改一级分类的 14 行，就不会波及只作子分类的行。

## 页签与图标建议

| 页签 | 分类 Id（行） | 代表物品 | 外观 Id |
|---|---|---|---|
| 全部 | clientstrings `CurrencyExchangeAllCategoryName` | 神聖石 | `CurrencyModValues` |
| 通貨 | Currency（0） | 崇高石 | `CurrencyAddModToRare` |
| 精髓 | Essences（11） | 肉體精髓 | `CurrencyEssenceLife` |
| 譫妄異域 | Delirium（18） | 幻像斷片 | `CurrencyAfflictionSplinter` |
| 裂痕聯盟 | Breach（15） | 裂痕斷片 | `CurrencyBreachShard__` |
| 深淵 | Abyss（48） | 保存良好的顎骨 | `AbyssalBenchTicketWeapon` |
| 阿茲里的神廟 | Incursion（52） | 策匠石 | `CurrencyIncursionDoubleCorrupt` |
| 碎片 | Fragments（5） | 遠古危機碎片 | `PinnacleKey1` |
| 符文 | Runes（37） | 沙漠符文 | `RuneFire` |
| 祭祀 | Ritual（6） | 左旋煉金之兆 | `CurrencyOmenOnAlchemyMaximumPrefixes` |
| 靈魂核心 | SoulCore（40） | 特卡蒂靈魂核心 | `SoulCoreChaos` |
| 魔偶 | Idol（43） | 巨熊魔偶 | `TalismanBear` |
| 未切割的寶石 | UncutGems（44） | 未切割的技能寶石 | `UncutSkillGem` |
| 死境探險 | Expedition（29） | 探險日誌 | `ExpeditionSaga` |
| 寶石 | Gems（50） | 阿特路伊的出血 | `SupportGemAtaluiBloodletting` |

外观 Id 必须逐字一致，包括末尾的下划线（如 `CurrencyBreachShard__`）。

## 实现要点

- 作为补丁工具的一个开关，并入 l10n 计划，与物价注入一样一次写回。
- 按分类 Id 定位行，不写死行号；Id 不存在时跳过该行。
- 先做单行探针：只改「通貨」一行，进游戏确认能显示后再全量启用。

## 探针结果（2026-09-26）

游戏内确认：「通貨」页签与列表分组小标题都正常显示崇高石图标，已按上表补齐 14 个一级分类。「全部」「已擁有」来自 clientstrings，暂未加图标。带图标的页签文字比其他页签小一号，推测是游戏为容纳图标自动缩放；键鼠布局下图标与文字都正常；手柄布局下带图标的页签文字仍偏小。试过给图标外包 `<smaller>{…}` 缩小图标，文字没有恢复，说明缩字不是图标撑高行高所致（原因未查明，可能是手柄布局按含图标的文本整体排版），已回退到不加包裹的写法。

### 探针实现

- 补丁工具新增开关「通货交换页签图标」，走 qol 计划：`desktop/src/main/qol/cx-tab-icons.ts`，`CX_TAB_ICONS` 目前只有 `Currency → CurrencyAddModToRare`。
- 改的表按设置页「客户端语言」选择；繁中客户端改 `traditional chinese/currencyexchangecategories.datc64`。只改数据文件，不碰游戏进程或内存，「还原官方文件」即可撤销。
- 真实表演练：55 行中只有第 0 行变为 `<<itemvisual:CurrencyAddModToRare>>通貨`，表结构不变。
- 确认方法：关闭游戏 → 打开开关 → 应用 → 进游戏打开通货交换，看「通貨」页签前是否出现崇高石图标。能显示就补齐上表其余页签；显示成原样的 `<<…>>` 文字则说明页签控件不渲染占位符，撤销该开关。
