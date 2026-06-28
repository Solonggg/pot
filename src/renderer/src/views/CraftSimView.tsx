/**
 * 模拟做装方案求解器：物品（粘贴解析 / 手动）+ 目标词缀 → 分析每个目标的获取途径，
 * 输出 是否必成 / 成功概率 / 总消耗（实时物价折算）/ 必成前置，并推荐贪心锚定方案。
 * author: wangjie
 */
import { useEffect, useMemo, useState } from 'react'
import { Select } from '../components/Select'
import { craftClassByCode, CRAFT_GROUPS, groupByFamily, familyTitle, currencyName, classTags, type CraftClass } from '../lexicon/craft'
import { pick } from '../lexicon/labels'
import { lexicon } from '../lexicon'
import type { DisplayLang } from '../lexicon/match'
import { parseItemText } from '@shared/parser'
import { matchModToStat } from '@shared/parser/to-query'
import type { LexStatRow } from '@shared/lexicon'
import { solvePaths, type SolverInput, type SolMod, type SolEssence, type SolSocket, type Method } from '@shared/craft-solver'
import type { Rarity } from '@shared/craft-model'
import { formatPrice } from '@shared/prices'
import { useAppStore } from '../store'
import { t } from '../i18n'

type InputMode = 'paste' | 'manual'
const tkey = (gen: 'prefix' | 'suffix', statId: string): string => `${gen}|${statId}`

/** 操作方法的 UI 显示名（按语言，i18n key 不在 craftsim 中的独立定义） */
const methodLabels: Record<Method, string> = {
  prep: 'craftsim.m.prep', essence: 'craftsim.m.essence', desecrate: 'craftsim.m.desecrate',
  socket: 'craftsim.m.socket', rng: 'craftsim.m.rng', final: 'craftsim.m.final'
}
function toSolverPools(cls: CraftClass): Pick<SolverInput, 'normal' | 'desecrated' | 'essence' | 'socket'> {
  const norm = (gen: 'prefix' | 'suffix') => (gen === 'prefix' ? cls.prefix : cls.suffix).map((m): SolMod => ({ statId: m.statId, family: m.family, gen, tier: m.tier, ilvl: m.ilvl, weight: m.weight }))
  const desec = (gen: 'prefix' | 'suffix') => (gen === 'prefix' ? cls.desecrated.prefix : cls.desecrated.suffix).map((m): SolMod => ({ statId: m.statId, family: m.family, gen, tier: m.tier, ilvl: m.ilvl, weight: m.weight }))
  return {
    normal: [...norm('prefix'), ...norm('suffix')],
    desecrated: [...desec('prefix'), ...desec('suffix')],
    essence: cls.essence.map((e): SolEssence => ({ statId: e.statId, gen: e.gen, essenceName: e.essenceName, isPerfect: e.isPerfect, removes: e.removes })),
    socket: cls.socketable.map((s): SolSocket => ({ statId: s.statId, name: s.name }))
  }
}

/** 粘贴文本 → 自动判定基底类别 + ilvl + 已占前后缀位（按 mod statId 反查 craft 池） */
function analyzePaste(text: string): { code: string | null; ilvl: number | null; usedPre: number; usedSuf: number; occupied: Set<string> } | null {
  const item = parseItemText(text)
  if (!item) return null
  const statIds = item.mods.map((m) => matchModToStat(m, lexicon.stats as unknown as LexStatRow[])).filter((x): x is string => !!x)
  const occupied = new Set(statIds)
  // 反查：哪个 class 的 normal 池命中最多这些 statId
  let bestCode: string | null = null, bestHit = 0, usedPre = 0, usedSuf = 0
  for (const cls of craftClassByCode.values()) {
    const preIds = new Set(cls.prefix.map((m) => m.statId))
    const sufIds = new Set(cls.suffix.map((m) => m.statId))
    let hit = 0, p = 0, s = 0
    for (const id of statIds) { if (preIds.has(id)) { hit++; p++ } else if (sufIds.has(id)) { hit++; s++ } }
    if (hit > bestHit) { bestHit = hit; bestCode = cls.code; usedPre = p; usedSuf = s }
  }
  return { code: bestCode, ilvl: item.itemLevel, usedPre, usedSuf, occupied }
}

export function CraftSimView({ lang }: { lang: DisplayLang }): JSX.Element {
  const league = useAppStore((s) => s.league)
  const [mode, setMode] = useState<InputMode>('manual')
  const [pasteText, setPasteText] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const [ilvl, setIlvl] = useState(82)
  const [rarity, setRarity] = useState<Rarity>('rare')
  const [usedPre, setUsedPre] = useState(0)
  const [usedSuf, setUsedSuf] = useState(0)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [occupied, setOccupied] = useState<Set<string>>(new Set())
  const [prices, setPrices] = useState<Record<string, number>>({})
  const [divine, setDivine] = useState(1)
  const [parseErr, setParseErr] = useState(false)
  const [selectedRank, setSelectedRank] = useState(1)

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
        // 仅拉做装相关分类：基础通货（崇高等）+ 精华
        const cats = meta.currency.filter((c) => c.apiId === 'currency' || c.apiId === 'essences')
        const list = cats.length ? cats : meta.currency.slice(0, 1)
        const map: Record<string, number> = {}
        for (const cat of list) {
          const snap = await window.pot.prices.list(league, 'currency', cat.apiId)
          for (const e of snap.entries) map[e.name] = e.currentPrice
        }
        map['Exalted Orb'] = map['Exalted Orb'] ?? 1
        if (alive) setPrices(map)
      } catch { /* 价格缺失时按数量展示 */ }
    })()
    return () => { alive = false }
  }, [league])

  const applyPaste = (): void => {
    const r = analyzePaste(pasteText)
    if (!r) { setParseErr(true); return }
    setParseErr(false)
    if (r.code) setCode(r.code)
    if (r.ilvl) setIlvl(r.ilvl)
    setUsedPre(r.usedPre); setUsedSuf(r.usedSuf)
    setOccupied(r.occupied); setPicked(new Set())
  }

  const pickClass = (c: string): void => { setCode(c); setPicked(new Set()); setOccupied(new Set()); setUsedPre(0); setUsedSuf(0) }
  const toggle = (gen: 'prefix' | 'suffix', statId: string | null): void => {
    if (!statId) return
    const k = tkey(gen, statId)
    setPicked((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })
  }

  // 求解
  const pathPlans = useMemo(() => {
    if (!sel || picked.size === 0) return null
    const targets = [...picked].map((k) => {
      const [gen, statId] = k.split('|') as ['prefix' | 'suffix', string]
      const fam = (gen === 'prefix' ? sel.prefix : sel.suffix).find((m) => m.statId === statId)
      return { statId, gen, label: fam ? familyTitle([fam], lang) : statId }
    })
    const pools = toSolverPools(sel)
    const input: SolverInput = { ...pools, itemLevel: ilvl, targets, used: { prefix: usedPre, suffix: usedSuf }, rarity, itemTags: classTags(sel.code) }
    return solvePaths(input, { topN: 3 })
  }, [sel, picked, ilvl, usedPre, usedSuf, rarity, lang])
  useEffect(() => {
    setSelectedRank(pathPlans?.[0]?.rank ?? 1)
  }, [pathPlans])

  const plan = pathPlans?.find((p) => p.rank === selectedRank) ?? pathPlans?.[0] ?? null

  const cost = useMemo(() => {
    if (!plan) return null
    let total = 0; const missing: string[] = []
    for (const k in plan.currency) { const p = prices[k]; if (p == null) missing.push(k); else total += plan.currency[k] * p }
    return { total, missing }
  }, [plan, prices])

  const FamilyCol = ({ gen, fams }: { gen: 'prefix' | 'suffix'; fams: { family: string; mods: typeof preFams[number]['mods'] }[] }): JSX.Element => (
    <div className="sim-affix-col">
      <h5 className={`craft-col-head ${gen}`}>{t(gen === 'prefix' ? 'mods.prefix' : 'mods.suffix', lang)}<i>{fams.length}</i></h5>
      <div className="sim-fam-list">
        {fams.map((f) => {
          const statId = f.mods.find((m) => m.statId)?.statId ?? null
          const isOccupied = !!statId && occupied.has(statId)
          const on = !!statId && picked.has(tkey(gen, statId))
          return (
            <button key={f.family} className={`sim-fam${on ? ' on' : ''}${isOccupied ? ' occupied' : ''}`} onClick={() => toggle(gen, statId)} disabled={!statId}>
              <span className="sim-fam-check">{on ? '✓' : isOccupied ? '●' : ''}</span>
              <span className="sim-fam-name">{familyTitle(f.mods, lang)}</span>
              <span className="sim-fam-meta">w{f.mods[0].weight}</span>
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
            <Select className="select" ariaLabel={t('craftsim.rarity', lang)} value={rarity} onChange={(v) => setRarity(v as Rarity)}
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
          <div className="hint">{t('craftsim.targetsHint', lang)}</div>
          {!sel ? <div className="regex-empty">{t('craftsim.pickBaseFirst', lang)}</div> : (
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
        {!plan ? <div className="regex-empty">{t('craftsim.runHint', lang)}</div> : (
          <>
            <div className={`sim-verdict${plan.mustSucceed ? ' must' : ''}`}>
              {plan.mustSucceed ? t('craftsim.mustSucceed', lang) : t('craftsim.rngRate', lang, { p: (plan.successRate * 100).toFixed(1) })}
              {plan.slotOverflow && <span className="sim-warn"> · {t('craftsim.overflow', lang)}</span>}
            </div>

            {/* 有序步骤 */}
            {pathPlans && pathPlans.length > 0 && (
              <>
                <div className="sim-section-head">{t('craftsim.candidates', lang)}</div>
                <div className="sim-candidates">
                  {pathPlans.map((p) => (
                    <button
                      key={`${p.rank}:${p.title}`}
                      type="button"
                      className={`sim-candidate${p.rank === 1 ? ' best' : ''}${p.rank === plan.rank ? ' selected' : ''}`}
                      aria-pressed={p.rank === plan.rank}
                      onClick={() => setSelectedRank(p.rank)}
                    >
                      <span className="sim-candidate-rank">#{p.rank}</span>
                      <span className="sim-candidate-title">{p.title}</span>
                      <span className="sim-candidate-rate">{`${(p.successRate * 100).toFixed(1)}%`}</span>
                      <span className="sim-candidate-steps">{p.steps.length}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {plan.warnings.length > 0 && (
              <>
                <div className="sim-section-head">{t('craftsim.warnings', lang)}</div>
                <div className="sim-warnings">
                  {plan.warnings.map((w, i) => (
                    <div key={`${i}:${w}`} className="sim-warning-row">{w}</div>
                  ))}
                </div>
              </>
            )}

            <div className="sim-section-head">{t('craftsim.steps', lang)}</div>
            <div className="sim-steps">
              {plan.steps.map((s) => (
                <div key={s.order} className={`sim-step m-${s.method}`}>
                  <div className="sim-step-head">
                    <span className="sim-step-num">{s.order}</span>
                    <span className="sim-step-tag">{t(methodLabels[s.method], lang)}</span>
                    <span className="sim-step-target">{s.targetLabel}</span>
                    {s.deterministic && <span className="sim-step-determ">✓</span>}
                  </div>
                  <div className="sim-step-body">
                    <span className="sim-step-action">{currencyName(s.action, lang)}</span>
                    <span className="sim-step-qty">×{s.quantity.toFixed(1)}</span>
                  </div>
                  <div className="sim-step-note">{t(s.noteKey, lang, { gen: s.gen ? t(s.gen === 'prefix' ? 'mods.prefix' : 'mods.suffix', lang) : '', weight: s.weight ?? '' })}</div>
                </div>
              ))}
            </div>

            {/* 通货消耗 + 物价 */}
            {Object.keys(plan.currency).length > 0 && (<>
              <div className="sim-section-head">{t('craftsim.costBreakdown', lang)}</div>
              <div className="sim-cur-table">
                <div className="sim-cur-head"><span>{t('craftsim.currency', lang)}</span><span>{t('craftsim.avgUse', lang)}</span><span>{t('craftsim.subtotal', lang)}</span></div>
                {Object.entries(plan.currency).map(([name, n]) => { const p = prices[name]; return (
                  <div key={name} className="sim-cur-row">
                    <span className="sim-cur-name">{currencyName(name, lang)}</span>
                    <span>{n.toFixed(2)}</span>
                    <span className={p == null ? 'sim-noprice' : ''}>{p == null ? t('craftsim.noPrice', lang) : formatPrice(n * p, divine)}</span>
                  </div>
                )})}
              </div>
              <div className="sim-total"><span>{t('craftsim.totalCost', lang)}</span><b>{cost ? formatPrice(cost.total, divine) : '—'}</b></div>
            </>)}
            <div className="sim-note">{t('craftsim.note2', lang)}</div>
          </>
        )}
      </aside>
    </div>
  )
}
