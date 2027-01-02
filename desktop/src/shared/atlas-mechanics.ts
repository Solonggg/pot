/**
 * PoE2 1.0 异界地图玩法（EndgameMapContent + 节点特殊机制状态如宏伟之镜、谵妄迷雾）三语词典与解析。
 * 数据源自游戏本体 data/balance/endgamemapcontent.datc64 与 clientstrings.datc64（纯函数，无运行期 I/O）。
 * author: wangjie
 */
import type { TriText } from './atlas-marks'

export interface AtlasMechanicInfo {
  id: string
  rowIdx?: number
  name: TriText
  aliases?: readonly string[]
}

/** 屏蔽内部占位项（[DNT] 与仅表示区域已变动的内部标记），避免污染缓存与搜索结果。 */
export const IGNORED_CONTENT_ROWS = new Set<number>([10, 34])

type CompactMechanic = readonly [rowIdx: number | null, id: string, en: string, tw: string, cn: string, aliases?: readonly string[]]

const COMPACT_MECHANICS: readonly CompactMechanic[] = [
  // 节点状态（+0x390 Stats 向量）派生的高价值玩法
  [null, 'DeliriumGigaMirror', 'Grand Mirror', '宏偉之鏡', '宏伟之镜', ['宏伟之境', '宏偉之境', '大镜子', '大鏡子', '大镜', '巨镜', 'gigamirror']],
  [null, 'DeliriumFog', 'Delirium Fog', '譫妄迷霧', '谵妄迷雾', ['迷雾', '迷霧', '亢奋', '亢奮', 'fogbank']],
  [null, 'AbyssBoss', 'Abyss Boss', '深淵頭目', '深渊首领', ['深渊boss', '深淵Boss']],

  // EndgameMapContent.datc64（PoE2 1.0 行序 0..142）
  [0, 'PowerfulMapBoss', 'Powerful Map Boss', '強大地圖頭目', '强力地图首领', ['强大地图头目', '地图头目', '地圖頭目', 'boss']],
  [1, 'Breach', 'Breach', '裂痕', '裂隙', ['裂痕']],
  [2, 'Expedition', 'Expedition', '死境探險', '探险', ['死境探险', '先祖秘藏']],
  [3, 'Delirium', 'Delirium', '譫妄', '惊悸迷雾', ['谵妄', '迷雾', '迷霧', '谵妄之镜', '譫妄之鏡']],
  [4, 'Ritual', 'Ritual', '祭祀', '祭祀', ['祭坛', '祭壇']],
  [5, 'Irradiated', 'Irradiated', '照耀', '能量辐照', ['辐照', '輻照', '照耀']],
  [6, 'AbyssOverrun', 'Overrun by the Abyssal', '深淵蔓延', '深渊蔓延'],
  [7, 'Incursion', 'Vaal Beacons', '瓦爾烽塔', '瓦尔神庙', ['瓦尔烽塔', '神庙', '神廟', '穿越']],
  [8, 'Abyss', 'Abyss', '深淵', '深渊'],
  [9, 'QuestArea', 'Notable Location', '任務區域', '任务区域'],
  [11, 'HildaHuntBoss', 'Great Beast', '巨型野獸', '巨型野兽', ['希尔妲', '希爾妲']],
  [12, 'EssenceOverrun', 'Essence Trove', '精髓寶藏', '精髓宝藏', ['精髓']],
  [13, 'StrongboxMonsterousTreasure', 'Monstrous Treasure', '巨大的寶物', '巨大的宝物', ['保险箱', '保險箱']],
  [14, 'AzmeriSpiritGuide', 'Spirit Guide', '魂靈指引', '魂灵指引'],
  [15, 'MagicMonsters', 'Arcane Hordes', '祕法群集', '秘法群集'],
  [16, 'RogueExileHuntingGrounds', 'Hunting Grounds', '獵場', '猎场', ['盗贼流亡者', '盜賊流亡者']],
  [17, 'ShrinesReleaseSpirits', 'Nature Shrines', '自然神殿', '自然神殿'],
  [18, 'EssenceTwinned', 'Crystalised Twinning', '晶化雙生', '晶化双生', ['精髓']],
  [19, 'EssenceTransfer', 'Indomitable Essence', '不屈精髓', '不屈精髓', ['精髓']],
  [20, 'AzmeriSpiritHighPower', 'Azmeri Energisation', '阿茲莫里充能', '阿兹莫里充能'],
  [21, 'AzmeriMovingMaps', 'Spirit Migration', '魂靈遷徙', '魂灵迁徙'],
  [22, 'AzmeriMovingMapsUpgraded', 'Sacred Spirit', '聖潔魂靈', '圣洁魂灵'],
  [23, 'StrongboxUnique', 'Ancient Trove', '遠古寶庫', '远古宝库', ['传奇保险箱', '傳奇保險箱', '暗金箱子']],
  [24, 'StrongboxOpenTwiceChance', 'Twice-Locked Boxes', '雙鎖密櫃', '双锁密柜', ['保险箱', '保險箱']],
  [25, 'ShrineEffect', 'Power of Faith', '信仰之力', '信仰之力'],
  [26, 'ShrinePackSize', 'Large Congregation', '信眾雲集', '信众云集'],
  [27, 'ShrineElementalBonus', 'Zealous Reverence', '崇敬熱忱', '崇敬热忱'],
  [28, 'ShrineExiry', 'Persistent Devotion', '矢志不渝', '矢志不渝'],
  [29, 'ShrineRogueExile', 'Rites of the Rogues', '盜賊儀式', '盗贼仪式'],
  [30, 'RogueExileTwin', 'Surprising Alliances', '意外盟友', '意外盟友'],
  [31, 'RogueExilePossesOnSpiritDeath', 'Azmeri Bloodline', '阿茲莫里血脈', '阿兹莫里血脉'],
  [32, 'StoneCircleDoubleBoss', 'Twinned Terrors', '雙生恐懼', '双生恐惧', ['召唤法阵', '召喚法陣']],
  [33, 'StoneCircleExtras', 'Scattered Stones', '散落石陣', '散落石阵', ['召唤法阵', '召喚法陣']],
  [35, 'RogueExileUpgraded', 'Fleeing Exile', '逃亡流亡者', '逃亡流亡者'],
  [36, 'BreachHive', 'Breach Hive', '裂痕巢穴', '裂隙巢穴', ['裂痕巢穴']],
  [37, 'Simulacrum', 'Simulacrum', '幻像異界', '梦魇拟像', ['幻像异界', '幻象异界']],
  [38, 'OneOfAll', 'Chaotic Cacophony', '混沌嘈雜', '混沌嘈杂'],
  [39, 'ItemRarity', 'Affluent Armies', '富裕軍隊', '富裕军队'],
  [40, 'BossUniqueItem', "Behemoth's Bounty", '巨獸懸賞', '巨兽悬赏'],
  [41, 'BossUltimarumKey', "Trialmaster's Trainee", '試煉大師的學員', '试炼大师的学员'],
  [42, 'BossSanctumKey', "Sekhema's Student", '絲克瑪的學生', '丝克玛的学生'],
  [43, 'AzmeriSpiritBossPossessed', 'Azmeri Champion', '阿茲莫里冠軍', '阿兹莫里冠军'],
  [44, 'GiantMonsters', 'Gigantic Uprising', '極大暴動', '极大暴动'],
  [45, 'RareCurrencyOnly', 'Glimmering Mutation', '閃爍異變', '闪烁异变', ['通货', '通貨']],
  [46, 'StoneCircleBossEmpoweredPerEnemySlain', 'Stolen Power', '竊取之力', '窃取之力'],
  [47, 'Headhunter', 'Headhunters', '獵頭者', '猎头者'],
  [48, 'AzmeriSpiritSwarm', 'Swarming Spirits', '魂靈蜂擁', '魂灵蜂拥'],
  [49, 'MapBossesInArea', 'Power Struggle', '力量爭奪', '力量争夺'],
  [50, 'CorruptionRandomArea', 'Corrupted Mirage', '腐化幻象', '腐化幻象'],
  [51, 'TabletDoubleEffect', 'Energized Ley Lines', '能量地脈', '能量地脉', ['双倍碑牌', '雙倍碑牌', '碑牌加倍', '石板双倍']],
  [52, 'ExceptionalItemChance', 'Exceptional Find', '卓越發現', '卓越发现', ['卓越物品']],
  [53, 'WaterBiome', 'Water Influence', '水域影響', '水域影响'],
  [54, 'MountainBiome', 'Mountain Influence', '山地影響', '山地影响'],
  [55, 'GrassBiome', 'Grass Influence', '草地影響', '草地影响'],
  [56, 'ForestBiome', 'Forest Influence', '森林影響', '森林影响'],
  [57, 'SwampBiome', 'Swamp Influence', '沼澤影響', '沼泽影响'],
  [58, 'DesertBiome', 'Desert Influence', '沙漠影響', '沙漠影响'],
  [59, 'ImmuredFuryQuest', 'Immured Fury', '禁錮之怒', '禁锢之怒'],
  [60, 'AllDropsNotEquipment', 'Mirage of Riches', '財富幻象', '财富幻象'],
  [61, 'ExperienceGain', "Wisdom's Teachings", '智慧傳授', '智慧传授', ['经验', '經驗']],
  [62, 'AllDropsNotGold', 'Tight Pockets', '緊縮口袋', '紧缩口袋'],
  [63, 'LivesAndEffectiveness', 'Fragment of Immortality', '永生碎片', '永生碎片'],
  [64, 'ItemRarityGreater', 'Prosperous Populous', '富裕繁榮', '富裕繁荣'],
  [65, 'DuplicatedRares', 'Echoes of Power', '力量回聲', '力量回声'],
  [66, 'GrandExpedition', 'Grand Expedition', '大型探險', '大型探险'],
  [67, 'AbyssDepths', 'Abyssal Depths', '無盡深淵', '无尽深渊', ['深渊深处', '深淵深處']],
  [68, 'AbyssFissure', 'Abyssal Fissure', '深淵裂谷', '深渊裂谷'],
  [69, 'Wildwood', 'Viridian Wildwood', '翠綠荒林', '翠绿荒林', ['荒林', '绿林']],
  [70, 'PlayerSubmittedHideout', 'Player Hideout', '玩家藏身處', '玩家藏身处'],
  [71, 'PlayerSubmittedHideoutMod', 'Player Hideout Modifier', '玩家藏身處詞綴', '玩家藏身处词缀'],
  [72, 'Merchant', 'Merchant', '商人', '流浪商人', ['商人']],
  [73, 'UniqueMap', 'Unique Map', '傳奇地圖', '传奇地图'],
  [74, 'ClaimableHideout', 'Hideout', '藏身處', '藏身处'],
  [75, 'ConquerorsAdditionalPacksKarui', 'Karui Militia', '凋落入侵', '卡鲁民兵', ['凋落入侵']],
  [76, 'ConquerorsAdditionalPacksEzomyte', 'Ezomyte Militia', '腐敗入侵', '艾兹麦民兵', ['腐败入侵']],
  [77, 'ConquerorsAdditionalPacksMaraketh', 'Maraketh Militia', '冠軍入侵', '马拉克斯民兵', ['冠军入侵']],
  [78, 'ConquerorsAdditionalPacksKaruiInvaders', 'Karui Scouts', '艾茲麥神殿', '卡鲁斥候', ['艾兹麦神殿']],
  [79, 'ConquerorsAdditionalPacksEzomyteInvaders', 'Ezomyte Scouts', '符文哨兵', '艾兹麦斥候', ['符文哨兵']],
  [80, 'ConquerorsAdditionalPacksMarakethInvaders', 'Maraketh Scouts', '符文怨魂', '马拉克斯斥候', ['符文怨魂']],
  [81, 'ConquerorsAdditionalPacksKaruiBoss', 'Karui Uprising', '召喚法陣', '卡鲁起义', ['召唤法阵']],
  [82, 'ConquerorsAdditionalPacksEzomyteBoss', 'Ezomyte Uprising', '艾茲麥入侵', '艾兹麦起义', ['艾兹麦入侵']],
  [83, 'ConquerorsAdditionalPacksMarakethBoss', 'Maraketh Uprising', '艾茲麥入侵 II', '马拉克斯起义', ['艾兹麦入侵 II']],
  [84, 'ConquerorsAdditionalPacksKaruiBossInvaders', 'Karui Invasion', '艾茲麥入侵 III', '卡鲁入侵', ['艾兹麦入侵 III']],
  [85, 'ConquerorsAdditionalPacksEzomyteBossInvaders', 'Ezomyte Invasion', '艾茲麥入侵 IV', '艾兹麦入侵', ['艾兹麦入侵 IV']],
  [86, 'ConquerorsAdditionalPacksMarakethBossInvaders', 'Maraketh Invasion', '馬拉克斯神殿', '马拉克斯入侵', ['马拉克斯神殿']],
  [87, 'ConquerorsAdditionalPacksVampire', 'Bloodbound Scouts', '叛離巨靈', '血缚斥候', ['叛离巨灵']],
  [88, 'ConquerorsAdditionalPacksVampireMore', 'Bloodbound Invasion', '馬拉克斯入侵', '血缚入侵', ['马拉克斯入侵']],
  [89, 'ConquerorsGenericItemRarity', 'Well Provisioned Army', '馬拉克斯入侵 II', '精良军备', ['马拉克斯入侵 II']],
  [90, 'ConquerorsGenericExperienceGain', 'Envigorating Combat', '馬拉克斯入侵 III', '激昂战斗', ['马拉克斯入侵 III']],
  [91, 'ConquerorsGenericMapLevel', 'Advanced Tutelage', '馬拉克斯入侵 IV', '进阶教导', ['马拉克斯入侵 IV']],
  [92, 'ConquerorsGenericMonsterPotency', 'Expert Armies', '被囚禁的巨靈', '精锐军队', ['被囚禁的巨灵']],
  [93, 'ConquerorsGenericMagicMonsters', 'Energized Military', '卡魯神殿', '充能军团', ['卡鲁神殿']],
  [94, 'ConquerorsGenericDuplicatedRares', 'Battle Buddies', '祖靈圖騰', '并肩作战', ['祖灵图腾']],
  [95, 'ConquerorsGenericAdditionalRareModifier', 'Extra Technique', '卡魯入侵', '额外技艺', ['卡鲁入侵']],
  [96, 'ConquerorsGenericAdditionalMapModifiers', 'Fortified Field', '卡魯入侵 II', '固守战场', ['卡鲁入侵 II']],
  [97, 'ConquerorsSpecialVampireBeyond', 'Risen Sanguar', '卡魯入侵 III', '桑古尔苏醒', ['卡鲁入侵 III']],
  [98, 'ConquerorsSpecialVampireRogueExiles', 'Bloodbound Rogues', '血縛盜賊流亡者', '血缚盗贼流亡者'],
  [99, 'ConquerorsSpecialVampireShrines', "Romira's Devoted", '羅米拉的信徒', '罗米拉的信徒'],
  [100, 'ConquerorsSpecialVampireAzmeriSpirit', 'Bloodbound Feeder', '血縛吞噬者', '血缚吞噬者'],
  [101, 'ConquerorsSpecialVampireEssence', 'Lattices of Blood', '鮮血晶格', '鲜血晶格'],
  [102, 'ConquerorsSpecialVampireStoneCircle', 'Blood Soaked Stones', '血浸之石', '血浸之石'],
  [103, 'ConquerorsSpecialVampireStrongbox', 'Sanguine Stashes', '腥紅藏匿處', '腥红藏匿处'],
  [104, 'ConquerorsSpecialVampireAllChance', 'Sovereignty of the Bloodbound', '血縛者的統治', '血缚者的统治'],
  [105, 'ConquerorsSpecialVampireWildwood', 'Crimson Wildwood', '緋紅荒林', '绯红荒林', ['荒林']],
  [106, 'ConquerorsEzomyteCastle', 'Ezomyte Castle', '艾茲麥城堡', '艾兹麦城堡'],
  [107, 'ConquerorsMarakethCastle', 'Maraketh Castle', '馬拉克斯城堡', '马拉克斯城堡'],
  [108, 'ConquerorsKaruiCastle', 'Karui Castle', '卡魯城堡', '卡鲁城堡'],
  [109, 'FortressTower', 'Precursor Tower', '先行者高塔', '先行者高塔'],
  [110, 'IncreasedSupplies', 'War Supplies', '軍需物資', '军需物资'],
  [111, 'ConquerorsEzomyteCastleAttack', 'Ezomyte Castle Guards', '艾茲麥城衛', '艾兹麦城卫'],
  [112, 'ConquerorsMarakethCastleAttack', 'Maraketh Castle Guards', '馬拉克斯城衛', '马拉克斯城卫'],
  [113, 'ConquerorsKaruiCastleAttack', 'Karui Castle Guards', '卡魯城衛', '卡鲁城卫'],
  [114, 'ConquerorsAdditionalPacksCrowbell', 'Domain of Brambles', '刺荊領域', '刺荆领域'],
  [115, 'ConquerorsAdditionalPacksMudburrowerhead', 'Domain of Vermin', '害獸領域', '害兽领域'],
  [116, 'ConquerorsAdditionalPacksChimerawetlands', 'Domain of the Chimera', '龍蜥領域', '龙蜥领域'],
  [117, 'ConquerorsAdditionalPacksRathbreaker', 'Domain of Hyenas', '土狼領域', '土狼领域'],
  [118, 'ConquerorsAdditionalPacksQuadrilla', 'Domain of Great Apes', '巨猿領域', '巨猿领域'],
  [119, 'ConquerorsAdditionalPacksMutantbird2', 'Domain of Plague', '瘟疫領域', '瘟疫领域'],
  [120, 'ConquerorsAdditionalPacksShakari', 'Domain of Arachnoids', '蛛形生物領域', '蛛形生物领域'],
  [121, 'ConquerorsAdditionalPacksGreatWhiteOne', 'Domain of Brine', '鹵水領域', '卤水领域'],
  [122, 'DisplayOnlyPrecursorFragmentBreach', 'Precursor Fragment: Breach', '先行者之力碎片：裂痕', '先行者之力碎片：裂隙'],
  [123, 'DisplayOnlyPrecursorFragmentDelirium', 'Precursor Fragment: Delirium', '先行者之力碎片：譫妄', '先行者之力碎片：谵妄'],
  [124, 'DisplayOnlyPrecursorFragmentRitual', 'Precursor Fragment: Ritual', '先行者之力碎片：祭祀', '先行者之力碎片：祭祀'],
  [125, 'DisplayOnlyPrecursorFragmentExpedition', 'Precursor Fragment: Expedition', '先行者之力碎片：死境探險', '先行者之力碎片：探险'],
  [126, 'DisplayOnlyPrecursorFragmentFateOfTheVaal', 'Precursor Fragment: Temple', '先行者之力碎片：神廟', '先行者之力碎片：神庙'],
  [127, 'DisplayOnlyPrecursorFragmentPowerfulBosses', 'Precursor Fragment: Powerful Map Boss', '先行者之力碎片：強大地圖頭目', '先行者之力碎片：强力地图首领'],
  [128, 'DisplayOnlyPrecursorFragmentAbyss', 'Precursor Fragment: Abyss', '先行者之力碎片：深淵', '先行者之力碎片：深渊'],
  [129, 'DisplayOnlyPrecursorFragmentGeneric', 'Precursor Fragment: Generic Bonus', '先行者之力碎片：一般加成', '先行者之力碎片：一般加成'],
  [130, 'DisplayOnlyPrecursorFragmentStrongbox', 'Precursor Fragment: Strongbox', '先行者之力碎片：保險箱', '先行者之力碎片：保险箱'],
  [131, 'DisplayOnlyPrecursorFragmentAzmeriWisp', 'Precursor Fragment: Azmeri Spirit', '先行者之力碎片：阿茲莫里魂靈', '先行者之力碎片：阿兹莫里魂灵'],
  [132, 'DisplayOnlyPrecursorFragmentEssence', 'Precursor Fragment: Essence', '先行者之力碎片：精髓', '先行者之力碎片：精髓'],
  [133, 'DisplayOnlyPrecursorFragmentShrines', 'Precursor Fragment: Shrines', '先行者之力碎片：神殿', '先行者之力碎片：神殿'],
  [134, 'DisplayOnlyPrecursorFragmentSummoningCircles', 'Precursor Fragment: Summoning Circles', '先行者之力碎片：召喚法陣', '先行者之力碎片：召唤法阵'],
  [135, 'DisplayOnlyPrecursorFragmentExiles', 'Precursor Fragment: Rogue Exiles', '先行者之力碎片：盜賊流亡者', '先行者之力碎片：盗贼流亡者'],
  [136, 'DisplayOnlyCitadelIsUpgraded', 'Citadel Improved', '城塞已強化', '城塞已强化'],
  [137, 'ConquerorsAdditionalStrongbox', 'Found Strongboxes', '找到保險箱', '找到保险箱'],
  [138, 'ConquerorsAdditionalAzmeriWisp', 'Wild Azmeri Spirits', '狂野阿茲莫里魂靈', '狂野阿兹莫里魂灵'],
  [139, 'ConquerorsAdditionalEssence', 'Scattered Essences', '零散的精髓', '零散的精髓'],
  [140, 'ConquerorsAdditionalShrines', "Nature's Shrines", '自然之神殿', '自然之神殿'],
  [141, 'ConquerorsAdditionalSummoningCircles', 'Scattering Stones', '散布之石', '散布之石'],
  [142, 'ConquerorsAdditionalExiles', 'Poaching Rogues', '偷獵盜賊', '偷猎盗贼']
]

export const ATLAS_MECHANICS: readonly AtlasMechanicInfo[] = COMPACT_MECHANICS.map(
  ([rowIdx, id, en, tw, cn, aliases]) => ({
    id,
    ...(rowIdx !== null ? { rowIdx } : {}),
    name: { en, tw, cn },
    ...(aliases ? { aliases } : {})
  })
)

const BY_ID = new Map<string, AtlasMechanicInfo>(ATLAS_MECHANICS.map((m) => [m.id, m]))
const BY_ROW = new Map<number, AtlasMechanicInfo>(
  ATLAS_MECHANICS.filter((m): m is AtlasMechanicInfo & { rowIdx: number } => m.rowIdx !== undefined).map((m) => [m.rowIdx, m])
)

/** 将探针上报的 EndgameMapContent 行索引与节点状态玩法 ID 合并去重为规范玩法数组。 */
export function resolveAtlasMechanics(contentRows?: readonly number[], statMechanics?: readonly string[]): string[] | undefined {
  const seen = new Set<string>()
  const out: string[] = []
  const push = (id: string | undefined): void => {
    if (!id || seen.has(id)) return
    seen.add(id)
    out.push(id)
  }
  if (Array.isArray(statMechanics)) {
    for (const raw of statMechanics) {
      if (typeof raw === 'string' && raw.trim()) push(raw.trim())
    }
  }
  if (Array.isArray(contentRows)) {
    for (const row of contentRows) {
      if (!Number.isInteger(row) || IGNORED_CONTENT_ROWS.has(row)) continue
      const entry = BY_ROW.get(row)
      if (entry) push(entry.id)
    }
  }
  return out.length ? out : undefined
}

export function atlasMechanicLabel(id: string, lang: 'cn' | 'tw' | 'en'): string {
  return BY_ID.get(id)?.name[lang] ?? id
}

export function atlasMechanicSearchTerms(mechanics?: readonly string[]): string[] {
  if (!mechanics?.length) return []
  const terms: string[] = []
  for (const id of mechanics) {
    const info = BY_ID.get(id)
    if (!info) {
      terms.push(id)
      continue
    }
    terms.push(info.name.cn, info.name.tw, info.name.en, info.id)
    if (info.aliases) terms.push(...info.aliases)
  }
  return terms
}

export function formatAtlasMechanics(mechanics: readonly string[] | undefined, lang: 'cn' | 'tw' | 'en', max = 3): string {
  if (!mechanics?.length) return ''
  const labels = mechanics.slice(0, max).map((id) => atlasMechanicLabel(id, lang))
  if (mechanics.length > max) labels.push(`+${mechanics.length - max}`)
  return labels.join(' · ')
}
