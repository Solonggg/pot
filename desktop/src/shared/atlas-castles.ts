import type { AtlasJumpRequest, AtlasNodeRecord } from './atlas-nav'

export interface CastleMark {
  index: number
  account: string | null
  frontline: boolean
  target: Required<AtlasJumpRequest> | null
}

export interface CastleDirectory {
  league: string
  status: 'idle' | 'loading' | 'ready' | 'error' | 'unsupported'
  updatedAt: number
  marks: CastleMark[]
}

interface CastleBlock extends Omit<CastleMark, 'target'> {
  block: string
}

/** 归属只看官方阵营。地图建筑样式会保留原阵营，领主也可同时占领多城。 */
export function parseEzomyteCastles(payload: unknown): CastleBlock[] {
  const rows = (payload as { data?: unknown })?.data
  if (!Array.isArray(rows) || !rows.length) throw new Error('Missing castle data')
  const factions = new Map<number, string>()
  const blocks = new Set<string>()
  for (const row of rows) {
    if (!Number.isSafeInteger(row?.index) || row.index < 0 || factions.has(row.index) ||
        !Number.isSafeInteger(row.block_x) || !Number.isSafeInteger(row.block_y) ||
        !Array.isArray(row.adjacent_castle_indices) || !row.adjacent_castle_indices.every(Number.isSafeInteger) ||
        (row.account != null && typeof row.account !== 'string') ||
        (!row.flags?.Destroyed && typeof row.faction !== 'string')) throw new Error('Invalid castle data')
    const block = `${row.block_x},${row.block_y}`
    if (blocks.has(block)) throw new Error('Duplicate castle block')
    blocks.add(block)
    factions.set(row.index, row.flags?.Destroyed ? '' : row.faction)
  }
  return rows.filter((row) => factions.get(row.index) === 'Ezomyte').map((row) => ({
    index: row.index,
    account: row.account ?? null,
    block: `${row.block_x},${row.block_y}`,
    frontline: row.adjacent_castle_indices.some((i: number) => factions.get(i) && factions.get(i) !== 'Ezomyte')
  })).sort((a, b) => a.index - b.index)
}

/** 官方区块是 16×16 有符号网格。缺失或歧义时保留编号，绝不以区块中心代替实际节点。 */
export function locateCastles(castles: CastleBlock[], nodes: AtlasNodeRecord[], lang: 'cn' | 'tw' | 'en'): CastleMark[] {
  if (!castles.length) return []
  const byBlock = new Map<string, AtlasNodeRecord | null>()
  for (const node of nodes) {
    if (node.kind !== 'castle' || !/^Conquerors_Castle_(Ezomyte|Maraketh|Karui)PvP$/.test(node.areaId)) continue
    const block = `${Math.floor(node.gridX / 16)},${Math.floor(node.gridY / 16)}`
    byBlock.set(block, byBlock.has(block) ? null : node)
  }
  return castles.map(({ block, ...castle }) => {
    const node = byBlock.get(block)
    const label = `${lang === 'en' ? 'Castle ' : '城堡'}#${castle.index}`
    const target = node && Number.isFinite(node.worldX) && Number.isFinite(node.worldY)
      ? { nodeKey: node.key, gridX: node.gridX, gridY: node.gridY, worldX: node.worldX, worldY: node.worldY, label }
      : null
    return { ...castle, target }
  })
}
