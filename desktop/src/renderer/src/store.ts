/**
 * 应用状态（zustand）：领域数据 + 搜索流程 + 跨视图状态
 * 把原先堆在 App 的 15 个 useState 与异步逻辑收敛到此，App 只负责路由与装配
 * author: wangjie
 */
import { create } from 'zustand'
import { modifier } from './modifier'
import type { DisplayLang } from './modifier/match'
import type { PatchEntry } from '@shared/patches'
import type { AppSettings } from '@shared/auth'
import {
  buildEffectiveSkillDims,
  DEFAULT_FX_DIMS,
  normalizeL10nOptions,
  type GamePatchResult,
  type GamePatchStatus,
  type ProgressEvent
} from '@shared/gamefiles'
import { normalizeAtlasMarks } from '@shared/atlas-marks'
import type { ManifestCheckResult } from '@shared/ipc'
import type { CraftBridgePayload, RegexBridgePayload } from '@shared/builds/types'
import { t } from './i18n'

export type ViewKey =
  | 'prices'
  | 'builds'
  | 'mods'
  | 'skills'
  | 'items'
  | 'craftsim'
  | 'atlas'
  | 'regex'
  | 'patches'
  | 'l10n'
  | 'fx'
  | 'filter'
  | 'settings'

export const VIEW_KEYS: ViewKey[] = ['prices', 'builds', 'mods', 'skills', 'items', 'craftsim', 'atlas', 'regex', 'patches', 'l10n', 'fx', 'filter', 'settings']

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

/** 桌面端采用单一浅色极简主题，清理历史残留 data-theme 属性。 */
function applyTheme(): void {
  delete document.documentElement.dataset.theme
}

export interface SyncProgressState {
  phase: string
  done?: number
  total?: number
}

export const SYNC_DOMAIN_ORDER = ['leagues', 'modifier', 'craft', 'gamedetails', 'items', 'fxdims', 'prices', 'patches'] as const
export type SyncDomainKey = (typeof SYNC_DOMAIN_ORDER)[number]

let syncProgressBound = false
let patchProgressBound = false
let patchFocusBound = false

interface AppState {
  view: ViewKey
  lang: DisplayLang
  league: string
  patches: PatchEntry[]
  patchesLoaded: boolean
  patchesRefreshing: boolean
  /** 正在翻译的公告 threadId（null 表示无）；翻译失败信息按 threadId 作用域隔离 */
  translatingId: string | null
  translateError: { threadId: string; message: string } | null
  settings: AppSettings
  /** 数据同步跨重挂载状态（放进 zustand，避免 datasync:changed 重挂 <App> 打断「全部同步」进度显示） */
  syncRunning: string | null
  syncAllRunning: boolean
  syncAt: Record<string, string>
  syncErrors: Record<string, string>
  syncProgress: Record<string, SyncProgressState>
  /** GitHub Manifest 手动热更新状态 */
  manifestChecking: boolean
  manifestApplying: boolean
  manifestCheck: ManifestCheckResult | null
  manifestError: string | null
  /** 热门 Build → 其他模块的一次性跨视图桥接载荷 */
  pendingCraftBridge: CraftBridgePayload | null
  pendingRegexBridge: RegexBridgePayload | null
  pendingFilterRuleId: string | null
  /** 全局客户端补丁状态（异界 + 补丁工具 + 特效屏蔽统一一次写回，跨视图保活） */
  patchStatus: GamePatchStatus | null
  patchStatusError: boolean
  patchBusy: boolean
  patchProgress: ProgressEvent | null
  patchResult: GamePatchResult | null
  setView: (v: ViewKey) => void
  openBuildInCraftSim: (payload: CraftBridgePayload) => void
  clearCraftBridge: () => void
  openBuildInRegex: (payload: RegexBridgePayload) => void
  clearRegexBridge: () => void
  openBuildInFilter: (ruleId: string) => void
  clearFilterRuleFocus: () => void
  setLeague: (l: string) => void
  /** 联盟数据换新后校正当前选中联盟（见实现注释） */
  reconcileLeagues: () => void
  setLang: (l: DisplayLang) => void
  init: () => void
  refreshPatches: () => Promise<void>
  translatePatch: (threadId: string) => Promise<void>
  saveSettings: (next: AppSettings) => Promise<void>
  /** 重新读取 main 侧设置（补丁应用后「上次实际应用」记录由 main 写入，需拉回） */
  reloadSettings: () => Promise<void>
  loadSyncStatus: () => void
  runSyncDomain: (key: SyncDomainKey) => Promise<void>
  runSyncAll: () => Promise<void>
  checkManifest: () => Promise<void>
  applyManifest: () => Promise<void>
  refreshPatchStatus: () => Promise<void>
  applyAllPatches: () => Promise<void>
  restoreAllPatches: () => Promise<void>
}

export const useAppStore = create<AppState>((set, get) => {
  const execSyncDomain = async (key: SyncDomainKey): Promise<void> => {
    if (key === 'prices') {
      const targetLeague = get().league || get().settings.defaultLeague || latestLeague()
      const r = await window.pot.prices.sync(targetLeague)
      set((s) => ({ syncAt: { ...s.syncAt, prices: r.syncedAt } }))
      return
    }
    if (key === 'patches') {
      await get().refreshPatches()
      set((s) => ({ syncAt: { ...s.syncAt, patches: new Date().toISOString() } }))
      return
    }
    if (key === 'fxdims') {
      const r = await window.pot.gamefiles.fxDimsSync()
      if (!r.ok) throw new Error(r.error || 'sync failed')
      set((s) => ({ syncAt: { ...s.syncAt, fxdims: r.builtAt ?? new Date().toISOString() } }))
      return
    }
    const r = await window.pot.datasync.run(key)
    if (!r.ok) throw new Error(r.error || 'sync failed')
    set((s) => ({ syncAt: { ...s.syncAt, [key]: new Date().toISOString() } }))
  }

  return {
    view: initialView,
    lang: initialLang,
    league: latestLeague(),
    patches: [],
    patchesLoaded: false,
    patchesRefreshing: false,
    translatingId: null,
    translateError: null,
    settings: {
      defaultLeague: latestLeague(),
      displayLang: 'cn',
      translator: 'claude',
      autoSyncPrices: true,
      priceSyncHours: 3,
      gamePath: '',
      gameClient: 'unknown',
      clientLang: 'traditional chinese'
    },
    syncRunning: null,
    syncAllRunning: false,
    syncAt: {},
    syncErrors: {},
    syncProgress: {},
    manifestChecking: false,
    manifestApplying: false,
    manifestCheck: null,
    manifestError: null,
    pendingCraftBridge: null,
    pendingRegexBridge: null,
    pendingFilterRuleId: null,
    patchStatus: null,
    patchStatusError: false,
    patchBusy: false,
    patchProgress: null,
    patchResult: null,

    setView: (v) => set({ view: v }),
    openBuildInCraftSim: (payload) => set({ pendingCraftBridge: payload, view: 'craftsim' }),
    clearCraftBridge: () => set({ pendingCraftBridge: null }),
    openBuildInRegex: (payload) => set({ pendingRegexBridge: payload, view: 'regex' }),
    clearRegexBridge: () => set({ pendingRegexBridge: null }),
    openBuildInFilter: (ruleId) => set({ pendingFilterRuleId: ruleId, view: 'filter' }),
    clearFilterRuleFocus: () => set({ pendingFilterRuleId: null }),
    // 切换全局联盟：更新状态 + 持久化为默认联盟 + 通知 main 对新联盟触发一次后台同步（不等待）。
    setLeague: (l) => {
      if (l === get().league) return
      set((s) => ({ league: l, settings: { ...s.settings, defaultLeague: l } }))
      void get().saveSettings({ ...get().settings, defaultLeague: l })
      window.pot.prices.leagueChanged(l)
    },
    // 联盟同步换库后（赛季轮换、联盟更名）：选中联盟已不在新清单时回落最新赛季
    reconcileLeagues: () => {
      const ids = new Set(poe2Leagues().map((l) => l.id))
      if (!ids.size) return
      const { league, settings } = get()
      if (ids.has(league) && ids.has(settings.defaultLeague)) return
      const next = ids.has(league) ? league : latestLeague()
      set({ league: next, settings: { ...settings, defaultLeague: next } })
      void get().saveSettings({ ...settings, defaultLeague: next })
      window.pot.prices.leagueChanged(next)
    },
    // 切语言即时生效，并同步更新 store.settings.displayLang + 持久化（避免后续保存其它设置把语言覆盖回旧值）
    setLang: (l) => {
      const nextSettings = { ...get().settings, displayLang: l }
      set({ lang: l, settings: nextSettings })
      void window.pot.settings.save(nextSettings).catch(() => {})
    },
    init: () => {
      window.pot.patches
        .list()
        .then((patches) => set({ patches, patchesLoaded: true }))
        .catch(() => set({ patchesLoaded: true }))
      window.pot.settings
        .get()
        .then((s) => {
          const validIds = new Set(poe2Leagues().map((l) => l.id))
          const storedLeague = s.defaultLeague
          const defaultLeague =
            storedLeague && (validIds.size === 0 || validIds.has(storedLeague)) ? storedLeague : latestLeague()
          const nextLang = langParam ? initialLang : s.displayLang || 'cn'
          const nextSettings = { ...s, defaultLeague }
          set({ settings: nextSettings, league: defaultLeague, lang: nextLang })
          applyTheme()
          // 旧联盟已下线时同步写回设置并通知后台物价切换，避免主进程仍沿用失效联盟
          if (validIds.size > 0 && defaultLeague !== storedLeague) {
            void window.pot.settings.save(nextSettings).catch(() => {})
            window.pot.prices.leagueChanged(defaultLeague)
          }
        })
        .catch(() => {})
      // macOS 红绿灯避让
      if (window.pot.platform === 'darwin') document.body.classList.add('darwin')
      // 绑定全局补丁进度并首拉状态；切回窗口时自动刷新游戏运行态
      if (!patchProgressBound && window.pot?.gamefiles?.onProgress) {
        patchProgressBound = true
        window.pot.gamefiles.onProgress((ev) => set({ patchProgress: ev }))
      }
      if (!patchFocusBound) {
        patchFocusBound = true
        window.addEventListener('focus', () => {
          if (!get().patchBusy) void get().refreshPatchStatus()
        })
      }
      void get().refreshPatchStatus()
    },

    refreshPatches: async () => {
      set({ patchesRefreshing: true })
      try {
        const res = await window.pot.patches.refresh()
        set({ patches: res.patches, patchesLoaded: true })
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
          set({ translateError: { threadId, message: res.error ?? t('patches.translateFailed', get().lang) } })
        }
      } catch (err) {
        set({ translateError: { threadId, message: (err as Error).message } })
      } finally {
        set({ translatingId: null })
      }
    },

    saveSettings: async (next) => {
      const prev = get().settings
      const prevLeague = get().league
      const saved = await window.pot.settings.save(next)
      const nextLang = langParam ? initialLang : saved.displayLang || get().lang
      const nextLeague = saved.defaultLeague || get().league
      const patchEdited =
        next.atlasMarks !== prev.atlasMarks ||
        next.l10nOptions !== prev.l10nOptions ||
        next.fxSkills !== prev.fxSkills ||
        next.fxDims !== prev.fxDims ||
        next.fxSkillDims !== prev.fxSkillDims
      set((s) => ({
        settings: saved,
        lang: nextLang,
        league: nextLeague,
        patchResult: patchEdited ? null : s.patchResult
      }))
      applyTheme()
      if (nextLeague && nextLeague !== prevLeague) {
        window.pot.prices.leagueChanged(nextLeague)
      }
      if (saved.gamePath !== prev.gamePath) {
        void get().refreshPatchStatus()
      }
    },

    reloadSettings: async () => {
      const saved = await window.pot.settings.get()
      set({ settings: saved })
    },

    loadSyncStatus: () => {
      if (!syncProgressBound && window.pot?.datasync?.onProgress) {
        syncProgressBound = true
        window.pot.datasync.onProgress((ev) => {
          set((s) => ({
            syncProgress: { ...s.syncProgress, [ev.domain]: { phase: ev.phase, done: ev.done, total: ev.total } }
          }))
        })
      }
      window.pot.prices
        .syncStatus()
        .then((st) => {
          if (st.syncedAt) set((s) => ({ syncAt: { ...s.syncAt, prices: st.syncedAt! } }))
        })
        .catch(() => {})
      window.pot.datasync
        .status()
        .then((st) => {
          const at: Record<string, string> = {}
          const err: Record<string, string> = {}
          for (const key of ['manifest', 'leagues', 'modifier', 'craft', 'gamedetails', 'items']) {
            const rec = st[key]
            if (rec?.lastSyncAt) at[key] = rec.lastSyncAt
            if (rec?.lastError) err[key] = rec.lastError
          }
          set((s) => ({ syncAt: { ...s.syncAt, ...at }, syncErrors: { ...s.syncErrors, ...err } }))
        })
        .catch(() => {})
      window.pot.gamefiles
        .fxDims()
        .then((r) => {
          if (r.builtAt) set((s) => ({ syncAt: { ...s.syncAt, fxdims: r.builtAt! } }))
        })
        .catch(() => {})
    },

    runSyncDomain: async (key) => {
      if (get().syncRunning || get().syncAllRunning || get().manifestApplying) return
      set((s) => ({ syncRunning: key, syncProgress: { ...s.syncProgress, [key]: { phase: 'start' } } }))
      try {
        await execSyncDomain(key)
        set((s) => ({ syncErrors: { ...s.syncErrors, [key]: '' } }))
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        set((s) => ({ syncErrors: { ...s.syncErrors, [key]: msg } }))
      } finally {
        set((s) => ({ syncRunning: null, syncProgress: { ...s.syncProgress, [key]: { phase: 'done' } } }))
      }
    },

    runSyncAll: async () => {
      if (get().syncRunning || get().syncAllRunning || get().manifestApplying) return
      set({ syncAllRunning: true })
      try {
        for (const key of SYNC_DOMAIN_ORDER) {
          set((s) => ({ syncRunning: key, syncProgress: { ...s.syncProgress, [key]: { phase: 'start' } } }))
          try {
            await execSyncDomain(key)
            set((s) => ({ syncErrors: { ...s.syncErrors, [key]: '' } }))
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            set((s) => ({ syncErrors: { ...s.syncErrors, [key]: msg } }))
          } finally {
            set((s) => ({ syncProgress: { ...s.syncProgress, [key]: { phase: 'done' } } }))
          }
        }
      } finally {
        set({ syncRunning: null, syncAllRunning: false })
      }
    },

    checkManifest: async () => {
      if (get().manifestChecking || get().manifestApplying) return
      set({ manifestChecking: true, manifestError: null })
      try {
        const res = await window.pot.datasync.checkManifest()
        if (res.ok) set((s) => ({ manifestCheck: res, manifestError: null, syncErrors: { ...s.syncErrors, manifest: '' } }))
        else set({ manifestError: res.error ?? '检查失败' })
      } catch (err) {
        set({ manifestError: err instanceof Error ? err.message : String(err) })
      } finally {
        set({ manifestChecking: false })
      }
    },

    applyManifest: async () => {
      if (get().manifestApplying || get().syncRunning || get().syncAllRunning) return
      set((s) => ({
        manifestApplying: true,
        manifestError: null,
        syncProgress: { ...s.syncProgress, manifest: { phase: 'start' } }
      }))
      try {
        const res = await window.pot.datasync.applyManifest()
        if (res.ok) {
          set((s) => ({
            manifestError: null,
            syncErrors: { ...s.syncErrors, manifest: '' },
            manifestCheck: s.manifestCheck
              ? {
                  ...s.manifestCheck,
                  localDataRev: res.dataRev ?? s.manifestCheck.remoteDataRev,
                  localGameVersion: res.gameVersion ?? s.manifestCheck.remoteGameVersion,
                  hasUpdate: false
                }
              : null,
            syncAt: { ...s.syncAt, manifest: new Date().toISOString() }
          }))
        } else {
          set({ manifestError: res.error ?? '更新失败' })
        }
      } catch (err) {
        set({ manifestError: err instanceof Error ? err.message : String(err) })
      } finally {
        set((s) => ({
          manifestApplying: false,
          syncProgress: { ...s.syncProgress, manifest: { phase: 'done' } }
        }))
      }
    },

    refreshPatchStatus: async () => {
      if (!window.pot?.gamefiles?.status) return
      try {
        const s = await window.pot.gamefiles.status()
        set({ patchStatus: s, patchStatusError: false })
      } catch (e) {
        console.error('[gamefiles] 状态读取失败：', e)
        set({ patchStatusError: true })
      }
    },

    applyAllPatches: async () => {
      if (get().patchBusy || !window.pot?.gamefiles?.apply) return
      const s = get().settings
      const skillDirs = s.fxSkills ?? []
      const skillDims = buildEffectiveSkillDims(skillDirs, s.fxDims ?? DEFAULT_FX_DIMS, s.fxSkillDims ?? {})
      set({ patchBusy: true, patchProgress: { stage: 'extract', done: 0, total: 1 }, patchResult: null })
      try {
        const res = await window.pot.gamefiles.apply({
          domain: 'all',
          l10n: normalizeL10nOptions(s.l10nOptions),
          atlas: normalizeAtlasMarks(s.atlasMarks),
          skillDirs,
          skillDims
        })
        set({ patchResult: res })
        await get().reloadSettings()
        await get().refreshPatchStatus()
      } catch (err) {
        set({
          patchResult: {
            ok: false,
            errorCode: 'failed',
            errorMessage: err instanceof Error ? err.message : String(err)
          }
        })
      } finally {
        set({ patchBusy: false, patchProgress: null })
      }
    },

    restoreAllPatches: async () => {
      if (get().patchBusy || !window.pot?.gamefiles?.restore) return
      set({ patchBusy: true, patchProgress: null, patchResult: null })
      try {
        const res = await window.pot.gamefiles.restore()
        set({ patchResult: res })
        await get().reloadSettings()
        await get().refreshPatchStatus()
      } catch (err) {
        set({
          patchResult: {
            ok: false,
            errorCode: 'failed',
            errorMessage: err instanceof Error ? err.message : String(err)
          }
        })
      } finally {
        set({ patchBusy: false, patchProgress: null })
      }
    }
  }
})
