/**
 * 地图页：重点地图（光柱开关 + 备注）一块在前，其余地图一块在后；点「重点」在两块之间移动，搜索框同时过滤两块。
 * 按地图种类标记（区域 Id），与节点所在生物群系无关。
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import type { AtlasMap, AtlasMarksConfig, MapMark } from '@shared/atlas-marks'
import type { DisplayLang } from '../../modifier/match'
import { useT } from '../../i18n'
import { mapLabels } from './shared'

export function MapMarksPanel({
  maps,
  config,
  lang,
  onChange
}: {
  maps: AtlasMap[]
  config: AtlasMarksConfig
  lang: DisplayLang
  onChange(next: AtlasMarksConfig): void
}): JSX.Element {
  const t = useT()
  const [query, setQuery] = useState('')
  const labels = useMemo(() => mapLabels(maps, lang), [maps, lang])
  const q = query.trim().toLowerCase()
  const shown = q
    ? maps.filter((m) => [m.name.cn, m.name.tw, m.name.en, config.maps[m.areaId]?.note ?? ''].some((s) => s.toLowerCase().includes(q)))
    : maps
  const marked = shown.filter((m) => config.maps[m.areaId])
  const rest = shown.filter((m) => !config.maps[m.areaId])

  const set = (id: string, mark: MapMark | null): void => {
    const next = { ...config.maps }
    if (mark) next[id] = mark
    else delete next[id]
    onChange({ ...config, maps: next })
  }

  return (
    <>
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasMarks.maps.markedTitle', { n: marked.length })}</h4>
          <div className="atlas-add">
            <input
              className="input"
              value={query}
              placeholder={t('atlasMarks.maps.search')}
              aria-label={t('atlasMarks.maps.search')}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
        {marked.length > 0 ? (
          <table className="mark-table">
            <thead>
              <tr>
                <th>{t('atlasMarks.maps.th.map')}</th>
                <th>{t('atlasMarks.maps.th.beam')}</th>
                <th>{t('atlasMarks.maps.th.note')}</th>
                <th>{t('atlasMarks.th.mark')}</th>
              </tr>
            </thead>
            <tbody>
              {marked.map((m) => {
                const mark = config.maps[m.areaId]
                return (
                  <tr key={m.areaId} className="is-marked">
                    <td className="affix map-name">{labels.get(m.areaId)}</td>
                    <td className="num">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={mark.beam}
                        aria-label={t('atlasMarks.maps.th.beam')}
                        className={`switch${mark.beam ? ' on' : ''}`}
                        onClick={() => set(m.areaId, { ...mark, beam: !mark.beam })}
                      >
                        <span className="switch-thumb" />
                      </button>
                    </td>
                    <td className="map-note">
                      <input
                        className="input"
                        value={mark.note}
                        aria-label={t('atlasMarks.maps.th.note')}
                        onChange={(e) => set(m.areaId, { ...mark, note: e.target.value })}
                      />
                    </td>
                    <td className="num">
                      <button type="button" className="chip" aria-pressed="true" onClick={() => set(m.areaId, null)}>
                        {t('atlasMarks.maps.mark')}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        ) : (
          <div className="mark-empty">{t('atlasMarks.maps.noMatch')}</div>
        )}
      </section>
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasMarks.maps.restTitle', { n: rest.length })}</h4>
        </div>
        {rest.length > 0 ? (
          <div className="chip-list map-rest">
            {rest.map((m) => (
              <button
                key={m.areaId}
                type="button"
                className="chip"
                aria-pressed="false"
                onClick={() => set(m.areaId, { beam: true, note: '' })}
              >
                {labels.get(m.areaId)}
              </button>
            ))}
          </div>
        ) : (
          <div className="mark-empty">{t('atlasMarks.maps.noMatch')}</div>
        )}
      </section>
    </>
  )
}
