/**
 * PoE2 1.0 异界导航（异界全局小地图 + 独立区块聚类 + 招募兵种检索 + 高价值藏身处估值与光柱）
 * 纯 TypeScript 领域类型与算法，零 Electron / React / I/O 依赖。
 * author: wangjie
 */
import { normalizeAtlasStaticPatch, type AtlasNavStaticPatchConfig, type TriText } from './atlas-marks'
export type { AtlasNavStaticPatchConfig } from './atlas-marks'
import { normalizeForMatch } from './modifier/normalize'
import { baseTroopId, normalizeTroopIds } from './troop-id'
export { baseTroopId } from './troop-id'

export type TroopTier = 'basic' | 'veteran' | 'elite'
export type AtlasJumpMode = 'safe-drag' | 'camera-write'
export type AtlasSearchMode = 'all' | 'recruit' | 'hideout' | 'map'
export type AtlasBeamTier = 't0' | 't1' | 'recruit' | 'map'
export type AtlasNodeKind = 'normal' | 'castle' | 'mission' | 'recruit' | 'hideout' | 'citadel' | 'boss' | 'unique' | 'tower'

export interface TroopDetail {
  portrait: string
  life: number
  damage: number
  bastionCost: number | null
  text: Record<keyof TriText, {
    name: string
    faction: string
    tags: string
    resistances: string[]
    traits: string[]
  }>
}

/** game.db conquerors_troop 词典条目 */
export interface ConquerorsTroop {
  rowIdx: number
  id: string
  factionId: string
  faction: TriText
  name: TriText
  tier: TroopTier
  power: number
  tags: string[]
  searchKey: string
  detail?: TroopDetail
}

/** game.db conquerors_recruit 异界招募表行（0..111） */
export interface ConquerorsRecruitRow {
  rowIdx: number
  troopRow: number
  cost: number
}

/** game.db hideout_reward 玩家藏身处奖励（1,290 条） */
export interface HideoutRewardEntry {
  rowIdx: number
  id: string
  name: TriText
  scarce: boolean
  defaultTier: 't0' | 't1' | null
  searchKey: string
}

/** 从 game.db 加载的异界导航三语目录 */
export interface AtlasNavCatalog {
  troops: ConquerorsTroop[]
  recruits: ConquerorsRecruitRow[]
  hideoutRewards: HideoutRewardEntry[]
}

/** 玩家异界导航配置（存 settings.atlasNav） */
export interface AtlasNavConfig {
  /** 启用独立只读内存探针 Sidecar（显式授权开关，默认关闭） */
  probeEnabled: boolean
  /** 上次主动开启浮窗后，重启 Pot 时继续随异界显示。 */
  restoreHud: boolean
  /** 跳转模式：safe-drag（默认，纯只读+闭环分段拖拽） / camera-write（可选，直写相机偏移瞬移） */
  jumpMode: AtlasJumpMode
  /** 游戏内显示异界全局小地图 */
  showMinimap: boolean
  /** 招募光柱的独立兵种列表，按基础 ID 匹配所有品级。 */
  beamTroops: string[]
  /** 隐藏 0 余量或已完成的招募据点 */
  hideEmptyRecruits: boolean
  /** 招募筛选最低品级 */
  recruitMinTier: TroopTier
  /** 收藏的重点招募兵种基础 ID（如 Vampire/ExecratusSpear） */
  starredTroops: string[]
  /** T1 高价值藏身处实时神圣石阈值（默认 3 D） */
  hideoutT1MinDivines: number
  /** 额外加入 T0 追梦提醒的藏身处奖励 ID */
  hideoutWatchIds: string[]
  /** 静音/忽略的藏身处奖励 ID */
  hideoutMuteIds: string[]
  /** 发现 T0 高价值藏身处时播放提示音 */
  hideoutAlertSound: boolean
  /** 小地图停靠角落 */
  minimapCorner: 'br' | 'bl' | 'tr' | 'tl'
  /** 小地图缩放倍率（0.75..1.5） */
  minimapScale: number
  /** HUD 不透明度（0.6..1.0） */
  hudOpacity: number
  /** 零内存纯 Bundles2 静态兜底补丁开关 */
  staticFallback: AtlasNavStaticPatchConfig
}

export const DEFAULT_ATLAS_NAV_CONFIG: AtlasNavConfig = {
  probeEnabled: false,
  restoreHud: false,
  jumpMode: 'safe-drag',
  showMinimap: true,
  beamTroops: [],
  hideEmptyRecruits: true,
  recruitMinTier: 'basic',
  starredTroops: ['Vampire/ExecratusSpear'],
  hideoutT1MinDivines: 3,
  hideoutWatchIds: [],
  hideoutMuteIds: [],
  hideoutAlertSound: true,
  minimapCorner: 'br',
  minimapScale: 1,
  hudOpacity: 0.94,
  staticFallback: normalizeAtlasStaticPatch({ selectedRecruitBeam: true })
}

export function normalizeAtlasNavConfig(raw: Partial<AtlasNavConfig> | null | undefined): AtlasNavConfig {
  const r = raw ?? {}
  return {
    probeEnabled: !!r.probeEnabled,
    restoreHud: !!r.probeEnabled && !!r.restoreHud,
    jumpMode: r.jumpMode === 'camera-write' ? 'camera-write' : 'safe-drag',
    showMinimap: r.showMinimap ?? true,
    beamTroops: Array.isArray(r.beamTroops)
      ? normalizeTroopIds(r.beamTroops)
      : [],
    hideEmptyRecruits: r.hideEmptyRecruits ?? true,
    recruitMinTier: r.recruitMinTier === 'elite' || r.recruitMinTier === 'veteran' ? r.recruitMinTier : 'basic',
    starredTroops: Array.isArray(r.starredTroops) ? normalizeTroopIds(r.starredTroops) : [...DEFAULT_ATLAS_NAV_CONFIG.starredTroops],
    hideoutT1MinDivines:
      typeof r.hideoutT1MinDivines === 'number' && Number.isFinite(r.hideoutT1MinDivines) && r.hideoutT1MinDivines >= 0
        ? r.hideoutT1MinDivines
        : 3,
    hideoutWatchIds: Array.isArray(r.hideoutWatchIds) ? [...new Set(r.hideoutWatchIds)] : [],
    hideoutMuteIds: Array.isArray(r.hideoutMuteIds) ? [...new Set(r.hideoutMuteIds)] : [],
    hideoutAlertSound: r.hideoutAlertSound ?? true,
    minimapCorner: r.minimapCorner === 'bl' || r.minimapCorner === 'tr' || r.minimapCorner === 'tl' ? r.minimapCorner : 'br',
    minimapScale: typeof r.minimapScale === 'number' && Number.isFinite(r.minimapScale) ? Math.max(0.75, Math.min(1.5, r.minimapScale)) : 1,
    hudOpacity: typeof r.hudOpacity === 'number' && Number.isFinite(r.hudOpacity) ? Math.max(0.6, Math.min(1, r.hudOpacity)) : 0.94,
    // 首次选择兵种默认常亮。已有搜索方案和全部常亮配置按旧设置保留。
    staticFallback: normalizeAtlasStaticPatch({
      selectedRecruitBeam: !r.beamTroops?.length && !r.staticFallback?.searchBeam,
      ...r.staticFallback
    })
  }
}

/** 是否有启用任何零内存纯 Bundles2 静态兜底补丁 */
export function atlasNavStaticPatchEnabled(cfg: AtlasNavConfig | null | undefined): boolean {
  if (!cfg?.staticFallback) return false
  const f = cfg.staticFallback
  return f.hideoutBeam || f.recruitBeam || (f.selectedRecruitBeam && cfg.beamTroops.length > 0) || f.searchBeam || f.highlightRewards || f.highlightTroops
}

/** 节点持久化与实时视图记录 */
export interface AtlasNodeRecord {
  key: string
  gridX: number
  gridY: number
  worldX: number
  worldY: number
  worldZ: number
  /** 仅当当前视口已加载并投影时有值 */
  screenX?: number | null
  screenY?: number | null
  loaded: boolean
  areaId: string
  name: string
  biome: number
  accessible: boolean
  completed: boolean
  failed: boolean
  kind: AtlasNodeKind
  /** ConquerorsAtlasRecruits 行索引（0..111） */
  recruitRow?: number | null
  /** 表指针直读到的兵种内部 Id（如 Vampire/ExecratusSpear），跨补丁兜底 */
  recruitTroopId?: string | null
  /** map_num_recruits_remaining（仅已解锁据点可读，未知为 null） */
  recruitUnits?: number | null
  /** EndgamePlayerHideoutRewards 内部 Id（如 Mageblood / CurrencyModValuesx3） */
  hideoutRewardId?: string | null
  /** 运行时读到的原始奖励显示名（当 Id 未命中词典时兜底） */
  hideoutRewardName?: string | null
  hideoutScarce?: boolean
  lastSeenAt: number
}

/** 独立区块（连通分量自动聚类结果） */
export interface AtlasCluster {
  id: string
  label: string
  factionId: string | null
  nodeCount: number
  loadedCount: number
  centroid: { x: number; y: number }
  bounds: { minX: number; maxX: number; minY: number; maxY: number }
  /** 世界坐标凸包顶点（用于小地图绘制岛屿轮廓） */
  hull: { x: number; y: number }[]
  t0Count: number
  t1Count: number
  starredRecruitCount: number
  castleCount: number
  nodeKeys: string[]
}

/** 统一搜索 / 高价值预警条目 */
export interface AtlasSearchMatch {
  nodeKey: string
  gridX: number
  gridY: number
  worldX: number
  worldY: number
  screenX: number | null
  screenY: number | null
  clusterId: string
  clusterLabel: string
  loaded: boolean
  matchKind: 'recruit' | 'hideout' | 'map'
  title: string
  subtitle: string
  beamTier: AtlasBeamTier
  divineValue: number | null
  steps: number | null
  troopTier?: TroopTier
  recruitUnits?: number | null
  accessible: boolean
}

/** 实时视口与游戏窗口几何 */
export interface AtlasViewport {
  centerX: number
  centerY: number
  worldWidth: number
  worldHeight: number
  screenW: number
  screenH: number
  gameRect?: { x: number; y: number; w: number; h: number }
}

export type AtlasJumpState = 'idle' | 'flying' | 'centering' | 'arrived' | 'aborted' | 'error'

/** PoE2 1.0 官方单账号异界书签上限（0x1402A63C7 cmp rdx, 0x10） */
export const ATLAS_BOOKMARK_LIMIT = 16

/** 游戏内实时读取到的单个异界书签记录 */
export interface AtlasBookmarkEntry {
  gridX: number
  gridY: number
  nodeKey: string
  label: string
  icon: number
}

export type AtlasBookmarkState = 'idle' | 'running' | 'done' | 'aborted' | 'error'

/** 自动加入书签的单个目标请求 */
export interface AtlasBookmarkTarget {
  worldX: number
  worldY: number
  gridX: number
  gridY: number
  nodeKey?: string
  label: string
}

/** 异界原点坐标锚点（默认锚定高地神塔庇护所 G_Endgame_Town 作为 (0, 0) 零点） */
export interface AtlasOrigin {
  gridX: number
  gridY: number
  worldX: number
  worldY: number
  nodeKey: string
  name: string
}

/** 主进程广播给桌面配置页和游戏内 HUD 的完整状态快照 */
export interface AtlasNavSnapshot {
  castles?: import('./atlas-castles').CastleDirectory
  hudOpen: boolean
  probeRunning: boolean
  attached: boolean
  atlasOpen: boolean
  gameFocused?: boolean
  demoMode: boolean
  probeStatus: string
  probeError: string | null
  jumpState: AtlasJumpState
  jumpMessage: string | null
  bookmarks: AtlasBookmarkEntry[]
  bookmarkLimit: number
  bookmarkState: AtlasBookmarkState
  bookmarkMessage: string | null
  origin: AtlasOrigin
  viewport: AtlasViewport | null
  nodes: AtlasNodeRecord[]
  edges: [string, string][]
  clusters: AtlasCluster[]
  highValueHideouts: AtlasSearchMatch[]
  starredRecruits: AtlasSearchMatch[]
  searchQuery: string
  searchMode: AtlasSearchMode
  searchMatches: AtlasSearchMatch[]
  activeMatchIndex: number
  activeRoute: string[]
  config: AtlasNavConfig
  lang: 'cn' | 'tw' | 'en'
}

export interface AtlasJumpRequest {
  worldX: number
  worldY: number
  gridX?: number
  gridY?: number
  nodeKey?: string
  label?: string
}

/** 网格坐标键 */
export const gridKey = (x: number, y: number): string => `${x},${y}`

/** 将 PoE2 1.0 异界 45° 等距网格 (gx, gy) 转为与屏幕方向一致的世界坐标 */
export function gridToWorld(gx: number, gy: number): { x: number; y: number } {
  return { x: (gx - gy) * 56, y: -(gx + gy) * 42 }
}

/** gridToWorld 的逆变换：由世界坐标反算最近的整数网格坐标 (gx, gy) */
export function worldToGrid(wx: number, wy: number): { gx: number; gy: number } {
  const u = wx / 56
  const v = -wy / 42
  return {
    gx: Math.round((u + v) * 0.5),
    gy: Math.round((v - u) * 0.5)
  }
}

/**
 * 解析异界原点（以高地神塔庇护所 G_Endgame_Town 为 (0, 0) 零点坐标）：
 * - 优先命中 areaId === 'G_Endgame_Town'；
 * - 其次匹配名称含高地神塔庇护所 / Ziggurat Refuge；
 * - 无匹配时回退至 (0, 0) 默认原点。
 */
export function resolveAtlasOrigin(nodes: AtlasNodeRecord[], lang: 'cn' | 'tw' | 'en' = 'cn'): AtlasOrigin {
  const defaultName = lang === 'en' ? 'Ziggurat Refuge' : lang === 'tw' ? '高地神塔庇護所' : '高地神塔庇护所'
  const exact =
    nodes.find((n) => n.areaId === 'G_Endgame_Town') ??
    nodes.find((n) => /高地神塔庇[护護]所|ziggurat refuge/i.test(n.name))
  if (exact) {
    return {
      gridX: exact.gridX,
      gridY: exact.gridY,
      worldX: exact.worldX,
      worldY: exact.worldY,
      nodeKey: exact.key,
      name: exact.name || defaultName
    }
  }
  const w = gridToWorld(0, 0)
  return {
    gridX: 0,
    gridY: 0,
    worldX: w.x,
    worldY: w.y,
    nodeKey: gridKey(0, 0),
    name: defaultName
  }
}

/** 格式化以高地神塔庇护所为 (0, 0) 的相对网格坐标 */
export function formatOriginCoord(gridX: number, gridY: number, origin: AtlasOrigin): string {
  const rx = gridX - origin.gridX
  const ry = gridY - origin.gridY
  return `(${rx}, ${ry})`
}

/** 节点种类分类（对齐 Poe2Atlas.Classify 与 PoE2-MapRadar AtlasModel.LeagueOf） */
export function classifyNodeKind(areaId: string): AtlasNodeKind {
  if (areaId === 'PlayerAtlasHideout' || areaId === 'PlayerAtlasHideoutInert') return 'hideout'
  if (areaId === 'Conquerors_Endgame_Recruit') return 'recruit'
  if (areaId.startsWith('Conquerors_Castle_')) return 'castle'
  if (areaId.startsWith('Conquerors_')) return 'mission'
  if (areaId === 'MapUberBoss_JadeCitadel' || areaId.includes('UberBoss')) return 'boss'
  if (areaId.includes('Citadel')) return 'citadel'
  if (areaId.includes('Tower')) return 'tower'
  if (areaId.includes('Unique') || areaId.includes('Merchant') || areaId.includes('Wildwood')) return 'unique'
  return 'normal'
}

/** 持久化图结构（供 userData/atlas-graph-cache.json 读写） */
export interface PersistedAtlasGraph {
  version: 1
  updatedAt: string
  nodes: Record<string, AtlasNodeRecord>
  edges: [string, string][]
}

export function emptyAtlasGraph(): PersistedAtlasGraph {
  return { version: 1, updatedAt: new Date(0).toISOString(), nodes: {}, edges: [] }
}

/**
 * 将实时探针读到的视口节点与边合并进持久化图缓存：
 * - 已有探索地图永久记忆复用，任何节点状态/兵种/藏身处奖励更新就地增量更新；
 * - 仅当 >= 50 个重叠节点且 >= 40% 的 areaId 不一致时判定为切换角色/联盟并重置旧图，避免赛季战局更新误清空缓存。
 */
export function mergeAtlasGraph(
  graph: PersistedAtlasGraph,
  liveNodes: AtlasNodeRecord[],
  liveEdges: [string, string][],
  now = Date.now()
): { graph: PersistedAtlasGraph; reset: boolean; changed: boolean } {
  let overlap = 0
  let mismatch = 0
  for (const n of liveNodes) {
    const prev = graph.nodes[n.key]
    if (!prev) continue
    overlap++
    if (prev.areaId && n.areaId && prev.areaId !== n.areaId) mismatch++
  }

  let reset = false
  let changed = false
  const nextNodes: Record<string, AtlasNodeRecord> = {}
  const edgeSet = new Set<string>()

  if (overlap >= 50 && mismatch * 5 >= overlap * 2) {
    reset = true
    changed = true
  } else {
    for (const [k, v] of Object.entries(graph.nodes)) {
      nextNodes[k] = { ...v, loaded: false, screenX: null, screenY: null }
    }
    for (const [a, b] of graph.edges) {
      const ek = a < b ? `${a}|${b}` : `${b}|${a}`
      edgeSet.add(ek)
    }
  }

  for (const n of liveNodes) {
    const prev = nextNodes[n.key]
    const merged: AtlasNodeRecord = {
      ...n,
      loaded: true,
      // 保留之前读到的招募/奖励信息，避免游戏面板刚刷新瞬间闪烁丢失
      recruitRow: n.recruitRow ?? (prev && prev.areaId === n.areaId ? prev.recruitRow : null),
      recruitTroopId: n.recruitTroopId ?? (prev && prev.areaId === n.areaId ? prev.recruitTroopId : null),
      recruitUnits: n.recruitUnits ?? (prev && prev.areaId === n.areaId ? prev.recruitUnits : null),
      hideoutRewardId: n.hideoutRewardId ?? (prev && prev.areaId === n.areaId ? prev.hideoutRewardId : null),
      hideoutRewardName: n.hideoutRewardName ?? (prev && prev.areaId === n.areaId ? prev.hideoutRewardName : null),
      hideoutScarce: n.hideoutScarce ?? (prev && prev.areaId === n.areaId ? prev.hideoutScarce : false),
      lastSeenAt: now
    }
    if (
      !prev ||
      prev.areaId !== merged.areaId ||
      prev.name !== merged.name ||
      prev.biome !== merged.biome ||
      prev.completed !== merged.completed ||
      prev.failed !== merged.failed ||
      prev.accessible !== merged.accessible ||
      prev.recruitRow !== merged.recruitRow ||
      prev.recruitTroopId !== merged.recruitTroopId ||
      prev.recruitUnits !== merged.recruitUnits ||
      prev.hideoutRewardId !== merged.hideoutRewardId ||
      prev.hideoutRewardName !== merged.hideoutRewardName
    ) {
      changed = true
    }
    nextNodes[n.key] = merged
  }

  for (const [a, b] of liveEdges) {
    if (a === b) continue
    const ek = a < b ? `${a}|${b}` : `${b}|${a}`
    if (!edgeSet.has(ek)) {
      edgeSet.add(ek)
      changed = true
    }
  }

  const nextEdges: [string, string][] = [...edgeSet].map((ek) => {
    const [a, b] = ek.split('|')
    return [a, b]
  })

  return {
    graph: {
      version: 1,
      updatedAt: new Date(now).toISOString(),
      nodes: nextNodes,
      edges: nextEdges
    },
    reset,
    changed
  }
}

/** 二维点凸包（Andrew 单调链，用于给独立区块绘制岛屿外轮廓） */
export function convexHull(points: { x: number; y: number }[]): { x: number; y: number }[] {
  if (points.length <= 2) return [...points]
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x))
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

  const lower: { x: number; y: number }[] = []
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop()
    lower.push(p)
  }
  const upper: { x: number; y: number }[] = []
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop()
    upper.push(p)
  }
  lower.pop()
  upper.pop()
  return [...lower, ...upper]
}

function directionLabel(dx: number, dy: number, lang: 'cn' | 'tw' | 'en'): string {
  const dist = Math.hypot(dx, dy)
  if (dist < 180) return lang === 'en' ? 'Center' : '中央'
  const angle = Math.atan2(dy, dx) * (180 / Math.PI)
  const dirs: Record<string, [string, string, string]> = {
    E: ['东', '東', 'East'],
    SE: ['东南', '東南', 'SE'],
    S: ['南', '南', 'South'],
    SW: ['西南', '西南', 'SW'],
    W: ['西', '西', 'West'],
    NW: ['西北', '西北', 'NW'],
    N: ['北', '北', 'North'],
    NE: ['东北', '東北', 'NE']
  }
  let k = 'E'
  if (angle >= -22.5 && angle < 22.5) k = 'E'
  else if (angle >= 22.5 && angle < 67.5) k = 'SE'
  else if (angle >= 67.5 && angle < 112.5) k = 'S'
  else if (angle >= 112.5 && angle < 157.5) k = 'SW'
  else if (angle >= 157.5 || angle < -157.5) k = 'W'
  else if (angle >= -157.5 && angle < -112.5) k = 'NW'
  else if (angle >= -112.5 && angle < -67.5) k = 'N'
  else k = 'NE'
  const idx = lang === 'cn' ? 0 : lang === 'tw' ? 1 : 2
  return dirs[k][idx]
}

function detectClusterFaction(nodes: AtlasNodeRecord[]): { id: string | null; label: TriText | null } {
  const counts: Record<string, number> = {}
  for (const n of nodes) {
    if (n.areaId.includes('Ezomyte')) counts.Ezomyte = (counts.Ezomyte ?? 0) + 1
    else if (n.areaId.includes('Maraketh')) counts.Maraketh = (counts.Maraketh ?? 0) + 1
    else if (n.areaId.includes('Karui')) counts.Karui = (counts.Karui ?? 0) + 1
    else if (n.areaId.includes('Vampire')) counts.Vampire = (counts.Vampire ?? 0) + 1
  }
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  if (!top) return { id: null, label: null }
  const names: Record<string, TriText> = {
    Ezomyte: { en: 'Ezomyte', tw: '艾茲麥', cn: '艾兹麦' },
    Maraketh: { en: 'Maraketh', tw: '馬拉克斯', cn: '马拉克斯' },
    Karui: { en: 'Karui', tw: '卡魯', cn: '卡鲁' },
    Vampire: { en: 'Sanguar', tw: '桑古爾', cn: '桑古尔' }
  }
  return { id: top[0], label: names[top[0]] ?? null }
}

/**
 * 并查集连通分量分解：将异界图自动聚为「独立区块（Cluster）」，
 * 若两块无边但空间距离很近（节点缺边时）保留独立性以忠实反映隔离孤岛。
 */
export function computeAtlasClusters(
  nodes: AtlasNodeRecord[],
  edges: [string, string][],
  lang: 'cn' | 'tw' | 'en' = 'cn'
): { clusters: AtlasCluster[]; clusterByNode: Map<string, AtlasCluster> } {
  const byKey = new Map(nodes.map((n) => [n.key, n]))
  const parent = new Map<string, string>()
  for (const n of nodes) parent.set(n.key, n.key)

  const find = (k: string): string => {
    let cur = k
    while (parent.get(cur) !== cur) cur = parent.get(cur)!
    let p = k
    while (p !== cur) {
      const next = parent.get(p)!
      parent.set(p, cur)
      p = next
    }
    return cur
  }
  const union = (a: string, b: string): void => {
    if (!parent.has(a) || !parent.has(b)) return
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(ra, rb)
  }
  for (const [a, b] of edges) union(a, b)

  const groups = new Map<string, AtlasNodeRecord[]>()
  for (const n of nodes) {
    const r = find(n.key)
    const arr = groups.get(r)
    if (arr) arr.push(n)
    else groups.set(r, [n])
  }

  // 全局几何质心（取所有节点均值，确保中心区块命名为“中央”，四周孤岛按真实方位命名西北/东北/西南/东南）
  const rawList = [...groups.values()].sort((a, b) => b.length - a.length)
  const refX = nodes.length > 0 ? nodes.reduce((acc, n) => acc + n.worldX, 0) / nodes.length : 0
  const refY = nodes.length > 0 ? nodes.reduce((acc, n) => acc + n.worldY, 0) / nodes.length : 0

  const clusters: AtlasCluster[] = []
  const clusterByNode = new Map<string, AtlasCluster>()

  rawList.forEach((group, idx) => {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    let sumX = 0
    let sumY = 0
    let loadedCount = 0
    let castleCount = 0
    for (const n of group) {
      if (n.worldX < minX) minX = n.worldX
      if (n.worldX > maxX) maxX = n.worldX
      if (n.worldY < minY) minY = n.worldY
      if (n.worldY > maxY) maxY = n.worldY
      sumX += n.worldX
      sumY += n.worldY
      if (n.loaded) loadedCount++
      if (n.kind === 'castle') castleCount++
    }
    const cx = sumX / group.length
    const cy = sumY / group.length
    const fac = detectClusterFaction(group)
    const isCenter = Math.hypot(cx - refX, cy - refY) < 260
    const dir = isCenter ? (lang === 'en' ? 'Center' : '中央') : directionLabel(cx - refX, cy - refY, lang)
    const facText = fac.label ? fac.label[lang] : ''
    const suffix =
      lang === 'en'
        ? isCenter
          ? 'Hub'
          : 'Cluster'
        : isCenter
          ? lang === 'tw'
            ? '主區塊'
            : '主区块'
          : lang === 'tw'
            ? '孤島'
            : '孤岛'
    const label = lang === 'en' ? [dir, facText, suffix].filter(Boolean).join(' ') : `${dir}${facText}${suffix}`

    const cl: AtlasCluster = {
      id: `cluster_${idx}`,
      label,
      factionId: fac.id,
      nodeCount: group.length,
      loadedCount,
      centroid: { x: cx, y: cy },
      bounds: { minX, maxX, minY, maxY },
      hull: convexHull(group.map((n) => ({ x: n.worldX, y: n.worldY }))),
      t0Count: 0,
      t1Count: 0,
      starredRecruitCount: 0,
      castleCount,
      nodeKeys: group.map((n) => n.key)
    }
    clusters.push(cl)
    for (const n of group) clusterByNode.set(n.key, cl)
  })

  // 确保所有节点归属映射完备
  void byKey
  return { clusters, clusterByNode }
}

/**
 * 从当前所有「可进入且未完成」的节点出发跑多源 BFS，返回 cameFrom 映射。
 * 招募据点视为死胡同（不可借道穿透），对齐 GameHelper2-RecruitTracker 逻辑。
 */
export function computeBfsTree(nodes: AtlasNodeRecord[], edges: [string, string][]): Map<string, string> {
  const byKey = new Map(nodes.map((n) => [n.key, n]))
  const adj = new Map<string, string[]>()
  for (const [a, b] of edges) {
    let la = adj.get(a)
    if (!la) {
      la = []
      adj.set(a, la)
    }
    la.push(b)
    let lb = adj.get(b)
    if (!lb) {
      lb = []
      adj.set(b, lb)
    }
    lb.push(a)
  }

  const cameFrom = new Map<string, string>()
  const queue: string[] = []
  for (const n of nodes) {
    if (n.accessible && !n.completed && !n.failed) {
      cameFrom.set(n.key, n.key)
      queue.push(n.key)
    }
  }
  let head = 0
  while (head < queue.length) {
    const cur = queue[head++]
    const curNode = byKey.get(cur)
    if (!curNode || curNode.kind === 'recruit') continue
    for (const next of adj.get(cur) ?? []) {
      if (cameFrom.has(next)) continue
      const nn = byKey.get(next)
      if (!nn || nn.completed || nn.failed) continue
      cameFrom.set(next, cur)
      queue.push(next)
    }
  }
  return cameFrom
}

/** 重建从起点到目标节点的最短路径（步数 = route.length - 1；无法到达返回空数组） */
export function reconstructBfsRoute(tree: Map<string, string>, targetKey: string): string[] {
  if (!tree.has(targetKey)) return []
  const route: string[] = [targetKey]
  let cur = targetKey
  let guard = 0
  while (tree.get(cur) !== cur && guard++ < 5000) {
    const prev = tree.get(cur)
    if (!prev) return []
    cur = prev
    route.push(cur)
  }
  route.reverse()
  return route
}

/** 实时物价映射：英文物品名（小写）→ 神圣石单价 */
export type DivinePriceLookup = Record<string, number>

/**
 * 解析玩家藏身处奖励的实时神圣石估值与分档（T0 绯红双柱 / T1 锻金光柱 / 普通）：
 * - 支持 "3x Divine Orb" / "5x Divine Orb" / "10x Divine Orb" 倍率解析；
 * - 优先命中 T0 白名单或玩家自定义 watchIds；
 * - 其余按实时 poe2scout 神圣石价格与 hideoutT1MinDivines 阈值自动分档。
 */
export function evaluateHideoutReward(
  reward: HideoutRewardEntry | null,
  rawName: string | null | undefined,
  prices: DivinePriceLookup,
  config: AtlasNavConfig
): { tier: 't0' | 't1' | 'normal'; divines: number | null } {
  const id = reward?.id ?? ''
  if (id && config.hideoutMuteIds.includes(id)) return { tier: 'normal', divines: null }

  const enName = (reward?.name.en || rawName || '').trim()
  let qty = 1
  let baseName = enName
  const qtyMatch = /^(\d+)x\s+(.+)$/i.exec(enName)
  if (qtyMatch) {
    qty = Math.max(1, Number(qtyMatch[1]))
    baseName = qtyMatch[2].trim()
  }

  let divines: number | null = null
  if (/^divine orb$/i.test(baseName)) {
    divines = qty
  } else {
    const unit = prices[baseName.toLowerCase()]
    if (typeof unit === 'number' && Number.isFinite(unit) && unit > 0) {
      divines = Math.round(unit * qty * 100) / 100
    }
  }

  const isT0 =
    reward?.defaultTier === 't0' ||
    (id !== '' && config.hideoutWatchIds.includes(id)) ||
    (divines !== null && divines >= 50)
  if (isT0) return { tier: 't0', divines }

  const isT1 =
    (divines !== null && divines >= config.hideoutT1MinDivines) ||
    (reward?.defaultTier === 't1' && (divines === null || divines >= config.hideoutT1MinDivines))
  if (isT1) return { tier: 't1', divines }

  return { tier: 'normal', divines }
}

const TIER_RANK: Record<TroopTier, number> = { basic: 0, veteran: 1, elite: 2 }

function tierLabel(tier: TroopTier, lang: 'cn' | 'tw' | 'en'): string {
  if (lang === 'en') return tier === 'elite' ? 'Elite' : tier === 'veteran' ? 'Veteran' : 'Basic'
  if (lang === 'tw') return tier === 'elite' ? '菁英' : tier === 'veteran' ? '老兵' : '普通'
  return tier === 'elite' ? '精英' : tier === 'veteran' ? '老兵' : '普通'
}

/** 构造目录查找索引，避免搜索热路径重复 O(N) 扫描 */
export interface AtlasCatalogIndex {
  troopByRow: Map<number, ConquerorsTroop>
  troopById: Map<string, ConquerorsTroop>
  recruitByRow: Map<number, ConquerorsRecruitRow>
  costByTroopRow: Map<number, number>
  rewardById: Map<string, HideoutRewardEntry>
  rewardByEn: Map<string, HideoutRewardEntry>
}

export function indexAtlasCatalog(catalog: AtlasNavCatalog): AtlasCatalogIndex {
  const troopByRow = new Map<number, ConquerorsTroop>()
  const troopById = new Map<string, ConquerorsTroop>()
  for (const t of catalog.troops) {
    troopByRow.set(t.rowIdx, t)
    troopById.set(t.id, t)
  }
  const recruitByRow = new Map<number, ConquerorsRecruitRow>()
  const costByTroopRow = new Map<number, number>()
  for (const r of catalog.recruits) {
    recruitByRow.set(r.rowIdx, r)
    costByTroopRow.set(r.troopRow, r.cost)
  }
  const rewardById = new Map<string, HideoutRewardEntry>()
  const rewardByEn = new Map<string, HideoutRewardEntry>()
  for (const rw of catalog.hideoutRewards) {
    rewardById.set(rw.id, rw)
    rewardByEn.set(rw.name.en.toLowerCase(), rw)
  }
  return { troopByRow, troopById, recruitByRow, costByTroopRow, rewardById, rewardByEn }
}

/** 解析招募据点对应的兵种与招募费 */
export function resolveRecruitTroop(
  node: AtlasNodeRecord,
  idx: AtlasCatalogIndex
): { troop: ConquerorsTroop; cost: number } | null {
  if (node.kind !== 'recruit') return null
  if (node.recruitTroopId) {
    const troop = idx.troopById.get(node.recruitTroopId)
    if (troop) return { troop, cost: idx.costByTroopRow.get(troop.rowIdx) ?? 0 }
  }
  if (node.recruitRow == null) return null
  const rec = idx.recruitByRow.get(node.recruitRow)
  if (!rec) return null
  const troop = idx.troopByRow.get(rec.troopRow)
  if (!troop) return null
  return { troop, cost: rec.cost }
}

/** 解析藏身处节点对应的奖励词典行 */
export function resolveHideoutRewardEntry(
  node: AtlasNodeRecord,
  idx: AtlasCatalogIndex
): HideoutRewardEntry | null {
  if (node.kind !== 'hideout') return null
  if (node.hideoutRewardId && idx.rewardById.has(node.hideoutRewardId)) {
    return idx.rewardById.get(node.hideoutRewardId)!
  }
  if (node.hideoutRewardName) {
    const hit = idx.rewardByEn.get(node.hideoutRewardName.trim().toLowerCase())
    if (hit) return hit
  }
  return null
}

/**
 * 全异界统一检索（同时计算高价值藏身处列表、收藏兵种列表与搜索命中列表，并回填区块统计数）。
 */
export function buildAtlasMatches(params: {
  nodes: AtlasNodeRecord[]
  clusters: AtlasCluster[]
  clusterByNode: Map<string, AtlasCluster>
  bfsTree: Map<string, string>
  catalogIndex: AtlasCatalogIndex
  prices: DivinePriceLookup
  config: AtlasNavConfig
  query: string
  mode: AtlasSearchMode
  lang: 'cn' | 'tw' | 'en'
}): {
  highValueHideouts: AtlasSearchMatch[]
  starredRecruits: AtlasSearchMatch[]
  searchMatches: AtlasSearchMatch[]
} {
  const { nodes, clusters, clusterByNode, bfsTree, catalogIndex, prices, config, query, mode, lang } = params
  for (const c of clusters) {
    c.t0Count = 0
    c.t1Count = 0
    c.starredRecruitCount = 0
  }

  const qRaw = query.trim()
  const qNorm = normalizeForMatch(qRaw)
  const qLower = qRaw.toLowerCase()
  const starredSet = new Set(normalizeTroopIds(config.starredTroops))
  const minTierRank = TIER_RANK[config.recruitMinTier]
  const highValueHideouts: AtlasSearchMatch[] = []
  const starredRecruits: AtlasSearchMatch[] = []
  const searchMatches: AtlasSearchMatch[] = []

  // 支持 ">=5d" / "≥3d" 类估值过滤语法
  const divQueryMatch = /(?:>=|≥)\s*(\d+(?:\.\d+)?)\s*d/i.exec(qRaw)
  const queryMinDiv = divQueryMatch ? Number(divQueryMatch[1]) : null

  for (const n of nodes) {
    if (n.completed || n.failed) continue
    const cl = clusterByNode.get(n.key)
    const clusterId = cl?.id ?? 'cluster_0'
    const clusterLabel = cl?.label ?? ''
    const route = reconstructBfsRoute(bfsTree, n.key)
    const steps = route.length > 0 ? route.length - 1 : null

    // 1. 招募据点
    if (n.kind === 'recruit') {
      if (config.hideEmptyRecruits && n.recruitUnits === 0) continue
      const resolved = resolveRecruitTroop(n, catalogIndex)
      if (!resolved) continue
      const { troop, cost } = resolved
      const tierOk = TIER_RANK[troop.tier] >= minTierRank
      const isStarred = starredSet.has(baseTroopId(troop.id, troop.tier))
      const tName = troop.name[lang] || troop.name.en
      const tTier = tierLabel(troop.tier, lang)
      const unitsText =
        n.recruitUnits != null
          ? lang === 'en'
            ? `${n.recruitUnits} left`
            : lang === 'tw'
              ? `餘 ${n.recruitUnits} 名`
              : `余 ${n.recruitUnits} 名`
          : lang === 'en'
            ? 'locked'
            : lang === 'tw'
              ? '待解鎖'
              : '待解锁'
      const statusText = n.accessible
        ? lang === 'en'
          ? 'open now'
          : '可立即招募'
        : steps != null
          ? lang === 'en'
            ? `${steps} steps`
            : `${steps} 步`
          : lang === 'en'
            ? 'locked'
            : lang === 'tw'
              ? '未解鎖'
              : '未解锁'
      const item: AtlasSearchMatch = {
        nodeKey: n.key,
        gridX: n.gridX,
        gridY: n.gridY,
        worldX: n.worldX,
        worldY: n.worldY,
        screenX: n.screenX ?? null,
        screenY: n.screenY ?? null,
        clusterId,
        clusterLabel,
        loaded: n.loaded,
        matchKind: 'recruit',
        title: `${tName} [${tTier}]`,
        subtitle: `${clusterLabel} · ${unitsText} · ${cost}G · ${statusText}`,
        beamTier: 'recruit',
        divineValue: null,
        steps,
        troopTier: troop.tier,
        recruitUnits: n.recruitUnits ?? null,
        accessible: n.accessible
      }
      if (isStarred && tierOk) {
        starredRecruits.push(item)
        if (cl) cl.starredRecruitCount++
      }
      if ((mode === 'recruit' || mode === 'all') && tierOk) {
        const hit =
          !qNorm ||
          troop.searchKey.includes(qNorm) ||
          troop.name.en.toLowerCase().includes(qLower) ||
          troop.name.tw.toLowerCase().includes(qLower) ||
          troop.name.cn.toLowerCase().includes(qLower) ||
          tTier.toLowerCase().includes(qLower) ||
          clusterLabel.toLowerCase().includes(qLower)
        if (hit && (mode === 'recruit' || qNorm !== '')) searchMatches.push(item)
      }
      continue
    }

    // 2. 玩家藏身处
    if (n.kind === 'hideout') {
      const rw = resolveHideoutRewardEntry(n, catalogIndex)
      const val = evaluateHideoutReward(rw, n.hideoutRewardName, prices, config)
      const rName = rw ? rw.name[lang] || rw.name.en : n.hideoutRewardName || n.name
      const divText = val.divines != null ? `~${val.divines} D` : val.tier === 't0' ? 'T0' : ''
      const stepText =
        steps === 0
          ? lang === 'en'
            ? 'open now'
            : lang === 'tw'
              ? '可進入'
              : '可进入'
          : steps != null
            ? lang === 'en'
              ? `${steps} steps`
              : `${steps} 步`
            : lang === 'en'
              ? 'cross-cluster'
              : lang === 'tw'
                ? '跨區'
                : '跨区'
      const item: AtlasSearchMatch = {
        nodeKey: n.key,
        gridX: n.gridX,
        gridY: n.gridY,
        worldX: n.worldX,
        worldY: n.worldY,
        screenX: n.screenX ?? null,
        screenY: n.screenY ?? null,
        clusterId,
        clusterLabel,
        loaded: n.loaded,
        matchKind: 'hideout',
        title: rName,
        subtitle: `${clusterLabel} · ${divText ? `${divText} · ` : ''}${stepText}`,
        beamTier: val.tier === 't0' ? 't0' : val.tier === 't1' ? 't1' : 'map',
        divineValue: val.divines,
        steps,
        accessible: n.accessible
      }
      if (val.tier === 't0') {
        highValueHideouts.push(item)
        if (cl) cl.t0Count++
      } else if (val.tier === 't1') {
        highValueHideouts.push(item)
        if (cl) cl.t1Count++
      }
      if (mode === 'hideout' || mode === 'all') {
        let hit = false
        if (queryMinDiv !== null) {
          hit = val.divines !== null && val.divines >= queryMinDiv
        } else if (!qNorm) {
          hit = mode === 'hideout' && (val.tier === 't0' || val.tier === 't1')
        } else {
          hit =
            (rw ? rw.searchKey.includes(qNorm) : false) ||
            rName.toLowerCase().includes(qLower) ||
            (n.hideoutRewardName ?? '').toLowerCase().includes(qLower) ||
            'hideout'.includes(qLower) ||
            '藏身处'.includes(qRaw) ||
            '藏身處'.includes(qRaw) ||
            clusterLabel.toLowerCase().includes(qLower)
        }
        if (hit) searchMatches.push(item)
      }
      continue
    }

    // 3. 普通/特殊地图搜索
    if ((mode === 'map' || mode === 'all') && qNorm) {
      const hay = `${n.name} ${n.areaId} ${clusterLabel}`.toLowerCase()
      if (hay.includes(qLower)) {
        const stepText =
          steps === 0
            ? lang === 'en'
              ? 'open now'
              : lang === 'tw'
                ? '可進入'
                : '可进入'
            : steps != null
              ? lang === 'en'
                ? `${steps} steps`
                : `${steps} 步`
              : lang === 'en'
                ? 'cross-cluster'
                : lang === 'tw'
                  ? '跨區'
                  : '跨区'
        searchMatches.push({
          nodeKey: n.key,
          gridX: n.gridX,
          gridY: n.gridY,
          worldX: n.worldX,
          worldY: n.worldY,
          screenX: n.screenX ?? null,
          screenY: n.screenY ?? null,
          clusterId,
          clusterLabel,
          loaded: n.loaded,
          matchKind: 'map',
          title: n.name || n.areaId,
          subtitle: `${clusterLabel} · ${stepText}`,
          beamTier: 'map',
          divineValue: null,
          steps,
          accessible: n.accessible
        })
      }
    }
  }

  const sortMatches = (a: AtlasSearchMatch, b: AtlasSearchMatch): number => {
    // 1. T0 > T1 > 精英招募 > 老兵招募 > 普通
    const priority = (m: AtlasSearchMatch): number => {
      if (m.beamTier === 't0') return 500 + (m.divineValue ?? 0)
      if (m.beamTier === 't1') return 350 + (m.divineValue ?? 0)
      if (m.matchKind === 'recruit') {
        const tr = m.troopTier === 'elite' ? 260 : m.troopTier === 'veteran' ? 220 : 180
        return tr + (m.accessible ? 25 : 0)
      }
      return 100
    }
    const dp = priority(b) - priority(a)
    if (dp !== 0) return dp
    const sa = a.steps ?? 9999
    const sb = b.steps ?? 9999
    if (sa !== sb) return sa - sb
    return a.nodeKey.localeCompare(b.nodeKey)
  }

  highValueHideouts.sort(sortMatches)
  starredRecruits.sort(sortMatches)
  searchMatches.sort(sortMatches)
  return { highValueHideouts, starredRecruits, searchMatches }
}

/** 传给 pot-atlas-probe.exe 注入 EndgameMapPin 搜索缓存的 ≤7 UTF-16 字符紧凑标签表 */
export const RECRUIT_BEAM_TOKEN = '◆'

export interface InGameSearchTags {
  recruitByRow: Record<number, string>
  recruitByTroopId: Record<string, string>
  rewardById: Record<string, string>
}

const SEARCH_TAG_STRIP_RE = /[\s\u3000"'`~!@#$%^&*()\-_=+[\]{}|\\;:,<>/?！？，。、；：（）【】《》]/g
const SEARCH_TAG_QTY_RE = /^\d+x\s*/i

/** 将游戏客户端语言名映射为三语键（未知时回退 displayLang）。 */
export function resolveSearchTagLang(clientLang: string | undefined, fallback: 'cn' | 'tw' | 'en'): 'cn' | 'tw' | 'en' {
  const s = (clientLang ?? '').trim().toLowerCase()
  if (s === 'traditional chinese' || s === 'tw') return 'tw'
  if (s === 'simplified chinese' || s === 'cn') return 'cn'
  if (s === 'english' || s === 'en') return 'en'
  return fallback
}

/**
 * 将兵种/奖励名压进指定长度（≤ maxLen UTF-16 码元），优先保留派系前缀与核心词尾：
 *   - `詛咒黎明教團．戟兵` (maxLen=5) → `詛咒黎戟兵`
 *   - `卡蘭德的魔鏡` (maxLen=5) → `卡蘭德魔鏡`
 *   - `3x 神聖石` (maxLen=5) → `神聖石`
 *   - `咒逐者长斧手` (maxLen=5) → `咒逐长斧手`
 */
function compactSearchBody(raw: string, maxLen: number, isEn: boolean): string {
  const noQty = raw.replace(SEARCH_TAG_QTY_RE, '').trim()
  if (isEn) {
    const clean = noQty.replace(/[^A-Za-z0-9]/g, '')
    return clean.slice(0, maxLen)
  }
  const dotParts = noQty.split(/[．·•]/).map((p) => p.replace(SEARCH_TAG_STRIP_RE, '')).filter(Boolean)
  if (dotParts.length >= 2) {
    const tail = dotParts[dotParts.length - 1]
    const head = dotParts.slice(0, -1).join('')
    if (head.length + tail.length <= maxLen) return head + tail
    if (tail.length >= maxLen) return tail.slice(0, maxLen)
    return head.slice(0, maxLen - tail.length) + tail
  }
  let clean = noQty.replace(SEARCH_TAG_STRIP_RE, '')
  if (clean.length <= maxLen) return clean
  const dropped = clean.replace(/[的之]/g, '')
  if (dropped.length > 0) clean = dropped
  if (clean.length <= maxLen) return clean
  if (maxLen <= 2) return clean.slice(0, maxLen)
  const headLen = Math.min(2, maxLen - 1)
  const tailLen = maxLen - headLen
  return clean.slice(0, headLen) + clean.slice(clean.length - tailLen)
}

function clampSsoTag(raw: string): string {
  // 严格保证仅含 BMP 字符且 UTF-16 长度在 1..=7，适配 MSVC std::wstring SSO 零堆分配上限
  let out = ''
  for (const ch of raw) {
    if (ch.length !== 1) continue
    if (out.length >= 7) break
    out += ch
  }
  return out
}

/**
 * 为 PoE2 游戏内自带异界搜索框（「在此輸入搜尋」）生成紧凑标签表：
 *   - 收藏兵种（如 詛咒黎明教團．戟兵 / 咒逐者长斧手）→ `星詛咒黎戟兵招` / `星咒逐长斧手招`（支持搜 `戟兵`/`詛咒`/`星`/`星 招`/`招`）
 *   - 普通招募据点 → `<压缩兵种名>招`（支持搜任意兵种名或 `招`，绝不误命中 `星`）
 *   - T0/T1/自定义关注高价值藏身处 → `星神聖石藏` / `星魔血藏` / `星獵首藏`（支持搜 `神聖石`/`魔血`/`獵首`/`星`/`星 藏`）
 *   - 普通藏身处 → `<压缩奖励名>藏`（支持搜具体奖励或 `藏`，绝不误命中 `星`）
 *   - 英文客户端 → 收藏/高价值以 `#` 开头（`#Execra` / `#Magebl` / `#Divine`），普通不带 `#`。
 */
export function buildInGameSearchTags(
  catalog: AtlasNavCatalog,
  config: AtlasNavConfig,
  prices: DivinePriceLookup,
  lang: 'cn' | 'tw' | 'en'
): InGameSearchTags {
  const isEn = lang === 'en'
  const starredSet = new Set(normalizeTroopIds(config.starredTroops))
  const { searchBeam, selectedRecruitBeam, recruitBeam } = config.staticFallback
  const beamSet = new Set(searchBeam && !selectedRecruitBeam && !recruitBeam ? normalizeTroopIds(config.beamTroops) : [])
  const troopByRow = new Map<number, ConquerorsTroop>()
  for (const t of catalog.troops) troopByRow.set(t.rowIdx, t)

  const formatTroopTag = (troop: ConquerorsTroop): string => {
    const baseId = baseTroopId(troop.id, troop.tier)
    const isStarred = starredSet.has(baseId)
    const prefix = (beamSet.has(baseId) ? RECRUIT_BEAM_TOKEN : '') + (isStarred ? (isEn ? '#' : '星') : '')
    const rawName = troop.name[lang] || troop.name.en || troop.id
    if (isEn) {
      const body = compactSearchBody(rawName, 7 - prefix.length, true)
      return clampSsoTag(prefix + body)
    }
    const maxBody = 6 - prefix.length
    let body = compactSearchBody(rawName, maxBody, false)
    // 若简繁词形不同且能同时装进 SSO 预算（如 2 字短名），同时写入简繁提升双输入法命中率
    const altName = lang === 'tw' ? troop.name.cn : troop.name.tw
    if (altName && altName !== rawName) {
      const altClean = compactSearchBody(altName, maxBody, false)
      if (altClean && altClean !== body && body.length + altClean.length <= maxBody) {
        body = body + altClean
      }
    }
    return clampSsoTag(`${prefix}${body}招`)
  }

  const recruitByTroopId: Record<string, string> = {}
  for (const t of catalog.troops) {
    const tag = formatTroopTag(t)
    if (tag) recruitByTroopId[t.id] = tag
  }

  const recruitByRow: Record<number, string> = {}
  for (const r of catalog.recruits) {
    const troop = troopByRow.get(r.troopRow)
    if (!troop) continue
    const tag = recruitByTroopId[troop.id]
    if (tag) recruitByRow[r.rowIdx] = tag
  }

  const rewardById: Record<string, string> = {}
  for (const rw of catalog.hideoutRewards) {
    const evalRes = evaluateHideoutReward(rw, rw.name.en, prices, config)
    const isHigh = evalRes.tier === 't0' || evalRes.tier === 't1'
    const rawName = rw.name[lang] || rw.name.en || rw.id
    let tag: string
    if (isEn) {
      const body = compactSearchBody(rawName, isHigh ? 6 : 7, true)
      tag = clampSsoTag(isHigh ? `#${body}` : body)
    } else {
      const maxBody = isHigh ? 5 : 6
      let body = compactSearchBody(rawName, maxBody, false)
      const altName = lang === 'tw' ? rw.name.cn : rw.name.tw
      if (altName && altName !== rawName) {
        const altClean = compactSearchBody(altName, maxBody, false)
        if (altClean && altClean !== body && body.length + altClean.length <= maxBody) {
          body = body + altClean
        }
      }
      tag = clampSsoTag(isHigh ? `星${body}藏` : `${body}藏`)
    }
    if (tag) rewardById[rw.id] = tag
  }

  return { recruitByRow, recruitByTroopId, rewardById }
}

/** 为 PoE2 原生书签生成清晰可读的短标签（≤22 字符，自动附带神圣石估值或兵种品级）。 */
export function buildAtlasBookmarkLabel(match: AtlasSearchMatch, lang: 'cn' | 'tw' | 'en'): string {
  const cleanTitle = match.title.replace(/[\r\n\t]+/g, ' ').trim()
  if (match.matchKind === 'hideout') {
    const suffix = match.divineValue != null ? ` ~${match.divineValue}D` : match.beamTier === 't0' ? ' [T0]' : ''
    const baseMax = Math.max(4, 22 - suffix.length)
    return `${cleanTitle.slice(0, baseMax)}${suffix}`.trim()
  }
  if (match.matchKind === 'recruit') {
    const compact = cleanTitle.replace(/\s+\[/, '[')
    if (compact.length <= 22) return compact
    const dotIdx = Math.max(compact.lastIndexOf('．'), compact.lastIndexOf('·'))
    if (dotIdx > 0 && dotIdx + 1 < compact.length) {
      return compact.slice(dotIdx + 1).slice(0, 22)
    }
    return compact.slice(0, 22)
  }
  const fallback = lang === 'en' ? 'Atlas Pin' : '异界标记'
  return (cleanTitle || fallback).slice(0, 22)
}

/**
 * 筛选批量自动加书签的目标队列：
 *   - 搜索框有输入时使用当前 searchMatches；空搜索时按优先级取 T0 → T1 藏身处 → 收藏兵种；
 *   - 自动跳过已有书签、异界起点（origin 与 PoE2 固定起点 8,7）并严格截断到剩余 16 书签配额。
 */
export function selectBatchBookmarkTargets(
  snap: Pick<
    AtlasNavSnapshot,
    'searchQuery' | 'searchMatches' | 'highValueHideouts' | 'starredRecruits' | 'bookmarks' | 'origin' | 'lang'
  >
): AtlasBookmarkTarget[] {
  const limit = ATLAS_BOOKMARK_LIMIT
  const existing = new Set(snap.bookmarks.map((b) => b.nodeKey))
  const remaining = Math.max(0, limit - existing.size)
  if (remaining === 0) return []

  const source = snap.searchQuery.trim()
    ? snap.searchMatches
    : [...snap.highValueHideouts, ...snap.starredRecruits]

  const out: AtlasBookmarkTarget[] = []
  const seen = new Set<string>()
  for (const m of source) {
    if (out.length >= remaining) break
    if (seen.has(m.nodeKey) || existing.has(m.nodeKey)) continue
    if (m.nodeKey === snap.origin.nodeKey || (m.gridX === 8 && m.gridY === 7)) continue
    seen.add(m.nodeKey)
    out.push({
      worldX: m.worldX,
      worldY: m.worldY,
      gridX: m.gridX,
      gridY: m.gridY,
      nodeKey: m.nodeKey,
      label: buildAtlasBookmarkLabel(m, snap.lang)
    })
  }
  return out
}

/** 构造用于 POT_SHOT 视觉验证与离线体验的 5 区块仿真异界图（真实兵种行号 + 真实藏身处奖励 ID） */
export function buildDemoAtlasGraph(catalog: AtlasNavCatalog): {
  nodes: AtlasNodeRecord[]
  edges: [string, string][]
  viewport: AtlasViewport
  bookmarks: AtlasBookmarkEntry[]
} {
  const findRecruitRow = (baseId: string, tier: TroopTier): number | null => {
    const troop = catalog.troops.find((t) => baseTroopId(t.id, t.tier) === baseId && t.tier === tier)
    if (!troop) return null
    return catalog.recruits.find((r) => r.troopRow === troop.rowIdx)?.rowIdx ?? null
  }
  const exBasic = findRecruitRow('Vampire/ExecratusSpear', 'basic') ?? 43
  const exVet = findRecruitRow('Vampire/ExecratusSpear', 'veteran') ?? 100
  const exElite = findRecruitRow('Vampire/ExecratusSpear', 'elite') ?? 101
  const seraph = findRecruitRow('Ezomyte/CountessDreamAngel', 'elite') ?? 0
  const now = Date.now()

  const mk = (
    gx: number,
    gy: number,
    wx: number,
    wy: number,
    areaId: string,
    name: string,
    extra: Partial<AtlasNodeRecord> = {}
  ): AtlasNodeRecord => ({
    key: gridKey(gx, gy),
    gridX: gx,
    gridY: gy,
    worldX: wx,
    worldY: wy,
    worldZ: 0,
    loaded: wx >= 2900 && wy <= 1150,
    screenX: wx >= 2900 && wy <= 1150 ? 720 + (wx - 3560) * 1.15 : null,
    screenY: wx >= 2900 && wy <= 1150 ? 450 + (wy - 620) * 1.15 : null,
    areaId,
    name,
    biome: 0,
    accessible: false,
    completed: false,
    failed: false,
    kind: classifyNodeKind(areaId),
    lastSeenAt: now,
    ...extra
  })

  const nodes: AtlasNodeRecord[] = [
    // 中央主区块（以高地神塔庇护所 G_Endgame_Town 作为 (0, 0) 零点坐标）
    mk(0, 0, 2200, 1500, 'G_Endgame_Town', '高地神塔庇护所', { accessible: true, completed: true }),
    mk(-2, -1, 2020, 1440, 'MapRiverside', '河畔', { accessible: true }),
    mk(2, -1, 2380, 1430, 'MapHiddenGrotto', '隐蔽洞穴', { accessible: true }),
    mk(-4, -2, 1890, 1360, 'Conquerors_Endgame_Recruit', '招募据点', { accessible: true, recruitRow: exVet, recruitUnits: 5 }),
    mk(4, 1, 2500, 1560, 'PlayerAtlasHideout', '玩家藏身处', { hideoutRewardId: 'CurrencyModValuesx3', hideoutRewardName: '3x Divine Orb', hideoutScarce: true }),

    // 西北艾茲麥孤岛
    mk(-42, -30, 640, 690, 'MapSteppe', '霜原', { accessible: true }),
    mk(-40, -32, 780, 610, 'MapFortress', '堡垒'),
    mk(-38, -34, 920, 560, 'PlayerAtlasHideout', '玩家藏身处', { hideoutRewardId: 'Headhunter', hideoutRewardName: 'Headhunter', hideoutScarce: true }),
    mk(-39, -28, 860, 740, 'Conquerors_Endgame_Recruit', '招募据点', { recruitRow: seraph, recruitUnits: 2 }),
    mk(-44, -34, 580, 530, 'Conquerors_Endgame_Recruit', '招募据点', { recruitRow: exBasic, recruitUnits: 4 }),
    mk(-36, -31, 1020, 660, 'Conquerors_Castle_Ezomyte', '拉斯迈尔城堡'),

    // 东北桑古爾孤岛（当前视口所在）
    mk(40, -30, 3260, 680, 'MapBloodwood', '血雾营地', { accessible: true }),
    mk(43, -32, 3440, 630, 'MapVaalTemple', '废墟神殿'),
    mk(46, -34, 3720, 600, 'Conquerors_Endgame_Recruit', '招募据点', { recruitRow: exElite, recruitUnits: 6 }),
    mk(44, -27, 3510, 760, 'PlayerAtlasHideout', '玩家藏身处', { hideoutRewardId: 'Mageblood', hideoutRewardName: 'Mageblood', hideoutScarce: true }),
    mk(49, -30, 3860, 700, 'Conquerors_Castle_Vampire', '冰封之湖'),

    // 西南卡魯群岛
    mk(-42, 32, 640, 2360, 'MapCove', '潮汐湾', { accessible: true }),
    mk(-39, 30, 790, 2290, 'MapJungle', '翠玉林地'),
    mk(-36, 29, 950, 2260, 'Conquerors_Endgame_Recruit', '招募据点', { recruitRow: exVet, recruitUnits: 4 }),
    mk(-38, 35, 850, 2450, 'PlayerAtlasHideout', '玩家藏身处', { hideoutRewardId: 'CurrencyDuplicatex1', hideoutRewardName: 'Mirror of Kalandra', hideoutScarce: true }),
    mk(-34, 33, 1050, 2380, 'Conquerors_Castle_Karui', '莫鲁科亚城堡'),

    // 东南馬拉克斯荒漠
    mk(40, 30, 3320, 2340, 'MapOasis', '沙丘营地', { accessible: true }),
    mk(43, 28, 3480, 2270, 'MapCanyon', '烈日峡谷'),
    mk(46, 27, 3660, 2240, 'PlayerAtlasHideout', '玩家藏身处', { hideoutRewardId: 'CurrencyModValuesx5', hideoutRewardName: '5x Divine Orb', hideoutScarce: true }),
    mk(44, 33, 3580, 2430, 'Conquerors_Endgame_Recruit', '招募据点', { recruitRow: exElite, recruitUnits: 3 }),
    mk(48, 31, 3790, 2370, 'Conquerors_Castle_Maraketh', '拉扎林城堡')
  ]

  const edges: [string, string][] = [
    ['0,0', '-2,-1'], ['-2,-1', '-4,-2'], ['0,0', '2,-1'], ['2,-1', '4,1'],
    ['-42,-30', '-40,-32'], ['-40,-32', '-38,-34'], ['-40,-32', '-39,-28'], ['-42,-30', '-44,-34'], ['-38,-34', '-36,-31'],
    ['40,-30', '43,-32'], ['43,-32', '46,-34'], ['40,-30', '44,-27'], ['43,-32', '44,-27'], ['46,-34', '49,-30'], ['44,-27', '49,-30'],
    ['-42,32', '-39,30'], ['-39,30', '-36,29'], ['-39,30', '-38,35'], ['-36,29', '-34,33'],
    ['40,30', '43,28'], ['43,28', '46,27'], ['43,28', '44,33'], ['46,27', '48,31']
  ]

  const bookmarks: AtlasBookmarkEntry[] = [
    { gridX: 44, gridY: -27, nodeKey: gridKey(44, -27), label: '魔血 ~185D', icon: 0 },
    { gridX: 46, gridY: -34, nodeKey: gridKey(46, -34), label: '咒逐者长斧手[精英]', icon: 0 }
  ]

  return {
    nodes,
    edges,
    viewport: { centerX: 3560, centerY: 620, worldWidth: 1120, worldHeight: 680, screenW: 1440, screenH: 900 },
    bookmarks
  }
}
