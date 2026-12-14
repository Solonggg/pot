/**
 * 特效屏蔽视图：左列为「技能定向屏蔽」大面积多列网格（搜索 + 分段过滤 + 批量操作），
 * 右列为「屏蔽维度」全局开关卡（含应用/还原操作区）+ 底部状态卡。
 * 屏蔽维度：全局维度作用于全部已勾选技能；单个技能可在其卡片齿轮里自定义覆盖
 * （有自定义即完全按自定义，不再看全局）。每技能弹层只渲染该技能实际存在的维度（来自运行时扫描）。
 * 应用只提交本页定向屏蔽（domain='fxSkills'）；汉化/大类由 main 沿用上次实际应用状态。
 * author: wangjie
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import type { FxDim, FxDimsResult, FxGemDetail, FxGemDetails, FxSkillEntry } from '@shared/gamefiles'
import { DEFAULT_FX_DIMS } from '@shared/gamefiles'
import { GamePatchStatusCard } from '../components/GamePatchStatusCard'
import { GamePatchActions } from '../components/GamePatchActions'
import { Switch } from '../components/Switch'
import { GemTooltip } from '../components/poe-tooltip/GemTooltip'
import { useGamePatch } from './useGamePatch'
import { useT } from '../i18n'
import { useAppStore } from '../store'
import { fxAssetSrc } from '../lib/icon'
import { getFxSkills, getFxGemDetails, peekFxSkills, peekFxGemDetails } from '../lib/gamedataCache'

/** 屏蔽维度卡开关顺序（声音默认保留，排在末尾）。 */
const DIM_ROWS: FxDim[] = ['particles', 'trails', 'lights', 'shake', 'epk', 'sounds']

/** 维度弹层 chips 的固定顺序（particles,trails,lights,shake,sounds,epk）。 */
const DIM_ORDER: FxDim[] = ['particles', 'trails', 'lights', 'shake', 'sounds', 'epk']

/** 技能列表过滤模式：全部 / 仅收藏 / 仅已选。 */
type FilterMode = 'all' | 'fav' | 'selected'

/** 悬浮态：当前展示 tooltip 的目录（多目录换行拼接）+ 宝石详情 + 触发单元格矩形。 */
type HoverState = { dir: string; detail: FxGemDetail; anchor: DOMRect }

/** 技能组：同一 gemId 聚合出的一张卡片（一 gemId 可对应多个特效目录 dir）。 */
type SkillGroup = { gemId: string; dirs: string[]; rep: FxSkillEntry }

/** 维度弹层态：目标技能组 + 触发齿轮矩形。 */
type PopState = { group: SkillGroup; anchor: DOMRect }

/** 悬浮显示延时（ms），避免快速划过时闪现。 */
const HOVER_DELAY = 150

/** 技能三语显示名（按当前显示语言优先，回退英文内部名）。 */
function skillLabel(s: FxSkillEntry, lang: 'cn' | 'tw' | 'en'): string {
  if (lang === 'cn') return s.nameCn ?? s.nameEn
  if (lang === 'tw') return s.nameTw ?? s.nameEn
  return s.nameEn
}

/** 齿轮图标（内联 SVG，feather settings）。 */
function GearIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

/**
 * 维度弹层：fixed 定位于齿轮矩形下方。跟随全局勾选时 chips 禁用（视觉降权）；
 * 取消跟随以全局维度为初值生成自定义条目，chips 可点；重新跟随删除自定义条目。
 * 关闭：点击弹层外、Esc（网格滚动由父层 onScroll 关闭）。只渲染该组实际存在的维度；
 * 未同步过特效分类时改为提示去设置页同步。
 */
function FxDimsPopover({
  group,
  name,
  anchor,
  globalDims,
  customDims,
  dimsResult,
  onWrite,
  onClose
}: {
  group: SkillGroup
  name: string
  anchor: DOMRect
  globalDims: FxDim[]
  customDims: Record<string, FxDim[]>
  dimsResult: FxDimsResult | null
  /** 写入该组自定义维度（dims=null 表示删除自定义，回到跟随全局）。 */
  onWrite(g: SkillGroup, dims: FxDim[] | null): void
  onClose(): void
}): JSX.Element {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  // 该组是否已有自定义条目（组内任一 dir 有条目即视为已自定义；写入时同步全组）。
  const customKey = group.dirs.find((d) => d in customDims)
  const following = customKey === undefined
  const effective = following ? globalDims : customDims[customKey as string]

  // 该组实际存在的维度并集（未同步时为空，显示未同步提示）。
  const avail = new Set<FxDim>()
  if (dimsResult) {
    for (const d of group.dirs) for (const dim of dimsResult.dims[d] ?? []) avail.add(dim)
  }
  const availOrdered = DIM_ORDER.filter((d) => avail.has(d))
  // 未同步过特效分类（无缓存 / 缓存空）：提示去设置页同步，不渲染 chips。
  const notSynced = dimsResult === null || dimsResult.indexSha === ''

  const toggleFollow = (): void => {
    onWrite(group, following ? [...globalDims] : null)
  }
  const toggleChip = (dim: FxDim): void => {
    if (following) return
    const next = effective.includes(dim)
      ? effective.filter((x) => x !== dim)
      : [...effective, dim]
    onWrite(group, next)
  }

  const W = 260
  const EST_H = 220
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - W - 8))
  // 底部放不下时优先翻到锚点上方，避免被视口底缘裁切
  const top =
    anchor.bottom + 6 + EST_H > window.innerHeight - 8
      ? Math.max(8, anchor.top - EST_H - 6)
      : Math.max(8, anchor.bottom + 6)

  return (
    <div
      ref={ref}
      className="fx-dims-pop"
      role="dialog"
      aria-label={t('fxView.dims.title')}
      style={{ left, top, width: W }}
    >
      <div className="fx-dims-pop-title">{t('fxView.dims.popTitle', { name })}</div>
      <div className="fx-dims-follow">
        <Switch checked={following} onChange={toggleFollow} label={t('fxView.dims.follow')} />
      </div>
      {notSynced ? (
        <div className="fx-dims-notice">
          <span>{t('fxView.dims.notSynced')}</span>
          <button
            type="button"
            className="btn ghost sm"
            onClick={() => {
              useAppStore.getState().setView('settings')
              onClose()
            }}
          >
            {t('fxView.dims.goSync')}
          </button>
        </div>
      ) : (
        <div className="fx-dims-chips">
          {availOrdered.map((dim) => (
            <button
              key={dim}
              type="button"
              className="chip"
              aria-pressed={effective.includes(dim)}
              disabled={following}
              onClick={() => toggleChip(dim)}
            >
              {t(`fxView.dims.${dim}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function FxView({
  settings,
  onSaveSettings
}: {
  settings: AppSettings
  onSaveSettings(s: AppSettings): void
}): JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const gp = useGamePatch()

  const [skillDirs, setSkillDirs] = useState<string[]>(settings.fxSkills ?? [])
  // 用户收藏的技能目录（本地态），初始化自设置，settings 变化时同步。
  const [favs, setFavs] = useState<string[]>(settings.fxFavorites ?? [])
  // 全局屏蔽维度 + 每技能自定义维度（本地编辑态，即改即存）。
  const [globalDims, setGlobalDims] = useState<FxDim[]>(settings.fxDims ?? [...DEFAULT_FX_DIMS])
  const [customDims, setCustomDims] = useState<Record<string, FxDim[]>>(settings.fxSkillDims ?? {})
  // 初始值同步取模块缓存已解析值：缓存命中时首帧即完整网格，消除空白首帧。
  const [skills, setSkills] = useState<FxSkillEntry[]>(() => peekFxSkills() ?? [])
  const [query, setQuery] = useState('')
  // 默认选中「收藏」（用户高频路径）；无任何收藏时回退「全部」，避免首开空网格。
  const [filterMode, setFilterMode] = useState<FilterMode>(() =>
    (settings.fxFavorites ?? []).length > 0 ? 'fav' : 'all'
  )
  // settings 异步就绪补一次默认：初始渲染时 fxFavorites 可能尚未加载（空数组）导致回退 'all'，
  // 就绪后若用户还没手动切过过滤，则应用收藏默认；只应用一次。
  const filterTouched = useRef(false)
  const favDefaultDone = useRef((settings.fxFavorites ?? []).length > 0)
  useEffect(() => {
    if (favDefaultDone.current || filterTouched.current) return
    if ((settings.fxFavorites ?? []).length === 0) return
    favDefaultDone.current = true
    setFilterMode('fav')
  }, [settings.fxFavorites])
  const [gemDetails, setGemDetails] = useState<FxGemDetails>(() => peekFxGemDetails() ?? {})
  const [hover, setHover] = useState<HoverState | null>(null)
  // 维度缓存结果（null=未就绪；缓存空 indexSha==='' 表示未同步过，弹层显示未同步提示）。
  const [dimsResult, setDimsResult] = useState<FxDimsResult | null>(null)
  // 维度弹层态（null=未打开）。
  const [pop, setPop] = useState<PopState | null>(null)
  // 悬浮延时句柄（卸载时清理，防止定时器回调操作已卸载组件）。
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    // 走模块级缓存：首挂发 IPC，后续复用；命中时 promise 立即 resolve、setState 同引用 React 自动 bail out。
    getFxSkills().then(setSkills)
    // 后台拉一次宝石详情表，缺失或失败均返回空表，不阻塞网格渲染。
    getFxGemDetails().then(setGemDetails)
    // 只读维度缓存（瞬时，不哈希不扫描）；未同步过时弹层提示去设置页同步。
    gp.fxDims().then(setDimsResult)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 卸载时清掉悬浮定时器。
  useEffect(() => {
    return () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current)
    }
  }, [])

  // 进入单元格：延时 HOVER_DELAY 后显示（用组代表 rep.gemId 查详情，dir 拼全组目录换行展示）。
  // 维度弹层打开期间抑制 hover。
  const onCellEnter = (g: SkillGroup, el: HTMLElement): void => {
    if (pop) return
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    const detail = g.rep.gemId ? gemDetails[g.rep.gemId] : undefined
    if (!detail) return
    const rect = el.getBoundingClientRect()
    hoverTimer.current = setTimeout(() => {
      setHover({ dir: g.dirs.join('\n'), detail, anchor: rect })
    }, HOVER_DELAY)
  }

  // 离开单元格：取消待显示定时器并隐藏。
  const onCellLeave = (): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    setHover(null)
  }

  useEffect(() => {
    setSkillDirs(settings.fxSkills ?? [])
  }, [settings.fxSkills])
  useEffect(() => {
    setFavs(settings.fxFavorites ?? [])
  }, [settings.fxFavorites])
  useEffect(() => {
    setGlobalDims(settings.fxDims ?? [...DEFAULT_FX_DIMS])
  }, [settings.fxDims])
  useEffect(() => {
    setCustomDims(settings.fxSkillDims ?? {})
  }, [settings.fxSkillDims])

  // 统一持久化：把当前屏蔽/收藏/全局维度/自定义维度一并写回，避免局部覆盖丢失其它字段。
  // 大类编辑态 fxOptions 不再由本页编辑，随 ...settings 原样保留。
  const persist = (
    nextDirs: string[],
    nextFavs: string[],
    nextDims: FxDim[],
    nextSkillDims: Record<string, FxDim[]>
  ): void => {
    onSaveSettings({
      ...settings,
      fxSkills: nextDirs,
      fxFavorites: nextFavs,
      fxDims: nextDims,
      fxSkillDims: nextSkillDims
    })
  }

  const setDirs = (next: string[]): void => {
    setSkillDirs(next)
    persist(next, favs, globalDims, customDims)
  }

  // 统一写回收藏列表：收藏与屏蔽选择互不影响。
  const setFavList = (next: string[]): void => {
    setFavs(next)
    persist(skillDirs, next, globalDims, customDims)
  }

  // 切换全局屏蔽维度开关。
  const toggleGlobalDim = (d: FxDim): void => {
    const next = globalDims.includes(d) ? globalDims.filter((x) => x !== d) : [...globalDims, d]
    setGlobalDims(next)
    persist(skillDirs, favs, next, customDims)
  }

  // 写入某技能组的自定义维度（dims=null 删除该组全部 dir 的自定义条目 → 回到跟随全局）。
  const writeCustomForGroup = (g: SkillGroup, dims: FxDim[] | null): void => {
    const next = { ...customDims }
    for (const d of g.dirs) {
      if (dims === null) delete next[d]
      else next[d] = dims
    }
    setCustomDims(next)
    persist(skillDirs, favs, globalDims, next)
  }

  // 切换整组屏蔽：组内全部 dirs 已选中则一并移除（并清掉其自定义条目），否则一并补齐。
  const toggleGroup = (g: SkillGroup): void => {
    const selectedSet = new Set(skillDirs)
    if (g.dirs.every((d) => selectedSet.has(d))) {
      const drop = new Set(g.dirs)
      const nextDirs = skillDirs.filter((d) => !drop.has(d))
      // 取消勾选：删除组内 dir 的自定义条目（不留孤儿覆盖）。
      const nextCustom = { ...customDims }
      let changed = false
      for (const d of g.dirs) if (d in nextCustom) {
        delete nextCustom[d]
        changed = true
      }
      setSkillDirs(nextDirs)
      if (changed) setCustomDims(nextCustom)
      persist(nextDirs, favs, globalDims, changed ? nextCustom : customDims)
    } else {
      const merged = new Set(skillDirs)
      for (const d of g.dirs) merged.add(d)
      setDirs([...merged])
    }
  }

  // 切换整组收藏：任一 dir 已收藏则移除全组，否则加入全组。
  const toggleGroupFav = (g: SkillGroup): void => {
    const favSet = new Set(favs)
    if (g.dirs.some((d) => favSet.has(d))) {
      const drop = new Set(g.dirs)
      setFavList(favs.filter((d) => !drop.has(d)))
    } else {
      const merged = new Set(favs)
      for (const d of g.dirs) merged.add(d)
      setFavList([...merged])
    }
  }

  // 仅展示已对齐（有 gemId）的技能：未对齐目录暂不展示，数据仍完整保留在 game.db fx_skill 表，不做删除。
  const aligned = useMemo(() => skills.filter((s) => s.gemId), [skills])

  // 按 gemId 聚合成技能组（保序）：rep 取组内 common===true 者，无则第一条（同组名称/图标一致）。
  const grouped = useMemo(() => {
    const map = new Map<string, SkillGroup>()
    for (const s of aligned) {
      const id = s.gemId as string
      const g = map.get(id)
      if (g) {
        g.dirs.push(s.dir)
        if (!g.rep.common && s.common) g.rep = s
      } else {
        map.set(id, { gemId: id, dirs: [s.dir], rep: s })
      }
    }
    return [...map.values()]
  }, [aligned])

  // 仅按显示名预排序一次（勾选/点星时不重跑 667 条 localeCompare）
  const sortedGrouped = useMemo(
    () => [...grouped].sort((a, b) => skillLabel(a.rep, lang).localeCompare(skillLabel(b.rep, lang))),
    [grouped, lang]
  )
  // 仅在 fav/selected 模式下依赖 favs/skillDirs，避免「全部」模式下勾选单技能触发整表重筛
  const activeDirs = filterMode === 'selected' ? skillDirs : null
  const activeFavs = filterMode === 'fav' ? favs : null
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const selectedSet = activeDirs ? new Set(activeDirs) : null
    const favSet = activeFavs ? new Set(activeFavs) : null
    return sortedGrouped.filter((g) => {
      if (favSet && !g.dirs.some((d) => favSet.has(d))) return false
      if (selectedSet && !g.dirs.some((d) => selectedSet.has(d))) return false
      if (!q) return true
      const rep = g.rep
      return (
        rep.nameEn.toLowerCase().includes(q) ||
        (rep.nameCn ?? '').toLowerCase().includes(q) ||
        (rep.nameTw ?? '').toLowerCase().includes(q) ||
        g.dirs.some((d) => d.toLowerCase().includes(q))
      )
    })
  }, [sortedGrouped, query, activeDirs, activeFavs])

  // 全选：把当前筛选可见组的所有 dirs 并入已选。
  const selectAllVisible = (): void => {
    const merged = new Set(skillDirs)
    for (const g of filtered) for (const d of g.dirs) merged.add(d)
    setDirs([...merged])
  }

  // 反选（组级）：可见组内全选中则移除该组全部 dirs（并清掉其自定义条目，与单组取消勾选语义一致），
  // 否则补齐该组全部 dirs；不影响不可见组。
  const invertVisible = (): void => {
    const selectedSet = new Set(skillDirs)
    const next = new Set(skillDirs)
    const nextCustom = { ...customDims }
    let customChanged = false
    for (const g of filtered) {
      if (g.dirs.every((d) => selectedSet.has(d))) {
        for (const d of g.dirs) {
          next.delete(d)
          if (d in nextCustom) {
            delete nextCustom[d]
            customChanged = true
          }
        }
      } else for (const d of g.dirs) next.add(d)
    }
    setSkillDirs([...next])
    if (customChanged) setCustomDims(nextCustom)
    persist([...next], favs, globalDims, customChanged ? nextCustom : customDims)
  }

  // 清空：清空全部已选 + 全部自定义维度条目（不限筛选）。
  const clearAll = (): void => {
    setSkillDirs([])
    setCustomDims({})
    persist([], favs, globalDims, {})
  }

  const running = gp.status?.gameRunning ?? false
  const noPath = !(gp.status?.hasGamePath ?? false)
  const disabled = gp.busy || running || noPath
  const canRestore = gp.status?.state === 'patched'

  // 技能卡应用：构造 skillDims（每个已选 dir 取 custom ?? 全局），整表随 domain='fxSkills' 提交；
  // 不对可用维度做交集（plan 对不存在的文件/块天然 no-op）。
  const onApplySkills = (): void => {
    const skillDims: Record<string, FxDim[]> = {}
    for (const d of skillDirs) skillDims[d] = customDims[d] ?? globalDims
    void gp.apply({ domain: 'fxSkills', skillDirs, skillDims })
  }
  // 按域还原：只撤特效补丁（大类 + 定向技能），汉化保留。
  const onRestore = (): void => {
    void gp.restore('fx')
  }

  // 打开维度弹层：阻断勾选/冒泡，清掉悬浮，记录锚点。
  const openPop = (g: SkillGroup, el: HTMLElement): void => {
    onCellLeave()
    setPop({ group: g, anchor: el.getBoundingClientRect() })
  }
  // 网格滚动：锚点矩形失效，隐藏 tooltip 并关闭弹层。
  const onGridScroll = (): void => {
    onCellLeave()
    setPop(null)
  }

  // 收藏放首位（默认选中项与视觉顺序一致）。
  const filterChips: FilterMode[] = ['fav', 'all', 'selected']

  // 渲染态集合：当前已屏蔽 / 已收藏目录（供勾选态、收藏态、角标判定复用）。
  const selectedSet = new Set(skillDirs)
  const favSet = new Set(favs)
  // 已屏蔽技能组数：组内任一 dir 被选中即计入（部分选中也算「已屏蔽」）。
  const blockedGroups = grouped.filter((g) => g.dirs.some((d) => selectedSet.has(d))).length

  return (
    <div className="fx-layout">
      <div className="fx-side">
        <section className="settings-card">
          <div className="gp-card-head">
            <h3>{t('fxView.dims.title')}</h3>
          </div>
          <p>{t('fxView.dims.desc')}</p>
          <div className="gp-toggles">
            {DIM_ROWS.map((d) => (
              <Switch
                key={d}
                checked={globalDims.includes(d)}
                disabled={gp.busy}
                onChange={() => toggleGlobalDim(d)}
                label={t(`fxView.dims.${d}`)}
                hint={t(`fxView.dims.${d}.hint`)}
              />
            ))}
          </div>

          {/* 应用区（提交 skillDirs + skillDims，还原只撤特效域）：随屏蔽维度卡放右栏。 */}
          <GamePatchActions
            disabled={disabled}
            busy={gp.busy}
            progress={gp.progress}
            stages={gp.stages}
            result={gp.lastResult}
            onApply={onApplySkills}
            onRestore={onRestore}
            canRestore={canRestore}
            restoreHint={t('fxView.restoreHint')}
          />
        </section>

        {/* 游戏更新状态卡：贴右栏底部（margin-top:auto），屏蔽维度之下。 */}
        <GamePatchStatusCard
          status={gp.status}
          statusError={gp.statusError}
          onRetry={() => void gp.refresh()}
          onGoSettings={() => useAppStore.getState().setView('settings')}
        />
      </div>

      <section className="settings-card fx-skills-card">
        <div className="gp-card-head">
          <h3>{t('fxView.skills.title')}</h3>
          <span className="gp-status-line">
            {t('fxView.skills.stats', {
              shown: filtered.length,
              total: grouped.length,
              n: blockedGroups
            })}
          </span>
        </div>
        <p>{t('fxView.skills.desc')}</p>

        <div className="fx-skill-toolbar">
          <input
            className="input"
            type="search"
            value={query}
            placeholder={t('fxView.skills.searchPlaceholder')}
            aria-label={t('fxView.skills.searchPlaceholder')}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="btn ghost sm" disabled={gp.busy} onClick={selectAllVisible}>
            {t('fxView.skills.selectAll')}
          </button>
          <button className="btn ghost sm" disabled={gp.busy} onClick={invertVisible}>
            {t('fxView.skills.invert')}
          </button>
          <button
            className="btn ghost sm"
            disabled={gp.busy || skillDirs.length === 0}
            onClick={clearAll}
          >
            {t('fxView.skills.clear')}
          </button>
        </div>

        <div className="fx-skill-filters">
          {filterChips.map((m) => (
            <button
              key={m}
              className="chip"
              aria-pressed={filterMode === m}
              onClick={() => {
                filterTouched.current = true
                setFilterMode(m)
              }}
            >
              {t(`fxView.skills.filter.${m}`)}
            </button>
          ))}
        </div>

        {/* 网格滚动会使悬浮/弹层锚点矩形失效，滚动即隐藏 tooltip 并关闭弹层。 */}
        <div className="fx-skill-grid" onScroll={onGridScroll}>
          {filtered.length === 0 && <div className="gp-skill-empty">{t('fxView.skills.empty')}</div>}
          {filtered.map((g) => {
            const rep = g.rep
            // 勾选态=组内 dirs 全部选中；收藏态=组内任一 dir 已收藏；自定义态=组内任一 dir 有自定义条目。
            const checked = g.dirs.every((d) => selectedSet.has(d))
            const fav = g.dirs.some((d) => favSet.has(d))
            const hasCustom = g.dirs.some((d) => d in customDims)
            return (
              <label
                className={`fx-skill-cell${checked ? ' on' : ''}`}
                key={g.gemId}
                onMouseEnter={(e) => onCellEnter(g, e.currentTarget)}
                onMouseLeave={onCellLeave}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={gp.busy}
                  onChange={() => toggleGroup(g)}
                />
                {rep.icon ? (
                  <img className="fx-skill-icon" src={fxAssetSrc(rep.icon)} alt="" loading="lazy" />
                ) : (
                  <span className="fx-skill-icon fx-skill-icon-empty" />
                )}
                <span className="fx-skill-name">{skillLabel(rep, lang)}</span>
                {/* 自定义徽标：该组有自定义维度覆盖时显示，克制小字。 */}
                {hasCustom && <span className="fx-skill-custom">{t('fxView.dims.customBadge')}</span>}
                {/* 多目录角标：同名技能聚合的 dir 数（×N），小字灰色不抢眼。 */}
                {g.dirs.length > 1 && <span className="fx-skill-multi">×{g.dirs.length}</span>}
                {/* 齿轮：仅已勾选单元格显示；有自定义时常显金色。点击打开维度弹层。 */}
                {checked && (
                  <button
                    type="button"
                    className={`fx-skill-gear${hasCustom ? ' on' : ''}`}
                    aria-label={t('fxView.dims.gearLabel')}
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      openPop(g, e.currentTarget)
                    }}
                  >
                    <GearIcon />
                  </button>
                )}
                {/* 星标在 label 内部，须阻止默认与冒泡，否则点击会连带勾选屏蔽框；补丁进行中仍可收藏。 */}
                <button
                  type="button"
                  className={`fx-skill-fav${fav ? ' on' : ''}`}
                  aria-label={t(fav ? 'fxView.skills.favRemove' : 'fxView.skills.favAdd')}
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    toggleGroupFav(g)
                  }}
                >
                  {/* 与 ItemCard 收藏星标同款 SVG 路径，统一星标图标语言 */}
                  <svg viewBox="0 0 24 24" fill={fav ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                    <path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2-5.6-3.1-5.6 3.1 1.2-6.2L3 9.5l6.3-.8z" />
                  </svg>
                </button>
              </label>
            )
          })}
        </div>

      </section>

      {hover && !pop && (
        <GemTooltip detail={hover.detail} lang={lang} dir={hover.dir} anchor={hover.anchor} />
      )}

      {pop && (
        <FxDimsPopover
          group={pop.group}
          name={skillLabel(pop.group.rep, lang)}
          anchor={pop.anchor}
          globalDims={globalDims}
          customDims={customDims}
          dimsResult={dimsResult}
          onWrite={writeCustomForGroup}
          onClose={() => setPop(null)}
        />
      )}
    </div>
  )
}
