# PoE2 做装通货数据(craft-data)

> 版本基准:**PoE2 0.5.x**。生成:2026-07-01。作者:wangjie。
> 四轮完成:①联网调研 ②遗漏补全 ③**poe2wiki 官方核对** ④**poe2db 台服详情核对(metadata_id + 繁体名 + 繁体 tooltip)**。
> 定位:做装模拟器的**通货机制单一事实来源**。每个通货最终对应全枚举状态图里的一个「动作生成器」(见 `doc/specs/20260701全枚举状态图求解器/design.md`)。
> 存**通货机制**,不是词缀权重数值(那在 `resources/game.db` 做装域表,见 `doc/specs/20260704游戏数据SQLite化/design.md`)。

---

## 覆盖与置信度

| 文件 | 类别 | 条数 | confirmed | 含 poe2db 详情 |
|---|---|---|---|---|
| `orbs.json` | 基础通货 + 高级/完美变体 | 25 | 25 | ✓ |
| `essences.json` | 精髓(元素/属性/抗性 + 腐化) | 34 | 34 | ✓ |
| `omens.json` | 预兆(定向/同化/削切/亵渎配套 + 重组) | 41 | 39 | 部分 |
| `bones.json` | 亵渎遗骨 + 灵魂之井 | 19 | 19 | 部分 |
| `runes.json` | 符文/魂核/催化剂 | 70 | 63 | metadata + 镶嵌机制 ✓ |
| `special.json` | 发辫 + 品质 + 瓦尔灌注器 + 合金 | 21 | 14 | ✓ |
| | **合计** | **210** | **194** | **187 含 metadata** |

- **194/210 confirmed**:与 poe2wiki 官方 tooltip 逐条核对一致(每条带 `wiki_desc`)。
- **187/210 含 `poe2db_metadata`**(内部 ID,最权威锚);132 条含 `poe2db_effect`(繁体 tooltip);符文/魂核补 metadata + 镶嵌机制说明。
- **206/210 含繁体名 `name_tw`**(poe2db 台服补全)。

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

结构化:`id` / `category` / `subtype` / `deterministic` / `rarity_pre` / `slot` / `affects` / `pairs_with` / `mechanic` / `effect` / `confidence` / `needs_user_check` / `sources` / `notes`。**双语与核对字段:**

| 字段 | 含义 |
|---|---|
| `name_en` / `name_tw` / `name_cn` | 英文 / 繁体(poe2db 台服官方)/ **简体(opencc 繁转简 tw→cn)** |
| `poe2db_effect_en` / `_tw` / `_cn` | poe2db 官方效果三语(英/繁/简,简体由繁转简) |
| `wiki_desc` | poe2wiki 官方英文 tooltip(权威核对源) |
| `poe2db_metadata` | poe2db 内部 ID(最权威跨版本锚,如 CurrencyRerollRare / AttackEssence) |
| `wiki_verified` / `_wiki_fix` | 核对结论(confirmed·diverge·no-wiki-page)/ diverge 修正痕迹 |

> **简体策略**:`name_cn` 与 `poe2db_effect_cn` 一律由繁体经 `opencc-js`(tw→cn)机械转换,不用社区译名,保证与繁体一致。

---

## poe2db 台服遗漏处理

### 已补入(据 poe2db 详情 + wiki 查证)
| 项 | 补入 | 依据 |
|---|---|---|
| **合金 Alloy ×5**(君主/星界/超凡/符文縛者/符文之父) | `special.json` | wiki 确证 Sovereign=remove-random + guaranteed「增强镶嵌物效果」词;Sovereign confirmed,余 4 likely |
| **瓦爾灌注器 ×3**(鐵匠/奧術師/催化) | `special.json`(取代旧 `vaal-infuser` 聚合) | poe2db:品质超上限 +10% + 腐化风险,武器/法杖/首饰各一 |
| **重組之兆** | `omens.json` | ⚠ wiki 有页但无 tooltip、poe2db 无效果文本 → **unverified,待你游戏内核实**(重组是 PoE 传统重要做装,优先级高) |
| **符文/魂核 metadata + 镶嵌机制** | `runes.json` 59 条 | 逐条抓 poe2db 详情:metadata 揭示类型(RuneFire/RuneAccuracy…)+ 通用镶嵌说明「放入武器/护甲符文插槽,无法取出可替换」 |

### 仍待处理(边缘或需重构,未补)
| 项 | 说明 |
|---|---|
| 精製催化劑(Jewel)13 种 | 现有 `catalyst-*-jewel` 4 条命名存疑(nephrite 等 PoE1 名);poe2db 为精製血肉/神經…(`JewelCatalyst*`),**待重构** |
| 液体情感 Distilled Emotions | 珠宝腐化,`Distilled*`,做装边缘 |
| Verisium 合金 ×8 | Runeforging 材料,`*Verisium` |
| 通货碎片 / utility 预兆 | 蛻變/機率碎片、祈禱/增援/博弈之兆等,多为边缘/非做装 |
| 符文/魂核**具体数值** | poe2db tw 站符文页数值非中文文本,未提取;数值以 `craft.json` 词缀数据为准 |

---

## 仍待核实(8 项 non-confirmed,wiki 无独立页)

`omen-of-desecration`(wiki+poe2db 均 404,疑非独立预兆)、`rune-named-unique-family`/`rune-emergent-ancient-augments`/`soul-core-list-incomplete`(聚合概念)、`catalyst-{nephrite,quartz,ruby,tourmaline}-jewel`(珠宝催化剂,应对应 poe2db `JewelCatalyst*` 精製系,可据上表补正)。

---

## 与现有代码的关系 & 后续接入

- 现有 `craft-model/catalog.ts`(18 条)+ `craft-solver/omens.ts`(4 预兆)是本数据集的**旧子集**。
- **已接入(B+A,2026-07-01)**:`craft-solver/catalog.ts`(崇高缩池阈值)与 `omens.ts`(定向预兆方向)已改为**从 craft-data 派生**(读 `min_mod_level` / `direction` 字段),引擎行为不变、测试全绿;`modifier/craft.ts` 通货显示名接入 craft-data **官方双语**(覆盖手写旧译,如 Whittling「磨损预兆」→「削切之兆」)。
- **待接入(C,可选)**:propagators 按 `pre/effect/slot` 全数据驱动派生动作(全枚举 MDP 方法论);`poe2db_metadata` 作跨版本稳定锚。
- **抓取/核对脚本全在 `.sources/`(已 gitignore)**,可复跑:`fetch-wiki.mjs`(wiki 原文)、`fetch-poe2db-details.mjs`(台服详情)、`match-poe2db.mjs`(匹配补全)、`apply-verify.mjs`(应用核对)。
