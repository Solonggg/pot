import { useEffect, useState } from 'react'
import { formatOriginCoord, type AtlasJumpRequest, type AtlasNavSnapshot } from '@shared/atlas-nav'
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
  const needle = query.trim().toLowerCase()
  const rows = (snap?.castles?.marks ?? []).filter((m) => (!front || m.frontline) &&
    (!needle || t('atlasNav.castle.label', snap?.lang ?? 'cn', { n: m.index }).toLowerCase().includes(needle) ||
      m.account?.toLowerCase().includes(needle)))
  return { query, setQuery, front, setFront, rows }
}

interface Props {
  snap: AtlasNavSnapshot
  filter: ReturnType<typeof useCastleFilter>
  hud?: boolean
  onJump(req: AtlasJumpRequest): void
}

export function AtlasCastles({ snap, filter, hud = false, onJump }: Props): JSX.Element {
  const { query, setQuery, front, setFront, rows } = filter
  const { castles, lang } = snap
  const txt = (key: string): string => t('atlasNav.castle.' + key, lang)
  const marks = castles?.marks ?? []
  const loading = !castles || castles.status === 'idle' || castles.status === 'loading'
  const offline = castles?.status === 'error'
  const empty = snap.demoMode ? txt('demo') : castles?.status === 'unsupported' ? txt('unsupported')
    : loading ? txt('loading') : offline && !castles.updatedAt ? txt('error') : t('atlasNav.emptySearch', lang)
  const time = castles?.updatedAt ? new Date(castles.updatedAt) : null
  const closed = !snap.attached || !snap.atlasOpen
  const busy = snap.jumpState === 'flying' || snap.jumpState === 'centering' || snap.bookmarkState === 'running'
  const title = `${txt('faction')} · ${marks.length}`
  const tools = (
    <>
      <button type="button" className={`${hud ? 'ahud-qchip' : 'chip'}${front ? ' active' : ''}`}
        aria-pressed={front} onClick={() => setFront(!front)}>
        {txt('front')} {marks.filter((m) => m.frontline).length}
      </button>
      <input type="search" className={hud ? 'ahud-search-input' : 'input an-search-inp'}
        aria-label={txt('search')} placeholder={txt('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
      {time && (
        <span className={hud ? 'ahud-row-sub' : 'atlas-tag'} title={time.toLocaleString()}>
          {offline ? txt('offline') + ' ' : loading ? txt('loading') : ''}
          {time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
        </span>
      )}
    </>
  )
  const entries = rows.map(({ index, target, account, frontline }) => {
    const label = t('atlasNav.castle.label', lang, { n: index })
    const coord = target ? formatOriginCoord(target.gridX, target.gridY, snap.origin) : txt('unknown')
    const hint = [label, account, frontline && txt('front'), coord, closed && txt('closed')].filter(Boolean).join(' · ')
    const disabled = closed || busy || !target
    const jump = (): void => { if (target && !disabled) onJump(target) }
    if (hud) {
      return (
        <button key={index} className="ahud-match-row" type="button" disabled={disabled}
          aria-label={label} title={hint} onClick={jump}>
          <strong className={frontline ? 'ahud-frontline' : undefined}>{label}</strong>
          <span className="ahud-row-sub">{target ? account || '—' : txt('unknown')}</span>
        </button>
      )
    }
    return (
      <tr key={index}>
        <td className="affix"><strong>{label}</strong>{frontline && <span className="atlas-tag">{txt('front')}</span>}</td>
        <td>{account || '—'}</td>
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
        {entries.length ? <div className="ahud-match-pop ahud-castles">{entries}</div>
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
            <th>{t('atlasNav.seg.castles', lang)}</th><th>{txt('owner')}</th>
            <th className="num">{txt('position')}</th><th className="num">{t('atlasNav.side.jumpBtn', lang)}</th>
          </tr></thead>
          <tbody>{entries}</tbody>
        </table>
      ) : <div className="mark-empty" role="status">{empty}</div>}
    </section>
  )
}
