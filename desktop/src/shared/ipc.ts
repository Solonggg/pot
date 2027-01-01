/**
 * IPC 通道契约：main 与 renderer 之间的唯一类型来源
 * author: wangjie
 */

/** 窗口控制动作 */
export type WindowAction = 'minimize' | 'maximize' | 'close'

/** HUD 内可点击区域，坐标相对窗口内容区，以 CSS 像素计。 */
export interface AtlasHudRegion {
  left: number
  top: number
  right: number
  bottom: number
}

/** 游戏前台时，Windows 在同一 HUD 内收到的左键按下和松开。坐标为 CSS 像素。 */
export interface AtlasHudClick {
  down: number
  up: number
  x: number
  y: number
  endX: number
  endY: number
}

export type AtlasHudDrag = AtlasHudClick & { phase: 'start' | 'move' | 'end' }

/** IPC 通道名（集中定义，禁止散落字符串） */
export const IPC = {
  windowAction: 'window:action',
  regexPresetsList: 'regexPresets:list',
  regexPresetsSave: 'regexPresets:save',
  regexPresetsRemove: 'regexPresets:remove',
  patchesList: 'patches:list',
  patchesRefresh: 'patches:refresh',
  patchesTranslate: 'patches:translate',
  pricesMeta: 'prices:meta',
  pricesList: 'prices:list',
  pricesSync: 'prices:sync',
  pricesSyncStatus: 'prices:syncStatus',
  pricesSynced: 'prices:synced',
  pricesLeagueChanged: 'prices:league-changed',
  pricesCurrencyDetails: 'prices:currencyDetails',
  pricesUniqueDetails: 'prices:uniqueDetails',
  settingsGet: 'settings:get',
  settingsSave: 'settings:save',
  gameData: 'game:data',
  gameDetectPath: 'game:detect-path',
  gameBrowsePath: 'game:browse-path',
  gameBrowseFont: 'game:browse-font',
  gamefilesStatus: 'gamefiles:status',
  gamefilesApply: 'gamefiles:apply',
  gamefilesRestore: 'gamefiles:restore',
  gamefilesFxSkills: 'gamefiles:fxSkills',
  gamefilesFxDims: 'gamefiles:fxDims',
  gamefilesFxDimsSync: 'gamefiles:fxDimsSync',
  gamefilesFxGemDetails: 'gamefiles:fxGemDetails',
  gamefilesItemDetails: 'gamefiles:itemDetails',
  gamefilesUniqueDetails: 'gamefiles:uniqueDetails',
  gamefilesProgress: 'gamefiles:progress',
  datasyncRun: 'datasync:run',
  datasyncStatus: 'datasync:status',
  datasyncCheckManifest: 'datasync:checkManifest',
  datasyncApplyManifest: 'datasync:applyManifest',
  datasyncProgress: 'datasync:progress',
  datasyncChanged: 'datasync:changed',
  filterStatus: 'filter:status',
  filterCatalog: 'filter:catalog',
  filterApply: 'filter:apply',
  filterRemove: 'filter:remove',
  filterSound: 'filter:sound',
  filterPreview: 'filter:preview',
  filterRebalanceByPrices: 'filter:rebalanceByPrices',
  navStatus: 'nav:status',
  navOpen: 'nav:open',
  navClose: 'nav:close',
  navToggle: 'nav:toggle',
  navSetOptions: 'nav:set-options',
  navBrowseLog: 'nav:browse-log',
  navState: 'nav:state',
  buildsState: 'builds:state',
  buildsSaveState: 'builds:saveState',
  buildsPrices: 'builds:prices',
  buildsImportPob: 'builds:importPob',
  buildsExportIngame: 'builds:exportIngame',
  buildsOpenExternal: 'builds:openExternal',
  workshopState: 'workshop:state',
  workshopSaveState: 'workshop:saveState',
  workshopFetchTradePrice: 'workshop:fetchTradePrice',
  workshopOpenTradeUrl: 'workshop:openTradeUrl',
  workshopHudStatus: 'workshop:hudStatus',
  workshopHudOpen: 'workshop:hudOpen',
  workshopHudClose: 'workshop:hudClose',
  workshopHudToggle: 'workshop:hudToggle',
  workshopHudSetSession: 'workshop:hudSetSession',
  workshopHudSetPrefs: 'workshop:hudSetPrefs',
  workshopReadClipboard: 'workshop:readClipboard',
  workshopHudState: 'workshop:hudState',
  atlasNavStatus: 'atlasNav:status',
  atlasNavSyncCastles: 'atlasNav:syncCastles',
  atlasNavSetCastleMarked: 'atlasNav:setCastleMarked',
  atlasNavCastleMarked: 'atlasNav:castleMarked',
  atlasNavOpenHud: 'atlasNav:openHud',
  atlasNavCloseHud: 'atlasNav:closeHud',
  atlasNavToggleHud: 'atlasNav:toggleHud',
  atlasNavZoom: 'atlasNav:zoom',
  atlasNavStep: 'atlasNav:step',
  atlasNavJump: 'atlasNav:jump',
  atlasNavJumpProgress: 'atlasNav:jumpProgress',
  atlasNavAbortJump: 'atlasNav:abortJump',
  atlasNavClearCache: 'atlasNav:clearCache',
  atlasNavSetRegions: 'atlasNav:setRegions',
  atlasNavHudClick: 'atlasNav:hudClick',
  atlasNavEditing: 'atlasNav:editing',
  atlasNavViewport: 'atlasNav:viewport',
  atlasNavHudDrag: 'atlasNav:hudDrag',
  atlasNavState: 'atlasNav:state',
  priceCheckStatus: 'priceCheck:status',
  priceCheckCatalog: 'priceCheck:catalog',
  priceCheckSyncCatalog: 'priceCheck:syncCatalog',
  priceCheckSearch: 'priceCheck:search',
  priceCheckLocalEstimate: 'priceCheck:localEstimate',
  priceCheckOpenWeb: 'priceCheck:openWeb',
  priceCheckOpenOverlay: 'priceCheck:openOverlay',
  priceCheckCloseOverlay: 'priceCheck:closeOverlay',
  priceCheckSetPinned: 'priceCheck:setPinned',
  priceCheckScanClipboard: 'priceCheck:scanClipboard',
  priceCheckOverlayState: 'priceCheck:overlayState'
} as const

/** 图内开荒导航 HUD 状态快照（main 推送给主窗口与 HUD 浮窗）。 */
export interface NavHudState {
  open: boolean
  clickThrough: boolean
  opacity: number
  logPath: string
  logExists: boolean
  /** 最近一次从 Client.txt 捕获到的原始区域名（未捕获为 null） */
  detectedZone: string | null
  /** 当前展示的战役区域 areaId（自动匹配或用户手动快选；null 表示未知/待进入战役图） */
  areaId: string | null
  lang: 'cn' | 'tw' | 'en'
}

export interface NavHudUpdate {
  clickThrough?: boolean
  opacity?: number
  areaId?: string | null
  logPathOverride?: string
}

/** 运行时数据同步进度事件（modifier 按端点/写入；craft 按类别页；gamedetails 按 gems/currency/unique/assets/write）。 */
export interface DataSyncProgress {
  domain: string
  phase: string
  done?: number
  total?: number
}

/** 单同步域状态记录（上次同步时刻 / 上次错误）。 */
export interface DataSyncDomainStatus {
  lastSyncAt: string
  lastError?: string
}

/** datasync:run 结果。 */
export interface DataSyncRunResult {
  ok: boolean
  error?: string
}

/** GitHub Manifest 检查结果（不触发下载，仅比对版本号与 schema 兼容性）。 */
export interface ManifestCheckResult {
  ok: boolean
  error?: string
  localGameVersion?: string
  localDataRev?: string
  localSchemaVersion?: number
  remoteGameVersion?: string
  remoteDataRev?: string
  remoteSchemaVersion?: number
  hasUpdate?: boolean
  schemaCompatible?: boolean
  dbSize?: number
}

/** GitHub Manifest 热更新应用结果。 */
export interface ManifestApplyResult {
  ok: boolean
  error?: string
  dataRev?: string
  gameVersion?: string
  assetsUpdated?: number
}

import type { RegexPreset } from './regex-presets'
import type { PatchEntry } from './patches'
import type { AppSettings, GamePathCandidate } from './auth'
import type { PriceCategory, PriceLeague, PriceSnapshot, PriceKind } from './prices'
import type { GameData } from './gamedb/types'
import type {
  ApplyRequest,
  CurrencyDetails,
  FontFileInspectResult,
  UniqueDetails,
  FxDimsResult,
  FxDimsSyncResult,
  FxGemDetails,
  FxSkillEntry,
  ItemDetails,
  UniqueEntries,
  GamePatchResult,
  GamePatchStatus,
  ProgressEvent,
  RestoreDomain
} from './gamefiles'
import type {
  BuildExportResult,
  BuildPriceIndex,
  BuildUserState,
  PobImportResult,
  PoE2BuildFile
} from './builds/types'
import type {
  CraftHudPrefs,
  CraftHudSession,
  CraftHudStateSnapshot,
  WorkshopPersistedState,
  WorkshopTradePriceResult
} from './workshop'
import type { TradeQueryRequest } from './craft-solver/workshop/trade-query'
import type {
  AtlasJumpRequest,
  AtlasNavSnapshot,
} from './atlas-nav'
import type {
  PriceCheckCatalog,
  PriceCheckCatalogStatus,
  PriceCheckLocalEstimate,
  PriceCheckOverlaySnapshot,
  PriceCheckQueryInput,
  PriceCheckSearchResult
} from './price-check/types'
import type {
  FilterCatalogItem,
  FilterPreviewResult,
  FilterRebalanceResult,
  ItemFilterApplyResult,
  ItemFilterConfig,
  ItemFilterStatus,
  ProfileId
} from './filter/model'

export type AtlasJumpProgress = Pick<AtlasNavSnapshot, 'jumpState' | 'jumpMessage'>

/** preload 暴露给 renderer 的 API 形状 */
export interface PotApi {
  platform: NodeJS.Platform
  /** 引导序取全量游戏数据（词库 + 做装），main 单例组装 */
  gameData(): Promise<GameData>
  window: {
    action(action: WindowAction): void
  }
  regexPresets: {
    list(): Promise<RegexPreset[]>
    save(entry: RegexPreset): Promise<RegexPreset>
    remove(id: string): Promise<void>
  }
  patches: {
    list(): Promise<PatchEntry[]>
    refresh(): Promise<{ ok: boolean; fresh: number; patches: PatchEntry[]; error?: string }>
    /** 调本地 CLI 翻译指定公告（翻译器取自设置），返回带译文的条目或错误 */
    translate(threadId: string): Promise<{ ok: boolean; entry?: PatchEntry; error?: string }>
  }
  prices: {
    meta(): Promise<{ leagues: PriceLeague[]; currency: PriceCategory[]; unique: PriceCategory[] }>
    list(league: string, kind: PriceKind, category: string): Promise<PriceSnapshot>
    /** 手动触发一次全量后台同步（走同一单飞），完成后返回缓存的 syncedAt */
    sync(league: string): Promise<{ syncedAt: string; league: string }>
    /** 读持久缓存的上次全量同步时刻（供设置页数据同步区显示；无缓存返回 null，不触发网络） */
    syncStatus(): Promise<{ syncedAt: string | null; league: string | null }>
    /** 全局联盟变更：main 对新联盟触发一次后台同步（不等待结果） */
    leagueChanged(league: string): void
    /** 读 game.db currency_detail 表（通货悬浮详情，供 PricesView tooltip 使用；缺数据返回空表） */
    currencyDetails(): Promise<CurrencyDetails>
    /** 读 game.db unique_detail 表（暗金悬浮详情，供 PricesView tooltip 使用；缺数据返回空表） */
    uniqueDetails(): Promise<UniqueDetails>
    /** 订阅后台全量物价同步完成通知，及时刷新 meta 与列表（返回取消订阅函数） */
    onSynced?(cb: (info: { syncedAt: string; league: string }) => void): () => void
  }
  settings: {
    get(): Promise<AppSettings>
    save(s: AppSettings): Promise<AppSettings>
  }
  game: {
    /** 自动探测游戏安装路径候选（Steam / 官方独立），非 win32 返回空数组 */
    detectPath(): Promise<GamePathCandidate[]>
    /** 弹目录选择框浏览游戏安装目录，取消返回 null，选中则按启发式分类并校验 exe */
    browsePath(): Promise<GamePathCandidate | null>
    /** 弹文件选择框挑选本地 .ttf/.otf 字体并校验字体族名与繁中覆盖率，取消返回 null */
    browseFont(): Promise<FontFileInspectResult | null>
  }
  /** 汉化补丁 + 特效屏蔽（一次写回；进度经 onProgress 推送） */
  gamefiles: {
    status(): Promise<GamePatchStatus>
    /** 汉化 + 特效合并为一次写回 */
    apply(req: ApplyRequest): Promise<GamePatchResult>
    /** 还原：传 domain 只撤该域（另一页补丁重建保留）；缺省整体还原到官方原始。 */
    restore(domain?: RestoreDomain): Promise<GamePatchResult>
    /** 读 game.db fx_skill 表（技能定向屏蔽列表） */
    fxSkills(): Promise<FxSkillEntry[]>
    /** 只读本地维度缓存（绝不哈希、绝不扫描；无缓存返回空表），供特效页瞬时渲染与设置页读上次同步时刻 */
    fxDims(): Promise<FxDimsResult>
    /** 主动扫描并重建维度缓存（设置页「特效分类」触发；无 gamePath 返回 error='no-game-path'） */
    fxDimsSync(): Promise<FxDimsSyncResult>
    /** 读 game.db fx_gem_detail 表（宝石悬浮详情，供技能网格 tooltip 使用） */
    fxGemDetails(): Promise<FxGemDetails>
    /** 读 game.db item_detail 表（基础物品详情，供物品网格 tooltip 使用） */
    itemDetails(): Promise<ItemDetails>
    /** 读 game.db unique_detail 表（传奇详情，供物品页传奇分组网格 + 暗金 tooltip 使用） */
    uniqueDetails(): Promise<UniqueEntries>
    /** 订阅应用进度（四阶段），返回取消订阅函数 */
    onProgress(cb: (ev: ProgressEvent) => void): () => void
  }
  /** 物品过滤器：状态、物品名目录、写入 / 移除 Pot 过滤器文件、语音试听、预览与按物价重排 */
  filter: {
    status(): Promise<ItemFilterStatus>
    catalog(): Promise<FilterCatalogItem[]>
    apply(): Promise<ItemFilterApplyResult>
    remove(): Promise<ItemFilterApplyResult>
    /** 读语音包里的一个文件，返回 data URL；不存在返回 null */
    sound(pack: string, file: string): Promise<string | null>
    /** 预览指定阶段的生成 .filter 文本与校验告警 */
    preview(profile: ProfileId, config?: ItemFilterConfig): Promise<FilterPreviewResult>
    /** 基于本地 poe.ninja 实时物价缓存重排全部可交易分档组 */
    rebalanceByPrices(keepManual?: boolean): Promise<FilterRebalanceResult>
  }
  /** 应用内数据同步（modifier 词库 / craft 做装 / gamedetails 技能通货暗金详情；prices/patches 走各自既有通道） */
  datasync: {
    /** 执行指定域同步（'modifier' | 'craft' | 'gamedetails'），resolve { ok, error? }；同一时刻仅一个任务，重复触发返回进行中错误 */
    run(domain: string): Promise<DataSyncRunResult>
    /** 读各域上次同步时刻 / 上次错误（不触发同步） */
    status(): Promise<Record<string, DataSyncDomainStatus>>
    /** 检查 GitHub 仓库最新 data-manifest.json（只读检查，不下载大文件） */
    checkManifest(): Promise<ManifestCheckResult>
    /** 手动拉取 GitHub 最新 game.db 与差量图标并校验后原子热切换 */
    applyManifest(): Promise<ManifestApplyResult>
    /** 订阅同步进度，返回取消订阅函数 */
    onProgress(cb: (ev: DataSyncProgress) => void): () => void
    /** 订阅「同步完成、生效库已换新」通知（渲染层可据此按需刷新），返回取消订阅函数 */
    onChanged(cb: (domain: string) => void): () => void
  }
  /** 图内开荒导航 HUD（零读内存） */
  nav: {
    status(): Promise<NavHudState>
    open(): Promise<NavHudState>
    close(): Promise<NavHudState>
    toggle(): Promise<NavHudState>
    setOptions(patch: NavHudUpdate): Promise<NavHudState>
    browseLog(): Promise<string | null>
    onState(cb: (state: NavHudState) => void): () => void
  }
  /** 热门 Build：收藏/进度/个人 PoB2 导入、本地实时暗金估价、游戏内 .build 导出 */
  builds: {
    state(): Promise<BuildUserState>
    saveState(state: BuildUserState): Promise<BuildUserState>
    prices(league?: string): Promise<BuildPriceIndex>
    importPob(input: string, customName?: string): Promise<PobImportResult>
    exportIngame(file: PoE2BuildFile, opts?: { slug?: string; askPath?: boolean }): Promise<BuildExportResult>
    openExternal(url: string): Promise<{ ok: boolean; error?: string }>
  }
  /** 做装工坊：实盘账本、估价记忆、双向官方 trade2 查价、独立实操做装 HUD 与剪贴板单次读取 */
  workshop: {
    state(): Promise<WorkshopPersistedState>
    saveState(state: WorkshopPersistedState): Promise<WorkshopPersistedState>
    fetchTradePrice(req: TradeQueryRequest, divinePriceEx: number): Promise<WorkshopTradePriceResult>
    openTradeUrl(url: string): Promise<{ ok: boolean; error?: string }>
    hudStatus(): Promise<CraftHudStateSnapshot>
    hudOpen(session?: CraftHudSession): Promise<CraftHudStateSnapshot>
    hudClose(): Promise<CraftHudStateSnapshot>
    hudToggle(session?: CraftHudSession): Promise<CraftHudStateSnapshot>
    hudSetSession(session: CraftHudSession): Promise<CraftHudStateSnapshot>
    hudSetPrefs(patch: Partial<CraftHudPrefs>): Promise<CraftHudStateSnapshot>
    readClipboard(): Promise<{ text: string; scannedAt: string }>
    onHudState(cb: (state: CraftHudStateSnapshot) => void): () => void
  }
  /** 异界导航：全局小地图、跨区块跳转、招募兵种搜索与高价值藏身处 HUD */
  atlasNav: {
    status(): Promise<AtlasNavSnapshot>
    syncCastles(): Promise<void>
    setCastleMarked(league: string, index: number, marked: boolean): Promise<boolean>
    onCastleMarked(cb: (league: string, index: number, marked: boolean) => void): () => void
    openHud(): Promise<AtlasNavSnapshot>
    closeHud(): Promise<AtlasNavSnapshot>
    toggleHud(): Promise<AtlasNavSnapshot>
    onZoom(cb: () => void): () => void
    onStep(cb: (delta: 1 | -1) => void): () => void
    jump(req: AtlasJumpRequest): Promise<void>
    abortJump(): Promise<void>
    onJumpProgress(cb: (progress: AtlasJumpProgress) => void): () => void
    clearCache(): Promise<AtlasNavSnapshot>
    /** 仅 HUD 调用。上报实际可点击面板，放大模式上报全屏遮罩。 */
    setRegions(regions: AtlasHudRegion[]): void
    setEditing(editing: boolean): void
    onViewport(cb: (viewport: AtlasNavSnapshot['viewport']) => void): () => void
    onHudDrag(cb: (drag: AtlasHudDrag | null) => void): () => void
    onHudClick(cb: (click: AtlasHudClick) => void): () => void
    onState(cb: (state: AtlasNavSnapshot) => void): () => void
  }
  /** 快捷键浮窗查价器：实时官方 trade2 精准查价、三语词库同步与游戏前置浮窗 */
  priceCheck: {
    status(): Promise<PriceCheckOverlaySnapshot>
    catalog(): Promise<PriceCheckCatalog>
    syncCatalog(): Promise<{ ok: boolean; status: PriceCheckCatalogStatus; error?: string }>
    search(input: PriceCheckQueryInput): Promise<PriceCheckSearchResult>
    localEstimate(opts: { league: string; nameEn: string | null; baseTypeEn: string | null; rarity: string; gemLevel?: number | null }): Promise<PriceCheckLocalEstimate | null>
    openWeb(url: string): Promise<{ ok: boolean; error?: string }>
    openOverlay(opts?: { rawText?: string; pinned?: boolean }): Promise<PriceCheckOverlaySnapshot>
    closeOverlay(): Promise<PriceCheckOverlaySnapshot>
    setPinned(pinned: boolean): Promise<PriceCheckOverlaySnapshot>
    scanClipboard(opts?: { openOverlay?: boolean; pinned?: boolean }): Promise<PriceCheckOverlaySnapshot>
    onOverlayState(cb: (state: PriceCheckOverlaySnapshot) => void): () => void
  }
}
