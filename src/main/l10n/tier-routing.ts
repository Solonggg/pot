/**
 * T1/T2 游戏内路由：用当前客户端 BaseItemTypes/ItemClasses/ArmourTypes/Mods/Stats
 * 为具体基底建立词缀池，再通过 BaseItemTypes.InheritsFrom 路由到分类 .it 与 CSD。
 * author: wangjie
 */
import { createHash } from 'node:crypto'
import type { DatTable } from './datc64'
import {
  readCellString,
  readColumn,
  readForeignRowArray,
  readForeignRowId,
  readInt32
} from './datc64'
import { decodeCsd, encodeCsd } from './csd'
import {
  deriveTierStatRangesFromRows,
  parseTierSourceRows,
  type TierSourceRow,
  type TierStatRange
} from './tier-gold'

export const TIER_ROUTE_PATHS = {
  baseItems: 'data/balance/baseitemtypes.datc64',
  itemClasses: 'data/balance/itemclasses.datc64',
  armourTypes: 'data/balance/armourtypes.datc64',
  stats: 'data/balance/stats.datc64',
  baseCsd: 'data/statdescriptions/stat_descriptions.csd',
  advancedCsd: 'data/statdescriptions/advanced_mod_stat_descriptions.csd'
} as const

export type ArmourSubtype =
  | 'none'
  | 'str'
  | 'dex'
  | 'int'
  | 'str_dex'
  | 'str_int'
  | 'dex_int'
  | 'str_dex_int'
  | 'ward'

export interface TierRoute {
  id: string
  classId: string
  armourSubtype: ArmourSubtype
  /** BaseItemTypes.Id；用于同时改写英文与本地化表的 InheritsFrom。 */
  baseIds: string[]
  /** 当前基底原本继承的抽象装备模板。 */
  parentPath: string
  /** 新增到游戏索引的分类模板路径（小写、带 .it）。 */
  itemPath: string
  /** 写回 BaseItemTypes.InheritsFrom 的资源引用（不带扩展名）。 */
  itemReference: string
  /** 全阶候选：1/2 用于打点，3+ 用于同一路由内消歧。 */
  candidates: TierStatRange[]
}

export interface TierRouteInput {
  baseItems: DatTable
  itemClasses: DatTable
  armourTypes: DatTable
  mods: DatTable
  statIdByRow: ReadonlyMap<number, string>
}

function armourSubtypes(table: DatTable): Map<number, ArmourSubtype> {
  const out = new Map<number, ArmourSubtype>()
  for (let row = 0; row < table.rowCount; row++) {
    const baseRow = readForeignRowId(table, row, 0)
    if (baseRow === null) continue
    const armour = readInt32(table, row, 16) > 0
    const evasion = readInt32(table, row, 20) > 0
    const energyShield = readInt32(table, row, 24) > 0
    const ward = readInt32(table, row, 32) > 0
    let subtype: ArmourSubtype = 'none'
    if (ward) subtype = 'ward'
    else if (armour && evasion && energyShield) subtype = 'str_dex_int'
    else if (armour && evasion) subtype = 'str_dex'
    else if (armour && energyShield) subtype = 'str_int'
    else if (evasion && energyShield) subtype = 'dex_int'
    else if (armour) subtype = 'str'
    else if (evasion) subtype = 'dex'
    else if (energyShield) subtype = 'int'
    out.set(baseRow, subtype)
  }
  return out
}

function routeSignature(
  classId: string,
  subtype: ArmourSubtype,
  parentPath: string,
  candidates: readonly TierStatRange[]
): string {
  return JSON.stringify([
    classId,
    subtype,
    parentPath,
    candidates.map((c) => [c.row, c.tier, c.statIds, c.ranges.map((r) => [r.min, r.max])])
  ])
}

function routeId(classId: string, subtype: ArmourSubtype, signature: string): string {
  const label = `${classId}_${subtype}`.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
  const hash = createHash('sha1').update(signature).digest('hex').slice(0, 12)
  return `${label || 'item'}_${hash}`
}

export function routeItemReference(routeId: string): string {
  return `Metadata/Items/Pot/Tier_${routeId}`
}

export function routeItemPath(routeId: string): string {
  return `${routeItemReference(routeId).toLowerCase()}.it`
}

/** 按具体基底的完整 tag 集推导，再把完全相同的词缀池合并成稳定路由。 */
export function buildTierRoutes(input: TierRouteInput): TierRoute[] {
  const classIds = readColumn(input.itemClasses, { name: 'Id', offset: 0 })
  const baseIds = readColumn(input.baseItems, { name: 'Id', offset: 0 })
  const subtypes = armourSubtypes(input.armourTypes)
  const modRows: TierSourceRow[] = parseTierSourceRows(
    input.mods,
    { name: 'Name', offset: 98 },
    input.statIdByRow
  )
  const bySignature = new Map<string, TierRoute>()

  for (let row = 0; row < input.baseItems.rowCount; row++) {
    const baseId = baseIds[row]
    if (!baseId.startsWith('Metadata/Items/')) continue
    const parentPath = readCellString(input.baseItems, row, { name: 'InheritsFrom', offset: 40 })
    if (!parentPath.startsWith('Metadata/Items/')) continue
    const classRow = readForeignRowId(input.baseItems, row, 8)
    if (classRow === null) continue
    const classId = classIds[classRow]
    if (!classId) continue
    const tags = new Set(readForeignRowArray(input.baseItems, row, 104))
    if (tags.size === 0) continue
    const candidates = deriveTierStatRangesFromRows(modRows, tags)
    if (candidates.length === 0 || !candidates.some((c) => c.tier <= 2)) continue
    const subtype = subtypes.get(row) ?? 'none'
    const signature = routeSignature(classId, subtype, parentPath, candidates)
    const existing = bySignature.get(signature)
    if (existing) existing.baseIds.push(baseId)
    else {
      const id = routeId(classId, subtype, signature)
      bySignature.set(signature, {
        id,
        classId,
        armourSubtype: subtype,
        baseIds: [baseId],
        parentPath,
        itemPath: routeItemPath(id),
        itemReference: routeItemReference(id),
        candidates
      })
    }
  }

  return [...bySignature.values()]
    .map((route) => ({ ...route, baseIds: route.baseIds.sort() }))
    .sort((a, b) => a.id.localeCompare(b.id))
}

export function routeCsdPath(routeId: string, advanced: boolean): string {
  const name = advanced ? `pot_tier_${routeId}_advanced.csd` : `pot_tier_${routeId}.csd`
  return `data/statdescriptions/pot/${name}`
}

export function routeAdvancedBaseCsdPath(routeId: string): string {
  return `data/statdescriptions/pot/pot_tier_${routeId}_advanced_base.csd`
}

export function csdReference(path: string): string {
  const normalized = path.replace(/\\/g, '/').toLowerCase()
  const prefix = 'data/statdescriptions/'
  if (normalized.startsWith(prefix)) {
    const rest = path.replace(/\\/g, '/').slice(prefix.length)
    return `Data/StatDescriptions/${rest}`
  }
  return path.replace(/\\/g, '/')
}

/** advanced CSD 保留原有扩展描述，仅把其基础 include 改到分类后的普通 CSD。 */
export function routeAdvancedCsd(content: string, baseRoutePath: string): string {
  return content.replace(
    /include\s+"Data\/StatDescriptions\/stat_descriptions\.csd"/i,
    `include "${csdReference(baseRoutePath)}"`
  )
}

/**
 * 覆写 .it 的两套描述列表。普通 tooltip 与详情 tooltip 分开，首饰品质缩放不会污染详情基础值。
 */
export function rewriteItemTierRoutes(
  buffer: Buffer,
  normalCsdPath: string,
  advancedCsdPath: string
): Buffer {
  const decoded = decodeCsd(buffer)
  const newline = decoded.text.includes('\r\n') ? '\r\n' : '\n'
  const lines = decoded.text.split(/\r?\n/)
  const values = [
    `\tstat_description_list = "${csdReference(normalCsdPath)}"`,
    `\tmod_stat_description_list = "${csdReference(advancedCsdPath)}"`
  ]
  let mods = -1
  let open = -1
  let close = -1
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() !== 'Mods') continue
    let j = i + 1
    while (j < lines.length && lines[j].trim() === '') j++
    if (lines[j]?.trim() !== '{') continue
    mods = i
    open = j
    let depth = 0
    for (; j < lines.length; j++) {
      depth += (lines[j].match(/\{/g) ?? []).length
      depth -= (lines[j].match(/\}/g) ?? []).length
      if (j > open && depth === 0) {
        close = j
        break
      }
    }
    break
  }

  if (mods < 0 || open < 0 || close < 0) {
    while (lines.length && lines[lines.length - 1] === '') lines.pop()
    lines.push('', 'Mods', '{', ...values, '}', '')
  } else {
    const keys = ['stat_description_list', 'mod_stat_description_list']
    for (let k = 0; k < keys.length; k++) {
      const at = lines.findIndex((line, i) => i > open && i < close && new RegExp(`^\\s*${keys[k]}\\s*=`).test(line))
      if (at >= 0) lines[at] = values[k]
      else {
        lines.splice(close, 0, values[k])
        close++
      }
    }
  }
  return encodeCsd(lines.join(newline), decoded.hadBom)
}

/** 生成供 BaseItemTypes.InheritsFrom 指向的最小分类模板。 */
export function buildTierRouteItem(
  parentPath: string,
  normalCsdPath: string,
  advancedCsdPath: string
): Buffer {
  const source = encodeCsd(
    `version 3\r\nabstract\r\nextends "${parentPath}"\r\n`,
    true
  )
  return rewriteItemTierRoutes(source, normalCsdPath, advancedCsdPath)
}

const QUALITY_STAT_FAMILIES = [
  'lightning', 'fire', 'cold', 'chaos', 'physical', 'life', 'mana', 'attack', 'spell',
  'armour', 'evasion', 'energy_shield', 'speed', 'strength', 'dexterity', 'intelligence', 'minion'
] as const

function qualityFamily(candidate: TierStatRange): string | null {
  const text = candidate.statIds.join('|').toLowerCase()
  return QUALITY_STAT_FAMILIES.find((family) => text.includes(family)) ?? null
}

function scaledValue(value: number, quality: number): number {
  return value >= 0
    ? Math.floor((value * (100 + quality)) / 100)
    : Math.ceil((value * (100 + quality)) / 100)
}

/**
 * 普通首饰 tooltip 使用品质放大后的最终值。生成 0..20 品质的全部可能区间；注入侧会再减去
 * 其他阶可产生的重叠区域，因此无法仅凭最终数值区分的点不标，避免把品质 T3 误标成 T2。
 */
export function qualityAwareCandidates(
  classId: string,
  candidates: readonly TierStatRange[]
): TierStatRange[] {
  if (!/^(Ring|Amulet|Belt)$/i.test(classId)) return [...candidates]
  const out: TierStatRange[] = []
  for (const candidate of candidates) {
    if (!qualityFamily(candidate)) {
      out.push(candidate)
      continue
    }
    const seen = new Set<string>()
    for (let quality = 0; quality <= 20; quality++) {
      const ranges = candidate.ranges.map((range) => ({
        min: scaledValue(range.min, quality),
        max: scaledValue(range.max, quality)
      }))
      const key = JSON.stringify(ranges)
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ ...candidate, ranges })
    }
  }
  return out
}
