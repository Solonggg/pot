import { resolveRecruitTroop, type AtlasCatalogIndex, type AtlasNavSnapshot, type AtlasNodeRecord, type AtlasSearchMatch, type PersistedAtlasGraph } from './atlas-nav'
import { atlasMechanicSearchTerms, formatAtlasMechanics } from './atlas-mechanics'
import type { AtlasMap } from './atlas-marks'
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

export const tierWords = { basic: '普通 Basic', veteran: '老兵 Veteran', elite: '精英 菁英 Elite' }

/** 初次启动补齐旧缓存，探明后只处理新格和内容变更的格。原始表行号保留用于到达校验。 */
export function indexAtlasRecords(graph: PersistedAtlasGraph, catalog: AtlasCatalogIndex,
  maps: ReadonlyMap<string, AtlasMap>, live?: AtlasNodeRecord[]): boolean {
  let changed = false
  for (const { key } of live ?? Object.values(graph.nodes)) {
    const n = graph.nodes[key]
    if (!n || (live && n.searchText)) continue
    const map = maps.get(n.areaId)
    // 旧游戏标题可能包含已删除的自订文字。规则别名单独按当前设置实时匹配。
    const names = new Set<string>()
    if (!map || !n.name.includes('★')) names.add(n.name.replace(/<[^>]*>|[{}★]/g, '').trim())
    if (map) {
      for (const word of Object.values(map.name)) names.add(word)
      if (map.alias) names.add(map.alias)
    }
    for (const term of atlasMechanicSearchTerms(n.mechanics)) names.add(term)
    let recruitTroop: AtlasNodeRecord['recruitTroop']
    if (n.kind === 'recruit') {
      names.add('招募前哨')
      names.add('Recruitment Outpost')
      const troop = resolveRecruitTroop(n, catalog)?.troop
      if (troop) {
        recruitTroop = { id: troop.id, name: troop.name, tier: troop.tier }
        for (const word of Object.values(troop.name)) names.add(word)
        names.add(tierWords[troop.tier])
        for (const detail of Object.values(troop.detail?.text ?? {})) if (detail?.name) names.add(detail.name)
      }
    } else if (n.kind === 'hideout') {
      names.add('玩家藏身处 玩家藏身處')
      if (n.hideoutRewardName) names.add(n.hideoutRewardName)
      const rw = n.hideoutRewardId && catalog.rewardById.get(n.hideoutRewardId)
      if (rw) for (const word of Object.values(rw.name)) names.add(word)
    }
    const searchText = [...names].filter(Boolean).join(' ')
    if (n.searchText !== searchText || n.recruitTroop?.id !== recruitTroop?.id ||
        n.recruitTroop?.tier !== recruitTroop?.tier) {
      graph.nodes[key] = { ...n, searchText, recruitTroop }
      changed = true
    }
  }
  return changed
}

export const atlasQueryWords = (text: string): string[] =>
  text.normalize('NFKC').trim().split(/[\s+]+/u).map(fold).filter(Boolean)

export function matchesAtlasQuery(text: string, words: string[]): boolean {
  const name = fold(text)
  return words.every((word) => Number.isFinite(score(name, word)))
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

/** 只在图数据变化时按区域与玩法组合归组。输入时匹配名称与玩法，不重复归一化全图节点。 */
export function indexAtlasMaps({ nodes, mapNames, keywordMaps, lang }: MapIndex) {
  const grouped = new Map<string, { names: string[]; title: string; mechLabel: string; nodes: AtlasNodeRecord[] }>()
  const marked = new Set(keywordMaps.map((m) => m.nodeKey))
  for (const n of nodes) {
    if (marked.has(n.key) || n.kind === 'recruit' || n.kind === 'castle' || n.kind === 'hideout') continue
    const mechKey = n.mechanics?.length ? n.mechanics.join(',') : ''
    const groupKey = mechKey ? `${n.areaId}\0${mechKey}` : n.areaId
    let group = grouped.get(groupKey)
    if (!group) {
      const names = mapNames?.[n.areaId]
      const title = names?.[lang] || n.name
      const mechLabel = formatAtlasMechanics(n.mechanics, lang)
      const mechTerms = atlasMechanicSearchTerms(n.mechanics)
      group = {
        names: [...(names ? Object.values(names) : [title]), ...mechTerms, n.searchText || title],
        title,
        mechLabel,
        nodes: []
      }
      grouped.set(groupKey, group)
    }
    group.nodes.push(n)
  }
  const search = indexRows([...grouped.values()], (item) => item.names)
  const states = lang === 'cn' ? ['已完成', '失败'] : lang === 'tw' ? ['已完成', '失敗'] : ['Completed', 'Failed']
  const stateRank = (n: AtlasNodeRecord): number => (n.completed || n.failed ? 2 : n.accessible ? 0 : 1)
  return (words: string[]): AtlasSearchMatch[] => {
    const rows: AtlasSearchMatch[] = []
    for (const group of search(words)) {
      const ordered = group.nodes.length > 1
        ? [...group.nodes].sort((a, b) => stateRank(a) - stateRank(b))
        : group.nodes
      for (const n of ordered) {
        const state = n.completed ? states[0] : n.failed ? states[1] : ''
        rows.push({
          nodeKey: n.key, gridX: n.gridX, gridY: n.gridY, worldX: n.worldX, worldY: n.worldY,
          screenX: null, screenY: null, loaded: n.loaded, pinVisible: n.pinVisible, accessible: n.accessible,
          clusterId: '', clusterLabel: '', matchKind: 'map', title: group.title,
          subtitle: [group.mechLabel, state].filter(Boolean).join(' · '),
          beamTier: 'map', divineValue: null, steps: null
        })
      }
    }
    return rows
  }
}

export function indexAtlasTargets(hideouts: AtlasSearchMatch[], recruits: AtlasSearchMatch[],
  other: AtlasSearchMatch[], castles: CastleMark[]) {
  const names = (m: AtlasSearchMatch): string[] => [m.title, ...m.searchNames ?? [], m.searchText || m.title]
  const hides = indexRows(hideouts, names)
  const troops = indexRows(recruits, names)
  const maps = indexRows(other, names)
  const forts = indexRows(castles, ({ index }) => ['城堡#' + index, 'Castle #' + index, '#' + index, String(index)])
  return (text: string, searchMaps: ReturnType<typeof indexAtlasMaps>) => {
    const words = atlasQueryWords(text)
    if (!words.length) return null
    return { hideout: hides(words), castles: forts(words), recruit: troops(words), other: maps(words).concat(searchMaps(words)) }
  }
}
