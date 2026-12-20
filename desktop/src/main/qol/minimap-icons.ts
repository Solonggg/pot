/**
 * 图内小地图导航（第一层 · 游戏内原生 Bundles2 强化）：
 *
 * 1. 改写 `data/balance/minimapicons.datc64`（1.0.0 实测 1244 行、rowLen=42）：
 *    从旧版仅 21 个 PoE1 遗留 ID 全面升级为覆盖 PoE2 1.0 全部 ~280+ 真实图标行：
 *      - 区域出入口与传送门（Entrance / EntrancePortal / LabyrinthDoor / 各章大门）
 *      - 传送点与全部检查点（Waypoint / Checkpoint / CheckpointNotActive / BossCheckpointActive）
 *      - 1–6 章全部 25 项永久属性奖励 Boss 与地标物件（CroneActive / CrowbellActive / UnaLute /
 *        GargoyleActive / KabalaActive / SilverbackBlackfistBossActive / SnakePitBossActive /
 *        BlackjawBossActive / IgnagdukBossActive / IsleOfKinBossActive / G4_* / G5_3_1_WaterwheelActive /
 *        G5_4_BossActive / G5_6_BossActive / G5_8_2_BossActive / G6_5_BossActive 等）
 *      - 全部章节与异界征服者首领、神殿、精华、裂隙、祭坛、远征、保险箱与活跃区域地标
 *    统一原位强化：
 *      - MinimapIconRadius (i32@8)  → ≥4（角落小地图醒目放大）
 *      - LargemapIconRadius (i32@12)→ ≥5（Tab 全图一眼定位）
 *      - LimitVisibility (u8@16)    → 0（发现后永不随走远淡出）
 *      - ShowAtEdge (u8@17)         → 1（在屏幕视野外时于边缘持续给出方向箭头）
 *      - DisplayDistance (u32@18)   → ≥100000（全图可见距离）
 *
 * 2. 联动 `minimap-atlas.ts` 原位重绘 `art/2dart/minimap/player.dds`：
 *    返回全部命中行的 `(rowIndex, style)` 清单，把出入口 / 传送点检查点 / 永久奖励 / 首领
 *    4 类图标原位替换为高对比描边符号（翡翠出口门 / 天青信标 / 锻金四角星 / 绯红首领标）。
 *
 * 严守零读内存边界：仅改静态客户端数据表与图标图集，一键完整还原。
 * author: wangjie
 */
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import { parseDat, readCellString, type StringColumn } from '../l10n/datc64'
import { assertDatTableCanary, schemaColOffset } from '../l10n/dat-schema'
import type { MinimapAtlasPatch, MinimapAtlasStyle } from './minimap-atlas'

export const MINIMAP_ICONS_PATH = 'data/balance/minimapicons.datc64'

export type MinimapIconCategory = MinimapAtlasStyle | 'landmark'

/** 区域出入口与传送门（重绘为翡翠绿高对比出口门；玩家城镇传送门 Portal 仅放大不换图，保持蓝色区分）。 */
const EXIT_REPAINT_IDS: ReadonlySet<string> = new Set([
  'Entrance',
  'EntrancePortal',
  'LabyrinthDoor',
  'SynthesisFragmentEntrance',
  'ExpeditionCavernEntrance',
  'TitanGrottoEntranceActive',
  'GateMechanismActive',
  'G5_10_GateActive',
  'G6_1_OrianaEntranceActive'
])

/** 传送点、检查点与活跃维里西姆探险残骸/晶洞（重绘为天青蓝菱形信标）。 */
const WAYPOINT_REPAINT_IDS: ReadonlySet<string> = new Set([
  'Waypoint',
  'YellowWaypoint',
  'DelveWaypoint',
  'Checkpoint',
  'CheckpointNotActive',
  'BossCheckpointActive',
  'BossSummoningLocationActive',
  'Expedition2RemnantActive',
  'ExpeditionStarfallKnightVerisiumGeodeActive'
])

/** 1–6 章纯剧情独占永久属性奖励与探险日志特殊加槽遗物（重绘为锻金四角星；与异界图集/征服者城堡共用的首领 ID 归入 BOSS_REPAINT_IDS，避免异界误标）。 */
const REWARD_REPAINT_IDS: ReadonlySet<string> = new Set([
  // 探险 1.0 日志特殊遗物（符文石阵+1槽 / 魂灵陷阱 / 卡鲁图腾 / 瓦尔圣物等）
  'ExpeditionSpecialRemnant',
  // Act 1: 贝伊拉(+10%冰抗) / 鸦铃(+2天赋) / 乌娜的鲁特琴(+2天赋) / 烛光(+20生命)
  'CroneActive',
  'CrowbellActive',
  'UnaLute',
  'FarmlandsUnasHutLandmarkActive',
  'GargoyleActive',
  // Act 2: 卡巴拉(+2天赋) / 圣物祭坛(+1护符栏) / 遗书(+2天赋) / 卡洛翰姐妹神殿(+10%电抗)
  'KabalaActive',
  'MedallionUI',
  'LetterGlyph',
  'SacredSpiresShrineLandmarkActive',
  // Act 3: 神威银拳(+2天赋) / 蛇穴毒药(3选1) / 黑颚(+10%火抗) / 尹娜杜克(+30精魂) / 血牺(+2天赋)
  'SilverbackBlackfistBossActive',
  'SnakePitBossActive',
  'SnakePitLandmarkActive',
  'BlackjawBossActive',
  'IgnagdukBossActive',
  'AggoratSacrificialHeartLandmarkActive',
  // Act 4: 大白鲨(防御专精) / 娜瓦莉(+5%魔力) / 白之亚玛(+2天赋) / 先祖刺青 / 正义女神(药剂+30%)
  // 注：IsleOfKinBossActive 被异界火山炎口 (MapCaldera) 复用，归入 BOSS_REPAINT_IDS
  'G4_3_1_BossActive',
  'G4_4_1WaterfallLandmarkActive',
  'G4_4_2BossActive',
  'G4_4_2_YamaActive',
  'G4_4_2_Encounter_ValakoTribeActive',
  'G4_4_2_Encounter_TasalioTribeActive',
  'G4_4_2_Encounter_NgamahuTribeActive',
  'G4_5_2GoddessOfJusticeObjectActive',
  'G4_5_2GoddessOfJusticeLandmarkActive',
  // Act 5: 蓄水池水车(+5%生命)
  // 注：G5_4/G5_6/G5_8_2_BossActive 被异界腥臭之地/剧场/地窖回廊复用，G6_5_BossActive 被征服者城堡复用，均归入 BOSS_REPAINT_IDS
  'G5_3_1_WaterwheelActive',
  // 幕间: 熔岩神殿(+5%生命)
  'P2_1_TitansHeadAnvilActive'
])

/** 常规章节、异界首领及与异界共用的 Boss 房图标（重绘为绯红首领标；永久奖励仅限纯剧情独占点位）。 */
const BOSS_REPAINT_IDS: ReadonlySet<string> = new Set([
  'UniqueMonsterAlive',
  'ConquerorsBossActive',
  'ConquerorsEncounter',
  // 与异界地图/征服者城堡共用的首领房图标（异界不会产生永久属性点，统一标为首领）
  'IsleOfKinBossActive',
  'G5_4_BossActive',
  'G5_6_BossActive',
  'G5_8_2_BossActive',
  'G6_5_BossActive',
  'MillerActive',
  'MudBurrowerActive',
  'RustObeliskActive',
  'HusbandActive',
  'WifeActive',
  'ExecutionerActive',
  'CountActive',
  'RathbreakerActive',
  'BalbalaActive',
  'LimActive',
  'PerennialHumanActive',
  'BeetleBossActive',
  'ForsakenSonActive',
  'MastodonActive',
  'TitanActive',
  'TorGulActive',
  'RudjaActive',
  'PerennialCorruptedActive',
  'RootdredgeBossActive',
  'XyclucianBossActive',
  'ZicoatlBossActive',
  'GoldcrushBossActive',
  'QueenOfFilthBossActive',
  'KaazuliBossActive',
  'ViperNapuatziBossActive',
  'DoryaniBossActive',
  'GrimTangleBossActive',
  'GraveyardBossActive',
  'VolcanicWarrensBossActive',
  'SolitaryConfinementBossActive',
  'WildBreachBossActive',
  'BreachBoss',
  'ExpeditionBoss'
])

/** 仅放大/边缘常驻/全图距离、但保留原版特色艺术图案的关键任务与玩法机制图标。 */
const LANDMARK_BOOST_IDS: ReadonlySet<string> = new Set([
  'Portal',
  'QuestObject',
  'QuestItem',
  'QuestObjectNonQuest',
  'MissionTarget',
  'Shrine',
  'ShrineActive',
  'Essence',
  'Breach',
  'UltimatumAltar',
  'ExpeditionDetonator',
  'ExpeditionPOI',
  'ExpeditionChest1',
  'ExpeditionChest2',
  'ExpeditionChest3',
  'RewardChestExpedition',
  'ExpeditionEliteMonster',
  'RitualRune',
  'Strongbox',
  'DeliriumMirror',
  'AbyssPitActive',
  'AbyssCrackActive',
  'AbyssChestActive',
  'RogueExile',
  'RuneMarkersActive',
  'CorruptionAltarActive',
  'AtlasAnomalyEzomyte',
  'AtlasAnomalyKarui',
  'AtlasAnomalyMaraketh',
  'AtlasAnomalyVaal'
])

/** 探险日志专属小地图图标全集（供异界探险页独立强化；同时完整包含于通用小地图强化，双向无冲突）。 */
export const EXPEDITION_MINIMAP_ICON_IDS: ReadonlySet<string> = new Set([
  'ExpeditionSpecialRemnant',
  'Expedition2RemnantActive',
  'ExpeditionStarfallKnightVerisiumGeodeActive',
  'ExpeditionCavernEntrance',
  'ExpeditionBoss',
  'ExpeditionDetonator',
  'ExpeditionPOI',
  'ExpeditionChest1',
  'ExpeditionChest2',
  'ExpeditionChest3',
  'RewardChestExpedition',
  'ExpeditionEliteMonster'
])

/** 兼容导出：显式列出的核心导航图标全集（此外还通过模式规则自动涵盖全部 G1_–G6_ 与 Incursion 活跃地标）。 */
export const BOOSTED_MINIMAP_ICON_IDS: ReadonlySet<string> = new Set([
  ...EXIT_REPAINT_IDS,
  ...WAYPOINT_REPAINT_IDS,
  ...REWARD_REPAINT_IDS,
  ...BOSS_REPAINT_IDS,
  ...LANDMARK_BOOST_IDS
])

/** 已完成/失活/死亡状态后缀（严格区分 PascalCase 大小写，避免误杀 GeodeActive 中的 deActive）：一律不强化、不常驻边缘。 */
const INACTIVE_SUFFIX_RE = /(Inactive|Deactive|Deactivated|Dead|Done|Slain|Complete|Completed|Defeated|Finished|Used|Opened|Claimed)$/

/**
 * 判定单个 `minimapicons.datc64` 图标 ID 所属导航类别：
 *   - `'exit' | 'waypoint' | 'reward' | 'boss'`：放大 + 全图距离 + 边缘箭头 + `player.dds` 原位重绘高对比符号；
 *   - `'landmark'`：放大 + 全图距离 + 边缘箭头，保留原版特色图标；
 *   - `null`：普通小怪/杂项/已失活状态，保持原样不动。
 */
export function classifyMinimapIcon(id: string): MinimapIconCategory | null {
  if (!id || INACTIVE_SUFFIX_RE.test(id)) return null
  if (EXIT_REPAINT_IDS.has(id)) return 'exit'
  if (WAYPOINT_REPAINT_IDS.has(id)) return 'waypoint'
  if (REWARD_REPAINT_IDS.has(id)) return 'reward'
  if (BOSS_REPAINT_IDS.has(id)) return 'boss'
  if (LANDMARK_BOOST_IDS.has(id)) return 'landmark'

  // 1.0 章节动态命名规则：G1_..G6_ 与 P2_ 活跃 Boss / 入口 / 支线地标自动纳入，抗小版本新增行
  if (/^(G[1-6]|P2)_.*Active$/.test(id)) {
    if (/(Entrance|Gate)Active$/.test(id)) return 'exit'
    if (/BossActive$/.test(id)) return 'boss'
    return 'landmark'
  }
  // 其他章节活跃首领/秘境/异界征服者与瓦尔神庙活跃房间
  if (/BossActive$/.test(id)) return 'boss'
  if (/(LandmarkActive|SecretActive|EncounterActive)$/.test(id)) return 'landmark'
  if (/^Incursion.+Active$/.test(id) && !/BiomeRoom/.test(id)) return 'landmark'

  return null
}

export const TARGET_MINIMAP_RADIUS = 4
export const TARGET_LARGEMAP_RADIUS = 5
export const TARGET_DISPLAY_DISTANCE = 100000

export interface MinimapIconsBoostResult {
  /** 改写后的 minimapicons.datc64；若所有目标行已满足参数（幂等）则为 null。 */
  dat: Buffer | null
  /** 全部需在 player.dds 中原位重绘的格子列表（按 minimapicons.datc64 真实行下标定位）。 */
  atlasPatches: MinimapAtlasPatch[]
  /** 总强化图标行数（含 landmark）。 */
  boostedCount: number
}

/**
 * 强化 `minimapicons.datc64` 关键导航图标，并返回需同步重绘的 `player.dds` 图集格子清单（纯函数，无 IO）。
 */
export function boostMinimapIconsWithAtlas(
  buf: Buffer,
  targetIds?: ReadonlySet<string>,
  schema?: DatSchemaFile | null
): MinimapIconsBoostResult {
  const table = parseDat(buf)
  if (schema) {
    assertDatTableCanary('MinimapIcons', table, schema)
  }
  const offId = schemaColOffset('MinimapIcons', 'Id', 0, schema)
  const offMini = schemaColOffset('MinimapIcons', 'MinimapIconRadius', 8, schema)
  const offLarge = schemaColOffset('MinimapIcons', 'LargemapIconRadius', 12, schema)
  const offLimit = schemaColOffset('MinimapIcons', 'LimitVisibility', 16, schema)
  const offEdge = schemaColOffset('MinimapIcons', 'ShowAtEdge', 17, schema)
  const offDist = schemaColOffset('MinimapIcons', 'DisplayDistance', 18, schema)

  const minRowBytes = Math.max(offId + 8, offMini + 4, offLarge + 4, offLimit + 1, offEdge + 1, offDist + 4)
  if (table.rowLen < minRowBytes) {
    throw new Error(`小地图图标强化：minimapicons.datc64 行宽 ${table.rowLen} 小于预期 ${minRowBytes}，可能版本未适配`)
  }

  const colId: StringColumn = { name: 'Id', offset: offId }
  const out = Buffer.from(buf)
  const atlasPatches: MinimapAtlasPatch[] = []
  let changed = 0
  let boostedCount = 0

  for (let r = 0; r < table.rowCount; r++) {
    const id = readCellString(table, r, colId)
    const cat = targetIds ? (targetIds.has(id) ? (classifyMinimapIcon(id) ?? 'landmark') : null) : classifyMinimapIcon(id)
    if (!cat) continue

    boostedCount++
    if (cat !== 'landmark') {
      atlasPatches.push({ rowIndex: r, style: cat })
    }

    const base = table.fixedStart + r * table.rowLen
    let rowDirty = false

    if (out.readInt32LE(base + offMini) < TARGET_MINIMAP_RADIUS) {
      out.writeInt32LE(TARGET_MINIMAP_RADIUS, base + offMini)
      rowDirty = true
    }
    if (out.readInt32LE(base + offLarge) < TARGET_LARGEMAP_RADIUS) {
      out.writeInt32LE(TARGET_LARGEMAP_RADIUS, base + offLarge)
      rowDirty = true
    }
    if (out[base + offLimit] !== 0) {
      out[base + offLimit] = 0
      rowDirty = true
    }
    if (out[base + offEdge] !== 1) {
      out[base + offEdge] = 1
      rowDirty = true
    }
    if (out.readUInt32LE(base + offDist) < TARGET_DISPLAY_DISTANCE) {
      out.writeUInt32LE(TARGET_DISPLAY_DISTANCE, base + offDist)
      rowDirty = true
    }

    if (rowDirty) changed++
  }

  return {
    dat: changed > 0 ? out : null,
    atlasPatches,
    boostedCount
  }
}

/**
 * 强化 minimapicons.datc64 关键导航图标（向后兼容简写，仅返回改写后的 Buffer；幂等返回 null）。
 */
export function boostMinimapIcons(
  buf: Buffer,
  targetIds?: ReadonlySet<string>,
  schema?: DatSchemaFile | null
): Buffer | null {
  return boostMinimapIconsWithAtlas(buf, targetIds, schema).dat
}
