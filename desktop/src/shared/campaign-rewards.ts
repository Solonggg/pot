/**
 * PoE2 1.0.0 战役世界地图「永久角色奖励」单一真相表（对照 1.0.0 Bundles2 实测 worldareas / mappins / passiveskillqueststaticrewards）。
 *
 * 严格遵循用户约定：
 *   - **仅收录永久角色属性奖励**（武器套裝天賦點、精魂、永久抗性、最大生命/魔力、護符欄、永久藥劑/毒藥/刺青/防禦專精）；
 *   - 不收录非永久支线头目、宝箱、普通任务或技能石奖励；
 *   - A 方案展示：世界地图区域节点名后缀金标 + 未完成/已完成子图钉名称与说明补全（修复繁中 2–3 章缺译）。
 *
 * author: wangjie
 */

/** 14 类永久奖励世界地图直显图标键（对应 resources/qol/worldmap-badges/<lang>/<key>(_done).png）。 */
export type CampaignRewardBadgeKey =
  | 'passive2'
  | 'spirit30'
  | 'spirit40'
  | 'cold10'
  | 'light10'
  | 'fire10'
  | 'life20'
  | 'life5pct'
  | 'mana5pct'
  | 'charm1'
  | 'venom'
  | 'defence'
  | 'tattoos'
  | 'flask30'

export const CAMPAIGN_REWARD_BADGE_KEYS: readonly CampaignRewardBadgeKey[] = [
  'passive2',
  'spirit30',
  'spirit40',
  'cold10',
  'light10',
  'fire10',
  'life20',
  'life5pct',
  'mana5pct',
  'charm1',
  'venom',
  'defence',
  'tattoos',
  'flask30'
]

export interface CampaignRewardSpec {
  /** 章节（1–6；0 为幕间遗留条目）。 */
  act: 1 | 2 | 3 | 4 | 5 | 6 | 0
  /** 世界地图直显锻金/暗灰角标键（写入 mappins.datc64@124 WorldMapIcon）。 */
  badgeKey: CampaignRewardBadgeKey
  /** WorldAreas.Id（可含多个变体，如 G2_8 / G2_8a）。 */
  areaIds: readonly string[]
  /** 未完成状态的 MapPins.Id（开荒进图前传送点世界地图直显亮金角标）。 */
  uncompletedPinIds: readonly string[]
  /** 已完成状态的 MapPins.Id（获得后切换暗灰 ✓ 角标，并顺手补全繁中缺译）。 */
  completedPinIds: readonly string[]
  /** 区域节点名后缀精简标签（控制在 4–8 字内，避免世界地图撑宽）。 */
  tag: { tw: string; cn: string; en: string }
  /** 子图钉悬浮窗完整永久奖励说明。 */
  detail: { tw: string; cn: string; en: string }
}

export const CAMPAIGN_PERMANENT_REWARDS: readonly CampaignRewardSpec[] = [
  // —— 第一章 Act 1（5 项永久奖励） ——
  {
    act: 1,
    badgeKey: 'cold10',
    areaIds: ['G1_2'],
    uncompletedPinIds: ['G1_2_CarrionCrone'],
    completedPinIds: ['G1_2_CarrionCroneSlain'],
    tag: { tw: '+10%冰抗', cn: '+10%冰抗', en: '+10% Cold' },
    detail: { tw: '+10% 冰冷抗性（貝伊拉）', cn: '+10% 冰冷抗性（贝伊拉）', en: '+10% to Cold Resistance (Beira)' }
  },
  {
    act: 1,
    badgeKey: 'passive2',
    areaIds: ['G1_11'],
    uncompletedPinIds: ['G1_11_Crowbell'],
    completedPinIds: ['G1_11_CrowbellSlain'],
    tag: { tw: '+2天賦', cn: '+2天赋', en: '+2 Passives' },
    detail: {
      tw: '+2 武器套裝天賦點數（鴉鈴）',
      cn: '+2 武器套装天赋点数（鸦铃）',
      en: '+2 Weapon Set Passive Skill Points (The Crowbell)'
    }
  },
  {
    act: 1,
    badgeKey: 'spirit30',
    areaIds: ['G1_12'],
    uncompletedPinIds: ['G1_12_KingInTheMists'],
    completedPinIds: ['G1_12_KingInTheMistsDone'],
    tag: { tw: '+30精魂', cn: '+30精魂', en: '+30 Spirit' },
    detail: { tw: '+30 精魂（迷霧之王）', cn: '+30 精魂（迷雾之王）', en: '+30 to Spirit (King in the Mists)' }
  },
  {
    act: 1,
    badgeKey: 'passive2',
    areaIds: ['G1_13_1'],
    uncompletedPinIds: ['G1_13_1_UnaLute'],
    completedPinIds: ['G1_13_1_UnaLuteDone'],
    tag: { tw: '+2天賦', cn: '+2天赋', en: '+2 Passives' },
    detail: {
      tw: '+2 武器套裝天賦點數（烏娜的小屋）',
      cn: '+2 武器套装天赋点数（乌娜的小屋）',
      en: "+2 Weapon Set Passive Skill Points (Una's Lute)"
    }
  },
  {
    act: 1,
    badgeKey: 'life20',
    areaIds: ['G1_15'],
    uncompletedPinIds: ['G1_15_Candlemass'],
    completedPinIds: ['G1_15_CandlemassSlain'],
    tag: { tw: '+20生命', cn: '+20生命', en: '+20 Life' },
    detail: { tw: '+20 最大生命（燭光）', cn: '+20 最大生命（烛光）', en: '+20 to maximum Life (Candlemass)' }
  },

  // —— 第二章 Act 2（4 项永久奖励） ——
  {
    act: 2,
    badgeKey: 'passive2',
    areaIds: ['G2_4_1'],
    uncompletedPinIds: ['G2_4_1_Kabala'],
    completedPinIds: ['G2_4_1_KabalaSlain'],
    tag: { tw: '+2天賦', cn: '+2天赋', en: '+2 Passives' },
    detail: {
      tw: '+2 武器套裝天賦點數（卡巴拉）',
      cn: '+2 武器套装天赋点数（卡巴拉）',
      en: '+2 Weapon Set Passive Skill Points (Kabala)'
    }
  },
  {
    act: 2,
    badgeKey: 'charm1',
    areaIds: ['G2_6'],
    uncompletedPinIds: ['G2_6_FragmentAltar', 'G2_6_FragmentAltarBoth', 'G2_6_FragmentAltarLeft', 'G2_6_FragmentAltarRight'],
    completedPinIds: ['G2_6_FragmentAltarLeftActive', 'G2_6_FragmentAltarRightActive'],
    tag: { tw: '+1護符欄', cn: '+1护符栏', en: '+1 Charm' },
    detail: {
      tw: '+1 護符欄位 & 護符充能/持續+30%（二選一，需凱斯/骨坑聖物）',
      cn: '+1 护符栏位 & 护符充能/持续+30%（二选一，需凯斯/骨坑圣物）',
      en: '+1 Charm Slot & 30% Charm Charges or Duration (Altar)'
    }
  },
  {
    act: 2,
    badgeKey: 'passive2',
    areaIds: ['G2_8', 'G2_8a'],
    uncompletedPinIds: ['G2_8_FinalLetter'],
    completedPinIds: ['G2_8_FinalLetterDone'],
    tag: { tw: '+2天賦', cn: '+2天赋', en: '+2 Passives' },
    detail: {
      tw: '+2 武器套裝天賦點數（遺書）',
      cn: '+2 武器套装天赋点数（遗书）',
      en: '+2 Weapon Set Passive Skill Points (Final Letter)'
    }
  },
  {
    act: 2,
    badgeKey: 'light10',
    areaIds: ['G2_9_2'],
    uncompletedPinIds: ['G2_9_2_LightningShrine'],
    completedPinIds: ['G2_9_2_LightningShrineDone'],
    tag: { tw: '+10%電抗', cn: '+10%电抗', en: '+10% Light' },
    detail: {
      tw: '+10% 閃電抗性（卡洛翰的姐妹神殿）',
      cn: '+10% 闪电抗性（卡洛翰的姐妹神殿）',
      en: '+10% to Lightning Resistance (Sisters of Garukhan)'
    }
  },

  // —— 第三章 Act 3（5 项永久奖励） ——
  {
    act: 3,
    badgeKey: 'passive2',
    areaIds: ['G3_3'],
    uncompletedPinIds: ['G3_3_Silverback'],
    completedPinIds: ['G3_3_SilverbackSlain'],
    tag: { tw: '+2天賦', cn: '+2天赋', en: '+2 Passives' },
    detail: {
      tw: '+2 武器套裝天賦點數（神威銀拳）',
      cn: '+2 武器套装天赋点数（神威银拳）',
      en: '+2 Weapon Set Passive Skill Points (Mighty Silverfist)'
    }
  },
  {
    act: 3,
    badgeKey: 'venom',
    areaIds: ['G3_4'],
    uncompletedPinIds: ['G3_4_DenOfSnakes'],
    completedPinIds: ['G3_4_DenOfSnakesDoneReward1', 'G3_4_DenOfSnakesDoneReward2', 'G3_4_DenOfSnakesDoneReward3'],
    tag: { tw: '永久毒藥3選1', cn: '永久毒药3选1', en: 'Venom Buff' },
    detail: {
      tw: '永久毒藥（暈眩門檻+25% / 元素異常門檻+30% / 回魔+25% 三選一）',
      cn: '永久毒药（晕眩门槛+25% / 元素异常门槛+30% / 回魔+25% 三选一）',
      en: 'Venom Draught (25% Stun / 30% Ailment Threshold / 25% Mana Regen)'
    }
  },
  {
    act: 3,
    badgeKey: 'fire10',
    areaIds: ['G3_6_1'],
    uncompletedPinIds: ['G3_6_1_Blackjaw'],
    completedPinIds: ['G3_6_1_BlackjawSlain'],
    tag: { tw: '+10%火抗', cn: '+10%火抗', en: '+10% Fire' },
    detail: { tw: '+10% 火焰抗性（黑顎）', cn: '+10% 火焰抗性（黑颚）', en: '+10% to Fire Resistance (Blackjaw)' }
  },
  {
    act: 3,
    badgeKey: 'spirit30',
    areaIds: ['G3_7'],
    uncompletedPinIds: ['G3_7_Ignagduk'],
    completedPinIds: ['G3_7_IgnagdukSlain'],
    tag: { tw: '+30精魂', cn: '+30精魂', en: '+30 Spirit' },
    detail: { tw: '+30 精魂（尹娜杜克）', cn: '+30 精魂（尹娜杜克）', en: '+30 to Spirit (Ignagduk)' }
  },
  {
    act: 3,
    badgeKey: 'passive2',
    areaIds: ['G3_16'],
    uncompletedPinIds: ['G3_16_BloodSacrifice'],
    completedPinIds: ['G3_16_BloodSacrificeDone'],
    tag: { tw: '+2天賦', cn: '+2天赋', en: '+2 Passives' },
    detail: {
      tw: '+2 武器套裝天賦點數（血犧）',
      cn: '+2 武器套装天赋点数（血牺）',
      en: '+2 Weapon Set Passive Skill Points (Blood Sacrifice)'
    }
  },

  // —— 第四章 Act 4（6 项永久奖励 / 5 区域） ——
  {
    act: 4,
    badgeKey: 'passive2',
    areaIds: ['G4_1_1'],
    uncompletedPinIds: ['G4_1_1_BlindBeast'],
    completedPinIds: ['G4_1_1_BlindBeastSlain'],
    tag: { tw: '+2天賦', cn: '+2天赋', en: '+2 Passives' },
    detail: {
      tw: '+2 武器套裝天賦點數（眼盲巨獸）',
      cn: '+2 武器套装天赋点数（眼盲巨兽）',
      en: '+2 Weapon Set Passive Skill Points (The Blind Beast)'
    }
  },
  {
    act: 4,
    badgeKey: 'defence',
    areaIds: ['G4_3_1'],
    uncompletedPinIds: ['G4_3_1_GreatWhiteOne'],
    completedPinIds: ['G4_3_1_GreatWhiteOneSlain1', 'G4_3_1_GreatWhiteOneSlain2'],
    tag: { tw: '防禦專精', cn: '防御专精', en: 'Defence Buff' },
    detail: {
      tw: '全域護甲/閃避/護盾+30% 或 元素護甲/偏斜/充能二選一（大白鯊）',
      cn: '全域护甲/闪避/护盾+30% 或 元素护甲/偏斜/充能二选一（大白鲨）',
      en: '+30% Global Defences or Armour-to-Ele / Deflection / ES Recharge (Great White One)'
    }
  },
  {
    act: 4,
    badgeKey: 'mana5pct',
    areaIds: ['G4_4_1'],
    uncompletedPinIds: ['G4_4_1_NavaliReward'],
    completedPinIds: ['G4_4_1_NavaliRewardEarned'],
    tag: { tw: '+5%魔力', cn: '+5%魔力', en: '+5% Mana' },
    detail: { tw: '+5% 最大魔力（娜瓦莉憩地）', cn: '+5% 最大魔力（娜瓦莉憩地）', en: '5% increased Maximum Mana (Navali)' }
  },
  {
    act: 4,
    badgeKey: 'passive2',
    areaIds: ['G4_4_2'],
    uncompletedPinIds: ['G4_4_2_YamaBoss'],
    completedPinIds: ['G4_4_2_YamaBossSlain'],
    tag: { tw: '+2天賦·刺青', cn: '+2天赋·刺青', en: '+2 Passives & Tattoos' },
    detail: {
      tw: '+2 武器套裝天賦點數（白之亞瑪）',
      cn: '+2 武器套装天赋点数（白之亚玛）',
      en: '+2 Weapon Set Passive Skill Points (Yama The White)'
    }
  },
  {
    act: 4,
    badgeKey: 'tattoos',
    areaIds: [], // 与 YamaBoss 同属 G4_4_2，区域名已合并标注「+2天賦·刺青」
    uncompletedPinIds: ['G4_4_2_Tattoos'],
    completedPinIds: ['G4_4_2_TattoosApplied'],
    tag: { tw: '先祖刺青', cn: '先祖刺青', en: 'Tattoos' },
    detail: {
      tw: '先祖刺青：額外屬性與抗性（三場考驗）',
      cn: '先祖刺青：额外属性与抗性（三场考验）',
      en: 'Ancestral Tattoos: Bonus Attributes & Resistances'
    }
  },
  {
    act: 4,
    badgeKey: 'flask30',
    areaIds: ['G4_5_1', 'G4_5_2'],
    uncompletedPinIds: ['G4_5_1GoddessOfJustice'],
    completedPinIds: ['G4_5_1GoddessOfJusticeActive1', 'G4_5_1GoddessOfJusticeActive2'],
    tag: { tw: '藥劑+30%', cn: '药剂+30%', en: '+30% Flask' },
    detail: {
      tw: '藥劑生命或魔力恢復 +30%（二選一，正義女神）',
      cn: '药剂生命或魔力恢复 +30%（二选一，正义女神）',
      en: '30% increased Life or Mana Recovery from Flasks (Goddess of Justice)'
    }
  },

  // —— 第五章 Act 5（4 项永久奖励） ——
  {
    act: 5,
    badgeKey: 'life5pct',
    areaIds: ['G5_3_1'],
    uncompletedPinIds: ['G5_3_1_Waterwheel'],
    completedPinIds: ['G5_3_1_WaterwheelDone'],
    tag: { tw: '+5%生命', cn: '+5%生命', en: '+5% Life' },
    detail: {
      tw: '+5% 最大生命（清除蓄水池水車堵塞並回城領取神祕藥瓶）',
      cn: '+5% 最大生命（清除蓄水池水车堵塞并回城领取神秘药瓶）',
      en: '+5% increased Maximum Life (Clear Waterwheel blockage → Mysterious Vial)'
    }
  },
  {
    act: 5,
    badgeKey: 'passive2',
    areaIds: ['G5_4'],
    uncompletedPinIds: ['G5_4_Boss'],
    completedPinIds: ['G5_4_BossDone'],
    tag: { tw: '+2天賦', cn: '+2天赋', en: '+2 Passives' },
    detail: {
      tw: '+2 武器套裝天賦點數（血肉劇場）',
      cn: '+2 武器套装天赋点数（血肉剧场）',
      en: '+2 Weapon Set Passive Skill Points (Theater of Flesh)'
    }
  },
  {
    act: 5,
    badgeKey: 'passive2',
    areaIds: ['G5_6'],
    uncompletedPinIds: ['G5_6_Boss'],
    completedPinIds: ['G5_6_BossDone'],
    tag: { tw: '+2天賦', cn: '+2天赋', en: '+2 Passives' },
    detail: {
      tw: '+2 武器套裝天賦點數（薩克斯）',
      cn: '+2 武器套装天赋点数（萨克斯）',
      en: '+2 Weapon Set Passive Skill Points (Thrax)'
    }
  },
  {
    act: 5,
    badgeKey: 'spirit40',
    areaIds: ['G5_8_2'],
    uncompletedPinIds: ['G5_8_2_Boss'],
    completedPinIds: ['G5_8_2_BossDone'],
    tag: { tw: '+40精魂', cn: '+40精魂', en: '+40 Spirit' },
    detail: { tw: '+40 精魂（凋落根源）', cn: '+40 精魂（凋落根源）', en: '+40 to Spirit (Source of the Blight)' }
  },

  // —— 第六章 Act 6（1 项永久奖励） ——
  {
    act: 6,
    badgeKey: 'passive2',
    areaIds: ['G6_5'],
    uncompletedPinIds: ['G6_5_Boss'],
    completedPinIds: ['G6_5_BossDone'],
    tag: { tw: '+2天賦', cn: '+2天赋', en: '+2 Passives' },
    detail: {
      tw: '+2 武器套裝天賦點數（破碎者教堂）',
      cn: '+2 武器套装天赋点数（破碎者教堂）',
      en: '+2 Weapon Set Passive Skill Points (Church of the Fractured)'
    }
  },

  // —— 幕间遗留图钉（若存在对应图钉行则同步标记） ——
  {
    act: 0,
    badgeKey: 'life5pct',
    areaIds: [],
    uncompletedPinIds: ['P2_1_Titan'],
    completedPinIds: ['P2_1_TitanComplete'],
    tag: { tw: '+5%生命', cn: '+5%生命', en: '+5% Life' },
    detail: { tw: '+5% 最大生命（熔岩神殿）', cn: '+5% 最大生命（熔岩神殿）', en: '5% increased Maximum Life (Molten Shrine)' }
  }
]
