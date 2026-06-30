# 模拟做装 · 真实机制对齐与求解器重构设计

> 作者:wangjie
> 日期:2026-06-29
> 目标版本:PoE2 **0.5「Return of the Ancients」**(2026-05-29 发布;后续 0.5.2/0.5.4 为小补丁,做装词缀机制未被推翻;1.0 正式版未出)
> 状态:**审计 + 设计**(本阶段不动代码,先把真实机制与重构方案固化为单一事实来源)
>
> 配套交接文档:[`doc/CRAFT_ALGO_HANDOFF.md`](../../CRAFT_ALGO_HANDOFF.md)
> 上一版决策模型:[`doc/specs/20260629做装推荐决策模型/design.md`](../20260629做装推荐决策模型/design.md)

---

## 0. 摘要(一页纸结论)

**问题**:现有求解器(`src/shared/craft-solver/`)的搜索骨架与概率模型方向正确(加权命中 = `目标权重/可用池权重和`,与权威参考实现的 `_weighted_random_choice` 结构一致),但**对具体货币行为的建模过于简化、个别与真实机制不符**,导致"必成方案"的期望次数与可行性判断不可信。

**根因(按影响排序)**:
1. **亵渎完全没建模 Well of Souls「揭示 3 条玩家选 1」**——当前按单池一次加权随机算命中率,真实命中率远高于此。
2. **概率/期望用 happy-path 连乘**,没有统一处理"失败回退/重试",参考的 Rust 计算器用**吸收马尔可夫链(E=1/p 自环)**更严谨。
3. **过滤管线不完整**:缺 `min_mod_level`(Greater/Perfect 的本质)、`essence_only`/`desecrated_only` 池标记排除、`applicable_items` 精确匹配、两层权重(`weightKey` 能否 spawn 的 1/0 × `weights.csv` 真实数值)。
4. **精华约束不真实**:真实精华 `Lesser/Greater` 只能吃**蓝装**、`Perfect` 只能吃**稀有**(删1加保证),且**保证的是固定 mod_id(词条+tier)不保证数值**;当前建模未严格区分稀有度门槛。
5. **预兆体系严重不全且归类有误**:真实预兆按「货币 × 方向」精确成对,且 Whittling(删最低阶)、Homogenising(同 tag)、Omen of Light(只删亵渎)、Crystallisation(精华删除方向)等关键项缺失;`omens.ts` 命名/归属需重排。

**重构方向**:把货币/预兆/亵渎/精华/合金的**效果抽成声明式 catalog**,propagators 改为读 catalog;统一一条 **13 步过滤 + 加权命中**的概率引擎;期望计算升级为**吸收马尔可夫链**;预兆建模为**转移变换算子**;保底方案基于**真实约束**(制造槽一次性、亵渎 3 选 1、分裂垫词 1/4→1/3、精华稀有度门槛)重算。

**可信度策略(用户已定:宁缺毋滥)**:数据不足或机制存疑的方案**直接不展示**,只给有把握的;每条结论标注数据来源(真实权重/社区逆向/启发式);近似处显式提示,绝不把近似包装成精确。

---

## 1. 调研方法与证据可追溯性

本设计基于对两个社区逆向项目的系统精读(5 路并行 agent)+ poe2db/wiki 交叉验证:

- **`.codex_external/POE2-PathOfCrafting/`**(Python/FastAPI 后端 + 前端,带大量测试与知识文档):机制实现真相 + 测试事实库 + 0.5 机制文档。数据 pin 在 repoe-fork/pob-data commit `ce289e6`(2026-06-04,PoE2 0.5)。
- **`.codex_external/pyoe2-craftpath/`**(Rust + Python 绑定,做装路径计算器):学习严谨的概率/路径算法。
- **`.research/`**:从上述 backend 抽取的关键数据与源码副本(currency_configs/omens/desecration_bones/exclusion_groups/weights.csv 等)。

**证据标注规则**(贯穿第 2 节):
- `[测试]` = 被 `POE2-PathOfCrafting/backend/tests/` 的断言钉死(最高可信)。
- `[实现]` = 来自 `mechanics.py`/`modifier_pool.py` 等代码实现。
- `[文档]` = 来自 `crafting-mechanics-0.5.md`/`CRAFTING_SYSTEM_DESIGN.md`(注:该文档自述"代码与游戏冲突时描述的是代码")。
- `[web]` = poe2db / 官方 wiki / 社区 wiki 交叉验证。
- `[存疑]` = 来源间有分歧或参考实现自承认未验证,见第 5 节。

> 重要诚实声明:Python 部分行号经 agent 核对;Rust 部分(pyoe2-craftpath)行号为区段近似。凡 `[存疑]` 项**不得**在 UI 当作精确值展示。

---

## 2. PoE2 0.5 真实做装机制(事实层)

### 2.1 物品结构与词缀上限 `[测试]`

- 稀有度上限:Normal=0,Magic=2(**1 前缀 + 1 后缀**),Rare=6(**3 前缀 + 3 后缀**)。
- 满侧规则:某侧满时,加该侧词缀的货币要么强制对侧、要么失败(随货币而定)。
- 词缀有 `prefix`/`suffix` 两个**独立池**,抽取前已确定抽哪侧,不是抽完再分类。`[实现 modifier_pool.py:75-76,167]`

### 2.2 概率引擎:加权命中 + 13 步过滤管线(**核心**)`[实现]`

所有"加一条随机词缀"最终走:`roll_random_modifier`(`modifier_pool.py:158`)→ `_filter_eligible_mods`(`:188`)缩池 → `_weighted_random_choice`(`:269`)加权抽取。

**命中率 = 目标词缀权重 ÷ 经全部过滤后剩余的同侧 eligible 池权重和**。被过滤掉的词缀完全不进分母。`[实现 modifier_pool.py:289-301]`

**过滤顺序(任一不过即剔除)`[实现 modifier_pool.py:210-265]`**:
1. `required_ilvl > item_level` → 剔(ilvl 上限)
2. `min_mod_level 且 required_ilvl < min_mod_level` → 剔(**tier 下限 = Greater/Perfect 的本质**)
3. `mod_group ∈ 已有词缀的 group` → 剔(**同 family 每件仅一条**)
4. `exclusion_group ∈ 已占用互斥组` → 剔(编号互斥组)
5. 同侧已有 `ailment` tag → 剔新 ailment(`EXCLUSIVE_TAGS` 仅 `{'ailment'}`)
6. `excluded_patterns` 子串互斥(当前为空)
7. `applicable_items` 为空 → 剔
8. `exclude_desecrated 且 tag 含 desecrated_only` → 剔(**普通 roll 不出亵渎专属词**)
9. `exclude_essence 且 tag 含 essence_only` → 剔(**普通 roll 不出精华专属词**)
10. `is_exclusive`(unique 专属)→ 剔
11. `_is_unique_only_mod_group`(硬编码,如身甲不能出 ES 回复)→ 剔
12. `_is_mod_applicable_to_category`(物品类别/武器类型匹配)→ 剔
13. 最后过 `exclusion_service.filter_available_mods`(基于 `exclusion_groups.json` 的 regex pattern 跨家族互斥)

`[测试]` 钉死:权重 100:1 时高权重被选 >50 倍;**权重 0 永不被选**;ilvl 过滤(ilvl30 拿不到 ilvl40/75 词缀);`min_mod_level` 过滤低 tier;mod_group 排除;tier 唯一性(同 group 每类别 tier 不重复)。

### 2.3 两层权重数据 `[实现]`

| 层 | 来源 | 含义 | 用途 |
|---|---|---|---|
| **PoB weightKey/weightVal** | `ModItem.json` | `weightVal` 仅 **1/0**(能否 spawn) | 适用性判定(FIRST-MATCH-WINS) |
| **真实权重 weights.csv** | `source_data/weights.csv` | 真实数字(1000/750/…按 tier 分列) | 概率数值 |

- `weights.csv`:Tab 分隔,列 = `BASE TYPE NAME 1..13(各tier权重) order`。**BASE 含属性变体**(如 `BOOTS (INT)`、`SHIELD (STR/INT)`),这是力敏/力智词缀池区分的来源。`[实现 weights_loader.py:131,20-97]`
- `weightKey` FIRST-MATCH-WINS:按 weightKey 数组顺序,第一个匹配 item 的 key 决定 weightVal;末尾通常有 `default` 兜底。`[实现 modifier_pool.py:682-713]`
- **覆盖率非全量**:`get_effective_weight` 查不到 weights.csv 时回退固定 **100**,概率会失真。`[实现 modifier_pool.py:745-746]`
- `essence_only`/`desecrated_only`/`alloy_only` 词缀在 PoB 里 weight=0,由 loader **显式合成进池**并打专属 tag,不参与普通 roll。`[实现 modifier_loader.py:111-271]`

### 2.4 货币机制总表

| 货币 | 作用 | 稀有度要求 | 数量 | 随机性 | 变体(Greater/Perfect) | 证据 |
|---|---|---|---|---|---|---|
| Transmutation | Normal→Magic | Normal | 加 1(变体可 2) | 随机 | 抬 min_mod_level(文档示例 55/70) | `[测试][实现:67]` |
| Augmentation | Magic 加 1 | Magic 且 <2 | 加 1,**强制空缺侧** | 随机 | 抬 min_mod_level | `[测试][实现:118]` |
| Alchemy | Normal→Rare | Normal | **默认 4**,前后缀均>0 | 随机 | 无 | `[测试][实现:159]` |
| Regal | Magic→Rare 保留+加 1 | Magic | 加 1 | 随机 | 抬 min_mod_level | `[测试][实现:211]` |
| Exalted | Rare 加 1 | Rare 有空位;满则失败 | 加 1 | 随机 | **Greater=min35 / Perfect=min50 或 75**`[存疑]` | `[测试][实现:262]` |
| Chaos | **删 1 + 加 1 同侧** | Rare 有词缀 | 净 0 | 随机 | 更好的池 | `[测试][实现:306]` |
| Annulment | 删 1 随机 | Rare 有词缀;删空降 Magic | 删 1 | 随机 | — | `[测试][实现:395]` |
| Divine | 重 roll 所有数值 | 有词缀 | 0 | 数值随机 | 配 Blessed 只洗 implicit | `[测试][实现:359]` |
| Vaal | 腐化(必变腐化态) | 未腐化 | — | 高随机 | 参考实现是**占位** | `[测试必腐化][实现占位]` |
| Chance | Normal 升随机稀有度 | Normal | — | 随机 | unique 路径**未实现** | `[实现占位]` |
| Fracturing | 锁 1 条为 fractured | Rare,**≥4 词缀**,无现存 fractured | 锁 1 | 随机选 | 见 2.8 | `[测试][实现]` |
| Essence | 见 2.5 | 见 2.5 | 加 1 保证 | 确定词条 | Perfect/Corrupted 走 remove_add | `[测试][实现:840]` |
| Desecration | 见 2.6 | Rare 未腐化 | 加 1 未揭示 | 揭示 3 选 1 | 骨头分级 | `[测试][实现:538]` |
| Runic Alloy | 删 1 + 加保证 crafted | Rare | 1(占 crafted 槽) | 确定词条 | 13 种,按槽给不同 mod | `[测试][实现]` |
| Catalyst | 首饰加品质 | ring/amulet | — | 85%+1%/15%+2% 上限20 | 12 种按 tag | `[测试][实现]` |

**关键**:Greater/Perfect **不是新逻辑**,而是 `currency_configs.json` 给同一 mechanic 注入 `min_mod_level` 缩池到高阶。`[实现 unified_factory.py:81, mechanics.py:280, :214]`

### 2.5 精华 Essence `[测试][实现]`

- 两套子机制(按 `essence_info.mechanic` 分支,`mechanics.py:999-1004`):
  - **`magic_to_rare`(Lesser / Greater)**:要求**输入 Magic** → 升 Rare + 加 1 保证词缀。Normal 直接失败("can only be applied to Magic items")。`[测试 test_essence_mechanics::test_lesser/greater_essence_on_normal_fails]`
  - **`remove_add_rare`(Perfect / Corrupted)**:要求**输入 Rare 且 ≥1 词缀** → **删 1 随机 + 加保证**;若保证词缀所在侧已满,强制删该侧一条。`[测试 ::test_perfect_essence_*_removes_*_when_full(跑5次验证非随机)]`
- **保证的是具体 mod_id(固定词条 + tier),数值仍在该词条 stat_ranges 内随机 roll**。`[实现 mechanics.py:1185-1196]` 同名精华在不同装备类目保证不同词条。
- **同 mod_group 冲突阻止**:物品已有该 group 词缀时精华 `can_apply` 失败("already exists")。`[测试 ::test_*_essence_blocked_by_*]`
- 类别限制:精华仅适用其 `item_effects` 覆盖的类目(身甲精华用在剑上失败)。`[测试]`
- 深渊精华 Essence of the Abyss:加 `AbyssTargetMod`(深渊领主印记);物品已带印记/已有(未)揭示亵渎词时失败。`[测试 test_essence_abyss_restriction]`
- 配 Crystallisation 预兆:Perfect 精华的"删除"定向(左删前缀/右删后缀);但印记落点只看空槽,与预兆无关。`[测试 test_abyssal_lord_sinistral]`

> ⚠️ 注意:`[文档]` 提到还有"Normal(无前缀名)精华"也走 `magic_to_rare`;`[测试]` 只覆盖了 Lesser/Greater→Magic、Perfect→Rare。普通(Normal)精华的稀有度门槛**以 magic_to_rare 处理**,见第 5 节。

### 2.6 亵渎 Desecration / Well of Souls `[测试][实现][web]`

> ⚠️ **2026-06-30 核实纠正(权威机制 + 参考实现双证据)**：Well of Souls 揭示候选 = **该物品类型的 normal 池(对应前/后缀)+ 专属词混合**，至少 1 专属，**非只专属**。骨头部位只限**物品类目**(jawbone武器/rib护甲/collarbone首饰/cranium珠宝/vertebrae地图石)，**不限词类**——参考实现 desecration.py 的"jawbone=damage 词"映射是未验证的错误假设。代码已修(craft-solver：亵渎揭示池 = 该侧 normal + 专属；亵渎成为难词「无精髓 + 崇高<5%」的确定性锚，揭示 3 选 1 + 剥离循环必出，优于分裂不弃材，由 `desecViable` 判据约束只锚难词、不对易词浪费亵渎槽)。下方 §129/§134 "揭示=专属池"的建模据此废弃。

- **两阶段**:① 骨头在 **Rare 未腐化**物品上放一条**未揭示占位**(`is_unrevealed=True`,进 `unrevealed_mods`);② 到 **Well of Souls 揭示**——**揭示 3 条候选,玩家选 1**。`[web 确认 N=3;测试 TestWellOfSouls 多为空 pass、Abyssal Echoes skip → 参考实现自身未验证此处]`
- 骨头按**部位**限定可用物品类目`[实现 mechanics.py:586,599-605]`:jawbone=武器/箭袋,rib=护甲,collarbone=首饰,cranium=jewel,vertebrae=waystone。
- 骨头**分级**(min_modifier_level / max_item_level)`[存疑,见第5节]`:测试钉 Gnawed=1 / Preserved=40 / Ancient=75(`test_desecration_mechanics`);0.5 机制文档却写 Gnawed≤ilvl64、Ancient=min40。
- **只能用于 Rare**(Normal/Magic 失败);满 6 词缀失败(**不自动删**),除非物品带 `AbyssTargetMod` 则**替换**该印记。`[测试 ::test_bone_on_*]`
- 每件**最多 1 条亵渎词**;0.5 起亵渎词**不计入** 1-crafted 上限(独立)。`[实现][文档]`
- desecrated_only 词缀是**专属池**(深渊主题 + 四 boss 专属 Ulaman/Amanamu/Kurgal/Tecrod + 独特机制词),普通 roll 永不出现。`[实现][测试 boss tag]`
- 亵渎相关预兆:见 2.7。

### 2.7 预兆 Omens(全集,按「货币 × 方向」)`[测试][文档]`

预兆 = `OmenModifiedMechanic` **包装**基础 mechanic 的转移变换;多个预兆可叠加包裹。`[实现][测试 ::test_greater_plus_dextral_*]`

| 作用货币 | 预兆 | 效果 |
|---|---|---|
| **Chaos** | Whittling | 删**最低 required_ilvl** 词缀(尊重 fractured)|
| | Sinistral / Dextral Erasure | 只删前缀 / 只删后缀 |
| **Annulment** | Greater Annulment | 删 **2** 条 |
| | Sinistral / Dextral Annulment | 只删前缀 / 只删后缀 |
| | **Omen of Light** | **只删亵渎词**(渎灵循环关键)|
| **Exalted** | Greater Exaltation | 加 **2** 条(5 词缀时只加 1 到 6 为止)|
| | Sinistral / Dextral Exaltation | 只加前缀 / 只加后缀 |
| | Homogenising Exaltation | 加与现有**同 tag** 词缀;无匹配 tag 则**失败**;Greater+同化时第2条用**初始 tag 集**(tag 冻结)|
| | Catalysing Exaltation | 按催化剂 tag 放大权重(倍率 1+(q/20)×10)|
| **Regal** | Sinistral / Dextral Coronation | 只加前缀 / 只加后缀 + 升 Rare |
| | Homogenising Coronation | 加同 tag |
| **Alchemy** | Sinistral / Dextral Alchemy | 结果 **3 前缀+1 后缀** / **1 前缀+3 后缀** |
| **Perfect/Corrupted 精华** | Sinistral / Dextral Crystallisation | 精华的"删除"定向到前缀 / 后缀 |
| **Desecration** | Sinistral / Dextral Necromancy | 只加前缀 / 后缀未揭示词(满侧失败)|
| | Abyssal Echoes | 揭示时可重 roll 选项(参考实现 **skip 未实现**)|
| | Sovereign / Liege / Blackblooded | 保证 Ulaman / Amanamu / Kurgal 词缀 |
| | Putrefaction | 用至多 6 条亵渎词替换全部并腐化 |
| **Divine** | Omen of the Blessed | 只重 roll implicit |
| **Vaal** | Omen of Corruption | Vaal 必产生变化 |

优先级/匹配规则 `[测试]`:Dextral 优先级 > Homogenising;为 "Exalted Orb" 定义的预兆**子串匹配** "Perfect/Greater Exalted Orb",不匹配 "Chaos Orb"。
**方向约定**:**Sinistral=前缀(左)**,**Dextral=后缀(右)**。

### 2.8 分裂 Fracturing(含"垫词")`[测试][web]`

- 条件:**Rare + ≥4 显式词缀 + 无现存 fractured**;锁定 1 条随机词缀为永久不可移除。`[测试 test_fracturing::test_fracturing_requires_4_mods 等]`
- **不可分裂对象**:**未揭示亵渎词不能被分裂**(但**计入** 4 条门槛);深渊领主印记**可**被分裂。`[测试 ::test_unrevealed_mods_cannot_be_fractured / test_mark_*_can_be_fractured]`
- **垫词技巧 1/4→1/3 是真的** `[web 确认]`:有 4 条可分裂词时随机命中目标 = 1/4;若其中一条是亵渎词(不可分裂但占第 4 位),可分裂候选只剩 3 → 命中 = 1/3。**注意**:`POE2-PathOfCrafting` 文档没建模此技巧,但 wiki 明确证实。
- 分裂词对所有删除机制免疫(Chaos/Annul/Whittling/Sinistral Erasure 都不能删),但 **Divine 仍能重 roll 其数值**。`[测试 多条]`

### 2.9 合金 Runic Alloy / 催化剂 Catalyst `[测试][实现]`

- **合金**:13 种;机制 `remove_add_rare_crafted`(结构同 Perfect 精华:Rare 上删1加保证),但加的是**青字 crafted 词**,**每件最多 1 条 crafted**(第二个合金被拒)。按 `item_type` 给不同 mod;只适用 Rare。`[测试 test_alloy_mechanics]`
- **催化剂**:12 种;**只作用首饰(戒指/护身符,腰带不行)**;按 `matching_tags` 提升对应类词缀数值;每次 +1%(15% 概率 +2%),上限 20%;换类型品质归零。配 Catalysing Exaltation 时**权重倍率 = 1+(quality/20)×10**(满质 11×),用后清零品质。`[测试 test_catalyst_mechanics]`

### 2.10 互斥 Exclusion `[测试]`

两套并存:
- **编号互斥组**(`exclusion_groups.json` + `exclusion_service`,~38 组,regex pattern / ailment tag / applicable_items 限定)。典型:
  - 组1 敏属性、组2 智+敏智混合、组3 **所有技能等级词缀互斥**、组4 力+力混合;`[测试 test_exclusion_groups]`
  - 混合属性 Str+Dex 与 Str+Int 互斥;Dex+Int 与纯 Int 互斥。
  - 武器专属(按 item_category 生效):弓额外箭、弩装填、连枷额外伤害、wand 火伤 vs 元素伤(amulet 上不冲突);暴击/法术/投射物/药剂多组。`[测试 test_exclusion_service]`
- `modifier_exclusions.json`:按 slot 排除(如 ES 混合词缀只许身甲,不许靴/手)。

### 2.11 物品分类与词缀池划分 `[实现 item_classification.py]`

- **7 种 ArmorCategory**:`str / dex / int / str_dex / str_int / dex_int / str_dex_int`,各对应防御类型(STR→Armour、DEX→Evasion、INT→ES、混合→组合)。`ARMOR_DEFENSE_PATTERNS` 保证"力敏护甲"不出"增加护甲"等。这是力敏/力智防具词缀池精确切分的依据。
- 武器分 caster(staff/wand/sceptre)vs attack;`weightKey="weapon"` 排除 caster;**warstaff(四相杖,近战)与 staff(法杖)严格区分**,避免近战长杖继承法术词。`[实现 pob_data_loader._determine_category:777-783]`
- 首饰 = ring/amulet/belt;盾按属性分类。

### 2.12 各物品类型亵渎/精髓词缀数量(真实数据)`[测试 test_mod_counts]`

格式 (亵渎前,亵渎后,精髓前,精髓后);精髓数含 +1前+1后的深渊领主印记。摘录(本 case 相关):

| 类别 | 亵前 | 亵后 | 精前 | 精后 |
|---|---|---|---|---|
| warstaff(四相/长杖) | 3 | 3 | 5 | 3 |
| staff(法杖) | 6 | 6 | 1 | 3 |
| bow | 8 | 9 | 9 | 4 |
| amulet | 11 | 20 | 3 | 1 |
| ring | 7 | 15 | 3 | 1 |
| body_armour | 0 | 11 | 3 | 2 |

> **本文档把这张表视为最硬的 ground truth**:它用真实 POB 数据钉死了"某类装备到底有几条亵渎/精髓专属词",可用于校验我们 craft.json 的池子是否完整。

---

## 3. 当前项目实现审计(差距分析)

逐模块对照第 2 节真实机制(代码引用基于已读 `src/shared/craft-solver/`):

### 3.1 `pool.ts` — 概率引擎(差距大)
现状:`evaluatePoolHit` 只做 `gen + ilvl≤物等 + occupiedFamilies` 过滤,命中 = `targetWeight/totalWeight`。
**缺失**:① `min_mod_level`(无法表达 Greater/Perfect 缩池);② `essence_only`/`desecrated_only` 排除(普通 roll 会错误地把专属词算进池);③ `applicable_items` 精确匹配 + 物品分类(力敏/力智防具切分靠 UI 文本启发式,不在引擎);④ exclusion_group(部分由 craft-exclusions.json 在别处做);⑤ ailment tag 互斥;⑥ 两层权重(weightKey 1/0 × weights.csv)。
→ **第 2.2 节的 13 步过滤是引擎应有的样子**。

### 3.2 `state.ts` — 目标分析(基本可用)
`analyzeTargets`/`tierMatches`/`stateSignature` 结构合理。`stateSignature` 用字符串编码,可被位掩码替代以提速(见 6.4)。

### 3.3 `propagators.ts` — 14 个货币边(逐项)
- `exaltEdges`/`exaltFloorEdges`:方向对;`EXALT_FLOORS` 写死 35/50,应改读 `currency_configs`(且 Perfect 数值存疑 50 vs 75)。
- `chaosEdges`/`chaosRefillEdges`:**与真实有出入**——真实 Chaos 是"随机删1+随机加1同侧",定向删要靠 Erasure/Whittling 预兆;当前假设能"定向删坏词"。
- `desecrationEdges`:**最大缺口**——单池一次加权随机,**没有 Well of Souls 3 选 1、没有骨头部位/分级**;命中率严重偏低。
- `desecrateDecoyEdges`/`fractureEdges`:垫词 1/4→1/3 **方向正确**(web 证实),但"亵渎词不入分裂池"与"未揭示词不可分裂但计入门槛"需对齐表述。
- `essenceEdges`/`perfectEssenceEdges`:**稀有度门槛不严**——真实 Lesser/Greater 必须**蓝装**、Perfect 必须**稀有删1加保证**;当前对 magic/rare 分支处理需按 2.5 收紧;且"保证 mod_id 不保证数值"未体现。
- `annulEdges`:真实纯随机;当前按"删 unwanted/filler"近似(应配 Whittling/Erasure/Light 预兆才定向)。
- `greaterExaltationEdges`:对(加两条);命名应统一 Omen of Greater Exaltation。
- 缺:Homogenising、Catalysing、Necromancy、Putrefaction、合金、催化剂、Divine(数值微调)。

### 3.4 `search.ts` — 路径搜索(可升级)
happy-path beam search + 概率连乘 + `Σ1/p` 期望。**应升级**为吸收马尔可夫链(E=1/p 自环统一处理重试),并显式建模"失败回退/删错词"的退化边(见 6.4)。

### 3.5 `guaranteed.ts` — 保底方案(核心,需对齐真实约束)
v2 的 6 锚定 + 三维槽位穷举框架**思路好**,但:
- 精髓"必成顶阶"忽略了稀有度门槛与"保证 mod_id 不保证数值"。
- 亵渎期望次数应基于 **3 选 1** 重算(命中率 = 1−(1−p)³ 近似,或更精确的 3 抽取最优)。
- 完美崇高 min_mod_level 数值存疑(50 vs 75),影响顶阶池权重。
- "给足通货必成"的措辞要按真实机制收敛:精华/合金各占一次性槽,多 T1 目标在已稀有装上只能靠崇高 RNG + 亵渎 3 选 1 + 分裂锁定,不能无条件"必成"。

### 3.6 `omens.ts` — 预兆(需重排)
现有仅 `OMEN_EXALT`(Exaltation 方向)+ `OMEN_CRYSTAL` + `OMEN_HAND`。**应按 2.7 全表**重建,按「货币 × 方向」精确命名,补 Whittling/Erasure/Annulment/Light/Homogenising/Coronation/Necromancy。

### 3.7 数据层(`assets/craft.json` + `craft-weights.json` + `craft-exclusions.json`)
- craft.json 已分 normal/desecrated/essence/socketable,但**缺 essence_only/desecrated_only/alloy 的统一 tag 体系**与两层权重。
- craft-weights.json ~46% 真实覆盖,缺则回退占位(与参考实现回退 100 同病)。
- 可用 2.12 的词缀数量表校验池完整性。

---

## 4. 不可照抄:参考实现自身缺陷清单

`POE2-PathOfCrafting` 是很好的机制参考,但**以下是它自己的占位/bug,我们不能学**:
1. `simulator.py` **没有蒙特卡洛、没有期望次数**;`calculate_success_probability` 用错误的"词缀数占比"(不带权重、不分前后缀池),**与权重模型脱节**,勿照抄。`[实现 simulator.py:69-91]`
2. Vaal / Chance / Mirror / Hinekora's Lock 都是**占位实现**,概率非官方。
3. Desecration `min_modifier_level` 校验是**假的**(注释 "simplified check",直接 pass)。`[实现 mechanics.py:578-582]`
4. **Annulment-with-Omens 漏过滤 fractured**(疑似 bug,可能误删分裂词)。`[实现 mechanics.py:2157-2160]`
5. `_get_desecrated_modifiers`/`_create_desecrated_modifier` 是不被主路径调用的遗留死代码(关键词+倍数硬编码)。
6. Well of Souls 的 3 选 1 / 重 roll 在该项目**未实现(空 pass / skip)**——所以 N=3 的依据来自 web,不是它。

→ 启示:**算法要学 pyoe2-craftpath 的概率模型 + POE2-PathOfCrafting 的过滤/机制约束 + 测试断言;期望次数和保底策略是我们自己的核心价值,要做得比两个参考都对。**

---

## 5. 数值分歧与存疑点(诚实标注)

| 项 | 来源A | 来源B | 处理 |
|---|---|---|---|
| Perfect Exalted min_mod_level | currency_configs=**50** `[实现]` | 测试=**75**(配同化=45)`[测试]` | **存疑**:实现时以数据文件实测为准,UI 不展示绝对 tier 概率,只展示相对难度 |
| 骨头分级 | 测试 Gnawed1/Preserved40/Ancient75 | 文档 Gnawed≤ilvl64/Ancient=min40 | **存疑**:亵渎本就标"近似",按 2.6 谨慎建模,UI 标注 |
| Well of Souls 揭示 N | web=**3 选 1** | 参考实现未实现 | 采信 web=3,但标注"社区"来源 |
| Alchemy 词缀数 | 测试/文档=**4** | ARCHITECTURE=4-6 | 采信 4(测试钉死) |
| Normal(无前缀)精华稀有度 | 文档=magic_to_rare | 测试只测 Lesser/Greater | 按 magic_to_rare 处理,标注 |
| 普通亵渎真实权重 | 官方未公开 | — | 占位,UI 明确"亵渎概率为估算" |

**原则**:凡本表项,UI **不展示精确概率数值**,只展示"相对难度/排序"和"数据来源标签";数据不足的方案按用户定的「宁缺毋滥」**直接不给**。

---

## 6. 重构设计方案

### 6.1 总体架构:声明式 catalog + 纯函数引擎

```
craft-solver/
  data/
    currencies.ts     # 声明式货币 catalog:{action, rarityReq, addCount, minModLevel, ...}
    omens.ts          # 声明式预兆 catalog:{appliesTo, transform: 'force-prefix'|'whittling'|...}
    bones.ts          # 亵渎骨头:{part, tier, applicableCategories, minModLevel}
  engine/
    pool.ts           # 13 步过滤 + 加权命中(唯一概率来源)
    transitions.ts    # 把 catalog 项 + 预兆算子 编译成状态转移
    markov.ts         # 吸收马尔可夫链:解 E=1/p,算期望通货
    classify.ts       # 物品分类 + 力敏/力智词缀池切分
  solve/
    routes.ts         # 省钱备选(状态图 + markov)
    guaranteed.ts     # 保底方案(真实约束 + 风险序)
    feasibility.ts    # 合法性
```
**原则**:新版本增删改货币/预兆**只动 data/**;引擎与求解器不变。这是版本兼容的关键(交接文档路线图 §7.4 的落地)。

### 6.2 数据层重构
1. craft.json 每条词缀补 `tags`(含 `essence_only`/`desecrated_only`/`alloy_only`)、`modGroup`、`exclusionGroups`、`applicableItems`。
2. 两层权重:`weightKey` 判能否 spawn(1/0)× `weights.csv` 真实数值;缺真实值时**标记"占位"**而非静默回退。
3. 物品分类按 2.11 的 7 种 ArmorCategory + caster/attack/warstaff 切分,取代 UI 文本启发式。
4. 用 2.12 词缀数量表写一个**数据自检**(dist 前校验 craft.json 各类目亵渎/精髓词缀数与真实表一致)。

### 6.3 概率引擎:13 步过滤 + 加权命中
严格实现 2.2 的 13 步顺序。命中率 = 目标权重 / 过滤后 eligible 池权重和。Greater/Perfect 通过 `minModLevel` 缩池;Catalysing 通过 tag 权重倍率。

### 6.4 期望/路径模型:吸收马尔可夫链
- 状态 = 目标相关词缀的**位掩码**(替代字符串 signature,提速 + 便于矩阵)。
- 每个货币转移显式产出"成功"和"失败/退化"两类后继,概率归一。
- 自环(原地重试)解出 `E=1/p`;"失败删错词需回退清理"建模为退化边。
- 期望通货 = 解线性系统 `(I−Q)E=c`,比 happy-path `Σ1/p` 更准(尤其多步依赖、环路)。
- `proximity`(未满足目标的加权计数,稀有词缀权重更高)作 beam 剪枝键。

### 6.5 预兆 = 转移变换算子
预兆不写成 14 个特判分支,而是 catalog 里声明 `transform`,引擎把基础转移**塌缩**:
- `force-prefix/suffix` → 只保留该侧候选(分母缩小,命中率升)。
- `whittling` → 删除转移定向到最低 required_ilvl 词缀(概率→1)。
- `light` → 删除只作用亵渎词。
- `homogenising` → 候选限制为与现有同 tag(注意 Greater 时 tag 冻结)。
- `greater` → addCount=2。
- `crystallisation` → 精华删除侧定向。
组合预兆 = 算子叠加(注意 Dextral > Homogenising 优先级)。

### 6.6 保底方案:基于真实约束重算
- **一次性槽**:精华/合金各占"制造槽"一次(`craftedUsed`);亵渎占"亵渎槽"一次(每件 ≤1 亵渎词)。
- **亵渎命中**:按 Well of Souls **3 选 1** 重算(揭示 3 条中含目标的概率 ≈ 1−(1−p)³,p=目标在亵渎池权重占比;配 Necromancy 定向缩侧;配 boss 预兆保证特定词)。
- **精华**:Lesser/Greater 仅蓝装起手保证 1 条(不保证数值,Divine 后调);Perfect 在稀有装删1加保证顶阶(配 Crystallisation 保护)。
- **分裂**:垫词 1/4→1/3(亵渎词占位);锁错弃材,排风险序最前。
- **崇高 RNG**:多 T1 目标在已稀有装上的兜底,按真实 min_mod_level 缩池算命中。
- **风险序**:分裂锚 → 崇高 RNG(命中升序)→ 亵渎(3选1)→ 精华/合金/镶嵌(确定性)。
- **可达性**:仅当每个目标都有 chance>0 的真实途径才标"可做";否则给原因。

### 6.7 「宁缺毋滥」可信度策略(用户已定)
- 方案的每一步标 `confidence`:`real`(真实权重+测试钉死机制)/ `community`(社区逆向,如亵渎/Well of Souls)/ `heuristic`(启发式,如"该买别做")。
- **`heuristic` 且数据不足的方案不进 steps、不展示**(可选折叠提示)。
- 存疑数值(第 5 节)**不展示绝对概率**,只展示相对难度/排序 + 来源标签。
- 亵渎、占位权重处统一显示"概率为估算(社区逆向/官方未公开)"。

---

## 7. 验证机制:3-agent 互相校验 + 长杖黄金案例

> 对应用户要求:"改完之后用三个 agent 互相验证,以这个为目标,互相校验方案是否合理,据验证结果优化算法。"

### 7.1 黄金验证案例(来自用户截图,固化为回归基准)
- **基底**:双手武器 · 长杖(warstaff / 四相杖,近战),**物品等级 82**。
- **目标前缀(3,均 T1)**:
  1. 增加 #% 物理伤害(`LocalIncreasedPhysicalDamagePercent`)
  2. 增加 (75–79)% 物理伤害 + (175–200) 命中值(**物理+命中混合词缀**)
  3. 附加 # 全物理伤害(`LocalAddedPhysicalDamage`,flat)
- **目标后缀(3,均 T1)**:
  1. 全部近战技能等级 +#(**技能等级互斥组 3**)
  2. #% 暴击率
  3. #% 暴击伤害加成
- **机制看点**:前缀两条物理(增加% 与 混合% 是否互斥?需查 exclusion);"全部近战技能等级"是高价值难做后缀(技能等级组互斥,且 warstaff 精髓后缀仅 3 条);暴击率/暴击伤害是否同组互斥;完美崇高 min_mod_level 对顶阶池的影响;分裂垫词锁"技能等级"。
- 截图当前输出:必成 323 div+,第1步分裂(破裂石+Fractured Base+亡骨)锁"全部近战技能等级"×3.0,第2步完美崇高+右旋提升之兆命中暴击率…… → **这正是要被 3-agent 审的方案**。

### 7.2 三个 agent 的分工(互相校验,非串行)
1. **机制符合性 agent**:对照本文档第 2 节 + `.codex_external` 参考实现,检查方案每一步是否符合真实货币机制(稀有度门槛、3选1、互斥组、min_mod_level、分裂条件),指出任何"游戏里根本做不出/做法不对"的步骤。
2. **概率正确性 agent**:独立重算每步命中率与期望通货(用 2.2 的权重/过滤模型 + markov),核对求解器给的期望次数/总花费是否自洽,揪出"概率算错/期望偏乐观"的地方。
3. **玩家实战合理性 agent**:以资深玩家视角(参考 craft.json 真实权重 + 社区打法)判断方案是否"省钱、风险序合理、是否该买别做",对照截图的 323 div+ 是否离谱。

三者产出结构化结论(每条带证据 + 严重度),**交叉比对**:三方一致认可才视为"方案合理";有分歧的点回灌成优化项(任务 #4)。

### 7.3 据验证优化(任务 #4)
汇总三方分歧 → 修正 catalog/引擎/保底策略 → 在长杖 case 上回归 → 直到三方对该 case 的方案无重大异议。再扩展到 `doc/specs/做装样例集/` 的其余 case。

---

## 8. 分阶段实施路线(增量,不一次性推倒)

1. **阶段一 · 数据与引擎地基**:词缀 tag/modGroup/exclusion/applicableItems 补全;13 步过滤 `pool.ts`;物品分类 `classify.ts`;数据自检(2.12 表)。回归现有 84 测试不退。
2. **阶段二 · 货币 catalog 化**:currencies/omens/bones catalog;propagators 改读 catalog;补 Homogenising/Whittling/Light/Necromancy/Crystallisation/合金/催化剂/Divine。
3. **阶段三 · 概率模型升级**:markov 期望;routes 用状态图+markov。
4. **阶段四 · 保底方案真实约束**:guaranteed.ts 按 6.6 重算(3选1、稀有度门槛、垫词、风险序);可信度策略 6.7。
5. **阶段五 · 3-agent 互验 + 据验证优化**:第 7 节;长杖 case → 全样例集。
6. **阶段六 · UI**:渲染新 step 类型(亵渎3选1/合金/普通精髓/催化剂)与 confidence 标签;存疑项按宁缺毋滥隐藏。

每阶段:测试台全绿 + `tsc` web/node exit 0,再提交(推送/打包用户做)。

---

## 9. 验收与测试策略

- **移植参考项目的测试断言**为我们的单测(第 2 节 `[测试]` 项):稀有度门槛、6 词缀上限、精华 magic/rare 分支、分裂条件与免疫、互斥组、预兆方向与优先级、催化剂公式。
- **数据自检**:craft.json 各类目亵渎/精髓词缀数对齐 2.12 真实表。
- **黄金 case 回归**:长杖 case 的方案结构断言(锚定方式/风险序/可达性),三方 agent 校验通过。
- **可信度断言**:存疑项不输出绝对概率;heuristic 方案不进 steps。

---

## 10. 开放问题(待用户/实测确认)

1. Perfect Exalted 的 min_mod_level 究竟 50 还是 75?(影响顶阶池;建议用游戏内或 craft-weights 实测校准)
2. 骨头分级的 min/max level 精确值(Gnawed/Preserved/Ancient)。
3. Well of Souls 揭示是否恒为 3 选 1、是否受骨头品质影响选项数。
4. 长杖案例里"增加%物理"与"物理+命中混合"是否真互斥(决定该前缀组合是否合法)。
5. 是否要纳入合金/催化剂到保底方案(当前社区数据足够?),还是先按宁缺毋滥隐藏。

> 维护提醒:本文件是「真实机制 + 重构设计」的单一事实来源。任何机制认知更新或设计变更,回此同步;数值存疑项确认后,更新第 5 节并移除对应 UI 限制。

---

## 11. 第一轮落地 + 3-agent 验证结论(2026-06-29)

### 11.1 已落地的机制改动(craft-solver,测试 41 项全绿 + tsc web/node exit 0)
1. **omens.ts 重排补全**:按「货币×方向」精确定义(Coronation→富豪、Exaltation→崇高、Erasure→混沌、Annulment、Crystallisation→精华删除、Necromancy→亵渎、Whittling/Light/Greater)。
2. **亵渎 Well of Souls 3选1**:`pool.ts` 新增 `revealHitChance(p,3)=1-(1-p)³`,`guaranteed`/`propagators` 的亵渎命中改用它(标 `confidence:'community'`)。
3. **每步 confidence 标签**:`real`/`community`/`heuristic`,落地宁缺毋滥。

### 11.2 长杖黄金 case(§7.1)三方独立验证 → 揪出 4 大问题,已全部修复
| 问题 | 修复 | 验证 |
|---|---|---|
| **镶嵌滥用**:符文/魂核仅共享 statId 被当 explicit T1 必成(数值差 ~10×) | `buildInfo` socket 只匹配 `source==='socket'` 目标,严格隔离 | golden 断言无 socket step |
| **伪必成**:无界崇高 RNG(期望 78/145 次)标 `guaranteed=true` | `guaranteed` 改为「无高次 RNG 步骤(期望>20)」;低次拼概率仍算"给足通货可成" | golden 断言 `guaranteed=false` |
| **min_mod_level 缩池错**:`wantTop` 只留 tier===1,真实完美崇高是 ilvl≥阈值的所有 tier | `buildInfo` 改按 `PERFECT_EXALT_MIN_LEVEL=50` 缩池 | 暴击率分母 9725→18175、期望 77.8→145.4 |
| **该买别做漏触发**:基底名白名单只认戒指/腰带 | 改结构判据:`riskyCount=高次崇高+分裂锚+不可达 ≥2` 触发(任何基底);保留戒指/腰带商品供给维度 | 长杖触发 `kind:'base'`;golden 断言通过 |

**长杖 case 前后对比**:`guaranteed 6/6(伪)→ false`;3 条镶嵌"必成"→ 消失;附加全物理→完美精髓 Abrasion 必成;buyAdvice `null → base`「4 条只能高次 RNG/分裂锚,建议买成品/买分裂底材」;notes 增「⚠ 非确定性必成…崇高填槽需配湮灭剥离可能误删成型词」。

### 11.3 三方一致确认正确、予以保留
分裂锁技能等级(垫词 1/3)、风险序(分裂→崇高→亵渎→精髓)、6 条目标长杖合法共存、9725 分母核算、3选1 公式取向。

### 11.4 残留待办(下一轮,价值排序)
1. **`Σ1/p` 偏乐观**:假设湮灭能定向删错词,真实湮灭随机删会误删成型词 → 应建模"误删惩罚"(吸收马尔可夫链退化边,§6.4),期望比当前更高。
2. **存疑数值不展示绝对概率**:当前 step 仍显示"单次 0.7%/期望 145.4",按 §6.7 应对 `min_mod_level` 存疑场景只展示相对难度+来源标签。
3. **min75 分支**:若确认完美崇高是 min75,暴击率 T1(ilvl73)不可达 → 该目标应判 unreachable 而非高次 RNG(§5/§10 待实测)。
4. **精髓途径优先**:本 case 暴击精髓 Seeking 最高仅 T3(达不到 T1),故无效;但一般情形应让"有精髓可保底"的目标优先精髓而非崇高(分配阶段已支持,需校验 essence family 匹配覆盖率)。
5. UI 渲染 buyAdvice/confidence/新 step 类型(§8 阶段六)。

## 12. 第二轮落地(2026-06-30)

本轮按 §11.4 价值排序推进,测试全绿(craft-solver 47 + 渲染层)、tsc node/web exit 0,逐项提交+推送+打包。

### 12.1 #1 `Σ1/p` → 吸收马尔可夫链误删惩罚(已落地,3 切片)
- **切片1 内核 `markov.ts`**:`expectedVisits(steps)` 解吸收马尔可夫链(高斯消元 `(I−Q)^T v=e0`),返回每步期望执行次数。无退化链每步=`1/p`,与旧 `Σ1/p` 完全一致;退化边 `degradeTo/degradeProb` 表达"随机删除误删已成型词→退回更早步"。纯函数、向后兼容。
- **切片2 `guaranteed` 接入**:风险序步骤链解出 `visits[i]`,回填 `expectedTries` 并据此统一累加通货(替代散在 6 个循环的 `Σ1/p`)。退化边仅给崇高 RNG:`degradeProb=s/(s+1)`(s=同侧已成型崇高数),崇高加错词剥离会误删更早崇高目标。分裂锚 `fractured` 免疫剥离不被误删;精髓/亵渎确定性且排在崇高之后不受影响。`s=0` 时退化为 `1/p_ex`。验证:同侧双崇高朴素 `Σ1/p=8` → 计入误删 `≈14`。
- **切片3 `search` 接入**:`CraftRouteStep` 加可选 `gen`(仅 `exaltEdges`/`exaltFloorEdges` 标注),`currencyUse` 据此建链做同款退化;无 `gen` 步 `v=1/chance`,annul/chaos/精髓不受影响。
- **全部 golden 断言不变**(结构性,不依赖精确数值)。

### 12.2 #2 存疑数值不展示绝对概率(已落地)
完美崇高用存疑 `min_mod_level`(社区 50/75 未定)缩池 → 绝对期望不可信。`GuaranteedStep` 加 `estimatedOdds`(wantTop 完美崇高步标记);UI 估算步不显示精确 `×期望`,改显示相对难度档(中/高/极高·估算)+ tooltip 说明。三语补 `oddsMid/oddsHigh/oddsExtreme/oddsEstimateNote`。验证:长杖 `LifeLeech` T1(中等命中率完美崇高)UI 渲染档位而非 `×N`。

### 12.3 #5 UI 渲染 buyAdvice/confidence(已落地)
必成方案区渲染"该买别做"提示块(buyAdvice,此前被 UI 丢弃);非 real 步骤(亵渎=community)加"估算·社区逆向"来源标签,内联进目标列不破坏 grid。三语补文案。

### 12.4 #4 精髓途径优先 essence 覆盖率审计(已校验,无需修复)
审计 craft.json 全 33 类 847 条 essence 与各类 normal 池的 family/statId 匹配:
- statId 直接命中 normal = **476**;family=null = 288(34%)。
- 缺口细分:Alloy(合金,非精髓机制)127、Infinite(全属性三选一,statId=null)79、Abyss(深渊印记)52、其他真缺口 30。
- 真缺口核查:护甲类 `Essence of Enhancement` 加的是 **"% increased Armour/Evasion/Energy Shield" 三防混合词**,该词不在 normal 可选池(normal 仅单防/双防%)→ **essence-only 词,用户选不到此 target**,`family=null` 无害;Seeking(暴击)落在无暴击的护甲、Horror/Breach/Insanity 等为特殊主题精髓,同理。
- **结论**:精髓匹配覆盖率对"用户可选 target"完整,不存在"可选目标因命名漂移错失精髓保底"的 bug,#4 无需改动。

### 12.5 仍阻塞:#3 min75 分支
完美崇高 `min_mod_level` 究竟 50 还是 75 需游戏内实测(§5/§10 开放问题)。当前 `PERFECT_EXALT_MIN_LEVEL=50`;#2 的 `estimatedOdds` 已让 UI 对此类存疑值只展示相对难度,缓解了数值不确定的展示风险。实测确认后更新 §5 并移除对应限制。

### 12.6 附带修复
查价页 `MarketView` 在 i18n 三语化提交(`84e7134`)误删了"基底/宝石"输入框(`baseType` 逻辑沦为半死代码),本轮恢复 `field="type"` 输入框并补三语 key。

### 12.7 catalog 化(§6.1)落地切片1 + 收尾判断
- **已做**:崇高 `min_mod_level` 抽成 `catalog.ts` 的 `EXALT_VARIANTS`,消除 `propagators.EXALT_FLOORS` 与 `guaranteed.PERFECT_EXALT_MIN_LEVEL`(Perfect=50)的重复定义,版本调参只动一处。
- **收尾判断**:catalog 化目的是版本兼容(版本变只改 data/)。复盘全部版本敏感数据**均已 catalog 化**——min_mod_level(catalog.ts)、真实权重(craft-weights.json)、互斥组(craft-exclusions.json)、预兆方向(omens.ts)。propagators 剩余数字是 PoE2 固定机制规则(前后缀≤3、词缀≤6、分裂≥4),不随版本变。
- **§6.1 剩余部分(transitions 通用生成器 / data-engine-solve 目录重组)判定为过度工程,不做**:14 货币转移逻辑迥异(删+加/删/锁/3选1/保证),通用 transition 仍需逐货币特殊代码,catalog 只增间接层;目录重组纯机械、动所有 import、零行为收益。catalog 化收尾于切片1。

### 12.8 C1 端到端验证 + 剩余功能扩展可行性核查(代码已达数据极限)
**C1 端到端验证(已做)**:用真实 craft.json Warstaff 数据跑长杖 5T1 golden case,确认 markov/estimatedOdds/buyAdvice/风险序协同正确;**并暴露+修复一个集成缺陷**——估算步(完美崇高存疑 min_level → markov 天文期望 ×11055)的通货泄漏进 `guaranteedCost` 精确总价。修复:guaranteed 分流 `estimatedCurrency`,UI 总价只精确累加确定步、含估算步时标"＋估算"暖色 tooltip(§6.7 一致)。

**剩余功能扩展逐项可行性核查(按真实数据/机制证据,结论:基本全部卡数据或已隐含或低 ROI)**:
| 任务 | 核查结论 | 证据 |
|---|---|---|
| A1 合金 Runic Alloy | **低 ROI,跳过** | 合金加 Runic Ward/Tempest Bells/Socketed Augment effect 等**专属小众 crafted 词**,不在 normal 池、非玩家做装目标,"用合金保底某 target"场景几乎不出现(印证 §10 宁缺毋滥) |
| A2 Homogenising 同 tag 加词 | **缺数据,做不了** | craft.json 词条仅 7 字段(family/modName/tier/ilvl/weight/text/statId),**无 tag 字段**,`.research/` 源不在 |
| A2 Necromancy 定向亵渎 | **已隐含,无增益** | `eligibleMods` 按 gen 缩池 + `revealHitChance(p_des,3)` 已假设揭示在目标侧 = 等价于已带 Necromancy,显式建模不提高命中 |
| A3 催化剂 Catalyst | 边际 | 仅提升首饰类词数值,不影响能否做出 |
| B1 classify 精确分类 | **缺数据,仅搬家** | craft.json 无 category/defense 字段,护甲防御类型只能 `modDefenceStats(textEn)` 文本解析(现已实现),移引擎=纯搬家无精度收益 |
| B2 pool.ts 13 步过滤 | 边际 | normal/desecrated/essence 数据预分离已规避专属词混池 |

**结论**:craft-solver 已达到 craft.json 当前数据能支撑的完整度。**瓶颈不在代码,在数据**——后续实质提升需补社区逆向数据(词条 tag / defense category / 合金分离 / 真实权重当前仅 ~46% 覆盖),属工程外数据工作。代码侧真实机制对齐(§8 路线)到此达合理终点。

## 13. 数据瓶颈突破:从 pob-data 拉取(用户提供参考仓库文档后)

用户调研整理的 [`doc/poe2-crafting-repos-design-analysis.md`](../../poe2-crafting-repos-design-analysis.md) 指向真实数据源 **repoe-fork/pob-data@ce289e6**(PoE2 0.5,与 craft.json 同源),其数据可经 GitHub raw 直接获取 —— **推翻 §12.8「工程外」判断**:数据是可拉的。

### 13.1 tag(已补,解锁 Homogenising)
- **来源对齐**:`ModItem.json`/`ModVeiled.json` 每词缀带 `modTags`;pob `tradeHashes` key ↔ Pot `statId` 去 `explicit.stat_` 前缀,对齐 **93%**;pob `group` ↔ Pot `family`(命名差异故 tradeHash 更精确)。
- **产物**:`tools/build-craft-tags.cjs`(可复现,curl pinned commit + 提取)→ `craft-tags.json`(byStat 精确 + byFamily 兜底),**Pot 词条 tag 覆盖 82%**(4242/5185)。
- **接入**:`SolMod.tags` + `pool.eligibleMods(requireTags)` 缩池 + `propagators.homogenisingExaltationEdges`(目标与同侧成型词共享 tag → 同化预兆缩池提高命中);`lexicon.tagFor` 注入。无 tag 数据则不产生同化边(向后兼容)。

### 13.2 后续可补(同源可拉,价值排序)
- **currency_configs.json**(source_data)→ 确认 Perfect Exalt `min_mod_level`(50 vs 75 存疑),可解 §5/§10 → **#3 min75 分支**(此前判「阻塞实测」,实为数据可查)。
- **Essence.json + `_get_essence_mod_group` 映射**(seeking→CriticalStrikeChance / enhancement→AllDefences / infinite→AllAttributes…)→ 修正 §12.4 的 essence `family=null`(此前判无害,实可正确归类)。
- **weights.csv**(107KB)→ 但 46% 是其固有覆盖(参考实现查不到也回退 100),Pot 已用尽,拉取不提升。
- 架构启发(Provider 抽象 / buildMatrix+analyzer 分离)对当前规模仍判边际,不做。

### 13.3 currency_configs 确认(已拉,解 #3 + §5/§10 存疑)
拉 `currency_configs.json` 确认崇高变体 min_mod_level:**Exalted=无(0) / Greater=35 / Perfect=50**,与 `catalog.ts` 的 EXALT_VARIANTS **完全一致**。
- **§5/§10 存疑解除**:Perfect=50 是机制真值,测试 fixture 的 75 仅夹具;Pot 此前取 50 正确。
- **#3 min75 分支消解**:min50 < 暴击 T1(ilvl73),暴击 T1 在完美崇高池内可达,无「不可达」问题。此前 §11.4 #3 判「阻塞实测」,实为数据可查。
- **estimatedOdds 理由更新**:完美崇高单次命中率(min50 缩池)本可信,UI 隐藏绝对期望的真实理由是 **markov 误删退化使期望次数极端**(非概率存疑);`oddsEstimateNote` 文案已据此更正。
