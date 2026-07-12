/**
 * 异界技能树视图：双列左宽右窄，右栏可收起（收起时画布占满整行）。
 * 无职业/升华控件（atlas classes 为空）。右栏 app 组件风格：点数统计（已用/totalPoints）
 * + 搜索（.input）+ 词缀汇总 + 重置（.btn）；从 root 出发。
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import type { DisplayLang } from '../lexicon/match'
import { useT } from '../i18n'
import { TreeGraph } from '../components/tree/TreeGraph'
import { useTreePayload } from '../components/tree/useTreePayload'
import { aggregateStats } from '../components/tree/summary'
import '../styles/tree.css'

export function AtlasTreeView({ lang }: { lang: DisplayLang }): JSX.Element {
  const t = useT()
  const { payload, loading } = useTreePayload('atlas')
  const [selected, setSelected] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [sideOpen, setSideOpen] = useState(true)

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

  const totalMain = payload.points.totalPoints

  return (
    <div className={`tree-layout${sideOpen ? '' : ' tree-layout--full'}`}>
      <div className="tree-graph-slot">
        <TreeGraph
          payload={payload}
          lang={lang}
          tree="atlas"
          selected={selected}
          onSelectedChange={setSelected}
          query={query}
        />
        {/* 收起/展开切换：绝对定位于画布右上角，z-index 低于 skill-popup(20)，不遮 tooltip。 */}
        <button
          type="button"
          className="btn small tree-side-toggle"
          aria-label={sideOpen ? t('tree.sideCollapse') : t('tree.sideExpand')}
          onClick={() => setSideOpen((o) => !o)}
        >
          {sideOpen ? '›' : '‹'}
        </button>
      </div>

      {sideOpen && (
        <div className="tree-side">
          <section className="settings-card tree-card">
            <div className="tree-points-head">
              <div className="tree-point-row">
                <span className="tree-point-label">{t('tree.points')}</span>
                <span className="tree-point-value">
                  <b className={selected.length > totalMain ? 'over' : ''}>{selected.length}</b>/{totalMain}
                </span>
              </div>
            </div>

            <input
              className="input"
              type="search"
              value={query}
              placeholder={t('tree.searchPlaceholder')}
              aria-label={t('tree.searchPlaceholder')}
              onChange={(e) => setQuery(e.target.value)}
            />

            <div className="tree-actions">
              <button className="btn" disabled={selected.length === 0} onClick={() => setSelected([])}>
                {t('tree.reset')}
              </button>
            </div>

            <p className="tree-hint">{t('tree.hint')}</p>
          </section>

          <section className="settings-card tree-card">
            <div className="settings-card-head">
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
      )}
    </div>
  )
}
