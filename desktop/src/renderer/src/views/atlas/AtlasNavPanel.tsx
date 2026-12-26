/**
 * 异界 · 异界导航（全局小地图、招募兵种检索收藏、高价值玩家藏身处分档、零内存 Bundles2 兜底）。
 * 遵循 ui-design.md：浅色工坊面板 + 右侧深色 .game-shot 小地图预览；命名自明，零冗余副文案。
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import {
  normalizeAtlasMarks,
  normalizeConquerorsPatch,
  type AtlasMarksConfig
} from '@shared/atlas-marks'
import {
  baseTroopId,
  buildAtlasMatches,
  buildDemoAtlasGraph,
  computeAtlasClusters,
  computeBfsTree,
  indexAtlasCatalog,
  normalizeAtlasNavConfig,
  reconstructBfsRoute,
  type AtlasJumpMode,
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
import { useT } from '../../i18n'
import { Switch } from '../../components/Switch'
import { Select } from '../../components/Select'
import { AtlasMinimapCanvas } from '../../components/AtlasMinimapCanvas'

export type AtlasNavSeg = 'hideout' | 'recruit' | 'minimap' | 'fallback'
export const ATLAS_NAV_SEGS: readonly AtlasNavSeg[] = ['hideout', 'recruit', 'minimap', 'fallback']

interface TroopGroup {
  baseId: string
  factionId: string
  faction: ConquerorsTroop['faction']
  name: ConquerorsTroop['name']
  tiers: Partial<Record<TroopTier, { rowIdx: number; cost: number | null; power: number }>>
  searchKey: string
}

const DEMO_PRICES: Record<string, number> = {
  'mirror of kalandra': 920,
  mageblood: 185,
  headhunter: 78,
  "kalandra's touch": 95,
  astramentis: 64,
  'dream fragments': 55,
  temporalis: 240,
  'original sin': 160,
  ingenuity: 14,
  'divine orb': 1
}

function syncNavAndMarks(
  settings: AppSettings,
  nextNav: AtlasNavConfig
): AppSettings {
  const curMarks: AtlasMarksConfig = normalizeAtlasMarks(settings.atlasMarks)
  const curConq = normalizeConquerorsPatch(curMarks.conquerors)
  return {
    ...settings,
    atlasNav: nextNav,
    atlasMarks: {
      ...curMarks,
      conquerors: {
        ...curConq,
        hideoutBeam: nextNav.staticFallback.hideoutBeam,
        recruitBeam: nextNav.staticFallback.recruitBeam,
        highlightRewards: nextNav.staticFallback.highlightRewards,
        highlightTroops: nextNav.staticFallback.highlightTroops,
        starredTroops: nextNav.starredTroops,
        watchRewardIds: nextNav.hideoutWatchIds,
        muteRewardIds: nextNav.hideoutMuteIds
      }
    }
  }
}

export function useAtlasNavState(config: AtlasNavConfig, lang: DisplayLang): {
  snap: AtlasNavSnapshot
  hasBridge: boolean
} {
  const [liveSnap, setLiveSnap] = useState<AtlasNavSnapshot | null>(null)
  const hasBridge = typeof window !== 'undefined' && !!window.pot?.atlasNav

  useEffect(() => {
    const api = window.pot?.atlasNav
    if (!api) return
    let alive = true
    void api.status().then((st) => {
      if (alive) setLiveSnap(st)
    })
    const off = api.onState((st) => setLiveSnap(st))
    return () => {
      alive = false
      off()
    }
  }, [])

  // 无 live 节点时用本地演示图填满预览（不篡改真实缓存），确保桌面预览始终可视化
  const fallbackSnap = useMemo<AtlasNavSnapshot>(() => {
    const demo = buildDemoAtlasGraph(atlasNavCatalog)
    const idx = indexAtlasCatalog(atlasNavCatalog)
    const { clusters, clusterByNode } = computeAtlasClusters(demo.nodes, demo.edges, lang)
    const bfsTree = computeBfsTree(demo.nodes, demo.edges)
    const { highValueHideouts, starredRecruits, searchMatches } = buildAtlasMatches({
      nodes: demo.nodes,
      clusters,
      clusterByNode,
      bfsTree,
      catalogIndex: idx,
      prices: DEMO_PRICES,
      config,
      query: '',
      mode: 'all',
      lang
    })
    const activeRoute = highValueHideouts[0] ? reconstructBfsRoute(bfsTree, highValueHideouts[0].nodeKey) : []
    return {
      hudOpen: false,
      probeRunning: false,
      attached: false,
      atlasOpen: false,
      demoMode: true,
      probeStatus: '',
      probeError: null,
      jumpState: 'idle',
      jumpMessage: null,
      viewport: demo.viewport,
      nodes: demo.nodes,
      edges: demo.edges,
      clusters,
      highValueHideouts,
      starredRecruits,
      searchQuery: '',
      searchMode: 'all',
      searchMatches,
      activeMatchIndex: 0,
      activeRoute,
      config,
      lang
    }
  }, [config, lang])

  const snap = liveSnap && (liveSnap.nodes.length > 0 || liveSnap.demoMode) ? liveSnap : {
    ...fallbackSnap,
    hudOpen: liveSnap?.hudOpen ?? false,
    probeRunning: liveSnap?.probeRunning ?? false,
    attached: liveSnap?.attached ?? false,
    atlasOpen: liveSnap?.atlasOpen ?? false,
    probeStatus: liveSnap?.probeStatus ?? '',
    probeError: liveSnap?.probeError ?? null,
    jumpState: liveSnap?.jumpState ?? 'idle',
    jumpMessage: liveSnap?.jumpMessage ?? null
  }
  return { snap, hasBridge }
}

export function AtlasNavPanel({
  seg,
  lang,
  settings,
  snap,
  onSaveSettings
}: {
  seg: AtlasNavSeg
  lang: DisplayLang
  settings: AppSettings
  snap: AtlasNavSnapshot
  onSaveSettings(s: AppSettings): void
}): JSX.Element {
  const t = useT()
  const config = useMemo(() => normalizeAtlasNavConfig(settings.atlasNav), [settings.atlasNav])
  const updateNav = (patch: Partial<AtlasNavConfig>): void => {
    const next = normalizeAtlasNavConfig({ ...config, ...patch })
    onSaveSettings(syncNavAndMarks(settings, next))
  }
  const updateFallback = (patch: Partial<AtlasNavConfig['staticFallback']>): void => {
    updateNav({ staticFallback: { ...config.staticFallback, ...patch } })
  }

  // ---- 藏身处奖励目录状态 ----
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
  const [troopQuery, setTroopQuery] = useState('')
  const [factionFilter, setFactionFilter] = useState<string>('all')

  const troopGroups = useMemo<TroopGroup[]>(() => {
    const costByTroop = new Map<number, number>()
    for (const r of atlasNavCatalog.recruits) costByTroop.set(r.troopRow, r.cost)
    const map = new Map<string, TroopGroup>()
    for (const tr of atlasNavCatalog.troops) {
      const baseId = baseTroopId(tr.id)
      let g = map.get(baseId)
      if (!g) {
        g = {
          baseId,
          factionId: tr.factionId,
          faction: tr.faction,
          name: tr.name,
          tiers: {},
          searchKey: tr.searchKey
        }
        map.set(baseId, g)
      }
      g.tiers[tr.tier] = { rowIdx: tr.rowIdx, cost: costByTroop.get(tr.rowIdx) ?? null, power: tr.power }
      if (!g.searchKey.includes(tr.searchKey)) g.searchKey += ` ${tr.searchKey}`
    }
    return [...map.values()]
  }, [])

  const factions = useMemo(() => {
    const seen = new Map<string, string>()
    for (const g of troopGroups) {
      if (g.factionId && !seen.has(g.factionId)) seen.set(g.factionId, g.faction[lang] || g.faction.en)
    }
    return [...seen.entries()]
  }, [troopGroups, lang])

  const filteredTroops = useMemo(() => {
    const q = normalizeForMatch(troopQuery)
    const ql = troopQuery.trim().toLowerCase()
    const starSet = new Set(config.starredTroops)
    return troopGroups
      .filter((g) => {
        if (factionFilter !== 'all' && g.factionId !== factionFilter) return false
        if (!q) return true
        return (
          g.searchKey.includes(q) ||
          g.name.en.toLowerCase().includes(ql) ||
          g.name.cn.toLowerCase().includes(ql) ||
          g.name.tw.toLowerCase().includes(ql) ||
          g.baseId.toLowerCase().includes(ql)
        )
      })
      .sort((a, b) => Number(starSet.has(b.baseId)) - Number(starSet.has(a.baseId)) || a.baseId.localeCompare(b.baseId))
  }, [troopGroups, troopQuery, factionFilter, config.starredTroops])

  const toggleStarTroop = (baseId: string): void => {
    const set = new Set(config.starredTroops)
    if (set.has(baseId)) set.delete(baseId)
    else set.add(baseId)
    updateNav({ starredTroops: [...set] })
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
    const starSet = new Set(config.starredTroops)
    return (
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasNav.recruit.title', { n: troopGroups.length })}</h4>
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
              placeholder={t('atlasNav.recruit.search')}
            />
          </div>
        </div>
        <div className="an-chip-bar">
          <button
            type="button"
            className={`chip${factionFilter === 'all' ? ' active' : ''}`}
            aria-pressed={factionFilter === 'all'}
            onClick={() => setFactionFilter('all')}
          >
            {t('atlasNav.recruit.allFactions')}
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
        <div className="an-inline-switches">
          <Switch
            checked={config.hideEmptyRecruits}
            onChange={(v) => updateNav({ hideEmptyRecruits: v })}
            label={t('atlasNav.recruit.hideEmpty')}
          />
        </div>
        <table className="mark-table">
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
              const cost = g.tiers.elite?.cost ?? g.tiers.veteran?.cost ?? g.tiers.basic?.cost
              return (
                <tr key={g.baseId} className={starred ? 'is-marked' : undefined}>
                  <td className="affix">
                    <span>{g.name[lang] || g.name.en}</span>
                    {lang !== 'en' && <span className="an-en-sub">{g.name.en}</span>}
                  </td>
                  <td className="num">
                    <span className="atlas-tag">{g.faction[lang] || g.faction.en}</span>
                  </td>
                  <td className="num">
                    <span className="an-tier-pills">
                      {g.tiers.basic && <span className="atlas-tag muted">{t('atlasNav.recruit.short.basic')}</span>}
                      {g.tiers.veteran && <span className="atlas-tag">{t('atlasNav.recruit.short.veteran')}</span>}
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
        </table>
      </section>
    )
  }

  if (seg === 'fallback') {
    return (
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasNav.fallback.title')}</h4>
          <span className="atlas-tag preset">{t('atlasNav.fallback.badge')}</span>
        </div>
        <div className="exp-switches">
          <Switch
            checked={config.staticFallback.hideoutBeam}
            onChange={(v) => updateFallback({ hideoutBeam: v })}
            label={t('atlasNav.fallback.hideoutBeam')}
          />
          <Switch
            checked={config.staticFallback.recruitBeam}
            onChange={(v) => updateFallback({ recruitBeam: v })}
            label={t('atlasNav.fallback.recruitBeam')}
          />
          <Switch
            checked={config.staticFallback.highlightRewards}
            onChange={(v) => updateFallback({ highlightRewards: v })}
            label={t('atlasNav.fallback.highlightRewards')}
          />
          <Switch
            checked={config.staticFallback.highlightTroops}
            onChange={(v) => updateFallback({ highlightTroops: v })}
            label={t('atlasNav.fallback.highlightTroops')}
          />
        </div>
        <div className="an-fallback-summary">
          <div className="an-summary-row">
            <span>{t('atlasNav.fallback.starredCount')}</span>
            <strong>{config.starredTroops.length}</strong>
          </div>
          <div className="an-summary-row">
            <span>{t('atlasNav.fallback.watchCount')}</span>
            <strong>{config.hideoutWatchIds.length}</strong>
          </div>
        </div>
      </section>
    )
  }

  // seg === 'minimap'
  return (
    <section className="regex-panel">
      <div className="atlas-panel-head">
        <h4>{t('atlasNav.minimap.title')}</h4>
        <div className="an-head-tools">
          <span className={`an-status-pill${snap.attached && !snap.demoMode ? ' on' : ''}`}>
            <i className="state-dot" />
            {snap.probeError
              ? snap.probeError
              : snap.attached && !snap.demoMode
                ? t('atlasNav.status.attached', { c: snap.clusters.length, n: snap.nodes.length })
                : config.probeEnabled
                  ? t('atlasNav.status.waiting')
                  : t('atlasNav.status.off')}
          </span>
          <button
            type="button"
            className="btn sm ghost"
            onClick={() => void window.pot?.atlasNav?.clearCache()}
          >
            {t('atlasNav.minimap.clearCache')}
          </button>
        </div>
      </div>

      <div className="exp-switches">
        <Switch
          checked={config.probeEnabled}
          onChange={(v) => updateNav({ probeEnabled: v })}
          label={t('atlasNav.minimap.probeEnabled')}
        />
        <Switch
          checked={config.showMinimap}
          onChange={(v) => updateNav({ showMinimap: v })}
          label={t('atlasNav.minimap.showMinimap')}
        />
        <Switch
          checked={config.showBeams}
          onChange={(v) => updateNav({ showBeams: v })}
          label={t('atlasNav.minimap.showBeams')}
        />
        <Switch
          checked={config.showOffscreenArrows}
          onChange={(v) => updateNav({ showOffscreenArrows: v })}
          label={t('atlasNav.minimap.showArrows')}
        />
        <Switch
          checked={config.hideoutAlertSound}
          onChange={(v) => updateNav({ hideoutAlertSound: v })}
          label={t('atlasNav.minimap.alertSound')}
        />
      </div>

      <div className="an-section-block">
        <div className="an-field-row">
          <span className="an-field-label">{t('atlasNav.minimap.jumpMode')}</span>
          <div className="seg-group" role="radiogroup" aria-label={t('atlasNav.minimap.jumpMode')}>
            {(['safe-drag', 'camera-write'] as AtlasJumpMode[]).map((m) => (
              <button
                key={m}
                type="button"
                className={`seg-btn${config.jumpMode === m ? ' active' : ''}`}
                aria-pressed={config.jumpMode === m}
                onClick={() => updateNav({ jumpMode: m })}
              >
                {t(`atlasNav.jumpMode.${m}`)}
              </button>
            ))}
          </div>
        </div>
        {config.jumpMode === 'camera-write' && (
          <div className="an-risk-banner" role="alert">
            {t('atlasNav.jumpMode.writeWarn')}
          </div>
        )}

        <div className="an-field-row">
          <span className="an-field-label">{t('atlasNav.minimap.corner')}</span>
          <Select
            ariaLabel={t('atlasNav.minimap.corner')}
            value={config.minimapCorner}
            options={[
              { value: 'br', label: t('atlasNav.corner.br') },
              { value: 'bl', label: t('atlasNav.corner.bl') },
              { value: 'tr', label: t('atlasNav.corner.tr') },
              { value: 'tl', label: t('atlasNav.corner.tl') }
            ]}
            onChange={(v) => updateNav({ minimapCorner: v as AtlasNavConfig['minimapCorner'] })}
          />
        </div>
      </div>

      <div className="an-hotkeys">
        <span><kbd>Alt+Shift+M</kbd> {t('atlasNav.hk.toggleHud')}</span>
        <span><kbd>Alt+Shift+[</kbd> / <kbd>]</kbd> {t('atlasNav.hk.step')}</span>
        <span><kbd>M</kbd> {t('atlasNav.hk.fullscreen')}</span>
        <span><kbd>Esc</kbd> {t('atlasNav.hk.abort')}</span>
      </div>
    </section>
  )
}

export function AtlasNavSide({
  snap
}: {
  snap: AtlasNavSnapshot
}): JSX.Element {
  const t = useT()
  const [query, setQuery] = useState(snap.searchQuery)

  useEffect(() => {
    setQuery(snap.searchQuery)
  }, [snap.searchQuery])

  const submitSearch = (val: string): void => {
    setQuery(val)
    void window.pot?.atlasNav?.setSearch(val, 'all')
  }

  const onJump = (req: AtlasJumpRequest): void => {
    void window.pot?.atlasNav?.jump(req)
  }

  const activeMatch = snap.searchMatches[snap.activeMatchIndex] ?? snap.highValueHideouts[0] ?? null
  const previewList = snap.searchQuery.trim()
    ? snap.searchMatches
    : [...snap.highValueHideouts, ...snap.starredRecruits]

  return (
    <>
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasNav.side.preview')}</h4>
          <div className="an-head-tools">
            <button
              type="button"
              className={`btn sm${snap.demoMode ? ' primary' : ' ghost'}`}
              aria-pressed={snap.demoMode}
              onClick={() => void window.pot?.atlasNav?.setDemoMode(!snap.demoMode)}
            >
              {t('atlasNav.side.demo')}
            </button>
            <button
              type="button"
              className="btn sm primary"
              onClick={() => void window.pot?.atlasNav?.toggleHud()}
            >
              {snap.hudOpen ? t('atlasNav.side.closeHud') : t('atlasNav.side.openHud')}
            </button>
          </div>
        </div>

        <div className="game-shot an-side-shot">
          <AtlasMinimapCanvas
            nodes={snap.nodes}
            edges={snap.edges}
            clusters={snap.clusters}
            highValueHideouts={snap.highValueHideouts}
            starredRecruits={snap.starredRecruits}
            searchMatches={snap.searchMatches}
            activeMatchKey={activeMatch?.nodeKey ?? null}
            activeRoute={snap.activeRoute}
            viewport={snap.viewport}
            width={334}
            height={224}
            onJump={onJump}
          />
          <div className="an-side-metrics">
            <span>{t('atlasNav.metric.clusters', { n: snap.clusters.length })}</span>
            <span>{t('atlasNav.metric.nodes', { n: snap.nodes.length })}</span>
            <span className="t0">{t('atlasNav.metric.hideouts', { n: snap.highValueHideouts.length })}</span>
            <span className="rec">{t('atlasNav.metric.recruits', { n: snap.starredRecruits.length })}</span>
          </div>
        </div>
      </section>

      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasNav.side.quickJump')}</h4>
          {snap.searchMatches.length > 0 && (
            <div className="an-stepper">
              <button
                type="button"
                className="btn sm ghost"
                aria-label={t('atlasNav.step.prev')}
                onClick={() => void window.pot?.atlasNav?.stepMatch(-1, true)}
              >
                ‹
              </button>
              <span className="an-step-num">
                {snap.activeMatchIndex + 1}/{snap.searchMatches.length}
              </span>
              <button
                type="button"
                className="btn sm ghost"
                aria-label={t('atlasNav.step.next')}
                onClick={() => void window.pot?.atlasNav?.stepMatch(1, true)}
              >
                ›
              </button>
            </div>
          )}
        </div>

        <input
          type="search"
          className="input an-side-search"
          value={query}
          onChange={(e) => submitSearch(e.target.value)}
          placeholder={t('atlasNav.side.searchPlaceholder')}
        />

        <div className="an-match-list">
          {previewList.slice(0, 6).map((m) => (
            <button
              key={`${m.matchKind}:${m.nodeKey}`}
              type="button"
              className={`an-match-item${activeMatch?.nodeKey === m.nodeKey ? ' active' : ''}`}
              onClick={() => onJump({ worldX: m.worldX, worldY: m.worldY, nodeKey: m.nodeKey, label: m.title })}
            >
              <span className={`an-tier-dot ${m.beamTier}`} />
              <span className="an-match-main">
                <strong>{m.title}</strong>
                <span>{m.subtitle}</span>
              </span>
              {m.divineValue != null && <span className="an-div-pill">{m.divineValue}D</span>}
            </button>
          ))}
          {previewList.length === 0 && <div className="mark-empty">{t('atlasNav.emptySearch')}</div>}
        </div>
      </section>
    </>
  )
}
