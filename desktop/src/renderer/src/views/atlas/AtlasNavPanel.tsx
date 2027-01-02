/**
 * 异界过滤器与征服目录。
 * 遵循 ui-design.md：浅色工坊面板 + 右侧深色 .game-shot 小地图预览；命名自明，零冗余副文案。
 * author: wangjie
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import {
  BEAM_TIERS,
  resolveMapFilters,
  resolveMechanicFilters,
  cleanMapLabel,
  MAP_LABEL_LIMIT,
  normalizeMapKeywords,
  DEFAULT_BEAM_COLORS,
  filterBeamColor,
  normalizeAtlasMarks,
  normalizeConquerorsPatch,
} from '@shared/atlas-marks'
import {
  baseTroopId,
  syncNavAndMarks,
  formatGridCoord,
  indexAtlasCatalog,
  resolveRecruitTroop,
  normalizeAtlasNavConfig,
  resolveAtlasOrigin,
  type AtlasJumpRequest,
  type AtlasNavConfig,
  type AtlasNavSnapshot,
  type ConquerorsTroop,
  type HideoutRewardEntry,
  type TroopTier
} from '@shared/atlas-nav'
import { normalizeForMatch } from '@shared/modifier/normalize'
import type { DisplayLang } from '../../modifier/match'
import { atlasNavCatalog } from '../../modifier/atlas-nav'
import { atlasQueryWords, matchesAtlasQuery, tierWords } from '@shared/atlas-nav-search'
import { matchesTroopTier } from '@shared/troop-id'
import { Pager } from '../../components/Pager'
import { selectMechanicCells, selectRecruitCells } from '@shared/recruit-beam'
import { useT } from '../../i18n'
import { Select } from '../../components/Select'
import { AtlasMinimapCanvas } from '../../components/AtlasMinimapCanvas'
import { useCastleMarkUpdates } from '../../components/AtlasCastles'
import type { CastleMark } from '@shared/atlas-castles'
import { atlasMarksData } from '../../modifier/atlas-marks'
import { mapLabels } from './shared'
import { TroopIdentity } from './TroopIdentity'

export type AtlasNavSeg = 'hideout' | 'recruit' | 'castles'
export const ATLAS_NAV_SEGS: readonly AtlasNavSeg[] = ['hideout', 'recruit', 'castles']

interface TroopGroup {
  baseId: string
  troop: ConquerorsTroop
  tiers: Partial<Record<TroopTier, { troop: ConquerorsTroop; cost: number | null }>>
  searchKey: string
}

export function useAtlasNavState(config: AtlasNavConfig, lang: DisplayLang): {
  snap: AtlasNavSnapshot
} {
  const [liveSnap, setLiveSnap] = useState<AtlasNavSnapshot | null>(null)
  useCastleMarkUpdates(setLiveSnap)

  useEffect(() => {
    const api = window.pot?.atlasNav
    if (!api) return
    let alive = true
    void api.status().then((st) => {
      if (alive) setLiveSnap(st)
    })
    const off = api.onState((st) => setLiveSnap(st))
    const offViewport = api.onViewport?.((viewport) => {
      setLiveSnap((prev) => prev && { ...prev, viewport })
    })
    const offJump = api.onJumpProgress((progress) => {
      setLiveSnap((prev) => prev && { ...prev, ...progress })
    })
    return () => {
      alive = false
      offViewport?.()
      offJump()
      off()
    }
  }, [])

  // 始终展示主进程提供的真实异界数据（绝不偷偷替换为假演示图）；无数据时显示空态等待游戏同步
  const emptySnap = useMemo<AtlasNavSnapshot>(
    () => ({
      hudOpen: false,
      probeRunning: false,
      attached: false,
      atlasOpen: false,
      gameFocused: false,
      demoMode: false,
      probeStatus: '',
      probeError: null,
      jumpState: 'idle',
      jumpMessage: null,
      origin: resolveAtlasOrigin([], lang),
      viewport: null,
      nodes: [],
      edges: [],
      clusters: [],
      highValueHideouts: [],
      starredRecruits: [],
      keywordMaps: [],
      hideouts: [],
      recruits: [],
      config,
      lang
    }),
    [config, lang]
  )

  return { snap: liveSnap ?? emptySnap }
}

export function AtlasNavPanel({
  seg,
  lang,
  settings,
  snap,
  onSaveSettings
}: {
  seg: Exclude<AtlasNavSeg, 'castles'> | 'filter'
  lang: DisplayLang
  settings: AppSettings
  snap: AtlasNavSnapshot
  onSaveSettings(s: AppSettings): void
}): JSX.Element {
  const t = useT()
  const config = useMemo(() => normalizeAtlasNavConfig(settings.atlasNav), [settings.atlasNav])
  const updateNav = (patch: Partial<AtlasNavConfig>): void => {
    const next = normalizeAtlasNavConfig({
      ...config,
      probeEnabled: config.probeEnabled || (snap.hudOpen && !snap.demoMode),
      ...patch
    })
    onSaveSettings(syncNavAndMarks(settings, next))
  }
  const updateFallback = (patch: Partial<AtlasNavConfig['staticFallback']>): void => {
    updateNav({ staticFallback: { ...config.staticFallback, ...patch } })
  }

  // 奖励目录
  const [recorded, setRecorded] = useState(false)
  const [term, setTerm] = useState('')
  const [label, setLabel] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const labelInput = useRef<HTMLInputElement>(null)
  const [rewardQuery, setRewardQuery] = useState('')
  const [rewardFilter, setRewardFilter] = useState<'featured' | 't0' | 'scarce' | 'all'>('featured')

  const filteredRewards = useMemo<HideoutRewardEntry[]>(() => {
    const q = normalizeForMatch(rewardQuery)
    const ql = rewardQuery.trim().toLowerCase()
    const watchSet = new Set(config.hideoutWatchIds)
    const muteSet = new Set(config.hideoutMuteIds)
    const list = atlasNavCatalog.hideoutRewards.filter((r) => {
      if (q) {
        const hit =
          r.searchKey.includes(q) ||
          r.name.en.toLowerCase().includes(ql) ||
          r.name.cn.toLowerCase().includes(ql) ||
          r.name.tw.toLowerCase().includes(ql) ||
          r.id.toLowerCase().includes(ql)
        if (!hit) return false
      }
      if (rewardFilter === 't0') return r.defaultTier === 't0' || watchSet.has(r.id)
      if (rewardFilter === 'scarce') return r.scarce
      if (rewardFilter === 'featured') {
        return r.defaultTier !== null || watchSet.has(r.id) || muteSet.has(r.id) || q !== ''
      }
      return true
    })
    return list.sort((a, b) => {
      const score = (x: HideoutRewardEntry): number => {
        if (muteSet.has(x.id)) return -1
        if (x.defaultTier === 't0' || watchSet.has(x.id)) return 3
        if (x.defaultTier === 't1') return 2
        return x.scarce ? 1 : 0
      }
      return score(b) - score(a) || a.rowIdx - b.rowIdx
    })
  }, [rewardQuery, rewardFilter, config.hideoutWatchIds, config.hideoutMuteIds])

  // ---- 招募兵种目录（按基础兵种去重聚合 basic/veteran/elite） ----
  const [postPage, setPostPage] = useState(0)
  const [troopQuery, setTroopQuery] = useState('')
  const [factionFilter, setFactionFilter] = useState<string>('all')

  const troopGroups = useMemo<TroopGroup[]>(() => {
    const costByTroop = new Map<number, number>()
    for (const r of atlasNavCatalog.recruits) costByTroop.set(r.troopRow, r.cost)
    const map = new Map<string, TroopGroup>()
    for (const tr of atlasNavCatalog.troops) {
      const baseId = baseTroopId(tr.id, tr.tier)
      let g = map.get(baseId)
      if (!g) {
        g = {
          baseId,
          troop: tr,
          tiers: {},
          searchKey: tr.searchKey
        }
        map.set(baseId, g)
      }
      if (tr.tier === 'basic') g.troop = tr
      g.tiers[tr.tier] = { troop: tr, cost: costByTroop.get(tr.rowIdx) ?? null }
      if (!g.searchKey.includes(tr.searchKey)) g.searchKey += ` ${tr.searchKey}`
    }
    return [...map.values()]
  }, [])

  const factions = useMemo(() => {
    const seen = new Map<string, string>()
    for (const { troop } of troopGroups) {
      if (troop.factionId && !seen.has(troop.factionId)) seen.set(troop.factionId, troop.faction[lang] || troop.faction.en)
    }
    return [...seen.entries()]
  }, [troopGroups, lang])

  const filteredTroops = useMemo(() => {
    const q = normalizeForMatch(troopQuery)
    const ql = troopQuery.trim().toLowerCase()
    const starSet = new Set(config.starredTroops)
    const words = atlasQueryWords(troopQuery)
    return troopGroups
      .filter((g) => {
        if (config.recruitMinTier === 'elite' && !g.tiers.elite) return false
        if (config.recruitMinTier === 'veteran' && !g.tiers.elite && !g.tiers.veteran) return false
        if (factionFilter !== 'all' && (factionFilter === 'starred' ? !starSet.has(g.baseId) : g.troop.factionId !== factionFilter)) return false
        if (!q || recorded) return true
        return (
          matchesAtlasQuery(['招募前哨', ...Object.values(g.troop.name), ...Object.keys(g.tiers).filter((tier) =>
            matchesTroopTier(tier as TroopTier, config.recruitMinTier)).map((tier) => tierWords[tier as TroopTier])].join(' '), words) ||
          g.searchKey.includes(q) ||
          g.troop.name.en.toLowerCase().includes(ql) ||
          g.troop.name.cn.toLowerCase().includes(ql) ||
          g.troop.name.tw.toLowerCase().includes(ql) ||
          g.baseId.toLowerCase().includes(ql)
        )
      })
      .sort((a, b) => Number(starSet.has(b.baseId)) - Number(starSet.has(a.baseId)) || a.baseId.localeCompare(b.baseId))
  }, [troopGroups, troopQuery, factionFilter, config.starredTroops, config.recruitMinTier, recorded, lang])

  // 按原生网格统计全部前哨。完成和耗尽的格子仍可查阅。
  const posts = useMemo(() => {
    if (seg !== 'recruit') return []
    const index = indexAtlasCatalog(atlasNavCatalog)
    return snap.nodes.filter((n) => n.kind === 'recruit').map((node) => {
      const troop = resolveRecruitTroop(node, index)?.troop
      const baseId = troop && baseTroopId(troop.id, troop.tier)
      const ended = node.completed ? 'completed' : node.failed ? 'failed' : node.recruitUnits === 0 ? 'empty' : null
      return { node, troop, baseId, ended }
    }).sort((a, b) => Number(!!a.ended) - Number(!!b.ended) || Number(b.node.loaded) - Number(a.node.loaded)
      || (b.node.recruitAddedAt ?? 0) - (a.node.recruitAddedAt ?? 0)
      || Number(!!b.node.pinVisible) - Number(!!a.node.pinVisible) || b.node.lastSeenAt - a.node.lastSeenAt)
  }, [seg, snap.nodes])
  const filteredPosts = useMemo(() => {
    const ids = new Set(filteredTroops.map((g) => g.baseId))
    const includeUnknown = factionFilter === 'all'
    const words = recorded ? atlasQueryWords(troopQuery) : []
    return posts.filter(({ node, troop, baseId }) => matchesTroopTier(troop?.tier, config.recruitMinTier) &&
      (!words.length || matchesAtlasQuery(node.searchText || node.name, words)) &&
      (baseId ? ids.has(baseId) : includeUnknown))
  }, [posts, filteredTroops, factionFilter, troopQuery, config.recruitMinTier, recorded])
  const cells = useMemo(() => seg === 'recruit' && !snap.demoMode
    ? selectRecruitCells(snap.nodes, atlasNavCatalog, config.beamTroops, undefined, config.recruitMinTier)
    : [], [seg, snap.demoMode, snap.nodes, config.beamTroops, config.recruitMinTier])
  const savedMarks = useMemo(() => normalizeAtlasMarks(settings.atlasMarks), [settings.atlasMarks])
  const savedMechCells = useMemo(() => {
    if (seg !== 'filter' || snap.demoMode) return []
    const mechs = resolveMechanicFilters(savedMarks.mapKeywords, savedMarks.mapKeywordLabels)
    if (!mechs.size) return []
    const mapAreas = new Set(resolveMapFilters(atlasMarksData.maps, savedMarks.mapKeywords, savedMarks.mapKeywordLabels).keys())
    return selectMechanicCells(snap.nodes, mechs, lang, mapAreas)
  }, [seg, snap.demoMode, snap.nodes, savedMarks, lang])
  useEffect(() => { setPostPage(0) }, [factionFilter, troopQuery, config.recruitMinTier, recorded])

  const toggleStarTroop = (baseId: string): void => {
    const set = new Set(config.starredTroops)
    if (set.has(baseId)) set.delete(baseId)
    else set.add(baseId)
    updateNav({ starredTroops: [...set], beamTroops: [...set] })
  }

  const toggleWatchReward = (id: string): void => {
    const watch = new Set(config.hideoutWatchIds)
    const mute = new Set(config.hideoutMuteIds)
    if (watch.has(id)) watch.delete(id)
    else {
      watch.add(id)
      mute.delete(id)
    }
    updateNav({ hideoutWatchIds: [...watch], hideoutMuteIds: [...mute] })
  }

  const toggleMuteReward = (id: string): void => {
    const mute = new Set(config.hideoutMuteIds)
    const watch = new Set(config.hideoutWatchIds)
    if (mute.has(id)) mute.delete(id)
    else {
      mute.add(id)
      watch.delete(id)
    }
    updateNav({ hideoutWatchIds: [...watch], hideoutMuteIds: [...mute] })
  }

  const records = snap.hideouts
  const recordButton = <button className="chip" aria-pressed={recorded} onClick={() => setRecorded(!recorded)}>
    {t('atlasNav.recorded', { n: records.length })}
  </button>
  if (recorded && seg === 'hideout') {
    return <section className="regex-panel">
      <div className="atlas-panel-head">
        <h4>{t('atlasNav.seg.' + seg)} · {records.length}</h4>
        <button className="btn sm" onClick={() => setRecorded(false)}>{t('atlasNav.directory')}</button>
      </div>
      {records.length ? <table className="mark-table"><tbody>
        {records.map((m) => <tr key={m.nodeKey}>
          <td>{m.title}</td>
          <td>{m.subtitle}</td>
          <td className="num">{formatGridCoord(m.gridX, m.gridY)}</td>
          <td className="num"><button className="btn sm" disabled={!snap.attached || !snap.atlasOpen ||
            snap.jumpState === 'flying' || snap.jumpState === 'centering'}
            onClick={() => void window.pot?.atlasNav?.jump({ ...m, label: m.title })}>{t('atlasNav.side.jumpBtn')}</button></td>
        </tr>)}
      </tbody></table> : <div className="mark-empty">{t('atlasNav.side.waitingLive')}</div>}
    </section>
  }
  if (seg === 'hideout') {
    const watchSet = new Set(config.hideoutWatchIds)
    const muteSet = new Set(config.hideoutMuteIds)
    return (
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasNav.hideout.title', { n: atlasNavCatalog.hideoutRewards.length })}</h4>
          <div className="an-head-tools">
            <label className="an-inline-num">
              <span>{t('atlasNav.hideout.t1Min')}</span>
              <input
                type="number"
                min={0}
                step={0.5}
                className="input an-num-inp"
                value={config.hideoutT1MinDivines}
                onChange={(e) => updateNav({ hideoutT1MinDivines: Math.max(0, Number(e.target.value) || 0) })}
              />
              <span>D</span>
            </label>
            <input
              type="search"
              className="input an-search-inp"
              value={rewardQuery}
              onChange={(e) => setRewardQuery(e.target.value)}
              placeholder={t('atlasNav.hideout.search')}
            />
          </div>
        </div>
        <div className="an-chip-bar">
          {recordButton}
          {(['featured', 't0', 'scarce', 'all'] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={`chip${rewardFilter === k ? ' active' : ''}`}
              aria-pressed={rewardFilter === k}
              onClick={() => setRewardFilter(k)}
            >
              {t(`atlasNav.hideout.filter.${k}`)}
            </button>
          ))}
        </div>
        <table className="mark-table">
          <thead>
            <tr>
              <th>{t('atlasNav.hideout.th.reward')}</th>
              <th className="num">{t('atlasNav.hideout.th.tier')}</th>
              <th className="num">{t('atlasNav.hideout.th.action')}</th>
            </tr>
          </thead>
          <tbody>
            {filteredRewards.slice(0, 80).map((r) => {
              const isT0 = r.defaultTier === 't0' || watchSet.has(r.id)
              const isT1 = !isT0 && r.defaultTier === 't1'
              const isMuted = muteSet.has(r.id)
              return (
                <tr key={r.id} className={isT0 && !isMuted ? 'is-marked' : undefined}>
                  <td className="affix">
                    <span>{r.name[lang] || r.name.en}</span>
                    {lang !== 'en' && <span className="an-en-sub">{r.name.en}</span>}
                  </td>
                  <td className="num">
                    {isMuted ? (
                      <span className="atlas-tag muted">{t('atlasNav.tier.muted')}</span>
                    ) : isT0 ? (
                      <span className="atlas-tag an-tag-t0">T0</span>
                    ) : isT1 ? (
                      <span className="atlas-tag preset">T1</span>
                    ) : r.scarce ? (
                      <span className="atlas-tag">{t('atlasNav.tier.scarce')}</span>
                    ) : (
                      <span className="dash">—</span>
                    )}
                  </td>
                  <td className="num">
                    <div className="an-row-acts">
                      {r.defaultTier !== 't0' && (
                        <button
                          type="button"
                          className={`btn sm${watchSet.has(r.id) ? ' primary' : ' ghost'}`}
                          onClick={() => toggleWatchReward(r.id)}
                        >
                          {watchSet.has(r.id) ? t('atlasNav.hideout.unwatch') : t('atlasNav.hideout.watchT0')}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn sm ghost"
                        onClick={() => toggleMuteReward(r.id)}
                      >
                        {isMuted ? t('atlasNav.hideout.unmute') : t('atlasNav.hideout.mute')}
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
            {filteredRewards.length === 0 && (
              <tr>
                <td colSpan={3} className="mark-empty">
                  {t('atlasNav.emptySearch')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {filteredRewards.length > 80 && (
          <div className="atlas-count">{t('atlasNav.showingTop', { shown: 80, total: filteredRewards.length })}</div>
        )}
      </section>
    )
  }

  if (seg === 'recruit') {
    const allPosts = config.staticFallback.recruitBeam
    const selected = config.staticFallback.selectedRecruitBeam
    const applied = normalizeConquerorsPatch(settings.appliedAtlasMarks?.conquerors)
    const beams = new Set(config.beamTroops)
    const activeSelection = selected && beams.size > 0
    const appliedKeys = new Set(settings.appliedAtlasSnapshot?.recruitKeys)
    const postsPending = allPosts !== applied.recruitBeam || activeSelection !== applied.selectedRecruitBeam ||
      ((allPosts || activeSelection) && config.staticFallback.beamColors.recruit !== applied.beamColors.recruit) ||
      (activeSelection && (config.recruitMinTier !== applied.recruitMinTier || appliedKeys.size !== cells.length ||
        applied.beamTroops.length !== beams.size || applied.beamTroops.some((id) => !beams.has(id)) ||
        cells.some(({ gridX, gridY }) => !appliedKeys.has(`${gridX},${gridY}`))))
    const starSet = new Set(config.starredTroops)
    const pageCount = Math.ceil(filteredPosts.length / 40)
    const page = Math.min(postPage, Math.max(0, pageCount - 1))
    const activeCount = filteredPosts.filter((r) => !r.ended).length
    const selectedCells = new Set(cells.map(({ gridX, gridY }) => gridX + ',' + gridY))
    const followedCount = filteredPosts.filter(({ node }) => selectedCells.has(node.key)).length
    return (
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{recorded ? t('atlasNav.recruit.archive', { n: posts.length }) :
            t('atlasNav.recruit.title', { n: filteredTroops.length })}</h4>
          <div className="an-head-tools">
            <Select
              ariaLabel={t('atlasNav.recruit.minTier')}
              value={config.recruitMinTier}
              options={[
                { value: 'basic', label: t('atlasNav.recruit.tier.basic') },
                { value: 'veteran', label: t('atlasNav.recruit.tier.veteran') },
                { value: 'elite', label: t('atlasNav.recruit.tier.elite') }
              ]}
              onChange={(v) => updateNav({ recruitMinTier: v as TroopTier })}
            />
            <input
              type="search"
              className="input an-search-inp"
              value={troopQuery}
              onChange={(e) => setTroopQuery(e.target.value)}
              placeholder={t(recorded ? 'atlasNav.recruit.searchPosts' : 'atlasNav.recruit.search')}
            />
          </div>
        </div>
        <div className="an-chip-bar">
          <button type="button" className="chip" onClick={() => { setRecorded(!recorded); setPostPage(0) }}>
            {recorded ? t('atlasNav.directory') : t('atlasNav.recruit.archive', { n: posts.length })}
          </button>
          <button
            type="button"
            className={`chip${factionFilter === 'all' ? ' active' : ''}`}
            aria-pressed={factionFilter === 'all'}
            onClick={() => setFactionFilter('all')}
          >
            {t('atlasNav.recruit.allFactions')}
          </button>
          <button type="button" className={`chip${factionFilter === 'starred' ? ' active' : ''}`} aria-pressed={factionFilter === 'starred'} onClick={() => setFactionFilter('starred')}>
            {t('atlasNav.recruit.following', { n: starSet.size })}
          </button>
          {factions.map(([fid, label]) => (
            <button
              key={fid}
              type="button"
              className={`chip${factionFilter === fid ? ' active' : ''}`}
              aria-pressed={factionFilter === fid}
              onClick={() => setFactionFilter(fid)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="an-chip-bar">
          {snap.attached && snap.atlasOpen && !snap.demoMode &&
            <span className="atlas-tag">{t('atlasNav.recruit.current', { n: posts.filter((r) => r.node.loaded).length })}</span>}
          <span className="atlas-tag">{t('atlasNav.recruit.count', { n: activeCount })}</span>
          <span className="atlas-tag">{t('atlasNav.recruit.known', { n: followedCount })}</span>
          {postsPending && <span className="atlas-tag preset" role="status">{t('atlasNav.recruit.applyPosts')}</span>}
        </div>
        {recorded ? <>
          {pageCount > 1 && <div className="an-chip-bar"><Pager page={page} pageCount={pageCount} onPage={setPostPage} /></div>}
          {filteredPosts.length ? <table className="mark-table"><tbody>
            {filteredPosts.slice(page * 40, page * 40 + 40).map(({ node, troop, ended }) => {
              const title = troop ? troop.name[lang] || troop.name.en : node.name
              const status = ended || (node.pinVisible === false ? 'hidden' : null)
              return <tr key={node.key}>
                <td>{title} {troop && <span className="atlas-tag">{t('atlasNav.recruit.short.' + troop.tier)}</span>}</td>
                <td className="num">{formatGridCoord(node.gridX, node.gridY)}</td>
                <td className="num">{status && <span className="atlas-tag muted">{t('atlasNav.recruit.' + status)}</span>}</td>
                <td className="num"><button className="btn sm" disabled={!!ended || !snap.attached || !snap.atlasOpen ||
                  snap.jumpState === 'flying' || snap.jumpState === 'centering'}
                  onClick={() => void window.pot?.atlasNav?.jump({ nodeKey: node.key, gridX: node.gridX, gridY: node.gridY,
                    worldX: node.worldX, worldY: node.worldY, label: title })}>{t('atlasNav.side.jumpBtn')}</button></td>
              </tr>
            })}
          </tbody></table> : <div className="mark-empty">{t(posts.length ? 'atlasNav.emptySearch' : 'atlasNav.side.waitingLive')}</div>}
        </> : <table className="mark-table">
          <thead>
            <tr>
              <th>{t('atlasNav.recruit.th.troop')}</th>
              <th className="num">{t('atlasNav.recruit.th.faction')}</th>
              <th className="num">{t('atlasNav.recruit.th.tiers')}</th>
              <th className="num">{t('atlasNav.recruit.th.star')}</th>
            </tr>
          </thead>
          <tbody>
            {filteredTroops.map((g) => {
              const starred = starSet.has(g.baseId)
              const main = g.tiers[config.recruitMinTier] ?? g.tiers.veteran ?? g.tiers.elite
              const cost = main?.cost
              return (
                <tr key={g.baseId} className={starred ? 'is-marked' : undefined}>
                  <td className="affix">
                    <TroopIdentity troop={main?.troop ?? g.troop} lang={lang} cost={cost} />
                  </td>
                  <td className="num">
                    <span className="atlas-tag">{g.troop.faction[lang] || g.troop.faction.en}</span>
                  </td>
                  <td className="num">
                    <span className="an-tier-pills">
                      {config.recruitMinTier === 'basic' && g.tiers.basic && <span className="atlas-tag muted">{t('atlasNav.recruit.short.basic')}</span>}
                      {config.recruitMinTier !== 'elite' && g.tiers.veteran && <span className="atlas-tag">{t('atlasNav.recruit.short.veteran')}</span>}
                      {g.tiers.elite && <span className="atlas-tag preset">{t('atlasNav.recruit.short.elite')}</span>}
                      {cost != null && <span className="an-cost">{cost}G</span>}
                    </span>
                  </td>
                  <td className="num">
                    <button
                      type="button"
                      className={`btn sm${starred ? ' primary' : ' ghost'}`}
                      aria-pressed={starred}
                      onClick={() => toggleStarTroop(g.baseId)}
                    >
                      {starred ? t('atlasNav.recruit.starred') : t('atlasNav.recruit.star')}
                    </button>
                  </td>
                </tr>
              )
            })}
            {filteredTroops.length === 0 && (
              <tr>
                <td colSpan={4} className="mark-empty">
                  {t('atlasNav.emptySearch')}
                </td>
              </tr>
            )}
          </tbody>
        </table>}
      </section>
    )
  }

  const { beamColors } = config.staticFallback
  const maps = atlasMarksData.maps
  const labels = mapLabels(maps, lang)
  const marks = savedMarks
  const keywords = marks.mapKeywords
  const names = new Map(Object.entries(marks.mapKeywordLabels ?? {}))
  const draft = normalizeMapKeywords([term])
  const combined = normalizeMapKeywords(keywords.flatMap((k) => k === editing ? draft : [k]).concat(editing ? [] : draft))
  const keyOf = (v: string): string => v.normalize('NFKC').toLowerCase()
  const typed = new Set(draft.map(keyOf))
  const text = cleanMapLabel(label)
  const changedLabels = new Map(names)
  for (const key of combined) {
    if (!typed.has(keyOf(key))) continue
    if (text) changedLabels.set(key, text)
    else if (key === editing) changedLabels.delete(key)
  }
  const next = normalizeAtlasMarks({ ...marks, mapKeywords: combined, mapKeywordLabels: Object.fromEntries(changedLabels) })
  const matches = resolveMapFilters(maps, next.mapKeywords, next.mapKeywordLabels)
  const mechMatches = resolveMechanicFilters(next.mapKeywords, next.mapKeywordLabels)
  const savedMechMatches = resolveMechanicFilters(marks.mapKeywords, marks.mapKeywordLabels)
  const appliedMarks = settings.appliedAtlasMarks ? normalizeAtlasMarks(settings.appliedAtlasMarks) : null
  const appliedMechs = resolveMechanicFilters(appliedMarks?.mapKeywords ?? [], appliedMarks?.mapKeywordLabels)
  const appliedMechKeys = settings.appliedAtlasSnapshot?.mechanicKeys
  const appliedMechSet = new Set(appliedMechKeys)
  const mechRuleChanged =
    appliedMechs.size !== savedMechMatches.size ||
    [...savedMechMatches].some(([id, rule]) => appliedMechs.get(id)?.label !== rule.label)
  const mechCellsChanged =
    !Array.isArray(appliedMechKeys) ||
    appliedMechSet.size !== savedMechCells.length ||
    savedMechCells.some(({ gridX, gridY }) => !appliedMechSet.has(`${gridX},${gridY}`))
  const mechPending = savedMechMatches.size > 0 && (mechRuleChanged || (savedMechCells.length > 0 && mechCellsChanged))
  const changed = draft.length > 0 && (JSON.stringify(next.mapKeywords) !== JSON.stringify(keywords) ||
    JSON.stringify(next.mapKeywordLabels) !== JSON.stringify(marks.mapKeywordLabels))
  const reset = (): void => {
    setEditing(null)
    setTerm('')
    setLabel('')
  }
  const saveKeywords = (atlasMarks: typeof marks): void => {
    onSaveSettings(syncNavAndMarks({ ...settings, atlasMarks }, config))
    reset()
  }

  return (
    <>
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasNav.fallback.title')}</h4>
          <button className="btn sm ghost" disabled={beamColors.hideout === DEFAULT_BEAM_COLORS.hideout &&
            beamColors.recruit === DEFAULT_BEAM_COLORS.recruit}
            onClick={() => updateFallback({ beamColors: DEFAULT_BEAM_COLORS })}>
            {t('atlasNav.fallback.resetColors')}
          </button>
        </div>
        {(['hideout', 'recruit'] as const).map((kind) => {
          const label = t(`atlasNav.fallback.${kind}Beam`)
          return <div key={kind} className="an-beam-row">
            <strong>{label}</strong>
            <div className="an-palette" role="group" aria-label={label}>
              {BEAM_TIERS.map((tier) => {
                const color = filterBeamColor(tier)
                return <button key={tier} className="an-swatch" type="button"
                  aria-label={label + ' ' + tier} aria-pressed={beamColors[kind] === color}
                  style={{ backgroundColor: color }}
                  onClick={() => updateFallback({ beamColors: { ...beamColors, [kind]: color } })}>
                  {tier} · {t('atlasNav.fallback.' + tier)}
                </button>
              })}
            </div>
          </div>
        })}
      </section>
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasNav.keys.title')}</h4>
          <span className="an-swatch" style={{ backgroundColor: filterBeamColor('C') }}>C · {t('atlasNav.fallback.C')}</span>
        </div>
        <form className="an-term" onSubmit={(e) => {
          e.preventDefault()
          if (changed) saveKeywords(next)
        }}>
          <input type="text" className="input" value={term} onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault() }}
            aria-label={t('atlasNav.keys.keyword')} placeholder={t('atlasNav.keys.placeholder')} />
          <input type="text" className="input" ref={labelInput} value={label} maxLength={MAP_LABEL_LIMIT}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault() }}
            aria-label={t('atlasNav.keys.label')} placeholder={t('atlasNav.keys.optional')} />
          {editing && <button type="button" className="btn ghost" onClick={reset}>{t('atlasNav.keys.cancel')}</button>}
          <button type="submit" className="btn primary" disabled={!changed}>
            {t(editing || combined.length === keywords.length && changed ? 'atlasNav.keys.save' : 'atlasNav.keys.add')}
          </button>
        </form>
        {keywords.length > 0 && <div className="an-term-list">
          {keywords.map((word) => <span className="an-rule" key={word}>
            <button type="button" className={'chip' + (word === editing ? ' active' : '')}
              aria-label={t('atlasNav.keys.edit', { word })} aria-pressed={word === editing}
              onClick={() => {
                setEditing(word)
                setTerm(word)
                setLabel(names.get(word) ?? '')
                labelInput.current?.focus()
              }}>
              {word}{names.has(word) && ' → ' + names.get(word)}
            </button>
            <button type="button" className="chip" aria-label={t('atlasNav.keys.remove', { word })}
              onClick={() => saveKeywords(normalizeAtlasMarks({ ...marks, mapKeywords: keywords.filter((k) => k !== word) }))}>×</button>
          </span>)}
        </div>}
        <div className="an-term-list" aria-live="polite">
          <strong>{t('atlasNav.keys.matches', { n: matches.size })}</strong>
          {Array.from(matches, ([id, rule]) => <span key={id} className="atlas-tag">
            {labels.get(id)}{rule.label && ' · ' + rule.label}
          </span>)}
        </div>
        {mechMatches.size > 0 && <div className="an-term-list" aria-live="polite">
          <strong>{t('atlasNav.keys.mechMatches', { n: mechMatches.size })}</strong>
          {Array.from(mechMatches, ([id, rule]) => <span key={id} className="atlas-tag">
            {rule.name[lang]}{rule.label && ' · ' + rule.label}
          </span>)}
          {savedMechCells.length > 0 && <span className="atlas-tag">{t('atlasNav.keys.mechCells', { n: savedMechCells.length })}</span>}
          {mechPending && <span className="atlas-tag preset" role="status">{t('atlasNav.recruit.applyPosts')}</span>}
        </div>}
      </section>
    </>
  )
}

export function AtlasNavSide({ snap, castles, seg }: {
  snap: AtlasNavSnapshot
  castles?: CastleMark[]
  seg?: AtlasNavSeg
}): JSX.Element {
  const t = useT()
  const [selected, setSelected] = useState<AtlasJumpRequest | null>(null)
  useEffect(() => { setSelected(null) }, [snap.castles?.league, snap.castles?.faction])
  const busy = snap.jumpState === 'flying' || snap.jumpState === 'centering'
  const jump = (req: AtlasJumpRequest): void => {
    setSelected(req)
    if (snap.atlasOpen && snap.attached && !busy) void window.pot?.atlasNav?.jump(req)
  }
  return (
    <section className="regex-panel">
      <div className="atlas-panel-head">
        <h4>{t('atlasNav.side.preview')}</h4>
        <span className="atlas-tag">{t('atlasNav.metric.nodes', { n: snap.nodes.length })}</span>
      </div>
      {snap.nodes.length ? <div className="game-shot an-side-shot">
        <AtlasMinimapCanvas nodes={snap.nodes} edges={snap.edges} clusters={snap.clusters}
          highValueHideouts={seg === 'hideout' ? snap.hideouts : seg === 'recruit' ? [] : snap.highValueHideouts}
          starredRecruits={seg === 'hideout' ? [] : snap.starredRecruits}
          mapMatches={seg ? [] : snap.keywordMaps}
          castles={castles} activeMatchKey={null} selectedPoint={selected} origin={snap.origin}
          viewport={snap.viewport} lang={snap.lang} width={332} height={230} onSelect={jump} disabled={busy} />
        <div className="an-side-metrics">
          {selected ? <span>{selected.label}</span> : <>
            <span>{t('atlasNav.metric.hideouts', { n: snap.hideouts.length })}</span>
            <span>{t('atlasNav.metric.recruits', { n: snap.starredRecruits.length })}</span>
          </>}
        </div>
      </div> : <div className="mark-empty">{t('atlasNav.side.waitingLive')}</div>}
      {snap.probeError && <div className="an-risk-banner" role="alert">{snap.probeError}</div>}
      {snap.jumpState === 'error' && <div className="an-risk-banner" role="alert">{snap.jumpMessage}</div>}
      {!seg && <div className="an-hotkeys">
        <span><kbd>Alt+Shift+M</kbd> {t('atlasNav.hk.toggleHud')}</span>
        <span><kbd>Alt+Shift+V</kbd> {t('atlasNav.hk.fullscreen')}</span>
      </div>}
    </section>
  )
}
