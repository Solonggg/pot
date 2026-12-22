/**
 * 做装工坊 · Tab 1「盈利推荐」（高对比、极简零冗余注释）：
 *   - 单行筛选（阶段分段 + 本金过滤 + 排序）
 *   - 左 5 列选品表（装备·热度 / 起手 / 成本·P90 / 市集价 / 大号净利·ROI）
 *   - 右决策卡（大号净利结论 + 盈亏条 + 三起点一键对比与收购红线 + 双向查价 + 词缀 + 两个主动作）
 *
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import type { DisplayLang } from '../../modifier/match'
import { buildsCatalog } from '../../modifier/builds'
import { classLabel, craftClassByCode } from '../../modifier/craft'
import type { PriceEntry } from '@shared/prices'
import {
  baseCostsExFromDiv,
  buildCraftPriceTable,
  buildTrade2WebUrl,
  buildWorkshopRecipesWithDemand,
  computeWorkshopScore,
  evaluateThreeStarts,
  inferTradeStatMin,
  sortWorkshopItems,
  type EvaluatedWorkshopItem,
  type StartKind,
  type WorkshopSortBy,
  type WorkshopStage
} from '@shared/craft-solver'
import type { CraftHudSession, WorkshopPriceOverride } from '@shared/workshop'
import { buildCraftClassPools, buildHudSessionFromTargets, resolveWorkshopRecipeTargets } from '../../lib/craft-pools'
import { useAppStore } from '../../store'
import { t } from '../../i18n'

const BANKROLL_OPTIONS = [20, 120, 500, 99999] as const
/** 盈利雷达状态图预算：900 避免低预算（原 240）严重截断把可达态误算为重开底材，显著消除成本虚高 */
const RADAR_MAX_STATES = 900
const IS_JSDOM = typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('jsdom')

/** 模块级求解缓存：切换页签、改卖价、改本金、切换起手与排序零重复求解 */
const radarSolveCache = new Map<
  string,
  {
    targets: ReturnType<typeof resolveWorkshopRecipeTargets>['targets']
    starts: Record<StartKind, ReturnType<typeof evaluateThreeStarts>['starts'][StartKind]>
    defaultBestStart: StartKind
  }
>()

export interface CustomizeRecipePayload {
  baseCode: string
  category: string | null
  itemLevel: number
  targetKeys: string[]
  rowTier: Record<string, number>
  existingKey: string | null
  fracturedKey: string | null
  baseCostEx: number
  sellPriceEx: number
  salvageValueEx: number
}

function fmtDiv(ex: number, dp: number): string {
  if (!Number.isFinite(ex)) return '—'
  const d = ex / Math.max(1, dp)
  if (Math.abs(d) >= 100) return `${Math.round(d)} D`
  if (Math.abs(d) >= 10) return `${Math.round(d * 10) / 10} D`
  if (Math.abs(d) >= 0.2) return `${Math.round(d * 10) / 10} D`
  return `${Math.round(ex)} ex`
}

export function CraftProfitRadarTab({
  lang,
  liveEntries,
  divinePrice,
  pricesReady = true,
  priceMemory,
  onSavePriceOverride,
  onCustomize,
  onLaunchHud
}: {
  lang: DisplayLang
  liveEntries: readonly PriceEntry[]
  divinePrice: number
  pricesReady?: boolean
  priceMemory: Record<string, WorkshopPriceOverride>
  onSavePriceOverride: (recipeId: string, patch: Partial<WorkshopPriceOverride>) => void
  onCustomize: (payload: CustomizeRecipePayload) => void
  onLaunchHud: (session: CraftHudSession) => void
}): JSX.Element {
  const league = useAppStore((s) => s.league)
  const [stage, setStage] = useState<'all' | WorkshopStage>('all')
  const [bankrollDiv, setBankrollDiv] = useState<number>(120)
  const [sortBy, setSortBy] = useState<WorkshopSortBy>('score')
  const [selectedId, setSelectedId] = useState<string>('')
  const [startPickById, setStartPickById] = useState<Record<string, StartKind>>({})
  const [fetchingKey, setFetchingKey] = useState<string | null>(null)
  const [tradeFeedback, setTradeFeedback] = useState<{ ok: boolean; text: string } | null>(null)
  const [solveTick, setSolveTick] = useState(0)

  const dp = divinePrice > 0 ? divinePrice : 250
  const bankrollEx = bankrollDiv * dp

  const recipesWithDemand = useMemo(() => buildWorkshopRecipesWithDemand(buildsCatalog, lang), [lang])

  const basePriceTable = useMemo(
    () => buildCraftPriceTable({ entries: liveEntries, divinePrice: dp }),
    [liveEntries, dp]
  )

  const priceSig = `${basePriceTable.source}:${Math.round(dp)}:${liveEntries.length}`

  const recipeInputs = useMemo(() => {
    return recipesWithDemand.map((recipe) => {
      const mem = priceMemory[recipe.id]
      const sellDiv = mem?.sellDiv ?? recipe.defaultSellDiv
      const salvageDiv = mem?.salvageDiv ?? recipe.defaultSalvageDiv
      const baseExMap = baseCostsExFromDiv(recipe.defaultBaseDiv, dp, {
        ...(mem?.baseDiv?.white != null ? { white: mem.baseDiv.white * dp } : {}),
        ...(mem?.baseDiv?.blue != null ? { blue: mem.baseDiv.blue * dp } : {}),
        ...(mem?.baseDiv?.fracture != null ? { fracture: mem.baseDiv.fracture * dp } : {})
      })
      const sellPriceEx = sellDiv * dp
      const salvageValueEx = salvageDiv * dp
      const cacheKey = `${recipe.id}|${lang}|${priceSig}|${baseExMap.white}|${baseExMap.blue}|${baseExMap.fracture}|${salvageValueEx}|${RADAR_MAX_STATES}`
      return { recipe, baseExMap, sellPriceEx, salvageValueEx, cacheKey }
    })
  }, [recipesWithDemand, priceMemory, dp, lang, priceSig])

  // 真实 Electron 渲染层分帧异步求解：先等双帧完成首屏绘制再起算，每条间让出 20ms 保持点击与滚动零卡顿；
  // 优先算当前筛选阶段与轻配方（early → late → mirror），首屏很快出结果；jsdom 单测同步落盘以保证确定性断言。
  useEffect(() => {
    if (IS_JSDOM || !pricesReady) return
    const stageRank = (s: WorkshopStage): number => (s === 'early' ? 0 : s === 'late' ? 1 : 2)
    const ordered = [...recipeInputs]
      .filter((x) => !radarSolveCache.has(x.cacheKey))
      .sort((a, b) => {
        const aMatch = stage === 'all' || a.recipe.stage === stage ? 0 : 1
        const bMatch = stage === 'all' || b.recipe.stage === stage ? 0 : 1
        return aMatch - bMatch || stageRank(a.recipe.stage) - stageRank(b.recipe.stage)
      })
    if (!ordered.length) return

    let alive = true
    let raf1 = 0
    let raf2 = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    let idx = 0

    const step = (): void => {
      if (!alive || idx >= ordered.length) return
      const item = ordered[idx++]
      if (!radarSolveCache.has(item.cacheKey)) {
        const built = buildCraftClassPools(item.recipe.baseCode, item.recipe.armourCat)
        if (built) {
          const { targets, anchor } = resolveWorkshopRecipeTargets(item.recipe, built.cls, lang)
          if (targets.length) {
            const solved = evaluateThreeStarts({
              baseCode: item.recipe.baseCode,
              itemLevel: item.recipe.itemLevel,
              targets,
              pools: built.pools,
              basePriceTable,
              baseCostsEx: item.baseExMap,
              sellPriceEx: item.sellPriceEx,
              salvageValueEx: item.salvageValueEx,
              anchorTarget: anchor,
              maxStates: RADAR_MAX_STATES
            })
            radarSolveCache.set(item.cacheKey, {
              targets,
              starts: solved.starts,
              defaultBestStart: solved.bestStart
            })
          }
        }
        if (alive) setSolveTick((n) => n + 1)
      }
      if (alive && idx < ordered.length) {
        timer = setTimeout(step, 20)
      }
    }

    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (alive) timer = setTimeout(step, 16)
      })
    })
    return () => {
      alive = false
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
      if (timer) clearTimeout(timer)
    }
  }, [recipeInputs, pricesReady, stage, lang, basePriceTable])

  const pendingCount = useMemo(() => {
    if (IS_JSDOM) return 0
    if (!pricesReady) return recipeInputs.length
    return recipeInputs.filter((x) => !radarSolveCache.has(x.cacheKey)).length
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipeInputs, pricesReady, solveTick])

  const evaluatedAll = useMemo<EvaluatedWorkshopItem[]>(() => {
    const out: EvaluatedWorkshopItem[] = []
    for (const { recipe, baseExMap, sellPriceEx, salvageValueEx, cacheKey } of recipeInputs) {
      let cached = radarSolveCache.get(cacheKey)
      if (!cached) {
        if (!IS_JSDOM) continue
        const built = buildCraftClassPools(recipe.baseCode, recipe.armourCat)
        if (!built) continue
        const { targets, anchor } = resolveWorkshopRecipeTargets(recipe, built.cls, lang)
        if (!targets.length) continue
        const solved = evaluateThreeStarts({
          baseCode: recipe.baseCode,
          itemLevel: recipe.itemLevel,
          targets,
          pools: built.pools,
          basePriceTable,
          baseCostsEx: baseExMap,
          sellPriceEx,
          salvageValueEx,
          anchorTarget: anchor,
          maxStates: 320
        })
        cached = { targets, starts: solved.starts, defaultBestStart: solved.bestStart }
        radarSolveCache.set(cacheKey, cached)
      }

      // 仅按当前卖价零耗时重算净利 / ROI / P90 安全线，避免改卖价或切本金触发重算
      const reprice = (st: (typeof cached.starts)[StartKind]) => {
        const profitEx = Number.isFinite(st.expectedCostEx) ? sellPriceEx - st.expectedCostEx : -Infinity
        const roiPct = Number.isFinite(st.expectedCostEx) && st.expectedCostEx > 0 ? (profitEx / st.expectedCostEx) * 100 : -100
        const p90NetEx = Number.isFinite(st.p90CostEx) ? sellPriceEx - st.p90CostEx : -Infinity
        return {
          ...st,
          profitEx,
          roiPct,
          p90NetEx,
          p90Safe: Number.isFinite(st.p90CostEx) && st.p90CostEx <= sellPriceEx
        }
      }
      const starts = {
        white: reprice(cached.starts.white),
        blue: reprice(cached.starts.blue),
        fracture: reprice(cached.starts.fracture)
      }
      const chosenKind = startPickById[recipe.id] ?? cached.defaultBestStart
      const chosen = starts[chosenKind]
      const { score, overBankroll } = computeWorkshopScore(chosen, recipe.demandPct, bankrollEx)
      out.push({
        recipe,
        targets: cached.targets,
        starts,
        bestStart: chosenKind,
        sellPriceEx,
        salvageValueEx,
        overBankroll,
        score
      })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipeInputs, lang, basePriceTable, startPickById, bankrollEx, solveTick])

  const visibleItems = useMemo(() => {
    const filtered = evaluatedAll.filter((x) => stage === 'all' || x.recipe.stage === stage)
    return sortWorkshopItems(filtered, sortBy)
  }, [evaluatedAll, stage, sortBy])

  useEffect(() => {
    if (!visibleItems.length) return
    if (!visibleItems.some((x) => x.recipe.id === selectedId)) {
      setSelectedId(visibleItems[0].recipe.id)
    }
  }, [visibleItems, selectedId])

  const active = visibleItems.find((x) => x.recipe.id === selectedId) ?? visibleItems[0] ?? null

  const recipeTitle = (item: EvaluatedWorkshopItem): string =>
    lang === 'en' ? item.recipe.nameEn : lang === 'tw' ? item.recipe.nameTw : item.recipe.nameCn

  const buildTradeReq = (item: EvaluatedWorkshopItem, kind: 'base' | 'finished') => {
    const startKind = item.bestStart
    const st = item.starts[startKind]
    const built = buildCraftClassPools(item.recipe.baseCode, item.recipe.armourCat)
    const minForTarget = (tg: (typeof item.targets)[number], relaxRatio: number): number | undefined => {
      if (!built) return undefined
      const side = tg.gen === 'prefix' ? built.cls.prefix : built.cls.suffix
      const tTier = tg.tier.tier ?? 1
      const hit =
        side.find((m) => m.statId === tg.statId && m.tier === tTier) ??
        side.find((m) => m.family === tg.family && m.tier === tTier) ??
        side.find((m) => m.family === tg.family && m.tier <= tTier)
      return inferTradeStatMin(hit?.textEn, relaxRatio)
    }
    const stats =
      kind === 'base'
        ? startKind === 'white'
          ? []
          : st.anchorTargetId
            ? item.targets
                .filter((tg) => tg.targetId === st.anchorTargetId)
                .map((tg) => ({
                  statId: tg.statId,
                  min: minForTarget(tg, 1),
                  fractured: startKind === 'fracture'
                }))
            : []
        : item.targets.slice(0, 4).map((tg) => ({
            statId: tg.statId,
            min: minForTarget(tg, 0.9)
          }))
    return {
      league,
      baseCode: item.recipe.baseCode,
      armourCat: item.recipe.armourCat,
      itemLevel: item.recipe.itemLevel,
      kind,
      startKind,
      stats
    }
  }

  const handleOpenTrade = (item: EvaluatedWorkshopItem, kind: 'base' | 'finished'): void => {
    const url = buildTrade2WebUrl(buildTradeReq(item, kind))
    void window.pot?.workshop?.openTradeUrl(url)
  }

  const handleFetchTrade = async (item: EvaluatedWorkshopItem, kind: 'base' | 'finished'): Promise<void> => {
    if (!window.pot?.workshop?.fetchTradePrice) return
    const key = `${item.recipe.id}:${kind}`
    setFetchingKey(key)
    setTradeFeedback(null)
    try {
      const res = await window.pot.workshop.fetchTradePrice(buildTradeReq(item, kind), dp)
      if (res.ok && res.medianDiv != null) {
        if (kind === 'base') {
          onSavePriceOverride(item.recipe.id, {
            baseDiv: { ...(priceMemory[item.recipe.id]?.baseDiv ?? {}), [item.bestStart]: res.medianDiv }
          })
        } else {
          onSavePriceOverride(item.recipe.id, { sellDiv: res.medianDiv })
        }
        setTradeFeedback({ ok: true, text: `${res.medianDiv} D (${res.sampleCount ?? 0})` })
      } else {
        setTradeFeedback({ ok: false, text: res.error ?? '查价失败' })
      }
    } finally {
      setFetchingKey(null)
    }
  }

  const handleCustomize = (item: EvaluatedWorkshopItem): void => {
    const built = buildCraftClassPools(item.recipe.baseCode, item.recipe.armourCat)
    if (!built) return
    const { targetKeys, rowTier, anchor } = resolveWorkshopRecipeTargets(item.recipe, built.cls, lang)
    const sk = item.bestStart
    const st = item.starts[sk]
    onCustomize({
      baseCode: item.recipe.baseCode,
      category: item.recipe.armourCat,
      itemLevel: item.recipe.itemLevel,
      targetKeys,
      rowTier,
      existingKey: sk === 'white' ? null : (anchor?.targetId ?? null),
      fracturedKey: sk === 'fracture' ? (anchor?.targetId ?? null) : null,
      baseCostEx: st.baseCostEx,
      sellPriceEx: item.sellPriceEx,
      salvageValueEx: item.salvageValueEx
    })
  }

  const handleLaunchHud = (item: EvaluatedWorkshopItem): void => {
    const st = item.starts[item.bestStart]
    const firstStep = st.strategy.steps[0]
    const session = buildHudSessionFromTargets({
      recipeName: recipeTitle(item),
      baseCode: item.recipe.baseCode,
      armourCat: item.recipe.armourCat,
      itemLevel: item.recipe.itemLevel,
      divinePrice: dp,
      baseCostEx: st.baseCostEx,
      sellPriceEx: item.sellPriceEx,
      salvageValueEx: item.salvageValueEx,
      targets: item.targets,
      defaultNextAction: firstStep?.actionLabel ?? t('workshop.start.' + item.bestStart, lang),
      defaultNextMeta: firstStep
        ? `${Math.round(firstStep.progressProb * 100)}% · ${Math.round(firstStep.stepCostEx)} ex`
        : ''
    })
    onLaunchHud(session)
  }

  return (
    <div className="cw-radar" data-testid="workshop-radar-tab">
      {/* 单行筛选工具条 */}
      <div className="cw-toolbar">
        <div className="cw-seg" role="group">
          {(['all', 'early', 'late', 'mirror'] as const).map((st) => (
            <button
              key={st}
              type="button"
              className={`seg-btn${stage === st ? ' active' : ''}`}
              aria-pressed={stage === st}
              data-stage={st}
              onClick={() => setStage(st)}
            >
              {t(`workshop.stage.${st}`, lang)}
            </button>
          ))}
        </div>

        <label className="cw-field">
          <span>{t('workshop.bankroll', lang)}</span>
          <select
            className="select cw-select"
            value={bankrollDiv}
            onChange={(e) => setBankrollDiv(Number(e.target.value))}
          >
            {BANKROLL_OPTIONS.map((v) => (
              <option key={v} value={v}>
                {v >= 99999 ? t('workshop.bankroll.unlimited', lang) : `${v} D`}
              </option>
            ))}
          </select>
        </label>

        <select
          className="select cw-select"
          aria-label="sort"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as WorkshopSortBy)}
        >
          {(['score', 'profit', 'roi', 'demand'] as const).map((k) => (
            <option key={k} value={k}>
              {t(`workshop.sort.${k}`, lang)}
            </option>
          ))}
        </select>

        <span className={`cs2-price-pill${basePriceTable.source === 'live' ? ' live' : ''} cw-price-badge`}>
          {pendingCount > 0
            ? `${recipesWithDemand.length - pendingCount}/${recipesWithDemand.length}`
            : basePriceTable.source === 'live'
              ? t('craftsim.planner.priceLive', lang)
              : t('craftsim.planner.priceFallback', lang)}
        </span>
      </div>

      {/* 左 5 列选品表 + 右侧高对比决策卡 */}
      <div className="cw-radar-grid">
        <div className="regex-panel cw-table-panel">
          <table className="cw-table">
            <thead>
              <tr>
                <th>{t('workshop.col.item', lang)}</th>
                <th>{t('workshop.col.start', lang)}</th>
                <th className="num">{t('workshop.col.cost', lang)}</th>
                <th className="num">{t('workshop.col.sell', lang)}</th>
                <th className="num">{t('workshop.col.profit', lang)}</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((item) => {
                const st = item.starts[item.bestStart]
                const sel = active?.recipe.id === item.recipe.id
                return (
                  <tr
                    key={item.recipe.id}
                    className={`${sel ? 'selected' : ''}${item.overBankroll ? ' dimmed' : ''}`}
                    data-recipe={item.recipe.id}
                    onClick={() => {
                      setSelectedId(item.recipe.id)
                      setTradeFeedback(null)
                    }}
                  >
                    <td>
                      <div className="cw-item-title">{recipeTitle(item)}</div>
                      <div className="cw-item-sub">
                        <span className="cw-heat">
                          {t('workshop.heat', lang)} {item.recipe.demandPct}%
                        </span>
                        {item.recipe.coveringBuilds.length > 0 && (
                          <span className="cw-builds-inline">{item.recipe.coveringBuilds.slice(0, 3).join(' / ')}</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span className="cw-tag gold">{t(`workshop.start.${item.bestStart}`, lang)}</span>
                    </td>
                    <td className="num">
                      <div className="cw-val-main">{fmtDiv(st.expectedCostEx, dp)}</div>
                      <div className={`cw-val-sub${st.p90Safe ? '' : ' danger'}`}>P90 {fmtDiv(st.p90CostEx, dp)}</div>
                    </td>
                    <td className="num">
                      <div className="cw-val-main">{fmtDiv(item.sellPriceEx, dp)}</div>
                    </td>
                    <td className="num">
                      <div className={`cw-profit-big${st.profitEx >= 0 ? ' pos' : ' neg'}`}>
                        {st.profitEx >= 0 ? '+' : ''}
                        {fmtDiv(st.profitEx, dp)}
                      </div>
                      <span className={`cw-tag ${st.p90Safe ? 'ok' : 'bad'}`}>
                        {st.p90Safe ? `+${Math.round(st.roiPct)}% ${t('workshop.p90Safe', lang)}` : t('workshop.highVar', lang)}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {/* 右侧极简高对比决策卡 */}
        {active && (() => {
          const st = active.starts[active.bestStart]
          const baseCls = craftClassByCode.get(active.recipe.baseCode)
          const baseName = baseCls ? classLabel(baseCls, lang) : active.recipe.baseCode
          const maxBar = Math.max(st.p90CostEx, active.sellPriceEx, 1) * 1.08
          const expPct = Math.min(100, (st.expectedCostEx / maxBar) * 100)
          const p90Pct = Math.min(100, (st.p90CostEx / maxBar) * 100)
          const sellPct = Math.min(100, (active.sellPriceEx / maxBar) * 100)
          const rawBaseDiv = st.baseCostEx / dp
          const curBaseDiv = rawBaseDiv >= 1 ? Math.round(rawBaseDiv * 10) / 10 : Math.round(rawBaseDiv * 100) / 100
          const rawSellDiv = active.sellPriceEx / dp
          const curSellDiv = rawSellDiv >= 1 ? Math.round(rawSellDiv * 10) / 10 : Math.round(rawSellDiv * 100) / 100

          return (
            <div className="regex-panel cw-detail" data-testid="workshop-detail-card">
              {/* 顶部大号结论 */}
              <div className="cw-detail-head">
                <div className="cw-detail-title-wrap">
                  <div className="cw-detail-title">{recipeTitle(active)}</div>
                  <div className="cw-detail-base">
                    {baseName} · ilvl {active.recipe.itemLevel}
                  </div>
                </div>
                <div className="cw-detail-kpi">
                  <div className={`cw-kpi-giant${st.profitEx >= 0 ? ' pos' : ' neg'}`}>
                    {st.profitEx >= 0 ? '+' : ''}
                    {fmtDiv(st.profitEx, dp)}
                  </div>
                  <span className={`cw-tag ${st.p90Safe ? 'ok' : 'bad'}`}>
                    {st.p90Safe
                      ? `ROI +${Math.round(st.roiPct)}% · P90 +${fmtDiv(st.p90NetEx, dp)}`
                      : `P90 ${fmtDiv(st.p90NetEx, dp)}`}
                  </span>
                </div>
              </div>

              {/* 盈亏标尺 */}
              <div className="cw-meter-wrap">
                <div className="cw-meter">
                  <div className="cw-meter-p90" style={{ width: `${p90Pct}%` }} />
                  <div className="cw-meter-exp" style={{ width: `${expPct}%` }} />
                  <div className="cw-meter-sell" style={{ left: `${sellPct}%` }} />
                </div>
                <div className="cw-meter-nums">
                  <span>
                    {fmtDiv(st.expectedCostEx, dp)} · P90 {fmtDiv(st.p90CostEx, dp)}
                  </span>
                  <span className="pos">{fmtDiv(active.sellPriceEx, dp)}</span>
                </div>
              </div>

              {/* 三起点一键切换对比 */}
              <div className="cw-starts">
                {(['white', 'blue', 'fracture'] as const).map((kind) => {
                  const opt = active.starts[kind]
                  const isAct = active.bestStart === kind
                  return (
                    <button
                      key={kind}
                      type="button"
                      className={`cw-start-card${isAct ? ' active' : ''}`}
                      data-start={kind}
                      onClick={() => setStartPickById((m) => ({ ...m, [active.recipe.id]: kind }))}
                    >
                      <div className="cw-start-name">{t(`workshop.start.${kind}`, lang)}</div>
                      <div className="cw-start-cost">{fmtDiv(opt.expectedCostEx, dp)}</div>
                      <div className={`cw-start-profit${opt.profitEx >= 0 ? ' pos' : ' neg'}`}>
                        {opt.profitEx >= 0 ? '+' : ''}
                        {fmtDiv(opt.profitEx, dp)}
                        {opt.maxBuyBaseEx != null && (
                          <span className="cw-buy-cap">
                            {' '}
                            · {t('workshop.buyCap', lang, { val: fmtDiv(opt.maxBuyBaseEx, dp) })}
                          </span>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>

              {/* 极简双向查价（方案 1 官网 + 方案 2 单次限流中位价 + 手动记忆） */}
              <div className="cw-price-pair">
                <div className="cw-price-box">
                  <span className="cw-price-lbl">{t('workshop.baseShort', lang)}</span>
                  <input
                    className="input cw-price-inp"
                    type="number"
                    min={0}
                    step={0.5}
                    value={curBaseDiv}
                    onChange={(e) => {
                      const v = Math.max(0, Number(e.target.value) || 0)
                      onSavePriceOverride(active.recipe.id, {
                        baseDiv: { ...(priceMemory[active.recipe.id]?.baseDiv ?? {}), [active.bestStart]: v }
                      })
                    }}
                  />
                  <span className="cw-unit">D</span>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={fetchingKey !== null}
                    onClick={() => void handleFetchTrade(active, 'base')}
                  >
                    {fetchingKey === `${active.recipe.id}:base`
                      ? t('workshop.fetching', lang)
                      : t('workshop.fetchPrice', lang)}
                  </button>
                  <button
                    type="button"
                    className="btn sm"
                    title={t('workshop.openTrade', lang)}
                    onClick={() => handleOpenTrade(active, 'base')}
                  >
                    ↗
                  </button>
                </div>

                <div className="cw-price-box">
                  <span className="cw-price-lbl">{t('workshop.sellShort', lang)}</span>
                  <input
                    className="input cw-price-inp"
                    type="number"
                    min={0}
                    step={1}
                    value={curSellDiv}
                    onChange={(e) => {
                      const v = Math.max(0, Number(e.target.value) || 0)
                      onSavePriceOverride(active.recipe.id, { sellDiv: v })
                    }}
                  />
                  <span className="cw-unit">D</span>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={fetchingKey !== null}
                    onClick={() => void handleFetchTrade(active, 'finished')}
                  >
                    {fetchingKey === `${active.recipe.id}:finished`
                      ? t('workshop.fetching', lang)
                      : t('workshop.fetchPrice', lang)}
                  </button>
                  <button
                    type="button"
                    className="btn sm"
                    title={t('workshop.openTrade', lang)}
                    onClick={() => handleOpenTrade(active, 'finished')}
                  >
                    ↗
                  </button>
                </div>
              </div>

              {tradeFeedback && (
                <div className={`cw-trade-msg${tradeFeedback.ok ? ' ok' : ' err'}`}>{tradeFeedback.text}</div>
              )}

              {/* 紧凑词缀两列 */}
              <div className="cw-mod-grid">
                {active.recipe.mods.map((m, i) => (
                  <div key={i} className="cw-mod-pill">
                    <span className={`cw-tag ${m.gen === 'prefix' ? 'pre' : 'suf'}`}>
                      {m.gen === 'prefix' ? (lang === 'en' ? 'P' : '前') : lang === 'en' ? 'S' : '后'}
                    </span>
                    <span className="cw-mod-txt">{lang === 'en' ? m.labelEn : lang === 'tw' ? m.labelTw : m.labelCn}</span>
                    <span className="cw-mod-tier">T{m.tier}</span>
                  </div>
                ))}
              </div>

              {/* 双主操作按钮 */}
              <div className="cw-detail-actions">
                <button type="button" className="btn primary cw-act-main" onClick={() => handleLaunchHud(active)}>
                  {t('workshop.launchHud', lang)}
                </button>
                <button type="button" className="btn" onClick={() => handleCustomize(active)}>
                  {t('workshop.tuneCustom', lang)}
                </button>
              </div>
            </div>
          )
        })()}
      </div>
    </div>
  )
}
