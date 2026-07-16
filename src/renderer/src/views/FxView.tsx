/**
 * 特效屏蔽视图：左侧栏（状态卡 + 大类开关 + 推荐档 + 应用/还原），
 * 右侧主体为「技能定向屏蔽」大面积多列网格（搜索 + 分段过滤 + 批量操作）。
 * 应用只提交本页特效开关（domain='fx'）；汉化侧由 main 沿用上次实际应用状态，两页语义独立。
 * author: wangjie
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import type { FxCategoryKey, FxGemDetail, FxGemDetails, FxSkillEntry } from '@shared/gamefiles'
import { GamePatchStatusCard } from '../components/GamePatchStatusCard'
import { GamePatchActions } from '../components/GamePatchActions'
import { GemTooltip } from '../components/poe-tooltip/GemTooltip'
import { useGamePatch } from './useGamePatch'
import { useT } from '../i18n'
import { useAppStore } from '../store'
import { fxAssetSrc } from '../lib/icon'
import { getFxSkills, getFxGemDetails, peekFxSkills, peekFxGemDetails } from '../lib/gamedataCache'

/** 大类开关顺序（地面特效注明保留致命地板）。 */
const CATEGORY_KEYS: FxCategoryKey[] = [
  'particles',
  'effects',
  'ground',
  'env',
  'mtx',
  'allSounds',
  'skillSounds',
  'monsterSounds'
]

/** 推荐档（安全项）：粒子 + MTX + 环境天气（对照 fx/categories RECOMMENDED_CATEGORIES）。 */
const RECOMMENDED: FxCategoryKey[] = ['particles', 'mtx', 'env']

/** 技能列表过滤模式：全部 / 仅收藏 / 仅已选。 */
type FilterMode = 'all' | 'fav' | 'selected'

/** 悬浮态：当前展示 tooltip 的目录（多目录换行拼接）+ 宝石详情 + 触发单元格矩形。 */
type HoverState = { dir: string; detail: FxGemDetail; anchor: DOMRect }

/** 技能组：同一 gemId 聚合出的一张卡片（一 gemId 可对应多个特效目录 dir）。 */
type SkillGroup = { gemId: string; dirs: string[]; rep: FxSkillEntry }

/** 悬浮显示延时（ms），避免快速划过时闪现。 */
const HOVER_DELAY = 150

/** 技能三语显示名（按当前显示语言优先，回退英文内部名）。 */
function skillLabel(s: FxSkillEntry, lang: 'cn' | 'tw' | 'en'): string {
  if (lang === 'cn') return s.nameCn ?? s.nameEn
  if (lang === 'tw') return s.nameTw ?? s.nameEn
  return s.nameEn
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

  const [cats, setCats] = useState<FxCategoryKey[]>(settings.fxOptions?.categories ?? [])
  const [skillDirs, setSkillDirs] = useState<string[]>(settings.fxSkills ?? [])
  // 用户收藏的技能目录（本地态），初始化自设置，settings 变化时同步。
  const [favs, setFavs] = useState<string[]>(settings.fxFavorites ?? [])
  // 初始值同步取模块缓存已解析值：缓存命中时首帧即完整网格，消除空白首帧。
  const [skills, setSkills] = useState<FxSkillEntry[]>(() => peekFxSkills() ?? [])
  const [query, setQuery] = useState('')
  const [filterMode, setFilterMode] = useState<FilterMode>('all')
  const [gemDetails, setGemDetails] = useState<FxGemDetails>(() => peekFxGemDetails() ?? {})
  const [hover, setHover] = useState<HoverState | null>(null)
  // 悬浮延时句柄（卸载时清理，防止定时器回调操作已卸载组件）。
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    // 走模块级缓存：首挂发 IPC，后续复用；命中时 promise 立即 resolve、setState 同引用 React 自动 bail out。
    getFxSkills().then(setSkills)
    // 后台拉一次宝石详情表，缺失或失败均返回空表，不阻塞网格渲染。
    getFxGemDetails().then(setGemDetails)
  }, [])

  // 卸载时清掉悬浮定时器。
  useEffect(() => {
    return () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current)
    }
  }, [])

  // 进入单元格：延时 HOVER_DELAY 后显示（用组代表 rep.gemId 查详情，dir 拼全组目录换行展示）。
  const onCellEnter = (g: SkillGroup, el: HTMLElement): void => {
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
    setCats(settings.fxOptions?.categories ?? [])
  }, [settings.fxOptions])
  useEffect(() => {
    setSkillDirs(settings.fxSkills ?? [])
  }, [settings.fxSkills])
  useEffect(() => {
    setFavs(settings.fxFavorites ?? [])
  }, [settings.fxFavorites])

  // 统一持久化：把当前分类/屏蔽/收藏一并写回，避免局部覆盖丢失其它字段。
  const persist = (nextCats: FxCategoryKey[], nextDirs: string[], nextFavs: string[]): void => {
    onSaveSettings({
      ...settings,
      fxOptions: { categories: nextCats },
      fxSkills: nextDirs,
      fxFavorites: nextFavs
    })
  }

  const toggleCat = (k: FxCategoryKey): void => {
    const next = cats.includes(k) ? cats.filter((c) => c !== k) : [...cats, k]
    setCats(next)
    persist(next, skillDirs, favs)
  }

  const applyRecommended = (): void => {
    setCats([...RECOMMENDED])
    persist([...RECOMMENDED], skillDirs, favs)
  }

  const setDirs = (next: string[]): void => {
    setSkillDirs(next)
    persist(cats, next, favs)
  }

  // 统一写回收藏列表：收藏与屏蔽选择互不影响。
  const setFavList = (next: string[]): void => {
    setFavs(next)
    persist(cats, skillDirs, next)
  }

  // 切换整组屏蔽：组内全部 dirs 已选中则一并移除，否则一并补齐（一次 setDirs）。
  const toggleGroup = (g: SkillGroup): void => {
    const selectedSet = new Set(skillDirs)
    if (g.dirs.every((d) => selectedSet.has(d))) {
      const drop = new Set(g.dirs)
      setDirs(skillDirs.filter((d) => !drop.has(d)))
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

  // 搜索 + 分段过滤叠加（组级）；纯按显示名排序（收藏不置顶，避免点星时单元格跳位）。
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const selectedSet = new Set(skillDirs)
    const favSet = new Set(favs)
    const match = (g: SkillGroup): boolean => {
      // fav/selected 模式按「组内任一目录命中」判定：部分选中也归入「已选」，便于发现并补齐。
      if (filterMode === 'fav' && !g.dirs.some((d) => favSet.has(d))) return false
      if (filterMode === 'selected' && !g.dirs.some((d) => selectedSet.has(d))) return false
      const rep = g.rep
      return (
        !q ||
        rep.nameEn.toLowerCase().includes(q) ||
        (rep.nameCn ?? '').toLowerCase().includes(q) ||
        (rep.nameTw ?? '').toLowerCase().includes(q) ||
        g.dirs.some((d) => d.toLowerCase().includes(q))
      )
    }
    const list = grouped.filter(match)
    return list.sort((a, b) => skillLabel(a.rep, lang).localeCompare(skillLabel(b.rep, lang)))
  }, [grouped, query, filterMode, skillDirs, favs, lang])

  // 全选：把当前筛选可见组的所有 dirs 并入已选。
  const selectAllVisible = (): void => {
    const merged = new Set(skillDirs)
    for (const g of filtered) for (const d of g.dirs) merged.add(d)
    setDirs([...merged])
  }

  // 反选（组级）：可见组内全选中则移除该组全部 dirs，否则补齐该组全部 dirs；不影响不可见组。
  const invertVisible = (): void => {
    const selectedSet = new Set(skillDirs)
    const next = new Set(skillDirs)
    for (const g of filtered) {
      if (g.dirs.every((d) => selectedSet.has(d))) for (const d of g.dirs) next.delete(d)
      else for (const d of g.dirs) next.add(d)
    }
    setDirs([...next])
  }

  // 清空：清空全部已选（不限筛选）。
  const clearAll = (): void => {
    setDirs([])
  }

  const running = gp.status?.gameRunning ?? false
  const noPath = !(gp.status?.hasGamePath ?? false)
  const disabled = gp.busy || running || noPath
  const canRestore = gp.status?.state === 'patched' || gp.status?.state === 'game-updated'

  // 进度/结果归属：记录本次操作由哪张卡发起（大类卡 'cats' / 技能卡 'skills'），
  // 只把 gp.progress / gp.lastResult 传给发起卡，另一卡传 null；结束（busy→false）不清，让结果留在发起卡。
  const [pendingAction, setPendingAction] = useState<'cats' | 'skills' | null>(null)

  // 大类卡应用：只提交特效大类（domain='fx'，不动定向技能）；汉化/技能屏蔽由 main 沿用 applied。
  const onApplyCats = (): void => {
    setPendingAction('cats')
    void gp.apply({ domain: 'fx', fx: { categories: cats } })
  }
  // 技能卡应用：只提交定向屏蔽技能（domain='fxSkills'，不动大类）；汉化/大类由 main 沿用 applied。
  const onApplySkills = (): void => {
    setPendingAction('skills')
    void gp.apply({ domain: 'fxSkills', skillDirs })
  }
  // 还原为全局操作，结果归属大类卡（'cats'）。
  const onRestore = (): void => {
    setPendingAction('cats')
    void gp.restore()
  }

  const filterChips: FilterMode[] = ['all', 'fav', 'selected']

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
            <h3>{t('fxView.categories.title')}</h3>
            <button className="btn ghost sm" disabled={gp.busy} onClick={applyRecommended}>
              {t('fxView.recommended')}
            </button>
          </div>
          <p>{t('fxView.categories.desc')}</p>
          <div className="gp-toggles">
            {CATEGORY_KEYS.map((k) => (
              <label className="toggle-row" key={k}>
                <input
                  type="checkbox"
                  checked={cats.includes(k)}
                  disabled={gp.busy}
                  onChange={() => toggleCat(k)}
                />
                <span className="toggle-label">
                  <strong>{t(`fxView.category.${k}.title`)}</strong>
                  <span>{t(`fxView.category.${k}.hint`)}</span>
                </span>
              </label>
            ))}
          </div>

          <GamePatchActions
            disabled={disabled}
            busy={gp.busy}
            progress={pendingAction === 'cats' ? gp.progress : null}
            stages={gp.stages}
            result={pendingAction === 'cats' ? gp.lastResult : null}
            onApply={onApplyCats}
            onRestore={onRestore}
            canRestore={canRestore}
          />
        </section>

        {/* 游戏更新状态卡：贴右栏底部（margin-top:auto），大类屏蔽之下。 */}
        <GamePatchStatusCard
          status={gp.status}
          onIgnoreForeign={(files) => void gp.ignoreForeign(files)}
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
              onClick={() => setFilterMode(m)}
            >
              {t(`fxView.skills.filter.${m}`)}
            </button>
          ))}
        </div>

        {/* 网格滚动会使悬浮锚点矩形失效，滚动即隐藏 tooltip。 */}
        <div className="fx-skill-grid" onScroll={onCellLeave}>
          {filtered.length === 0 && <div className="gp-skill-empty">{t('fxView.skills.empty')}</div>}
          {filtered.map((g) => {
            const rep = g.rep
            // 勾选态=组内 dirs 全部选中；收藏态=组内任一 dir 已收藏。
            const checked = g.dirs.every((d) => selectedSet.has(d))
            const fav = g.dirs.some((d) => favSet.has(d))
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
                {/* 多目录角标：同名技能聚合的 dir 数（×N），小字灰色不抢眼。 */}
                {g.dirs.length > 1 && <span className="fx-skill-multi">×{g.dirs.length}</span>}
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

        {/* 技能定向屏蔽的应用区（仅提交 skillDirs，不带全局还原）：进度/结果仅在本卡发起时显示。 */}
        <GamePatchActions
          disabled={disabled}
          busy={gp.busy}
          progress={pendingAction === 'skills' ? gp.progress : null}
          stages={gp.stages}
          result={pendingAction === 'skills' ? gp.lastResult : null}
          onApply={onApplySkills}
          canRestore={canRestore}
        />
      </section>

      {hover && (
        <GemTooltip detail={hover.detail} lang={lang} dir={hover.dir} anchor={hover.anchor} />
      )}
    </div>
  )
}
