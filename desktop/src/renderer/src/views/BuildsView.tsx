/**
 * 热门 Build 视图：
 *   - 三轨切换：当季验证（Season · 含 poe.ninja 天梯占比与 Patch Delta）/ 常驻经典（Standard 原型库）/ 我的收藏与 PoB2 导入；
 *   - 双阶段结构：开荒起手（Starter）vs 后期低配（Budget）vs 巅峰毕业（BiS），明确衔接类型（直通/转型/纯后期）；
 *   - 实时暗金估价（对接本地 poe.ninja 缓存，自动合计必需/可选暗金 ex/div）；
 *   - 全模块生态联动：黄装「模拟做装」、开荒/避坑「正则工具」、底材「过滤器高亮」、游戏内 `.build` 导出、PoB2/pobb.in 导入、poe.ninja 外链；
 *   - 复用 GemTooltip / UniqueHoverTooltip 原生游戏风格三语悬浮窗。
 * author: wangjie
 */
import { useDeferredValue, useEffect, useMemo, useState, type MouseEvent } from 'react'
import {
  applyBuildFilterHighlight,
  buildAscendancyIconPath,
  buildClassIconPath,
  buildEntryToIngameFile,
  buildNinjaUrl,
  buildToRegexBridge,
  computeBuildCostOverview,
  computeStageCost,
  DEFAULT_BUILD_USER_STATE,
  formatBuildCost,
  personalBuildToIngameFile,
  slotToCraftBridge,
  type BuildArchetype,
  type BuildEntry,
  type BuildGemInfo,
  type BuildPriceIndex,
  type BuildSlotItem,
  type BuildStage,
  type BuildStageKey,
  type BuildTriText,
  type BuildUniqueInfo,
  type BuildUserState,
  type PersonalBuildEntry
} from '@shared/builds'
import { normalizeItemFilter } from '@shared/filter/model'
import type { FxGemDetail, GemTooltip as GemTooltipData, UniqueEntry, UniqueTooltip } from '@shared/gamefiles'
import { normalizeForMatch } from '@shared/modifier/normalize'
import { PageTabs, type PageTab } from '../components/PageTabs'
import { PassiveTreeBlueprintCard } from '../components/PassiveTreePanel'
import { Select } from '../components/Select'
import { GemTooltip } from '../components/poe-tooltip/GemTooltip'
import { UniqueHoverTooltip } from '../components/poe-tooltip/UniqueHoverTooltip'
import { t, useT } from '../i18n'
import { fxAssetSrc } from '../lib/icon'
import { buildArchetypeById, buildsCatalog } from '../modifier/builds'
import { classLabel, craftClassByCode, variantShortLabel } from '../modifier/craft'
import type { DisplayLang } from '../modifier/match'
import { useAppStore } from '../store'

type TrackTab = 'season' | 'standard' | 'mine'
type ScopeFilter = 'all' | 'starter' | 'endgame' | 'direct'
type SortKey = 'hot' | 'starter' | 'costAsc' | 'boss'

const CLASS_LABELS: Record<string, BuildTriText> = {
  Duelist: { en: 'Duelist', cn: '决斗者', tw: '決鬥者' },
  Shadow: { en: 'Shadow', cn: '暗影刺客', tw: '暗影刺客' },
  Monk: { en: 'Monk', cn: '武僧', tw: '武僧' },
  Ranger: { en: 'Ranger', cn: '游侠', tw: '遊俠' },
  Witch: { en: 'Witch', cn: '女巫', tw: '女巫' },
  Mercenary: { en: 'Mercenary', cn: '佣兵', tw: '傭兵' },
  Warrior: { en: 'Warrior', cn: '战士', tw: '戰士' },
  Huntress: { en: 'Huntress', cn: '女猎手', tw: '女獵手' },
  Sorceress: { en: 'Sorceress', cn: '魔巫', tw: '魔巫' },
  Druid: { en: 'Druid', cn: '德鲁伊', tw: '德魯伊' }
}

const SLOT_ORDER: Record<string, number> = {
  weapon1: 0,
  offhand: 1,
  weapon2: 2,
  offhand2: 3,
  helm: 4,
  body: 5,
  gloves: 6,
  boots: 7,
  amulet: 8,
  ring1: 9,
  ring2: 10,
  belt: 11,
  flask: 12,
  jewel: 13
}

const sortBuildSlots = (slots: BuildSlotItem[]): BuildSlotItem[] =>
  [...slots].sort((a, b) => (SLOT_ORDER[a.slot] ?? 99) - (SLOT_ORDER[b.slot] ?? 99) || a.sort - b.sort)

const pickTri = (txt: BuildTriText | null | undefined, lang: DisplayLang): string => {
  if (!txt) return ''
  if (lang === 'cn') return txt.cn || txt.en
  if (lang === 'tw') return txt.tw || txt.cn || txt.en
  return txt.en
}

const gemDisplayName = (g: BuildGemInfo | undefined, fallbackEn: string, lang: DisplayLang): string => {
  if (!g) return fallbackEn
  if (lang === 'cn') return g.nameCn || g.nameEn
  if (lang === 'tw') return g.nameTw || g.nameCn || g.nameEn
  return g.nameEn
}

const uniqueDisplayName = (u: BuildUniqueInfo | undefined, lang: DisplayLang): string => {
  if (!u) return ''
  if (lang === 'cn') return u.nameCn || u.nameEn
  if (lang === 'tw') return u.nameTw || u.nameCn || u.nameEn
  return u.nameEn
}

const uniqueBaseName = (u: BuildUniqueInfo | undefined, lang: DisplayLang): string => {
  if (!u) return ''
  if (lang === 'cn') return u.baseCn || u.baseEn || ''
  if (lang === 'tw') return u.baseTw || u.baseEn || ''
  return u.baseEn || ''
}

function toFxGemDetail(g: BuildGemInfo): FxGemDetail | null {
  if (!g.ttEn) return null
  try {
    const en = JSON.parse(g.ttEn) as GemTooltipData
    const cn = g.ttCn ? (JSON.parse(g.ttCn) as GemTooltipData) : undefined
    const tw = g.ttTw ? (JSON.parse(g.ttTw) as GemTooltipData) : undefined
    return {
      attr: (g.attr as FxGemDetail['attr']) || 'none',
      kind: g.gemKind,
      color: (g.color as FxGemDetail['color']) || 'white',
      icon: g.icon ?? '',
      en,
      cn,
      tw
    }
  } catch {
    return null
  }
}

function toUniqueEntry(u: BuildUniqueInfo): UniqueEntry | null {
  if (!u.ttEn) return null
  try {
    const en = JSON.parse(u.ttEn) as UniqueTooltip
    const cn = u.ttCn ? (JSON.parse(u.ttCn) as UniqueTooltip) : undefined
    const tw = u.ttTw ? (JSON.parse(u.ttTw) as UniqueTooltip) : undefined
    return {
      nameEn: u.nameEn,
      nameCn: u.nameCn || undefined,
      nameTw: u.nameTw || undefined,
      base: u.baseEn || undefined,
      baseCn: u.baseCn || undefined,
      baseTw: u.baseTw || undefined,
      grp: (u.grp as UniqueEntry['grp']) || 'other',
      icon: u.icon || undefined,
      en,
      cn,
      tw
    }
  } catch {
    return null
  }
}

function formatCharCount(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

type HoverTipState =
  | { kind: 'gem'; detail: FxGemDetail; anchor: DOMRect }
  | { kind: 'unique'; entry: UniqueEntry; anchor: DOMRect }
  | null

function RatingBar({ label, score }: { label: string; score: number }): JSX.Element {
  const clamped = Math.max(0, Math.min(5, Math.round(score)))
  return (
    <div className="bd-rating">
      <span className="bd-rating-label">{label}</span>
      <span className="bd-rating-dots" aria-label={`${label} ${clamped}/5`}>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={`bd-rating-seg${i <= clamped ? ' is-on' : ''}`} />
        ))}
      </span>
      <span className="bd-rating-num">{clamped}/5</span>
    </div>
  )
}

/** 模块级缓存：保留用户态与暗金行情，重挂载时零空白闪烁 */
let cachedBuildUserState: BuildUserState | null = null
const cachedBuildPricesByLeague = new Map<string, BuildPriceIndex>()

export function BuildsView({ lang }: { lang: DisplayLang }): JSX.Element {
  const tr = useT()
  const league = useAppStore((s) => s.league)
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const openBuildInCraftSim = useAppStore((s) => s.openBuildInCraftSim)
  const openBuildInRegex = useAppStore((s) => s.openBuildInRegex)
  const openBuildInFilter = useAppStore((s) => s.openBuildInFilter)

  // 深链支持：?btrack=season|standard|mine&bid=<id>&bstage=<key>（供 POT_SHOT 截图验证与外链）
  const [track, setTrack] = useState<TrackTab>(() => {
    const p = new URLSearchParams(window.location.search).get('btrack')
    return p === 'standard' || p === 'mine' ? p : 'season'
  })
  const [scope, setScope] = useState<ScopeFilter>('all')
  const [classFilter, setClassFilter] = useState<string>('all')
  const [sortBy, setSortBy] = useState<SortKey>('hot')
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('bid'))
  const [selectedPersonalId, setSelectedPersonalId] = useState<string | null>(null)
  const [stageKey, setStageKey] = useState<BuildStageKey>(() => {
    const p = new URLSearchParams(window.location.search).get('bstage')
    return p === 'starter' || p === 'endgame_budget' || p === 'endgame_bis' || p === 'leveling' ? p : 'endgame_bis'
  })

  const [userState, setUserState] = useState<BuildUserState>(() => cachedBuildUserState ?? DEFAULT_BUILD_USER_STATE)
  const [prices, setPrices] = useState<BuildPriceIndex | null>(() => cachedBuildPricesByLeague.get(league) ?? null)
  const [hoverTip, setHoverTip] = useState<HoverTipState>(null)
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  // PoB2 导入弹窗状态
  const [importOpen, setImportOpen] = useState(false)
  const [importName, setImportName] = useState('')
  const [importInput, setImportInput] = useState('')
  const [importBusy, setImportBusy] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)

  const showToast = (kind: 'ok' | 'err', text: string): void => {
    setToast({ kind, text })
    window.setTimeout(() => {
      setToast((cur) => (cur?.text === text ? null : cur))
    }, 4500)
  }

  useEffect(() => {
    let alive = true
    window.pot?.builds
      ?.state()
      .then((st) => {
        if (alive && st) {
          cachedBuildUserState = st
          setUserState(st)
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    let alive = true
    const cached = cachedBuildPricesByLeague.get(league)
    if (cached) setPrices(cached)
    window.pot?.builds
      ?.prices(league)
      .then((idx) => {
        if (alive && idx) {
          cachedBuildPricesByLeague.set(league, idx)
          setPrices(idx)
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [league])

  const persistUser = (next: BuildUserState): void => {
    cachedBuildUserState = next
    setUserState(next)
    void window.pot?.builds?.saveState(next).catch(() => {})
  }

  const favSet = useMemo(() => new Set(userState.favorites), [userState.favorites])

  const toggleFavorite = (id: string): void => {
    const nextFavs = favSet.has(id) ? userState.favorites.filter((x) => x !== id) : [id, ...userState.favorites]
    persistUser({ ...userState, favorites: nextFavs })
  }

  const toggleCheck = (buildId: string, key: string): void => {
    const fullKey = `${buildId}:${key}`
    const nextChecklist = { ...userState.checklist, [fullKey]: !userState.checklist[fullKey] }
    persistUser({ ...userState, checklist: nextChecklist })
  }

  // 所有可用职业列表（按原型排序去重）
  const allClasses = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const a of buildsCatalog.archetypes) {
      if (!seen.has(a.classCode)) {
        seen.add(a.classCode)
        out.push(a.classCode)
      }
    }
    return out
  }, [])

  // 预计算每个 entry 的造价摘要
  const costByEntryId = useMemo(() => {
    const m = new Map<string, ReturnType<typeof computeBuildCostOverview>>()
    for (const e of buildsCatalog.entries) {
      m.set(e.id, computeBuildCostOverview(e, buildsCatalog.uniques, prices))
    }
    return m
  }, [prices])

  // 过滤 + 排序后的内置条目列表
  const filteredEntries = useMemo(() => {
    const q = normalizeForMatch(deferredQuery.trim())
    const list = buildsCatalog.entries.filter((e) => {
      if (track === 'season' && e.track !== 'season') return false
      if (track === 'standard' && e.track !== 'standard') return false
      if (track === 'mine' && !favSet.has(e.id)) return false
      const arch = buildArchetypeById.get(e.archetypeId)
      if (!arch) return false
      if (classFilter !== 'all' && arch.classCode !== classFilter) return false
      if (scope === 'starter' && e.stageScope === 'endgame') return false
      if (scope === 'endgame' && e.stageScope === 'starter') return false
      if (scope === 'direct' && e.transitionType !== 'direct') return false
      if (q) {
        const hay = `${e.searchKey}|${arch.searchKey}`
        if (!hay.includes(q)) return false
      }
      return true
    })

    return [...list].sort((a, b) => {
      if (sortBy === 'starter') return b.ratings.starter - a.ratings.starter || a.sort - b.sort
      if (sortBy === 'boss') return b.ratings.boss - a.ratings.boss || a.sort - b.sort
      if (sortBy === 'costAsc') {
        const ca = costByEntryId.get(a.id)
        const cb = costByEntryId.get(b.id)
        const va = (ca?.budgetEx ?? 0) || (ca?.bisEx ?? 0)
        const vb = (cb?.budgetEx ?? 0) || (cb?.bisEx ?? 0)
        return va - vb || a.sort - b.sort
      }
      // hot
      const sa = a.ninjaStats?.sharePct ?? -1
      const sb = b.ninjaStats?.sharePct ?? -1
      return sb - sa || a.sort - b.sort
    })
  }, [track, scope, classFilter, sortBy, deferredQuery, favSet, costByEntryId])

  // 过滤个人导入条目（仅在「我的收藏/导入」展示）
  const filteredPersonal = useMemo(() => {
    if (track !== 'mine') return []
    const q = deferredQuery.trim().toLowerCase()
    if (!q) return userState.personalBuilds
    return userState.personalBuilds.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.ascendancy.toLowerCase().includes(q) ||
        p.className.toLowerCase().includes(q)
    )
  }, [track, deferredQuery, userState.personalBuilds])

  // 自动保底选中第一条
  const activeEntry: BuildEntry | null = useMemo(() => {
    if (track === 'mine' && selectedPersonalId) return null
    const found = filteredEntries.find((e) => e.id === selectedId)
    return found ?? filteredEntries[0] ?? null
  }, [filteredEntries, selectedId, track, selectedPersonalId])

  const activePersonal: PersonalBuildEntry | null = useMemo(() => {
    if (track !== 'mine') return null
    if (selectedPersonalId) {
      return filteredPersonal.find((p) => p.id === selectedPersonalId) ?? null
    }
    if (!activeEntry && filteredPersonal.length > 0) return filteredPersonal[0]
    return null
  }, [track, selectedPersonalId, filteredPersonal, activeEntry])

  const activeArch: BuildArchetype | null = activeEntry ? buildArchetypeById.get(activeEntry.archetypeId) ?? null : null

  // 切换 Build 时自动选定合法的阶段 Tab（默认优先毕业 endgame_bis）
  const activeStage: BuildStage | null = useMemo(() => {
    if (!activeEntry || activeEntry.stages.length === 0) return null
    return (
      activeEntry.stages.find((st) => st.stageKey === stageKey) ??
      activeEntry.stages.find((st) => st.stageKey === 'endgame_bis') ??
      activeEntry.stages[activeEntry.stages.length - 1]
    )
  }, [activeEntry, stageKey])

  const stageCost = useMemo(
    () => (activeStage ? computeStageCost(activeStage, buildsCatalog.uniques, prices) : null),
    [activeStage, prices]
  )

  // 同原型的另一轨道条目（实现一键对比 Season ↔ Standard）
  const siblingTrackEntry = useMemo(() => {
    if (!activeEntry) return null
    const otherTrack = activeEntry.track === 'season' ? 'standard' : 'season'
    return buildsCatalog.entries.find((e) => e.archetypeId === activeEntry.archetypeId && e.track === otherTrack) ?? null
  }, [activeEntry])

  const trackTabs: PageTab<TrackTab>[] = useMemo(
    () => [
      { key: 'season', label: `${tr('builds.track.season')} (1.0)`, icon: 'item-icons/endgamemap15.webp' },
      { key: 'standard', label: tr('builds.track.standard'), icon: 'item-icons/endgamemap5.webp' },
      {
        key: 'mine',
        label: `${tr('builds.track.mine')} (${userState.favorites.length + userState.personalBuilds.length})`,
        icon: 'item-icons/uncutskillgem.webp'
      }
    ],
    [tr, userState.favorites.length, userState.personalBuilds.length]
  )

  const sortOptions = useMemo(
    () => [
      { value: 'hot', label: tr('builds.sort.hot') },
      { value: 'starter', label: tr('builds.sort.starter') },
      { value: 'costAsc', label: tr('builds.sort.costAsc') },
      { value: 'boss', label: tr('builds.sort.boss') }
    ],
    [tr]
  )

  const handleGemHover = (gemId: number | null, ev: MouseEvent<HTMLElement>): void => {
    if (gemId == null) return
    const g = buildsCatalog.gems[gemId]
    if (!g) return
    const detail = toFxGemDetail(g)
    if (!detail) return
    setHoverTip({ kind: 'gem', detail, anchor: ev.currentTarget.getBoundingClientRect() })
  }

  const handleUniqueHover = (itemId: number | null, ev: MouseEvent<HTMLElement>): void => {
    if (itemId == null) return
    const u = buildsCatalog.uniques[itemId]
    if (!u) return
    const ue = toUniqueEntry(u)
    if (!ue) return
    setHoverTip({ kind: 'unique', entry: ue, anchor: ev.currentTarget.getBoundingClientRect() })
  }

  const handleOpenCraft = (entry: BuildEntry, slot: BuildSlotItem): void => {
    const payload = slotToCraftBridge(entry, slot, pickTri(entry.title, lang))
    if (payload) openBuildInCraftSim(payload)
  }

  const handleOpenRegex = (mode: 'starter' | 'avoid_maps'): void => {
    if (!activeEntry || !activeArch || !activeStage) return
    const clientLang = settings.clientLang === 'traditional chinese' ? 'tw' : 'en'
    const payload = buildToRegexBridge(activeEntry, activeArch, activeStage, mode, clientLang, pickTri(activeEntry.title, lang))
    openBuildInRegex(payload)
  }

  const handleSyncFilter = async (): Promise<void> => {
    if (!activeArch) return
    const cur = normalizeItemFilter(settings.itemFilter)
    const { nextConfig, gearClasses, uniqueBases } = applyBuildFilterHighlight(activeArch, cur)
    await saveSettings({ ...settings, itemFilter: nextConfig })
    showToast(
      'ok',
      t('builds.toast.filterSynced', lang, { classes: gearClasses.length, uniques: uniqueBases.length })
    )
    openBuildInFilter(gearClasses.length > 0 ? 'build-gear' : 'build-uniques')
  }

  const handleExportIngame = async (): Promise<void> => {
    if (!activeEntry || !activeArch || !activeStage) return
    const link = buildNinjaUrl(activeEntry, activeArch, league)
    const file = buildEntryToIngameFile(activeEntry, activeArch, activeStage, buildsCatalog.uniques, link)
    const res = await window.pot?.builds?.exportIngame(file, { slug: `${activeArch.slug}-${activeStage.stageKey}` })
    if (res?.ok) showToast('ok', t('builds.toast.exported', lang, { file: res.fileName || res.filePath || '' }))
    else if (res?.error && res.error !== 'canceled') showToast('err', res.error)
  }

  const handleExportPersonalIngame = async (p: PersonalBuildEntry): Promise<void> => {
    const file = personalBuildToIngameFile(p)
    const res = await window.pot?.builds?.exportIngame(file, { slug: p.name })
    if (res?.ok) showToast('ok', t('builds.toast.exported', lang, { file: res.fileName || res.filePath || '' }))
    else if (res?.error && res.error !== 'canceled') showToast('err', res.error)
  }

  const handleOpenNinja = (): void => {
    if (!activeEntry || !activeArch) return
    const url = buildNinjaUrl(activeEntry, activeArch, league)
    void window.pot?.builds?.openExternal(url)
  }

  const handleImportSubmit = async (): Promise<void> => {
    if (!importInput.trim() || importBusy) return
    setImportBusy(true)
    setImportError(null)
    try {
      const res = await window.pot.builds.importPob(importInput, importName)
      if (!res.ok || !res.entry) {
        setImportError(res.error || '导入失败')
      } else {
        const refreshed = await window.pot.builds.state()
        setUserState(refreshed)
        setImportOpen(false)
        setImportInput('')
        setImportName('')
        setTrack('mine')
        setSelectedPersonalId(res.entry.id)
        showToast('ok', `${res.entry.name}${res.warnings?.length ? `（${res.warnings.length} 条提示）` : ''}`)
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err))
    } finally {
      setImportBusy(false)
    }
  }

  const handleDeletePersonal = (id: string): void => {
    const next = { ...userState, personalBuilds: userState.personalBuilds.filter((p) => p.id !== id) }
    persistUser(next)
    if (selectedPersonalId === id) setSelectedPersonalId(null)
  }

  const hasStandardEntries = useMemo(
    () => buildsCatalog.entries.some((e) => e.track === 'standard'),
    []
  )
  const emptyListMessage =
    track === 'mine'
      ? tr('builds.empty.mine')
      : track === 'standard' && !hasStandardEntries
        ? tr('builds.empty.standard')
        : tr('builds.empty.list')

  const divRate = prices?.divinePrice ?? 0
  const totalShown = filteredEntries.length + filteredPersonal.length

  return (
    <div className="builds-page">
      {/* 顶层三轨页签 + 导入按钮 */}
      <PageTabs
        tabs={trackTabs}
        value={track}
        onChange={(next) => {
          setTrack(next)
          if (next !== 'mine') setSelectedPersonalId(null)
        }}
        ariaLabel={tr('view.builds.title')}
      >
        <span className="bd-count-pill">{t('builds.count', lang, { n: totalShown })}</span>
        <button type="button" className="btn btn-primary bd-import-btn" onClick={() => { setImportOpen(true); setImportError(null) }}>
          {tr('builds.action.importPob')}
        </button>
      </PageTabs>

      {/* 二级控制栏：阶段分段 + 搜索 + 排序 + 职业胶囊 */}
      <div className="bd-toolbar">
        <div className="bd-toolbar-row">
          <div className="seg" role="group" aria-label="stage scope">
            {(['all', 'starter', 'endgame', 'direct'] as ScopeFilter[]).map((sc) => (
              <button
                key={sc}
                type="button"
                className={`seg-btn${scope === sc ? ' active' : ''}`}
                onClick={() => setScope(sc)}
              >
                {tr(`builds.scope.${sc}`)}
              </button>
            ))}
          </div>

          <input
            type="search"
            className="input bd-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr('builds.search.placeholder')}
            aria-label={tr('builds.search.placeholder')}
          />

          <div className="bd-sort-wrap">
            <Select ariaLabel="sort" value={sortBy} options={sortOptions} onChange={(v) => setSortBy(v as SortKey)} />
          </div>
        </div>

        <div className="bd-class-row" role="group" aria-label="class filter">
          <button
            type="button"
            className={`chip${classFilter === 'all' ? ' active' : ''}`}
            onClick={() => setClassFilter('all')}
          >
            {tr('builds.class.all')}
          </button>
          {allClasses.map((cls) => (
            <button
              key={cls}
              type="button"
              className={`chip bd-class-chip${classFilter === cls ? ' active' : ''}`}
              onClick={() => setClassFilter(cls)}
            >
              <img className="bd-class-chip-img" src={fxAssetSrc(buildClassIconPath(cls))} alt="" width={16} height={16} />
              <span>{pickTri(CLASS_LABELS[cls], lang) || cls}</span>
            </button>
          ))}
        </div>
      </div>

      {toast && (
        <div className={`bd-toast bd-toast--${toast.kind}`} role="status">
          {toast.text}
        </div>
      )}

      {/* 主体左右双栏（左列表 / 右详情） */}
      <div className="bd-split">
        <aside className="bd-list" aria-label="builds list">
          {/* 个人 PoB2 导入区（仅「我的」轨） */}
          {track === 'mine' && filteredPersonal.length > 0 && (
            <div className="bd-list-section">
              {filteredPersonal.map((p) => {
                const isSel = activePersonal?.id === p.id
                const firstGemId = p.skillGroups[0]?.activeItemId ?? null
                const gemIcon = firstGemId != null ? buildsCatalog.gems[firstGemId]?.icon : null
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`bd-card${isSel ? ' is-selected' : ''}`}
                    onClick={() => setSelectedPersonalId(p.id)}
                  >
                    <div className="bd-card-top">
                      <span className="bd-card-icon">
                        {gemIcon ? <img src={fxAssetSrc(gemIcon)} alt="" width={30} height={30} /> : <span className="bd-icon-fallback">P</span>}
                      </span>
                      <div className="bd-card-head">
                        <div className="bd-card-title">{p.name}</div>
                        <div className="bd-card-sub">
                          <span>{p.ascendancy}</span>
                          <span className="bd-badge bd-badge--gold">{tr('builds.meta.personal')}</span>
                        </div>
                      </div>
                    </div>
                    <div className="bd-card-foot">
                      <span className="bd-meta-chip">Lv {p.level}</span>
                      <span className="bd-meta-chip">{p.skillGroups.length} skills · {p.uniqueNames.length} uniques</span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}

          {filteredEntries.map((e) => {
            const arch = buildArchetypeById.get(e.archetypeId)
            if (!arch) return null
            const isSel = activeEntry?.id === e.id && !activePersonal
            const mainGem = e.mainSkillId != null ? buildsCatalog.gems[e.mainSkillId] : undefined
            const cost = costByEntryId.get(e.id)
            const isFav = favSet.has(e.id)
            return (
              <button
                key={e.id}
                type="button"
                className={`bd-card${isSel ? ' is-selected' : ''}`}
                onClick={() => {
                  setSelectedPersonalId(null)
                  setSelectedId(e.id)
                }}
              >
                <div className="bd-card-top">
                  <span className="bd-card-portraits">
                    <img
                      className="bd-portrait-img"
                      src={fxAssetSrc(buildAscendancyIconPath(arch.ascendancy.en, arch.classCode))}
                      alt=""
                      width={34}
                      height={34}
                    />
                    {mainGem?.icon && (
                      <span className="bd-card-skill-badge">
                        <img src={fxAssetSrc(mainGem.icon)} alt="" width={24} height={24} />
                      </span>
                    )}
                  </span>
                  <div className="bd-card-head">
                    <div className="bd-card-title-row">
                      <span className="bd-card-title">{pickTri(e.title, lang)}</span>
                      {isFav && <span className="bd-star" aria-label="favorited">★</span>}
                    </div>
                    <div className="bd-card-sub">
                      <span>{pickTri(arch.ascendancy, lang)}</span>
                      <span className={`bd-badge bd-badge--tr-${e.transitionType}`}>
                        {tr(`builds.transition.${e.transitionType}`)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bd-card-foot">
                  <div className="bd-card-meta-left">
                    {e.track === 'season' && e.ninjaStats ? (
                      <>
                        <span className="bd-ninja-pill">
                          {e.ninjaStats.sharePct.toFixed(1)}% · {t('builds.meta.chars', lang, { n: formatCharCount(e.ninjaStats.charCount) })}
                        </span>
                        {e.ninjaStats.ssfViable && <span className="bd-micro-tag">SSF</span>}
                        {e.ninjaStats.hcViable && <span className="bd-micro-tag">HC</span>}
                      </>
                    ) : (
                      <span className={`bd-status-pill bd-status--${e.status}`}>
                        {tr(`builds.status.${e.status}`)} · v{e.gameVersion}
                      </span>
                    )}
                  </div>
                  <div className="bd-card-cost">
                    {cost?.hasPrices
                      ? cost.budgetEx > 0
                        ? `≈ ${formatBuildCost(cost.budgetEx, cost.budgetDiv, divRate)}`
                        : cost.bisEx > 0
                          ? `0e → ${formatBuildCost(cost.bisEx, cost.bisDiv, divRate)}`
                          : tr('builds.cost.free')
                      : cost?.hasAnyUnique
                        ? ''
                        : tr('builds.cost.free')}
                  </div>
                </div>
              </button>
            )
          })}

          {totalShown === 0 && (
            <div className="bd-empty-list">
              {emptyListMessage}
            </div>
          )}
        </aside>

        {/* 右侧详情区 */}
        <section className="bd-detail" aria-label="build detail">
          {activePersonal ? (
            <div className="bd-detail-inner">
              <div className="bd-hero">
                <div className="bd-hero-main">
                  <div className="bd-hero-title-row">
                    <h2 className="bd-hero-title">{activePersonal.name}</h2>
                    <span className="bd-badge bd-badge--gold">{tr('builds.meta.personal')}</span>
                  </div>
                  <div className="bd-hero-sub">
                    {activePersonal.className} · {activePersonal.ascendancy} · Lv {activePersonal.level} · {activePersonal.passiveNodeIds.length} passive nodes
                  </div>
                  {activePersonal.notes && <p className="bd-hero-summary">{activePersonal.notes}</p>}
                </div>
                <div className="bd-hero-actions">
                  <button type="button" className="btn btn-primary" onClick={() => void handleExportPersonalIngame(activePersonal)}>
                    {tr('builds.action.exportIngame')}
                  </button>
                  <button type="button" className="btn" onClick={() => handleDeletePersonal(activePersonal.id)}>
                    {tr('builds.action.deletePersonal')}
                  </button>
                </div>
              </div>

              <div className="bd-section">
                <h3 className="bd-section-title">{tr('builds.section.skills')}</h3>
                <div className="bd-skill-list">
                  {activePersonal.skillGroups.map((sg, idx) => {
                    const activeInfo = sg.activeItemId != null ? buildsCatalog.gems[sg.activeItemId] : undefined
                    return (
                      <div key={idx} className="bd-skill-row">
                        <div className="bd-skill-active">
                          <button
                            type="button"
                            className="bd-gem-pill bd-gem-pill--active"
                            onMouseEnter={(ev) => handleGemHover(sg.activeItemId, ev)}
                            onMouseLeave={() => setHoverTip(null)}
                          >
                            {activeInfo?.icon && <img src={fxAssetSrc(activeInfo.icon)} alt="" width={20} height={20} />}
                            <span>{gemDisplayName(activeInfo, sg.activeName, lang)}</span>
                          </button>
                        </div>
                        <div className="bd-skill-supports">
                          {sg.supports.map((sup, sIdx) => {
                            const supInfo = sup.itemId != null ? buildsCatalog.gems[sup.itemId] : undefined
                            return (
                              <button
                                key={sIdx}
                                type="button"
                                className={`bd-gem-pill${supInfo?.gemKind === 'lineage' ? ' bd-gem-pill--lineage' : ''}`}
                                onMouseEnter={(ev) => handleGemHover(sup.itemId, ev)}
                                onMouseLeave={() => setHoverTip(null)}
                              >
                                {supInfo?.icon && <img src={fxAssetSrc(supInfo.icon)} alt="" width={16} height={16} />}
                                <span>{gemDisplayName(supInfo, sup.name, lang)}</span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {activePersonal.uniqueNames.length > 0 && (
                <div className="bd-section">
                  <h3 className="bd-section-title">{tr('builds.section.gear')}</h3>
                  <div className="bd-slot-list">
                    {activePersonal.uniqueNames.map((u, idx) => {
                      const uInfo = u.itemId != null ? buildsCatalog.uniques[u.itemId] : undefined
                      const pHit = prices?.byNameLower[u.name.toLowerCase()]
                      return (
                        <div key={idx} className="bd-slot-card bd-slot-card--unique">
                          <div className="bd-slot-head">
                            <span className="bd-slot-pos">{u.slot}</span>
                            <button
                              type="button"
                              className="bd-unique-trigger"
                              onMouseEnter={(ev) => handleUniqueHover(u.itemId, ev)}
                              onMouseLeave={() => setHoverTip(null)}
                            >
                              {uInfo?.icon && <img src={fxAssetSrc(uInfo.icon)} alt="" width={26} height={26} />}
                              <span className="bd-unique-name">{uInfo ? uniqueDisplayName(uInfo, lang) : u.name}</span>
                            </button>
                            {pHit && (
                              <span className="bd-price-tag">
                                {formatBuildCost(pHit.priceEx, divRate > 0 ? pHit.priceEx / divRate : 0, divRate)}
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {activePersonal.passiveNodeIds.length > 0 && (() => {
                const parsedIds = activePersonal.passiveNodeIds.map((x) => Number(x)).filter((n) => Number.isFinite(n) && buildsCatalog.passiveTree.nodes[n])
                const mainIds = parsedIds.filter((n) => !buildsCatalog.passiveTree.nodes[n]?.ascendancyId)
                const ascIds = parsedIds.filter((n) => Boolean(buildsCatalog.passiveTree.nodes[n]?.ascendancyId))
                const inferredAscId = ascIds.map((n) => buildsCatalog.passiveTree.nodes[n]?.ascendancyId).find(Boolean) ?? null
                if (mainIds.length === 0) return null
                const synthStage: BuildStage = {
                  id: `personal:${activePersonal.id}`,
                  buildId: activePersonal.id,
                  stageKey: 'endgame_bis',
                  sort: 0,
                  title: { en: activePersonal.name, cn: activePersonal.name, tw: activePersonal.name },
                  levelRange: `Lv ${activePersonal.level}`,
                  ascendancyOrder: [],
                  keystones: [],
                  skillGroups: [],
                  regexPreset: null,
                  passiveNodes: mainIds,
                  ascendancyNodes: ascIds,
                  passiveMeta: inferredAscId
                    ? { classStart: mainIds[0] ?? 0, ascStart: ascIds[0] ?? 0, ascendancyId: inferredAscId, anointSkill: null, coreNotables: [], weaponSet1: [], weaponSet2: [], jewelNotes: [] }
                    : null,
                  notes: { en: '', cn: '', tw: '' },
                  slots: []
                }
                return (
                  <PassiveTreeBlueprintCard
                    tree={buildsCatalog.passiveTree}
                    stage={synthStage}
                    stages={[synthStage]}
                    classCode={activePersonal.className}
                    ascendancyLabel={activePersonal.ascendancy}
                    lang={lang}
                  />
                )
              })()}
            </div>
          ) : activeEntry && activeArch && activeStage ? (
            <div className="bd-detail-inner">
              {/* 顶部摘要 Hero 卡 */}
              <div className="bd-hero">
                <div className="bd-hero-top">
                  <div className="bd-hero-id">
                    <div className="bd-hero-icons">
                      <img
                        className="bd-hero-portrait"
                        src={fxAssetSrc(buildAscendancyIconPath(activeArch.ascendancy.en, activeArch.classCode))}
                        alt=""
                        width={46}
                        height={46}
                      />
                      {activeEntry.mainSkillId != null && buildsCatalog.gems[activeEntry.mainSkillId]?.icon && (
                        <img
                          className="bd-hero-icon"
                          src={fxAssetSrc(buildsCatalog.gems[activeEntry.mainSkillId].icon!)}
                          alt=""
                          width={38}
                          height={38}
                          onMouseEnter={(ev) => handleGemHover(activeEntry.mainSkillId, ev)}
                          onMouseLeave={() => setHoverTip(null)}
                        />
                      )}
                    </div>
                    <div>
                      <div className="bd-hero-title-row">
                        <h2 className="bd-hero-title">{pickTri(activeEntry.title, lang)}</h2>
                        <span className={`bd-badge bd-badge--tr-${activeEntry.transitionType}`}>
                          {tr(`builds.transition.${activeEntry.transitionType}`)}
                        </span>
                        {activeEntry.track === 'season' && activeEntry.ninjaStats ? (
                          <span className="bd-ninja-pill">
                            poe.ninja {activeEntry.ninjaStats.sharePct.toFixed(1)}% · {tr(`builds.snapshot.${activeEntry.ninjaStats.snapshot}`)}
                          </span>
                        ) : (
                          <span className={`bd-status-pill bd-status--${activeEntry.status}`}>
                            {tr(`builds.status.${activeEntry.status}`)} · v{activeEntry.gameVersion}
                          </span>
                        )}
                      </div>
                      <div className="bd-hero-sub">
                        <span>{pickTri(CLASS_LABELS[activeArch.classCode], lang) || activeArch.classCode}</span>
                        <span>·</span>
                        <strong>{pickTri(activeArch.ascendancy, lang)}</strong>
                        <span>·</span>
                        <span>{activeEntry.leagueId || 'Standard'}</span>
                        {activeEntry.ninjaStats?.ssfViable && <span className="bd-micro-tag">{tr('builds.meta.ssf')}</span>}
                        {activeEntry.ninjaStats?.hcViable && <span className="bd-micro-tag">{tr('builds.meta.hc')}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="bd-hero-actions">
                    <button
                      type="button"
                      className={`btn${favSet.has(activeEntry.id) ? ' btn-primary' : ''}`}
                      onClick={() => toggleFavorite(activeEntry.id)}
                    >
                      {favSet.has(activeEntry.id) ? `★ ${tr('builds.action.favorited')}` : `☆ ${tr('builds.action.favorite')}`}
                    </button>
                    {siblingTrackEntry && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setTrack(siblingTrackEntry.track)
                          setSelectedId(siblingTrackEntry.id)
                        }}
                      >
                        {t('builds.action.compareTrack', lang, {
                          track: siblingTrackEntry.track === 'season' ? tr('builds.track.season') : tr('builds.track.standard')
                        })}
                      </button>
                    )}
                    <button type="button" className="btn" onClick={() => void handleExportIngame()}>
                      {tr('builds.action.exportIngame')}
                    </button>
                    <button type="button" className="btn" onClick={() => void handleSyncFilter()}>
                      {tr('builds.action.filterSync')}
                    </button>
                    <button type="button" className="btn" onClick={handleOpenNinja}>
                      {tr('builds.action.ninja')} ↗
                    </button>
                  </div>
                </div>

                <p className="bd-hero-summary">{pickTri(activeArch.summary, lang)}</p>

                {/* 四维评级条 */}
                <div className="bd-ratings-grid">
                  <RatingBar label={tr('builds.rating.starter')} score={activeEntry.ratings.starter} />
                  <RatingBar label={tr('builds.rating.clear')} score={activeEntry.ratings.clear} />
                  <RatingBar label={tr('builds.rating.boss')} score={activeEntry.ratings.boss} />
                  <RatingBar label={tr('builds.rating.tank')} score={activeEntry.ratings.tank} />
                </div>

                {/* 衔接提醒条（纯后期二号机特别警示） */}
                {activeEntry.transitionNote && (
                  <div className={`bd-transition-banner bd-transition-banner--${activeEntry.transitionType}`}>
                    <strong>{tr(`builds.transition.${activeEntry.transitionType}`)}：</strong>
                    <span>{pickTri(activeEntry.transitionNote, lang)}</span>
                  </div>
                )}
              </div>

              {/* Season 轨置顶 Patch Delta 卡 */}
              {activeEntry.patchDelta && (
                <div className="bd-delta-card">
                  <div className="bd-delta-head">
                    <span className="bd-delta-title">{tr('builds.section.delta')}</span>
                    <span className="bd-delta-ver">
                      {activeEntry.patchDelta.fromVersion && activeEntry.patchDelta.fromVersion !== activeEntry.gameVersion
                        ? `v${activeEntry.patchDelta.fromVersion} → v${activeEntry.gameVersion}`
                        : `v${activeEntry.gameVersion}`}
                    </span>
                  </div>
                  <p className="bd-delta-summary">
                    {lang === 'cn'
                      ? activeEntry.patchDelta.summaryCn
                      : lang === 'tw'
                        ? activeEntry.patchDelta.summaryTw
                        : activeEntry.patchDelta.summaryEn}
                  </p>
                  {activeEntry.patchDelta.changes.length > 0 && (
                    <ul className="bd-delta-list">
                      {activeEntry.patchDelta.changes.map((c, idx) => (
                        <li key={idx}>
                          <span className={`bd-delta-tag bd-delta-tag--${c.kind}`}>
                            {tr(`builds.delta.${c.kind}`)}
                          </span>
                          <span>{lang === 'cn' ? c.cn : lang === 'tw' ? c.tw : c.en}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* 阶段切换条（毕业 / 异界 / 开荒，默认毕业排首位）+ 当阶段实时暗金造价 */}
              <div className="bd-stage-bar">
                <div className="seg" role="tablist" aria-label="build stages">
                  {[...activeEntry.stages]
                    .sort((a, b) => {
                      const rank = (k: BuildStageKey): number =>
                        k === 'endgame_bis' ? 0 : k === 'endgame_budget' ? 1 : k === 'starter' ? 2 : 3
                      return rank(a.stageKey) - rank(b.stageKey)
                    })
                    .map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      role="tab"
                      aria-selected={activeStage.id === st.id}
                      className={`seg-btn${activeStage.id === st.id ? ' active' : ''}`}
                      onClick={() => setStageKey(st.stageKey)}
                    >
                      <span>{tr(`builds.stage.${st.stageKey}`)}</span>
                      <span className="bd-stage-lvl">{st.levelRange}</span>
                    </button>
                  ))}
                </div>

                <div className="bd-stage-cost">
                  {stageCost && stageCost.pricedCount > 0 ? (
                    <>
                      <span className="bd-cost-label">{tr('builds.cost.required')}</span>
                      <strong className="bd-cost-val">
                        {stageCost.requiredEx > 0
                          ? formatBuildCost(stageCost.requiredEx, stageCost.requiredDiv, divRate)
                          : tr('builds.cost.free')}
                      </strong>
                      {stageCost.optionalEx > 0 && (
                        <span className="bd-cost-opt">
                          +{tr('builds.cost.optional')} {formatBuildCost(stageCost.optionalEx, stageCost.optionalDiv, divRate)}
                        </span>
                      )}
                    </>
                  ) : activeStage.slots.some((sl) => sl.itemKind === 'unique') ? (
                    <span className="bd-cost-muted">{tr('builds.cost.noCache')}</span>
                  ) : (
                    <span className="bd-cost-free">{tr('builds.cost.free')}</span>
                  )}
                </div>
              </div>

              {/* 阶段指导说明 + 开荒正则快捷入口 */}
              <div className="bd-stage-notes-row">
                <p className="bd-stage-notes">{pickTri(activeStage.notes, lang)}</p>
                {activeStage.regexPreset && (
                  <button type="button" className="btn" onClick={() => handleOpenRegex('starter')}>
                    {tr('builds.action.regexStarter')} →
                  </button>
                )}
              </div>

              {/* 1. 技能与辅助宝石区（直接列技能石与辅助石，仅主技能标注核心） */}
              <div className="bd-section">
                <h3 className="bd-section-title">{tr('builds.section.skills')}</h3>
                <div className="bd-skill-list">
                  {activeStage.skillGroups.map((sg, idx) => {
                    const activeInfo = sg.activeItemId != null ? buildsCatalog.gems[sg.activeItemId] : undefined
                    const isPrimary = sg.role === 'main' || idx === 0
                    return (
                      <div key={idx} className="bd-skill-row">
                        <div className="bd-skill-gems">
                          <span className={`bd-role-dot bd-role--${sg.role}`} />
                          <button
                            type="button"
                            className={`bd-gem-pill bd-gem-pill--active bd-gem-attr--${activeInfo?.attr || 'none'}`}
                            onMouseEnter={(ev) => handleGemHover(sg.activeItemId, ev)}
                            onMouseLeave={() => setHoverTip(null)}
                          >
                            {activeInfo?.icon && <img src={fxAssetSrc(activeInfo.icon)} alt="" width={20} height={20} />}
                            <span>{gemDisplayName(activeInfo, sg.activeNameEn, lang)}</span>
                          </button>
                          {isPrimary && <span className="bd-badge bd-badge--gold">{tr('builds.skill.core')}</span>}
                          {sg.supportItemIds.length > 0 && <span className="bd-gem-sep">+</span>}
                          {sg.supportItemIds.map((sid, sIdx) => {
                            const supInfo = buildsCatalog.gems[sid]
                            return (
                              <button
                                key={`${sid}-${sIdx}`}
                                type="button"
                                className={`bd-gem-pill bd-gem-attr--${supInfo?.attr || 'none'}${supInfo?.gemKind === 'lineage' ? ' bd-gem-pill--lineage' : ''}`}
                                onMouseEnter={(ev) => handleGemHover(sid, ev)}
                                onMouseLeave={() => setHoverTip(null)}
                              >
                                {supInfo?.icon && <img src={fxAssetSrc(supInfo.icon)} alt="" width={16} height={16} />}
                                <span>{gemDisplayName(supInfo, sg.supportNamesEn[sIdx] || '', lang)}</span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* 2. 装备配置（按标准部位排序 + 暗金实时估价 + 黄装基底与关键词缀 + 一键模拟做装） */}
              <div className="bd-section">
                <h3 className="bd-section-title">{tr('builds.section.gear')}</h3>
                <div className="bd-slot-list">
                  {sortBuildSlots(activeStage.slots).map((sl) => {
                    if (sl.itemKind === 'unique') {
                      const u = sl.itemId != null ? buildsCatalog.uniques[sl.itemId] : undefined
                      const p = stageCost?.bySlotId[sl.id]
                      return (
                        <div key={sl.id} className="bd-slot-card bd-slot-card--unique">
                          <div className="bd-slot-head">
                            <span className={`bd-slot-pos${sl.slot === 'weapon2' || sl.slot === 'offhand2' ? ' bd-slot-pos--ws2' : ''}`}>{tr(`builds.slot.${sl.slot}`)}</span>
                            <button
                              type="button"
                              className="bd-unique-trigger"
                              onMouseEnter={(ev) => handleUniqueHover(sl.itemId, ev)}
                              onMouseLeave={() => setHoverTip(null)}
                            >
                              {u?.icon && <img src={fxAssetSrc(u.icon)} alt="" width={28} height={28} />}
                              <div className="bd-unique-titles">
                                <span className="bd-unique-name">{uniqueDisplayName(u, lang)}</span>
                                {u?.baseEn && <span className="bd-unique-base">{uniqueBaseName(u, lang)}</span>}
                              </div>
                            </button>
                            <span className={`bd-req-pill${sl.isRequired ? ' is-req' : ''}`}>
                              {sl.isRequired ? tr('builds.slot.required') : tr('builds.slot.optional')}
                            </span>
                            {p && (
                              <span className="bd-price-tag">
                                {formatBuildCost(p.priceEx, p.priceDiv, divRate)}
                              </span>
                            )}
                          </div>
                          {sl.note && <div className="bd-slot-note">{pickTri(sl.note, lang)}</div>}
                        </div>
                      )
                    }

                    const clsObj = sl.baseCode ? craftClassByCode.get(sl.baseCode) : undefined
                    const baseLabel = clsObj ? classLabel(clsObj, lang) : sl.baseCode || ''
                    const varShort = sl.armourCat ? variantShortLabel(sl.armourCat, lang) : null
                    return (
                      <div key={sl.id} className="bd-slot-card bd-slot-card--rare">
                        <div className="bd-slot-head">
                          <span className={`bd-slot-pos${sl.slot === 'weapon2' || sl.slot === 'offhand2' ? ' bd-slot-pos--ws2' : ''}`}>{tr(`builds.slot.${sl.slot}`)}</span>
                          <div className="bd-rare-title">
                            <strong>{baseLabel}</strong>
                            {varShort && <span className="bd-micro-tag">{varShort}</span>}
                            {sl.itemLevel && <span className="bd-micro-tag">iLv {sl.itemLevel}</span>}
                            <span className="bd-rare-badge">{tr('builds.slot.rareCraft')}</span>
                          </div>
                          <button
                            type="button"
                            className="btn btn-primary bd-craft-btn"
                            onClick={() => handleOpenCraft(activeEntry, sl)}
                          >
                            {tr('builds.action.craft')} →
                          </button>
                        </div>
                        <div className="bd-target-chips">
                          {sl.craftTargets.map((ct, tIdx) => (
                            <span key={tIdx} className={`bd-affix-chip bd-affix--${ct.gen}`}>
                              <span className="bd-affix-tier">T{ct.tier}</span>
                              <span>{lang === 'cn' ? ct.labelCn : lang === 'tw' ? ct.labelTw : ct.labelEn}</span>
                            </span>
                          ))}
                        </div>
                        {sl.note && <div className="bd-slot-note">{pickTri(sl.note, lang)}</div>}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* 3. 天赋树、固定升华圆盘、涂油与全屏官网级交互星图 */}
              <PassiveTreeBlueprintCard
                tree={buildsCatalog.passiveTree}
                stage={activeStage}
                stages={activeEntry.stages}
                classCode={activeArch.classCode}
                ascendancyLabel={pickTri(activeArch.ascendancy, lang)}
                lang={lang}
                onSelectStage={setStageKey}
              />

              {/* 核心机制 + 避坑换界石词缀与养成清单 */}
              <div className="bd-two-col">
                <div className="bd-section">
                  <h3 className="bd-section-title">{tr('builds.section.mechanics')}</h3>
                  <ul className="bd-mech-list">
                    {activeArch.mechanics.map((m, i) => (
                      <li key={i}>{pickTri(m, lang)}</li>
                    ))}
                  </ul>
                </div>

                <div className="bd-section">
                  <div className="bd-section-head-row">
                    <h3 className="bd-section-title">{tr('builds.section.avoidMaps')}</h3>
                    {activeArch.avoidMapMods.length > 0 && (
                      <button type="button" className="btn" onClick={() => handleOpenRegex('avoid_maps')}>
                        {tr('builds.action.regexAvoid')} →
                      </button>
                    )}
                  </div>
                  <div className="bd-avoid-list">
                    {activeArch.avoidMapMods.map((am, i) => (
                      <span key={i} className="bd-avoid-chip">
                        {lang === 'cn' ? am.cn : lang === 'tw' ? am.tw : am.en}
                      </span>
                    ))}
                  </div>

                  {/* 个人养成进度清单 */}
                  <h3 className="bd-section-title bd-mt">{tr('builds.section.checklist')}</h3>
                  <div className="bd-check-list">
                    {[
                      { k: 'asc1', label: `1st/2nd ${pickTri(activeArch.ascendancy, lang)}` },
                      { k: 'asc4', label: `3rd/4th ${pickTri(activeArch.ascendancy, lang)}` },
                      { k: 'gems', label: `${tr('builds.section.skills')} (5L / 6L)` },
                      { k: 'gear', label: `${tr(`builds.stage.${activeStage.stageKey}`)} · ${tr('builds.section.gear')}` }
                    ].map((item) => {
                      const checked = Boolean(userState.checklist[`${activeEntry.id}:${item.k}`])
                      return (
                        <label key={item.k} className={`bd-check-item${checked ? ' is-done' : ''}`}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCheck(activeEntry.id, item.k)}
                          />
                          <span>{item.label}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="bd-empty-detail">
              {emptyListMessage}
            </div>
          )}
        </section>
      </div>

      {/* 悬浮官方三语 Tooltip（复用宝石与暗金基座） */}
      {hoverTip?.kind === 'gem' && (
        <GemTooltip detail={hoverTip.detail} lang={lang} anchor={hoverTip.anchor} />
      )}
      {hoverTip?.kind === 'unique' && (
        <UniqueHoverTooltip entry={hoverTip.entry} lang={lang} anchor={hoverTip.anchor} />
      )}

      {/* PoB2 / pobb.in 导入弹窗 */}
      {importOpen && (
        <div
          className="bd-modal-mask"
          role="dialog"
          aria-modal="true"
          aria-label={tr('builds.import.title')}
          onClick={(e) => {
            if (e.target === e.currentTarget && !importBusy) setImportOpen(false)
          }}
        >
          <div className="bd-modal">
            <h3 className="bd-modal-title">{tr('builds.import.title')}</h3>

            <label className="bd-field">
              <span>{tr('builds.import.nameLabel')}</span>
              <input
                type="text"
                className="input"
                value={importName}
                onChange={(e) => setImportName(e.target.value)}
                disabled={importBusy}
              />
            </label>

            <label className="bd-field">
              <span>{tr('builds.import.codeLabel')}</span>
              <textarea
                className="input bd-textarea"
                rows={5}
                value={importInput}
                onChange={(e) => setImportInput(e.target.value)}
                placeholder="https://pobb.in/...  or  eNrt..."
                disabled={importBusy}
              />
            </label>

            {importError && <div className="bd-modal-err">{importError}</div>}

            <div className="bd-modal-actions">
              <button type="button" className="btn" onClick={() => setImportOpen(false)} disabled={importBusy}>
                {tr('builds.import.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleImportSubmit()}
                disabled={importBusy || !importInput.trim()}
              >
                {importBusy ? tr('builds.import.running') : tr('builds.import.submit')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
