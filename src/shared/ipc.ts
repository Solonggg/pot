/**
 * IPC 通道契约：main 与 renderer 之间的唯一类型来源
 * author: wangjie
 */

/** 窗口控制动作 */
export type WindowAction = 'minimize' | 'maximize' | 'close'

/** IPC 通道名（集中定义，禁止散落字符串） */
export const IPC = {
  windowAction: 'window:action',
  windowIsMaximized: 'window:is-maximized',
  tradeSearch: 'trade:search',
  tradeFetchMore: 'trade:fetch-more',
  tradeRateSnapshot: 'trade:rate-snapshot',
  favList: 'fav:list',
  favAdd: 'fav:add',
  favRemove: 'fav:remove',
  atlasList: 'atlas:list',
  atlasSave: 'atlas:save',
  atlasRemove: 'atlas:remove',
  regexPresetsList: 'regexPresets:list',
  regexPresetsSave: 'regexPresets:save',
  regexPresetsRemove: 'regexPresets:remove',
  modOverridesList: 'mod:overrides-list',
  modOverrideSave: 'mod:override-save',
  modOverrideRemove: 'mod:override-remove',
  l10nUserList: 'l10n:user-list',
  l10nUserSave: 'l10n:user-save',
  l10nUserRemove: 'l10n:user-remove',
  l10nScan: 'l10n:scan',
  l10nScanCached: 'l10n:scan-cached',
  patchesList: 'patches:list',
  patchesRefresh: 'patches:refresh',
  patchesTranslate: 'patches:translate',
  pricesMeta: 'prices:meta',
  pricesList: 'prices:list',
  pricesSync: 'prices:sync',
  pricesSyncStatus: 'prices:syncStatus',
  pricesLeagueChanged: 'prices:league-changed',
  pricesCurrencyDetails: 'prices:currencyDetails',
  pricesUniqueDetails: 'prices:uniqueDetails',
  settingsGet: 'settings:get',
  settingsSave: 'settings:save',
  gameData: 'game:data',
  gameHandoff: 'game:handoff',
  gameDetectPath: 'game:detect-path',
  gameBrowsePath: 'game:browse-path',
  overlayState: 'overlay:state',
  overlayHide: 'overlay:hide',
  regexQuickHide: 'regexQuick:hide',
  regexQuickCopy: 'regexQuick:copy',
  historyList: 'history:list',
  historyAdd: 'history:add',
  historyRemove: 'history:remove',
  authLogin: 'auth:login',
  authStatus: 'auth:status',
  authLogout: 'auth:logout',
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
  datasyncProgress: 'datasync:progress',
  datasyncChanged: 'datasync:changed'
} as const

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

import type { SearchPayload, SearchResult, RateLimitSnapshot, TradeItem } from './trade'
import type { FavoriteEntry } from './favorites'
import type { AtlasStrategy } from './atlas'
import type { RegexPreset } from './regex-presets'
import type { ModifierOverride } from './modifier'
import type { L10nScanResponse, L10nScanResult, L10nUserOverride } from './l10n'
import type { PatchEntry } from './patches'
import type { AppSettings, HandoffResult, AuthStatus, GamePathCandidate } from './auth'
import type { HistoryEntry } from './history'
import type { PriceCategory, PriceLeague, PriceSnapshot, PriceKind } from './prices'
import type { GameData } from './gamedb/types'
import type {
  ApplyRequest,
  CurrencyDetails,
  UniqueDetails,
  FxDimsResult,
  FxDimsSyncResult,
  FxGemDetails,
  FxSkillEntry,
  ItemDetails,
  UniqueEntries,
  GamePatchResult,
  GamePatchStatus,
  ProgressEvent
} from './gamefiles'

/** preload 暴露给 renderer 的 API 形状 */
export interface PotApi {
  platform: NodeJS.Platform
  /** 引导序取全量游戏数据（词库 + 做装），main 单例组装 */
  gameData(): Promise<GameData>
  window: {
    action(action: WindowAction): void
    isMaximized(): Promise<boolean>
  }
  trade: {
    search(league: string, payload: SearchPayload): Promise<SearchResult>
    /** 「加载更多」：对既有 queryId 续取一批结果 id（≤10/请求），不重新 search */
    fetchMore(queryId: string, ids: string[]): Promise<TradeItem[]>
    rateSnapshot(): Promise<{ search: RateLimitSnapshot; fetch: RateLimitSnapshot }>
  }
  favorites: {
    list(): Promise<FavoriteEntry[]>
    add(item: TradeItem, league: string): Promise<FavoriteEntry>
    remove(id: string): Promise<void>
  }
  atlas: {
    list(): Promise<AtlasStrategy[]>
    save(entry: AtlasStrategy): Promise<AtlasStrategy>
    remove(id: string): Promise<void>
  }
  regexPresets: {
    list(): Promise<RegexPreset[]>
    save(entry: RegexPreset): Promise<RegexPreset>
    remove(id: string): Promise<void>
  }
  modifier: {
    listOverrides(): Promise<ModifierOverride[]>
    saveOverride(entry: ModifierOverride): Promise<void>
    removeOverride(statId: string, textEn: string): Promise<void>
  }
  /** 语言工坊：用户校准存储 + 扫描游戏内未汉化（回退英文）文本 */
  l10n: {
    /** 读取全部用户校准（en 唯一键） */
    userList(): Promise<L10nUserOverride[]>
    /** 保存单条用户校准（按 en upsert） */
    userSave(entry: L10nUserOverride): Promise<void>
    /** 按 en 删除用户校准 */
    userRemove(en: string): Promise<void>
    /** 扫描未翻译文本（提取六表 + 全量官方 csd，聚合去重后落缓存并返回）；无 gamePath 返回错误码 */
    scan(): Promise<L10nScanResponse>
    /** 直接读上次扫描缓存（无则 null，不触发扫描） */
    scanCached(): Promise<L10nScanResult | null>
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
  }
  settings: {
    get(): Promise<AppSettings>
    save(s: AppSettings): Promise<AppSettings>
  }
  auth: {
    /** 调起官方网页登录窗，登录完成后抓 cookie 并返回登录态 */
    login(): Promise<AuthStatus>
    status(): Promise<AuthStatus>
    logout(): Promise<AuthStatus>
  }
  game: {
    handoff(whisper: string | null): Promise<HandoffResult>
    /** 自动探测游戏安装路径候选（Steam / 官方独立），非 win32 返回空数组 */
    detectPath(): Promise<GamePathCandidate[]>
    /** 弹目录选择框浏览游戏安装目录，取消返回 null，选中则按启发式分类并校验 exe */
    browsePath(): Promise<GamePathCandidate | null>
  }
  overlay: {
    /** 注册状态监听，返回取消订阅函数（组件卸载时调用以防监听器泄漏） */
    onState(cb: (state: unknown) => void): () => void
    hide(): void
  }
  /** 正则速取浮层：复制走 main 侧 clipboard（浮层未聚焦时 navigator.clipboard 不可用） */
  regexQuick: {
    copy(text: string): void
    hide(): void
  }
  history: {
    list(): Promise<HistoryEntry[]>
    add(entry: { league: string; payload: import('./trade').SearchPayload; summary: string }): Promise<HistoryEntry>
    remove(id: string): Promise<void>
  }
  /** 汉化补丁 + 特效屏蔽（一次写回；进度经 onProgress 推送） */
  gamefiles: {
    status(): Promise<GamePatchStatus>
    /** 汉化 + 特效合并为一次写回 */
    apply(req: ApplyRequest): Promise<GamePatchResult>
    /** 还原：传 domain 只撤该域（另一页补丁重建保留）；缺省整体还原到官方原始。 */
    restore(domain?: 'l10n' | 'fx'): Promise<GamePatchResult>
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
  /** 应用内数据同步（modifier 词库 / craft 做装 / gamedetails 技能通货暗金详情；prices/patches 走各自既有通道） */
  datasync: {
    /** 执行指定域同步（'modifier' | 'craft' | 'gamedetails'），resolve { ok, error? }；同一时刻仅一个任务，重复触发返回进行中错误 */
    run(domain: string): Promise<DataSyncRunResult>
    /** 读各域上次同步时刻 / 上次错误（不触发同步） */
    status(): Promise<Record<string, DataSyncDomainStatus>>
    /** 订阅同步进度，返回取消订阅函数 */
    onProgress(cb: (ev: DataSyncProgress) => void): () => void
    /** 订阅「同步完成、生效库已换新」通知（渲染层可据此按需刷新），返回取消订阅函数 */
    onChanged(cb: (domain: string) => void): () => void
  }
}
