import { useEffect, useMemo, useState } from 'react'
import type { CastleMark } from '@shared/atlas-castles'
import { formatGridCoord, type AtlasJumpRequest, type AtlasNavSnapshot } from '@shared/atlas-nav'
import { t } from '../i18n'

/** 只有打开游戏异界 HUD 或城堡页时才同步，切换联盟时立即更新。 */
export function useCastleFilter(snap?: AtlasNavSnapshot | null) {
  const league = snap?.castles?.league
  useEffect(() => {
    if (!league || !window.pot?.atlasNav?.syncCastles) return
    const sync = (): void => { void window.pot.atlasNav.syncCastles() }
    sync()
    const timer = window.setInterval(sync, 60_000)
    return () => window.clearInterval(timer)
  }, [league])
  const [query, setQuery] = useState('')
  const [front, setFront] = useState(false)
  const [all, setAll] = useState(false)
  const [nearby, setNearby] = useState(false)
  useEffect(() => {
    setQuery('')
    setFront(false)
    setAll(false)
    setNearby(false)
  }, [league, snap?.castles?.faction])
  const directory = snap?.castles
  const searchable = useMemo(() => {
    const combined = new Map<number, CastleMark>()
    for (const m of directory?.recorded ?? []) combined.set(m.index, m)
    for (const m of directory?.marks ?? []) combined.set(m.index, m)
    return [...combined.values()].sort((a, b) => a.index - b.index)
  }, [directory])
  const needle = query.normalize('NFKC').trim().toLowerCase().replace(/[\s#]/g, '')
  const source = (all ? directory?.recorded : directory?.marks) ?? []
  const scope = needle ? searchable.filter((m) =>
    t('atlasNav.castle.label', snap?.lang ?? 'cn', { n: m.index }).toLowerCase().replace(/[\s#]/g, '').includes(needle)) : source
  const rows = filterCastleRows(scope, front, nearby)
  return { query, setQuery, front, setFront, all, setAll, nearby, setNearby, source, scope, searchable, rows, searching: !!needle }
}

export function filterCastleRows(rows: CastleMark[], front: boolean, nearby: boolean): CastleMark[] {
  return rows.filter((m) => (!front || m.frontline) && (!nearby || !!m.completedMaps?.length))
}

interface Props {
  snap: AtlasNavSnapshot
  filter: ReturnType<typeof useCastleFilter>
  hud?: boolean
  onJump(req: AtlasJumpRequest): void
}

export function AtlasCastles({ snap, filter, hud = false, onJump }: Props): JSX.Element {
  const { query, setQuery, front, setFront, all, setAll, nearby, setNearby, scope, rows, searching } = filter
  const { castles, lang } = snap
  const txt = (key: string): string => t('atlasNav.castle.' + key, lang)
  const marks = castles?.marks ?? []
  const loading = !castles || castles.status === 'idle' || castles.status === 'loading'
  const offline = castles?.status === 'error'
  const empty = snap.demoMode ? txt('demo') : castles?.status === 'unsupported' ? txt('unsupported')
    : loading ? txt('loading') : offline && !castles.updatedAt ? txt('error')
    : !castles.faction && !all && !searching ? txt('openList') : t('atlasNav.emptySearch', lang)
  const time = castles?.updatedAt ? new Date(castles.updatedAt) : null
  const closed = !snap.attached || !snap.atlasOpen
  const busy = snap.jumpState === 'flying' || snap.jumpState === 'centering'
  const title = castles?.faction
    ? `${castles.gameTotal == null ? txt('last') : ''}${txt(castles.faction)} · ${marks.length}`
    : t('atlasNav.seg.castles', lang)
  const pending = castles?.gameTotal != null && castles.gameTotal !== marks.length
  const chip = hud ? 'ahud-qchip' : 'chip'
  const showFaction = all || searching
  const tools = (
    <>
      {pending && <span className={hud ? 'ahud-row-sub' : 'atlas-tag'} role="status">
        {t('atlasNav.castle.inGame', lang, { n: castles.gameTotal! })}
      </span>}
      {!searching && <button type="button" className={`${chip}${all ? ' active' : ''}`}
        aria-pressed={all} onClick={() => setAll(!all)}>
        {txt('recorded')} {castles?.recorded.length ?? 0}
      </button>}
      <button type="button" className={`${chip}${front ? ' active' : ''}`}
        aria-pressed={front} onClick={() => setFront(!front)}>
        {txt('front')} {scope.filter((m) => m.frontline).length}
      </button>
      <button type="button" className={`${chip}${nearby ? ' active' : ''}`}
        aria-pressed={nearby} onClick={() => setNearby(!nearby)}>
        {txt('nearby')} {scope.filter((m) => m.completedMaps?.length).length}
      </button>
      {!hud && <input type="search" className="input an-search-inp"
        aria-label={txt('search')} placeholder={txt('search')} value={query} onChange={(e) => setQuery(e.target.value)} />}
      {time && (
        <span className={hud ? 'ahud-row-sub' : 'atlas-tag'} title={time.toLocaleString()}>
          {offline ? txt('offline') + ' ' : loading ? txt('loading') : ''}
          {time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
        </span>
      )}
    </>
  )
  const entries = rows.map(({ index, target, frontline, archived, faction, completedMaps }) => {
    const label = t('atlasNav.castle.label', lang, { n: index })
    const coord = target ? formatGridCoord(target.gridX, target.gridY) : txt('unknown')
    const owner = archived ? txt(archived) : faction ? txt(faction) : ''
    const neighbors = completedMaps?.map((m) =>
      (snap.mapNames?.[m.areaId]?.[lang] || m.name) + ' ' + formatGridCoord(m.gridX, m.gridY))
    const hint = [label, owner, frontline && txt('front'), coord, closed && txt('closed')].filter(Boolean).join(' · ')
      + (neighbors?.length ? '\n' + txt('nearby') + ' · ' + neighbors.join(' · ') : '')
    const disabled = closed || busy || !target
    const jump = (): void => { if (target && !disabled) onJump(target) }
    if (hud) {
      return (
        <button key={index} className="ahud-match-row" type="button" disabled={disabled}
          aria-label={label} title={hint} onClick={jump}>
          <strong className={frontline ? 'ahud-frontline' : undefined}>{label}</strong>
          {showFaction && <span className="ahud-row-sub">{owner}</span>}
          <span className="ahud-row-sub">{coord}</span>
          {!!neighbors?.length && <strong className="ahud-nearby">✓{neighbors.length}</strong>}
        </button>
      )
    }
    return (
      <tr key={index} title={hint}>
        <td className="affix"><strong>{label}</strong>
          {showFaction && <span className="atlas-tag">{owner}</span>}
          {frontline && <span className="atlas-tag">{txt('front')}</span>}
          {!!neighbors?.length && <span className="atlas-tag preset">{txt('nearby')} {neighbors.length}</span>}
        </td>
        <td className="num">{coord}</td>
        <td className="num">
          <button type="button" className="btn sm" disabled={disabled} title={hint} onClick={jump}>
            {t('atlasNav.side.jumpBtn', lang)}
          </button>
        </td>
      </tr>
    )
  })
  if (hud) {
    return (
      <>
        <div className="ahud-chip-row ahud-castle-tools"><strong>{title}</strong>{tools}</div>
        {entries.length ? <div className={`ahud-match-pop ahud-castles${showFaction ? ' with-faction' : ''}`}>{entries}</div>
          : <div className="ahud-empty" role="status">{empty}</div>}
      </>
    )
  }
  return (
    <section className="regex-panel">
      <div className="atlas-panel-head">
        <h4>{title}</h4>
        <div className="an-head-tools">{tools}</div>
      </div>
      {closed && marks.length > 0 && <div className="an-chip-bar"><span className="atlas-tag">{txt('closed')}</span></div>}
      {entries.length ? (
        <table className="mark-table">
          <thead><tr>
            <th>{t('atlasNav.seg.castles', lang)}</th>
            <th className="num">{txt('position')}</th><th className="num">{t('atlasNav.side.jumpBtn', lang)}</th>
          </tr></thead>
          <tbody>{entries}</tbody>
        </table>
      ) : <div className="mark-empty" role="status">{empty}</div>}
    </section>
  )
}
