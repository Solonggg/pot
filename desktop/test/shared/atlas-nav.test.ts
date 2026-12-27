/**
 * 异界导航纯领域算法单测：
 *   - 连通分量独立区块聚类 + 凸包；
 *   - 多源 BFS 路径规划（验证招募据点作为死胡同不可借道）；
 *   - 藏身处奖励估值分档（T0 白名单 / 倍率解析 / 实时神圣石价格 / 自定义关注与屏蔽）；
 *   - 真实 game.db 三语兵种（咒逐者长斧手 / 詛咒黎明教團．戟兵 / Execratus Poleaxe）与藏身处统一搜索；
 *   - 流式视口图缓存增量合并与切换角色（>5% 失配）自动重置。
 * author: wangjie
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import initSqlJs from 'sql.js'
import { loadAtlasNavCatalog, loadGameData } from '@shared/gamedb/load'
import {
  ATLAS_BOOKMARK_LIMIT,
  baseTroopId,
  buildAtlasBookmarkLabel,
  buildAtlasMatches,
  buildDemoAtlasGraph,
  buildInGameSearchTags,
  classifyNodeKind,
  computeAtlasClusters,
  computeBfsTree,
  DEFAULT_ATLAS_NAV_CONFIG,
  emptyAtlasGraph,
  evaluateHideoutReward,
  formatOriginCoord,
  gridKey,
  gridToWorld,
  indexAtlasCatalog,
  mergeAtlasGraph,
  normalizeAtlasNavConfig,
  reconstructBfsRoute,
  resolveAtlasOrigin,
  resolveSearchTagLang,
  selectBatchBookmarkTargets,
  worldToGrid,
  type AtlasBookmarkEntry,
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

  it('兼容龙蜥旧 ID，收藏与光柱分别去重并覆盖完整三档招募记录', () => {
    const id = 'Vampire/ChimeraElite'
    const cfg = normalizeAtlasNavConfig({
      staticFallback: { ...DEFAULT_ATLAS_NAV_CONFIG.staticFallback, selectedRecruitBeam: false, searchBeam: true },
      beamTroops: ['Vampire/Chimera', id + 'Veteran', id + 'Elite'],
      starredTroops: [id, 'Vampire/Chimera', 'Maraketh/SerpentClanElite']
    })
    expect(cfg.beamTroops).toEqual([id])
    expect(cfg.starredTroops).toEqual([id, 'Maraketh/SerpentClanElite'])
    expect(normalizeAtlasNavConfig(cfg)).toEqual(cfg)
    const tags = buildInGameSearchTags(catalog, cfg, {}, 'cn')
    for (const row of [41, 96, 97]) expect(tags.recruitByRow[row]).toMatch(/^◆星/)
    expect(Object.values(tags.recruitByRow).filter((tag) => tag.includes('◆'))).toHaveLength(3)
    const direct = buildInGameSearchTags(catalog, {
      ...cfg, staticFallback: { ...cfg.staticFallback, selectedRecruitBeam: true }
    }, {}, 'cn')
    expect(Object.values(direct.recruitByRow).some((tag) => tag.includes('◆'))).toBe(false)
    expect(direct.recruitByRow[41]).toMatch(/^星/)
    const all = buildInGameSearchTags(catalog, {
      ...cfg, staticFallback: { ...cfg.staticFallback, recruitBeam: true }
    }, {}, 'cn')
    expect(Object.values(all.recruitByRow).some((tag) => tag.includes('◆'))).toBe(false)
  })

  it('关闭探针后不自动恢复浮窗，兼容已有的搜索光柱选择', () => {
    expect(normalizeAtlasNavConfig({ restoreHud: true }).restoreHud).toBe(false)
    expect(normalizeAtlasNavConfig({ probeEnabled: true, restoreHud: true }).restoreHud).toBe(true)
    expect(normalizeAtlasNavConfig(null).staticFallback.selectedRecruitBeam).toBe(true)
    expect(normalizeAtlasNavConfig({ beamTroops: ['Vampire/Ghoul'] }).staticFallback.selectedRecruitBeam).toBe(false)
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
      worldZ: 0,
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

  it('支持简中/繁中/英文搜索咒逐者长斧手、魔血及 >=3D 估值筛选，并过滤 0 余量据点', () => {
    const demo = buildDemoAtlasGraph(catalog)
    // 把其中一个招募据点余量置为 0 验证过滤
    const zeroTarget = demo.nodes.find((n) => n.kind === 'recruit' && n.gridX === -44)
    if (zeroTarget) zeroTarget.recruitUnits = 0

    const idx = indexAtlasCatalog(catalog)
    const { clusters, clusterByNode } = computeAtlasClusters(demo.nodes, demo.edges, 'cn')
    const bfsTree = computeBfsTree(demo.nodes, demo.edges)
    const prices = { mageblood: 185, headhunter: 78, 'mirror of kalandra': 920 }

    for (const q of ['咒逐者长斧手', '詛咒黎明教團．戟兵', 'Execratus Poleaxe']) {
      const res = buildAtlasMatches({
        nodes: demo.nodes,
        clusters,
        clusterByNode,
        bfsTree,
        catalogIndex: idx,
        prices,
        config: DEFAULT_ATLAS_NAV_CONFIG,
        query: q,
        mode: 'recruit',
        lang: 'cn'
      })
      expect(res.searchMatches.length).toBe(4) // 5 个长斧手据点里过滤掉 1 个 0 余量
      expect(res.searchMatches.every((m) => m.matchKind === 'recruit')).toBe(true)
      // 精英档排在最前面
      expect(res.searchMatches[0].troopTier).toBe('elite')
    }

    const divRes = buildAtlasMatches({
      nodes: demo.nodes,
      clusters,
      clusterByNode,
      bfsTree,
      catalogIndex: idx,
      prices,
      config: DEFAULT_ATLAS_NAV_CONFIG,
      query: '>=3d',
      mode: 'hideout',
      lang: 'cn'
    })
    expect(divRes.searchMatches.length).toBe(5) // Mirror + Mageblood + Headhunter + 5D + 3D
    expect(divRes.searchMatches[0].beamTier).toBe('t0')
  })

  it('流式图缓存合并永久记忆历史视野外节点、增量更新状态，且仅在 >=40% 大面积失配时判定切换角色重置', () => {
    const mk = (x: number, y: number, areaId: string): AtlasNodeRecord => ({
      key: gridKey(x, y),
      gridX: x,
      gridY: y,
      worldX: x * 80,
      worldY: y * 80,
      worldZ: 0,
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

  it('以高地神塔庇护所 G_Endgame_Town 作为 (0, 0) 原点，且世界坐标与整数网格互转无误差', () => {
    const mk = (gx: number, gy: number, areaId: string, name: string): AtlasNodeRecord => {
      const w = gridToWorld(gx, gy)
      return {
        key: gridKey(gx, gy),
        gridX: gx,
        gridY: gy,
        worldX: w.x,
        worldY: w.y,
        worldZ: 0,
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
    expect(formatOriginCoord(8, 7, origin)).toBe('(0, 0)')
    expect(formatOriginCoord(1, 0, origin)).toBe('(-7, -7)')
    expect(formatOriginCoord(-15, 302, origin)).toBe('(-23, 295)')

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

  it('为游戏内异界搜索框生成 ≤7 UTF-16 字符的零堆分配紧凑标签（繁/简/英全覆盖且精准区分收藏与高价值）', () => {
    expect(resolveSearchTagLang('traditional chinese', 'cn')).toBe('tw')
    expect(resolveSearchTagLang('simplified chinese', 'tw')).toBe('cn')
    expect(resolveSearchTagLang('english', 'cn')).toBe('en')

    const cfg = {
      ...DEFAULT_ATLAS_NAV_CONFIG,
      starredTroops: ['Vampire/ExecratusSpear'],
      hideoutWatchIds: ['CurrencyModValuesx1'],
      hideoutT1MinDivines: 3
    }
    const prices = { mageblood: 185, headhunter: 78 }

    // 繁中客户端
    const tw = buildInGameSearchTags(catalog, cfg, prices, 'tw')
    const allTw = [
      ...Object.values(tw.recruitByRow),
      ...Object.values(tw.recruitByTroopId),
      ...Object.values(tw.rewardById)
    ]
    expect(allTw.length).toBeGreaterThan(1400)
    for (const tag of allTw) {
      expect(tag.length).toBeGreaterThanOrEqual(1)
      expect(tag.length).toBeLessThanOrEqual(7)
    }
    // 收藏兵种 詛咒黎明教團．戟兵：带「星」「招」且可搜「詛咒」「戟兵」
    const twSpear = tw.recruitByTroopId['Vampire/ExecratusSpear']
    expect(twSpear).toBe('星詛咒黎戟兵招')
    expect(twSpear).toContain('星')
    expect(twSpear).toContain('詛咒')
    expect(twSpear).toContain('戟兵')
    expect(twSpear).toContain('招')
    // 非收藏兵种不带「星」
    const twArcher = tw.recruitByTroopId['Vampire/StigmataArcher']
    expect(twArcher).toBe('血縛弓箭手招')
    expect(twArcher).not.toContain('星')
    // 高价值藏身处带「星」「藏」且保留完整物品名
    expect(tw.rewardById['CurrencyModValuesx3']).toBe('星神聖石藏')
    expect(tw.rewardById['CurrencyModValuesx1']).toBe('星神聖石藏')
    expect(tw.rewardById['Mageblood']).toBe('星魔血藏')
    expect(tw.rewardById['Headhunter']).toBe('星獵首猎首藏')
    expect(tw.rewardById['CurrencyDuplicatex1']).toBe('星卡蘭德魔鏡藏')
    // 普通低价藏身处绝不带「星」
    expect(tw.rewardById['Abyssus']).not.toContain('星')
    expect(tw.rewardById['Abyssus']).toContain('藏')

    // 简中客户端
    const cn = buildInGameSearchTags(catalog, cfg, prices, 'cn')
    expect(cn.recruitByTroopId['Vampire/ExecratusSpear']).toBe('星咒逐长斧手招')
    expect(cn.rewardById['CurrencyModValuesx3']).toBe('星神圣石藏')

    // 英文客户端
    const en = buildInGameSearchTags(catalog, cfg, prices, 'en')
    expect(en.recruitByTroopId['Vampire/ExecratusSpear']).toMatch(/^#[A-Za-z0-9]{1,6}$/)
    expect(en.rewardById['Mageblood']).toBe('#Magebl')
    expect(en.rewardById['Abyssus']).toBe('Abyssus')
  })

  it.each(['cn', 'tw', 'en'] as const)('兵种搜索光柱只标记所选兵种的全品级，关注与光柱独立 (%s)', (lang) => {
    const spear = 'Vampire/ExecratusSpear'
    const trawler = 'Karui/KaruiTrawler'
    const cfg = normalizeAtlasNavConfig({
      staticFallback: { ...DEFAULT_ATLAS_NAV_CONFIG.staticFallback, selectedRecruitBeam: false, searchBeam: true },
      beamTroops: [spear, spear + 'Veteran', spear + 'Elite', ''],
      starredTroops: [spear]
    })
    expect(cfg.beamTroops).toEqual([spear])
    const before = buildInGameSearchTags(catalog, cfg, {}, lang)
    const after = buildInGameSearchTags(catalog, { ...cfg, beamTroops: [trawler] }, {}, lang)
    const star = lang === 'en' ? '#' : '星'
    for (const row of [43, 100, 101]) {
      expect(before.recruitByRow[row].startsWith('◆' + star)).toBe(true)
      expect(after.recruitByRow[row].startsWith(star)).toBe(true)
    }
    expect(before.recruitByRow[31]).not.toContain('◆')
    expect(after.recruitByRow[31]).toEqual(after.recruitByTroopId[trawler])
    expect(after.recruitByRow[31].startsWith('◆')).toBe(true)
    expect(after.recruitByRow[31]).not.toContain(star)
    expect(Object.values(after.recruitByTroopId).every((t) => t.length <= 7)).toBe(true)
    expect(after.rewardById).toEqual(before.rewardById)
    for (const patch of [{ beamTroops: [] }, { staticFallback: DEFAULT_ATLAS_NAV_CONFIG.staticFallback }]) {
      const off = buildInGameSearchTags(catalog, { ...cfg, ...patch }, {}, lang)
      expect(Object.values(off.recruitByRow).some((t) => t.includes('◆'))).toBe(false)
    }
  })

  it('批量自动加书签正确生成短标签、跳过已有书签与起点、并严格遵守 16 书签上限', () => {
    const demo = buildDemoAtlasGraph(catalog)
    const idx = indexAtlasCatalog(catalog)
    const { clusters, clusterByNode } = computeAtlasClusters(demo.nodes, demo.edges, 'cn')
    const prices = { mageblood: 185, headhunter: 78, 'mirror of kalandra': 920 }
    const { highValueHideouts, starredRecruits, searchMatches } = buildAtlasMatches({
      nodes: demo.nodes,
      clusters,
      clusterByNode,
      bfsTree: new Map(),
      catalogIndex: idx,
      prices,
      config: DEFAULT_ATLAS_NAV_CONFIG,
      query: '',
      mode: 'all',
      lang: 'cn'
    })
    const origin = resolveAtlasOrigin(demo.nodes, 'cn')

    // 空搜索：按 T0 → T1 → 收藏招募顺序挑目标，并自动跳过 demo.bookmarks 中已有的 2 个
    const batch = selectBatchBookmarkTargets({
      searchQuery: '',
      searchMatches,
      highValueHideouts,
      starredRecruits,
      bookmarks: demo.bookmarks,
      origin,
      lang: 'cn'
    })
    expect(batch.length).toBeGreaterThan(0)
    expect(batch.some((b) => b.nodeKey === '44,-27')).toBe(false)
    expect(batch.some((b) => b.nodeKey === '46,-34')).toBe(false)
    expect(batch.every((b) => b.label.length >= 1 && b.label.length <= 22)).toBe(true)
    // 高价值隐藏点排在最前且带神圣石估值
    expect(batch[0].label).toContain('D')

    // 接近 16 上限时严格截断到剩余配额
    const nearFull: AtlasBookmarkEntry[] = Array.from({ length: ATLAS_BOOKMARK_LIMIT - 2 }, (_, i) => ({
      gridX: 100 + i,
      gridY: 100 + i,
      nodeKey: gridKey(100 + i, 100 + i),
      label: `BM${i}`,
      icon: 0
    }))
    const capped = selectBatchBookmarkTargets({
      searchQuery: '',
      searchMatches,
      highValueHideouts,
      starredRecruits,
      bookmarks: nearFull,
      origin,
      lang: 'cn'
    })
    expect(capped.length).toBe(2)

    // 单个招募标签格式简洁且 ≤22 字符
    const recLabel = buildAtlasBookmarkLabel(starredRecruits[0], 'tw')
    expect(recLabel.length).toBeLessThanOrEqual(22)
    expect(recLabel).toContain('[')
  })
})
