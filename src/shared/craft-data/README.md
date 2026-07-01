# PoE2 做装通货数据(craft-data)

> 版本基准:**PoE2 0.5.x**。生成:2026-07-01,联网调研 + 独立对抗性核查(12 agent)。作者:wangjie。
> 定位:做装模拟器的**通货机制单一事实来源**。每个通货最终对应全枚举状态图里的一个「动作生成器」(见 `doc/specs/20260701全枚举状态图求解器/design.md`)。
> 这里存的是**通货机制**(有哪些、前置、效果、占槽、变体、配套预兆、确定性),**不是词缀权重数值**(那在 `src/renderer/src/assets/craft.json`)。

---

## 分文件结构

| 文件 | 类别 | 条数(第一轮) |
|---|---|---|
| `orbs.json` | 基础通货与高级/完美变体 | 23 |
| `essences.json` | 精髓(元素/属性 × 档位 + 腐化) | 31 |
| `omens.json` | 预兆(定向/同化/削切/亵渎配套…) | 36 |
| `bones.json` | 亵渎遗骨 + 灵魂之井揭示 | 19 |
| `runes.json` | 符文 / 魂核 / 催化剂(镶嵌) | 67 |
| `special.json` | 辛格拉发辫 + 品质通货 + 其它 | 9 |
| | **合计** | **185**(第二轮补全后更多) |

每个文件结构一致:
```jsonc
{
  "_meta":  { 类别 / 版本 / 来源声明 / 计数 },
  "currencies": [ 通货条目数组 ],   // 主体数据(见字段表)
  "_verify": {                      // 核查员产出,与主体并存、不覆盖
    "corrections":  [ 建议纠正,待你裁决 ],
    "missing":      [ 核查员发现的遗漏,第二轮补 ],
    "key_mechanic_checks": [ 关键机制独立核实结论 ]
  },
  "gaps":    [ 未查清/存疑项,待你核实 ],
  "sources": [ 该类主要来源 URL ]
}
```

### 条目字段(currencies[i])
| 字段 | 含义 |
|---|---|
| `id` | kebab-case 稳定标识(如 `omen-of-whittling`) |
| `name_en/cn/tw` | 中英文名(cn/tw 不确定则空) |
| `category` | orb/essence/omen/bone/rune/soulcore/catalyst/quality/special |
| `subtype` | 变体/档位(Lesser/Greater/Perfect/元素…) |
| `deterministic` | 结果是否确定(必成) |
| `rarity_pre` | 适用稀有度前置 |
| `slot` | 占用的独占槽:none/crafted/desecrated/fracture/socket/quality |
| `affects` | 作用对象(物品类目;预兆则为它作用的通货) |
| `pairs_with` | 配套通货/预兆 |
| `mechanic` / `effect` | 机制描述 / 效果摘要(前置→结果) |
| `since_version` | 引入版本 |
| `confidence` | **confirmed**=官方或多源确证 / **likely**=社区共识无官方 / **unverified**=无来源 |
| `needs_user_check` | 是否需你(专家)最终核实 |
| `sources` / `notes` | 来源 URL / 存疑注记 |

---

## 关键机制核实结论(你此前指出/确认的锚点,独立核查全部通过 ✓)

| 机制 | 核实 | 要点 |
|---|---|---|
| **削切预兆 Omen of Whittling** | ✓ | 配混沌石=锁定移除物品上 **item-level 最低**的词(非 Tier 最低)再随机加。**亵渎词恒按 ilvl 1 计、优先被削**;可命中未揭示亵渎词。 |
| **辛格拉的发辫** | ✓ | = **Hinekora's Lock**(腾讯国服官方定名『辛格拉的发辫』,同物确定)。预知下一次通货结果;打 1 点品质**重置**预知;作用于混沌/崇高/破裂/亵渎;孵化器是唯一不清预知的例外。 |
| **亵渎揭示** | ✓ | 揭示池 = 该物品 **normal 普通词池 + 专属亵渎词**混合,保证≥1 专属;遗骨部位**只按物品类目**限定(jawbone=武器/rib=护甲/collarbone=首饰/cranium=珠宝/vertebrae=地图石),不限词类。 |
| **精髓** | ✓ | 四标准档 Lesser/Normal/Greater/Perfect + Corrupted;普通精髓升魔法→稀有加保证词、多低 T;**Perfect 顶阶必成但数值受底材 ilvl 封顶**,且禁用于已有同类词的物品;essence/perfect/合金**共享 crafted 制造槽**。 |
| **定向预兆手别** | ✓ | Sinistral=左=前缀;Dextral=右=后缀。 |
| **min mod level(变体缩池)** | ✓ | Greater:蜕变/增幅=44,富豪/崇高/混沌=35;Perfect:崇高/富豪=50,蜕变/增幅=70。只保下限、不保顶 T(仍需高 ilvl 底材)。 |
| **混沌石** | ✓ | 0.5 为**删 1 加 1**(单词条替换),非 PoE1 整件 reroll。 |
| **神圣石 / 瓦尔石** | ✓ | 神圣=重掷全部数值、阶不变、对 fractured 无效;瓦尔 0.5 已移除腐化预兆、回纯随机。 |

---

## ⚠ 数据源限制与诚实声明(务必先读)

1. **poe2wiki.net / poe2db.tw 对自动抓取返回 403/404**(反爬)。所有数据来自 **WebSearch 摘要转述**(仍是 wiki/官方原文的二手转述),**未能逐字 Read 官方页核对每个字段**。
2. **数值与概率(min mod level 个别值、品质腐化率曲线、瓦尔四分概率、精髓数值区间)多为社区聚合**(maxroll/mobalytics/攻略站),非 GGG 官方逐字。
3. 因此:**`confidence != confirmed` 或 `needs_user_check=true` 的条目,以及各文件 `gaps` 里的存疑项,都需要你在游戏内最终核实**,不要当既定事实。
4. 我的训练知识 cutoff 2026-01,PoE2 在持续更新(0.5.2/0.5.3/0.5.4 有新增);后期小版本的新通货可能未覆盖。

---

## 待你核实 / 裁决清单(高优,详见各 JSON 的 `_verify` 与 `gaps`)

### 核查员纠正,待你裁决(未覆盖主数据,并存于 `_verify.corrections`)
- **essences**:`essence-of-the-body-attributes` 是**重复错误条目**(游戏内无 Essence of Attributes,即 Essence of the Infinite),应删;`essence-of-battle`/`essence-of-the-infinite` 的效果描述有误(Battle=命中,Infinite=全属性)。
- **special**(8 处):磨刀石 affects 删箭袋/长杖(长杖属 caster);工匠石 0.5 **可**给 wand/staff/sceptre 加插槽;玻璃匠小珠也作用于 charm/酊剂;催化剂 0.5.2 起改为仅 Genesis Tree 获取。
- **omens**:同化预兆退化分支(无匹配 Tag→失败不加词;现有词全无 Tag→消耗并随机加)。
- **orbs**:基础混沌石来源错配到 Greater 页;瓦尔石"突破上限"桶描述需收敛。

### 存疑数值(gaps 精选,全量见 JSON)
- Perfect 蜕变/增幅 min mod level=70:同系类推,未逐字确证。
- Essence of Horror 镶嵌效果:60% vs 100% 两来源冲突。
- 灌注器品质腐化率曲线、瓦尔装备四分概率(25/25/25/25):社区拟合,`>25% 易腐化`拐点存疑。
- Omen of Corruption 当前可得性:0.5 已移除 vs 仅标准联赛交易所,来源冲突。

---

## 已知遗漏(核查员发现,第二轮补全目标)

- **omens(16)**:亵渎定向系 Sinistral/Dextral Necromancy、巫池筛选 Sovereign/Liege/Blackblooded、Abyssal Echoes(重 roll 三选一)、Omen of Light(湮灭只删亵渎词)、Omen of the Blessed(神圣只重掷隐式)、Sanctification、Chance、Ancients 等。→ **做装核心,必补**。
- **essences(9)**:4 腐化精髓(Hysteria 稀有度 / Delirium 天赋 / Horror 符文效果 / Insanity 双附魔)、深渊精髓、Corrupted 通用行为、抗性精髓(冰/电/混沌抗)。
- **runes(5)**:**Soul Core 整类**、Ancient Soul Core、Idol(第三种镶嵌物)、Runeforging/Remnant、催化剂。
- **orbs(4)**:机会石/点金石(第一轮漏列)、Greater Annulment/Exaltation 预兆配套。
- **special(4)**:Refined Necrotic Catalyst、Omen of Corruption 配套、Gemcutter's Prism。

> 状态:**第二轮针对性补全已启动**,完成后合并进各 JSON 并更新本清单。

---

## 与现有代码的关系 & 后续接入

- 现有通货目录 `src/shared/craft-model/catalog.ts` 仅 18 条机制类型 + `craft-solver/omens.ts` 仅 4 预兆 —— 本数据集是其**扩展替代**(补齐削切、发辫、精髓全谱、亵渎细分、符文/魂核、预兆全谱)。
- **接入是下一步**(本轮只做数据补全,不改引擎):把 `catalog.ts` 改为读本目录数据,`omens.ts` 扩为全预兆表,各 `*Edges` 动作生成器按本数据的 `pre/effect/slot` 派生。
- 维护方式:改版本只改 JSON;新增通货加一条;机制变动改对应字段并更新 `confidence`。
