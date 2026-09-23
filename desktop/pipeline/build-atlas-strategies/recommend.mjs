/**
 * 异界八机制手工推荐配置（数据来自 doc/research/game/atlas-mechanics-0.5.md + 社区共识）。
 * 与 snapshot 词缀全表在 index.mjs 合并产出 → game.db atlas_payload 单行。
 * 词缀引用（preset.affixes）用词缀英文原文（去数值区间的稳定片段），index.mjs 按规整化匹配回 affixPool。
 * 天赋节点名来自聚合站，UI 标注「社区整理」；数值区间一律不写死（沿用旧库表有过时风险）。
 * author: wangjie
 */

/** 版本与来源说明 */
export const VERSION = '0.5.x Return of the Ancients'
export const SOURCE_NOTE = {
  cn: '基于 0.5.x「上古回归」版本，词缀取自 poe2db 抓取快照，推荐组合与天赋为社区整理，不含具体数值区间。',
  tw: '基於 0.5.x「上古回歸」版本，詞綴取自 poe2db 抓取快照，推薦組合與天賦為社群整理，不含具體數值區間。',
  en: 'Based on 0.5.x Return of the Ancients. Affixes from a poe2db snapshot; presets and passives are community-curated, without exact value ranges.'
}

/**
 * 八机制推荐配置。affixes 用词缀英文「稳定片段」（不含 (min-max)），index.mjs 规整化后子串匹配 affixPool。
 * 无石板机制（chaos-trial/sekhema 的混沌部分）用 guide 攻略卡。
 */
export const MECHANICS = [
  // 1. 裂隙 Breach
  {
    key: 'breach',
    nameEn: 'Breach',
    baseType: 'Breach Precursor Tablet',
    kind: 'tablet',
    snapshotKey: 'Breach',
    name: { cn: '裂隙', tw: '裂痕', en: 'Breach' },
    overview: {
      cn: '堆裂隙密度与碎片产出，刷 Breach Splinter 合 Breachstone 打 Xesht，副产戒指项链。核心循环：石板保额外裂隙 + 密度 + 碎片量。',
      tw: '堆裂痕密度與碎片產出，刷裂痕碎片合裂痕石打 Xesht，副產戒指項鍊。核心循環：碑牌保額外裂痕 + 密度 + 碎片量。',
      en: 'Stack Breach density and Splinter output; farm Splinters into Breachstones for Xesht, with rings/amulets as byproducts. Core loop: tablets for extra Breaches + density + Splinter quantity.'
    },
    presets: [
      {
        key: 'graduation',
        name: { cn: '毕业·裂隙密度', tw: '畢業·裂痕密度', en: 'Endgame: Breach Density' },
        affixes: [
          'additional Rare Monsters when Stabilised',
          'increased Effectiveness of Rare Breach Monsters',
          'Breaches in Map have',
          'increased Rarity of Items found in Map'
        ],
        rationale: {
          cn: '稳定裂隙额外稀有怪 + 裂隙怪效用 + 裂隙群量，叠通用稀有度前缀，密度流拉满合石。',
          tw: '穩定裂痕額外稀有怪 + 裂痕怪效用 + 裂痕群量，疊通用稀有度前綴，密度流拉滿合石。',
          en: 'Extra Rares on stabilise + Breach monster effectiveness + Breach pack size, plus generic Rarity; max density for Breachstones.'
        }
      },
      {
        key: 'budget',
        name: { cn: '性价比·裂隙起步', tw: '性價比·裂痕起步', en: 'Budget: Breach Starter' },
        affixes: [
          'additional Rare Monsters when Stabilised',
          'increased Rarity of Items found in Map'
        ],
        rationale: {
          cn: '只保裂隙额外稀有怪 + 通用稀有度，便宜好合，前期起步够用。',
          tw: '只保裂痕額外稀有怪 + 通用稀有度，便宜好合，前期起步夠用。',
          en: 'Just extra Breach Rares + generic Rarity; cheap to roll, enough to start.'
        }
      }
    ],
    passives: [
      { name: 'Rising Pyre', priority: 1, tag: 'must', desc: { cn: '裂隙密度 +40%，必点核心节点。', tw: '裂痕密度 +40%，必點核心節點。', en: '+40% Breach monster density; core must-pick.' } },
      { name: 'Frantic Invasion', priority: 2, tag: 'must', desc: { cn: '碎片掉落 +40%，直接放大产出。', tw: '碎片掉落 +40%，直接放大產出。', en: '+40% Splinters; directly scales output.' } },
      { name: 'Crumbling Walls', priority: 3, tag: 'good', desc: { cn: '单图最多可达 11 个裂隙，密度流首选。', tw: '單圖最多可達 11 道裂痕，密度流首選。', en: 'Up to 11 Breaches per map; top pick for density.' } },
      { name: 'Sustained Siege', priority: 4, tag: 'good', desc: { cn: '延长裂隙开放时间，慢速清怪更友好。', tw: '延長裂痕開放時間，慢速清怪更友好。', en: 'Breaches stay open longer; friendlier for slower clears.' } },
      { name: 'Grasping Hands', priority: 5, tag: 'avoid', desc: { cn: '0.5 后 Clasped Hand 贬值，收益低，避雷。', tw: '0.5 後緊握之手貶值，收益低，避雷。', en: 'Clasped Hand devalued in 0.5; low value, skip.' } }
    ],
    notes: {
      cn: '0.5 版本 Clasped Hand 掉落价值大跌，相关词缀（contain additional Clasped Hand）与节点收益走低。',
      tw: '0.5 版本緊握之手掉落價值大跌，相關詞綴（額外緊握之手）與節點收益走低。',
      en: 'In 0.5 the Clasped Hand dropped sharply in value; the "additional Clasped Hand" affix and related nodes are now weak.'
    }
  },

  // 2. 深渊 Abyss
  {
    key: 'abyss',
    nameEn: 'Abyss',
    baseType: 'Abyss Precursor Tablet',
    kind: 'tablet',
    snapshotKey: 'Abyss',
    name: { cn: '深渊', tw: '深淵', en: 'Abyss' },
    overview: {
      cn: '选派系深挖，堆坑分裂 + 深渊层几率，产通货 / Omen / 珠宝。0.5 开荒首推机制，回报稳。',
      tw: '選派系深挖，堆坑分裂 + 深淵層機率，產通貨 / Omen / 珠寶。0.5 開荒首推機制，回報穩。',
      en: 'Pick a faction and dig deep; stack pit splitting + Abyssal Depths chance for currency, Omens, and jewels. A top 0.5 league-start mechanic with steady returns.'
    },
    presets: [
      {
        key: 'graduation',
        name: { cn: '毕业·深渊层', tw: '畢業·深淵層', en: 'Endgame: Depths' },
        affixes: [
          'increased chance to lead to an Abyssal Depths',
          'twice as likely to have Rewards',
          'additional Rare Monsters are spawned from Abysses',
          'chance for Abyssal monsters in Map to have Abyssal Modifiers'
        ],
        rationale: {
          cn: '深渊层几率 + 坑奖励翻倍 + 额外稀有怪，直冲无尽深渊拿高价掉落。',
          tw: '深淵層機率 + 坑獎勵翻倍 + 額外稀有怪，直衝無盡深淵拿高價掉落。',
          en: 'Depths chance + doubled pit rewards + extra Rares; push into Abyssal Depths for premium drops.'
        }
      },
      {
        key: 'budget',
        name: { cn: '性价比·多坑', tw: '性價比·多坑', en: 'Budget: More Pits' },
        affixes: [
          'Abysses in Map spawn',
          'twice as likely to have Rewards',
          'increased Rarity of Items found in Map'
        ],
        rationale: {
          cn: '堆坑内怪量 + 奖励翻倍，便宜稳定刷通货。',
          tw: '堆坑內怪量 + 獎勵翻倍，便宜穩定刷通貨。',
          en: 'Pit monster count + doubled rewards; cheap and steady currency.'
        }
      }
    ],
    passives: [
      { name: 'Lord of the Pit', priority: 1, tag: 'must', desc: { cn: '70% 几率坑洞分裂，深渊核心必点。', tw: '70% 機率坑洞分裂，深淵核心必點。', en: '70% chance for pits to split; core Abyss must-pick.' } },
      { name: 'Heart of the Well', priority: 2, tag: 'good', desc: { cn: '解锁钻石珠宝掉落，深渊专属收益。', tw: '解鎖鑽石珠寶掉落，深淵專屬收益。', en: 'Unlocks diamond jewel drops; Abyss-exclusive reward.' } },
      { name: 'Faction: Ulaman', priority: 3, tag: 'good', desc: { cn: '派系乌拉曼：偏宝箱与通货，稳收益路线。', tw: '派系烏拉曼：偏寶箱與通貨，穩收益路線。', en: 'Ulaman faction: chests and currency; the steady route.' } },
      { name: 'Faction: Amanamu', priority: 4, tag: 'good', desc: { cn: '派系阿曼阿姆：偏稀有怪与 Omen，博高价。', tw: '派系阿曼阿姆：偏稀有怪與 Omen，博高價。', en: 'Amanamu faction: Rares and Omens; higher-variance value.' } }
    ],
    notes: {
      cn: '两派系子树互斥，按目标（通货 vs Omen/珠宝）二选一深挖，不要平摊。',
      tw: '兩派系子樹互斥，按目標（通貨 vs Omen/珠寶）二選一深挖，不要平攤。',
      en: 'The two factions are mutually exclusive; commit to one (currency vs Omen/jewels) rather than splitting.'
    }
  },

  // 3. 祭坛 = Ritual
  {
    key: 'ritual',
    nameEn: 'Ritual',
    baseType: 'Ritual Precursor Tablet',
    kind: 'tablet',
    snapshotKey: 'Ritual',
    name: { cn: '祭坛（仪式）', tw: '祭壇（儀式）', en: 'Ritual' },
    overview: {
      cn: '堆祭品 Tribute / 重掷次数刷高价 Omen（如 Omen of Whittling）；六图连锁触发 King 连锁掉 T0。用户口中的「祭坛」即此机制。',
      tw: '堆祭品 Tribute / 重擲次數刷高價 Omen（如剝除預兆）；六圖連鎖觸發王之連鎖掉 T0。使用者口中的「祭壇」即此機制。',
      en: 'Stack Tribute / reroll count to farm high-value Omens (e.g. Omen of Whittling); the six-map chain triggers the King boss for T0 drops. This is the "altar" mechanic players refer to.'
    },
    presets: [
      {
        key: 'graduation',
        name: { cn: '毕业·预兆流', tw: '畢業·預兆流', en: 'Endgame: Omens' },
        affixes: [
          'increased chance to be Omens',
          'allow rerolling Favours',
          'grant',
          'chance to cost no Tribute'
        ],
        rationale: {
          cn: 'Omen 几率 + 额外重掷 + 祭品加成，刷崇高预兆等高价 Omen 的黄金组合。',
          tw: 'Omen 機率 + 額外重擲 + 祭品加成，刷剝除預兆等高價 Omen 的黃金組合。',
          en: 'Omen chance + extra reroll + Tribute gain; the go-to combo for farming high-value Omens.'
        }
      },
      {
        key: 'budget',
        name: { cn: '性价比·多重掷', tw: '性價比·多重擲', en: 'Budget: More Rerolls' },
        affixes: [
          'allow rerolling Favours',
          'reduced Tribute',
          'increased chance to be Omens'
        ],
        rationale: {
          cn: '额外重掷 + 降低重掷花费，便宜提高 Omen 命中。',
          tw: '額外重擲 + 降低重擲花費，便宜提高 Omen 命中。',
          en: 'Extra reroll + cheaper rerolls; a cheap way to hit more Omens.'
        }
      }
    ],
    passives: [
      { name: 'He Approaches', priority: 1, tag: 'must', desc: { cn: '仪式链起点，解锁 King 连锁，必点。', tw: '儀式鏈起點，解鎖王之連鎖，必點。', en: 'Start of the Ritual chain; unlocks the King chain. Must-pick.' } },
      { name: 'Ominous Portents', priority: 2, tag: 'must', desc: { cn: '大幅提高 Omen 出现几率，预兆流核心。', tw: '大幅提高 Omen 出現機率，預兆流核心。', en: 'Greatly raises Omen chance; core of the Omen route.' } },
      { name: 'Spreading Darkness', priority: 3, tag: 'good', desc: { cn: '扩大仪式范围与产出，链条中段。', tw: '擴大儀式範圍與產出，鏈條中段。', en: 'Expands Ritual scope and output; mid-chain.' } },
      { name: 'Reinvigorated Sacrifices', priority: 4, tag: 'good', desc: { cn: '复活怪更易稀有，提高祭品价值。', tw: '復活怪更易稀有，提高祭品價值。', en: 'Revived monsters more likely Rare; raises Tribute value.' } }
    ],
    notes: {
      cn: '0.5 Astrolabe / Head of the King 六图连锁 Boss 是本机制高价来源，注意攒图。',
      tw: '0.5 星盤 / 王之首六圖連鎖 Boss 是本機制高價來源，注意攢圖。',
      en: '0.5 Astrolabe / Head of the King six-map chain boss is the high-value source; save maps for it.'
    }
  },

  // 4. 迷雾 Delirium
  {
    key: 'delirium',
    nameEn: 'Delirium',
    baseType: 'Delirium Precursor Tablet',
    kind: 'tablet',
    snapshotKey: 'Delirium',
    name: { cn: '迷雾', tw: '迷霧', en: 'Delirium' },
    overview: {
      cn: '延雾 + 叠密度双吃，攒 Simulacrum Splinter 打模拟窟；与裂隙 / 深渊叠密度效果最佳，属中期策略。',
      tw: '延霧 + 疊密度雙吃，攢類像碎片打類像窟；與裂痕 / 深淵疊密度效果最佳，屬中期策略。',
      en: 'Extend the fog and stack density together; hoard Simulacrum Splinters for Simulacrum. Best layered with Breach/Abyss density; a mid-game strategy.'
    },
    presets: [
      {
        key: 'graduation',
        name: { cn: '毕业·延雾产出', tw: '畢業·延霧產出', en: 'Endgame: Fog & Rewards' },
        affixes: [
          'dissipates',
          'lasts',
          'increased Stack size of Simulacrum Splinters',
          'more likely to spawn Unique Bosses'
        ],
        rationale: {
          cn: '雾消散减速 + 延长雾时长 + 碎片堆叠 + 更易出传奇 Boss，延长高层雾拉满产出。',
          tw: '霧消散減速 + 延長霧時長 + 碎片堆疊 + 更易出傳奇 Boss，延長高層霧拉滿產出。',
          en: 'Slower dissipation + longer fog + Splinter stack + more Unique Bosses; extend high-tier fog to max output.'
        }
      },
      {
        key: 'budget',
        name: { cn: '性价比·碎片', tw: '性價比·碎片', en: 'Budget: Splinters' },
        affixes: [
          'increased Stack size of Simulacrum Splinters',
          'increased Fracturing Mirrors',
          'increased Rarity of Items found in Map'
        ],
        rationale: {
          cn: '碎片堆叠 + 碎裂镜子，专注攒模拟窟碎片。',
          tw: '碎片堆疊 + 碎裂鏡子，專注攢類像窟碎片。',
          en: 'Splinter stack + Fracturing Mirrors; focus on hoarding Simulacrum Splinters.'
        }
      }
    ],
    passives: [
      { name: 'Is This About You or Me', priority: 1, tag: 'must', desc: { cn: '解锁 Simulacrum Splinter 掉落，迷雾核心必点。', tw: '解鎖類像碎片掉落，迷霧核心必點。', en: 'Unlocks Simulacrum Splinter drops; core Delirium must-pick.' } },
      { name: 'Delirium Fog Dissipation -30%', priority: 2, tag: 'must', desc: { cn: '雾消散减速 30%，直接延长收益窗口。', tw: '霧消散減速 30%，直接延長收益窗口。', en: 'Fog dissipates 30% slower; extends the reward window.' } },
      { name: 'Doubled Tablet Effect (Mirror zone)', priority: 3, tag: 'good', desc: { cn: '大镜区内石板效果翻倍，配延雾极强。', tw: '大鏡區內碑牌效果翻倍，配延霧極強。', en: 'Tablet effect doubled in the Mirror zone; very strong with fog extension.' } }
    ],
    notes: {
      cn: '迷雾更适合与其他密度机制（裂隙/深渊）叠加同图刷，单开性价比一般。',
      tw: '迷霧更適合與其他密度機制（裂痕/深淵）疊加同圖刷，單開性價比一般。',
      en: 'Delirium shines when layered with other density mechanics (Breach/Abyss); running it alone is mediocre.'
    }
  },

  // 5. 混沌试炼 Trial of Chaos（无石板，攻略卡）
  {
    key: 'chaos-trial',
    nameEn: 'Trial of Chaos',
    name: { cn: '混沌试炼', tw: '混沌試煉', en: 'Trial of Chaos' },
    overview: {
      cn: '无石板无圣物机制。入场券 Inscribed Ultimatum（终局 65+），只刷 10 轮本，选可规避的 Tribulation，收 Soul Core + 三 Fate 打 Trialmaster。',
      tw: '無碑牌無聖物機制。入場券銘刻的終極（終局 65+），只刷 10 輪本，選可規避的苦難，收魂核 + 三命運打試煉大師。',
      en: 'No tablet, no relic. Entry via Inscribed Ultimatum (endgame 65+). Run only 10-round instances, pick avoidable Tribulations, collect Soul Cores + the three Fates to face the Trialmaster.'
    },
    presets: [],
    passives: [],
    guide: [
      {
        title: { cn: '入场与轮次', tw: '入場與輪次', en: 'Entry & Rounds' },
        body: {
          cn: '入场券为 Inscribed Ultimatum（终局 65+ 掉落）。有 4 / 7 / 10 轮三档，只刷 10 轮本回报最高。每轮结束三选一负面 Tribulation（28+ 种），优先选对自己 Build 无影响的。',
          tw: '入場券為銘刻的終極（終局 65+ 掉落）。有 4 / 7 / 10 輪三檔，只刷 10 輪本回報最高。每輪結束三選一負面苦難（28+ 種），優先選對自己 Build 無影響的。',
          en: 'Entry is the Inscribed Ultimatum (drops at endgame 65+). Comes in 4 / 7 / 10 rounds; 10-round runs pay best. Each round ends with a 3-choice negative Tribulation (28+ types); pick the one that least affects your build.'
        }
      },
      {
        title: { cn: '奖励结构', tw: '獎勵結構', en: 'Reward Structure' },
        body: {
          cn: 'Boss 轮掉落 Soul Core（15 种，用于做装/词缀）。10 轮 Boss 掉 Fate：Cowardly / Deadly / Victorious Fate 三件，集齐三件 + Trials: 10 券解锁 Trialmaster 挑战。',
          tw: 'Boss 輪掉落魂核（15 種，用於做裝/詞綴）。10 輪 Boss 掉命運：懦弱 / 致命 / 勝利之命運三件，集齊三件 + Trials: 10 券解鎖試煉大師挑戰。',
          en: 'Boss rounds drop Soul Cores (15 types, used for crafting). The 10-round boss drops Fates: Cowardly / Deadly / Victorious Fate. Collect all three + a Trials: 10 ticket to unlock the Trialmaster.'
        }
      },
      {
        title: { cn: '避坑提示', tw: '避坑提示', en: 'Pitfalls' },
        body: {
          cn: '注意：「Vaultkey」不存在——金/银/铜 Treasure Key 属于丝克玛试炼，不要混淆。混沌试炼靠入场券 + Fates 体系，无钥匙开箱。',
          tw: '注意：「Vaultkey」不存在——金/銀/銅寶藏鑰匙屬於絲克瑪試煉，不要混淆。混沌試煉靠入場券 + 命運體系，無鑰匙開箱。',
          en: 'Note: there is no "Vaultkey" — gold/silver/bronze Treasure Keys belong to the Trial of the Sekhemas. Chaos runs on tickets + Fates, no key-opened chests.'
        }
      }
    ]
  },

  // 6. 探险 Expedition
  {
    key: 'expedition',
    nameEn: 'Expedition',
    baseType: 'Expedition Precursor Tablet',
    kind: 'tablet',
    snapshotKey: 'Expedition',
    name: { cn: '探险', tw: '探險', en: 'Expedition' },
    overview: {
      cn: '0.5 起神器与换币商人已移除，产出改为维里西姆（符文锻造）、遗物（按符文配方做装）和航海日志（开大探险）。0.5.5 起常驻，同一张地图最多叠 4 张石板：1 张加一处探险，2 张加一个维里西姆遗物，3 张再加一处探险，4 张再加一个遗物。',
      tw: '0.5 起神器與換幣商人已移除，產出改為維里西姆（符文鍛造）、遺物（按符文配方做裝）和航海日誌（開大探險）。0.5.5 起常駐，同一張地圖最多疊 4 張石板：1 張加一處探險，2 張加一個維里西姆遺物，3 張再加一處探險，4 張再加一個遺物。',
      en: 'Since 0.5 Artifacts and the exchange vendors are gone; rewards are Verisium (Runeforging), Remnants (crafting via Runic recipes) and Logbooks (Grand Expeditions). Core since 0.5.5; stack up to 4 Tablets per Map: 1 adds an Expedition, 2 adds a Verisium Remnant, 3 adds another Expedition, 4 adds another Remnant.'
    },
    presets: [
      {
        key: 'graduation',
        name: { cn: '毕业·日志与遗物', tw: '畢業·日誌與遺物', en: 'Endgame: Logbooks & Remnants' },
        affixes: [
          'increased Quantity of Expedition Logbooks',
          'increased number of Runic Monster Markers',
          'Surpassing chance to Duplicate Runic Monsters',
          'Surpassing chance to contain an additional Verisium Remnant'
        ],
        rationale: {
          cn: '日志数量 + 符文怪标记 + 复制符文怪，多出日志去开大探险；再多一个遗物做装。',
          tw: '日誌數量 + 符文怪標記 + 複製符文怪，多出日誌去開大探險；再多一個遺物做裝。',
          en: 'Logbook quantity + Runic Monster Markers + duplicated Runic Monsters for more Logbooks to run Grand Expeditions, plus an extra Remnant to craft with.'
        }
      },
      {
        key: 'budget',
        name: { cn: '性价比·维里西姆', tw: '性價比·維里西姆', en: 'Budget: Verisium' },
        affixes: [
          'increased Verisium',
          'chance to add an additional Runic Modifier',
          'increased Rarity of Items found in Map'
        ],
        rationale: {
          cn: '遗物怪多掉维里西姆 + 遗物多一条符文词缀（0.5.3 起符文词缀奖励大多翻倍）+ 通用稀有度，攒符文锻造材料。',
          tw: '遺物怪多掉維里西姆 + 遺物多一條符文詞綴（0.5.3 起符文詞綴獎勵大多翻倍）+ 通用稀有度，攢符文鍛造材料。',
          en: 'More Verisium from Remnant monsters + an extra Runic Modifier on Remnants (their rewards were mostly doubled in 0.5.3) + generic Rarity; farm Runeforging materials.'
        }
      }
    ],
    passives: [
      { name: 'Expedition Sub-tree Core', priority: 1, tag: 'good', desc: { cn: '0.5.4 探险有独立子树，优先点产出与遗物节点。', tw: '0.5.4 探險有獨立子樹，優先點產出與遺物節點。', en: '0.5.4 gives Expedition its own sub-tree; prioritize output and Remnant nodes.' } }
    ],
    notes: {
      cn: '0.5.5 石板词缀已改：删除神器数量、遗物效果、爆炸半径/放置距离、+遗物数、稀有探险怪数量；新增维里西姆掉落、复制符文怪、额外遗物、冰封首领、维里西姆哨兵、埋藏宝箱、瓦尔遗物等。',
      tw: '0.5.5 石板詞綴已改：刪除神器數量、遺物效果、爆炸半徑/放置距離、+遺物數、稀有探險怪數量；新增維里西姆掉落、複製符文怪、額外遺物、冰封首領、維里西姆哨兵、埋藏寶箱、瓦爾遺物等。',
      en: '0.5.5 reworked Tablet modifiers: removed Artifact quantity, Remnant effect, Explosive radius/placement, +Remnants and Rare Expedition Monster count; added Verisium drops, duplicated Runic Monsters, extra Remnants, frozen bosses, Verisium Sentries, buried Strongboxes, Vaal Relics and more.'
    }
  },

  // 7. 神庙 = Vaal Temple
  {
    key: 'temple',
    nameEn: 'Temple',
    baseType: 'Temple Precursor Tablet',
    kind: 'tablet',
    snapshotKey: 'Temple',
    name: { cn: '神庙（瓦尔）', tw: '神廟（瓦爾）', en: 'Temple' },
    overview: {
      cn: '石板保底信标（Vaal Beacon）进庙，堆信标怪群与额外遭遇，产腐化类奖励。0.5 由 Fate of the Vaal 转正为核心机制。用户口中的「神庙」即此。',
      tw: '碑牌保底烽塔（瓦爾烽塔）進廟，堆烽塔怪群與額外遭遇，產腐化類獎勵。0.5 由瓦爾之命運轉正為核心機制。使用者口中的「神廟」即此。',
      en: 'Tablets guarantee Vaal Beacons into the Temple; stack beacon packs and extra encounters for corruption rewards. Promoted from Fate of the Vaal to a core mechanic in 0.5. This is the "temple" players refer to.'
    },
    presets: [
      {
        key: 'graduation',
        name: { cn: '毕业·信标怪群', tw: '畢業·烽塔怪群', en: 'Endgame: Beacon Packs' },
        affixes: [
          'increased Pack Size for Monsters around Vaal Beacons',
          'extra pack',
          'chance Vaal Beacons summon additional Monsters',
          'chance to add a Vaal Beacon Unique Monster'
        ],
        rationale: {
          cn: '信标怪群量 + 额外怪群 + 召唤额外怪 + 传奇怪，最大化神庙内遭遇密度与奖励。',
          tw: '烽塔怪群量 + 額外怪群 + 召喚額外怪 + 傳奇怪，最大化神廟內遭遇密度與獎勵。',
          en: 'Beacon pack size + extra packs + summoned monsters + unique; maximize encounter density and rewards.'
        }
      },
      {
        key: 'budget',
        name: { cn: '性价比·额外怪群', tw: '性價比·額外怪群', en: 'Budget: Extra Packs' },
        affixes: [
          'extra pack',
          'increased Rarity of Items found in Map'
        ],
        rationale: {
          cn: '额外信标怪群 + 通用稀有度，便宜提高神庙产出。',
          tw: '額外烽塔怪群 + 通用稀有度，便宜提高神廟產出。',
          en: 'Extra beacon packs + generic Rarity; cheap way to raise Temple output.'
        }
      }
    ],
    passives: [
      { name: 'Vaal Temple Sub-tree Core', priority: 1, tag: 'good', desc: { cn: '优先点信标怪群密度与额外遭遇节点，堆腐化奖励产出。', tw: '優先點烽塔怪群密度與額外遭遇節點，堆腐化獎勵產出。', en: 'Prioritize beacon-pack density and extra-encounter nodes to stack corruption rewards.' } }
    ],
    notes: {
      cn: '0.5 神庙转正后词缀体系以 Vaal Beacon 为核心，走 T3 房间路线优化，产腐化类奖励。',
      tw: '0.5 神廟轉正後詞綴體系以瓦爾烽塔為核心，走 T3 房間路線優化，產腐化類獎勵。',
      en: 'After promotion in 0.5, Temple affixes center on Vaal Beacons; optimize the T3 room route for corruption rewards.'
    }
  },

  // 8. 丝克玛试炼 Trial of the Sekhemas（无石板，圣物系统）
  {
    key: 'sekhema',
    nameEn: 'Trial of the Sekhemas',
    baseType: 'Relic',
    kind: 'relic',
    name: { cn: '丝克玛试炼', tw: '絲克瑪試煉', en: 'Trial of the Sekhemas' },
    overview: {
      cn: '无石板，走圣物（Relic）词缀体系。入场券 Djinn Barya，堆荣誉抗 + 钥匙量速通，带挑战圣物博 Temporalis。毕业优先级：荣誉抗 75% > 最大荣誉 > 钥匙/圣物量 > 移速。',
      tw: '無碑牌，走聖物（Relic）詞綴體系。入場券 Djinn Barya，堆榮譽抗 + 鑰匙量速通，帶挑戰聖物博 Temporalis。畢業優先級：榮譽抗 75% > 最大榮譽 > 鑰匙/聖物量 > 移速。',
      en: 'No tablet; uses the Relic affix system. Entry via Djinn Barya. Stack Honour Resistance + Key quantity for fast clears, bring a challenge relic to gamble for Temporalis. Priority: Honour Res 75% > Max Honour > Key/Relic quantity > Move Speed.'
    },
    // 圣物词缀不在 tablet 快照内，直接内联（en 文本会走 game.db 回填 statId）
    // en 文本对齐 game.db stat_base（sanctum/explicit 前缀），以便 statId 精确回填
    inlineAffixes: [
      { en: '#% increased maximum Honour', tw: '增加#%最大榮譽', gen: 'prefix' },
      { en: '#% increased maximum Life', tw: '增加#%最大生命', gen: 'prefix' },
      { en: '#% increased Movement Speed', tw: '增加#%移動速度', gen: 'prefix' },
      { en: 'Rare Monsters take #% increased Damage', tw: '稀有怪物受到#%增加的傷害', gen: 'prefix' },
      { en: 'Bosses take #% increased Damage', tw: '首領受到#%增加的傷害', gen: 'prefix' },
      { en: 'When you gain a Key #% chance to gain another', tw: '獲得鑰匙時，有#%機率額外獲得一把', gen: 'prefix' },
      { en: '#% to Honour Resistance', tw: '+#%榮譽抗性', gen: 'suffix' },
      { en: '#% to Maximum Honour Resistance', tw: '+#%最大榮譽抗性', gen: 'suffix' },
      { en: '#% increased quantity of Relics dropped by Monsters', tw: '增加#%怪物的聖物掉落量', gen: 'suffix' },
      { en: '#% increased quantity of Keys dropped by Monsters', tw: '增加#%怪物的鑰匙掉落量', gen: 'suffix' },
      { en: '#% increased Merchant Prices', tw: '增加#%商人售價', gen: 'suffix' },
      { en: '# metre to Dodge Roll distance', tw: '+#公尺翻滾距離', gen: 'suffix' },
      { en: 'An additional Room is revealed on the Trial Map', tw: '試煉地圖上額外揭示一個房間', gen: 'suffix' }
    ],
    presets: [
      {
        key: 'graduation',
        name: { cn: '毕业·荣誉速通', tw: '畢業·榮譽速通', en: 'Endgame: Honour Rush' },
        affixes: [
          'to Honour Resistance',
          'increased maximum Honour',
          'increased quantity of Keys dropped',
          'When you gain a Key'
        ],
        rationale: {
          cn: '荣誉抗顶 75% + 最大荣誉 + 钥匙量，最大化通关生存与开箱资源。',
          tw: '榮譽抗頂 75% + 最大榮譽 + 鑰匙量，最大化通關生存與開箱資源。',
          en: 'Honour Res to 75% + max Honour + Key quantity; maximize survivability and chest resources.'
        }
      },
      {
        key: 'farm',
        name: { cn: '刷圣物·量产', tw: '刷聖物·量產', en: 'Farm: Relic Quantity' },
        affixes: [
          'to Honour Resistance',
          'increased quantity of Relics dropped',
          'increased quantity of Keys dropped'
        ],
        rationale: {
          cn: '荣誉抗保命 + 圣物/钥匙量，专注量产圣物与开箱。',
          tw: '榮譽抗保命 + 聖物/鑰匙量，專注量產聖物與開箱。',
          en: 'Honour Res for survival + Relic/Key quantity; focus on farming relics and chests.'
        }
      }
    ],
    passives: [],
    guide: [
      {
        title: { cn: '入场与圣物槽', tw: '入場與聖物槽', en: 'Entry & Relic Slots' },
        body: {
          cn: '入场券为 Djinn Barya。圣物按槽位分级：2 格 Seal / Urn；3 格 Amphora / Tapestry；4 格 Incense / Vase / Coffer。槽位越多可出越高级词缀，大圣物优先。',
          tw: '入場券為 Djinn Barya。聖物按槽位分級：2 格 Seal / Urn；3 格 Amphora / Tapestry；4 格 Incense / Vase / Coffer。槽位越多可出越高級詞綴，大聖物優先。',
          en: 'Entry is the Djinn Barya. Relics are tiered by slots: 2-slot Seal/Urn; 3-slot Amphora/Tapestry; 4-slot Incense/Vase/Coffer. More slots roll higher affixes — prefer big relics.'
        }
      },
      {
        title: { cn: '荣誉抗与词缀优先级', tw: '榮譽抗與詞綴優先級', en: 'Honour Res & Affix Priority' },
        body: {
          cn: '荣誉抗上限 75%（特定词缀可到 90%），是通关生存关键。毕业优先级：荣誉抗 75% > 最大荣誉 > 钥匙/圣物量 > 移速。',
          tw: '榮譽抗上限 75%（特定詞綴可到 90%），是通關生存關鍵。畢業優先級：榮譽抗 75% > 最大榮譽 > 鑰匙/聖物量 > 移速。',
          en: 'Honour Resistance caps at 75% (specific affixes reach 90%) and is key to survival. Priority: Honour Res 75% > Max Honour > Key/Relic quantity > Move Speed.'
        }
      },
      {
        title: { cn: '奖励与挑战圣物', tw: '獎勵與挑戰聖物', en: 'Rewards & Challenge Relics' },
        body: {
          cn: '金 / 银 / 铜 Treasure Key 开箱（Time-Lost Jewels 等）。6 种挑战圣物对应 Zarokh 专属掉落（如 The Last Flame → Temporalis）。堆荣誉抗 + 钥匙量速通，带挑战圣物博 Temporalis。',
          tw: '金 / 銀 / 銅寶藏鑰匙開箱（Time-Lost Jewels 等）。6 種挑戰聖物對應 Zarokh 專屬掉落（如 The Last Flame → Temporalis）。堆榮譽抗 + 鑰匙量速通，帶挑戰聖物博 Temporalis。',
          en: 'Gold/silver/bronze Treasure Keys open chests (Time-Lost Jewels, etc.). Six challenge relics map to Zarokh-exclusive drops (e.g. The Last Flame → Temporalis). Stack Honour Res + Key quantity, bring a challenge relic to gamble for Temporalis.'
        }
      }
    ],
    notes: {
      cn: '丝克玛试炼无石板，圣物词缀 statId 依赖词库文本匹配，部分圣物专属词缀词库可能未收录（跳市场时标「未联动」）。',
      tw: '絲克瑪試煉無碑牌，聖物詞綴 statId 依賴詞庫文本匹配，部分聖物專屬詞綴詞庫可能未收錄（跳市場時標「未聯動」）。',
      en: 'No tablet here; relic affix statIds rely on modifier text matching, and some relic-exclusive affixes may be absent (marked "not linked" when jumping to market).'
    }
  }
]
