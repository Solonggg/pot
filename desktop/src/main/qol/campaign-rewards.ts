/**
 * 战役世界地图「永久奖励标记」补丁（A1 方案 · 无需悬停直显锻金角标 + 悬浮说明补全）。
 *
 * 写入内容：
 *   1. 世界地图直显 108×108 BC7 图标（PatchPlan.additions）：
 *      写入既有目录 `art/textures/interface/2d/2dart/uiimages/ingame/worldmap/potreward_<key>(_done).dds(.header)`：
 *      - 未获得：14 类统一采用「锻金单一配色」（#F5C542 金框 + 黑曜石底 + 大字奖励名，如 `+2 天賦`/`+30 精魂`/`+10% 冰抗`），
 *        传送点打开世界地图后直接显示在对应点位，无需点击或悬停；
 *      - 已获得（Done / Slain / Active）：统一降权为暗灰 + `✓`，立刻与未获得金标拉开视觉层次；
 *      - 非永久支线头目保持原版骷髅图标不变。
 *   2. data/balance/mappins.datc64 与 data/balance/<lang>/mappins.datc64：
 *      - 改写 `WorldMapIcon@124` 指向 `PotReward_<key>` / `PotReward_<key>_done`（基准表与语言表双写，确保引擎命中）；
 *      - `Name@40` 与 `worldareas.datc64` 区域名保持纯原名（不注入 `<rgb(...)>`，避免小地图出入口等纯文本控件裸露代码）；
 *      - `FlavourText@48` 使用引擎原生 `<white>{...}` 补全永久奖励说明行（并修复繁中 2–3 章已完成缺译）。
 *
 * author: wangjie
 */
import { existsSync, readFileSync } from 'fs'
import { join, resolve } from 'path'
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import {
  CAMPAIGN_PERMANENT_REWARDS,
  type CampaignRewardBadgeKey,
  type CampaignRewardSpec
} from '@shared/campaign-rewards'
import {
  parseDat,
  readCellString,
  readForeignRowArray,
  rewriteCells,
  rewriteForeignRowArrays,
  type CellEdit,
  type StringColumn
} from '../l10n/datc64'
import { assertDatTableCanary, schemaColOffset } from '../l10n/dat-schema'
import { decodePngRgba, encodePoe2WorldMapDds } from './dds-bc7'

export const MAPPINS_EN_PATH = 'data/balance/mappins.datc64'
export const QUESTFLAGS_PATH = 'data/balance/questflags.datc64'
export const UIIMAGES_PATH = 'art/uiimages1.txt'

/**
 * 含地下永久奖励入口的地表章节地图 `.arm` 文件（Act 1 奥格姆宅第 / Act 3 剧毒墓穴+吉卡尼机械迷城 / Act 5 蓄水池+愉悦巢穴+凋落墓穴）：
 * 在各地下入口旁顺手放置对应永久奖励子图钉锚点，使 6 项地下永久属性点无需悬停按 ALT 也能在章节地图直显（与地表 19 项一致，共 25/25 全显）。
 */
export const UNDERGROUND_SURFACE_ARM_PATHS: readonly string[] = [
  // 地表世界地图 .arm：在 6 处地下入口旁注入对应永久奖励锚点
  'metadata/terrain/worldmaps/act1/rooms/unique/region_village_01.arm',
  'metadata/terrain/worldmaps/act1/rooms/unique/region_village_02.arm',
  'metadata/terrain/worldmaps/act3/rooms/jungle_01.arm',
  'metadata/terrain/worldmaps/act3/rooms/jungle_02.arm',
  'metadata/terrain/worldmaps/act3/rooms/jungle_03.arm',
  'metadata/terrain/worldmaps/act3/rooms/jungle_04.arm',
  'metadata/terrain/worldmaps/act3/rooms/jungle_05.arm',
  'metadata/terrain/worldmaps/act3/rooms/jungle_06.arm',
  'metadata/terrain/worldmaps/act3/rooms/wetlands_01.arm',
  'metadata/terrain/worldmaps/act3/rooms/wetlands_02.arm',
  'metadata/terrain/worldmaps/act3/rooms/wetlands_03.arm',
  'metadata/terrain/worldmaps/act3/rooms/wetlands_04.arm',
  'metadata/terrain/worldmaps/act5/rooms/oriath_island_01.arm',
  'metadata/terrain/worldmaps/act5/rooms/oriath_island_02.arm',
  'metadata/terrain/worldmaps/act5/rooms/oriath_island_03.arm',
  'metadata/terrain/worldmaps/act5/rooms/oriath_island_04.arm',
  'metadata/terrain/worldmaps/act5/rooms/oriath_island_05.arm',
  'metadata/terrain/worldmaps/act5/rooms/oriath_island_06.arm',
  'metadata/terrain/worldmaps/act5/rooms/oriath_island_07.arm',
  'metadata/terrain/worldmaps/act5/rooms/oriath_island_08.arm',
  // 地下世界地图 .arm：将同对象去重改指既有惰性边界锚点（保行号与边索引不变），防止地下副本抢占 3D 锚点解析
  'metadata/terrain/worldmaps/act1/rooms/unique/region_underground_ne_01.arm',
  'metadata/terrain/worldmaps/act1/rooms/unique/region_underground_nw_01.arm',
  'metadata/terrain/worldmaps/act1/rooms/unique/region_underground_se_01.arm',
  'metadata/terrain/worldmaps/act1/rooms/unique/region_underground_sn_01.arm',
  'metadata/terrain/worldmaps/act1/rooms/unique/region_underground_sw_01.arm',
  'metadata/terrain/worldmaps/act1/rooms/unique/region_underground_we_01.arm',
  'metadata/terrain/worldmaps/act3/rooms/underground_ew_01.arm',
  'metadata/terrain/worldmaps/act3/rooms/underground_ns_01.arm',
  'metadata/terrain/worldmaps/act3/rooms/underground_sn_01.arm',
  'metadata/terrain/worldmaps/act3/rooms/underground_we_01.arm',
  'metadata/terrain/worldmaps/act5/rooms/underground/oriath_underground_01.arm',
  'metadata/terrain/worldmaps/act5/rooms/underground/oriath_underground_02.arm',
  'metadata/terrain/worldmaps/act5/rooms/underground/oriath_underground_03.arm',
  'metadata/terrain/worldmaps/act5/rooms/underground/oriath_underground_04.arm',
  'metadata/terrain/worldmaps/act5/rooms/underground/oriath_underground_05.arm',
  'metadata/terrain/worldmaps/act5/rooms/underground/oriath_underground_06.arm',
  'metadata/terrain/worldmaps/act5/rooms/underground/oriath_underground_07.arm',
  'metadata/terrain/worldmaps/act5/rooms/underground/oriath_underground_08.arm'
]

interface UndergroundArmDedupeRule {
  armPattern: RegExp
  replacements: ReadonlyArray<readonly [string, string]>
}

const UNDERGROUND_ARM_DEDUPE_RULES: readonly UndergroundArmDedupeRule[] = [
  {
    armPattern: /region_underground_[a-z]{2}_01\.arm$/i,
    replacements: [
      [
        '"Metadata/Terrain/WorldMaps/Act1/Objects/MapPinCandlemass"',
        '"Metadata/Terrain/WorldMaps/Act1/Objects/MapPinBorderUnderground"'
      ]
    ]
  },
  {
    armPattern: /\/act3\/rooms\/underground_[a-z]{2}_01\.arm$/i,
    replacements: [
      [
        '"Metadata/Terrain/WorldMaps/Act3/Objects/MapPinDenOfSnakes"',
        '"Metadata/Terrain/WorldMaps/Act3/Objects/MapPinBorderUnderground"'
      ],
      [
        '"Metadata/Terrain/WorldMaps/Act3/Objects/MapPinBlackjaw"',
        '"Metadata/Terrain/WorldMaps/Act3/Objects/MapPinBorderUnderground"'
      ]
    ]
  },
  {
    armPattern: /oriath_underground_0[1-8]\.arm$/i,
    replacements: [
      [
        '"Metadata/Terrain/WorldMaps/Act5/Objects/MapPinCisternWaterwheel"',
        '"Metadata/Terrain/WorldMaps/Act5/Objects/MapPinBorderUnderground"'
      ],
      [
        '"Metadata/Terrain/WorldMaps/Act5/Objects/MapPinDenOfPleasureBoss"',
        '"Metadata/Terrain/WorldMaps/Act5/Objects/MapPinBorderUnderground"'
      ],
      [
        '"Metadata/Terrain/WorldMaps/Act5/Objects/MapPinCryptBoss"',
        '"Metadata/Terrain/WorldMaps/Act5/Objects/MapPinBorderUnderground"'
      ]
    ]
  }
]

/** 匹配全部含 25 项战役永久奖励（地表 19 项 + 地下 6 项地表入口/地下去重）的世界地图 `.arm` 路径。 */
const CAMPAIGN_REWARD_WORLDMAP_ARM_RE =
  /\/act[1-6]\/rooms\/(?:unique\/(?:location_canopy_|location_huntinggrounds_|region_clearfell_|region_graveyard_|region_village_|region_underground_|act6_)|2_keth_|2_spires_|2_titanvalley|carverbog_|jungle_|lake_|wetlands_|underground_|4_isleofkin|4_izarosprison|4_tropicalisland|(?:1_)?4_sinkhole|oriath_island_|underground\/oriath_underground_)[^/]*\.arm$/i

/** 判断给定世界地图 `.arm` 路径是否需要参与战役永久奖励锚点注入/去重/贴近传送点排布。 */
export function isCampaignRewardWorldMapArm(armPath: string): boolean {
  return CAMPAIGN_REWARD_WORLDMAP_ARM_RE.test(armPath.replace(/\\/g, '/'))
}

/** 全部 19 项地表永久奖励：直接贴附至所属传送点图标边缘（~29–33px 中心距，角标压靠外圈金属边、中心蓝门完全可点、零跨图混淆）。 */
interface SurfaceArmSnuggleRule {
  childObject: string
  parentObject?: string
  tileTag?: string
  /** 沿原方向向量收拢后的目标网格半径（结合各章实测等距缩放比标定至 ~29–31px）。 */
  targetRadius?: number
  /** 相对于真实父传送点的精确网格偏移（用于原版坐标偏错或同岛双奖励如 Act 4 `4_sinkhole.arm`）。 */
  fixedDx?: number
  fixedDy?: number
}

const SURFACE_ARM_SNUGGLE_RULES: readonly SurfaceArmSnuggleRule[] = [
  // Act 1
  { childObject: 'Metadata/Terrain/WorldMaps/Act1/Objects/MapPinCarrionCrone', parentObject: 'Metadata/Terrain/WorldMaps/Act1/Objects/MapPinClearfell', targetRadius: 10 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act1/Objects/MapPinCrowbell', parentObject: 'Metadata/Terrain/WorldMaps/Act1/Objects/MapPinHuntingGrounds', targetRadius: 11 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act1/Objects/MapPinKingInTheMists', tileTag: 'Canopy', targetRadius: 11 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act1/Objects/MapPinUnaLute', parentObject: 'Metadata/Terrain/WorldMaps/Act1/Objects/MapPinVillageRoad', targetRadius: 11 },
  // Act 2
  { childObject: 'Metadata/Terrain/WorldMaps/Act2/Objects/MapPinKabala', parentObject: 'Metadata/Terrain/WorldMaps/Act2/Objects/MapPinKeth', targetRadius: 11 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act2/Objects/MapPinMedallion', parentObject: 'Metadata/Terrain/WorldMaps/Act2/Objects/MapPinTitanValley', targetRadius: 9 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act2/Objects/MapPinFinalLetter', parentObject: 'Metadata/Terrain/WorldMaps/Act2/Objects/MapPinTowers', targetRadius: 9 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act2/Objects/MapPinLightningShrine', parentObject: 'Metadata/Terrain/WorldMaps/Act2/Objects/MapPinUpperSpires', targetRadius: 9 },
  // Act 3
  { childObject: 'Metadata/Terrain/WorldMaps/Act3/Objects/MapPinSilverback', parentObject: 'Metadata/Terrain/WorldMaps/Act3/Objects/MapPinJungleDepths', targetRadius: 9 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act3/Objects/MapPinIgnagduk', tileTag: 'carver_bog', targetRadius: 12 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act3/Objects/MapPinBloodSacrifice', parentObject: 'Metadata/Terrain/WorldMaps/Act3/Objects/MapPinAggorat', targetRadius: 10 },
  // Act 4（含 4_sinkhole.arm 3 项：将 Navali 贴至辛妮蔻拉之眼右侧，将 Yama 与原版偏位的 Tattoos 分贴亡者大厅左上/左下）
  { childObject: 'Metadata/Terrain/WorldMaps/Act4/Objects/MapPinBlindBeast', parentObject: 'Metadata/Terrain/WorldMaps/Act4/Objects/MapPinIsleOfKin', targetRadius: 12 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act4/Objects/MapPinGreatWhiteOne', parentObject: 'Metadata/Terrain/WorldMaps/Act4/Objects/MapPinTropicalIsland', targetRadius: 11 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act4/Objects/MapPinGoddessOfJustice', parentObject: 'Metadata/Terrain/WorldMaps/Act4/Objects/MapPinIzarosPrison', targetRadius: 13 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act4/Objects/MapPinNavaliReward', parentObject: 'Metadata/Terrain/WorldMaps/Act4/Objects/MapPinHinekorasPassage', fixedDx: 7, fixedDy: -7 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act4/Objects/MapPinYama', parentObject: 'Metadata/Terrain/WorldMaps/Act4/Objects/MapPinHallsOfTheDead', fixedDx: 3, fixedDy: 12 },
  { childObject: 'Metadata/Terrain/WorldMaps/Act4/Objects/MapPinTattoos', parentObject: 'Metadata/Terrain/WorldMaps/Act4/Objects/MapPinHallsOfTheDead', fixedDx: -12, fixedDy: 0 },
  // Act 5
  { childObject: 'Metadata/Terrain/WorldMaps/Act5/Objects/MapPinArenaBoss', parentObject: 'Metadata/Terrain/WorldMaps/Act5/Objects/MapPinArena', targetRadius: 12 },
  // Act 6
  { childObject: 'Metadata/Terrain/WorldMaps/Act6/Objects/MapPinCountessDreamBoss', parentObject: 'Metadata/Terrain/WorldMaps/Act6/Objects/MapPinCountessDream', targetRadius: 12 }
]

interface UndergroundArmPinRule {
  armPattern: RegExp
  /** 优先匹配已有父入口对象路径；若为空则按 tileTag（如 snake_pit）从瓦片网格反算坐标。 */
  parentObject?: string
  tileTag?: string
  /** 可选：以指定 2×2 建筑瓦片中心向父入口的外法线方向偏移，避免落入建筑碰撞区（如 Act 3 机械迷城）。 */
  outwardFromTileTag?: string
  outwardRadius?: number
  childObject: string
  markerAo: string
  dx: number
  dy: number
}

const UNDERGROUND_ARM_PIN_RULES: readonly UndergroundArmPinRule[] = [
  {
    armPattern: /region_village_0[12]\.arm$/i,
    parentObject: 'Metadata/Terrain/WorldMaps/Act1/Objects/MapPinManor',
    childObject: 'Metadata/Terrain/WorldMaps/Act1/Objects/MapPinCandlemass',
    markerAo: 'Metadata/Terrain/Doodads/Tools/Marker_Pin_Monster_01.ao',
    // 贴附于奥格姆宅第地下入口右侧边缘（~30px，远离左下奥格姆庭院且避免顶部尖角遮挡）
    dx: -9,
    dy: 5
  },
  {
    armPattern: /jungle_0[1-6]\.arm$/i,
    tileTag: 'snake_pit',
    childObject: 'Metadata/Terrain/WorldMaps/Act3/Objects/MapPinDenOfSnakes',
    markerAo: 'Metadata/Terrain/Doodads/Tools/Marker_Pin_Alert_01.ao',
    dx: 6,
    dy: -5
  },
  {
    armPattern: /wetlands_0[1-4]\.arm$/i,
    parentObject: 'Metadata/Terrain/WorldMaps/Act3/Objects/MapPinMachinarium',
    outwardFromTileTag: 'machinarium',
    outwardRadius: 14,
    childObject: 'Metadata/Terrain/WorldMaps/Act3/Objects/MapPinBlackjaw',
    markerAo: 'Metadata/Terrain/Doodads/Tools/Marker_Pin_Boss_01.ao',
    // 沿 machinarium 2×2 建筑中心→入口外法线偏移 14 格（~34px 贴附入口左下方，避开建筑碰撞且远离上方圣域）
    dx: -13,
    dy: -3
  },
  {
    armPattern: /oriath_island_0[1-8]\.arm$/i,
    parentObject: 'Metadata/Terrain/WorldMaps/Act5/Objects/MapPinCistern',
    childObject: 'Metadata/Terrain/WorldMaps/Act5/Objects/MapPinCisternWaterwheel',
    markerAo: 'Metadata/Terrain/Doodads/Tools/Marker_Pin_Alert_01.ao',
    dx: 14,
    dy: 6
  },
  {
    armPattern: /oriath_island_0[1-8]\.arm$/i,
    parentObject: 'Metadata/Terrain/WorldMaps/Act5/Objects/MapPinDenOfPleasure',
    childObject: 'Metadata/Terrain/WorldMaps/Act5/Objects/MapPinDenOfPleasureBoss',
    markerAo: 'Metadata/Terrain/Doodads/Tools/Marker_Pin_Boss_01.ao',
    dx: 14,
    dy: 6
  },
  {
    armPattern: /oriath_island_0[1-8]\.arm$/i,
    parentObject: 'Metadata/Terrain/WorldMaps/Act5/Objects/MapPinCrypt',
    childObject: 'Metadata/Terrain/WorldMaps/Act5/Objects/MapPinCryptBoss',
    markerAo: 'Metadata/Terrain/Doodads/Tools/Marker_Pin_Boss_01.ao',
    dx: 15,
    dy: 6
  }
]

/** PoE2 世界地图 2D 图标既有目录（新增文件直接落在此既有目录，不建新子目录以保证 bundle 路径树完全兼容）。 */
export const WORLDMAP_ICON_DIR = 'art/textures/interface/2d/2dart/uiimages/ingame/worldmap'
const WORLDMAP_UI_KEY_PREFIX = 'Art/2DArt/UIImages/InGame/WorldMap'
const WORLDMAP_UI_TEX_PREFIX = 'Art/Textures/Interface/2D/2DArt/UIImages/InGame/WorldMap'

/** MapPins.datc64 中 ShowIfAnyQuestFlag 外键数组列偏移（实测 1.0.0c rowLen=258 位于 @56）。 */
const MAPPINS_SHOW_FLAGS_OFFSET = 56

/** 各章进入主城即解锁的 QuestFlag Id（用于打开章节地图即直显本章所有未获取永久奖励图钉）。 */
const ACT_REVEAL_QUEST_FLAG: Record<number, string> = {
  1: 'Visited-G1_town',
  2: 'Visited-G2_town',
  3: 'Visited-G3_town',
  4: 'Visited-G4_Town',
  5: 'Visited-G5_Town',
  6: 'Visited-G6_Town'
}
/** 第 3 章「过去」线（阿戈拉特 G3_16）需在进入过去线 G3_14 后才显示，避免污染现在线章节地图。 */
const ACT3_PAST_REVEAL_FLAG = 'Visited-G3_14'

export type RewardLangKey = 'tw' | 'cn' | 'en'

/** 客户端语言 → 奖励文案语言键。 */
export function rewardLangForClient(clientLang = 'traditional chinese'): RewardLangKey {
  const lang = clientLang.trim().toLowerCase()
  if (lang === 'english') return 'en'
  if (lang === 'tencent' || lang === 'simplified chinese') return 'cn'
  return 'tw'
}

/** 客户端语言对应的 mappins 路径（英文客户端即基准表）。 */
export function campaignRewardPaths(clientLang = 'traditional chinese'): {
  pinsEn: string
  pinsLoc: string
} {
  const lang = clientLang.trim().toLowerCase()
  const loc = (table: string): string =>
    !lang || lang === 'english' ? `data/balance/${table}.datc64` : `data/balance/${lang}/${table}.datc64`
  return {
    pinsEn: MAPPINS_EN_PATH,
    pinsLoc: loc('mappins')
  }
}

/** 写入 mappins.datc64@124 的图标逻辑名（引擎转小写并拼接 .dds/.dds.header）。 */
export function worldMapBadgeIconName(badgeKey: CampaignRewardBadgeKey, done: boolean): string {
  return done ? `PotReward_${badgeKey}_done` : `PotReward_${badgeKey}`
}

/** 对应 bundle 内的 .dds 与 .dds.header 完整小写虚拟路径。 */
export function worldMapBadgePaths(
  badgeKey: CampaignRewardBadgeKey,
  done: boolean
): { ddsPath: string; headerPath: string } {
  const stem = worldMapBadgeIconName(badgeKey, done).toLowerCase()
  return {
    ddsPath: `${WORLDMAP_ICON_DIR}/${stem}.dds`,
    headerPath: `${WORLDMAP_ICON_DIR}/${stem}.dds.header`
  }
}

/**
 * 向 PoE2 全局 UI 精灵索引 `art/uiimages1.txt`（UTF-16LE 无 BOM，LF 换行）注册全部 28 个
 * `PotReward_<key>(_done)` 108×108 贴图条目（`0 0 107 107`）。
 *
 * 关键事实（1.0.0c 实测）：PoE2 引擎通过 `art/uiimages1.txt` 解析 `mappins.datc64@124` 的 `WorldMapIcon`；
 * 仅新增 `.dds` 而不注册到 `art/uiimages1.txt` 会导致图标在章节地图上完全隐身。
 * 幂等：已全部注册时返回 null。
 */
export function patchUiImagesForCampaignRewards(
  uiImagesBuf: Buffer,
  specs: readonly CampaignRewardSpec[] = CAMPAIGN_PERMANENT_REWARDS
): Buffer | null {
  const hasBom = uiImagesBuf.length >= 2 && uiImagesBuf[0] === 0xff && uiImagesBuf[1] === 0xfe
  const bodyBuf = hasBom ? uiImagesBuf.subarray(2) : uiImagesBuf
  const text = bodyBuf.toString('utf16le')
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const keys = [...new Set(specs.map((s) => s.badgeKey))]

  const missingLines: string[] = []
  for (const key of keys) {
    for (const done of [false, true] as const) {
      const name = worldMapBadgeIconName(key, done)
      const uiKey = `${WORLDMAP_UI_KEY_PREFIX}/${name}`
      if (text.includes(`"${uiKey}"`)) continue
      const texPath = `${WORLDMAP_UI_TEX_PREFIX}/${name}.dds`
      missingLines.push(`"${uiKey}" "${texPath}" 0 0 107 107`)
    }
  }
  if (missingLines.length === 0) return null

  const needsLeadingEol = text.length > 0 && !text.endsWith('\n')
  const appendStr = (needsLeadingEol ? eol : '') + missingLines.join(eol) + eol
  return Buffer.concat([uiImagesBuf, Buffer.from(appendStr, 'utf16le')])
}

/**
 * 为主线 1–6 章所有未获取永久奖励图钉及其所属区域节点补充对应章节主城解锁标记到 `MapPins@56`（`ShowIfAnyQuestFlag`），
 * 使玩家打开任意章节地图即可立刻看到「哪些地图有永久属性点」，而不必先走进该地图；
 * 同时原样保留 `a2@76`（传送点解锁状态）、`a3@92`（获取后自动隐藏）与 `a5/a6`（Buff 切换状态），
 * 获取后自动切换为暗灰 + 翡翠绿 `✓` 的已完成图标。
 * 幂等：若全部目标行已包含对应章节标记则返回 null。
 */
export function revealPermanentRewardMapPins(
  pinsEnBuf: Buffer,
  pinsTargetBuf: Buffer,
  questFlagsBuf: Buffer,
  specs: readonly CampaignRewardSpec[] = CAMPAIGN_PERMANENT_REWARDS,
  schema?: DatSchemaFile | null
): Buffer | null {
  const qf = parseDat(questFlagsBuf)
  const qfColId: StringColumn = { name: 'Id', offset: 0 }
  const qfIdToRow = new Map<string, number>()
  for (let r = 0; r < qf.rowCount; r++) {
    qfIdToRow.set(readCellString(qf, r, qfColId), r)
  }

  const colId: StringColumn = { name: 'Id', offset: schemaColOffset('MapPins', 'Id', 0, schema) }
  const en = parseDat(pinsEnBuf)
  const target = parseDat(pinsTargetBuf)
  if (en.rowCount !== target.rowCount || target.rowLen < MAPPINS_SHOW_FLAGS_OFFSET + 16) return null

  const pinToFlagRow = new Map<string, number>()
  for (const spec of specs) {
    if (spec.act < 1 || spec.act > 6) continue
    const isAct3Past = spec.act === 3 && spec.areaIds.includes('G3_16')
    const flagName = isAct3Past ? ACT3_PAST_REVEAL_FLAG : ACT_REVEAL_QUEST_FLAG[spec.act]
    const flagRow = flagName ? qfIdToRow.get(flagName) : undefined
    if (flagRow === undefined) continue
    // 仅给主未完成图钉（[0]，跳过 G2_6 中间态 Both/Left/Right）及其主区域父节点追加章节主城揭示标记
    const primaryPin = spec.uncompletedPinIds[0]
    if (primaryPin) pinToFlagRow.set(primaryPin, flagRow)
    const primaryArea = spec.areaIds[0]
    if (primaryArea) pinToFlagRow.set(primaryArea, flagRow)
  }

  const edits: { row: number; colOffset: number; ids: number[] }[] = []
  for (let r = 0; r < en.rowCount; r++) {
    const id = readCellString(en, r, colId)
    const flagRow = pinToFlagRow.get(id)
    if (flagRow === undefined) continue
    const cur = readForeignRowArray(target, r, MAPPINS_SHOW_FLAGS_OFFSET)
    if (cur.includes(flagRow)) continue
    edits.push({ row: r, colOffset: MAPPINS_SHOW_FLAGS_OFFSET, ids: [...cur, flagRow] })
  }

  return edits.length > 0 ? rewriteForeignRowArrays(target, edits) : null
}

/** 格式化子图钉永久奖励说明行（使用 mappins.FlavourText 原生支持的 `<white>{...}` 语法，零 `<rgb>` 源码泄漏）。 */
export function formatRewardDetailLine(detail: string, lang: RewardLangKey): string {
  const prefix = lang === 'en' ? '★ Permanent: ' : lang === 'cn' ? '★ 永久奖励：' : '★ 永久獎勵：'
  return `<white>{${prefix}${detail}}`
}

/** 幂等判定：FlavourText 是否已包含本补丁写入的永久奖励说明行。 */
function alreadyHasDetailLine(text: string): boolean {
  return text.includes('<white>{★ ') || text.includes('★ 永久獎勵：') || text.includes('★ 永久奖励：') || text.includes('★ Permanent: ')
}

/** 解析随包世界地图角标 PNG 目录（兼容 Electron 打包态、开发态与 vitest 测试态）。 */
export function resolveWorldMapBadgeRoot(): string | null {
  const candidates: string[] = []
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    candidates.push(join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'qol', 'worldmap-badges'))
    candidates.push(join(process.resourcesPath, 'resources', 'qol', 'worldmap-badges'))
  }
  candidates.push(resolve(__dirname, '../../../resources/qol/worldmap-badges'))
  candidates.push(resolve(process.cwd(), 'resources/qol/worldmap-badges'))
  candidates.push(resolve(process.cwd(), 'desktop/resources/qol/worldmap-badges'))
  for (const dir of candidates) {
    if (existsSync(dir)) return dir
  }
  return null
}

const badgeAdditionsCache = new Map<string, Array<{ path: string; data: Buffer }>>()

/**
 * 构建当前语言对应的全部世界地图永久奖励 BC7 贴图新增项（14 类 × 未获得/已获得 × (.dds + .dds.header) = 56 文件）。
 */
export function buildCampaignRewardBadgeAdditions(
  clientLang = 'traditional chinese',
  specs: readonly CampaignRewardSpec[] = CAMPAIGN_PERMANENT_REWARDS,
  badgeRoot?: string | null
): Array<{ path: string; data: Buffer }> {
  const root = badgeRoot ?? resolveWorldMapBadgeRoot()
  if (!root) {
    throw new Error('世界地图永久奖励：缺少内置图标资源目录 resources/qol/worldmap-badges，请重新安装或构建应用')
  }
  const lang = rewardLangForClient(clientLang)
  const keys = [...new Set(specs.map((s) => s.badgeKey))]
  const cacheKey = `${root}|${lang}|${keys.join(',')}`
  const cached = badgeAdditionsCache.get(cacheKey)
  if (cached) return cached

  const langDir = join(root, lang)
  const out: Array<{ path: string; data: Buffer }> = []

  for (const key of keys) {
    for (const done of [false, true] as const) {
      const pngFile = join(langDir, done ? `${key}_done.png` : `${key}.png`)
      if (!existsSync(pngFile)) {
        throw new Error(`世界地图永久奖励：缺少图标资源 ${pngFile}`)
      }
      const img = decodePngRgba(readFileSync(pngFile))
      const { dds, header } = encodePoe2WorldMapDds(img)
      const { ddsPath, headerPath } = worldMapBadgePaths(key, done)
      out.push({ path: ddsPath, data: dds })
      out.push({ path: headerPath, data: header })
    }
  }
  badgeAdditionsCache.set(cacheKey, out)
  return out
}

/**
 * 改写客户端语言版 mappins.datc64：
 *   - `WorldMapIcon@124`：未完成切亮金角标 `PotReward_<key>`，已完成切暗灰角标 `PotReward_<key>_done`（打开世界地图即直显）；
 *   - `Name@40`：保持纯净原名，不注入 `<rgb(...)>`；
 *   - `FlavourText@48`：未完成追加 `<white>{★ 永久獎勵：...}` 说明行；已完成缺 `<white>{...}` 时补全。
 */
export function injectCampaignMapPins(
  pinsEnBuf: Buffer,
  pinsLocBuf: Buffer,
  clientLang = 'traditional chinese',
  specs: readonly CampaignRewardSpec[] = CAMPAIGN_PERMANENT_REWARDS,
  schema?: DatSchemaFile | null
): Buffer | null {
  const colId: StringColumn = { name: 'Id', offset: schemaColOffset('MapPins', 'Id', 0, schema) }
  const colDesc: StringColumn = {
    name: 'FlavourText',
    offset: schemaColOffset('MapPins', 'FlavourText', 48, schema),
    localized: true
  }
  const colIcon: StringColumn = {
    name: 'WorldMapIcon',
    offset: schemaColOffset('MapPins', 'WorldMapIcon', 124, schema)
  }

  const en = parseDat(pinsEnBuf)
  const loc = parseDat(pinsLocBuf)
  if (schema) {
    assertDatTableCanary('MapPins', en, schema)
    if (pinsLocBuf !== pinsEnBuf) assertDatTableCanary('MapPins', loc, schema)
  }
  if (en.rowCount !== loc.rowCount) {
    throw new Error(`世界地图永久奖励：mappins 语言表行数 ${loc.rowCount} 与基准表 ${en.rowCount} 不一致，可能版本未适配`)
  }

  const hasIconCol = loc.rowLen >= colIcon.offset + 8 && en.rowLen >= colIcon.offset + 8
  const lang = rewardLangForClient(clientLang)
  const uncompleted = new Map<string, CampaignRewardSpec>()
  const completed = new Map<string, CampaignRewardSpec>()
  for (const spec of specs) {
    for (const id of spec.uncompletedPinIds) uncompleted.set(id, spec)
    for (const id of spec.completedPinIds) completed.set(id, spec)
  }

  const edits: CellEdit[] = []
  for (let row = 0; row < en.rowCount; row++) {
    const id = readCellString(en, row, colId)
    const specUn = uncompleted.get(id)
    if (specUn) {
      const desc = readCellString(loc, row, colDesc)
      if (!alreadyHasDetailLine(desc)) {
        const line = formatRewardDetailLine(specUn.detail[lang], lang)
        const nextDesc = desc ? `${desc}\r\n\r\n${line}` : line
        edits.push({ row, col: colDesc, newValue: nextDesc })
      }
      if (hasIconCol) {
        const targetIcon = worldMapBadgeIconName(specUn.badgeKey, false)
        if (readCellString(loc, row, colIcon) !== targetIcon) {
          edits.push({ row, col: colIcon, newValue: targetIcon })
        }
      }
      continue
    }

    const specDone = completed.get(id)
    if (specDone) {
      const desc = readCellString(loc, row, colDesc)
      if (!desc.includes('<white>{') && !alreadyHasDetailLine(desc)) {
        const fallback = `<white>{${specDone.detail[lang]}}`
        const nextDesc = desc ? `${desc}  ${fallback}` : fallback
        edits.push({ row, col: colDesc, newValue: nextDesc })
      }
      if (hasIconCol) {
        const targetIcon = worldMapBadgeIconName(specDone.badgeKey, true)
        if (readCellString(loc, row, colIcon) !== targetIcon) {
          edits.push({ row, col: colIcon, newValue: targetIcon })
        }
      }
    }
  }
  return edits.length ? rewriteCells(loc, edits) : null
}

/**
 * 同步改写英文基准表 `data/balance/mappins.datc64` 的 `WorldMapIcon@124`：
 * 非英文客户端下部分引擎路径从基准表读取非本地化资源字段，双写保证 100% 生效且不改英文文案。
 */
export function injectCampaignMapPinsBase(
  pinsEnBuf: Buffer,
  specs: readonly CampaignRewardSpec[] = CAMPAIGN_PERMANENT_REWARDS,
  schema?: DatSchemaFile | null
): Buffer | null {
  const colId: StringColumn = { name: 'Id', offset: schemaColOffset('MapPins', 'Id', 0, schema) }
  const colIcon: StringColumn = {
    name: 'WorldMapIcon',
    offset: schemaColOffset('MapPins', 'WorldMapIcon', 124, schema)
  }
  const en = parseDat(pinsEnBuf)
  if (schema) assertDatTableCanary('MapPins', en, schema)
  if (en.rowLen < colIcon.offset + 8) return null

  const uncompleted = new Map<string, CampaignRewardSpec>()
  const completed = new Map<string, CampaignRewardSpec>()
  for (const spec of specs) {
    for (const id of spec.uncompletedPinIds) uncompleted.set(id, spec)
    for (const id of spec.completedPinIds) completed.set(id, spec)
  }

  const edits: CellEdit[] = []
  for (let row = 0; row < en.rowCount; row++) {
    const id = readCellString(en, row, colId)
    const specUn = uncompleted.get(id)
    if (specUn) {
      const targetIcon = worldMapBadgeIconName(specUn.badgeKey, false)
      if (readCellString(en, row, colIcon) !== targetIcon) {
        edits.push({ row, col: colIcon, newValue: targetIcon })
      }
      continue
    }
    const specDone = completed.get(id)
    if (specDone) {
      const targetIcon = worldMapBadgeIconName(specDone.badgeKey, true)
      if (readCellString(en, row, colIcon) !== targetIcon) {
        edits.push({ row, col: colIcon, newValue: targetIcon })
      }
    }
  }
  return edits.length ? rewriteCells(en, edits) : null
}

/** 从 `.arm` 瓦片网格中查找指定 tileTag（如 `snake_pit` 1×1、`Canopy`/`carver_bog` 2×2）所在瓦片中心网格坐标。 */
function findArmTileTagCenter(lines: readonly string[], tileTag: string): { x: number; y: number } | null {
  if (lines.length < 4) return null
  const strCount = Number.parseInt(lines[1].trim(), 10)
  if (!Number.isFinite(strCount) || strCount <= 0 || 2 + strCount >= lines.length) return null
  let tagIdx1 = -1
  for (let i = 0; i < strCount; i++) {
    const s = lines[2 + i].trim().replace(/^"|"$/g, '')
    if (s === tileTag) {
      tagIdx1 = i + 1
      break
    }
  }
  if (tagIdx1 < 0) return null
  const targetStr = String(tagIdx1)
  let sawHeaderK = false
  let gridRow = 0
  for (const ln of lines) {
    if (!ln.startsWith('k ') && !ln.startsWith('s ') && !ln.startsWith('n ')) continue
    if (!sawHeaderK) {
      sawHeaderK = true
      continue
    }
    const tokens = ln.split(/\s+/)
    let col = 0
    let ti = 0
    while (ti < tokens.length) {
      const t = tokens[ti]
      if (t === 'k' && ti + 24 < tokens.length) {
        if (tokens[ti + 23] === targetStr) {
          const tw = Number.parseInt(tokens[ti + 1], 10) || 1
          const th = Number.parseInt(tokens[ti + 2], 10) || 1
          return { x: Math.floor((col + tw / 2) * 23), y: Math.floor((gridRow + th / 2) * 23) }
        }
        ti += 25
        col++
      } else if (t === 's' || t === 'n') {
        ti += 1
        col++
      } else {
        ti += 1
      }
    }
    gridRow++
  }
  return null
}

/** 将一条 `.arm` 对象行的 `(gx, gy)`（以及可选 `hasWorld=1` 浮点世界坐标）原地移动到 `(nx, ny)`。 */
function moveArmObjectLine(line: string, nx: number, ny: number): string | null {
  const firstQuote = line.indexOf('"')
  if (firstQuote < 0) return null
  const prefix = line.slice(0, firstQuote).trim().split(/\s+/)
  if (prefix.length < 3) return null
  const gx = Number.parseInt(prefix[0], 10)
  const gy = Number.parseInt(prefix[1], 10)
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) return null
  if (gx === nx && gy === ny) return null
  prefix[0] = String(nx)
  prefix[1] = String(ny)
  if (prefix[2] === '1' && prefix.length >= 5) {
    const wx = Number.parseFloat(prefix[3])
    const wy = Number.parseFloat(prefix[4])
    if (Number.isFinite(wx) && Number.isFinite(wy)) {
      prefix[3] = (wx + (nx - gx) * 10.87).toFixed(2)
      prefix[4] = (wy + (ny - gy) * 10.87).toFixed(2)
    }
  }
  return `${prefix.join(' ')} ${line.slice(firstQuote)}`
}

/** 读取一条 `.arm` 对象行的网格整数坐标 `(gx, gy)`。 */
function parseArmObjectXY(line: string): { x: number; y: number } | null {
  const firstQuote = line.indexOf('"')
  if (firstQuote < 0) return null
  const prefix = line.slice(0, firstQuote).trim().split(/\s+/)
  if (prefix.length < 3) return null
  const x = Number.parseInt(prefix[0], 10)
  const y = Number.parseInt(prefix[1], 10)
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
}

/** 按父对象行复制生成带 `(dx, dy)` 偏移的子对象行（兼容 `hasWorld=0` 与 `hasWorld=1` 两种 `.arm` 格式）。 */
function cloneShiftedArmObjectLine(
  parentLine: string,
  parentObject: string,
  childObject: string,
  markerAo: string,
  dx: number,
  dy: number
): string | null {
  const firstQuote = parentLine.indexOf('"')
  if (firstQuote < 0) return null
  const prefix = parentLine.slice(0, firstQuote).trim().split(/\s+/)
  if (prefix.length < 3) return null
  const gx = Number.parseInt(prefix[0], 10)
  const gy = Number.parseInt(prefix[1], 10)
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) return null
  prefix[0] = String(Math.max(1, gx + dx))
  prefix[1] = String(Math.max(1, gy + dy))
  if (prefix[2] === '1' && prefix.length >= 5) {
    const wx = Number.parseFloat(prefix[3])
    const wy = Number.parseFloat(prefix[4])
    if (Number.isFinite(wx) && Number.isFinite(wy)) {
      prefix[3] = (wx + dx * 10.87).toFixed(2)
      prefix[4] = (wy + dy * 10.87).toFixed(2)
    }
  }
  const rest = parentLine
    .slice(firstQuote)
    .replace(/"Metadata\/Terrain\/Doodads\/Tools\/Marker_Pin_[^"]+"/, `"${markerAo}"`)
    .replace(`"${parentObject}"`, `"${childObject}"`)
  return `${prefix.join(' ')} ${rest}`
}

/**
 * 向地表章节地图 `.arm`（UTF-16LE + BOM）注入地下永久奖励子图钉锚点及 `"next"` 边：
 * 使 6 项地下永久属性奖励直接浮现在章节地表地图的对应地下入口旁（保留原地下入口与 ALT 列表）。
 * 幂等：目标锚点已存在时跳过；无改动返回 null。
 */
export function patchWorldMapArmForUndergroundRewards(armPath: string, buf: Buffer): Buffer | null {
  const hasBom = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe
  const text = (hasBom ? buf.subarray(2) : buf).toString('utf16le')

  // 分支 1：地下世界地图 .arm 去重（将 6 个永久奖励对象改指同图既有惰性边界锚点，保行数与边索引零偏移）
  const dedupeRules = UNDERGROUND_ARM_DEDUPE_RULES.filter((r) => r.armPattern.test(armPath))
  if (dedupeRules.length > 0) {
    let next = text
    for (const dr of dedupeRules) {
      for (const [from, to] of dr.replacements) {
        if (next.includes(from)) next = next.split(from).join(to)
      }
    }
    if (next === text) return null
    const body = Buffer.from(next, 'utf16le')
    return hasBom ? Buffer.concat([Buffer.from([0xff, 0xfe]), body]) : body
  }

  // 分支 2：地表世界地图 .arm ——（a）注入 6 项地下永久奖励紧贴入口锚点；（b）将 16 项偏远地表永久奖励沿原方向收拢至紧贴所属传送点
  const ugRules = UNDERGROUND_ARM_PIN_RULES.filter((r) => r.armPattern.test(armPath))
  const snuggleRules = SURFACE_ARM_SNUGGLE_RULES.filter((r) => text.includes(`"${r.childObject}"`))
  if (ugRules.length === 0 && snuggleRules.length === 0) return null

  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)

  const objStart = lines.findIndex(
    (l) => l.includes('"Metadata/Terrain/Doodads/Tools/Marker_Pin_') || l.includes('"Metadata/Terrain/Doodads/Tools/invisible_joint_')
  )
  if (objStart < 0) return null
  let objEnd = -1
  for (let i = objStart; i < lines.length; i++) {
    if (lines[i].trim() === '-1') {
      objEnd = i
      break
    }
  }
  if (objEnd < 0) return null
  let edgesEnd = -1
  for (let i = objEnd + 1; i < lines.length; i++) {
    if (lines[i].trim() === '-1') {
      edgesEnd = i
      break
    }
  }
  if (edgesEnd < 0) return null

  const existingCount = objEnd - objStart
  const newObjLines: string[] = []
  const newEdgeLines: string[] = []
  let snuggled = false

  // 2a. 地下永久奖励地表入口锚点注入
  for (const rule of ugRules) {
    if (text.includes(`"${rule.childObject}"`)) continue
    if (rule.parentObject) {
      const needle = `"${rule.parentObject}"`
      const outwardCenter =
        rule.outwardFromTileTag && rule.outwardRadius ? findArmTileTagCenter(lines, rule.outwardFromTileTag) : null
      for (let oi = 0; oi < existingCount; oi++) {
        const ln = lines[objStart + oi]
        if (!ln.includes(needle)) continue
        let dx = rule.dx
        let dy = rule.dy
        if (outwardCenter && rule.outwardRadius) {
          const pPos = parseArmObjectXY(ln)
          if (pPos) {
            const vx = pPos.x - outwardCenter.x
            const vy = pPos.y - outwardCenter.y
            const d = Math.hypot(vx, vy)
            if (d > 0.5) {
              dx = Math.round((vx / d) * rule.outwardRadius)
              dy = Math.round((vy / d) * rule.outwardRadius)
            }
          }
        }
        const cloned = cloneShiftedArmObjectLine(
          ln,
          rule.parentObject,
          rule.childObject,
          rule.markerAo,
          dx,
          dy
        )
        if (!cloned) continue
        const newIdx = existingCount + newObjLines.length
        newObjLines.push(cloned)
        newEdgeLines.push(`${oi} ${newIdx} "next"`)
      }
    } else if (rule.tileTag) {
      const pos = findArmTileTagCenter(lines, rule.tileTag)
      if (!pos) continue
      const gx = Math.max(1, pos.x + rule.dx)
      const gy = Math.max(1, pos.y + rule.dy)
      newObjLines.push(`${gx} ${gy} 0 -0 0 0 0 1 0 0 0 1 "${rule.markerAo}" "${rule.childObject}" 0`)
    }
  }

  // 2b. 地表永久奖励向父传送点收拢（优先沿 "next" 边找精确父传送点，其次按最近父对象或 tileTag 中心）
  if (snuggleRules.length > 0) {
    const parentOfChild = new Map<number, number>()
    for (let ei = objEnd + 1; ei < edgesEnd; ei++) {
      const parts = lines[ei].trim().split(/\s+/)
      if (parts.length >= 2) {
        const pIdx = Number.parseInt(parts[0], 10)
        const cIdx = Number.parseInt(parts[1], 10)
        if (Number.isFinite(pIdx) && Number.isFinite(cIdx) && pIdx >= 0 && pIdx < existingCount && cIdx >= 0 && cIdx < existingCount) {
          parentOfChild.set(cIdx, pIdx)
        }
      }
    }

    for (const rule of snuggleRules) {
      const childNeedle = `"${rule.childObject}"`
      const parentNeedle = rule.parentObject ? `"${rule.parentObject}"` : null
      const tagCenter = rule.tileTag ? findArmTileTagCenter(lines, rule.tileTag) : null

      for (let oi = 0; oi < existingCount; oi++) {
        const ln = lines[objStart + oi]
        if (!ln.includes(childNeedle)) continue
        const cPos = parseArmObjectXY(ln)
        if (!cPos) continue

        let pPos: { x: number; y: number } | null = null
        if (parentNeedle) {
          const edgeParentIdx = parentOfChild.get(oi)
          if (edgeParentIdx !== undefined && lines[objStart + edgeParentIdx].includes(parentNeedle)) {
            pPos = parseArmObjectXY(lines[objStart + edgeParentIdx])
          }
          if (!pPos) {
            let bestDist = Infinity
            for (let pi = 0; pi < existingCount; pi++) {
              if (!lines[objStart + pi].includes(parentNeedle)) continue
              const cand = parseArmObjectXY(lines[objStart + pi])
              if (!cand) continue
              const cd = Math.hypot(cPos.x - cand.x, cPos.y - cand.y)
              if (cd < bestDist) {
                bestDist = cd
                pPos = cand
              }
            }
          }
        } else if (tagCenter) {
          pPos = tagCenter
        }
        if (!pPos) continue

        let nx: number
        let ny: number
        if (rule.fixedDx !== undefined && rule.fixedDy !== undefined) {
          nx = Math.max(1, pPos.x + rule.fixedDx)
          ny = Math.max(1, pPos.y + rule.fixedDy)
        } else if (rule.targetRadius !== undefined) {
          const dist = Math.hypot(cPos.x - pPos.x, cPos.y - pPos.y)
          if (dist <= rule.targetRadius + 1.5) continue
          const scale = rule.targetRadius / dist
          nx = Math.max(1, Math.round(pPos.x + (cPos.x - pPos.x) * scale))
          ny = Math.max(1, Math.round(pPos.y + (cPos.y - pPos.y) * scale))
        } else {
          continue
        }
        const moved = moveArmObjectLine(ln, nx, ny)
        if (moved) {
          lines[objStart + oi] = moved
          snuggled = true
        }
      }
    }
  }

  if (newObjLines.length === 0 && !snuggled) return null

  const outLines = [
    ...lines.slice(0, objEnd),
    ...newObjLines,
    ...lines.slice(objEnd, edgesEnd),
    ...newEdgeLines,
    ...lines.slice(edgesEnd)
  ]
  const body = Buffer.from(outLines.join(eol), 'utf16le')
  return hasBom ? Buffer.concat([Buffer.from([0xff, 0xfe]), body]) : body
}
