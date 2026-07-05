# PoE2 异界机制调研（0.5.0 Return of the Ancients，截至 0.5.4；2026-07-05）

版本要点：0.5 终局大改——异界天赋树重做（311 点可全点满），八机制均有独立子树；Vaal Temple 0.5 转正核心。

## 通用石板前缀（所有 Precursor Tablet 共享）
- (3–7)% increased Quantity of Items found in your Maps
- (10–15)% increased Rarity of Items found in your Maps
- (3–7)% increased Pack Size in your Maps
- (15–25)% increased Magic Monsters in your Maps
- (10–15)% increased Rare Monsters in your Maps
- (10–15)% increased Gold found in your Maps
- (5–10)% increased Experience gain in your Maps

石板规则：白板1缀→魔法(1前+1后)；Arbiter 后可到4缀；插槽数=塔覆盖图的 waystone 词缀数(1-2缀1块/3-5缀2块/6+缀3块)。
石板 8 类（poe2db）：Breach / Expedition / Delirium / Ritual / Abyss / Irradiated / Overseer / Temple。

## 1. 裂隙 Breach
石板："Adds an Otherworldly Breach to a Map"。后缀：
- Your Maps which contain Breaches have (5–10)% chance to contain an additional Breach
- Your Maps which contain Breaches have (2–4)% chance to contain three additional Breaches
- (5–10)% increased Quantity of Breach Splinters dropped by Breach Monsters in your Maps
- Breaches in your Maps have (3–6)% increased Monster density
- Breaches in your Maps spawn (15–25)% increased Magic Monsters
- Breaches in your Maps spawn an additional Rare Monster
- Breaches in your Maps open and close (5–10)% faster（负面，避开）
- Breaches in your Maps contain 1 additional Clasped Hand（0.5 后价值大跌）
毕业：additional Breach / three additional + Splinter Qty + density；前缀 Quantity/Pack Size。
天赋：Rising Pyre(密度+40% 必点)、Crumbling Walls(单图至多11裂隙)、Frantic Invasion(碎片+40%)、Sustained Siege；避雷 Grasping Hands。
策略：堆密度刷 Splinter 合 Breachstone 打 Xesht，副产戒指项链。

## 2. 深渊 Abyss
石板："Adds Abysses to a Map"。后缀（不完全，0.5 待复核）：
- 1-2 additional Rare Monsters are spawned from Abysses in Map
- Abyss Pits in Map are twice as likely to have Rewards
- Abysses in Map have (10–20)% increased chance to lead to an Abyssal Depths
- (20–30)% increased chance for Abyssal Monsters in Map to have Abyssal Modifiers
毕业：Depths 几率 + Pit 奖励 + 额外稀有怪。
天赋：Lord of the Pit(70% 坑分裂)；派系 Ulaman(宝箱通货) vs Amu(稀有怪 Omen)；Heart of the Well 钻石珠宝。0.5 开荒首推。
策略：选派系深挖，堆坑分裂+深渊层，产通货/Omen/珠宝。

## 3. 祭坛 = Ritual（已确认；Shrine 只是 Irradiated/Overseer 小词缀）
石板："Adds Ritual Altars to a Map"。后缀：
- Monsters Sacrificed at Ritual Altars in your Maps grant (5–10)% increased Tribute
- Rerolling Favours at Ritual Altars in your Maps costs (10–15)% reduced Tribute
- Deferring Favours ... (10–15)% reduced Tribute
- Favours Deferred ... reappear (10–15)% sooner
- Ritual Altars in your Maps allow rerolling Favours an additional time
- Favours Rerolled ... (1–3)% chance to cost no Tribute
- Revived Monsters ... (15–25)% increased chance to be Magic / (10–15)% to be Rare
- Ritual Favours in your Maps have (15–25)% increased chance to be Omens
毕业：Omen 几率 + Tribute + 额外 reroll（刷 Omen of Whittling）。
天赋链：He Approaches → Ominous Portents → Spreading Darkness → Reinvigorated Sacrifices；0.5 Astrolabe/Head of the King 六图连锁 Boss。
策略：堆 Tribute/reroll 刷高价 Omen；King 连锁掉 T0。

## 4. 迷雾 Delirium
石板："Adds a Mirror of Delirium to a Map"。后缀：
- (5–10)% increased Stack size of Simulacrum Splinters found in your Maps
- Delirious Monsters Killed ... (5–10)% increased Reward Progress
- Delirium Fog ... lasts (3–6) additional seconds / dissipates (10–15)% slower
- Delirium ... increases (5–10)% faster with distance from the Mirror
- Delirium Monsters ... (5–10)% increased Pack Size
- Fog spawns (5–10)% increased Fracturing Mirrors
- Slaying Rare Monsters pauses the Delirium Mirror Timer for 2 seconds
- Encounters (5–10)% more likely to spawn Unique Bosses
- Encounters have (3–8)% chance to generate an additional Reward type
毕业：dissipates slower + additional Reward type + Splinter stack + Reward Progress。
天赋：雾消散减速30%、Is This About You or Me(解锁 Simulacrum Splinter 掉落必点)、大镜区石板双倍效果；与 Breach/Abyss 叠密度；中期策略。
策略：延雾+叠密度双吃，攒碎片打模拟窟。

## 5. 混沌试炼 Trial of Chaos（无石板）
入场券 Inscribed Ultimatum（终局 65+）。4/7/10 轮，Tribulation 三选一负面（28+种），Boss 轮掉 Soul Cores(15种)；10 轮 Boss 掉 Fates（Cowardly/Deadly/Victorious Fate，三件+Trials:10 券解锁 Trialmaster）。
"Vaultkey"不存在——金银铜 Treasure Key 属丝克玛试炼。
策略：只刷 10 轮本，选可规避 Tribulation，收 Soul Core+三 Fate 打 Trialmaster。

## 6. 探险 Expedition
石板："Adds a Kalguuran Expedition to a Map"。后缀：
- (5–10)% increased quantity of Artifacts dropped by Monsters in your Maps
- (5–10)% increased Quantity of Expedition Logbooks dropped by Runic Monsters in your Maps
- (10–15)% increased number of Rare Expedition Monsters in your Maps
- Your Maps contain (5–10)% increased number of Runic Monster Markers
- Expeditions in your Maps have +1 Remnant
- (3–6)% increased Effect of Remnants in your Maps
- (5–10)% increased Explosive Placement Range / Explosive Radius in your Maps
毕业：Artifacts + Logbook + Runic Markers。
0.5.4 探险有独立子树；0.5 改开放海洋 biome，机制刚改建议观望。
策略：堆 Artifact/Logbook 换币赌商店。

## 7. 神庙 = Vaal Temple（0.4 Fate of the Vaal → 0.5 转正）
石板：Temple Precursor Tablet —"Adds Vaal Beacons to a Map"。
⚠️ 后缀全表缺失（唯一硬缺口）——需补抓 poe2db.tw Temple Precursor Tablet 页。
策略：石板保底信标进庙，T3 房间路线优化，产腐化类奖励。

## 8. 丝克玛试炼 Trial of the Sekhemas（无石板，圣物系统）
入场券 Djinn Barya。圣物槽：2格 Seal/Urn；3格 Amphora/Tapestry；4格 Incense/Vase/Coffer（大圣物出高级词缀）。
圣物词缀：
- 前缀：% increased maximum Life / maximum Honour / Movement Speed / Rare Monsters take increased Damage / Bosses take increased Damage / Monsters deal reduced Damage / When you gain a Key, chance to gain another
- 后缀：+% to Honour Resistance(上限75%，特定词缀可到90%) / % increased quantity of Relics dropped / Keys dropped / % reduced Merchant Prices / +m Dodge Roll distance / An additional Room is revealed on the Trial Map
毕业：Honour Resistance 75% > Max Honour > Key/Relic qty > MS。
奖励：金银铜 Treasure Key 开箱（Time-Lost Jewels 等）；6 挑战圣物对应 Zarokh 专属掉落（The Last Flame→Temporalis 等）。
策略：堆荣誉抗+钥匙量速通，带挑战圣物博 Temporalis。

## 天赋树数据源
- 无 GGG 官方 PoE2 atlas JSON（atlastree-export 只有 PoE1）
- 替代：poe2db.tw（/tw/ 路径有繁中词缀文本可配词库）、poe2-tools/poe2-build-planner（vendored 树 JSON）、Gsolisen/poe2-theorycraft、maxroll planner
- 通用高价值节点：The Chosen Path(+100% 所选内容)、Partial Translations(20% 石板双倍)、Journey Ahead；共识跳过 Item Rarity

## 可信度备注
1. 石板数值区间多为 0.2~0.4 库表，以 poe2db.tw 为最终对齐源（poe2wiki/mobalytics 脚本 403）
2. Abyss 不完全、Temple 全缺 → 需补抓 poe2db
3. 天赋节点名来自聚合站，接入前对 poe2db 校验
4. 繁中词缀：poe2db.tw /tw/ 路径批量获取

来源：odealo.com precursor-towers-and-tablets-guide、maxroll.gg/poe2/resources/{breach,trial-of-chaos,trial-of-the-sekhemas}、timesaver.gg ritual/breach、aoeah.com 0.5 abyss/delirium/atlas、poecurrency.com 0.5.0、overgear.com temple-guide、pcgamesn 0.5.4、github.com/poe2-tools/poe2-build-planner
