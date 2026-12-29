import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import type { CastleMark } from '@shared/atlas-castles'
import { formatGridCoord, type AtlasJumpRequest, type AtlasNavSnapshot } from '@shared/atlas-nav'
import { t } from '../i18n'

type CastleMarkFilter = 'marked' | 'unmarked' | null

/** 只更新两个城堡列表，保持地图、视口和其他搜索数据不变。 */
export function useCastleMarkUpdates(setSnap: Dispatch<SetStateAction<AtlasNavSnapshot | null>>): void {
  useEffect(() => window.pot?.atlasNav?.onCastleMarked?.((league, index, marked) => {
    setSnap((snap) => {
      const castles = snap?.castles
      if (!snap || !castles || castles.league !== league) return snap
      const update = (rows: CastleMark[]): CastleMark[] =>
        rows.map((row) => row.index === index ? { ...row, marked } : row)
      return { ...snap, castles: { ...castles, marks: update(castles.marks), recorded: update(castles.recorded) } }
    })
  }), [setSnap])
}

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
  const [markFilter, setMarkFilter] = useState<CastleMarkFilter>(null)
  useEffect(() => {
    setQuery('')
    setFront(false)
    setAll(false)
    setMarkFilter(null)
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
  const results = useMemo(() => filterCastleRows(scope, front, markFilter), [scope, front, markFilter])
  return { query, setQuery, front, setFront, all, setAll, markFilter, setMarkFilter, source, searchable, ...results, searching: !!needle }
}

export function filterCastleRows(scope: CastleMark[], front: boolean, markFilter: CastleMarkFilter) {
  const frontline = scope.filter((m) => m.frontline)
  const candidates = front ? frontline : scope
  const marked = candidates.filter((m) => m.marked)
  const rows = markFilter === 'marked' ? marked
    : markFilter === 'unmarked' ? candidates.filter((m) => !m.marked) : candidates
  return { rows, frontCount: frontline.length, markedCount: marked.length, unmarkedCount: candidates.length - marked.length }
}

interface Props {
  snap: AtlasNavSnapshot
  filter: ReturnType<typeof useCastleFilter>
  hud?: boolean
  onJump(req: AtlasJumpRequest): void
}

export function AtlasCastles({ snap, filter, hud = false, onJump }: Props): JSX.Element {
  const { query, setQuery, front, setFront, all, setAll, markFilter, setMarkFilter, rows, searching } = filter
  const { castles, lang } = snap
  const [saving, setSaving] = useState<Set<number>>(() => new Set())
  const [failed, setFailed] = useState<number | null>(null)
  useEffect(() => setFailed(null), [castles?.league])
  const saveMark = async (index: number, marked: boolean): Promise<void> => {
    if (!castles || saving.has(index)) return
    setSaving((prev) => new Set(prev).add(index))
    setFailed(null)
    try {
      if (!await window.pot.atlasNav.setCastleMarked(castles.league, index, marked)) setFailed(index)
    } catch {
      setFailed(index)
    } finally {
      setSaving((prev) => {
        const next = new Set(prev)
        next.delete(index)
        return next
      })
    }
  }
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
        {txt('front')} {filter.frontCount}
      </button>
      {(['marked', 'unmarked'] as const).map((key) => (
        <button key={key} type="button" className={`${chip}${markFilter === key ? ' active' : ''}`}
          aria-pressed={markFilter === key} onClick={() => setMarkFilter(markFilter === key ? null : key)}>
          {txt(key)} {key === 'marked' ? filter.markedCount : filter.unmarkedCount}
        </button>
      ))}
      {!hud && <input type="search" className="input an-search-inp"
        aria-label={txt('search')} placeholder={txt('search')} value={query} onChange={(e) => setQuery(e.target.value)} />}
      {time && (
        <span className={hud ? 'ahud-row-sub' : 'atlas-tag'} title={time.toLocaleString()}>
          {offline ? txt('offline') + ' ' : loading ? txt('loading') : ''}
          {time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
        </span>
      )}
      {failed !== null && <span role="alert" className={hud ? 'ahud-jump-msg err' : 'an-mark-error'}>
        {t('atlasNav.castle.markError', lang, { n: failed })}
      </span>}
    </>
  )
  const entries = rows.map(({ index, target, frontline, archived, faction, marked = false }) => {
    const label = t('atlasNav.castle.label', lang, { n: index })
    const coord = target ? formatGridCoord(target.gridX, target.gridY) : txt('unknown')
    const owner = archived ? txt(archived) : faction ? txt(faction) : ''
    const hint = [label, owner, frontline && txt('front'), marked && txt('marked'), coord, closed && txt('closed')].filter(Boolean).join(' · ')
    const disabled = closed || busy || !target
    const jump = (): void => { if (target && !disabled) onJump(target) }
    const toggle = (
      <button type="button" role="checkbox" aria-checked={marked} disabled={saving.has(index)}
        aria-label={txt('mark') + ' ' + label} title={txt(marked ? 'unmark' : 'mark') + ' ' + label}
        className={hud ? 'ahud-mini-btn ahud-castle-mark' : 'icon-btn an-castle-mark'}
        onClick={() => void saveMark(index, !marked)}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor">
          <rect x="2" y="2" width="16" height="16" rx="4" strokeWidth="1.5" />
          {marked && <path d="m5.5 10 3 3 6-6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />}
        </svg>
      </button>
    )
    if (hud) {
      return (
        <div key={index} className="ahud-castle">
          <button className="ahud-match-row" type="button" disabled={disabled}
            aria-label={label} title={hint} onClick={jump}>
            <strong className={frontline ? 'ahud-frontline' : undefined}>{label}</strong>
            {showFaction && <span className="ahud-row-sub">{owner}</span>}
            <span className="ahud-coord">{coord}</span>
          </button>
          {toggle}
        </div>
      )
    }
    return (
      <tr key={index} title={hint}>
        <td className="affix"><strong>{label}</strong>
          {showFaction && <span className="atlas-tag">{owner}</span>}
          {frontline && <span className="atlas-tag">{txt('front')}</span>}
        </td>
        <td className="num">{coord}</td>
        <td className="num">{toggle}</td>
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
        <h4 className="an-castle-title">{title}</h4>
        <div className="an-head-tools">{tools}</div>
      </div>
      {closed && marks.length > 0 && <div className="an-chip-bar"><span className="atlas-tag">{txt('closed')}</span></div>}
      {entries.length ? (
        <table className="mark-table">
          <thead><tr>
            <th>{t('atlasNav.seg.castles', lang)}</th>
            <th className="num">{txt('position')}</th><th className="num">{txt('mark')}</th>
            <th className="num">{t('atlasNav.side.jumpBtn', lang)}</th>
          </tr></thead>
          <tbody>{entries}</tbody>
        </table>
      ) : <div className="mark-empty" role="status">{empty}</div>}
    </section>
  )
}
