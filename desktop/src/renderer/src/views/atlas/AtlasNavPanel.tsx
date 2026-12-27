/**
 * 异界 · 异界导航（全局小地图、招募兵种检索收藏、高价值玩家藏身处分档、零内存 Bundles2 兜底）。
 * 遵循 ui-design.md：浅色工坊面板 + 右侧深色 .game-shot 小地图预览；命名自明，零冗余副文案。
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import type { AppSettings } from '@shared/auth'
import {
  BEAM_TIERS,
  DEFAULT_BEAM_COLORS,
  filterBeamColor,
  normalizeAtlasMarks,
  normalizeConquerorsPatch,
  type AtlasMarksConfig
} from '@shared/atlas-marks'
import {
  ATLAS_BOOKMARK_LIMIT,
  RECRUIT_BEAM_TOKEN,
  baseTroopId,
  buildAtlasBookmarkLabel,
  formatOriginCoord,
  normalizeAtlasNavConfig,
  resolveAtlasOrigin,
  selectBatchBookmarkTargets,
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
import { selectRecruitCells } from '@shared/recruit-beam'
import { useT } from '../../i18n'
import { useAppStore } from '../../store'
import { Switch } from '../../components/Switch'
import { Select } from '../../components/Select'
import { AtlasMinimapCanvas } from '../../components/AtlasMinimapCanvas'
import type { CastleMark } from '@shared/atlas-castles'
import { TroopIdentity } from './TroopIdentity'
import { tierVars } from '../filter/shared'

export type AtlasNavSeg = 'hideout' | 'recruit' | 'castles' | 'minimap' | 'fallback'
export const ATLAS_NAV_SEGS: readonly AtlasNavSeg[] = ['hideout', 'recruit', 'castles', 'minimap', 'fallback']

interface TroopGroup {
  baseId: string
  troop: ConquerorsTroop
  tiers: Partial<Record<TroopTier, { cost: number | null }>>
  searchKey: string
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
        ...nextNav.staticFallback,
        selectedRecruitBeam: nextNav.staticFallback.selectedRecruitBeam && nextNav.beamTroops.length > 0,
        beamTroops: nextNav.staticFallback.selectedRecruitBeam ? nextNav.beamTroops : [],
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
      bookmarks: [],
      bookmarkLimit: ATLAS_BOOKMARK_LIMIT,
      bookmarkState: 'idle',
      bookmarkMessage: null,
      origin: resolveAtlasOrigin([], lang),
      viewport: null,
      nodes: [],
      edges: [],
      clusters: [],
      highValueHideouts: [],
      starredRecruits: [],
      searchQuery: '',
      searchMode: 'all',
      searchMatches: [],
      activeMatchIndex: 0,
      activeRoute: [],
      config,
      lang
    }),
    [config, lang]
  )

  return { snap: liveSnap ?? emptySnap, hasBridge }
}

export function AtlasNavPanel({
  seg,
  lang,
  settings,
  snap,
  onSaveSettings
}: {
  seg: Exclude<AtlasNavSeg, 'castles'>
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
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => {
    if (copyStatus === 'idle') return
    const timer = setTimeout(() => setCopyStatus('idle'), 2400)
    return () => clearTimeout(timer)
  }, [copyStatus])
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
      g.tiers[tr.tier] = { cost: costByTroop.get(tr.rowIdx) ?? null }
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
    return troopGroups
      .filter((g) => {
        if (factionFilter !== 'all' && g.troop.factionId !== factionFilter) return false
        if (!q) return true
        return (
          g.searchKey.includes(q) ||
          g.troop.name.en.toLowerCase().includes(ql) ||
          g.troop.name.cn.toLowerCase().includes(ql) ||
          g.troop.name.tw.toLowerCase().includes(ql) ||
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
    const allPosts = config.staticFallback.recruitBeam
    const selected = config.staticFallback.selectedRecruitBeam
    const applied = normalizeConquerorsPatch(settings.appliedAtlasMarks?.conquerors)
    const beams = new Set(config.beamTroops)
    const activeSelection = selected && beams.size > 0
    const cells = activeSelection && !snap.demoMode ? selectRecruitCells(snap.nodes, atlasNavCatalog, config.beamTroops) : []
    const appliedKeys = new Set(settings.appliedAtlasSnapshot?.recruitKeys)
    const postsPending = allPosts !== applied.recruitBeam || activeSelection !== applied.selectedRecruitBeam ||
      ((allPosts || activeSelection) && config.staticFallback.beamColors.recruit !== applied.beamColors.recruit) ||
      (activeSelection && (applied.beamTroops.length !== beams.size || applied.beamTroops.some((id) => !beams.has(id)) ||
        cells.some(({ gridX, gridY }) => !appliedKeys.has(`${gridX},${gridY}`))))
    const toggleBeam = (id: string): void => {
      setCopyStatus('idle')
      const enable = !beams.has(id)
      if (enable) beams.add(id)
      else beams.delete(id)
      updateNav({
        beamTroops: [...beams],
        staticFallback: enable && !selected ? { ...config.staticFallback, searchBeam: true } : config.staticFallback
      })
    }
    const requirement = !config.staticFallback.searchBeam || !settings.appliedAtlasMarks?.conquerors?.searchBeam
      ? t('atlasNav.recruit.applyBeam')
      : config.jumpMode !== 'camera-write' || !config.probeEnabled
        ? t('atlasNav.recruit.beamMode')
        : t('atlasNav.recruit.refreshBeam')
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
        <div className="an-inline-switches an-beam-tools">
          <div className="an-head-tools">
            <Select
              ariaLabel={t('atlasNav.recruit.mode')}
              value={allPosts ? 'all' : selected ? 'selected' : 'search'}
              options={[
                { value: 'selected', label: t('atlasNav.recruit.selectedOn') },
                { value: 'all', label: t('atlasNav.recruit.alwaysOn') },
                { value: 'search', label: t('atlasNav.recruit.th.beam') }
              ]}
              onChange={(mode) => updateFallback({
                recruitBeam: mode === 'all',
                selectedRecruitBeam: mode === 'selected',
                ...(mode === 'search' && beams.size ? { searchBeam: true } : {})
              })}
            />
            {selected && <span className="atlas-tag">{t('atlasNav.recruit.count', { n: beams.size })}</span>}
            {activeSelection && !snap.demoMode && (
              <span className="atlas-tag">{!cells.length && !snap.nodes.length
                ? t('atlasNav.recruit.needMap') : t('atlasNav.recruit.known', { n: cells.length })}</span>
            )}
          </div>
          {postsPending && <span className="atlas-tag" role="status">{t('atlasNav.recruit.applyPosts')}</span>}
          {!allPosts && !selected && <div className="an-head-tools">
            {(beams.size > 0 || (snap.atlasOpen && config.staticFallback.searchBeam)) && (
              <span className="atlas-tag" role="status">{requirement}</span>
            )}
            <button
              type="button"
              className="btn sm ghost"
              disabled={!beams.size}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(RECRUIT_BEAM_TOKEN)
                  setCopyStatus('copied')
                } catch { setCopyStatus('failed') }
              }}
            >
              {copyStatus === 'idle'
                ? t('atlasNav.recruit.copyBeam', { token: RECRUIT_BEAM_TOKEN, n: beams.size })
                : t(`atlasNav.recruit.${copyStatus}`, { token: RECRUIT_BEAM_TOKEN })}
            </button>
          </div>}
        </div>
        <table className="mark-table">
          <thead>
            <tr>
              <th>{t('atlasNav.recruit.th.troop')}</th>
              <th className="num">{t('atlasNav.recruit.th.faction')}</th>
              <th className="num">{t('atlasNav.recruit.th.tiers')}</th>
              <th className="num">{t('atlasNav.recruit.th.star')}</th>
              {!allPosts && <th className="num">{t(selected ? 'atlasMarks.maps.th.beam' : 'atlasNav.recruit.th.beam')}</th>}
            </tr>
          </thead>
          <tbody>
            {filteredTroops.map((g) => {
              const starred = starSet.has(g.baseId)
              const cost = g.tiers.elite?.cost ?? g.tiers.veteran?.cost ?? g.tiers.basic?.cost
              return (
                <tr key={g.baseId} className={starred ? 'is-marked' : undefined}>
                  <td className="affix">
                    <TroopIdentity troop={g.troop} lang={lang} cost={cost} />
                  </td>
                  <td className="num">
                    <span className="atlas-tag">{g.troop.faction[lang] || g.troop.faction.en}</span>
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
                  {!allPosts && <td className="num an-beam-cell">
                    <Switch
                      label={t(selected ? 'atlasNav.recruit.selectedTitle' : 'atlasNav.recruit.beamTitle', { name: g.troop.name[lang] || g.troop.name.en })}
                      checked={beams.has(g.baseId)}
                      onChange={() => toggleBeam(g.baseId)}
                    />
                  </td>}
                </tr>
              )
            })}
            {filteredTroops.length === 0 && (
              <tr>
                <td colSpan={allPosts ? 4 : 5} className="mark-empty">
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
    const { beamColors } = config.staticFallback
    const colorInputs = (['recruit', 'hideout', 'search', 'map'] as const).map((kind) => {
      const key = `${kind}Beam` as const
      const label = key === 'recruitBeam' ? t('atlasNav.recruit.mode') : t(`atlasNav.fallback.${key}`)
      const enabled = key === 'mapBeam' || key === 'recruitBeam' || config.staticFallback[key]
      const tier = BEAM_TIERS.find((v) => filterBeamColor(v) === beamColors[kind])
      const setColor = (value: string) => updateFallback({ beamColors: { ...beamColors, [kind]: value } })
      return (
        <div className="an-beam-row" key={kind}>
          {key === 'mapBeam' || key === 'recruitBeam' ? (
            <strong>{label}</strong>
          ) : (
            <Switch label={label} checked={enabled} onChange={(v) => updateFallback({ [key]: v })} />
          )}
          <div className="an-beam-color">
            {enabled && <Select
              ariaLabel={t('atlasNav.fallback.palette', { label })}
              className={tier ? 'flt-tier' : 'flt-tier flt-tier-off'}
              style={tier ? tierVars(tier) : undefined}
              value={beamColors[kind]}
              options={[
                ...BEAM_TIERS.map((v) => ({ value: filterBeamColor(v), label: v + ' · ' + t(`atlasNav.fallback.${v}`) })),
                ...(!tier ? [{ value: beamColors[kind], label: t('atlasNav.fallback.custom') }] : [])
              ]}
              onChange={setColor}
            />}
            <input
              type="color"
              aria-label={t('atlasNav.fallback.color', { label })}
              disabled={!enabled}
              value={beamColors[kind]}
              onChange={(e) => setColor(e.target.value)}
            />
            <span>{beamColors[kind].toUpperCase()}</span>
          </div>
        </div>
      )
    })

    return (
      <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasNav.fallback.title')}</h4>
          <button
            type="button"
            className="btn sm ghost"
            disabled={Object.entries(DEFAULT_BEAM_COLORS).every(([k, v]) => beamColors[k as keyof typeof beamColors] === v)}
            onClick={() => updateFallback({ beamColors: DEFAULT_BEAM_COLORS })}
          >
            {t('atlasNav.fallback.resetColors')}
          </button>
        </div>
        <div className="exp-switches">{colorInputs}</div>
        <details className="exp-rune-ref">
          <summary className="exp-rune-ref-summary">{t('atlasNav.advanced')}</summary>
          <div className="an-section-block exp-switches">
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
        </details>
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
        </div>
      </div>

      <div className="exp-switches">
        <Switch
          checked={config.showMinimap}
          onChange={(v) => updateNav({ showMinimap: v })}
          label={t('atlasNav.minimap.showMinimap')}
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
      </div>
      <details className="exp-rune-ref">
        <summary className="exp-rune-ref-summary">{t('atlasNav.advanced')}</summary>
        <div className="an-section-block exp-switches">
          <Switch
            checked={config.probeEnabled || snap.probeRunning}
            onChange={(v) => updateNav({ probeEnabled: v })}
            label={t('atlasNav.minimap.probeEnabled')}
          />
          <Switch
            checked={config.hideoutAlertSound}
            onChange={(v) => updateNav({ hideoutAlertSound: v })}
            label={t('atlasNav.minimap.alertSound')}
          />
          <Switch
            checked={config.hideEmptyRecruits}
            onChange={(v) => updateNav({ hideEmptyRecruits: v })}
            label={t('atlasNav.recruit.hideEmpty')}
          />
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
          <div className="an-head-tools">
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => void window.pot?.atlasNav?.clearCache()}
            >
              {t('atlasNav.minimap.clearCache')}
            </button>
          </div>
        </div>
      </details>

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
  snap, castles
}: {
  snap: AtlasNavSnapshot
  castles?: CastleMark[]
}): JSX.Element {
  const t = useT()
  const [query, setQuery] = useState(snap.searchQuery)
  const [selected, setSelected] = useState<AtlasJumpRequest | null>(null)

  useEffect(() => {
    setQuery(snap.searchQuery)
  }, [snap.searchQuery])

  const submitSearch = (val: string): void => {
    setQuery(val)
    setSelected(null)
    void window.pot?.atlasNav?.setSearch(val, 'all')
  }

  const onManualJump = (req: AtlasJumpRequest): void => {
    setSelected(req)
    void window.pot?.atlasNav?.jump(req)
  }

  const activeMatch = snap.searchMatches[snap.activeMatchIndex] ?? snap.highValueHideouts[0] ?? null
  const previewList = snap.searchQuery.trim()
    ? snap.searchMatches
    : [...snap.highValueHideouts, ...snap.starredRecruits]
  const bookmarkedKeys = useMemo(() => new Set(snap.bookmarks.map((b) => b.nodeKey)), [snap.bookmarks])
  const batchTargets = useMemo(() => selectBatchBookmarkTargets(snap), [snap])
  const bookmarking = snap.bookmarkState === 'running'
  const busy = bookmarking || snap.jumpState === 'flying' || snap.jumpState === 'centering'
  const canLocate = snap.demoMode || (snap.attached && snap.atlasOpen)
  const bmFull = snap.bookmarks.length >= (snap.bookmarkLimit || ATLAS_BOOKMARK_LIMIT)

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
              onClick={() => {
                void window.pot?.atlasNav?.toggleHud().then(() => {
                  void useAppStore.getState().reloadSettings()
                })
              }}
            >
              {snap.hudOpen ? t('atlasNav.side.closeHud') : t('atlasNav.side.openHud')}
            </button>
          </div>
        </div>

        <div className="game-shot an-side-shot">
          {snap.nodes.length > 0 ? (
            <AtlasMinimapCanvas
              nodes={snap.nodes}
              edges={snap.edges}
              clusters={snap.clusters}
              highValueHideouts={snap.highValueHideouts}
              starredRecruits={snap.starredRecruits}
              searchMatches={snap.searchMatches}
              bookmarks={snap.bookmarks}
              castles={castles}
              activeMatchKey={activeMatch?.nodeKey ?? null}
              selectedPoint={selected}
              origin={snap.origin}
              viewport={snap.viewport}
              width={334}
              height={224}
              disabled={busy}
              onSelect={canLocate ? onManualJump : setSelected}
            />
          ) : (
            <div className="an-empty-shot">
              <span>{snap.probeError || t('atlasNav.side.waitingLive')}</span>
            </div>
          )}
          <div className="an-side-metrics">
            <span>{t('atlasNav.metric.clusters', { n: snap.clusters.length })}</span>
            <span>{t('atlasNav.metric.nodes', { n: snap.nodes.length })}</span>
            <span className="t0">{t('atlasNav.metric.hideouts', { n: snap.highValueHideouts.length })}</span>
            <span className="rec">{t('atlasNav.metric.recruits', { n: snap.starredRecruits.length })}</span>
            <span className="bm">
              {t('atlasNav.metric.bookmarks', { cur: snap.bookmarks.length, max: snap.bookmarkLimit || ATLAS_BOOKMARK_LIMIT })}
            </span>
          </div>
        </div>
        {selected && (
          <div className="an-selected-bar">
            <span>{selected.label}</span>
            <button type="button" className="btn sm primary" disabled={!canLocate || busy} onClick={() => onManualJump(selected)}>
              {t('atlasNav.side.jumpBtn')}
            </button>
          </div>
        )}
        {snap.hudOpen && !snap.demoMode && (
          <div className={`an-hud-live-bar${snap.atlasOpen ? ' active' : ''}`}>
            <i className="state-dot" />
            <span>
              {snap.atlasOpen ? t('atlasNav.hudState.showing') : t('atlasNav.hudState.armed')}
            </span>
          </div>
        )}
      </section>

      {!castles && <section className="regex-panel">
        <div className="atlas-panel-head">
          <h4>{t('atlasNav.side.quickJump')}</h4>
          <div className="an-head-tools">
            {bookmarking ? (
              <button
                type="button"
                className="btn sm danger"
                onClick={() => void window.pot?.atlasNav?.abortBookmark()}
              >
                {t('atlasNav.side.stopBtn')}
              </button>
            ) : (
              <button
                type="button"
                className="btn sm ghost"
                disabled={bmFull || batchTargets.length === 0}
                onClick={() => void window.pot?.atlasNav?.bookmark(batchTargets)}
              >
                {t('atlasNav.side.batchBookmark', { n: batchTargets.length })}
              </button>
            )}
            {snap.searchMatches.length > 0 && (
              <div className="an-stepper">
                <button
                  type="button"
                  className="btn sm ghost"
                  aria-label={t('atlasNav.step.prev')}
                  onClick={() => {
                    setSelected(null)
                    void window.pot?.atlasNav?.stepMatch(-1, false)
                  }}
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
                  onClick={() => {
                    setSelected(null)
                    void window.pot?.atlasNav?.stepMatch(1, false)
                  }}
                >
                  ›
                </button>
              </div>
            )}
          </div>
        </div>

        <input
          type="search"
          className="input an-side-search"
          value={query}
          onChange={(e) => submitSearch(e.target.value)}
          placeholder={t('atlasNav.side.searchPlaceholder')}
        />

        <div className="an-match-list">
          {previewList.slice(0, 6).map((m) => {
            const req: AtlasJumpRequest = {
              worldX: m.worldX,
              worldY: m.worldY,
              gridX: m.gridX,
              gridY: m.gridY,
              nodeKey: m.nodeKey,
              label: `${m.title} ${formatOriginCoord(m.gridX, m.gridY, snap.origin)}`
            }
            const isActive = selected ? selected.nodeKey === m.nodeKey : activeMatch?.nodeKey === m.nodeKey
            return (
              <div
                key={`${m.matchKind}:${m.nodeKey}`}
                className={`an-match-item${isActive ? ' active' : ''}`}
                onClick={() => setSelected(req)}
              >
                <span className={`an-tier-dot ${m.beamTier}`} />
                <span className="an-match-main">
                  <strong>{m.title}</strong>
                  <span>{m.subtitle}</span>
                </span>
                {m.divineValue != null && <span className="an-div-pill">{m.divineValue}D</span>}
                <button
                  type="button"
                  className="btn sm ghost"
                  disabled={bookmarking || bmFull || bookmarkedKeys.has(m.nodeKey) || m.nodeKey === snap.origin.nodeKey}
                  onClick={(e) => {
                    e.stopPropagation()
                    void window.pot?.atlasNav?.bookmark([
                      {
                        worldX: m.worldX,
                        worldY: m.worldY,
                        gridX: m.gridX,
                        gridY: m.gridY,
                        nodeKey: m.nodeKey,
                        label: buildAtlasBookmarkLabel(m, snap.lang)
                      }
                    ])
                  }}
                >
                  {bookmarkedKeys.has(m.nodeKey) ? t('atlasNav.side.bookmarkedBtn') : t('atlasNav.side.bookmarkBtn')}
                </button>
                <button
                  type="button"
                  className="btn sm ghost"
                  disabled={bookmarking}
                  onClick={(e) => {
                    e.stopPropagation()
                    onManualJump(req)
                  }}
                >
                  {t('atlasNav.side.jumpBtn')}
                </button>
              </div>
            )
          })}
          {previewList.length === 0 && <div className="mark-empty">{t('atlasNav.emptySearch')}</div>}
        </div>
      </section>}
    </>
  )
}
