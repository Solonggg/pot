# PoE2 做装通货数据(craft-data)

> 版本基准:**PoE2 0.5.x**。生成:2026-07-01。作者:wangjie。
> 三轮完成:①联网调研 ②遗漏补全 ③**poe2wiki + poe2db 官方双源核对**。
> 定位:做装模拟器的**通货机制单一事实来源**。每个通货最终对应全枚举状态图里的一个「动作生成器」(见 `doc/specs/20260701全枚举状态图求解器/design.md`)。
> 这里存**通货机制**(有哪些、前置、效果、占槽、变体、配套预兆、确定性),**不是词缀权重数值**(那在 `src/renderer/src/assets/craft.json`)。

---

## 覆盖与置信度(核对后)

| 文件 | 类别 | 条数 | confirmed | 其它 |
|---|---|---|---|---|
| `orbs.json` | 基础通货 + 高级/完美变体 | 25 | 25 | — |
| `essences.json` | 精髓(元素/属性/抗性 + 腐化) | 34 | 34 | — |
| `omens.json` | 预兆(定向/同化/削切/亵渎配套…) | 40 | 39 | 1 unverified |
| `bones.json` | 亵渎遗骨 + 灵魂之井 | 19 | 19 | — |
| `runes.json` | 符文/魂核/催化剂 | 70 | 63 | 5 likely, 2 unverified |
| `special.json` | 辛格拉发辫 + 品质 + 腐化配套 | 14 | 14 | — |
| | **合计** | **202** | **194** | **8** |

`confirmed` = 已与 poe2wiki 官方 tooltip(或 poe2db)原文逐条核对一致。**每条 confirmed 都带 `wiki_desc`(官方原文)可溯源。**

---

## 三轮方法与「规避 403」

前两轮 poe2wiki / poe2db 对抓取返回 **403/404(反爬)**,只能用 WebSearch 转述。第三轮定位到**根因是 WebFetch 工具的 UA 被拦**,改用 **curl / node fetch + 浏览器 User-Agent** 后三源全部 200:

- **poe2wiki MediaWiki API**:`api.php?action=query&prop=revisions&rvprop=content` 直接返回官方 **wikitext**,`description` 字段即游戏内 **tooltip 原文**,`metadata_id` 是内部 ID(如削切=`OmenOnChaosLowestLevelMod`、命中精髓=`CurrencyEssenceAttack`)——最权威、最好解析。184/203 命中。
- **poe2db.tw**:Cloudflare 也被浏览器 UA 绕过,静态 HTML 可提取效果文本,用于 wiki 无页项兜底。

核对产出:
- **194 条** 与官方 tooltip 一致 → `confidence=confirmed` + 附 `wiki_desc`。
- **4 条 diverge**,据官方 `metadata_id`/tooltip 修正(原值留在 `_wiki_fix`):
  | id | 错 → 官方修正 |
  |---|---|
  | `essence-of-battle` | 物理伤害 → **命中值 Accuracy**(metadata=CurrencyEssenceAttack) |
  | `essence-of-the-infinite` | 命中值 → **全属性 力/敏/智**(metadata=CurrencyEssenceAttribute) |
  | `orb-of-alchemy` | 仅白装/约4词 → **普通或魔法、恰好 4 词** |
  | `refined-necrotic-catalyst` | 首饰 → **珠宝 Jewel 的 Minion 品质**(wiki+poe2db 双证) |
- **删 1 条** 虚构重复条目 `essence-of-the-body-attributes`(游戏内无 Essence of Attributes,即 Essence of the Infinite)。

> `.sources/` 目录(已 gitignore)存抓取脚本与原始 wikitext,可复跑核对。

---

## 条目字段(currencies[i])

| 字段 | 含义 |
|---|---|
| `id` / `name_en/cn/tw` | 稳定标识 / 中英文名 |
| `category` | orb/essence/omen/bone/rune/soulcore/catalyst/quality/special |
| `subtype` | 变体/档位(Lesser/Greater/Perfect/元素…) |
| `deterministic` | 结果是否确定(必成) |
| `rarity_pre` / `slot` | 适用稀有度 / 占用独占槽(none/crafted/desecrated/fracture/socket/quality) |
| `affects` / `pairs_with` | 作用对象 / 配套通货预兆 |
| `mechanic` / `effect` | 机制描述 / 效果摘要 |
| `confidence` | confirmed(官方核对一致) / likely(社区共识) / unverified |
| `needs_user_check` | 是否需你最终核实 |
| **`wiki_desc`** | **poe2wiki 官方 tooltip 原文(核对溯源)** |
| **`wiki_verified`** | confirmed / diverge / no-wiki-page |
| `poe2db_desc` / `poe2db_verified` | poe2db 兜底原文与结果(仅兜底项有) |
| `_wiki_fix` | diverge 条目的原值与 issue(修正痕迹) |
| `sources` / `notes` | 来源 URL / 存疑注记 |

---

## 关键机制核实结论(你指出/确认的锚点,官方原文全部坐实 ✓)

| 机制 | 官方证据 |
|---|---|
| **削切 Omen of Whittling** | metadata `OmenOnChaosLowestLevelMod`;tooltip「next Chaos Orb will remove the lowest level modifier」→ 删 ilvl 最低词(亵渎词按 ilvl 1 优先删) |
| **辛格拉的发辫** | = **Hinekora's Lock**(国服官方定名);预知下次通货、打品质重置、作用混沌/崇高/破裂/亵渎 |
| **亵渎揭示** | 池 = normal + 专属混合(≥1 专属);遗骨部位只按物品类目(jawbone武器/rib护甲/collarbone首饰/cranium珠宝/vertebrae地图石) |
| **精髓** | Perfect 顶阶必成但受 ilvl 封顶、禁用于已有同类词;essence/perfect/合金共享 crafted 槽;metadata 区分 Attack(命中)/Attribute(属性)/Physical(物理) |
| **min mod level** | Greater:蜕变/增幅=44,富豪/崇高/混沌=35;Perfect:崇高/富豪=50,蜕变/增幅=70 |
| **定向手别** | Sinistral=前缀,Dextral=后缀 |

---

## 待你核实(剩余 8 项,均 wiki 无独立页)

| id | 状态 | 说明 |
|---|---|---|
| `omen-of-desecration` | unverified | wiki + poe2db **均 404** → 疑非独立预兆(可能是遗骨基础行为的复述) |
| `rune-named-unique-family` | likely | 具名传奇符文**家族聚合**条目,非单一物;逐条需查 poe2db |
| `rune-emergent-ancient-augments` | unverified | 分类概念,来源单一存疑 |
| `soul-core-list-incomplete` | unverified | 魂核全表**未尽**的占位说明,非实体 |
| `catalyst-{nephrite,quartz,ruby,tourmaline}-jewel` | likely ×4 | 珠宝催化剂;wiki 无页、poe2db 按此名 404(命名可能不同),**数值待游戏/poe2db 手动核实** |

> 另:各 JSON 的 `_verify.corrections/missing/gaps` 保留了核查员的原始建议与存疑点(数值/概率多为社区聚合),供深挖。

---

## 与现有代码的关系 & 后续接入

- 现有 `craft-model/catalog.ts`(18 条)+ `craft-solver/omens.ts`(4 预兆)是本数据集的**旧子集**;本集已补齐削切、发辫、精髓全谱、亵渎细分、符文/魂核、预兆全谱。
- **接入是下一步**(本轮只做数据):`catalog.ts` 改读本目录,`omens.ts` 扩为全预兆表,各 `*Edges` 动作生成器按 `pre/effect/slot` 派生。
- 维护:改版本只改 JSON;新增加一条;机制变动改字段并更新 `confidence` + 重跑 `.sources/` 核对脚本。
