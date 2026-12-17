/**
 * 图内小地图导航（第一层 · 游戏内原生 Bundles2 强化）：
 * 改写 data/balance/minimapicons.datc64（1.0.0 实测 1244 行、rowLen=42），
 * 仅对「区域出入口 / 传送点 / 任务与永久奖励物件 / Boss / 核心机制」21 个关键图标行做原位数值增强：
 *   - MinimapIconRadius (i32@8)  : 提升至 ≥3（角落小地图更醒目）
 *   - LargemapIconRadius (i32@12): 提升至 ≥4（Tab 大地图一眼定位）
 *   - LimitVisibility (u8@16)    : 置 0（发现后不再随走远隐去）
 *   - ShowAtEdge (u8@17)         : 置 1（未在当前屏幕视野时在地图边缘显示方向指针）
 *   - DisplayDistance (u32@18)   : 提升至 ≥100000（对齐 BossSummoningLocationActive 全图可见距离）
 *
 * 严守零读内存边界：仅改静态客户端数据表，不改变变长区与行宽，一键完整还原。
 * author: wangjie
 */
import type { DatSchemaFile } from '@shared/datc64/schema-reader'
import { parseDat, readCellString, type StringColumn } from '../l10n/datc64'
import { assertDatTableCanary, schemaColOffset } from '../l10n/dat-schema'

export const MINIMAP_ICONS_PATH = 'data/balance/minimapicons.datc64'

/** 仅强化导航与永久奖励/Boss/关键机制图标，避免普通小怪与杂项干扰画面。 */
export const BOOSTED_MINIMAP_ICON_IDS: ReadonlySet<string> = new Set([
  // 区域出入口与传送门
  'Entrance',
  'EntrancePortal',
  'LabyrinthDoor',
  'Portal',
  'SynthesisFragmentEntrance',
  // 传送点与检查点
  'Waypoint',
  'YellowWaypoint',
  'DelveWaypoint',
  'BossCheckpointActive',
  // 任务、永久奖励物件与 Boss
  'QuestObject',
  'QuestItem',
  'QuestObjectNonQuest',
  'UniqueMonsterAlive',
  'BossSummoningLocationActive',
  'MissionTarget',
  // 核心图内玩法地标
  'Shrine',
  'ShrineActive',
  'Essence',
  'Breach',
  'UltimatumAltar',
  'ExpeditionDetonator'
])

const TARGET_MINIMAP_RADIUS = 3
const TARGET_LARGEMAP_RADIUS = 4
const TARGET_DISPLAY_DISTANCE = 100000

/**
 * 强化 minimapicons.datc64 关键导航图标（纯函数，无 IO）。
 * 返回新 Buffer；若无任何行改动（幂等）返回 null。
 */
export function boostMinimapIcons(
  buf: Buffer,
  targetIds: ReadonlySet<string> = BOOSTED_MINIMAP_ICON_IDS,
  schema?: DatSchemaFile | null
): Buffer | null {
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
  let changed = 0

  for (let r = 0; r < table.rowCount; r++) {
    const id = readCellString(table, r, colId)
    if (!targetIds.has(id)) continue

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

  return changed > 0 ? out : null
}
