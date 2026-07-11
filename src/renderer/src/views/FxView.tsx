/**
 * 特效屏蔽视图：左侧栏（状态卡 + 大类开关 + 推荐档 + 应用/还原），
 * 右侧主体为「技能定向屏蔽」大面积多列网格（搜索 + 分段过滤 + 批量操作）。
 * 应用与汉化共用同一 apply 通道，一次写回 l10n + fx + skillDirs。
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import type { FxCategoryKey, FxSkillEntry } from '@shared/gamefiles'
import { GamePatchStatusCard } from '../components/GamePatchStatusCard'
import { GamePatchActions } from '../components/GamePatchActions'
import { useGamePatch } from './useGamePatch'
import { useT } from '../i18n'
import { useAppStore } from '../store'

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

/** 技能列表过滤模式：全部 / 仅常用 / 仅已选。 */
type FilterMode = 'all' | 'common' | 'selected'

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
  const [skills, setSkills] = useState<FxSkillEntry[]>([])
  const [query, setQuery] = useState('')
  const [filterMode, setFilterMode] = useState<FilterMode>('all')

  useEffect(() => {
    window.pot.gamefiles.fxSkills().then(setSkills)
  }, [])

  useEffect(() => {
    setCats(settings.fxOptions?.categories ?? [])
  }, [settings.fxOptions])
  useEffect(() => {
    setSkillDirs(settings.fxSkills ?? [])
  }, [settings.fxSkills])

  const persist = (nextCats: FxCategoryKey[], nextDirs: string[]): void => {
    onSaveSettings({ ...settings, fxOptions: { categories: nextCats }, fxSkills: nextDirs })
  }

  const toggleCat = (k: FxCategoryKey): void => {
    const next = cats.includes(k) ? cats.filter((c) => c !== k) : [...cats, k]
    setCats(next)
    persist(next, skillDirs)
  }

  const applyRecommended = (): void => {
    setCats([...RECOMMENDED])
    persist([...RECOMMENDED], skillDirs)
  }

  const setDirs = (next: string[]): void => {
    setSkillDirs(next)
    persist(cats, next)
  }

  const toggleSkill = (dir: string): void => {
    setDirs(skillDirs.includes(dir) ? skillDirs.filter((d) => d !== dir) : [...skillDirs, dir])
  }

  // 搜索 + 分段过滤叠加；常用在前，组内按显示名（不把已选置顶，避免点击时项目跳位）。
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const selectedSet = new Set(skillDirs)
    const match = (s: FxSkillEntry): boolean => {
      if (filterMode === 'common' && !s.common) return false
      if (filterMode === 'selected' && !selectedSet.has(s.dir)) return false
      return (
        !q ||
        s.dir.toLowerCase().includes(q) ||
        s.nameEn.toLowerCase().includes(q) ||
        (s.nameCn ?? '').toLowerCase().includes(q) ||
        (s.nameTw ?? '').toLowerCase().includes(q)
      )
    }
    const list = skills.filter(match)
    return list.sort((a, b) => {
      if (a.common !== b.common) return a.common ? -1 : 1
      return skillLabel(a, lang).localeCompare(skillLabel(b, lang))
    })
  }, [skills, query, filterMode, skillDirs, lang])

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

  const filterChips: FilterMode[] = ['all', 'common', 'selected']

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
              total: skills.length,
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

        <div className="fx-skill-grid">
          {filtered.length === 0 && <div className="gp-skill-empty">{t('fxView.skills.empty')}</div>}
          {filtered.map((s) => (
            <label
              className={`fx-skill-cell${skillDirs.includes(s.dir) ? ' on' : ''}`}
              key={s.dir}
              title={`${s.nameEn} · ${s.dir}`}
            >
              <input
                type="checkbox"
                checked={skillDirs.includes(s.dir)}
                disabled={gp.busy}
                onChange={() => toggleSkill(s.dir)}
              />
              <span className="fx-skill-name">{skillLabel(s, lang)}</span>
              {s.common && <span className="gp-skill-tag">{t('fxView.skills.common')}</span>}
            </label>
          ))}
        </div>
      </section>
    </div>
  )
}
