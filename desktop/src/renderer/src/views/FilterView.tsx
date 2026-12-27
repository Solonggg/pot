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
  type FilterPreviewResult,
  type FilterRebalanceResult,
  type ItemFilterConfig,
  type ItemFilterStatus,
  type ProfileId,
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
import { itemSearchKey } from '../modifier/craft'
import { normalizeForMatch } from '../modifier/match'
import { RuleDetail } from './filter/RuleDetail'
import { FilterApplyPanel, PriceRebalancePanel, VoicePackPanel } from './filter/FilterSide'
import { cellOptions, className, condChip, groupChip, itemName, PlayIcon, playVoice, resolvedVoice, tierVars, tri, voiceLabel } from './filter/shared'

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
  const [keepManual, setKeepManual] = useState(true)
  const [rebalanceBusy, setRebalanceBusy] = useState(false)
  const [rebalanceResult, setRebalanceResult] = useState<FilterRebalanceResult | null>(null)
  const [undoConfig, setUndoConfig] = useState<ItemFilterConfig | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewProfile, setPreviewProfile] = useState<ProfileId>('late')
  const [previewData, setPreviewData] = useState<FilterPreviewResult | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [previewCopied, setPreviewCopied] = useState(false)
  const pageRef = useRef<HTMLDivElement>(null)
  const pendingFilterRuleId = useAppStore((s) => s.pendingFilterRuleId)
  const clearFilterRuleFocus = useAppStore((s) => s.clearFilterRuleFocus)

  useEffect(() => {
    if (!pendingFilterRuleId) return
    if (RULE_BY_ID[pendingFilterRuleId]) {
      setSection('all')
      setQuery('')
      setSel(pendingFilterRuleId)
    }
    clearFilterRuleFocus()
  }, [pendingFilterRuleId, clearFilterRuleFocus])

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

  useEffect(() => {
    if (!previewOpen) return
    let alive = true
    setPreviewBusy(true)
    void window.pot.filter
      .preview(previewProfile, config)
      .then((res) => {
        if (alive) setPreviewData(res)
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setPreviewBusy(false)
      })
    return () => {
      alive = false
    }
  }, [previewOpen, previewProfile, config])

  useEffect(() => {
    if (!previewOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.altKey && e.shiftKey && e.code === 'KeyV' && !e.repeat) setPreviewOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [previewOpen])

  const visible = useMemo(() => {
    const raw = deferredQuery.trim().toLowerCase()
    const qNorm = normalizeForMatch(deferredQuery)
    return RULES.filter((r) => {
      if (section !== 'all' && r.section !== section) return false
      if (!raw) return true
      if (Object.values(r.name).some((n) => n.toLowerCase().includes(raw) || (qNorm && normalizeForMatch(n).includes(qNorm)))) return true
      const conds = ruleConds(r, config.rules[r.id])
      for (const c of conds) {
        if (c.key === 'class' && c.values.some((v) => v.toLowerCase().includes(raw) || className(v, lang).toLowerCase().includes(raw))) return true
        if (c.key === 'mods' && c.values.some((v) => v.toLowerCase().includes(raw))) return true
      }
      const names = [...conds.flatMap((c) => (c.key === 'base' ? c.values : [])), ...TIERS.flatMap((x) => r.groups?.[x] ?? [])]
      return names.some((en) => {
        if (en.toLowerCase().includes(raw)) return true
        if (itemName(en, items, lang).toLowerCase().includes(raw)) return true
        const cat = items.get(en)
        if (cat && (cat.cn.toLowerCase().includes(raw) || cat.tw.toLowerCase().includes(raw))) return true
        if (qNorm && itemSearchKey(en).includes(qNorm)) return true
        return false
      })
    })
  }, [section, deferredQuery, config.rules, items, lang])

  const handleRebalance = async (): Promise<void> => {
    setRebalanceBusy(true)
    try {
      const res = await window.pot.filter.rebalanceByPrices(keepManual)
      setRebalanceResult(res)
      if (res.ok && res.nextConfig) {
        setUndoConfig(config)
        save(res.nextConfig)
      }
    } catch (err) {
      setRebalanceResult({ ok: false, error: err instanceof Error ? err.message : String(err) })
    } finally {
      setRebalanceBusy(false)
    }
  }

  const handleUndoRebalance = (): void => {
    if (!undoConfig) return
    save(undoConfig)
    setUndoConfig(null)
    setRebalanceResult(null)
  }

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
          <PriceRebalancePanel
            busy={rebalanceBusy}
            keepManual={keepManual}
            result={rebalanceResult}
            canUndo={!!undoConfig}
            t={t}
            onKeepManualChange={setKeepManual}
            onRebalance={() => void handleRebalance()}
            onUndo={handleUndoRebalance}
          />
          <FilterApplyPanel
            status={status}
            busy={busy}
            error={error}
            t={t}
            onApply={() => void run(() => window.pot.filter.apply())}
            onRemove={() => void run(() => window.pot.filter.remove())}
            onPreview={() => setPreviewOpen(true)}
          />
        </aside>
      </div>
      {previewOpen && (
        <div className="flt-modal-backdrop" onClick={() => setPreviewOpen(false)}>
          <div className="flt-modal" role="dialog" aria-modal="true" aria-label={t('filter.preview.title')} onClick={(e) => e.stopPropagation()}>
            <div className="flt-modal-head">
              <h4>{t('filter.preview.title')}</h4>
              <div className="seg-group">
                {PROFILES.map((p) => (
                  <button key={p} type="button" className="seg-btn" aria-pressed={previewProfile === p} onClick={() => setPreviewProfile(p)}>
                    {t(`filter.profile.${p}`)}
                  </button>
                ))}
              </div>
              <div className="flt-modal-actions">
                <button
                  type="button"
                  className="btn sm"
                  disabled={!previewData?.text}
                  onClick={() => {
                    if (!previewData?.text) return
                    void navigator.clipboard.writeText(previewData.text)
                    setPreviewCopied(true)
                    setTimeout(() => setPreviewCopied(false), 1500)
                  }}
                >
                  {previewCopied ? t('filter.apply.copied') : t('filter.preview.copy')}
                </button>
                <button type="button" className="btn ghost sm" title="Alt+Shift+V" onClick={() => setPreviewOpen(false)}>
                  {t('filter.preview.close')}
                </button>
              </div>
            </div>
            {previewData && (
              <div className="flt-modal-meta">
                <span className="flt-file">{previewData.file}.filter</span>
                <span>{t('filter.preview.stats', { blocks: previewData.blocks, lines: previewData.lines })}</span>
              </div>
            )}
            {previewData && previewData.warnings.length > 0 && (
              <div className="flt-modal-warn">
                {t('filter.preview.warnings', { n: previewData.warnings.length })}
                {': '}
                {previewData.warnings.map((w) => `${w.ruleId}(${w.detail ?? w.code})`).join(' · ')}
              </div>
            )}
            <pre className="flt-modal-code">{previewBusy ? t('filter.preview.loading') : (previewData?.text ?? '')}</pre>
          </div>
        </div>
      )}
    </div>
  )
}

