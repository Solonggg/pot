/**
 * 应用状态（zustand）：领域数据 + 搜索流程 + 跨视图状态
 * 把原先堆在 App 的 15 个 useState 与异步逻辑收敛到此，App 只负责路由与装配
 * author: wangjie
 */
import { create } from 'zustand'
import { modifier } from './modifier'
import type { DisplayLang } from './modifier/match'
import type { AtlasStrategy } from '@shared/atlas'
import type { PatchEntry } from '@shared/patches'
import type { AppSettings } from '@shared/auth'

export type ViewKey =
  | 'prices'
  | 'mods'
  | 'skills'
  | 'items'
  | 'craftsim'
  | 'atlas'
  | 'regex'
  | 'patches'
  | 'l10n'
  | 'langworkshop'
  | 'fx'
  | 'settings'

export const VIEW_KEYS: ViewKey[] = ['prices', 'mods', 'skills', 'items', 'craftsim', 'atlas', 'regex', 'patches', 'l10n', 'langworkshop', 'fx', 'settings']

/** main 侧以 TRADE_ERR:{json} 形式抛出结构化 TradeError；解析失败退化为 NETWORK */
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
  return v && VIEW_KEYS.includes(v) ? v : 'prices'
})()

/** 显示语言：?lang= 参数（截图/显式）优先，否则 init 时读已存的 settings.displayLang */
const langParam = new URLSearchParams(window.location.search).get('lang')
const initialLang: DisplayLang = langParam === 'tw' || langParam === 'en' ? langParam : 'cn'

/** 界面主题：?theme= 参数（截图/显式）优先，否则跟随 settings.theme；写在 <html data-theme>，缺省即深色 */
const themeParam = new URLSearchParams(window.location.search).get('theme')
function applyTheme(theme: AppSettings['theme']): void {
  const t = themeParam === 'light' || themeParam === 'dark' ? themeParam : theme
  if (t === 'light') document.documentElement.dataset.theme = 'light'
  else delete document.documentElement.dataset.theme
}

interface AppState {
  view: ViewKey
  lang: DisplayLang
  league: string
  /** 「加载更多」进行中（追加取回，不清空已有结果） */
  strategies: AtlasStrategy[]
  patches: PatchEntry[]
  patchesRefreshing: boolean
  /** 正在翻译的公告 threadId（null 表示无）；翻译失败信息 */
  translatingId: string | null
  translateError: string | null
  settings: AppSettings
  setView: (v: ViewKey) => void
  setLeague: (l: string) => void
  /** 联盟数据换新后校正当前选中联盟（见实现注释） */
  reconcileLeagues: () => void
  setLang: (l: DisplayLang) => void
  init: () => void
  saveStrategy: (entry: AtlasStrategy) => Promise<void>
  removeStrategy: (id: string) => Promise<void>
  refreshPatches: () => Promise<void>
  translatePatch: (threadId: string) => Promise<void>
  saveSettings: (next: AppSettings) => Promise<void>
}

export const useAppStore = create<AppState>((set, get) => ({
  view: initialView,
  lang: initialLang,
  league: latestLeague(),
  strategies: [],
  patches: [],
  patchesRefreshing: false,
  translatingId: null,
  translateError: null,
  settings: { defaultLeague: latestLeague(), displayLang: 'cn', translator: 'claude', autoSyncPrices: true, priceSyncHours: 3, gamePath: '', gameClient: 'unknown', clientLang: 'traditional chinese' },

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
  init: () => {
    window.pot.atlas.list().then((strategies) => set({ strategies }))
    window.pot.patches.list().then((patches) => set({ patches }))
    // 默认联盟：未设置过则回退最新赛季，并同步给查价页 league（重启后已存的默认联盟也生效）
    window.pot.settings.get().then((s) => {
      const defaultLeague = s.defaultLeague || latestLeague()
      // ?lang= 显式覆盖时锁定，否则采用已存的显示语言偏好
      set({ settings: { ...s, defaultLeague }, league: defaultLeague, lang: langParam ? initialLang : s.displayLang || 'cn' })
      applyTheme(s.theme)
    })
    // macOS 红绿灯避让
    if (window.pot.platform === 'darwin') document.body.classList.add('darwin')
  },





  saveStrategy: async (entry) => {
    const saved = await window.pot.atlas.save(entry)
    set((s) => ({ strategies: [saved, ...s.strategies.filter((x) => x.id !== saved.id)] }))
  },

  removeStrategy: async (id) => {
    await window.pot.atlas.remove(id)
    set((s) => ({ strategies: s.strategies.filter((x) => x.id !== id) }))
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



  saveSettings: async (next) => {
    const saved = await window.pot.settings.save(next)
    set({ settings: saved })
    applyTheme(saved.theme)
    if (saved.defaultLeague) set({ league: saved.defaultLeague })
  },

  // 结果卡「校准此词缀」：记录目标 stat id 并切到市场汉化（工作台 mount/变更时消费定位）
}))
