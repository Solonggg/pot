import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { AtlasCacheWriter, loadAtlasGraphCache } from '@main/atlas-nav/cache'
import { atlasQueryWords, indexAtlasRecords, indexAtlasTargets, indexAtlasMaps, matchesAtlasQuery } from '@shared/atlas-nav-search'
import { buildAtlasMatches, DEFAULT_ATLAS_NAV_CONFIG, indexAtlasCatalog, emptyAtlasGraph, gridToWorld, mergeAtlasGraph, type AtlasNodeRecord } from '@shared/atlas-nav'

const { locked } = vi.hoisted(() => ({ locked: { value: false } }))
vi.mock('fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    renameSync(from: string, to: string) {
      if (locked.value && to.endsWith('atlas-graph-cache.json')) {
        throw Object.assign(new Error('file open'), { code: 'EPERM' })
      }
      fs.renameSync(from, to)
    }
  }
})

const folders: string[] = []
function cacheDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pot-atlas-cache-'))
  folders.push(dir)
  return dir
}
afterEach(() => {
  locked.value = false
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const node = (x: number): AtlasNodeRecord => ({
  key: x + ',7', gridX: x, gridY: 7, worldX: 0, worldY: 0, loaded: true, pinVisible: true,
  areaId: 'MapCrypt', name: '静谧陵墓', kind: 'normal', biome: 0, accessible: false,
  completed: x === 3, failed: x === 4, lastSeenAt: 0
})

describe('异界缓存', () => {
  it('分批写入节点与连线，重新打开后保留状态和原始坐标，离线节点不再标为已加载', async () => {
    const dir = cacheDir()
    const nodes = Array.from({ length: 1401 }, (_, i) => node(i - 700))
    const edges = nodes.slice(1).map((n, i): [string, string] => [nodes[i].key, n.key])
    const { graph } = mergeAtlasGraph(emptyAtlasGraph(), nodes, edges, 1234)
    await new AtlasCacheWriter().save(dir, graph)
    const raw = JSON.parse(readFileSync(join(dir, 'atlas-graph-cache.json'), 'utf8'))
    expect(raw.nodes['-116,7']).toMatchObject({ gridX: -116, gridY: 7 })
    for (const prop of ['worldX', 'worldY', 'worldZ', 'loaded', 'pinVisible', 'screenX', 'screenY']) {
      expect(raw.nodes['-116,7']).not.toHaveProperty(prop)
    }
    const loaded = loadAtlasGraphCache(dir)
    expect(loaded.edges).toEqual(graph.edges)
    expect(Object.keys(loaded.nodes)).toHaveLength(nodes.length)
    expect(loaded.nodes['3,7']).toMatchObject({ completed: true, loaded: false, lastSeenAt: 1234 })
    expect(loaded.nodes['4,7'].failed).toBe(true)
    expect(loaded.nodes['-116,7'].worldX).toBe(gridToWorld(-116, 7).x)
  })

  it('补齐旧缓存兵种，组合检索前哨与简繁英兵名，品级过滤不抹掉其他记录', async () => {
    const dir = cacheDir()
    const post = { ...node(6), areaId: 'Conquerors_Endgame_Recruit', name: '招募前哨', kind: 'recruit' as const, recruitRow: 93 }
    const name = { cn: '狡猾活尸', tw: '狡猾活屍', en: 'Skulking Ghoul' }
    const basic = { rowIdx: 0, id: 'Vampire/Ghoul', name, faction: name, factionId: 'Vampire', tier: 'basic' as const,
      power: 1, tags: [], searchKey: '' }
    const catalogIndex = indexAtlasCatalog({
      troops: [basic, { ...basic, id: basic.id + 'Elite', tier: 'elite', rowIdx: 1 }],
      recruits: [{ rowIdx: 93, troopRow: 1, cost: 25 }, { rowIdx: 15, troopRow: 0, cost: 25 }],
      hideoutRewards: []
    })
    const old = mergeAtlasGraph(emptyAtlasGraph(), [post, { ...post, gridX: 7, key: '7,7', recruitRow: 15 }], [])
    expect(indexAtlasRecords(old.graph, catalogIndex, new Map())).toBe(true)
    expect(indexAtlasRecords(old.graph, catalogIndex, new Map())).toBe(false)
    await new AtlasCacheWriter().save(dir, old.graph)
    const next = loadAtlasGraphCache(dir)
    const cached = next.nodes['6,7']
    expect(cached.recruitTroop).toEqual({ name, id: basic.id + 'Elite', tier: 'elite' })
    expect(matchesAtlasQuery(cached.searchText!, atlasQueryWords('招募前哨＋狡活 菁英'))).toBe(true)
    const nodes = Object.values(next.nodes)
    const matches = buildAtlasMatches({
      nodes, clusters: [], clusterByNode: new Map(), bfsTree: new Map(), catalogIndex, prices: {}, lang: 'tw',
      config: { ...DEFAULT_ATLAS_NAV_CONFIG, starredTroops: [basic.id], recruitMinTier: 'elite' }
    })
    expect(matches.starredRecruits).toHaveLength(1)
    expect(matches.recruits).toHaveLength(1)
    const search = indexAtlasTargets([], matches.recruits, [], [])
    const maps = indexAtlasMaps({ nodes, keywordMaps: [], lang: 'tw' })
    for (const query of ['招募前哨+狡活', 'Ghoul 精英', '招募活屍']) {
      expect(search(query, maps)?.recruit.map((x) => x.nodeKey)).toEqual(['6,7'])
    }
    const fresh = mergeAtlasGraph(next, [{ ...post, recruitRow: 15 }], [])
    expect(indexAtlasRecords(fresh.graph, catalogIndex, new Map(), [post])).toBe(true)
    expect(fresh.graph.nodes['6,7'].recruitTroop?.tier).toBe('basic')
    expect(fresh.graph.nodes['6,7'].searchText).not.toContain('菁英')
  })

  it('补录地图的三语名和别名，过滤掉已移除的旧补丁标题', () => {
    const old = { ...node(8), name: '<rgb(1,2,3)>{★旧规则 · 静谧陵墓}' }
    const { graph } = mergeAtlasGraph(emptyAtlasGraph(), [old], [])
    const idx = indexAtlasCatalog({ troops: [], recruits: [], hideoutRewards: [] })
    const map = { areaId: old.areaId, name: { cn: '静谧陵墓', tw: '靜謐陵墓', en: 'Crypt' }, alias: '国服名', sort: 1 }
    indexAtlasRecords(graph, idx, new Map([[map.areaId, map]]))
    const text = graph.nodes[old.key].searchText!
    expect(matchesAtlasQuery(text, atlasQueryWords('国服名+Crypt 静陵'))).toBe(true)
    expect(text).not.toContain('旧规则')
  })

  it('转阵营后新增的未关注前哨自动入库可搜索，原阵营的坐标和首次收录时间保留', async () => {
    const dir = cacheDir()
    const name = { cn: '卫士', tw: '衛士', en: 'Guard' }
    const idx = indexAtlasCatalog({
      troops: [{ rowIdx: 4, id: 'Karui/Guard', name, faction: name, factionId: 'Karui',
        tier: 'basic', power: 1, tags: [], searchKey: '' }],
      recruits: [{ rowIdx: 11, troopRow: 4, cost: 15 }], hideoutRewards: []
    })
    const post = { ...node(-116), areaId: 'Conquerors_Endgame_Recruit', kind: 'recruit' as const, recruitRow: 11, name: '招募前哨' }
    const previous = mergeAtlasGraph(emptyAtlasGraph(), [post], [], 100)
    indexAtlasRecords(previous.graph, idx, new Map())
    const arrival = { ...post, gridX: -262, key: '-262,7', pinVisible: false }
    const next = mergeAtlasGraph(previous.graph, [arrival], [], 200)
    expect(next.changed).toBe(true)
    expect(indexAtlasRecords(next.graph, idx, new Map(), [arrival])).toBe(true)
    const same = mergeAtlasGraph(next.graph, [arrival], [], 300)
    expect(same.changed).toBe(false)
    await new AtlasCacheWriter().save(dir, same.graph)
    const stored = loadAtlasGraphCache(dir)
    expect(stored.nodes[post.key].recruitAddedAt).toBe(100)
    expect(stored.nodes[arrival.key]).toMatchObject({ recruitAddedAt: 200, recruitTroop: { id: 'Karui/Guard' } })
    const nodes = Object.values(stored.nodes)
    const matches = buildAtlasMatches({
      nodes, clusters: [], clusterByNode: new Map(), bfsTree: new Map(), catalogIndex: idx, prices: {}, lang: 'tw',
      config: { ...DEFAULT_ATLAS_NAV_CONFIG, starredTroops: [] }
    })
    expect(matches.starredRecruits).toHaveLength(0)
    const results = indexAtlasTargets([], matches.recruits, [], [])('招募前哨+卫士', indexAtlasMaps({ nodes, keywordMaps: [], lang: 'tw' }))
    expect(results?.recruit.map((m) => m.nodeKey).sort()).toEqual([post.key, arrival.key])
  })

  it('主文件被占用时保留最新快照供查询和重启，解锁后只重试替换', async () => {
    const dir = cacheDir()
    const writer = new AtlasCacheWriter()
    writer.replace(dir, emptyAtlasGraph())
    locked.value = true
    await writer.save(dir, mergeAtlasGraph(emptyAtlasGraph(), [node(3)], []).graph)
    expect(loadAtlasGraphCache(dir).nodes['3,7']?.completed).toBe(true)
    writer.replace(dir, mergeAtlasGraph(emptyAtlasGraph(), [node(4)], []).graph)
    const next = new AtlasCacheWriter()
    expect(next.load(dir).nodes['4,7']?.failed).toBe(true)
    expect(readdirSync(dir)).toContain('atlas-graph-cache.pending.json')
    locked.value = false
    next.retryPublish(dir)
    expect(readdirSync(dir)).toEqual(['atlas-graph-cache.json'])
    expect(Object.keys(loadAtlasGraphCache(dir).nodes)).toEqual(['4,7'])
  })

  it('清空或退出时旧的异步写入不会覆盖新快照', async () => {
    const dir = cacheDir()
    const writer = new AtlasCacheWriter()
    const pending = writer.save(dir, mergeAtlasGraph(emptyAtlasGraph(), [node(3)], []).graph)
    writer.replace(dir, emptyAtlasGraph())
    await pending
    expect(loadAtlasGraphCache(dir).nodes).toEqual({})
    expect(readdirSync(dir)).toEqual(['atlas-graph-cache.json'])
  })

  it('招募行变更时不复用旧兵种和余量', () => {
    const post = { ...node(5), kind: 'recruit' as const, recruitRow: 93 }
    const old = mergeAtlasGraph(emptyAtlasGraph(), [{ ...post, recruitTroopId: 'A/B', recruitUnits: 3 }], [])
    const fresh = mergeAtlasGraph(old.graph, [{ ...post, recruitRow: 95 }], [])
    expect(fresh.graph.nodes[post.key]).toMatchObject({ recruitTroopId: null, recruitUnits: null, recruitRow: 95 })
  })

  it('持久化异界玩法（宏伟之镜、谵妄迷雾等），同名地图按玩法区分检索并随变动重建索引', async () => {
    const dir = cacheDir()
    const idx = indexAtlasCatalog({ troops: [], recruits: [], hideoutRewards: [] })
    const plain = { ...node(10), areaId: 'MapAridPlains', name: '旱原' }
    const mirror = { ...node(-37), areaId: 'MapAridPlains', name: '旱原', mechanics: ['DeliriumGigaMirror'] }
    const doneMirror = { ...node(-16), areaId: 'MapBastille', name: '堡壘', completed: true, mechanics: ['DeliriumGigaMirror', 'Delirium'] }
    const fog = { ...node(-22), areaId: 'MapRazedFields', name: '殘破原野', accessible: true, mechanics: ['DeliriumFog', 'PowerfulMapBoss'] }

    const first = mergeAtlasGraph(emptyAtlasGraph(), [plain, mirror, doneMirror, fog], [], 500)
    expect(indexAtlasRecords(first.graph, idx, new Map())).toBe(true)
    await new AtlasCacheWriter().save(dir, first.graph)

    const raw = JSON.parse(readFileSync(join(dir, 'atlas-graph-cache.json'), 'utf8'))
    expect(raw.nodes['-37,7'].mechanics).toEqual(['DeliriumGigaMirror'])
    expect(raw.nodes['10,7']).not.toHaveProperty('mechanics')

    const loaded = loadAtlasGraphCache(dir)
    const nodes = Object.values(loaded.nodes)
    const search = indexAtlasTargets([], [], [], [])
    const maps = indexAtlasMaps({ nodes, keywordMaps: [], lang: 'cn' })
    for (const q of ['宏伟之镜', '宏伟之境', '宏偉之鏡', '大镜子', 'Grand Mirror']) {
      const hits = search(q, maps)!.other
      expect(hits.map((m) => m.nodeKey)).toEqual(['-37,7', '-16,7'])
      expect(hits[0].subtitle).toBe('宏伟之镜')
      expect(hits[1].subtitle).toContain('已完成')
    }
    expect(search('旱原 宏伟之镜', maps)!.other.map((m) => m.nodeKey)).toEqual(['-37,7'])
    expect(search('谵妄迷雾', maps)!.other[0].nodeKey).toBe('-22,7')
    expect(search('强力地图首领', maps)!.other.map((m) => m.nodeKey)).toEqual(['-22,7'])

    // 玩法更新（普通图获得能量地脉）触发变更并重建搜索索引
    const updated = mergeAtlasGraph(loaded, [{ ...plain, mechanics: ['TabletDoubleEffect'] }], [], 600)
    expect(updated.changed).toBe(true)
    expect(updated.graph.nodes['10,7'].searchText).toBeUndefined()
    expect(indexAtlasRecords(updated.graph, idx, new Map(), [plain])).toBe(true)
    expect(matchesAtlasQuery(updated.graph.nodes['10,7'].searchText!, atlasQueryWords('能量地脉'))).toBe(true)
  })
})
