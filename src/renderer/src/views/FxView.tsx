/**
 * 特效屏蔽视图：左侧栏（状态卡 + 大类开关 + 推荐档 + 应用/还原），
 * 右侧主体为「技能定向屏蔽」大面积多列网格（搜索 + 分段过滤 + 批量操作）。
 * 应用与汉化共用同一 apply 通道，一次写回 l10n + fx + skillDirs。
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

/** 悬浮态：当前展示 tooltip 的目录 + 宝石详情 + 触发单元格矩形。 */
type HoverState = { dir: string; detail: FxGemDetail; anchor: DOMRect }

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
  const [skills, setSkills] = useState<FxSkillEntry[]>([])
  const [query, setQuery] = useState('')
  const [filterMode, setFilterMode] = useState<FilterMode>('all')
  const [gemDetails, setGemDetails] = useState<FxGemDetails>({})
  const [hover, setHover] = useState<HoverState | null>(null)
  // 悬浮延时句柄（卸载时清理，防止定时器回调操作已卸载组件）。
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    window.pot.gamefiles.fxSkills().then(setSkills)
    // 后台拉一次宝石详情表，缺失或失败均返回空表，不阻塞网格渲染。
    window.pot.gamefiles.fxGemDetails().then(setGemDetails)
  }, [])

  // 卸载时清掉悬浮定时器。
  useEffect(() => {
    return () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current)
    }
  }, [])

  // 进入单元格：延时 HOVER_DELAY 后显示（仅当有 gemId 且详情存在）。
  const onCellEnter = (s: FxSkillEntry, el: HTMLElement): void => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    const detail = s.gemId ? gemDetails[s.gemId] : undefined
    if (!detail) return
    const rect = el.getBoundingClientRect()
    hoverTimer.current = setTimeout(() => {
      setHover({ dir: s.dir, detail, anchor: rect })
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

  const toggleSkill = (dir: string): void => {
    setDirs(skillDirs.includes(dir) ? skillDirs.filter((d) => d !== dir) : [...skillDirs, dir])
  }

  // 切换收藏：立即写回，收藏与屏蔽选择互不影响。
  const toggleFav = (dir: string): void => {
    const next = favs.includes(dir) ? favs.filter((d) => d !== dir) : [...favs, dir]
    setFavs(next)
    persist(cats, skillDirs, next)
  }

  // 仅展示已对齐（有 gemId）的技能：未对齐目录暂不展示，数据仍完整保留在 fx-skills.json，不做删除。
  const aligned = useMemo(() => skills.filter((s) => s.gemId), [skills])

  // 搜索 + 分段过滤叠加；纯按显示名排序（收藏不置顶，避免点星时单元格跳位，看收藏组用「收藏」chip）。
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const selectedSet = new Set(skillDirs)
    const favSet = new Set(favs)
    const match = (s: FxSkillEntry): boolean => {
      if (filterMode === 'fav' && !favSet.has(s.dir)) return false
      if (filterMode === 'selected' && !selectedSet.has(s.dir)) return false
      return (
        !q ||
        s.dir.toLowerCase().includes(q) ||
        s.nameEn.toLowerCase().includes(q) ||
        (s.nameCn ?? '').toLowerCase().includes(q) ||
        (s.nameTw ?? '').toLowerCase().includes(q)
      )
    }
    const list = aligned.filter(match)
    return list.sort((a, b) => skillLabel(a, lang).localeCompare(skillLabel(b, lang)))
  }, [aligned, query, filterMode, skillDirs, favs, lang])

  // 全选：把当前筛选可见项全部并入已选。
  const selectAllVisible = (): void => {
    const merged = new Set(skillDirs)
    for (const s of filtered) merged.add(s.dir)
    setDirs([...merged])
  }

  // 反选：仅对当前筛选可见项逐个取反，不影响不可见项。
  const invertVisible = (): void => {
    const next = new Set(skillDirs)
    for (const s of filtered) {
      if (next.has(s.dir)) next.delete(s.dir)
      else next.add(s.dir)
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

  const onApply = (): void => {
    // 一次写回：本页特效开关 + 设置中已存的汉化开关一并提交。
    void gp.apply({
      l10n: settings.l10nOptions ?? { simplified: false, tierGold: false, priceInject: false },
      fx: { categories: cats },
      skillDirs
    })
  }

  const filterChips: FilterMode[] = ['all', 'fav', 'selected']

  return (
    <div className="fx-layout">
      <div className="fx-side">
        <GamePatchStatusCard status={gp.status} />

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

          <div className="gp-note">{t('gamefiles.combinedWriteNote')}</div>

          <GamePatchActions
            disabled={disabled}
            busy={gp.busy}
            progress={gp.progress}
            stages={gp.stages}
            result={gp.lastResult}
            onApply={onApply}
            onRestore={() => void gp.restore()}
            canRestore={gp.status?.state === 'patched' || gp.status?.state === 'game-updated'}
          />
        </section>
      </div>

      <section className="settings-card fx-skills-card">
        <div className="gp-card-head">
          <h3>{t('fxView.skills.title')}</h3>
          <span className="gp-status-line">
            {t('fxView.skills.stats', {
              shown: filtered.length,
              total: aligned.length,
              n: skillDirs.length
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
          {filtered.map((s) => (
            <label
              className={`fx-skill-cell${skillDirs.includes(s.dir) ? ' on' : ''}`}
              key={s.dir}
              onMouseEnter={(e) => onCellEnter(s, e.currentTarget)}
              onMouseLeave={onCellLeave}
            >
              <input
                type="checkbox"
                checked={skillDirs.includes(s.dir)}
                disabled={gp.busy}
                onChange={() => toggleSkill(s.dir)}
              />
              {s.icon ? (
                <img className="fx-skill-icon" src={fxAssetSrc(s.icon)} alt="" loading="lazy" />
              ) : (
                <span className="fx-skill-icon fx-skill-icon-empty" />
              )}
              <span className="fx-skill-name">{skillLabel(s, lang)}</span>
              {/* 星标在 label 内部，须阻止默认与冒泡，否则点击会连带勾选屏蔽框；补丁进行中仍可收藏。 */}
              <button
                type="button"
                className={`fx-skill-fav${favs.includes(s.dir) ? ' on' : ''}`}
                aria-label={t(favs.includes(s.dir) ? 'fxView.skills.favRemove' : 'fxView.skills.favAdd')}
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  toggleFav(s.dir)
                }}
              >
                {favs.includes(s.dir) ? '★' : '☆'}
              </button>
            </label>
          ))}
        </div>
      </section>

      {hover && (
        <GemTooltip detail={hover.detail} lang={lang} dir={hover.dir} anchor={hover.anchor} />
      )}
    </div>
  )
}
