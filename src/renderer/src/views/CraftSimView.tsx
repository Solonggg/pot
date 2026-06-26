/**
 * 模拟做装：选基底 + 物品等级 + 目标词缀 + 做装方法 → 蒙特卡洛模拟
 * 按词缀权重算每步概率，统计各通货期望消耗，联动实时物价折算崇高石总成本
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { craftClassByCode, CRAFT_GROUPS, groupByFamily, familyTitle, type CraftMod } from '../lexicon/craft'
import { pick } from '../lexicon/labels'
import type { DisplayLang } from '../lexicon/match'
import { simulate, estimateCost, CURRENCY, type SimTarget, type SimResult } from '@shared/craft-sim'
import { formatPrice } from '@shared/prices'
import { useAppStore } from '../store'
import { t } from '../i18n'

type Method = 'exaltFill' | 'chaosSpam'
/** 目标键：gen + family */
const tkey = (gen: 'prefix' | 'suffix', family: string): string => `${gen}|${family}`

export function CraftSimView({ lang }: { lang: DisplayLang }): JSX.Element {
  const league = useAppStore((s) => s.league)
  const [code, setCode] = useState<string | null>(null)
  const [ilvl, setIlvl] = useState(82)
  const [method, setMethod] = useState<Method>('exaltFill')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [result, setResult] = useState<SimResult | null>(null)
  const [running, setRunning] = useState(false)
  const [prices, setPrices] = useState<Record<string, number>>({})
  const [divine, setDivine] = useState(1)
  const [priceErr, setPriceErr] = useState(false)

  const sel = code ? craftClassByCode.get(code) ?? null : null
  const preFams = useMemo(() => (sel ? groupByFamily(sel.prefix) : []), [sel])
  const sufFams = useMemo(() => (sel ? groupByFamily(sel.suffix) : []), [sel])

  // 拉通货价格（崇高石计），league 变化重拉
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const meta = await window.pot.prices.meta()
        const cat = meta.currency.find((c) => c.apiId === 'currency') ?? meta.currency[0]
        const lg = meta.leagues.find((l) => l.value === league) ?? meta.leagues.find((l) => l.isCurrent)
        if (lg) setDivine(lg.divinePrice || 1)
        if (!cat) return
        const snap = await window.pot.prices.list(league, 'currency', cat.apiId)
        if (!alive) return
        const map: Record<string, number> = {}
        for (const e of snap.entries) map[e.name] = e.currentPrice
        // 崇高石自身为计价基准
        map[CURRENCY.exalted] = map[CURRENCY.exalted] ?? 1
        setPrices(map)
        setPriceErr(false)
      } catch {
        if (alive) setPriceErr(true)
      }
    })()
    return () => { alive = false }
  }, [league])

  const targets = useMemo<SimTarget[]>(
    () => [...picked].map((k) => { const [gen, family] = k.split('|'); return { gen: gen as 'prefix' | 'suffix', family } }),
    [picked]
  )

  const toggle = (gen: 'prefix' | 'suffix', family: string): void => {
    const k = tkey(gen, family)
    setPicked((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })
    setResult(null)
  }

  const pickClass = (c: string): void => { setCode(c); setPicked(new Set()); setResult(null) }

  const run = (): void => {
    if (!sel || !targets.length) return
    setRunning(true)
    // 让 running 态先渲染，再跑同步蒙特卡洛
    window.setTimeout(() => {
      const toSim = (m: CraftMod): { family: string; tier: number; ilvl: number; weight: number } => ({ family: m.family, tier: m.tier, ilvl: m.ilvl, weight: m.weight })
      const r = simulate({ prefixPool: sel.prefix.map(toSim), suffixPool: sel.suffix.map(toSim), itemLevel: ilvl, targets, method, iterations: 8000, maxRebase: 150 })
      setResult(r)
      setRunning(false)
    }, 0)
  }

  const cost = useMemo(() => (result ? estimateCost(result.avgCurrency, prices) : null), [result, prices])

  const FamilyCol = ({ gen, fams }: { gen: 'prefix' | 'suffix'; fams: { family: string; mods: CraftMod[] }[] }): JSX.Element => (
    <div className="sim-affix-col">
      <h5 className={`craft-col-head ${gen === 'prefix' ? 'prefix' : 'suffix'}`}>
        {t(gen === 'prefix' ? 'mods.prefix' : 'mods.suffix', lang)}<i>{fams.length}</i>
      </h5>
      <div className="sim-fam-list">
        {fams.map((f) => {
          const on = picked.has(tkey(gen, f.family))
          const best = f.mods[0]
          return (
            <button key={f.family} className={`sim-fam${on ? ' on' : ''}`} onClick={() => toggle(gen, f.family)}>
              <span className="sim-fam-check">{on ? '✓' : ''}</span>
              <span className="sim-fam-name">{familyTitle(f.mods, lang)}</span>
              <span className="sim-fam-meta">T{best.tier}·w{best.weight}</span>
            </button>
          )
        })}
      </div>
    </div>
  )

  return (
    <div className="sim-layout">
      <div className="sim-left">
        <div className="regex-panel">
          <div className="sim-setup">
            <label>{t('craftsim.base', lang)}</label>
            <Select
              className="select"
              ariaLabel={t('craftsim.base', lang)}
              value={code ?? ''}
              onChange={pickClass}
              options={[
                { value: '', label: t('craftsim.pickBase', lang) },
                ...CRAFT_GROUPS.flatMap((g) =>
                  g.codes.filter((c) => craftClassByCode.has(c)).map((c) => {
                    const cl = craftClassByCode.get(c)!
                    return { value: c, label: pick(lang, cl.label.en, cl.label.tw, cl.label.cn) }
                  })
                )
              ]}
            />
            <label>{t('craftsim.ilvl', lang)}</label>
            <input className="input sim-ilvl" type="number" min={1} max={100} value={ilvl} onChange={(e) => { setIlvl(Math.max(1, Math.min(100, Number(e.target.value) || 1))); setResult(null) }} />
            <label>{t('craftsim.method', lang)}</label>
            <Select
              className="select"
              ariaLabel={t('craftsim.method', lang)}
              value={method}
              onChange={(v) => { setMethod(v as Method); setResult(null) }}
              options={[
                { value: 'exaltFill', label: t('craftsim.method.exaltFill', lang) },
                { value: 'chaosSpam', label: t('craftsim.method.chaosSpam', lang) }
              ]}
            />
          </div>
        </div>

        <div className="regex-panel">
          <h4>{t('craftsim.targets', lang)}</h4>
          <div className="hint">{t('craftsim.targetsHint', lang)}</div>
          {!sel ? (
            <div className="regex-empty">{t('craftsim.pickBaseFirst', lang)}</div>
          ) : (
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
        <button className="btn primary" disabled={!sel || !targets.length || running} onClick={run} style={{ width: '100%', marginBottom: 12 }}>
          {running ? t('craftsim.running', lang) : t('craftsim.run', lang)}
        </button>

        {result ? (
          <>
            <div className="sim-stat">
              <span>{t('craftsim.successRate', lang)}</span>
              <b>{(result.successRate * 100).toFixed(1)}%</b>
            </div>
            <div className="sim-cur-table">
              <div className="sim-cur-head">
                <span>{t('craftsim.currency', lang)}</span>
                <span>{t('craftsim.avgUse', lang)}</span>
                <span>{t('craftsim.subtotal', lang)}</span>
              </div>
              {Object.entries(result.avgCurrency).map(([name, n]) => {
                const p = prices[name]
                return (
                  <div key={name} className="sim-cur-row">
                    <span className="sim-cur-name">{name}</span>
                    <span>{n.toFixed(2)}</span>
                    <span className={p == null ? 'sim-noprice' : ''}>{p == null ? t('craftsim.noPrice', lang) : formatPrice(n * p, divine)}</span>
                  </div>
                )
              })}
            </div>
            <div className="sim-total">
              <span>{t('craftsim.totalCost', lang)}</span>
              <b>{cost ? formatPrice(cost.total, divine) : '—'}</b>
            </div>
            {priceErr && <div className="sim-warn">{t('craftsim.priceErr', lang)}</div>}
            {cost && cost.missing.length > 0 && <div className="sim-warn">{t('craftsim.missingPrice', lang, { list: cost.missing.join(', ') })}</div>}
            <div className="sim-note">{t('craftsim.note', lang, { n: result.iterations })}</div>
          </>
        ) : (
          <div className="regex-empty">{t('craftsim.runHint', lang)}</div>
        )}
      </aside>
    </div>
  )
}
