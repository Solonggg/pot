import type { AtlasNavSnapshot, AtlasNodeRecord, AtlasSearchMatch } from './atlas-nav'
import type { CastleMark } from './atlas-castles'

const fold = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[\s·_\-]+/gu, '')

/** 全名、前缀、连续片段排在跳字匹配前。每个词都要命中，可分属原名、别名或不同语言。 */
function score(text: string, word: string): number {
  if (text === word) return 0
  if (text.startsWith(word)) return 1
  if (text.includes(word)) return 2
  let pos = 0
  for (const c of word) {
    const at = text.indexOf(c, pos)
    if (at === -1) return Infinity
    pos = at + c.length
  }
  return 3
}

function rank(names: string[], words: string[]): number {
  let total = 0
  for (const word of words) {
    let best = Infinity
    for (const name of names) {
      best = Math.min(best, score(name, word))
      if (!best) break
    }
    if (!Number.isFinite(best)) return Infinity
    total += best
  }
  return total
}

function indexRows<T>(rows: T[], names: (item: T) => string[]) {
  const entries = rows.map((row) => ({ row, names: [...new Set(names(row).map(fold))] }))
  return (words: string[]): T[] => entries
    .map((item) => ({ row: item.row, rank: rank(item.names, words) }))
    .filter((item) => Number.isFinite(item.rank))
    .sort((a, b) => a.rank - b.rank)
    .map((item) => item.row)
}

type MapIndex = Pick<AtlasNavSnapshot, 'nodes' | 'mapNames' | 'keywordMaps' | 'lang'>

/** 只在图数据变化时按区域归组。输入时匹配几百个名称，不重复归一化全图节点。 */
export function indexAtlasMaps({ nodes, mapNames, keywordMaps, lang }: MapIndex) {
  const grouped = new Map<string, { names: string[]; title: string; nodes: AtlasNodeRecord[] }>()
  const marked = new Set(keywordMaps.map((m) => m.nodeKey))
  for (const n of nodes) {
    if (marked.has(n.key) || n.kind === 'recruit' || n.kind === 'castle' || n.kind === 'hideout') continue
    let group = grouped.get(n.areaId)
    if (!group) {
      const names = mapNames?.[n.areaId]
      const title = names?.[lang] || n.name
      group = { names: names ? Object.values(names) : [title], title, nodes: [] }
      grouped.set(n.areaId, group)
    }
    group.nodes.push(n)
  }
  const search = indexRows([...grouped.values()], (item) => item.names)
  const states = lang === 'cn' ? ['已完成', '失败'] : lang === 'tw' ? ['已完成', '失敗'] : ['Completed', 'Failed']
  return (words: string[]): AtlasSearchMatch[] => {
    const rows: AtlasSearchMatch[] = []
    for (const group of search(words)) {
      for (const n of group.nodes) {
        rows.push({
          nodeKey: n.key, gridX: n.gridX, gridY: n.gridY, worldX: n.worldX, worldY: n.worldY,
          screenX: null, screenY: null, loaded: n.loaded, pinVisible: n.pinVisible, accessible: n.accessible,
          clusterId: '', clusterLabel: '', matchKind: 'map', title: group.title,
          subtitle: n.completed ? states[0] : n.failed ? states[1] : '',
          beamTier: 'map', divineValue: null, steps: null
        })
      }
    }
    return rows
  }
}

export function indexAtlasTargets(hideouts: AtlasSearchMatch[], recruits: AtlasSearchMatch[],
  other: AtlasSearchMatch[], castles: CastleMark[]) {
  const names = (m: AtlasSearchMatch): string[] => [m.title, ...m.searchNames ?? []]
  const hides = indexRows(hideouts, names)
  const troops = indexRows(recruits, names)
  const maps = indexRows(other, names)
  const forts = indexRows(castles, ({ index }) => ['城堡#' + index, 'Castle #' + index, '#' + index, String(index)])
  return (text: string, searchMaps: ReturnType<typeof indexAtlasMaps>) => {
    const words = text.trim().split(/\s+/u).map(fold).filter(Boolean)
    if (!words.length) return null
    return { hideout: hides(words), castles: forts(words), recruit: troops(words), other: maps(words).concat(searchMaps(words)) }
  }
}
