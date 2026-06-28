/**
 * 模拟做装：左侧按基底列出全部可选词缀（点击设为目标，默认 T1，可标记已有）；
 * 右侧「自动做装方案」基于真实词缀权重的精确概率求解（happy-path 状态搜索，参考 pyoe2-craftpath），
 * 给出每条方法的步骤、每步命中概率、期望消耗，并对不可做的组合给出原因。
 * author: wangjie
 */
import { useMemo, useState } from 'react'
import { Select } from '../components/Select'
import {
  craftClassByCode, CRAFT_GROUPS, groupByFamily, familyTitle, currencyName, modText, type CraftClass, type CraftMod
} from '../lexicon/craft'
import { pick } from '../lexicon/labels'
import type { DisplayLang } from '../lexicon/match'
import {
  analyzeTargets, craftFeasibility, solveCraftRoutes,
  type CraftAffixInstance, type CraftItemState, type CraftRoute, type CraftRoutePools, type Gen, type SolEssence, type SolMod, type SolSocket, type TargetAffixSpec
} from '@shared/craft-solver'
import { formatPrice } from '@shared/prices'
import { useAppStore } from '../store'
import { useEffect } from 'react'
import { t } from '../i18n'

const essenceRoot = (name: string): string => name.replace(/^(Lesser|Greater|Perfect)\s+/i, '').trim()

function solverPools(cls: CraftClass): CraftRoutePools {
  const norm = (gen: Gen): SolMod[] => (gen === 'prefix' ? cls.prefix : cls.suffix).map((x) => ({ statId: x.statId, family: x.family, gen, tier: x.tier, ilvl: x.ilvl, weight: x.weight }))
  const desec = (gen: Gen): SolMod[] => (gen === 'prefix' ? cls.desecrated.prefix : cls.desecrated.suffix).map((x) => ({ statId: x.statId, family: x.family, gen, tier: x.tier, ilvl: x.ilvl, weight: x.weight }))
  const statFamily = new Map<string, string>()
  for (const x of [...cls.prefix, ...cls.suffix]) if (x.statId) statFamily.set(x.statId, x.family)
  const rootFamily = new Map<string, string>()
  for (const e of cls.essence) { const f = e.statId ? statFamily.get(e.statId) : undefined; if (f) rootFamily.set(essenceRoot(e.essenceName), f) }
  const essFamily = (e: { statId: string | null; essenceName: string }): string | null => (e.statId && statFamily.get(e.statId)) || rootFamily.get(essenceRoot(e.essenceName)) || null
  return {
    normal: [...norm('prefix'), ...norm('suffix')],
    desecrated: [...desec('prefix'), ...desec('suffix')],
    essence: cls.essence.map((e): SolEssence => ({ statId: e.statId, gen: e.gen, essenceName: e.essenceName, isPerfect: e.isPerfect, removes: e.removes, family: essFamily(e) })),
    socket: cls.socketable.map((s): SolSocket => ({ statId: s.statId, name: s.name }))
  }
}

const identityFor = (family: string, mods: CraftMod[]): string => mods.find((m) => m.statId)?.statId ?? family
const tiersFor = (mods: CraftMod[]): number[] => [...new Set(mods.map((m) => m.tier))].sort((a, b) => a - b)

interface FamInfo { key: string; gen: Gen; family: string; statId: string; mods: CraftMod[]; label: string; bestTier: number }

function buildStart(code: string, itemLevel: number, existing: CraftAffixInstance[]): CraftItemState {
  const prefix = existing.filter((a) => a.gen === 'prefix')
  const suffix = existing.filter((a) => a.gen === 'suffix')
  const n = prefix.length + suffix.length
  const rarity: CraftItemState['rarity'] = n === 0 ? 'normal' : (prefix.length <= 1 && suffix.length <= 1 && n <= 2 ? 'magic' : 'rare')
  return { baseCode: code, itemLevel, rarity, corrupted: false, prefix, suffix, sockets: [], craftedUsed: false, desecratedUsed: false }
}

export function CraftSimView({ lang }: { lang: DisplayLang }): JSX.Element {
  const league = useAppStore((s) => s.league)
  const [code, setCode] = useState<string | null>(null)
  const [ilvl, setIlvl] = useState(82)
  const [rowTier, setRowTier] = useState<Record<string, number>>({})
  const [targetKeys, setTargetKeys] = useState<string[]>([])
  const [existingKeys, setExistingKeys] = useState<string[]>([])
  const [prices, setPrices] = useState<Record<string, number>>({})
  const [divine, setDivine] = useState(1)

  const sel = code ? craftClassByCode.get(code) ?? null : null
  const pools = useMemo(() => (sel ? solverPools(sel) : null), [sel])

  const famByKey = useMemo(() => {
    const m = new Map<string, FamInfo>()
    if (!sel) return m
    for (const gen of ['prefix', 'suffix'] as Gen[]) {
      for (const f of groupByFamily(gen === 'prefix' ? sel.prefix : sel.suffix)) {
        const statId = identityFor(f.family, f.mods)
        m.set(`${gen}|${statId}`, { key: `${gen}|${statId}`, gen, family: f.family, statId, mods: f.mods, label: familyTitle(f.mods, lang), bestTier: tiersFor(f.mods)[0] ?? 1 })
      }
    }
    return m
  }, [sel, lang])
  const preFams = useMemo(() => [...famByKey.values()].filter((f) => f.gen === 'prefix'), [famByKey])
  const sufFams = useMemo(() => [...famByKey.values()].filter((f) => f.gen === 'suffix'), [famByKey])
  const tierOf = (info: FamInfo): number => rowTier[info.key] ?? info.bestTier

  const makeExisting = (info: FamInfo, tier: number): CraftAffixInstance => {
    const mod = info.mods.find((x) => x.tier === tier) ?? info.mods[0]
    return { instanceId: `exist-${info.key}`, statId: info.statId, family: info.family, gen: info.gen, tier, ilvl: mod.ilvl, weight: mod.weight, source: 'normal', fractured: false, crafted: false, corrupted: false, label: mod.textEn }
  }
  const targets = useMemo<TargetAffixSpec[]>(() => targetKeys.map((k) => {
    const info = famByKey.get(k)!; return { targetId: k, statId: info.statId, family: info.family, gen: info.gen, label: info.label, tier: { mode: 'minimum' as const, tier: tierOf(info) }, source: 'any' as const, required: true }
  }).filter(Boolean), [targetKeys, famByKey, rowTier])
  const existingAffixes = useMemo<CraftAffixInstance[]>(() => existingKeys.map((k) => { const info = famByKey.get(k); return info ? makeExisting(info, tierOf(info)) : null }).filter((x): x is CraftAffixInstance => !!x), [existingKeys, famByKey, rowTier])
  const startState = useMemo(() => buildStart(sel?.code ?? '', ilvl, existingAffixes), [sel, ilvl, existingAffixes])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const meta = await window.pot.prices.meta()
        const lg = meta.leagues.find((l) => l.value === league) ?? meta.leagues.find((l) => l.isCurrent)
        if (lg) setDivine(lg.divinePrice || 1)
        const cats = meta.currency.filter((c) => c.apiId === 'currency' || c.apiId === 'essences')
        const map: Record<string, number> = {}
        for (const cat of (cats.length ? cats : meta.currency.slice(0, 1))) {
          const snap = await window.pot.prices.list(league, 'currency', cat.apiId)
          for (const e of snap.entries) map[e.name] = e.currentPrice
        }
        if (alive) setPrices(map)
      } catch { /* 价格失败不阻断 */ }
    })()
    return () => { alive = false }
  }, [league])

  const feasibility = useMemo(() => (pools && targets.length ? craftFeasibility(targets, pools, ilvl) : null), [pools, targets, ilvl])
  const result = useMemo(() => {
    if (!pools || !targets.length || !feasibility?.legal) return null
    return solveCraftRoutes({ state: startState, targets, pools }, { topN: 6, maxDepth: 8, beamWidth: 160 })
  }, [pools, targets, startState, feasibility])
  const analysis = useMemo(() => (targets.length ? analyzeTargets(startState, targets) : null), [startState, targets])
  const satisfiedIds = new Set(analysis?.satisfied.map((s) => s.targetId))

  const routeCost = (route: CraftRoute): { total: number; partial: boolean } => {
    let total = 0; let partial = false
    for (const k in route.currency) { const price = prices[k]; if (price == null) partial = true; else total += route.currency[k] * price }
    return { total, partial }
  }
  const rankedRoutes = useMemo<CraftRoute[]>(() => {
    if (!result) return []
    return [...result.routes].sort((a, b) => {
      const ca = routeCost(a), cb = routeCost(b)
      if (ca.total > 0 && cb.total > 0 && Math.abs(ca.total - cb.total) > 1e-6) return ca.total - cb.total
      return b.successRate - a.successRate
    })
  }, [result, prices])

  const toggleTarget = (info: FamInfo): void => setTargetKeys((ks) => ks.includes(info.key) ? ks.filter((k) => k !== info.key) : [...ks, info.key])
  const toggleExisting = (info: FamInfo): void => setExistingKeys((ks) => ks.includes(info.key) ? ks.filter((k) => k !== info.key) : [...ks, info.key])
  const selectTier = (info: FamInfo, tier: number): void => { setRowTier((m) => ({ ...m, [info.key]: tier })); setTargetKeys((ks) => ks.includes(info.key) ? ks : [...ks, info.key]) }
  const pickClass = (c: string): void => { setCode(c || null); setTargetKeys([]); setExistingKeys([]); setRowTier({}) }

  const renderAffix = (info: FamInfo): JSX.Element => {
    const isTarget = targetKeys.includes(info.key)
    const isExisting = existingKeys.includes(info.key)
    const done = satisfiedIds.has(info.key)
    const tiers = tiersFor(info.mods).filter((ti) => ti <= 4) // 只展示 T1-T4 按钮；低阶仍计入概率池
    const rangeFor = (ti: number): string => { const m = info.mods.find((x) => x.tier === ti); return m ? `T${ti}  ${modText(m.textEn, lang)}` : `T${ti}` }
    return (
      <div key={info.key} className={`cs2-aff${isTarget ? ' target' : ''}${isExisting ? ' existing' : ''}${done ? ' done' : ''}`} data-family={info.family}>
        <label className="cs2-aff-r1">
          <input type="checkbox" className="cs2-aff-cb" checked={isTarget} onChange={() => toggleTarget(info)} data-action="toggle-target" aria-label={info.label} />
          <span className="cs2-aff-name">{info.label}</span>
          <span className="cs2-aff-w">w{info.mods[0].weight}{done ? ' ✓' : ''}</span>
        </label>
        <div className="cs2-aff-r2">
          <button type="button" className={`cs2-have-btn${isExisting ? ' active' : ''}`} onClick={() => toggleExisting(info)} data-action="toggle-existing">{t('craftsim.existing', lang)}</button>
          <div className="cs2-aff-tiers">
            {tiers.map((ti) => (
              <button key={ti} type="button" className={`cs2-tier-btn${isTarget && tierOf(info) === ti ? ' active' : ''}`} data-tier={ti} title={rangeFor(ti)} onClick={() => selectTier(info, ti)}>T{ti}</button>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="cs2-layout cs2-layout-2">
      {/* 左：词缀选择 */}
      <div className="cs2-pick">
        <div className="regex-panel cs2-setup">
          <div className="cs2-setup-row">
            <label>{t('craftsim.base', lang)}</label>
            <Select className="select" ariaLabel={t('craftsim.base', lang)} value={code ?? ''} onChange={pickClass}
              options={[{ value: '', label: t('craftsim.pickBase', lang) }, ...CRAFT_GROUPS.flatMap((g) => g.codes.filter((c) => craftClassByCode.has(c)).map((c) => { const cl = craftClassByCode.get(c)!; return { value: c, label: pick(lang, cl.label.en, cl.label.tw, cl.label.cn) } }))]} />
            <label>{t('craftsim.ilvl', lang)}</label>
            <input className="input cs2-ilvl" type="number" min={1} max={100} value={ilvl} onChange={(e) => setIlvl(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} />
          </div>
        </div>
        <div className="regex-panel cs2-affpanel">
          <h4>{t('craftsim.pickAffix', lang)}</h4>
          {!sel ? <div className="regex-empty">{t('craftsim.pickBaseFirst', lang)}</div> : (
            <>
              <div className="cs2-hint">{t('craftsim.pickAffixHint', lang)}</div>
              <div className="cs2-aff-cols">
                <div className="cs2-aff-col">
                  <h5 className="craft-col-head prefix">{t('mods.prefix', lang)}<i>{preFams.length}</i></h5>
                  <div className="cs2-aff-list">{preFams.map(renderAffix)}</div>
                </div>
                <div className="cs2-aff-col">
                  <h5 className="craft-col-head suffix">{t('mods.suffix', lang)}<i>{sufFams.length}</i></h5>
                  <div className="cs2-aff-list">{sufFams.map(renderAffix)}</div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 右：自动做装方案 */}
      <div className="cs2-plancol">
        <div className="regex-panel">
          <h4>{t('craftsim.autoPlan', lang)}</h4>
          {targets.length === 0 ? <div className="regex-empty">{t('craftsim.noTargets', lang)}</div> : (
            <>
              <div className="cs2-target-chips">
                {targets.map((tg) => (
                  <span key={tg.targetId} className={`cs2-chip ${tg.gen}${satisfiedIds.has(tg.targetId) ? ' done' : ''}`}>
                    <i className="cs2-chip-side">{t(tg.gen === 'prefix' ? 'mods.prefix' : 'mods.suffix', lang)}</i>
                    {tg.label} <b>T≤{tg.tier.tier}</b>
                    <button type="button" className="cs2-chip-x" aria-label="remove" onClick={() => setTargetKeys((ks) => ks.filter((k) => k !== tg.targetId))}>×</button>
                  </span>
                ))}
              </div>

              {feasibility && !feasibility.legal ? (
                <div className="cs2-illegal" data-illegal>
                  <div className="cs2-illegal-head">{t('craftsim.illegalTitle', lang)}</div>
                  {feasibility.reasons.map((r) => <div key={r} className="cs2-illegal-row">{r}</div>)}
                </div>
              ) : rankedRoutes.length === 0 ? (
                <div className="cs2-warn">{t('craftsim.noRoute', lang)}</div>
              ) : (
                <>
                  <div className="cs2-plans">
                    {rankedRoutes.map((r, i) => {
                      const cost = routeCost(r)
                      return (
                        <div key={r.rank} className={`cs2-plan${i === 0 ? ' best' : ''}`} data-plan={r.rank}>
                          <div className="cs2-plan-head">
                            <span className="cs2-plan-rank">#{i + 1}</span>
                            <span className="cs2-plan-name">{r.steps.map((s) => currencyName(s.action, lang)).filter((v, idx, arr) => v !== arr[idx - 1]).join(' → ')}</span>
                            <span className="cs2-plan-rate">{cost.total > 0 ? formatPrice(cost.total, divine) + (cost.partial ? '+' : '') : '—'}</span>
                          </div>
                          <div className="cs2-plan-meta">
                            <span>{t('craftsim.theoryRate', lang)} {(r.successRate * 100).toFixed(r.successRate < 0.01 ? 3 : 1)}%</span>
                          </div>
                          <div className="cs2-steps">
                            {r.steps.map((s, j) => (
                              <div key={j} className="cs2-step">
                                <span className="cs2-step-n">{j + 1}</span>
                                <span className="cs2-step-act">{currencyName(s.action, lang)}</span>
                                <span className="cs2-step-tgt">{modText(s.targetLabel, lang)}</span>
                                <span className="cs2-step-pct">{(s.chance * 100).toFixed(s.chance < 0.01 ? 2 : 1)}%</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  <div className="cs2-note">{t('craftsim.methodNote', lang)}</div>
                  {result && result.blockedReasons.length > 0 && (
                    <div className="cs2-blocked">{result.blockedReasons.map((b) => <div key={b}>{b}</div>)}</div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
