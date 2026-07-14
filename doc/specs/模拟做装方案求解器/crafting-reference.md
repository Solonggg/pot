# PoE2 0.5 做装体系完整参考手册

> 版本：Path of Exile 2 Early Access 0.5.0 "Return of the Ancients"
> 作者：wangjie
> 数据来源：poe2db.tw 内嵌数据 + 官方论坛 patch notes + 社区指南（maxroll/poe-vault/timesaver.gg）
> 用途：做装方案求解器（CraftSimView）的数据底座与规则引擎参考

---

## 1. 做装铁律

### 1.1 不可逆原则

**PoE2 不存在洗练石（Orb of Scouring）。** 稀有度只能升不能降：

```
普通 (Normal, 白) ──→ 魔法 (Magic, 蓝) ──→ 稀有 (Rare, 黄)
   0 词缀              1–2 词缀             3–6 词缀
```

- 白→蓝 = 蜕变石（+1词缀，不可逆）
- 蓝→金 = 富豪石 或 精髓（不可逆回到蓝）
- 白→金 = 点金石（跳过蓝阶段，+4词缀，不可逆）
- 金→腐化 = 瓦尔宝珠（终点，不可逆，禁止一切后续操作）
- 分裂石锁词缀 = 永久不可移除

### 1.2 两大槽位上限

| 槽位 | 上限 | 占用方法 | 能否移除 |
|---|---|---|---|
| **制造词缀 (crafted)** | **1** | 精髓 / 完美精髓 / 合金 | ❌ 不可被无效石/混沌石移除（软裂界） |
| **亵渎词缀 (desecrated)** | **1** | 遗骨→灵魂之井揭示 | ✅ 光之预兆 + 无效石定向移除后可重试 |

两槽互不冲突：1 制造 + 1 亵渎 = 最多 2 个确定性锚点。其余 4 个词缀走 RNG。

### 1.3 词缀位上限

- 前缀 (prefix) ≤ 3，后缀 (suffix) ≤ 3，合计 ≤ 6
- 魔法物品：1 前缀 + 1 后缀 = 2（或仅有 1 词缀时任意侧）
- 镶嵌孔（符文/魂核）：不占词缀位。单手武器/盾 = 1 孔，双手武器/胸甲 = 2 孔
- **附魔 (Enchantment)**：不占前缀/后缀位，属于独立槽位

### 1.4 额外词缀位机制

部分物品或效果可以突破标准的 3前/3后上限：

| 来源 | 效果 |
|---|---|
| **Serle's Triumph** | 镶嵌类通货，给任意装备 **+1 后缀位**（突破 3 后缀上限） |
| Dusk Ring（暮光之戒） | +1 前缀 / -1 后缀 |
| Gloam Ring（幽暗之戒） | -1 前缀 / +1 后缀 |
| Penumbra Ring（半影之戒） | +2 前缀 / -2 后缀 |
| Tenebrous Ring（暗影之戒） | -2 前缀 / +2 后缀 |
| 亵渎词缀 (desecrated) | **不占前缀/后缀位**（独立 slot） |
| 附魔 (Enchantment) | **不占前缀/后缀位**（独立 slot） |
| 腐化基底 (Corrupted Implicit) | 瓦尔腐化可能添加额外基底词缀，不占前后缀位 |

### 1.5 物品类型与词缀池（属性基底）

同类别装备因属性倾向不同，可选词缀池也不同。poe2db 的基底页按属性变体区分（`_str`, `_dex`, `_int`, `_str_dex`, `_str_int`, `_dex_int`），管线已按 `ItemClassesCode` 聚合去重。32 个基底类别对应不同的可选词缀池，在做装方案求解时根据基底代码查询对应池。

---

## 2. 基础通货

### 2.1 完整通货表（按稀有度阶段排列）

| 通货 | 英文 | Pre 条件 | Post 效果 | 不可逆 |
|---|---|---|---|---|
| 蜕变石 | Orb of Transmutation | 普通(白) | →魔法(蓝) + 加1随机词缀 | ✓ |
| 增幅石 | Orb of Augmentation | 魔法, 仅有1词缀 | +加1词缀（自动补对侧） | ✓ |
| 改造石 | Orb of Alteration | 魔法 | 重roll全部词缀（保持魔法） | — |
| 富豪石 | Regal Orb | 魔法 | →稀有(黄) + 加1词缀（保留已有） | ✓ |
| 点金石 | Orb of Alchemy | 普通(白) | →稀有(黄) + 加4随机词缀 | ✓ |
| 崇高石 | Exalted Orb | 稀有, 词缀未满6 | +加1随机词缀 | — |
| 混沌石 | Chaos Orb | 稀有, ≥1词缀 | 移除1随机+加1新词缀 | — |
| 无效石 | Orb of Annulment | 稀有(≥3词缀)/魔法 | -移除1随机词缀（可能掉回蓝） | — |
| 神圣石 | Divine Orb | 稀有 | 重roll已有词缀数值（不动tier） | — |
| 分裂石 | Fracturing Orb | 稀有, ≥4词缀 | 随机锁1词缀（永久不可移除） | ✓✓ |
| 瓦尔宝珠 | Vaal Orb | 任意非腐化 | →腐化（终点，禁止一切操作） | ✓✓✓ |
| 机会石 | Orb of Chance | 普通(白) | →随机暗金（失败摧毁） | ✓ |
| 工匠石 | Artificer's Orb | 任意非腐化 | +1 镶嵌孔 | — |
| 磨刀石 | Blacksmith's Whetstone | 武器 | 品质+5%（上限20%） | — |
| 护甲片 | Armourer's Scrap | 护甲 | 品质+5%（上限20%） | — |

### 2.2 Greater / Perfect 变体

蜕变/增幅/富豪/崇高/混沌石各有 **Lesser → Greater → Perfect** 三级变体：

| 变体 | 效果 |
|---|---|
| Greater | 添加词缀的**最低物品等级 ≥ 35**（跳过垃圾低级词缀） |
| Perfect | 添加词缀的**最低物品等级更高**（具体因通货而异，通常 ≥ 50–70） |

使用高物品等级底材时，始终用 Perfect 级通货以避开低级词缀。

---

## 3. 精髓（Essence）

精髓保证某个特定词缀，是做装最重要的确定性锚点。所有精髓/合金**共享 1 个制造词缀槽**（一件物品只能用 1 个精髓或 1 个合金）。

### 3.0 使用前提（关键）

精髓按适用物品分两类，**不可混用**：

| 精髓等级 | 适用物品 | 效果 | 占槽 |
|---|---|---|---|
| Lesser / Essence / Greater | **仅限魔法物品（蓝装）** | 蓝→金 + 加 1 保证词缀 | crafted |
| Perfect / Corrupted / Alloy | **仅限稀有物品（金装）** | 移除 1 随机 + 加 1 保证词缀 | crafted |

⚠ **意味着**：
- 如果你的物品**已经是金装**，Lesser/Essence/Greater 都**不能用**——只能用 Perfect/Corrupted/Alloy
- 如果你先用 Perfect Essence 把金装加了保证词缀，就不能再回退用普通精髓——制造槽已满
- 完美精髓的**"移除 1 随机"会从物品上已有的全部词缀中随机选一条移除**——可能误删好词缀。必须通过以下方式控制：
  - **填满对侧**：如果保证词缀是前缀 → 先用崇高石填满 3 个后缀，这样完美精髓只会从前缀中选移除目标
  - **预兆控制**：Sinistral Crystallisation（只移除前缀）/ Dextral Crystallisation（只移除后缀）

### 3.1 普通精髓 — 初阶（19 种）

适用物品：**魔法（蓝装）→稀有**。保证添加指定词缀，确定性必成。

| 精髓 | 前/后 | 保证效果 |
|---|---|---|
| Lesser Essence of the Body | 前缀 | +(30–39) 最大生命 |
| Lesser Essence of the Mind | 前缀 | +(25–34) 最大魔力 |
| Lesser Essence of Enhancement | 前缀 | (27–42)% 护甲/闪避/能量护盾 |
| Lesser Essence of Abrasion | 前缀 | 附加 (4–6) – (7–11) 物理伤害 |
| Lesser Essence of Flames | 前缀 | 附加 (4–6) – (7–10) 火焰伤害 |
| Lesser Essence of Ice | 前缀 | 附加 (3–5) – (6–9) 冰霜伤害 |
| Lesser Essence of Electricity | 前缀 | 附加 1 – (13–19) 闪电伤害 |
| Lesser Essence of Sorcery | 前缀 | (35–44)% 法术伤害 |
| Lesser Essence of Battle | 前缀 | +(61–84) 命中值 |
| Lesser Essence of Command | 前缀 | 周围友军 (35–44)% 总伤害 |
| Lesser Essence of Ruin | 后缀 | +(4–7)% 混沌抗性 |
| Lesser Essence of Haste | 后缀 | (8–10)% 攻击速度 |
| Lesser Essence of Alacrity | 后缀 | (13–16)% 施法速度 |
| Lesser Essence of Seeking | 后缀 | (34–39)% 法术暴击率 |
| Lesser Essence of the Infinite | 后缀 | +(9–12) 力量/敏捷/智力 |
| Lesser Essence of Grounding | 后缀 | +(11–15)% 闪电抗性 |
| Lesser Essence of Insulation | 后缀 | +(11–15)% 火焰抗性 |
| Lesser Essence of Thawing | 后缀 | +(11–15)% 冰霜抗性 |
| Lesser Essence of Opulence | 后缀 | (6–10)% 物品稀有度 |

### 3.2 普通精髓 — 中阶（19 种）

同初阶的升级版，数值更高：

| 精髓 | 前/后 | 保证效果 |
|---|---|---|
| Essence of the Body | 前缀 | +(85–99) 最大生命 |
| Essence of the Mind | 前缀 | +(65–79) 最大魔力 |
| Essence of Enhancement | 前缀 | (56–67)% 护甲/闪避/能量护盾 |
| Essence of Abrasion | 前缀 | 附加 (10–15) – (18–26) 物理伤害 |
| Essence of Flames | 前缀 | 附加 (20–24) – (32–37) 火焰伤害 |
| Essence of Ice | 前缀 | 附加 (17–20) – (26–32) 冰霜伤害 |
| Essence of Electricity | 前缀 | 附加 (1–3) – (55–60) 闪电伤害 |
| Essence of Sorcery | 前缀 | (55–64)% 法术伤害 |
| Essence of Battle | 前缀 | +(124–167) 命中值 |
| Essence of Command | 前缀 | 周围友军 (55–64)% 总伤害 |
| Essence of Ruin | 后缀 | +(8–11)% 混沌抗性 |
| Essence of Haste | 后缀 | (11–13)% 攻击速度 |
| Essence of Alacrity | 后缀 | (17–20)% 施法速度 |
| Essence of Seeking | 后缀 | (40–46)% 法术暴击率 |
| Essence of the Infinite | 后缀 | +(17–20) 力量/敏捷/智力 |
| Essence of Grounding | 后缀 | +(21–25)% 闪电抗性 |
| Essence of Insulation | 后缀 | +(21–25)% 火焰抗性 |
| Essence of Thawing | 后缀 | +(21–25)% 冰霜抗性 |
| Essence of Opulence | 后缀 | (11–14)% 物品稀有度 |

### 3.3 普通精髓 — 高阶（19 种）

更高的词缀等级下限（ilvl ≥ 35）：

| 精髓 | 前/后 | 保证效果 |
|---|---|---|
| Greater Essence of the Body | 前缀 | +(100–119) 最大生命 |
| Greater Essence of the Mind | 前缀 | +(80–89) 最大魔力 |
| Greater Essence of Enhancement | 前缀 | (68–79)% 护甲/闪避/能量护盾 |
| Greater Essence of Abrasion | 前缀 | 附加 (16–24) – (28–42) 物理伤害 |
| Greater Essence of Flames | 前缀 | 附加 (35–44) – (56–71) 火焰伤害 |
| Greater Essence of Ice | 前缀 | 附加 (31–38) – (47–59) 冰霜伤害 |
| Greater Essence of Electricity | 前缀 | 附加 (1–6) – (85–107) 闪电伤害 |
| Greater Essence of Sorcery | 前缀 | (75–89)% 法术伤害 |
| Greater Essence of Battle | 前缀 | +(237–346) 命中值 |
| Greater Essence of Command | 前缀 | 周围友军 (75–89)% 总伤害 |
| Greater Essence of Ruin | 后缀 | +(16–19)% 混沌抗性 |
| Greater Essence of Haste | 后缀 | (14–16)% 攻击速度 |
| Greater Essence of Alacrity | 后缀 | (25–28)% 施法速度 |
| Greater Essence of Seeking | 后缀 | (47–53)% 法术暴击率 |
| Greater Essence of the Infinite | 后缀 | +(25–27) 力量/敏捷/智力 |
| Greater Essence of Grounding | 后缀 | +(31–35)% 闪电抗性 |
| Greater Essence of Insulation | 后缀 | +(31–35)% 火焰抗性 |
| Greater Essence of Thawing | 后缀 | +(31–35)% 冰霜抗性 |
| Greater Essence of Opulence | 后缀 | (15–18)% 物品稀有度 |

### 3.4 完美精髓（19 种）

适用物品：**稀有（黄装）**。**移除 1 条随机词缀 + 保证添加 1 条强力词缀**。需要先用预兆或填满对侧来控制移除目标。

| 完美精髓 | 前/后 | 保证效果 |
|---|---|---|
| Perfect Essence of the Body | 前缀 | (8–10)% 最大生命 |
| Perfect Essence of the Mind | 前缀 | (4–6)% 最大魔力 |
| Perfect Essence of Enhancement | 前缀 | (20–30)% 全局护甲/闪避/能量护盾 |
| Perfect Essence of Abrasion | 前缀 | 获得 (15–20)% 物理伤害的额外物理伤害 |
| Perfect Essence of Flames | 前缀 | 获得 (15–20)% 伤害的额外火焰伤害 |
| Perfect Essence of Ice | 前缀 | 获得 (15–20)% 伤害的额外冰霜伤害 |
| Perfect Essence of Electricity | 前缀 | 获得 (15–20)% 伤害的额外闪电伤害 |
| Perfect Essence of Ruin | 前缀 | (10–15)% 承受物理伤害转为混沌伤害 |
| Perfect Essence of Sorcery | 后缀 | **+3 全部法术技能等级** |
| Perfect Essence of Battle | 后缀 | **+2 全部攻击技能等级** |
| Perfect Essence of Command | 后缀 | 光环技能 (15–20)% 总效果 |
| Perfect Essence of Haste | 后缀 | (20–25)% 击杀时获得猛攻 |
| Perfect Essence of Alacrity | 后缀 | (18–20)% 魔力消耗效率 |
| Perfect Essence of Seeking | 后缀 | 击中你的暴击伤害加成减少 (40–50)% |
| Perfect Essence of the Infinite | 后缀 | (7–10)% 力量/敏捷/智力 |
| Perfect Essence of Grounding | 后缀 | (26–30)% 承受闪电伤害回复为生命 |
| Perfect Essence of Insulation | 后缀 | (26–30)% 承受火焰伤害回复为生命 |
| Perfect Essence of Thawing | 后缀 | (26–30)% 承受冰霜伤害回复为生命 |
| Perfect Essence of Opulence | 后缀 | (10–15)% 击杀敌人的金币数量 |

### 3.5 腐化精髓（6 种）

适用物品：**稀有**。与完美精髓机制相同（移除 1 + 保证 1），但效果特殊。来源各异（裂隙/深渊/谵妄/祭祀）。

| 腐化精髓 | 前/后 | 保证效果 |
|---|---|---|
| Essence of Hysteria | 前缀 | (20–24)% 格挡几率 |
| Essence of Delirium | 前缀 | 分配一个随机核心天赋 |
| Essence of Horror | 后缀 | 镶嵌物品效果提高 60% |
| Essence of Insanity | 后缀 | 腐化时物品获得 2 个附魔 |
| Essence of the Abyss | 前缀 | 深渊领主之印（下一次亵渎必定替换该词缀，揭示时词缀等级更高） |
| Essence of the Breach | 前缀 | 品质上限 +20% |

### 3.6 合金 Alloy（13 种）

来源：远征（Expedition）。机制与完美精髓相同（移除 1 + 保证 1），占用同 1 个制造词缀槽。与精髓互斥——用了精髓就不能用合金。

| 合金 | 前/后 | 保证效果 |
|---|---|---|
| Runic Alloy | 前缀 | (6–10)% 最大符文结界 |
| Adaptive Alloy | 前缀 | 移动时获得 (21–26)% 伤害的额外火焰伤害 |
| Protective Alloy | 后缀 | +(51–74) 最大符文结界 |
| Expansive Alloy | 前缀 | (18–29)% 魔力消耗效率 |
| Swift Alloy | 后缀 | (30–49)% 图腾放置速度 |
| Prismatic Alloy | 后缀 | (40–50)% 曝露效果 |
| Mystic Alloy | 后缀 | 元素灌注上限 +1 |
| Sovereign Alloy | 后缀 | 镶嵌物品效果提高 (20–30)% |
| Celestial Alloy | 前缀 | +(142–188) 最大魔力，全部法术技能等级 +1 |
| Transcendent Alloy | 后缀 | (26–31)% 施法速度，获得 (7–11)% 元素伤害的额外混沌伤害 |
| Cyclonic Alloy | 后缀 | (35–42)% 执政官增益持续时间 |
| The Runebinder's Alloy | 后缀 | 元素技能上限 +1 |
| The Runefather's Alloy | 后缀 | 风暴之钟额外承受 (4–5) 次击中后摧毁 |

---

## 4. 遗骨与亵渎（Desecration / Abyss Bones）

### 4.1 机制总览

1. 将**遗骨**用于稀有物品 → 添加 1 个**未揭示的亵渎词缀**（占亵渎槽位，上限 1）
2. 携带物品进入深渊的**灵魂之井 (Well of Souls)** → 揭示**三个选项**
3. 从三个选项中**选择一个** → 永久锁定

### 4.2 遗骨部位与适用物品

| 遗骨类型 | 英文 | 适用装备 |
|---|---|---|
| 颚骨 | Jawbone | 武器 / 箭袋 |
| 肋骨 | Rib | 护甲（头盔/手套/鞋子/盾牌/法器） |
| 锁骨 | Collarbone | 首饰（项链/戒指/腰带/护身符） |
| 颅骨 | Cranium | 头盔 |
| 椎骨 | Vertebrae | 胸甲 |

### 4.3 品质等级

| 品质 | 英文 | 物品等级限制 | 词缀最低等级 |
|---|---|---|---|
| 被啃咬的 | Gnawed | ≤ 64 | 无限制（可能出低级词缀） |
| 保存的 | Preserved | 无限制 | 无限制 |
| 古老的 | Ancient | 无限制 | **≥ 40**（跳过垃圾低级词缀，推荐） |

### 4.4 关键预兆

| 预兆 | 效果 |
|---|---|
| 左/右亡灵术预兆 | 只揭示前缀/后缀亵渎词缀 |
| 深渊回响预兆 | 重 roll 一次三选一 |
| 光之预兆 | 无效石只移除亵渎词缀（用于重试） |

### 4.5 亵渎词缀族（共 149 族 / 372 条，跨 32 基底类别）

以下列出高频使用的核心词缀族：

**武器类词缀（前缀）**：
- `ColdResistancePenetration` — 攻击穿透 (15–25)% 冰霜抗性
- `FireResistancePenetration` — 攻击穿透 (15–25)% 火焰抗性
- `LightningResistancePenetration` — 攻击穿透 (15–25)% 闪电抗性
- `LocalPhysicalDamagePercent` — (110–154)% 物理伤害
- `MartialWeaponGainedDamage` — 获得 (21–25)% 伤害的额外物理伤害
- `MeleeDamage` — 近期使用过战吼，近战伤害 (60–79)%
- `ProjectileDamage` — 投射物 (60–79)% 总伤害
- `AttackDamage` — (15–25)% 攻击伤害
- `ChaosDamage` — 获得 (40–50)% 伤害的额外混沌伤害

**武器类词缀（后缀）**：
- `AdditionalProjectiles` — 投射物攻击有 (10–18)% 几率发射 2 个额外投射物
- `ChanceToPierce` — (40–60)% 几率穿透
- `Chain` — 攻击连锁 +1 次
- `IncreasedAttackSpeed` — (12–18)% 攻击速度
- `IncreasedCastSpeed` — (26–36)% 施法速度（满生命时）
- `CriticalStrikeMultiplier` — 投射物 (27–38)% 暴击伤害加成
- `AilmentEffect` — (40–64)% 伤害性异常状态效果
- `CrossbowReloadSpeed` — (17–25)% 装填速度
- `GrenadeAdditionalDetonationChance` — 手雷 (15–25)% 几率额外引爆

**护甲类词缀（前缀）**：
- `AllDefences` — (15–25)% 全局护甲/闪避/能量护盾
- `AttackDamage` — (15–25)% 攻击伤害
- `BodyArmourFromBodyArmour` — (35–50)% 胸甲护甲加成
- `EvasionRatingFromBodyArmour` — (35–50)% 胸甲闪避加成
- `MaximumEnergyShieldFromBodyArmour` — (35–50)% 胸甲能量护盾加成
- `BaseSpirit` — +(35–50) 灵魂
- `Thorns` — 每 100 最大生命附加 2–4 火焰荆棘伤害
- `FlaskExtraLifeRegeneration` — (20–30)% 生命回复速率
- `GlobalDeflectionRating` — (10–20)% 偏转值

**护甲类词缀（后缀）**：
- `IncreasedSpeed` — 近期施法时 (8–12)% 技能速度
- `MaximumResistances` — +1% 全部最大抗性
- `MaximumBlockChance` — +(1–2)% 最大格挡率
- `AdditionalBlock` — +(20–25)% 格挡几率
- `Strength+Dexterity` / `Strength+Intelligence` / `Dexterity+Intelligence` — 双属性 +(9–15)
- `ColdAndChaosResistance` / `FireAndChaosResistance` / `LightningAndChaosResistance` — 双抗 +(13–17)%
- `DamageTakenGainedAsLife` — (10–20)% 承受伤害回复为生命
- `PercentDamageGoesToMana` — (10–20)% 承受伤害回复为魔力
- `ArmourAppliesToChaosDamage` — +(23–31)% 护甲也套用于混沌伤害
- `ReducedCurseEffect` — (25–35)% 诅咒效果降低
- `LifeRegenerationPlusPercentWhileMoving` — (40–50)% 生命回复速率
- `ManaRegeneration` — (40–50)% 魔力回复速率
- `CooldownRecovery` — (8–12)% 冷却回复速率
- `SkillEffectDuration` — (8–12)% 技能效果持续时间
- `AuraEffect` — 光环技能 (8–16)% 总效果
- `ExposureEffect` — (10–15)% 曝露效果

**首饰类词缀（前缀）**：
- `ElementalAilmentEffect` — (20–30)% 点燃/冰缓/感电效果
- `RemnantEffect` — (8–15)% 残迹效果
- `CharmChargesUsed` — (10–18)% 护符不消耗充能
- `FlaskChargeGeneration` — 护符每秒 (0.1–0.2) 充能
- `FlaskChargesUsed` — (10–15)% 药剂不消耗充能

**首饰类词缀（后缀）**：
- `LifeLeech` — (12–20)% 生命偷取量
- `ManaLeechAmount` — (12–20)% 魔力偷取量
- `RageOnHit` — 近战击中时获得 (3–6) 怒气
- `MarkCritical` — (39–51)% 暴击率（对标记敌人）
- `ChanceToGainAnAdditionalInfusion` — (15–25)% 收集元素灌注时额外获得 1 层
- `CurseDelay` — (10–20)% 诅咒加快激活
- `SlowEffect` — (17–25)% 减速效果降低
- `DodgeRoll` — +(0.1–0.2) 米闪避翻滚距离

---

## 5. 预兆（Omen）

预兆是消耗品，**在使用通货前激活**，改变下一个通货的行为。一次只能激活 1 个非制造类预兆。来源：祭祀（Ritual）。

### 5.1 崇高石系（5 个）

| 预兆 | 效果 |
|---|---|
| Sinistral Exaltation（左崇高预兆） | 崇高石**只加前缀** |
| Dextral Exaltation（右崇高预兆） | 崇高石**只加后缀** |
| Greater Exaltation（强效崇高预兆） | 崇高石**加 2 条词缀** |
| Homogenising Exaltation（同质崇高预兆） | 崇高石加与已有词缀同类型 |
| Catalysing Exaltation（催化崇高预兆） | 消耗催化剂品质，增加对应类词缀概率 |

### 5.2 混沌石系（3 个）

| 预兆 | 效果 |
|---|---|
| Whittling（削凿预兆） | 混沌石移除**最低物品等级需求**的词缀（精准去垃圾） |
| Sinistral Erasure（左抹除预兆） | 混沌石**只移除前缀** |
| Dextral Erasure（右抹除预兆） | 混沌石**只移除后缀** |

### 5.3 无效石系（4 个）

| 预兆 | 效果 |
|---|---|
| Sinistral Annulment（左无效预兆） | 无效石**只移除前缀** |
| Dextral Annulment（右无效预兆） | 无效石**只移除后缀** |
| Greater Annulment（强效无效预兆） | 无效石**移除 2 条词缀** |
| Light（光之预兆） | 无效石**只移除亵渎词缀**（用于重试） |

### 5.4 精髓系（2 个）

| 预兆 | 效果 |
|---|---|
| Sinistral Crystallisation（左结晶预兆） | 完美/腐化精髓**只移除前缀**（防误删前缀目标） |
| Dextral Crystallisation（右结晶预兆） | 完美/腐化精髓**只移除后缀**（防误删后缀目标） |

### 5.5 亵渎系（5 个）

| 预兆 | 效果 |
|---|---|
| Abyssal Echoes（深渊回响预兆） | 揭示亵渎词缀时可**重 roll 一次三选一** |
| Sinistral Necromancy（左亡灵术预兆） | 遗骨**只加前缀**亵渎词缀 |
| Dextral Necromancy（右亡灵术预兆） | 遗骨**只加后缀**亵渎词缀 |
| the Sovereign（主宰预兆） | 保证获得**乌拉曼 (Ulaman)**词缀 |
| the Liege（臣属预兆） | 保证获得**阿玛纳穆 (Amanamu)**词缀 |
| the Blackblooded（黑血预兆） | 保证获得**库加尔 (Kurgal)**词缀 |
| Putrefaction（腐化预兆） | 替换全部词缀为最多 6 个未揭示亵渎词缀并腐化 |

### 5.6 富豪石系（3 个）

| 预兆 | 效果 |
|---|---|
| Sinistral Coronation（左加冕预兆） | 富豪石**只加前缀** |
| Dextral Coronation（右加冕预兆） | 富豪石**只加后缀** |
| Homogenising Coronation（同质加冕预兆） | 富豪石加与已有词缀同类型 |

### 5.7 神圣石系（2 个）

| 预兆 | 效果 |
|---|---|
| the Blessed（祝福预兆） | 神圣石只重 roll **基底词缀 (Implicit)** |
| Sanctification（圣化预兆） | 稀有物品 → **圣化** |

### 5.8 瓦尔 / 机会石系（3 个）

| 预兆 | 效果 |
|---|---|
| Corruption（腐化预兆） | 瓦尔宝珠**必定产生变化** |
| Chance（机会预兆） | 机会石**失败不摧毁物品** |
| the Ancients（远古预兆） | 机会石升级为同类型随机暗金 |

### 5.9 点金石系（2 个）

| 预兆 | 效果 |
|---|---|
| Sinistral Alchemy（左点金预兆） | 点金结果**前缀数量最大** |
| Dextral Alchemy（右点金预兆） | 点金结果**后缀数量最大** |

### 5.10 其他（地图/经验/杂项等）

余下约 15 个预兆涉及地图制作 (Chaotic Rarity/Quantity/Monsters/Effectiveness)、经验保护 (Amelioration/Resurgence/Refreshment)、经济 (Gambling/Bartering/Recombination)、世界交互 (Answered Prayers/Secret Compartments/the Hunt/Reinforcements) 等，与装备做装无直接关联，此处不展开。

---

## 6. 符文（Rune）

符文镶嵌到装备的孔中，添加附魔词缀（不可移除）。同一符文在不同类型装备上有不同效果。

### 6.1 元素符文（4 级：Lesser → 普通 → Greater → Perfect）

| 符文 | 武器效果 | 法器/长杖效果 | 护甲效果 |
|---|---|---|---|
| 沙漠符文 (Desert) | 附加火焰伤害 | 获得伤害的额外火焰伤害 | +火焰抗性 |
| 冰川符文 (Glacial) | 附加冰霜伤害 | 获得伤害的额外冰霜伤害 | +冰霜抗性 |
| 风暴符文 (Storm) | 附加闪电伤害 | 获得伤害的额外闪电伤害 | +闪电抗性 |
| 钢铁符文 (Iron) | % 物理伤害 | % 法术伤害 | % 护甲/闪避/能量护盾 |

### 6.2 属性符文（4 级）

| 符文 | 效果（全装备通用） |
|---|---|
| 健壮符文 (Robust) | +力量 |
| 灵巧符文 (Adept) | +敏捷 |
| 决心符文 (Resolve) | +智力 |

### 6.3 功能符文（4 级）

| 符文 | 武器效果 | 护甲效果 |
|---|---|---|
| 躯体符文 (Body) | 生命偷取 | +最大能量护盾 / +最大生命 |
| 心智符文 (Mind) | 魔力偷取 | +最大魔力 |
| 重生符文 (Rebirth) | 击杀回复生命 | 能量护盾充能速率 / 生命回复 |
| 灵感符文 (Inspiration) | 击杀回复魔力 | 魔力回复 |
| 磐石符文 (Stone) | 眩晕累积 | 眩晕门槛 |
| 视界符文 (Vision) | +命中值 | 法术暴击率 / 药剂回复 |
| 淬火符文 (Tempered) | 附加物理伤害 | 荆棘 |
| 结界符文 (Ward) | — | +符文结界 |
| 充能符文 (Charging) | — | % 符文结界回复速率 |

### 6.4 首领限定符文（等级 50，限 1）

| 符文 | 效果 |
|---|---|
| Hedgewitch Assandra's Rune of Wisdom | 法杖/长杖：全部法术技能等级 +1 |
| Saqawal's Rune of the Sky | 获得 5% 伤害的额外全元素伤害 |
| Fenumus' Rune of Agony | 获得 13% 伤害的额外混沌伤害 |
| Farrul's Rune of Grace | 鞋子：移动时 +8% 偏转值 |
| Farrul's Rune of the Chase | 鞋子：+5% 移动速度 |
| Craiceann's Rune of Warding | 胸甲：50% 减少诅咒效果 |
| Courtesan Mannan's Rune of Cruelty | 手套：+20% 伤害性异常状态效果 |
| Countess Seske's Rune of Archery | 弓攻击发射 1 个额外箭矢 |
| Fenumus' Rune of Spinning | 手套：+8% 施法速度 |
| Fenumus' Rune of Draining | 手套：+20% 凋零效果 |
| The Greatwolf's Rune of Claws | 手套：攻击附加 5–12 物理伤害 |
| The Greatwolf's Rune of Willpower | 胸甲：15% 伤害先由魔力承受 |
| Thane Girt's Rune of Wildness | 25% 几率法术额外发射 2 个投射物 |

### 6.5 远古增强（Ancient Augments，限 1）

| 远古增强 | 效果 |
|---|---|
| Emergent Possibility | 胸甲：混沌伤害转化 / 手套：每符文伤害 / 鞋子：冲刺时符文结界回复 |
| Emergent Vigour | 头盔：每护甲生命 / 胸甲：能量护盾 = 50% 力量 / 鞋子：奉献地面无暴击额外伤害 |
| Emergent Protection | 头盔：低血时耐力球 / 手套：旗帜生命回复 / 鞋子：冲刺后护卫 |
| Emergent Instinct | 头盔：致盲/瘫痪/流血无法闪避 / 手套：指令技能后生命回复 / 胸甲：完全破甲时荆棘幸运 |

---

## 7. 魂核（Soul Core）

魂核是符文的**高级版本**，提供符文无法获得的独特效果。与符文一样**不可移除**。来源：混沌试炼（Trial of Chaos）。

我们管线中已抓取 287 种唯一名的镶嵌物（含符文和魂核），跨 32 种装备基底。魂核的具体名称和效果已内置在 craft.json 的 `socketable` 池中（按基底类别索引），运行时可按 `statId` 回查 modifier 获取三语显示名。

---

## 8. 催化剂（Catalyst）

### 8.1 机制

催化剂是**裂隙 (Breach)** 专属通货，给**戒指和项链**添加品质。与磨刀石/护甲片不同，催化剂**只增强特定标签 (tag) 类型的词缀**。品质上限 20%（裂隙戒指 50%）。

| 操作 | 效果 |
|---|---|
| 使用同种催化剂 | 品质 +1%（可叠加到上限） |
| 使用不同催化剂 | **覆盖**之前品质，重置为 0% |

⚠ 同一件首饰只能有 1 种催化剂品质，换了就清空。选择催化剂前确认要有 2–3 条同标签的好词缀以最大化收益。

### 8.2 全部 12 种催化剂

| 催化剂 | 英文 | 增强标签 | 典型词缀 |
|---|---|---|---|
| 肉体催化剂 | Flesh Catalyst | Life（生命） | 最大生命 / 生命回复 |
| 神经催化剂 | Neural Catalyst | Mana（魔力） | 最大魔力 / 魔力回复 |
| 适应催化剂 | Adaptive Catalyst | Attribute（属性） | 力量 / 敏捷 / 智力 |
| 甲壳催化剂 | Carapace Catalyst | Defence（防御） | 护甲 / 闪避 / 能量护盾 |
| 掠夺催化剂 | Reaver Catalyst | Attack（攻击） | 攻击速度 / 命中 / 物理攻击伤害 |
| 嘶声催化剂 | Sibilant Catalyst | Caster（施法） | 法术伤害 / 施法速度 |
| 窜行催化剂 | Skittering Catalyst | Speed（速度） | 移动速度 / 攻击速度 / 施法速度 |
| 索伏催化剂 | Xoph's Catalyst | Fire（火焰） | 火焰伤害 / 火焰抗性 |
| 图尔催化剂 | Tul's Catalyst | Cold（冰霜） | 冰霜伤害 / 冰霜抗性 |
| 艾许催化剂 | Esh's Catalyst | Lightning（闪电） | 闪电伤害 / 闪电抗性 |
| 乌尔尼多催化剂 | Uul-Netol's Catalyst | Physical（物理） | 物理伤害 / 物理防御 |
| 夏乌拉催化剂 | Chayula's Catalyst | Chaos（混沌） | 混沌伤害 / 混沌抗性 |

### 8.3 催化剂在做装序列中的位置

催化剂应在**词缀确定后、神圣石 roll 数值前**使用：
```
… → 清理坏词 → 催化剂(首饰选最强共享标签) → 神圣石(roll数值含品质加成) → …
```

---

## 9. 液化情感（Liquid Emotion）

### 9.1 来源

产自**谵妄 (Delirium)** 机制。0.5 版本从"蒸馏情感"更名为"液化情感"，新增两大用途。

### 9.2 用途一：珠宝制作

液化情感对**稀有基础珠宝（Basic Jewel）**使用，效果类似精髓：

| 操作 | 效果 |
|---|---|
| 使用液化情感 | **移除 1 条随机词缀 + 添加 1 条保证词缀**（每种情感有自己专属词缀池） |

每种液化情感提供不同的保证词缀池，涵盖火/冰/电/混沌伤害、投射物、范围、持续伤害、召唤物等。

### 9.3 全部 13 级液化情感

| 等级 | 液化情感 | 英文 | 掉落需求 |
|---|---|---|---|
| 1 | 稀释的怒意 | Diluted Liquid Ire | 1 |
| 2 | 稀释的内疚 | Diluted Liquid Guilt | 1 |
| 3 | 稀释的贪婪 | Diluted Liquid Greed | 1 |
| 4 | 液态偏执 | Liquid Paranoia | 1 |
| 5 | 液态嫉妒 | Liquid Envy | 1 |
| 6 | 液态厌恶 | Liquid Disgust | 1 |
| 7 | 液态绝望 | Liquid Despair | 1 |
| 8 | 浓烈的忧郁 | Potent Liquid Melancholy | 65（0.5 新增） |
| 9 | 浓烈的凶暴 | Potent Liquid Ferocity | 65（0.5 新增） |
| 10 | 浓烈的蔑视 | Potent Liquid Contempt | 65（0.5 新增） |
| 11 | 浓缩的恐惧 | Concentrated Liquid Fear | 69 |
| 12 | 浓缩的苦难 | Concentrated Liquid Suffering | 73 |
| 13 | 浓缩的隔绝 | Concentrated Liquid Isolation | 77 |

### 9.4 远古液化情感

仅掉落给指定了"我知道你童年的恐惧…"的 Atlas 天赋。**仅用于时痕珠宝 (Time-Lost Jewel)**，不能用于项链涂油。

### 9.5 用途二：项链涂油（Anointing）

- 解锁条件：完成谵妄终局任务线 → 获得**疯狂蒸馏器 (Decanter of Madness)**
- 操作：在被动技能树上按 ALT 查看核心天赋需要的液化情感配方 → 投入正确顺序的情感 → 项链永久获得该天赋
- **不可逆**，确认后无法更改
- 0.5 新增：**头盔涂油**（需要 Raven Touch Shard，谵妄 pinnacle boss 掉落）

### 9.6 液化情感 vs 精髓对比

| 维度 | 精髓（Essence） | 液化情感（Liquid Emotion） |
|---|---|---|
| 适用物品 | 装备（武器/护甲/首饰） | 珠宝（Jewel） |
| 来源 | 冰冻精髓怪物 | 谵妄 |
| 操作 | 蓝→金 + 保证 / 金装移除+保证 | 金装珠宝移除+保证 |
| 涂油功能 | 无 | 项链/头盔涂油核心天赋 |

---

## 10. 宝石品质（Gemcutter's Prism）

### 10.1 机制

**宝石匠的棱镜 (Gemcutter's Prism, GCP)** 提高技能宝石的品质：

- 每颗 GCP 提升 1% 品质，上限 20%
- 品质**增强宝石本身的效果**（如伤害、范围、持续时间等，因宝石而异）
- 品质在宝石等级提升时保持不变

### 10.2 与装备做装的关系

宝石品质是**独立做装域**，与装备做装并行不冲突。在做装序列中通常在所有装备操作完成后最后处理宝石：

```
装备做装完成 → 打孔 → 插宝石 → GCP 提升宝石品质 → 瓦尔宝珠腐化宝石（可选）
```

⚠ 注意区分：
- **瓦尔宝珠腐化宝石** = 随机改变宝石等级/品质/获得特殊版本 → 不可逆
- **瓦尔宝珠腐化装备** = 装备做装的终点 → 不可逆
- 两者独立，互不影响

---

## 11. 做装状态机与序列

### 11.1 状态定义

```
物品状态 = (稀有度, 前缀数, 后缀数, 制造槽已用, 亵渎槽已用, 是否已裂界, 是否已腐化)

稀有度: Normal | Magic | Rare | Corrupted
前缀数: 0–3
后缀数: 0–3
```

### 11.2 合法操作判定表

| 当前状态 | 蜕变 | 增幅 | 富豪 | 点金 | 精髓(蓝→金) | 完美精髓(金) | 遗骨 | 崇高 | 混沌 | 无效 | 神圣 | 分裂 | 催化剂 | 工匠 | 瓦尔 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 白 Normal | ✓ | ✗ | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ | ✓ |
| 蓝 Magic 1词缀 | ✗ | ✓ | ✓ | ✗ | ✓ (制造=0) | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ | ✗ | ✓ | ✓ |
| 蓝 Magic 2词缀 | ✗ | ✗ | ✓ | ✗ | ✓ (制造=0) | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ | ✗ | ✗ | ✓ | ✓ |
| 黄 Rare 未满 | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ (制造=0) | ✓ (亵渎=0) | ✓ (<6) | ✓ | ✓ | ✓ | ✗ | ✓ (首饰) | ✓ | ✓ |
| 黄 Rare 6词缀(满) | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ (制造=0) | ✗ (满位) | ✗ (满位) | ✓ | ✓ | ✓ | ✓ (≥4) | ✓ (首饰) | ✓ | ✓ |
| 黄 Rare 已制造(crafted=1) | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ (亵渎=0) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (首饰) | ✓ | ✓ |
| 黄 Rare 已亵渎(desec=1) | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ (制造=0) | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (首饰) | ✓ | ✓ |
| 黄 Rare 已裂界 | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ (制造=0) | ✓ (亵渎=0) | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ (首饰) | ✓ | ✓ |
| Corrupted | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |

> 注：液化情感用于珠宝（Jewel）而非装备，不在此矩阵中。宝石品质（GCP）对技能宝石使用。项链涂油使用液化情感在疯狂蒸馏器上完成，对项链使用，不可逆。

### 11.3 标准做装序列（按不可逆度）

```
① 准备底材
   白装 → 蜕变(1词缀) → 增幅(2词缀) / 改造(重roll)
   或：白装 → 点金(4词缀) 直接跳金
   或：已有点金底材 → 直接进入 ② 或 ③
   目标：获得带至少 1 条好词缀的蓝装/金装

② 精髓锚定（制造槽，占 crafted，不可移除）
   蓝装 + 精髓 → 金装 + 1 保证词缀（重要！仅限蓝→金）
   或金装 + 完美精髓 → 移除 1 随机 + 加 1 保证（重要！仅限金装）
   ⚠ 精髓词缀永久不可被混沌/无效移除，必须放在最前面
   ⚠ 如果物品已是金装且不需精髓 → 跳过此步，保留 crafted 槽留给后面的合金

③ 亵渎（亵渎槽，不占 crafted，可重试）
   金装 + 遗骨 → +1 隐藏亵渎词缀 → 灵魂之井三选一
   用左/右亡灵术预兆定向前/后缀揭示
   不满意？光之预兆+无效石定向移除亵渎词缀后重试

④ 崇高填充（填满空位）
   用崇高石填到 6 词缀
   用左/右崇高预兆强制加前/后缀

⑤ 清理坏词
   混沌石 + Whittling预兆 → 精准去最低tier词缀
   混沌石 + 左/右抹除预兆 → 只去前/后缀
   无效石 + 左/右无效预兆 → 移除多余词缀

⑥ 裂界（可选，不可逆）
   分裂石 → 随机锁 1 词缀（需 ≥ 4 词缀，锁到垃圾直接废）

⑦ 催化剂（首饰专有，可覆盖）
   催化剂 → 戒指/项链 + 品质（按标签增强对应词缀，上限 20%/裂隙戒 50%）
   ⚠ 使用不同催化剂会覆盖并重置品质为 0，须确认后使用

⑧ 终调
   神圣石 → roll 数值到最大值（催化剂品质在此步前加好）
   磨刀石/护甲片 → 品质 20%

⑨ 打孔 + 镶嵌
   工匠石 → 打孔
   符文 / 魂核 → 镶嵌（不可移除，确认后用）

⑩ 腐化（可选，终点，不可逆）
   瓦尔宝珠 → 不可逆，禁止一切后续操作

⑪ 项链涂油（独立域，不可逆）
   液化情感 → 疯狂蒸馏器 → 项链永久获得被动天赋
   头盔涂油（Raven Touch Shard）

⑫ 宝石处理（独立域，并行）
   技能宝石插孔 → GCP 品质 → 瓦尔腐化宝石（可选，独立于装备腐化）
```

### 11.4 各流程场景推荐方案

| 起点物品 | 推荐做装序列 |
|---|---|
| 空白白装（无任何词缀） | 蜕变→改造roll好→增幅→精髓→遗骨→崇高x2→清理坏词→神圣→品质→打孔→镶嵌 |
| 蓝装已有 1 个好词缀 | 增幅(好就留)→富豪(看第三条)→精髓→遗骨→崇高x1→清理→神圣→品质→打孔→镶嵌 |
| 蓝装已有 2 个好词缀 | 富豪→精髓→遗骨→崇高x1→清理→神圣→品质→打孔→镶嵌 |
| 金装 4 词缀（好底材） | 精髓(制造锚)→遗骨(亵渎锚)→崇高x2(填满)→混沌+Whittling(清理)→神圣→品质→打孔→镶嵌 |
| 金装已有制造词缀 | 遗骨→崇高填充→清理→(可选)裂界→神圣→品质→打孔→镶嵌 |
| 金装满 6 词缀 | 混沌+Whittling(调个别词缀)→(可选)裂界→神圣→品质→打孔→镶嵌 |
| 已腐化 | ❌ 无法继续操作 |

---

## 12. 术语对照表

| English | 简体中文 | 繁体中文 |
|---|---|---|
| Normal | 普通 | 普通 |
| Magic | 魔法 | 魔法 |
| Rare | 稀有 | 稀有 |
| Unique | 传奇 | 傳奇 |
| Corrupted | 已腐化 | 已腐化 |
| Prefix | 前缀 | 前綴 |
| Suffix | 后缀 | 後綴 |
| Implicit | 基底词缀 | 基底詞綴 |
| Explicit | 随机词缀 | 隨機詞綴 |
| Enchant | 附魔 | 附魔 |
| Fractured | 已裂界 | 已裂界 |
| Orb of Transmutation | 蜕变石 | 蛻變石 |
| Orb of Augmentation | 增幅石 | 增幅石 |
| Orb of Alteration | 改造石 | 改造石 |
| Regal Orb | 富豪石 | 富豪石 |
| Orb of Alchemy | 点金石 | 點金石 |
| Exalted Orb | 崇高石 | 崇高石 |
| Chaos Orb | 混沌石 | 混沌石 |
| Orb of Annulment | 无效石 | 無效石 |
| Divine Orb | 神圣石 | 神聖石 |
| Fracturing Orb | 分裂石 | 分裂石 |
| Vaal Orb | 瓦尔宝珠 | 瓦爾寶珠 |
| Orb of Chance | 机会石 | 機會石 |
| Artificer's Orb | 工匠石 | 工匠石 |
| Blacksmith's Whetstone | 磨刀石 | 磨刀石 |
| Armourer's Scrap | 护甲片 | 護甲片 |
| Essence | 精髓 | 精髓 |
| Perfect Essence | 完美精髓 | 完美精髓 |
| Desecrate | 亵渎 | 褻瀆 |
| Abyssal Bone | 遗骨 | 遺骨 |
| Preserved Bone | 保存的遗骨 | 保存的遺骨 |
| Jawbone | 颚骨 | 顎骨 |
| Rib | 肋骨 | 肋骨 |
| Collarbone | 锁骨 | 鎖骨 |
| Cranium | 颅骨 | 顱骨 |
| Vertebrae | 椎骨 | 椎骨 |
| Well of Souls | 灵魂之井 | 靈魂之井 |
| Omen | 预兆 | 預兆 |
| Rune | 符文 | 符文 |
| Soul Core | 魂核 | 魂核 |
| Runic Ward | 符文结界 | 符文結界 |
| Alloy | 合金 | 合金 |
| Catalyst | 催化剂 | 催化劑 |
| Gemcutter's Prism | 宝石匠的棱镜 | 寶石匠的棱鏡 |
| Liquid Emotion | 液化情感 | 液化情感 |
| Distilled Emotion | 蒸馏情感 | 蒸餾情感 (0.5 前旧名) |
| Anoint | 涂油 | 塗油 |
| Decanter of Madness | 疯狂蒸馏器 | 瘋狂蒸餾器 |
| Breach | 裂隙 | 裂痕 |
| Breach Ring | 裂隙之戒 | 裂痕之戒 |
| Serle's Triumph | 塞尔凯旋 | 塞爾凱旋 |
| Time-Lost Jewel | 时痕珠宝 | 時痕珠寶 |
| Delirium | 谵妄 | 譫妄 |
| Jewel | 珠宝 | 珠寶 |
