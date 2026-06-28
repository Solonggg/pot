/**
 * 模拟做装：用“当前物品状态 + 目标 T 级约束”搜索可执行路线。
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { craftClassByCode, CRAFT_GROUPS, groupByFamily, familyTitle, currencyName, type CraftClass } from '../lexicon/craft'
import { pick } from '../lexicon/labels'
import { lexicon } from '../lexicon'
import type { DisplayLang } from '../lexicon/match'
import { parseItemText } from '@shared/parser'
import { matchModToStat } from '@shared/parser/to-query'
import type { LexStatRow } from '@shared/lexicon'
import {
  analyzeTargets,
  makeUnknownAffix,
  solveCraftRoutes,
  type CraftAffixInstance,
  type CraftItemState,
  type CraftRoute,
  type CraftRoutePools,
  type Gen,
  type SolEssence,
  type SolMod,
  type SolSocket,
  type TargetAffixSpec,
} from '@shared/craft-solver'
import type { Rarity } from '@shared/craft-model'
import { formatPrice } from '@shared/prices'
import { useAppStore } from '../store'
import { t } from '../i18n'

type InputMode = 'paste' | 'manual'
type SimRarity = Extract<Rarity, 'normal' | 'magic' | 'rare'>

const tkey = (gen: Gen, statId: string): string => `${gen}|${statId}`

function toSolverPools(cls: CraftClass): CraftRoutePools {
  const norm = (gen: Gen): SolMod[] => (gen === 'prefix' ? cls.prefix : cls.suffix)
    .map((m): SolMod => ({ statId: m.statId, family: m.family, gen, tier: m.tier, ilvl: m.ilvl, weight: m.weight }))
  const desec = (gen: Gen): SolMod[] => (gen === 'prefix' ? cls.desecrated.prefix : cls.desecrated.suffix)
    .map((m): SolMod => ({ statId: m.statId, family: m.family, gen, tier: m.tier, ilvl: m.ilvl, weight: m.weight }))
  return {
    normal: [...norm('prefix'), ...norm('suffix')],
    desecrated: [...desec('prefix'), ...desec('suffix')],
    essence: cls.essence.map((e): SolEssence => ({ statId: e.statId, gen: e.gen, essenceName: e.essenceName, isPerfect: e.isPerfect, removes: e.removes })),
    socket: cls.socketable.map((s): SolSocket => ({ statId: s.statId, name: s.name }))
  }
}

function analyzePaste(text: string): { code: string | null; ilvl: number | null; usedPre: number; usedSuf: number; occupied: Set<string> } | null {
  const item = parseItemText(text)
  if (!item) return null
  const statIds = item.mods.map((m) => matchModToStat(m, lexicon.stats as unknown as LexStatRow[])).filter((x): x is string => !!x)
  const occupied = new Set(statIds)
  let bestCode: string | null = null
  let bestHit = 0
  let usedPre = 0
  let usedSuf = 0
  for (const cls of craftClassByCode.values()) {
    const preIds = new Set(cls.prefix.map((m) => m.statId))
    const sufIds = new Set(cls.suffix.map((m) => m.statId))
    let hit = 0
    let p = 0
    let s = 0
    for (const id of statIds) {
      if (preIds.has(id)) { hit++; p++ }
      else if (sufIds.has(id)) { hit++; s++ }
    }
    if (hit > bestHit) { bestHit = hit; bestCode = cls.code; usedPre = p; usedSuf = s }
  }
  return { code: bestCode, ilvl: item.itemLevel, usedPre, usedSuf, occupied }
}

function targetLabel(target: TargetAffixSpec): string {
  const tier = target.tier.mode === 'any' ? '任意 T' : `${target.tier.mode === 'exact' ? '精确' : '至少'} T${target.tier.tier ?? 1}`
  return `${target.label} · ${tier}`
}

function normalizeMinimumTier(raw: number | undefined): TargetAffixSpec['tier'] {
  return { mode: 'minimum', tier: Math.max(1, Math.min(12, raw ?? 1)) }
}

function buildItemState(
  baseCode: string,
  itemLevel: number,
  rarity: SimRarity,
  usedPre: number,
  usedSuf: number,
  explicit: CraftAffixInstance[]
): CraftItemState {
  const prefix = explicit.filter((affix) => affix.gen === 'prefix')
  const suffix = explicit.filter((affix) => affix.gen === 'suffix')
  const unknownPrefix = Math.max(0, usedPre - prefix.length)
  const unknownSuffix = Math.max(0, usedSuf - suffix.length)
  return {
    baseCode,
    itemLevel,
    rarity,
    corrupted: false,
    prefix: [...prefix, ...Array.from({ length: unknownPrefix }, (_, i) => makeUnknownAffix(`unknown-prefix-${i}`, 'prefix'))],
    suffix: [...suffix, ...Array.from({ length: unknownSuffix }, (_, i) => makeUnknownAffix(`unknown-suffix-${i}`, 'suffix'))],
    sockets: [],
    craftedUsed: false,
    desecratedUsed: false
  }
}

function routeTitle(route: CraftRoute): string {
  if (route.steps.length === 0) return '当前状态已达成'
  return route.steps.map((step) => step.action).join(' → ')
}

function displayFormula(formula: string): string {
  return formula === '1' ? '1 / 1' : formula
}

export function CraftSimView({ lang }: { lang: DisplayLang }): JSX.Element {
  const league = useAppStore((s) => s.league)
  const [mode, setMode] = useState<InputMode>('manual')
  const [pasteText, setPasteText] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [ilvl, setIlvl] = useState(82)
  const [rarity, setRarity] = useState<SimRarity>('rare')
  const [usedPre, setUsedPre] = useState(0)
  const [usedSuf, setUsedSuf] = useState(0)
  const [targets, setTargets] = useState<TargetAffixSpec[]>([])
  const [existingAffixes, setExistingAffixes] = useState<CraftAffixInstance[]>([])
  const [occupied, setOccupied] = useState<Set<string>>(new Set())
  const [prices, setPrices] = useState<Record<string, number>>({})
  const [divine, setDivine] = useState(1)
  const [parseErr, setParseErr] = useState(false)

  const sel = code ? craftClassByCode.get(code) ?? null : null
  const preFams = useMemo(() => (sel ? groupByFamily(sel.prefix) : []), [sel])
  const sufFams = useMemo(() => (sel ? groupByFamily(sel.suffix) : []), [sel])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const meta = await window.pot.prices.meta()
        const lg = meta.leagues.find((l) => l.value === league) ?? meta.leagues.find((l) => l.isCurrent)
        if (lg) setDivine(lg.divinePrice || 1)
        const cats = meta.currency.filter((c) => c.apiId === 'currency' || c.apiId === 'essences')
        const list = cats.length ? cats : meta.currency.slice(0, 1)
        const map: Record<string, number> = {}
        for (const cat of list) {
          const snap = await window.pot.prices.list(league, 'currency', cat.apiId)
          for (const e of snap.entries) map[e.name] = e.currentPrice
        }
        map['Exalted Orb'] = map['Exalted Orb'] ?? 1
        map['Orb of Annulment'] = map['Orb of Annulment'] ?? 1
        map['Chaos Orb'] = map['Chaos Orb'] ?? 1
        if (alive) setPrices(map)
      } catch {
        // 价格失败不阻断模拟，页面仍展示通货数量。
      }
    })()
    return () => { alive = false }
  }, [league])

  const resetCraftInput = (): void => {
    setTargets([])
    setExistingAffixes([])
    setOccupied(new Set())
    setUsedPre(0)
    setUsedSuf(0)
  }

  const applyPaste = (): void => {
    const r = analyzePaste(pasteText)
    if (!r) { setParseErr(true); return }
    setParseErr(false)
    if (r.code) setCode(r.code)
    if (r.ilvl) setIlvl(r.ilvl)
    setUsedPre(r.usedPre)
    setUsedSuf(r.usedSuf)
    setOccupied(r.occupied)
    setTargets([])
    setExistingAffixes([])
  }

  const pickClass = (c: string): void => {
    setCode(c || null)
    resetCraftInput()
  }

  const identityFor = (family: string, mods: CraftClass['prefix']): string => mods.find((m) => m.statId)?.statId ?? family
  const tiersFor = (mods: CraftClass['prefix']): number[] => [...new Set(mods.map((m) => m.tier))].sort((a, b) => a - b)

  const syncUsedSlots = (next: CraftAffixInstance[]): void => {
    setUsedPre(Math.min(3, next.filter((item) => item.gen === 'prefix').length))
    setUsedSuf(Math.min(3, next.filter((item) => item.gen === 'suffix').length))
  }

  const makeExistingAffix = (gen: Gen, family: string, mods: CraftClass['prefix'], tier: number): CraftAffixInstance => {
    const statId = identityFor(family, mods)
    const key = tkey(gen, statId)
    const label = familyTitle(mods, lang)
    return {
      instanceId: `existing-${key}`,
      statId,
      family,
      gen,
      tier,
      ilvl,
      weight: null,
      source: 'normal',
      fractured: false,
      crafted: false,
      corrupted: false,
      label: `${label} T${tier}`
    }
  }

  const setTargetTier = (gen: Gen, family: string, mods: CraftClass['prefix'], tier: number): void => {
    const statId = mods.find((m) => m.statId)?.statId ?? family
    const key = tkey(gen, statId)
    setTargets((items) => {
      const existing = items.find((item) => item.targetId === key)
      if (existing?.tier.tier === tier) {
        setExistingAffixes((affixes) => {
          const next = affixes.filter((item) => item.instanceId !== `existing-${key}`)
          syncUsedSlots(next)
          return next
        })
        return items.filter((item) => item.targetId !== key)
      }
      if (existing) {
        setExistingAffixes((affixes) => {
          const next = affixes.map((item) => item.instanceId === `existing-${key}` ? makeExistingAffix(gen, family, mods, tier) : item)
          syncUsedSlots(next)
          return next
        })
        return items.map((item) => item.targetId === key ? { ...item, tier: normalizeMinimumTier(tier) } : item)
      }
      return [...items, {
        targetId: key,
        statId,
        family,
        gen,
        label: familyTitle(mods, lang),
        tier: normalizeMinimumTier(tier),
        source: 'any',
        required: true
      }]
    })
  }

  const toggleExistingAffix = (gen: Gen, family: string, mods: CraftClass['prefix'], selectedTarget: TargetAffixSpec | undefined): void => {
    const statId = identityFor(family, mods)
    const key = tkey(gen, statId)
    const tier = selectedTarget?.tier.tier ?? tiersFor(mods)[0] ?? 1
    if (!selectedTarget) {
      setTargets((items) => [...items, {
        targetId: key,
        statId,
        family,
        gen,
        label: familyTitle(mods, lang),
        tier: normalizeMinimumTier(tier),
        source: 'any',
        required: true
      }])
    }
    setExistingAffixes((items) => {
      const existed = items.some((item) => item.instanceId === `existing-${key}`)
      const next = existed
        ? items.filter((item) => item.instanceId !== `existing-${key}`)
        : [...items.filter((item) => item.instanceId !== `existing-${key}`), makeExistingAffix(gen, family, mods, tier)]
      syncUsedSlots(next)
      return next
    })
  }

  const itemState = useMemo(() => {
    if (!sel) return null
    return buildItemState(sel.code, ilvl, rarity, usedPre, usedSuf, existingAffixes)
  }, [sel, ilvl, rarity, usedPre, usedSuf, existingAffixes])

  const pools = useMemo(() => (sel ? toSolverPools(sel) : null), [sel])
  const analysis = useMemo(() => (itemState ? analyzeTargets(itemState, targets) : null), [itemState, targets])
  const routeResult = useMemo(() => {
    if (!itemState || !pools || targets.length === 0) return null
    return solveCraftRoutes({ state: itemState, targets, pools }, { topN: 3, maxDepth: 6 })
  }, [itemState, pools, targets])
  const plan = routeResult?.routes[0] ?? null

  const cost = useMemo(() => {
    if (!plan) return null
    let total = 0
    const missing: string[] = []
    for (const k in plan.currency) {
      const p = prices[k]
      if (p == null) missing.push(k)
      else total += plan.currency[k] * p
    }
    return { total, missing }
  }, [plan, prices])

  const FamilyCol = ({ gen, fams }: { gen: Gen; fams: { family: string; mods: CraftClass['prefix'] }[] }): JSX.Element => (
    <div className="sim-affix-col">
      <h5 className={`craft-col-head ${gen}`}>{t(gen === 'prefix' ? 'mods.prefix' : 'mods.suffix', lang)}<i>{fams.length}</i></h5>
      <div className="sim-fam-list">
        {fams.map((f) => {
          const statId = identityFor(f.family, f.mods)
          const isOccupied = !!statId && occupied.has(statId)
          const selectedTarget = targets.find((target) => target.targetId === tkey(gen, statId))
          const existing = existingAffixes.find((affix) => affix.instanceId === `existing-${tkey(gen, statId)}`)
          const tiers = tiersFor(f.mods)
          return (
            <div key={f.family} className={`sim-fam${selectedTarget ? ' on' : ''}${isOccupied || existing ? ' occupied' : ''}`} data-family={f.family}>
              <div className="sim-fam-main">
                <span className="sim-fam-check">{selectedTarget ? '✓' : existing || isOccupied ? '●' : ''}</span>
                <span className="sim-fam-name">{familyTitle(f.mods, lang)}</span>
                <span className="sim-fam-meta">w{f.mods[0].weight}</span>
              </div>
              <div className="sim-fam-controls">
                <button
                  className={`sim-existing-btn${existing ? ' active' : ''}`}
                  type="button"
                  onClick={() => toggleExistingAffix(gen, f.family, f.mods, selectedTarget)}
                >
                  已有
                </button>
                {tiers.map((tier) => (
                  <button
                    key={`target-${tier}`}
                    className={`sim-tier-btn${selectedTarget?.tier.tier === tier ? ' active' : ''}`}
                    data-tier={tier}
                    type="button"
                    onClick={() => setTargetTier(gen, f.family, f.mods, tier)}
                  >
                    T{tier}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )

  return (
    <div className="sim-layout">
      <div className="sim-left">
        <div className="regex-panel">
          <div className="sim-modes">
            <button className={`mods-tab-btn${mode === 'manual' ? ' active' : ''}`} onClick={() => setMode('manual')}>{t('craftsim.manual', lang)}</button>
            <button className={`mods-tab-btn${mode === 'paste' ? ' active' : ''}`} onClick={() => setMode('paste')}>{t('craftsim.paste', lang)}</button>
          </div>
          {mode === 'paste' && (
            <div className="sim-paste">
              <textarea className="sim-paste-ta" placeholder={t('craftsim.pastePlaceholder', lang)} value={pasteText} onChange={(e) => setPasteText(e.target.value)} />
              <button className="btn small" onClick={applyPaste}>{t('craftsim.parse', lang)}</button>
              {parseErr && <span className="sim-warn">{t('craftsim.parseErr', lang)}</span>}
            </div>
          )}
          <div className="sim-setup">
            <label>{t('craftsim.base', lang)}</label>
            <Select className="select" ariaLabel={t('craftsim.base', lang)} value={code ?? ''} onChange={pickClass}
              options={[{ value: '', label: t('craftsim.pickBase', lang) }, ...CRAFT_GROUPS.flatMap((g) => g.codes.filter((c) => craftClassByCode.has(c)).map((c) => { const cl = craftClassByCode.get(c)!; return { value: c, label: pick(lang, cl.label.en, cl.label.tw, cl.label.cn) } }))]} />
            <label>{t('craftsim.ilvl', lang)}</label>
            <input className="input sim-ilvl" type="number" min={1} max={100} value={ilvl} onChange={(e) => setIlvl(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} />
            <label>{t('craftsim.rarity', lang)}</label>
            <Select className="select" ariaLabel={t('craftsim.rarity', lang)} value={rarity} onChange={(v) => setRarity(v as SimRarity)}
              options={(['normal', 'magic', 'rare'] as const).map((r) => ({ value: r, label: t(`craftsim.rarity.${r}`, lang) }))} />
            <label>{t('craftsim.used', lang)}</label>
            <div className="sim-used">
              <span>{t('mods.prefix', lang)}</span>
              <input className="input" type="number" min={0} max={3} value={usedPre} onChange={(e) => setUsedPre(Math.max(0, Math.min(3, Number(e.target.value) || 0)))} />
              <span>{t('mods.suffix', lang)}</span>
              <input className="input" type="number" min={0} max={3} value={usedSuf} onChange={(e) => setUsedSuf(Math.max(0, Math.min(3, Number(e.target.value) || 0)))} />
            </div>
          </div>
        </div>

        <div className="regex-panel">
          <h4>{t('craftsim.targets', lang)}</h4>
          <div className="hint">在词缀行里直接选择目标 T 阶；“已有”表示底材当前已经带有该 family 的词缀。</div>
          {!sel ? <div className="regex-empty">先在上方选择基底类别</div> : (
            <div className="sim-affix-cols">
              <FamilyCol gen="prefix" fams={preFams} />
              <FamilyCol gen="suffix" fams={sufFams} />
            </div>
          )}
        </div>

      </div>

      <aside className="regex-panel regex-output-panel ornate sim-result">
        <span className="corner" />
        <h4>{t('craftsim.result', lang)}</h4>
        {!sel ? <div className="regex-empty">选择基底后再添加目标</div> : targets.length === 0 ? <div className="regex-empty">添加目标后自动分析路线</div> : (
          <>
            <div className={`sim-verdict${analysis?.missing.length === 0 ? ' must' : ''}`}>
              {analysis?.missing.length === 0 ? '当前物品已满足全部目标' : `目标 ${targets.length} 条，待完成 ${analysis?.missing.length ?? 0} 条`}
            </div>

            {analysis && analysis.blocked.length > 0 && (
              <>
                <div className="sim-section-head">当前阻塞</div>
                <div className="sim-blocked-list">
                  {analysis.blocked.map((item, index) => <div key={`${item.target.targetId}-${index}`}>{item.reason}</div>)}
                </div>
              </>
            )}

            {routeResult && routeResult.routes.length > 0 ? (
              <>
                <div className="sim-section-head">{t('craftsim.candidates', lang)}</div>
                <div className="sim-candidates">
                  {routeResult.routes.map((p) => (
                    <div key={`${p.rank}:${routeTitle(p)}`} className={`sim-candidate${p.rank === 1 ? ' best' : ''}`}>
                      <span className="sim-candidate-rank">#{p.rank}</span>
                      <span className="sim-candidate-title">{routeTitle(p)}</span>
                      <span className="sim-candidate-rate">{`${(p.successRate * 100).toFixed(1)}%`}</span>
                      <span className="sim-candidate-steps">{p.steps.length}</span>
                    </div>
                  ))}
                </div>

                <div className="sim-section-head">{t('craftsim.steps', lang)}</div>
                <div className="sim-steps">
                  {plan?.steps.map((s, index) => (
                    <div key={`${s.action}-${index}`} className="sim-step m-rng">
                      <div className="sim-step-head">
                        <span className="sim-step-num">{index + 1}</span>
                        <span className="sim-step-target">{targetLabel(targets.find((target) => target.label === s.targetLabel) ?? targets[0])}</span>
                      </div>
                      <div className="sim-step-body">
                        <span className="sim-step-action">{currencyName(s.action, lang)}</span>
                        <span className="sim-step-qty">{`${(s.chance * 100).toFixed(2)}%`}</span>
                      </div>
                      <div className="sim-step-note">{s.explanation}</div>
                      <div className="sim-step-formula"><span>概率公式</span><code>{displayFormula(s.formula)}</code></div>
                      {s.warnings.map((warning) => <div key={warning} className="sim-step-note sim-warn">{warning}</div>)}
                    </div>
                  ))}
                </div>

                {Object.keys(plan?.currency ?? {}).length > 0 && (<>
                  <div className="sim-section-head">{t('craftsim.costBreakdown', lang)}</div>
                  <div className="sim-cur-table">
                    <div className="sim-cur-head"><span>{t('craftsim.currency', lang)}</span><span>{t('craftsim.avgUse', lang)}</span><span>{t('craftsim.subtotal', lang)}</span></div>
                    {Object.entries(plan?.currency ?? {}).map(([name, n]) => {
                      const p = prices[name]
                      return (
                        <div key={name} className="sim-cur-row">
                          <span className="sim-cur-name">{currencyName(name, lang)}</span>
                          <span>{n.toFixed(2)}</span>
                          <span className={p == null ? 'sim-noprice' : ''}>{p == null ? t('craftsim.noPrice', lang) : formatPrice(n * p, divine)}</span>
                        </div>
                      )
                    })}
                  </div>
                  <div className="sim-total"><span>{t('craftsim.totalCost', lang)}</span><b>{cost ? formatPrice(cost.total, divine) : '-'}</b></div>
                </>)}
              </>
            ) : (
              <>
                <div className="regex-empty">当前状态没有可执行路线</div>
                {routeResult && routeResult.blockedReasons.map((reason) => <div key={reason} className="sim-warn">{reason}</div>)}
              </>
            )}
            <div className="sim-note">核心逻辑：先判断当前物品是否已满足目标；如果同 family 低 T 或错误来源占位，先模拟清理，再按可用词缀池权重计算新增目标的概率。</div>
          </>
        )}
      </aside>
    </div>
  )
}
