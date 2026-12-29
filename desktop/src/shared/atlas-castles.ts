import { gridKey, gridToWorld, type AtlasJumpRequest, type AtlasNodeRecord } from './atlas-nav'

export type CastleFaction = 'Ezomyte' | 'Karui' | 'Maraketh'

export function isCastleFaction(value: unknown): value is CastleFaction {
  return value === 'Ezomyte' || value === 'Karui' || value === 'Maraketh'
}

export interface CastleMark {
  index: number
  frontline: boolean
  faction: CastleFaction | null
  archived?: 'destroyed' | 'missing'
  target: Required<AtlasJumpRequest> | null
  /** 玩家手动标记，与地图进度和城堡归属无关。 */
  marked?: boolean
}

export interface CastleDirectory {
  league: string
  faction: CastleFaction | null
  /** 游戏城堡面板显示的阵营总数。未确认本次游戏的阵营时为空。 */
  gameTotal: number | null
  status: 'idle' | 'loading' | 'ready' | 'error' | 'unsupported'
  updatedAt: number
  marks: CastleMark[]
  recorded: CastleMark[]
}

export interface CastleBlock extends Omit<CastleMark, 'target' | 'marked'> {
  block: string
  gridX?: number
  gridY?: number
}

/** 归属只看官方阵营。地图建筑样式会保留原阵营，领主也可同时占领多城。 */
export function parseCastles(payload: unknown): CastleBlock[] {
  const rows = (payload as { data?: unknown })?.data
  if (!Array.isArray(rows) || !rows.length) throw new Error('Missing castle data')
  const factions = new Map<number, CastleFaction | null>()
  const blocks = new Set<string>()
  for (const row of rows) {
    if (!Number.isSafeInteger(row?.index) || row.index < 0 || factions.has(row.index) ||
        !Number.isSafeInteger(row.block_x) || !Number.isSafeInteger(row.block_y) ||
        !Array.isArray(row.adjacent_castle_indices) || !row.adjacent_castle_indices.every(Number.isSafeInteger) ||
        (!row.flags?.Destroyed && !isCastleFaction(row.faction))) throw new Error('Invalid castle data')
    const block = `${row.block_x},${row.block_y}`
    if (blocks.has(block)) throw new Error('Duplicate castle block')
    blocks.add(block)
    factions.set(row.index, row.flags?.Destroyed ? null : row.faction)
  }
  return rows.map((row) => ({
    index: row.index,
    faction: isCastleFaction(row.faction) ? row.faction : null,
    archived: row.flags?.Destroyed ? 'destroyed' as const : undefined,
    block: `${row.block_x},${row.block_y}`,
    frontline: !row.flags?.Destroyed && row.adjacent_castle_indices.some((i: number) => factions.get(i) && factions.get(i) !== row.faction)
  })).sort((a, b) => a.index - b.index)
}

function gridBlock(x: number, y: number): string {
  return `${Math.floor(x / 16)},${Math.floor(y / 16)}`
}

export function hasCastleGrid(c: CastleBlock): c is CastleBlock & { gridX: number; gridY: number } {
  return Number.isSafeInteger(c.gridX) && Number.isSafeInteger(c.gridY) && gridBlock(c.gridX!, c.gridY!) === c.block
}

/** 联盟内以官方编号为主键。易主沿用已经确认的格子，官方暂缺的编号仍保留在收录中。 */
export function mergeCastleBlocks(previous: CastleBlock[], incoming: CastleBlock[]): CastleBlock[] {
  const byIndex = new Map(previous.map((item) => [item.index, item]))
  const next = incoming.map((item) => {
    const old = byIndex.get(item.index)
    byIndex.delete(item.index)
    if (!old || old.block !== item.block || !hasCastleGrid(old)) return item
    return { ...item, gridX: old.gridX, gridY: old.gridY }
  })
  for (const old of byIndex.values()) {
    next.push({ ...old, archived: old.archived ?? 'missing', frontline: false })
  }
  return next.sort((a, b) => a.index - b.index)
}

/** 官方区块是 16×16 有符号网格。缺失或歧义时保留编号，绝不以区块中心代替实际节点。 */
export function locateCastles(castles: CastleBlock[], nodes: AtlasNodeRecord[], lang: 'cn' | 'tw' | 'en'): CastleMark[] {
  if (!castles.length) return []
  const byBlock = new Map<string, AtlasNodeRecord | null>()
  for (const node of nodes) {
    if (node.kind !== 'castle' || !/^Conquerors_Castle_(Ezomyte|Maraketh|Karui)PvP$/.test(node.areaId)) continue
    const block = gridBlock(node.gridX, node.gridY)
    byBlock.set(block, byBlock.has(block) ? null : node)
  }
  return castles.map((castle) => {
    const { block, index, frontline, faction, archived } = castle
    const node = byBlock.get(block)
    const label = `${lang === 'en' ? 'Castle ' : '城堡'}#${index}`
    let target = node && Number.isFinite(node.worldX) && Number.isFinite(node.worldY)
      ? { nodeKey: node.key, gridX: node.gridX, gridY: node.gridY, worldX: node.worldX, worldY: node.worldY, label }
      : null
    // 区块尚未载入时复用曾实际配对的坐标。有多个候选时不得回退到旧格。
    if (node === undefined && hasCastleGrid(castle)) {
      const { gridX, gridY } = castle
      const { x, y } = gridToWorld(gridX, gridY)
      target = { nodeKey: gridKey(gridX, gridY), gridX, gridY, worldX: x, worldY: y, label }
    }
    return { index, frontline, faction, archived, target }
  })
}
