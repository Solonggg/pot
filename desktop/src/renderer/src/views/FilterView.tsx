/**
 * 工具 · 过滤器：一批过滤器（剧情阶段 / 异界升级 / 异界后期 / 速刷）并排编辑，一键写进游戏过滤器目录。
 * 需求：doc/requirements/20260927-item-filter.md
 * 截图深链：?fltSel=规则 id 选中规则；?fltScroll=像素 滚动页面。
 * author: wangjie
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import {
  normalizeItemFilter,
  PROFILES,
  SECTIONS,
  TIERS,
  type Cell,
  type FilterCatalogItem,
  type ItemFilterConfig,
  type ItemFilterStatus,
  type RuleOverride,
  type SectionId
} from '@shared/filter/model'
import { RULES, RULE_BY_ID } from '@shared/filter/rules'
import { effectivePack, ruleCells, ruleConds } from '@shared/filter/generate'
import { useAppStore } from '../store'
import { useT } from '../i18n'
import { Select } from '../components/Select'
import { fxAssetSrc } from '../lib/icon'
import { getFilterCatalog, peekFilterCatalog } from '../lib/gamedataCache'
import { RuleDetail } from './filter/RuleDetail'
import { FilterApplyPanel, VoicePackPanel } from './filter/FilterSide'
import { cellOptions, condChip, groupChip, itemName, PlayIcon, playVoice, resolvedVoice, tierVars, tri, voiceLabel } from './filter/shared'

const params = new URLSearchParams(window.location.search)
const initialSel = params.get('fltSel') && RULE_BY_ID[params.get('fltSel')!] ? params.get('fltSel')! : 'quest'
const SCROLL = Number(params.get('fltScroll') ?? 0)

/** 去掉值为 undefined 的键，空对象视为没有修改。 */
function clean(ov: RuleOverride | null): RuleOverride | null {
  if (!ov) return null
  const out = Object.fromEntries(Object.entries(ov).filter(([, v]) => v !== undefined)) as RuleOverride
  return Object.keys(out).length ? out : null
}

export function FilterView(): JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const settings = useAppStore((s) => s.settings)
  const saveSettings = useAppStore((s) => s.saveSettings)
  const config = useMemo(() => normalizeItemFilter(settings.itemFilter), [settings.itemFilter])
  const [status, setStatus] = useState<ItemFilterStatus | null>(null)
  const [items, setItems] = useState<Map<string, FilterCatalogItem>>(() => {
    const cached = peekFilterCatalog()
    return cached ? new Map(cached.map((i) => [i.en, i])) : new Map()
  })
  const [sel, setSel] = useState(initialSel)
  const [section, setSection] = useState<SectionId | 'all'>('all')
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pageRef = useRef<HTMLDivElement>(null)

  const refresh = useCallback(() => {
    void window.pot.filter.status().then(setStatus).catch(() => {})
  }, [])
  useEffect(() => {
    let alive = true
    void getFilterCatalog()
      .then((list) => {
        if (alive) setItems(new Map(list.map((i) => [i.en, i])))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  useEffect(() => {
    const id = setTimeout(refresh, 200)
    return () => clearTimeout(id)
  }, [config, refresh])
  useEffect(() => {
    if (!SCROLL) return
    let el = pageRef.current?.parentElement ?? null
    while (el && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement
    if (el) el.scrollTop = SCROLL
  }, [])

  const save = (next: ItemFilterConfig): void => void saveSettings({ ...settings, itemFilter: next })
  const setRule = (id: string, ov: RuleOverride | null): void => {
    const rules = { ...config.rules }
    const c = clean(ov)
    if (c) rules[id] = c
    else delete rules[id]
    save({ ...config, rules })
  }
  const setCell = (id: string, col: number, cell: Cell): void => {
    const rule = RULE_BY_ID[id]
    const ov = config.rules[id]
    const cells = [...ruleCells(rule, ov)]
    cells[col] = cell
    const same = cells.every((c, i) => c === rule.cells[i])
    setRule(id, { ...ov, cells: same ? undefined : cells })
  }

  const pack = status ? effectivePack(config, status.packs) : null
  const files = useMemo(() => new Set(pack?.files ?? []), [pack])
  const voiced = useMemo(() => RULES.filter((r) => r.voice?.length), [])
  const matched = useMemo(
    () => voiced.filter((r) => resolvedVoice(r, config.rules[r.id], files)).length,
    [voiced, config.rules, files]
  )

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    return RULES.filter((r) => {
      if (section !== 'all' && r.section !== section) return false
      if (!q) return true
      if (Object.values(r.name).some((n) => n.toLowerCase().includes(q))) return true
      const names = [...ruleConds(r, config.rules[r.id]).flatMap((c) => (c.key === 'base' ? c.values : [])), ...TIERS.flatMap((x) => r.groups?.[x] ?? [])]
      return names.some((en) => en.toLowerCase().includes(q) || itemName(en, items, lang).toLowerCase().includes(q))
    })
  }, [section, deferredQuery, config.rules, items, lang])

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const r = await fn()
      if (!r.ok) setError(r.error === 'no-dir' ? t('filter.apply.noDir') : (r.error ?? ''))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const rule = RULE_BY_ID[sel]
  return (
    <div className="atlas-page flt-page" ref={pageRef}>
      <div className="atlas-layout">
        <div className="atlas-left">
          <section className="regex-panel">
            <div className="atlas-panel-head">
              <div className="chip-list flt-sections">
                {(['all', ...SECTIONS] as const).map((s) => (
                  <button key={s} type="button" className="chip" aria-pressed={section === s} onClick={() => setSection(s)}>
                    {t(`filter.section.${s}`)}
                  </button>
                ))}
              </div>
              <div className="atlas-add">
                <input className="input" value={query} placeholder={t('filter.search')} aria-label={t('filter.search')} onChange={(e) => setQuery(e.target.value)} />
              </div>
            </div>
            <div className="flt-legend">
              {TIERS.map((x) => (
                <span key={x} className="flt-label" style={tierVars(x)}>
                  {x} {t(`filter.tier.${x}`)}
                </span>
              ))}
              <span className="flt-label" style={tierVars('dim')}>
                {t('filter.cell.dim')}
              </span>
              <span className="flt-hide">{t('filter.cell.hide')}</span>
            </div>
            <table className="mark-table flt-matrix">
              <thead>
                <tr>
                  <th>{t('filter.col.rule')}</th>
                  {PROFILES.map((p) => (
                    <th key={p} className="flt-col">
                      {t(`filter.profile.${p}`)}
                    </th>
                  ))}
                  <th>{t('filter.col.voice')}</th>
                </tr>
              </thead>
              <tbody>
                {SECTIONS.flatMap((s) => {
                  const rows = visible.filter((r) => r.section === s)
                  if (!rows.length) return []
                  return [
                    <tr key={`group-${s}`} className="group-row">
                      <td colSpan={6}>{t(`filter.group.${s}`)}</td>
                    </tr>,
                    ...rows.map((r) => {
                      const ov = config.rules[r.id]
                      const cells = ruleCells(r, ov)
                      const group = !!r.groups
                      const v = resolvedVoice(r, ov, files)
                      return (
                        <tr key={r.id} className={`flt-row${r.id === sel ? ' is-marked' : ''}`} onClick={() => setSel(r.id)}>
                          <td className="affix">
                            <span className="flt-item">
                              <img src={fxAssetSrc(r.icon)} alt="" width={26} height={26} />
                              <span>
                                <span className="flt-rule-name">{tri(r.name, lang)}</span>
                                <span className="flt-conds">
                                  {group && <span className="flt-cond">{groupChip(r, t)}</span>}
                                  {ruleConds(r, ov).map((c, i) => (
                                    <span key={i} className="flt-cond">
                                      {condChip(c, items, lang, t)}
                                    </span>
                                  ))}
                                </span>
                              </span>
                            </span>
                          </td>
                          {cells.map((c, i) => (
                            <td key={i} className="flt-col" onClick={(e) => e.stopPropagation()}>
                              <Select
                                ariaLabel={`${tri(r.name, lang)} · ${t(`filter.profile.${PROFILES[i]}`)}`}
                                className={`flt-tier flt-tier-${c}`}
                                style={c === 'hide' || c === 'off' ? undefined : tierVars(c === 'dim' ? 'dim' : c)}
                                value={c}
                                onChange={(next) => setCell(r.id, i, next as Cell)}
                                options={cellOptions(group, t)}
                              />
                            </td>
                          ))}
                          <td className="num">
                            <span className="flt-voice">
                              <button
                                type="button"
                                className="btn ghost sm flt-play"
                                aria-label={t('filter.play')}
                                disabled={!v}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void playVoice(pack?.name ?? null, v)
                                }}
                              >
                                <PlayIcon />
                              </button>
                              {voiceLabel(r, ov, files, t)}
                            </span>
                          </td>
                        </tr>
                      )
                    })
                  ]
                })}
              </tbody>
            </table>
            {visible.length === 0 && <div className="mark-empty">{t('filter.empty')}</div>}
          </section>
        </div>
        <aside className="atlas-right flt-right">
          {rule && (
            <RuleDetail key={rule.id} rule={rule} ov={config.rules[rule.id]} items={items} lang={lang} pack={pack} t={t} onChange={(ov) => setRule(rule.id, ov)} />
          )}
          <VoicePackPanel status={status} value={pack?.name ?? null} matched={matched} total={voiced.length} t={t} onChange={(p) => save({ ...config, voicePack: p })} />
          <FilterApplyPanel
            status={status}
            busy={busy}
            error={error}
            t={t}
            onApply={() => void run(() => window.pot.filter.apply())}
            onRemove={() => void run(() => window.pot.filter.remove())}
          />
        </aside>
      </div>
    </div>
  )
}

