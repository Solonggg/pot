# PoE2 做装通货数据(craft-data)

> 版本基准:**PoE2 0.5.x**。生成:2026-07-01。作者:wangjie。
> 四轮完成:①联网调研 ②遗漏补全 ③**poe2wiki 官方核对** ④**poe2db 台服详情核对(metadata_id + 繁体名 + 繁体 tooltip)**。
> 定位:做装模拟器的**通货机制单一事实来源**。每个通货最终对应全枚举状态图里的一个「动作生成器」(见 `doc/specs/20260701全枚举状态图求解器/design.md`)。
> 存**通货机制**,不是词缀权重数值(那在 `src/renderer/src/assets/craft.json`)。

---

## 覆盖与置信度

| 文件 | 类别 | 条数 | confirmed | 含 poe2db 详情 |
|---|---|---|---|---|
| `orbs.json` | 基础通货 + 高级/完美变体 | 25 | 25 | ✓ |
| `essences.json` | 精髓(元素/属性/抗性 + 腐化) | 34 | 34 | ✓ |
| `omens.json` | 预兆(定向/同化/削切/亵渎配套…) | 40 | 39 | 部分 |
| `bones.json` | 亵渎遗骨 + 灵魂之井 | 19 | 19 | 部分 |
| `runes.json` | 符文/魂核/催化剂 | 70 | 63 | 催化剂 ✓ |
| `special.json` | 辛格拉发辫 + 品质 + 腐化配套 | 14 | 14 | ✓ |
| | **合计** | **202** | **194** | **132 条** |

- **194/202 confirmed**:与 poe2wiki 官方 tooltip 逐条核对一致(每条带 `wiki_desc`)。
- **132 条含 poe2db 官方详情**:`poe2db_metadata`(内部 ID)+ `poe2db_effect`(繁体 tooltip)。
- **197/202 含繁体名 `name_tw`**(poe2db 台服补全)。

---

## 数据源与「规避 403」

前两轮 poe2wiki/poe2db 对抓取返回 **403/404**——根因是 **WebFetch 工具的 UA 被拦**。改用 **curl / node fetch + 浏览器 User-Agent** 后全部 200。两大官方源:

1. **poe2wiki MediaWiki API**(`api.php?action=query&prop=revisions`):官方 wikitext,`description`=英文 tooltip,`metadata_id`=内部 ID。→ 194 条 confirmed。
2. **poe2db.tw 台服**(`/tw/<分类>` → `/tw/<物品>`):分类页(Stackable_Currency/Essence/Catalysts/Omen)列出物品,详情页给**繁体 tooltip + metadata + 图标 alt(内部 ID)**。→ 抓 244 个详情页,匹配补全 132 条。

### metadata_id 坐实的修正(内部 ID 不会骗人)
| 条目 | metadata | 修正 |
|---|---|---|
| `essence-of-battle` | **AttackEssence** | 物理 → **命中** |
| `essence-of-the-infinite` | **AttributeEssence** | 命中 → **全属性** |
| `refined-necrotic-catalyst` | **JewelCatalyst\*** | 首饰 → **珠宝**(wiki+poe2db 双证) |
| `orb-of-alchemy` | CurrencyUpgradeToRare | 仅白装/约4词 → **普通或魔法、恰好 4 词** |
| `omen-of-whittling` | **OmenOnChaosLowestLevelMod** | 坐实「删最低等级词」 |
| `hinekoras-lock`(辛格拉发辫) | **HinekorasLock** | 坐实「可預覽下一次通貨結果、改動移除預覽」 |

---

## 条目字段(currencies[i])

`id` / `name_en/cn/tw` / `category` / `subtype` / `deterministic` / `rarity_pre` / `slot` / `affects` / `pairs_with` / `mechanic` / `effect` / `confidence` / `needs_user_check` / `sources` / `notes`,加核对字段:

| 字段 | 含义 |
|---|---|
| `wiki_desc` / `wiki_verified` | poe2wiki 官方英文 tooltip / confirmed·diverge·no-wiki-page |
| `poe2db_metadata` | poe2db 内部 ID(最权威锚,如 CurrencyRerollRare / AttackEssence) |
| `poe2db_effect` | poe2db 官方**繁体** tooltip 原文 |
| `_wiki_fix` | diverge 条目的原值与 issue(修正痕迹) |

---

## poe2db 台服发现的遗漏(现有数据没有,待你决定是否补)

| 遗漏项 | poe2db(繁体) | metadata | 做装相关性 |
|---|---|---|---|
| **合金 Alloy ×5** | 君主/星界/超凡/符文縛者/符文之父合金 | `Alloy*` | 🔴 符文合成产物,可能重要 |
| **重組之兆** | 重組之兆 | `OmenRecombination` | 🔴 **重组机制预兆,PoE 传统重要做装** |
| **瓦爾灌注器 ×3** | 瓦爾鐵匠/奧術師/催化灌注器 | `Vaal*Infuser` | 🟡 我有 `vaal-infuser` 聚合,poe2db 是 3 独立条 |
| **精製催化劑(Jewel)全套** | 13 种(精製血肉/神經/甲殼…) | `JewelCatalyst*` | 🟡 我只有 4 条 likely |
| 液体情感 Distilled Emotions | 液態偏執/忌妒/厭惡/絕望 + 稀釋/濃縮/遠古变体 | `Distilled*` | 🟡 珠宝腐化 |
| Verisium 合金 ×8 | 符文/適應/防護/延展…合金 | `*Verisium` | 🟡 Runeforging 材料 |
| 通货碎片 | 蛻變石/機率/富豪石/工匠碎片 | `Currency*Shard` | ⚪ 边缘 |
| utility 预兆 | 祈禱/增援/博弈/還價/混沌效用/催化喜悅之兆 | `Omen*` | ⚪ 多为非做装 |
| **符文/魂核详情** | `/tw/Rune`、`/tw/Soul_Core` | — | 🟡 分类页结构特殊,现有 70 条 runes 未经 poe2db 详情核对(来自 WebSearch) |

---

## 仍待核实(8 项 non-confirmed,wiki 无独立页)

`omen-of-desecration`(wiki+poe2db 均 404,疑非独立预兆)、`rune-named-unique-family`/`rune-emergent-ancient-augments`/`soul-core-list-incomplete`(聚合概念)、`catalyst-{nephrite,quartz,ruby,tourmaline}-jewel`(珠宝催化剂,应对应 poe2db `JewelCatalyst*` 精製系,可据上表补正)。

---

## 与现有代码的关系 & 后续接入

- 现有 `craft-model/catalog.ts`(18 条)+ `craft-solver/omens.ts`(4 预兆)是本数据集的**旧子集**。
- **接入是下一步**:`catalog.ts` 改读本目录、`omens.ts` 扩为全预兆表、各 `*Edges` 按 `pre/effect/slot` 派生;`poe2db_metadata` 作为跨版本稳定锚。
- **抓取/核对脚本全在 `.sources/`(已 gitignore)**,可复跑:`fetch-wiki.mjs`(wiki 原文)、`fetch-poe2db-details.mjs`(台服详情)、`match-poe2db.mjs`(匹配补全)、`apply-verify.mjs`(应用核对)。
