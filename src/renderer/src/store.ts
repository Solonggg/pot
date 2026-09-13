/**
 * 应用状态（zustand）：领域数据 + 搜索流程 + 跨视图状态
 * 把原先堆在 App 的 15 个 useState 与异步逻辑收敛到此，App 只负责路由与装配
 * author: wangjie
 */
import { create } from 'zustand'
import { modifier } from './modifier'
import type { DisplayLang } from './modifier/match'
import { hasCjkText } from '@shared/trade'
import type { SearchPayload, SearchResult, TradeError, TradeItem } from '@shared/trade'
import type { FavoriteEntry } from '@shared/favorites'
import type { AtlasStrategy } from '@shared/atlas'
import type { ModifierOverride } from '@shared/modifier'
import type { PatchEntry } from '@shared/patches'
import type { AppSettings } from '@shared/auth'
import type { HistoryEntry } from '@shared/history'
import { buildItemQuery, tradeItemToParsed, type ModStatRow } from '@shared/parser/to-query'

export type ViewKey =
  | 'market'
  | 'results'
  | 'prices'
  | 'history'
  | 'favorites'
  | 'mods'
  | 'skills'
  | 'items'
  | 'craftsim'
  | 'atlas'
  | 'regex'
  | 'patches'
  | 'modifier'
  | 'l10n'
  | 'langworkshop'
  | 'fx'
  | 'settings'

export const VIEW_KEYS: ViewKey[] = ['market', 'results', 'prices', 'history', 'favorites', 'mods', 'skills', 'items', 'craftsim', 'atlas', 'regex', 'patches', 'modifier', 'l10n', 'langworkshop', 'fx', 'settings']

/** 稳定序列化：递归按 key 排序，使字段顺序不同但内容相同的 payload 得到相同字符串（用于历史去重） */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const obj = value as Record<string, unknown>
  return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`
}

/** main 侧以 TRADE_ERR:{json} 形式抛出结构化 TradeError；解析失败退化为 NETWORK */
function parseTradeError(err: unknown): TradeError {
  const msg = (err as Error).message ?? ''
  const idx = msg.indexOf('TRADE_ERR:')
  try {
    if (idx >= 0) return JSON.parse(msg.slice(idx + 'TRADE_ERR:'.length)) as TradeError
  } catch {
    // fallthrough
  }
  return { code: 'NETWORK', message: msg || '未知错误' }
}

/** 当前词库中的 poe2 联盟（modifier 是 live binding：联盟同步换库后须重新求值，不能模块级锁定） */
function poe2Leagues(): { id: string }[] {
  return modifier.leagues.filter((l) => l.realm === 'poe2')
}
/** 最新赛季联盟：词库 leagues 中第一个 poe2 联盟即当前挑战赛季（默认查价 + 默认设置都用它） */
export function latestLeague(): string {
  return poe2Leagues()[0]?.id ?? 'Standard'
}

/** 初始视图：支持 ?view= 参数（开发静默截图模式用） */
const initialView = ((): ViewKey => {
  const v = new URLSearchParams(window.location.search).get('view') as ViewKey | null
  return v && VIEW_KEYS.includes(v) ? v : 'market'
})()

/** 显示语言：?lang= 参数（截图/显式）优先，否则 init 时读已存的 settings.displayLang */
const langParam = new URLSearchParams(window.location.search).get('lang')
const initialLang: DisplayLang = langParam === 'tw' || langParam === 'en' ? langParam : 'cn'

interface AppState {
  view: ViewKey
  lang: DisplayLang
  league: string
  searching: boolean
  /** 「加载更多」进行中（追加取回，不清空已有结果） */
  loadingMore: boolean
  result: SearchResult | null
  tradeError: TradeError | null
  favorites: FavoriteEntry[]
  strategies: AtlasStrategy[]
  overrides: ModifierOverride[]
  patches: PatchEntry[]
  patchesRefreshing: boolean
  /** 正在翻译的公告 threadId（null 表示无）；翻译失败信息 */
  translatingId: string | null
  translateError: string | null
  settings: AppSettings
  buyItem: TradeItem | null
  history: HistoryEntry[]
  prefill: { payload: SearchPayload; nonce: number } | null
  /** 市场汉化定位目标（结果卡「校准此词缀」跳转时存官方 stat id，工作台消费后清空） */
  modifierFocus: string | null

  setView: (v: ViewKey) => void
  setLeague: (l: string) => void
  /** 联盟数据换新后校正当前选中联盟（见实现注释） */
  reconcileLeagues: () => void
  setLang: (l: DisplayLang) => void
  setBuyItem: (item: TradeItem | null) => void
  init: () => void
  runSearch: (payload: SearchPayload, summary?: string) => Promise<void>
  fetchMoreResults: () => Promise<void>
  applyPrefill: (payload: SearchPayload) => void
  copyFavoriteToSearch: (item: TradeItem) => void
  toggleFavorite: (item: TradeItem) => Promise<void>
  removeFavorite: (id: string) => Promise<void>
  saveStrategy: (entry: AtlasStrategy) => Promise<void>
  removeStrategy: (id: string) => Promise<void>
  removeHistory: (id: string) => Promise<void>
  refreshPatches: () => Promise<void>
  translatePatch: (threadId: string) => Promise<void>
  saveOverride: (entry: ModifierOverride) => Promise<void>
  removeOverride: (statId: string, textEn: string) => Promise<void>
  saveSettings: (next: AppSettings) => Promise<void>
  /** 从结果卡跳转到市场汉化并定位该 stat id 对应词条 */
  openModifierCalib: (statId: string) => void
  clearModifierFocus: () => void
}

export const useAppStore = create<AppState>((set, get) => ({
  view: initialView,
  lang: initialLang,
  league: latestLeague(),
  searching: false,
  loadingMore: false,
  result: null,
  tradeError: null,
  favorites: [],
  strategies: [],
  overrides: [],
  patches: [],
  patchesRefreshing: false,
  translatingId: null,
  translateError: null,
  settings: { defaultLeague: latestLeague(), displayLang: 'cn', translator: 'claude', autoSyncPrices: true, priceSyncHours: 3, gamePath: '', gameClient: 'unknown', clientLang: 'traditional chinese' },
  buyItem: null,
  history: [],
  prefill: null,
  modifierFocus: null,

  setView: (v) => set({ view: v }),
  // 切换全局联盟：更新状态 + 持久化为默认联盟 + 通知 main 对新联盟触发一次后台同步（不等待）。
  // 持久化是联动关键：main 侧 Overlay 查价与物价后台同步都读 settings.defaultLeague，
  // 只改渲染层状态会让两侧按不同联盟取数。
  setLeague: (l) => {
    if (l === get().league) return
    set({ league: l })
    void get().saveSettings({ ...get().settings, defaultLeague: l })
    window.pot.prices.leagueChanged(l)
  },
  // 联盟同步换库后（赛季轮换、联盟更名）：选中联盟已不在新清单时回落最新赛季，
  // 否则下拉显示空值、搜索与物价仍按不存在的联盟取数。
  reconcileLeagues: () => {
    const ids = new Set(poe2Leagues().map((l) => l.id))
    if (!ids.size) return
    const { league, settings } = get()
    if (ids.has(league) && ids.has(settings.defaultLeague)) return
    const next = ids.has(league) ? league : latestLeague()
    set({ league: next })
    void get().saveSettings({ ...settings, defaultLeague: next })
    window.pot.prices.leagueChanged(next)
  },
  // 切语言即时生效，并持久化到 settings.displayLang（下次启动记住）
  setLang: (l) => {
    set({ lang: l })
    void window.pot.settings.save({ ...get().settings, displayLang: l })
  },
  setBuyItem: (item) => set({ buyItem: item }),

  init: () => {
    window.pot.favorites.list().then((favorites) => set({ favorites }))
    window.pot.atlas.list().then((strategies) => set({ strategies }))
    window.pot.modifier.listOverrides().then((overrides) => set({ overrides }))
    window.pot.patches.list().then((patches) => set({ patches }))
    // 默认联盟：未设置过则回退最新赛季，并同步给查价页 league（重启后已存的默认联盟也生效）
    window.pot.settings.get().then((s) => {
      const defaultLeague = s.defaultLeague || latestLeague()
      // ?lang= 显式覆盖时锁定，否则采用已存的显示语言偏好
      set({ settings: { ...s, defaultLeague }, league: defaultLeague, lang: langParam ? initialLang : s.displayLang || 'cn' })
    })
    window.pot.history.list().then((history) => set({ history }))
    // macOS 红绿灯避让
    if (window.pot.platform === 'darwin') document.body.classList.add('darwin')
    // 截图模式自动搜索：真实默认查询（在线弓类，价格升序）；防 StrictMode 双调
    if (new URLSearchParams(window.location.search).get('autosearch') === '1' && !(window as { __auto?: boolean }).__auto) {
      ;(window as { __auto?: boolean }).__auto = true
      void get().runSearch({
        query: {
          status: { option: 'online' },
          stats: [{ type: 'and', filters: [] }],
          filters: { type_filters: { filters: { category: { option: 'weapon.bow' } } } }
        },
        sort: { price: 'asc' }
      })
    }
  },

  applyPrefill: (payload) => set({ prefill: { payload, nonce: Date.now() }, view: 'market' }),

  copyFavoriteToSearch: (item) => {
    const q = buildItemQuery(tradeItemToParsed(item), modifier.stats as unknown as ModStatRow[])
    get().applyPrefill(q.payload)
  },

  toggleFavorite: async (item) => {
    const existed = get().favorites.find((f) => f.item.id === item.id)
    if (existed) {
      await window.pot.favorites.remove(existed.id)
      set((s) => ({ favorites: s.favorites.filter((f) => f.id !== existed.id) }))
    } else {
      const entry = await window.pot.favorites.add(item, get().league)
      set((s) => ({ favorites: [entry, ...s.favorites] }))
    }
  },

  removeFavorite: async (id) => {
    await window.pot.favorites.remove(id)
    set((s) => ({ favorites: s.favorites.filter((f) => f.id !== id) }))
  },

  saveStrategy: async (entry) => {
    const saved = await window.pot.atlas.save(entry)
    set((s) => ({ strategies: [saved, ...s.strategies.filter((x) => x.id !== saved.id)] }))
  },

  removeStrategy: async (id) => {
    await window.pot.atlas.remove(id)
    set((s) => ({ strategies: s.strategies.filter((x) => x.id !== id) }))
  },

  runSearch: async (payload, summary) => {
    const { league } = get()
    // 入口拦截：官方 .com 接口的物品名/基底只认英文，中文直传必 400（且浪费配额）
    const q = payload.query as { name?: string; type?: string }
    const cjkField = [q.name, q.type].find((s) => s && hasCjkText(s))
    if (cjkField) {
      set({
        tradeError: {
          code: 'HTTP',
          message: `官方市场接口的物品名/基底类型仅支持英文（如 Composite Bow），"${cjkField}"无法检索。中文条件请改用词缀输入（支持简中/繁中）。`
        }
      })
      return
    }
    set({ searching: true, tradeError: null })
    try {
      const res = await window.pot.trade.search(league, payload)
      set({ result: res })
      if (summary) {
        const entry = await window.pot.history.add({ league, payload, summary })
        set((s) => ({
          history: [entry, ...s.history.filter((e) => e.id !== entry.id && stableStringify(e.payload) !== stableStringify(payload))].slice(0, 50)
        }))
      }
    } catch (err) {
      set({ tradeError: parseTradeError(err) })
    } finally {
      set({ searching: false })
    }
  },

  fetchMoreResults: async () => {
    const { result, loadingMore } = get()
    if (!result || loadingMore) return
    const nextIds = result.resultIds.slice(result.items.length, result.items.length + 20)
    if (nextIds.length === 0) return
    set({ loadingMore: true, tradeError: null })
    try {
      const more = await window.pot.trade.fetchMore(result.queryId, nextIds)
      // 追加时可能已发起新搜索：仅在仍是同一 query 时合并
      const cur = get().result
      if (cur && cur.queryId === result.queryId) {
        set({ result: { ...cur, items: [...cur.items, ...more] } })
      }
    } catch (err) {
      set({ tradeError: parseTradeError(err) })
    } finally {
      set({ loadingMore: false })
    }
  },

  removeHistory: async (id) => {
    await window.pot.history.remove(id)
    set((s) => ({ history: s.history.filter((e) => e.id !== id) }))
  },

  refreshPatches: async () => {
    set({ patchesRefreshing: true })
    try {
      const res = await window.pot.patches.refresh()
      set({ patches: res.patches })
    } finally {
      set({ patchesRefreshing: false })
    }
  },

  translatePatch: async (threadId) => {
    set({ translatingId: threadId, translateError: null })
    try {
      const res = await window.pot.patches.translate(threadId)
      if (res.ok && res.entry) {
        set((s) => ({ patches: s.patches.map((p) => (p.threadId === threadId ? res.entry! : p)) }))
      } else {
        set({ translateError: res.error ?? '翻译失败' })
      }
    } catch (err) {
      set({ translateError: (err as Error).message })
    } finally {
      set({ translatingId: null })
    }
  },

  saveOverride: async (entry) => {
    await window.pot.modifier.saveOverride(entry)
    set((s) => {
      const rest = s.overrides.filter((o) => !(o.statId === entry.statId && o.textEn === entry.textEn))
      return { overrides: [...rest, entry] }
    })
  },

  removeOverride: async (statId, textEn) => {
    await window.pot.modifier.removeOverride(statId, textEn)
    set((s) => ({ overrides: s.overrides.filter((o) => !(o.statId === statId && o.textEn === textEn)) }))
  },

  saveSettings: async (next) => {
    const saved = await window.pot.settings.save(next)
    set({ settings: saved })
    if (saved.defaultLeague) set({ league: saved.defaultLeague })
  },

  // 结果卡「校准此词缀」：记录目标 stat id 并切到市场汉化（工作台 mount/变更时消费定位）
  openModifierCalib: (statId) => set({ modifierFocus: statId, view: 'modifier' }),
  clearModifierFocus: () => set({ modifierFocus: null })
}))
