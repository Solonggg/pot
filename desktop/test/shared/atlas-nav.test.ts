/**
 * 异界导航纯领域算法单测：
 *   - 连通分量独立区块聚类 + 凸包；
 *   - 多源 BFS 路径规划（验证招募据点作为死胡同不可借道）；
 *   - 藏身处奖励估值分档（T0 白名单 / 倍率解析 / 实时神圣石价格 / 自定义关注与屏蔽）；
 *   - 流式视口图缓存增量合并与切换角色（>5% 失配）自动重置。
 * author: wangjie
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import initSqlJs from 'sql.js'
import { loadAtlasNavCatalog, loadGameData } from '@shared/gamedb/load'
import {
  baseTroopId,
  buildAtlasMatches,
  buildDemoAtlasGraph,
  classifyNodeKind,
  computeAtlasClusters,
  computeBfsTree,
  DEFAULT_ATLAS_NAV_CONFIG,
  emptyAtlasGraph,
  evaluateHideoutReward,
  formatGridCoord,
  gridKey,
  gridToWorld,
  indexAtlasCatalog,
  mergeAtlasGraph,
  normalizeAtlasNavConfig,
  reconstructBfsRoute,
  resolveAtlasOrigin,
  worldToGrid,
  type AtlasNavCatalog,
  type AtlasNodeRecord
} from '@shared/atlas-nav'

const DB_PATH = resolve(__dirname, '../../../shared/data/game.db')
let catalog: AtlasNavCatalog

beforeAll(async () => {
  const SQL = await initSqlJs()
  const db = new SQL.Database(readFileSync(DB_PATH))
  try {
    const gd = loadGameData(db)
    expect(gd.atlasNav).toBeDefined()
    catalog = gd.atlasNav!
  } finally {
    db.close()
  }
})

describe('atlas-nav 领域算法', () => {
  it('旧版 v8 库没有兵种详情列时保留导航目录', async () => {
    const SQL = await initSqlJs()
    const db = new SQL.Database(readFileSync(DB_PATH))
    try {
      db.exec('ALTER TABLE conquerors_troop DROP COLUMN detail_json')
      const old = loadAtlasNavCatalog(db)
      expect(old.troops).toHaveLength(catalog.troops.length)
      expect(old.troops[0].detail).toBeUndefined()
      expect(old.recruits).toEqual(catalog.recruits)
      expect(old.hideoutRewards).toEqual(catalog.hideoutRewards)
    } finally {
      db.close()
    }
  })

  it('每个基础兵种对应一个头像，同名品级合并，独立的 Elite 兵种保留', () => {
    const groups = new Map<string, string>()
    for (const tr of catalog.troops) {
      const base = baseTroopId(tr.id, tr.tier)
      expect(baseTroopId(tr.id)).toBe(base)
      expect(tr.detail?.portrait).toMatch(/^hover-art\/troop-.*\.webp$/)
      expect(tr.detail?.text.en.name).toBe(tr.name.en)
      expect(tr.detail?.text.tw.name).toBe(tr.name.tw)
      for (const text of Object.values(tr.detail!.text)) {
        expect(text.traits.every((line) => !line.includes('\n\n'))).toBe(true)
      }
      if (groups.has(base)) expect(groups.get(base)).toBe(tr.detail?.portrait)
      groups.set(base, tr.detail!.portrait)
    }
    expect(groups.size).toBe(77)
    expect(new Set(groups.values()).size).toBe(groups.size)
    for (const base of ['Maraketh/MutewindWomanSpear', 'Maraketh/SerpentClan']) {
      expect(groups.has(base)).toBe(true)
      expect(groups.has(base + 'Elite')).toBe(true)
    }
  })

  it('兼容龙蜥旧 ID，收藏与光柱合并去重并覆盖完整三档招募记录', () => {
    const id = 'Vampire/ChimeraElite'
    const cfg = normalizeAtlasNavConfig({
      beamTroops: ['Vampire/Chimera', id + 'Veteran', id + 'Elite'],
      starredTroops: [id, 'Vampire/Chimera', 'Maraketh/SerpentClanElite']
    })
    expect(cfg.beamTroops).toEqual(cfg.starredTroops)
    expect(cfg.starredTroops).toEqual([id, 'Maraketh/SerpentClanElite'])
    expect(cfg.staticFallback).toMatchObject({ hideoutBeam: true, selectedRecruitBeam: true, highlightRewards: true, highlightTroops: true })
    expect(normalizeAtlasNavConfig(cfg)).toEqual(cfg)
  })

  it('正确加载 PoE2 1.0 真实兵种、招募与藏身处奖励词典', () => {
    expect(catalog.troops.length).toBeGreaterThanOrEqual(130)
    expect(catalog.recruits.length).toBeGreaterThanOrEqual(100)
    expect(catalog.hideoutRewards.length).toBeGreaterThanOrEqual(1200)
    const poleaxe = catalog.troops.find((t) => t.id === 'Vampire/ExecratusSpear')
    expect(poleaxe?.name.cn).toBe('咒逐者长斧手')
    expect(poleaxe?.name.en).toBe('Execratus Poleaxe')
    const mb = catalog.hideoutRewards.find((r) => r.id === 'Mageblood')
    expect(mb?.defaultTier).toBe('t0')
  })

  it('并查集将 5 个独立孤岛准确聚类并生成凸包轮廓', () => {
    const demo = buildDemoAtlasGraph(catalog)
    const { clusters, clusterByNode } = computeAtlasClusters(demo.nodes, demo.edges, 'cn')
    expect(clusters.length).toBe(5)
    expect(clusterByNode.size).toBe(demo.nodes.length)
    for (const cl of clusters) {
      expect(cl.hull.length).toBeGreaterThanOrEqual(3)
      expect(cl.label.length).toBeGreaterThan(0)
    }
  })

  it('多源 BFS 将招募据点视为死胡同，禁止借道穿透', () => {
    const mk = (x: number, y: number, areaId: string, accessible = false): AtlasNodeRecord => ({
      key: gridKey(x, y),
      gridX: x,
      gridY: y,
      worldX: x * 80,
      worldY: y * 80,
      loaded: true,
      areaId,
      name: areaId,
      biome: 0,
      accessible,
      completed: false,
      failed: false,
      kind: classifyNodeKind(areaId),
      lastSeenAt: 0
    })
    // 起点(0,0) → 招募据点(1,0) → 目标藏身处(2,0)（只有借道招募据点才能到达，应判定不可达）
    const nodes = [
      mk(0, 0, 'MapRiverside', true),
      mk(1, 0, 'Conquerors_Endgame_Recruit', false),
      mk(2, 0, 'PlayerAtlasHideout', false)
    ]
    const edges: [string, string][] = [
      ['0,0', '1,0'],
      ['1,0', '2,0']
    ]
    const tree = computeBfsTree(nodes, edges)
    expect(reconstructBfsRoute(tree, '1,0')).toEqual(['0,0', '1,0'])
    expect(reconstructBfsRoute(tree, '2,0')).toEqual([])
  })

  it('藏身处奖励按 T0 白名单、倍率神圣石、实时价格阈值与静音规则准确分档', () => {
    const idx = indexAtlasCatalog(catalog)
    const prices = { mageblood: 190, ingenuity: 12, 'ordinary ring': 0.5 }
    const cfg = { ...DEFAULT_ATLAS_NAV_CONFIG, hideoutT1MinDivines: 3 }

    const mb = evaluateHideoutReward(idx.rewardById.get('Mageblood') ?? null, 'Mageblood', prices, cfg)
    expect(mb).toEqual({ tier: 't0', divines: 190 })

    const div5 = evaluateHideoutReward(idx.rewardById.get('CurrencyModValuesx5') ?? null, '5x Divine Orb', prices, cfg)
    expect(div5).toEqual({ tier: 't1', divines: 5 })

    const div1 = evaluateHideoutReward(idx.rewardById.get('CurrencyModValuesx1') ?? null, '1x Divine Orb', prices, cfg)
    expect(div1).toEqual({ tier: 'normal', divines: 1 })

    const muted = evaluateHideoutReward(idx.rewardById.get('Mageblood') ?? null, 'Mageblood', prices, {
      ...cfg,
      hideoutMuteIds: ['Mageblood']
    })
    expect(muted.tier).toBe('normal')
  })

  it('自动收录普通及高价值目标，过滤空据点，关键词独立匹配', () => {
    const demo = buildDemoAtlasGraph(catalog)
    // 把其中一个招募据点余量置为 0 验证过滤
    const zeroTarget = demo.nodes.find((n) => n.kind === 'recruit' && n.gridX === -44)
    if (zeroTarget) zeroTarget.recruitUnits = 0

    const idx = indexAtlasCatalog(catalog)
    const { clusters, clusterByNode } = computeAtlasClusters(demo.nodes, demo.edges, 'cn')
    const bfsTree = computeBfsTree(demo.nodes, demo.edges)
    const prices = { mageblood: 185, headhunter: 78, 'mirror of kalandra': 920 }

    const area = demo.nodes.find((n) => !n.completed && !n.failed && n.kind === 'normal')!
    const otherNormal = demo.nodes.find((n) => !n.completed && !n.failed && n.kind === 'normal' && n.key !== area.key)!
    const nodesWithMech = demo.nodes.map((n) => (n.key === otherNormal.key ? { ...n, mechanics: ['DeliriumGigaMirror'] } : n))
    const res = buildAtlasMatches({
      nodes: nodesWithMech, clusters, clusterByNode, bfsTree, catalogIndex: idx, prices,
      config: DEFAULT_ATLAS_NAV_CONFIG,
      mapFilters: new Map([[area.areaId, { name: { cn: '静谧陵墓', tw: '靜謐陵墓', en: 'Crypt' }, label: '乌特雷boss战' }]]),
      mechanicFilters: new Map([['DeliriumGigaMirror', { name: { cn: '宏伟之镜', tw: '宏偉之鏡', en: 'Grand Mirror' }, label: '大镜' }]]),
      lang: 'cn'
    })
    expect(res.keywordMaps.map((m) => m.nodeKey)).toContain(area.key)
    expect(res.keywordMaps.map((m) => m.nodeKey)).toContain(otherNormal.key)
    const mapHit = res.keywordMaps.find((m) => m.nodeKey === area.key)!
    expect(mapHit).toMatchObject({ title: '乌特雷boss战', searchNames: ['静谧陵墓', '靜謐陵墓', 'Crypt'] })
    expect(mapHit.subtitle).toContain('静谧陵墓')
    const mechHit = res.keywordMaps.find((m) => m.nodeKey === otherNormal.key)!
    expect(mechHit).toMatchObject({ title: '大镜', customLabel: '大镜' })
    expect(mechHit.subtitle).toContain('宏伟之镜')
    expect(mechHit.searchNames).toContain('宏伟之境')
    expect(res.hideouts.length).toBeGreaterThanOrEqual(res.highValueHideouts.length)
    expect(res.highValueHideouts.length).toBeGreaterThan(0)
    expect(res.recruits.length).toBeGreaterThan(res.starredRecruits.length)
    expect(res.recruits.some((m) => m.recruitUnits === 0)).toBe(false)
    expect(new Set(res.recruits.map((m) => m.nodeKey)).size).toBe(res.recruits.length)
  })

  it('流式图缓存合并永久记忆历史视野外节点、增量更新状态，且仅在 >=40% 大面积失配时判定切换角色重置', () => {
    const mk = (x: number, y: number, areaId: string): AtlasNodeRecord => ({
      key: gridKey(x, y),
      gridX: x,
      gridY: y,
      worldX: x * 80,
      worldY: y * 80,
      loaded: true,
      areaId,
      name: areaId,
      biome: 0,
      accessible: true,
      completed: false,
      failed: false,
      kind: classifyNodeKind(areaId),
      lastSeenAt: 100
    })

    const batch1 = Array.from({ length: 60 }, (_, i) => mk(i, 0, `MapA_${i}`))
    const m1 = mergeAtlasGraph(emptyAtlasGraph(), batch1, [['0,0', '1,0']], 1000)
    expect(m1.reset).toBe(false)
    expect(Object.keys(m1.graph.nodes).length).toBe(60)

    // 视野挪到远方新区块：旧节点保留记忆但 loaded=false
    const batch2 = [mk(99, 99, 'MapFar')]
    const m2 = mergeAtlasGraph(m1.graph, batch2, [], 2000)
    expect(m2.reset).toBe(false)
    expect(Object.keys(m2.graph.nodes).length).toBe(61)
    expect(m2.graph.nodes['0,0'].loaded).toBe(false)
    expect(m2.graph.nodes['99,99'].loaded).toBe(true)

    // 局部战局更新（60 节点中 5 个变化 = 8.3% < 40%）：增量更新，绝不清空已记忆的远方节点
    const minorUpdate = batch1.map((n, i) => (i < 5 ? mk(n.gridX, n.gridY, `MapUpdated_${i}`) : n))
    const m2b = mergeAtlasGraph(m2.graph, minorUpdate, [], 2500)
    expect(m2b.reset).toBe(false)
    expect(m2b.changed).toBe(true)
    expect(m2b.graph.nodes['0,0'].areaId).toBe('MapUpdated_0')
    expect(m2b.graph.nodes['99,99']).toBeDefined()

    // 真正切换角色/联盟（60 重叠节点中 30 个不同 = 50% >= 40%）：重置旧图
    const swapped = batch1.map((n, i) => (i < 30 ? mk(n.gridX, n.gridY, `MapOther_${i}`) : n))
    const m3 = mergeAtlasGraph(m2b.graph, swapped, [], 3000)
    expect(m3.reset).toBe(true)
    expect(Object.keys(m3.graph.nodes).length).toBe(60)
    expect(m3.graph.nodes['99,99']).toBeUndefined()
  })

  it('显示原生二维网格，庇护所只保留实际位置，投影往返无误差', () => {
    const mk = (gx: number, gy: number, areaId: string, name: string): AtlasNodeRecord => {
      const w = gridToWorld(gx, gy)
      return {
        key: gridKey(gx, gy),
        gridX: gx,
        gridY: gy,
        worldX: w.x,
        worldY: w.y,
        loaded: true,
        areaId,
        name,
        biome: 0,
        accessible: true,
        completed: true,
        failed: false,
        kind: classifyNodeKind(areaId),
        lastSeenAt: 0
      }
    }
    const nodes = [
      mk(1, 0, 'MapRiverhold', '河流堡'),
      mk(8, 7, 'G_Endgame_Town', '高地神塔庇護所'),
      mk(-15, 302, 'Conquerors_Endgame_Recruit', '招募前哨')
    ]
    const origin = resolveAtlasOrigin(nodes, 'tw')
    expect(origin.gridX).toBe(8)
    expect(origin.gridY).toBe(7)
    expect(origin.nodeKey).toBe('8,7')
    expect(formatGridCoord(8, 7)).toBe('(8, 7)')
    expect(formatGridCoord(1, 0)).toBe('(1, 0)')
    expect(formatGridCoord(-116, 121)).toBe('(-116, 121)')
    expect(formatGridCoord(51, 265)).toBe('(51, 265)')

    for (const [gx, gy] of [
      [0, 0],
      [8, 7],
      [-15, 302],
      [68, -42],
      [-232, 149]
    ]) {
      const w = gridToWorld(gx, gy)
      expect(worldToGrid(w.x, w.y)).toEqual({ gx, gy })
    }
  })
})
