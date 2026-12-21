/**
 * 模拟做装右侧「自动做装规划与成本核算 + 交互试做沙盒」面板：
 *   - 赛季通货插件条（Core / 精华 / 预兆 / 深渊 / 分裂 / 镶嵌 / 探险合金 / 谵妄液化情感可独立插拔）；
 *   - 自动消费 poe2scout 实时物价（零额外网络请求，离线回退参考价 + 支持底材价与单价手动覆写）；
 *   - 异步调用界限化最优求解器，产出 3 套差异化方案（期望最低 / 低波动稳健 / 经济亲民）、P50/P90 分位数、
 *     分支步骤与通货期望消耗明细；
 *   - 交互试做沙盒：从底材按真实权重掷骰，实时高亮求解器对当前物品的「推荐下一步」。
 *
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import type { DisplayLang } from '../../modifier/match'
import { currencyName } from '../../modifier/craft'
import { formatPrice, type PriceEntry } from '@shared/prices'
import {
  applySandboxAction,
  buildCraftPriceTable,
  CRAFT_PLUGIN_PACKS,
  createSandboxSession,
  currencyPriceEx,
  DEFAULT_ENABLED_PACKS,
  enumeratePluginActions,
  planCraftingStrategies,
  recommendNextAction,
  restartSandboxBase,
  suggestCostDowngrades,
  toAbstract,
  undoSandboxStep,
  type CraftItemState,
  type CraftPlanBundle,
  type CraftPluginPackId,
  type CraftRoutePools,
  type SandboxSession,
  type TargetAffixSpec
} from '@shared/craft-solver'
import { targetSatisfiedBy } from '@shared/craft-solver/state'
import { useAppStore } from '../../store'
import { t } from '../../i18n'
import { CurrencyChip } from '../../views/CraftSimView'

const OVERRIDE_KEYS = [
  'Exalted Orb',
  'Greater Exalted Orb',
  'Perfect Exalted Orb',
  'Chaos Orb',
  'Orb of Annulment',
  'Fracturing Orb',
  'Omen of Whittling',
  'Omen of Light',
  'Preserved Jawbone',
  "Hinekora's Lock"
] as const

export function CraftPlannerPanel({
  lang,
  startState,
  targets,
  pools,
  legal,
  autoSolve = false,
  initialBaseCostEx,
  initialSellPriceEx,
  initialSalvageValueEx,
  onDowngradeTarget,
  onLaunchHud
}: {
  lang: DisplayLang
  startState: CraftItemState
  targets: TargetAffixSpec[]
  pools: CraftRoutePools | null
  legal: boolean
  autoSolve?: boolean
  initialBaseCostEx?: number
  initialSellPriceEx?: number
  initialSalvageValueEx?: number
  onDowngradeTarget?: (targetId: string, nextTier: number) => void
  onLaunchHud?: (opts: {
    defaultNextAction: string
    defaultNextMeta: string
    baseCostEx: number
    sellPriceEx: number
    salvageValueEx: number
    divinePrice: number
  }) => void
}): JSX.Element {
  const globalLeague = useAppStore((s) => s.league)
  const [liveEntries, setLiveEntries] = useState<PriceEntry[]>([])
  const [divinePrice, setDivinePrice] = useState<number>(250)
  const [baseCostEx, setBaseCostEx] = useState<number>(initialBaseCostEx ?? 5)
  const [sellPriceEx, setSellPriceEx] = useState<number>(initialSellPriceEx ?? 0)
  const [salvageValueEx, setSalvageValueEx] = useState<number>(initialSalvageValueEx ?? 0)
  const [overrides, setOverrides] = useState<Record<string, number>>({})
  const [showOverrides, setShowOverrides] = useState(false)
  const [enabledPacks, setEnabledPacks] = useState<CraftPluginPackId[]>(() => [...DEFAULT_ENABLED_PACKS])
  const [subTab, setSubTab] = useState<'plan' | 'sandbox'>('plan')
  const [solving, setSolving] = useState(false)
  const [bundle, setBundle] = useState<CraftPlanBundle | null>(null)
  const [activeStratIdx, setActiveStratIdx] = useState(0)
  const [sandbox, setSandbox] = useState<SandboxSession>(() => createSandboxSession(startState, targets))

  // 拉取本地已缓存的 poe2scout 当前联盟通货价（复用 PricesView 缓存，无额外配置）
  useEffect(() => {
    let alive = true
    const api = window.pot?.prices
    if (!api?.meta || !api?.list) return
    api
      .meta()
      .then(async (meta) => {
        if (!alive || !meta?.leagues?.length) return
        const lg = meta.leagues.find((l) => l.value === globalLeague) ?? meta.leagues.find((l) => l.isCurrent) ?? meta.leagues[0]
        if (!lg) return
        if (lg.divinePrice > 0) setDivinePrice(lg.divinePrice)
        const cats = (meta.currency ?? []).map((c) => c.apiId)
        if (!cats.length) return
        const snaps = await Promise.allSettled(cats.map((c) => api.list(lg.value, 'currency', c)))
        if (!alive) return
        const merged = snaps.flatMap((r) => (r.status === 'fulfilled' ? r.value.entries : []))
        if (merged.length) setLiveEntries(merged)
      })
      .catch(() => {
        /* 无行情缓存时自动回退离线参考价 */
      })
    return () => {
      alive = false
    }
  }, [globalLeague])

  // 目标或底材变更时重置沙盒与旧方案
  const inputKey = useMemo(
    () =>
      `${startState.baseCode}|${startState.itemLevel}|${startState.rarity}|${startState.prefix.map((a) => `${a.statId}${a.fractured ? 'F' : ''}`).join(',')}|${startState.suffix.map((a) => `${a.statId}${a.fractured ? 'F' : ''}`).join(',')}|${targets.map((x) => `${x.targetId}:${x.tier.tier}`).join(',')}`,
    [startState, targets]
  )

  useEffect(() => {
    setSandbox(createSandboxSession(startState, targets))
    setBundle(null)
    setActiveStratIdx(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey])

  useEffect(() => {
    if (typeof initialBaseCostEx === 'number' && Number.isFinite(initialBaseCostEx)) setBaseCostEx(initialBaseCostEx)
  }, [initialBaseCostEx])
  useEffect(() => {
    if (typeof initialSellPriceEx === 'number' && Number.isFinite(initialSellPriceEx)) setSellPriceEx(initialSellPriceEx)
  }, [initialSellPriceEx])
  useEffect(() => {
    if (typeof initialSalvageValueEx === 'number' && Number.isFinite(initialSalvageValueEx)) setSalvageValueEx(initialSalvageValueEx)
  }, [initialSalvageValueEx])

  const priceTable = useMemo(
    () => buildCraftPriceTable({ entries: liveEntries, divinePrice, baseCostEx, salvageValueEx, overrides }),
    [liveEntries, divinePrice, baseCostEx, salvageValueEx, overrides]
  )

  const togglePack = (id: CraftPluginPackId): void => {
    const pack = CRAFT_PLUGIN_PACKS.find((p) => p.id === id)
    if (!pack || pack.locked) return
    setEnabledPacks((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const canSolve = !!pools && targets.length > 0 && legal

  useEffect(() => {
    if (!autoSolve || !canSolve || !pools || bundle) return
    const res = planCraftingStrategies({
      startState,
      targets,
      pools,
      priceTable,
      enabledPacks,
      homogenisingOk: enabledPacks.includes('omens')
    })
    setBundle(res)
    setActiveStratIdx(0)
  }, [autoSolve, canSolve, pools, bundle, startState, targets, priceTable, enabledPacks])

  const runSolve = (): void => {
    if (!canSolve || !pools) return
    setSolving(true)
    // 让出一帧确保按钮进入 solving 态，不阻塞点击反馈
    setTimeout(() => {
      try {
        const res = planCraftingStrategies({
          startState,
          targets,
          pools,
          priceTable,
          enabledPacks,
          homogenisingOk: enabledPacks.includes('omens')
        })
        setBundle(res)
        setActiveStratIdx(0)
      } finally {
        setSolving(false)
      }
    }, 0)
  }

  const activeStrat = bundle?.strategies[activeStratIdx] ?? bundle?.strategies[0]
  const packSet = useMemo(() => new Set<CraftPluginPackId>(enabledPacks), [enabledPacks])

  const downgrades = useMemo(() => {
    if (!pools || !activeStrat?.reachable || !onDowngradeTarget) return []
    return suggestCostDowngrades({
      startState,
      targets,
      pools,
      priceTable,
      current: activeStrat,
      enabledPacks,
      maxSuggestions: 1
    })
  }, [pools, activeStrat, onDowngradeTarget, startState, targets, priceTable, enabledPacks])

  const sandboxRec = useMemo(
    () => (pools ? recommendNextAction(sandbox.item, targets, pools, activeStrat) : undefined),
    [sandbox.item, targets, pools, activeStrat]
  )

  // 沙盒当前状态下供玩家手动尝试的代表性通货（按 kind 去重取 1 个最常用变体）
  const manualActions = useMemo(() => {
    if (subTab !== 'sandbox' || !pools || sandbox.completed) return []
    const abs = toAbstract(sandbox.item, targets)
    const all = enumeratePluginActions(abs, targets, pools, {
      enabledPacks: packSet,
      baseCode: sandbox.item.baseCode,
      itemLevel: sandbox.item.itemLevel,
      homogenisingOk: packSet.has('omens'),
      allowLock: false
    })
    const seen = new Set<string>()
    const out = []
    for (const a of all) {
      const k = `${a.kind}|${a.gen ?? ''}|${a.targetId ?? ''}|${a.minFloor ?? 0}`
      if (seen.has(k)) continue
      seen.add(k)
      out.push(a)
      if (out.length >= 8) break
    }
    return out
  }, [subTab, pools, sandbox.item, sandbox.completed, targets, packSet])

  const fmt = (ex: number): string => (Number.isFinite(ex) ? formatPrice(ex, priceTable.divinePrice) : '—')

  return (
    <div className="regex-panel cs2-planner" data-testid="craft-planner-panel">
      <div className="cs2-planner-head">
        <h4>{t('craftsim.planner.title', lang)}</h4>
        <span className={`cs2-price-pill${priceTable.source === 'live' ? ' live' : ''}`}>
          {priceTable.source === 'live' ? t('craftsim.planner.priceLive', lang) : t('craftsim.planner.priceFallback', lang)}
        </span>
      </div>

      {/* 赛季通货插件条（可自由插拔） */}
      <div className="cs2-plugin-bar">
        <div className="cs2-subhead">
          <span>{t('craftsim.planner.plugins', lang)}</span>
        </div>
        <div className="cs2-plugin-chips" role="group" aria-label={t('craftsim.planner.plugins', lang)}>
          {CRAFT_PLUGIN_PACKS.map((p) => {
            const on = enabledPacks.includes(p.id)
            return (
              <button
                key={p.id}
                type="button"
                className={`chip cs2-plugin-chip${on ? ' active' : ''}${p.locked ? ' locked' : ''}`}
                aria-pressed={on}
                disabled={p.locked}
                title={p.desc[lang]}
                data-plugin={p.id}
                onClick={() => togglePack(p.id)}
              >
                {p.label[lang]}
              </button>
            )
          })}
        </div>
      </div>

      {/* 底材价 + 卖价/止损残值 + 单价覆写 + 计算触发 */}
      <div className="cs2-cost-controls">
        <label className="cs2-base-cost-label">
          <span>{t('craftsim.planner.baseCost', lang)}</span>
          <input
            className="input cs2-base-cost-input"
            type="number"
            min={0}
            step={1}
            value={baseCostEx}
            onChange={(e) => setBaseCostEx(Math.max(0, Number(e.target.value) || 0))}
          />
        </label>
        <label className="cs2-base-cost-label">
          <span>{t('workshop.sellShort', lang)}</span>
          <input
            className="input cs2-base-cost-input"
            type="number"
            min={0}
            step={10}
            value={sellPriceEx}
            onChange={(e) => setSellPriceEx(Math.max(0, Number(e.target.value) || 0))}
          />
        </label>
        <label className="cs2-base-cost-label">
          <span>{t('workshop.salvageShort', lang)}</span>
          <input
            className="input cs2-base-cost-input"
            type="number"
            min={0}
            step={5}
            value={salvageValueEx}
            onChange={(e) => setSalvageValueEx(Math.max(0, Number(e.target.value) || 0))}
          />
        </label>
        <button
          type="button"
          className="btn small ghost"
          aria-expanded={showOverrides}
          onClick={() => setShowOverrides((v) => !v)}
        >
          {t('craftsim.planner.priceOverride', lang)}
        </button>
        <button
          type="button"
          className="btn small primary"
          disabled={!canSolve || solving}
          data-action="solve-craft"
          onClick={runSolve}
        >
          {solving ? t('craftsim.planner.solving', lang) : t('craftsim.planner.solveBtn', lang)}
        </button>
      </div>

      {showOverrides && (
        <div className="cs2-override-grid">
          {OVERRIDE_KEYS.map((k) => (
            <label key={k} className="cs2-override-row">
              <span title={k}>{currencyName(k, lang)}</span>
              <input
                className="input"
                type="number"
                min={0}
                step={0.5}
                value={overrides[k] ?? currencyPriceEx(k, priceTable)}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  if (Number.isFinite(v) && v >= 0) setOverrides((prev) => ({ ...prev, [k]: v }))
                }}
              />
            </label>
          ))}
        </div>
      )}

      {/* 子视图切换：推荐方案 / 交互沙盒 */}
      <div className="cs2-mode-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          className={`chip${subTab === 'plan' ? ' active' : ''}`}
          aria-selected={subTab === 'plan'}
          onClick={() => setSubTab('plan')}
        >
          {t('craftsim.planner.tabPlan', lang)}
        </button>
        <button
          type="button"
          role="tab"
          className={`chip${subTab === 'sandbox' ? ' active' : ''}`}
          aria-selected={subTab === 'sandbox'}
          onClick={() => setSubTab('sandbox')}
        >
          {t('craftsim.planner.tabSandbox', lang)}
        </button>
      </div>

      {!canSolve ? (
        <div className="regex-empty">{t('craftsim.planner.needTargets', lang)}</div>
      ) : subTab === 'plan' ? (
        !bundle ? (
          <div className="regex-empty">{t('craftsim.planner.needTargets', lang)}</div>
        ) : !activeStrat || !activeStrat.reachable ? (
          <div className="regex-empty">{t('craftsim.planner.unreachable', lang)}</div>
        ) : (
          <>
            {/* 最多 3 套差异化推荐方案对比卡 */}
            <div className="cs2-strat-grid">
              {bundle.strategies.map((st, idx) => (
                <button
                  key={st.mode}
                  type="button"
                  className={`cs2-strat-card${idx === activeStratIdx ? ' active' : ''}`}
                  data-strategy={st.mode}
                  onClick={() => setActiveStratIdx(idx)}
                >
                  <div className="cs2-strat-title">
                    <span>{t(`craftsim.planner.mode.${st.mode}`, lang)}</span>
                    <span className={`cs2-vol-tag ${st.volatility}`}>{t(`craftsim.planner.vol.${st.volatility}`, lang)}</span>
                  </div>
                  <div className="cs2-strat-cost">{fmt(st.expectedCostEx)}</div>
                  <div className="cs2-strat-sub">P90: {fmt(st.p90CostEx)}</div>
                </button>
              ))}
            </div>

            {/* 成本降维防爆建议（单行醒目提示） */}
            {downgrades.length > 0 && onDowngradeTarget && (
              <div className="cw-downgrade-bar" data-testid="downgrade-bar">
                <span>
                  {t('workshop.downgradeHint', lang, {
                    label: downgrades[0].label,
                    from: downgrades[0].fromTier,
                    to: downgrades[0].toTier,
                    cost: downgrades[0].costDropPct,
                    p90: Math.max(0, downgrades[0].p90DropPct)
                  })}
                </span>
                <button
                  type="button"
                  className="btn sm primary"
                  onClick={() => onDowngradeTarget(downgrades[0].targetId, downgrades[0].toTier)}
                >
                  {t('workshop.applyDowngrade', lang)}
                </button>
              </div>
            )}

            {/* 核心成本与稳定性指标 */}
            <div className="cs2-kpi-strip">
              <div className="cs2-kpi-box">
                <span>{t('craftsim.planner.kpiExpected', lang)}</span>
                <b>{fmt(activeStrat.expectedCostEx)}</b>
              </div>
              <div className="cs2-kpi-box">
                <span>{t('craftsim.planner.kpiP50', lang)}</span>
                <b>{fmt(activeStrat.p50CostEx)}</b>
              </div>
              <div className="cs2-kpi-box">
                <span>{t('craftsim.planner.kpiP90', lang)}</span>
                <b>{fmt(activeStrat.p90CostEx)}</b>
              </div>
              {sellPriceEx > 0 ? (
                <div className="cs2-kpi-box">
                  <span>{t('workshop.col.profit', lang)}</span>
                  <b className={sellPriceEx - activeStrat.expectedCostEx >= 0 ? 'cw-pos' : 'cw-neg'}>
                    {sellPriceEx - activeStrat.expectedCostEx >= 0 ? '+' : ''}
                    {fmt(sellPriceEx - activeStrat.expectedCostEx)}
                  </b>
                </div>
              ) : (
                <div className="cs2-kpi-box">
                  <span>{t('craftsim.planner.kpiSteps', lang)}</span>
                  <b>{activeStrat.expectedSteps.toFixed(1)}</b>
                </div>
              )}
              <div className="cs2-kpi-box">
                <span>{t('craftsim.planner.kpiRestarts', lang)}</span>
                <b>{activeStrat.expectedRestarts.toFixed(1)}</b>
              </div>
            </div>

            {onLaunchHud && (
              <button
                type="button"
                className="btn primary cw-launch-hud-btn"
                onClick={() => {
                  const s0 = activeStrat.steps[0]
                  onLaunchHud({
                    defaultNextAction: s0?.actionLabel ?? '',
                    defaultNextMeta: s0 ? `${Math.round(s0.progressProb * 100)}% · ${Math.round(s0.stepCostEx)} ex` : '',
                    baseCostEx,
                    sellPriceEx,
                    salvageValueEx,
                    divinePrice
                  })
                }}
              >
                {t('workshop.launchHud', lang)}
              </button>
            )}

            {/* 主干操作步骤 */}
            <div className="cs2-subhead">
              <span>{t('craftsim.planner.stepsTitle', lang)}</span>
              <span>
                {t('craftsim.planner.metaStats', lang, {
                  states: activeStrat.stats.statesExpanded,
                  ms: activeStrat.stats.solveMs
                })}
              </span>
            </div>
            <div className="cs2-steps-list">
              {activeStrat.steps.map((st) => (
                <div key={st.stepIndex} className={`cs2-step-card${st.isRestart ? ' restart' : ''}`}>
                  <div className="cs2-step-top">
                    <span>
                      <b className="cs2-step-num">#{st.stepIndex}</b>
                      <strong>{st.actionLabel}</strong>
                    </span>
                    <span className="cs2-step-price">
                      {fmt(st.stepCostEx)}
                      {st.progressProb > 0 ? ` · ${(st.progressProb * 100).toFixed(1)}%` : ''}
                    </span>
                  </div>
                  <div className="cs2-step-state">{st.stateSummary}</div>
                  {st.costItems.length > 0 && (
                    <div className="cs2-step-curs">
                      {st.costItems.map((ci) => (
                        <span key={ci.currency}>
                          {ci.count > 1.05 ? `${ci.count.toFixed(1)}× ` : ''}
                          <CurrencyChip en={ci.currency} lang={lang} />
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="cs2-step-note">{st.onMissNote}</div>
                </div>
              ))}
            </div>

            {/* 期望通货消耗核算明细 */}
            {activeStrat.currencyBreakdown.length > 0 && (
              <>
                <div className="cs2-subhead">
                  <span>{t('craftsim.planner.breakdownTitle', lang)}</span>
                </div>
                <table className="cs2-breakdown-table">
                  <thead>
                    <tr>
                      <th>{t('craftsim.planner.thCurrency', lang)}</th>
                      <th className="num">{t('craftsim.planner.thCount', lang)}</th>
                      <th className="num">{t('craftsim.planner.thCost', lang)}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeStrat.currencyBreakdown.slice(0, 10).map((row) => (
                      <tr key={row.currency}>
                        <td>
                          <CurrencyChip en={row.currency} lang={lang} />
                        </td>
                        <td className="num">{row.expectedCount < 10 ? row.expectedCount.toFixed(2) : Math.round(row.expectedCount)}</td>
                        <td className="num">{fmt(row.expectedCostEx)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </>
        )
      ) : (
        /* 交互做装沙盒视图 */
        <>
          <div className={`cs2-sb-item${sandbox.completed ? ' done' : ''}`}>
            <div className="cs2-sb-header">
              <span className={`cs2-sb-rarity ${sandbox.item.rarity}`}>
                {sandbox.item.baseCode} ({sandbox.item.rarity.toUpperCase()} · ilvl {sandbox.item.itemLevel})
              </span>
              <span className="cs2-sb-spent">
                {t('craftsim.planner.sandboxSpent', lang)}: {fmt(sandbox.spentEx)}
              </span>
            </div>
            {sandbox.completed && <div className="cs2-sb-aff hit">✓ {t('craftsim.planner.sandboxDone', lang)}</div>}
            {sandbox.item.prefix.length === 0 && sandbox.item.suffix.length === 0 && sandbox.item.sockets.length === 0 ? (
              <div className="cs2-step-state">{t('craftsim.planner.sandboxEmpty', lang)}</div>
            ) : (
              [...sandbox.item.prefix, ...sandbox.item.suffix, ...sandbox.item.sockets].map((a) => {
                const isHit = targets.some((tg) => targetSatisfiedBy(a, tg))
                return (
                  <div
                    key={a.instanceId}
                    className={`cs2-sb-aff${isHit ? ' hit' : ''}${a.fractured ? ' fractured' : ''}`}
                  >
                    <span>{a.gen === 'prefix' ? 'P' : 'S'}</span>
                    <span>
                      {a.label} (T{a.tier})
                      {a.fractured ? ' [分裂]' : ''}
                      {a.crafted ? ' [工艺]' : ''}
                      {a.source === 'desecrated' ? ' [亵渎]' : ''}
                      {isHit ? ' ✓' : ''}
                    </span>
                  </div>
                )
              })
            )}
          </div>

          {!sandbox.completed && sandboxRec !== undefined && (
            <div className="cs2-sb-rec">
              <div>
                <div className="cs2-step-state">{t('craftsim.planner.sandboxRec', lang)}</div>
                <strong>{sandboxRec ? sandboxRec.label : t('craftsim.planner.sandboxRestart', lang)}</strong>
              </div>
              <button
                type="button"
                className="btn small primary"
                onClick={() => {
                  if (!pools) return
                  setSandbox((prev) =>
                    sandboxRec
                      ? applySandboxAction(prev, sandboxRec, targets, pools, priceTable)
                      : restartSandboxBase(prev, targets, priceTable)
                  )
                }}
              >
                {sandboxRec ? t('craftsim.planner.sandboxExec', lang) : t('craftsim.planner.sandboxRestart', lang)}
              </button>
            </div>
          )}

          {!sandbox.completed && manualActions.length > 0 && (
            <div>
              <div className="cs2-subhead">
                <span>{t('craftsim.planner.sandboxManual', lang)}</span>
              </div>
              <div className="cs2-sb-manual">
                {manualActions.map((a, i) => (
                  <button
                    key={`${a.kind}-${i}`}
                    type="button"
                    className="chip"
                    onClick={() => pools && setSandbox((prev) => applySandboxAction(prev, a, targets, pools, priceTable))}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="cs2-cost-controls">
            <button
              type="button"
              className="btn small ghost"
              disabled={sandbox.history.length === 0}
              onClick={() => setSandbox((prev) => undoSandboxStep(prev, targets))}
            >
              {t('craftsim.planner.sandboxUndo', lang)}
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setSandbox((prev) => restartSandboxBase(prev, targets, priceTable))}
            >
              {t('craftsim.planner.sandboxRestart', lang)}
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setSandbox(createSandboxSession(startState, targets))}
            >
              {t('craftsim.planner.sandboxReset', lang)}
            </button>
          </div>

          {sandbox.history.length > 0 && (
            <div>
              <div className="cs2-subhead">
                <span>{t('craftsim.planner.sandboxLog', lang)} ({sandbox.history.length})</span>
              </div>
              <div className="cs2-sb-log">
                {[...sandbox.history].reverse().slice(0, 15).map((h) => (
                  <div key={h.step} className="cs2-sb-log-row">
                    <span>
                      #{h.step} {h.actionLabel} · {h.note}
                    </span>
                    <span>{fmt(h.costEx)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
