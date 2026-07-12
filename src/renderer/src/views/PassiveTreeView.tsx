/**
 * 技能树视图：双列左宽右窄。左为树画布（撑满），右窄栏为职业/升华/点数/搜索/词缀汇总/重置。
 * 职业切换重置加点并居中该职业起点；升华切换清除旧升华点、居中升华区（TreeGraph 内处理居中）。
 * 加点为会话内存态（不持久化）。 author: wangjie
 */
import { useMemo, useState } from 'react'
import type { DisplayLang } from '../lexicon/match'
import { useT } from '../i18n'
import { Select } from '../components/Select'
import { TreeGraph } from '../components/tree/TreeGraph'
import { useTreePayload } from '../components/tree/useTreePayload'
import { aggregateStats } from '../components/tree/summary'
import { triName } from '../components/tree/frames'
import { poe2ClassOptions, defaultClassIndex } from '../components/tree/classFilter'
import '../styles/tree.css'

export function PassiveTreeView({ lang }: { lang: DisplayLang }): JSX.Element {
  const t = useT()
  const { payload, loading } = useTreePayload('passive')
  // null=未选（payload 就绪后回退默认 Monk）；用户选择后为原 classIndex。
  const [classIndex, setClassIndex] = useState<number | null>(null)
  const [ascId, setAscId] = useState<string | undefined>(undefined)
  const [selected, setSelected] = useState<string[]>([])
  const [query, setQuery] = useState('')

  const nodes = payload?.nodes
  const usedMain = useMemo(
    () => (nodes ? selected.filter((id) => !nodes[id]?.ascendancy).length : 0),
    [selected, nodes]
  )
  const usedAsc = useMemo(
    () => (nodes ? selected.filter((id) => nodes[id]?.ascendancy).length : 0),
    [selected, nodes]
  )
  const summary = useMemo(
    () => (payload ? aggregateStats(payload, selected, lang) : []),
    [payload, selected, lang]
  )

  if (loading) {
    return (
      <div className="tree-layout">
        <div className="tree-graph" />
        <div className="tree-side">
          <div className="settings-card tree-card">{t('tree.loading')}</div>
        </div>
      </div>
    )
  }
  if (!payload) {
    return (
      <div className="tree-layout">
        <div className="tree-graph" />
        <div className="tree-side">
          <div className="settings-card tree-card">{t('tree.empty')}</div>
        </div>
      </div>
    )
  }

  // 有效职业索引：用户未选时回退默认 Monk（保留原 classIndex，TreeGraph 起点按原索引取）。
  const ci = classIndex ?? defaultClassIndex(payload)
  const cls = payload.classes[ci]
  const totalMain = payload.points.totalPoints
  const totalAsc = payload.points.ascendancyPoints

  const onClassChange = (v: string): void => {
    setClassIndex(Number(v))
    setAscId(undefined)
    setSelected([])
  }
  const onAscChange = (v: string): void => {
    // 切升华：清除旧升华点（保留主树点），再切换。
    setSelected((sel) => sel.filter((id) => !payload.nodes[id]?.ascendancy))
    setAscId(v || undefined)
  }

  // 只列 8 个 PoE2 职业（有对应底图者），排除 PoE1 遗留占位。
  const classOptions = poe2ClassOptions(payload, lang)
  const ascOptions = [
    { value: '', label: t('tree.ascNone') },
    ...(cls?.ascendancies ?? []).map((a) => ({ value: a.id, label: triName(a.name, lang) }))
  ]

  return (
    <div className="tree-layout">
      <TreeGraph
        payload={payload}
        lang={lang}
        tree="passive"
        selected={selected}
        onSelectedChange={setSelected}
        classIndex={ci}
        ascId={ascId}
        query={query}
      />

      <div className="tree-side">
        <section className="settings-card tree-card tree-controls">
          <div className="tree-points-head">
            <div className="tree-point-row">
              <span className="tree-point-label">{t('tree.points')}</span>
              <span className="tree-point-value">
                <b className={usedMain > totalMain ? 'over' : ''}>{usedMain}</b>/{totalMain}
              </span>
            </div>
            <div className="tree-point-row">
              <span className="tree-point-label">{t('tree.ascPoints')}</span>
              <span className="tree-point-value">
                <b className={usedAsc > totalAsc ? 'over' : ''}>{usedAsc}</b>/{totalAsc}
              </span>
            </div>
          </div>

          <div className="tree-field">
            <label className="poe2-select-label">{t('tree.class')}</label>
            <Select className="poe2-select" value={String(ci)} options={classOptions} onChange={onClassChange} ariaLabel={t('tree.class')} />
          </div>
          <div className="tree-field">
            <label className="poe2-select-label">{t('tree.ascendancy')}</label>
            <Select className="poe2-select" value={ascId ?? ''} options={ascOptions} onChange={onAscChange} ariaLabel={t('tree.ascendancy')} />
          </div>

          <input
            className="tree-search"
            type="search"
            value={query}
            placeholder={t('tree.searchPlaceholder')}
            aria-label={t('tree.searchPlaceholder')}
            onChange={(e) => setQuery(e.target.value)}
          />

          <div className="tree-controls-buttons">
            <button className="poe2-btn" disabled={selected.length === 0} onClick={() => setSelected([])}>
              {t('tree.reset')}
            </button>
          </div>

          <p className="tree-hint">{t('tree.hint')}</p>
        </section>

        <section className="settings-card tree-card">
          <div className="gp-card-head">
            <h3>{t('tree.statsSummary')}</h3>
          </div>
          <div className="tree-summary">
            {summary.length === 0 ? (
              <span className="tree-summary-empty">{t('tree.none')}</span>
            ) : (
              summary.map((s, i) => (
                <span key={i} className="tree-summary-line">
                  {s.count > 1 ? `${s.text} ×${s.count}` : s.text}
                </span>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
