/**
 * 模拟做装：左侧按基底/类别列出可选词缀（点击词条切换目标，默认 T1，可标记底材词缀）；
 * 词缀身份名统一用 groupTitle（组内首条三语文本 modTemplate 归一为 #，与词缀库一致；无 statId 复合词缀不再暴露具体数值区间）；
 * 右侧「自动做装方案」基于真实词缀权重的精确概率求解（happy-path 状态搜索，参考 pyoe2-craftpath）。
 * 护甲类基底按 力量/敏捷/智慧 属性类别筛选词缀池（避免护甲基底误出闪避/能量护盾）。
 * author: wangjie
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  craftClassByCode, CRAFT_GROUPS, groupByMod, modKey, weightsBaseFor, weightFor, tagFor, targetsConflict, groupTitle, currencyName, currencyMeta, essenceModsFor, modText,
  variantsFor, isArmourVariantClass, categoryDefSet, filterModsByCategory, variantShortLabel, groupStripsBasePrefix, classLabel, type CraftClass, type CraftMod, type EssenceMod
} from '../modifier/craft'
import { tagLabel, TAG_LABELS } from '../modifier/labels'
import { currencyIconSrc } from '../lib/icon'
import type { DisplayLang } from '../modifier/match'
import {
  analyzeTargets, craftFeasibility, mdpCostItems,
  type CraftAffixInstance, type CraftItemState, type CraftRoutePools, type Gen, type MdpAction, type MdpExplain, type MdpPlan, type SolEssence, type SolMod, type SolSocket, type StructuredEffect, type TargetAffixSpec
} from '@shared/craft-solver'
import { formatPrice } from '@shared/prices'
import { useAppStore } from '../store'
import { t } from '../i18n'

/**
 * 可禁用的通货/预兆（英文名为准，与 mdpCostItems 产出一致；显示中文名走 currencyName）。
 * 默认全启用；勾选即从求解动作图中剔除命中该通货的全部动作。清单静态定义、覆盖主要可禁项。
 */
const DISABLE_OPTIONS: string[] = [
  "Hinekora's Lock",
  'Omen of Sinistral Exaltation', 'Omen of Dextral Exaltation',
  'Omen of Greater Exaltation', 'Omen of Homogenising Exaltation',
  'Omen of Sinistral Erasure', 'Omen of Dextral Erasure', 'Omen of Whittling',
  'Omen of Sinistral Annulment', 'Omen of Dextral Annulment', 'Omen of Greater Annulment',
  'Omen of Sinistral Coronation', 'Omen of Dextral Coronation', 'Omen of Homogenising Coronation',
  'Omen of Sinistral Alchemy', 'Omen of Dextral Alchemy',
  'Omen of Sinistral Necromancy', 'Omen of Dextral Necromancy',
  'Omen of Abyssal Echoes',
  'Greater Exalted Orb', 'Perfect Exalted Orb',
  'Greater Chaos Orb', 'Perfect Chaos Orb',
  'Fracturing Orb', "Serle's Triumph", "Astrid's Creativity",
]
const DISABLE_KEY = 'craftsim.disabled'

// 结构化效果 → 一行小字(删/加/占槽);文案在视图层拼、遵守金色纪律(仅取文字系颜色)。
// 具体条目与数值由物品类型词缀池在求解期决定,这里只表述池过滤器语义。
const EFX_SIDE: Record<DisplayLang, Record<string, string>> = {
  cn: { prefix: '前缀', suffix: '后缀', random: '随机', both: '双侧', whittle: '最低档' },
  tw: { prefix: '前綴', suffix: '後綴', random: '隨機', both: '雙側', whittle: '最低檔' },
  en: { prefix: 'prefix', suffix: 'suffix', random: 'random', both: 'both', whittle: 'lowest' },
}
const EFX_SLOT: Record<DisplayLang, Record<string, string>> = {
  cn: { crafted: '占工艺槽', desecrated: '占亵渎槽', fracture: '裂界锁定', socket: '镶嵌', capSuffix: '后缀上限+1', capCrafted: '工艺上限+1' },
  tw: { crafted: '占工藝槽', desecrated: '占褻瀆槽', fracture: '裂界鎖定', socket: '鑲嵌', capSuffix: '後綴上限+1', capCrafted: '工藝上限+1' },
  en: { crafted: 'crafted slot', desecrated: 'desecrated slot', fracture: 'fractured', socket: 'socket', capSuffix: '+1 suffix cap', capCrafted: '+1 crafted cap' },
}
function effectText(eff: StructuredEffect | undefined, lang: DisplayLang): string {
  if (!eff) return ''
  const side = EFX_SIDE[lang]
  const parts: string[] = []
  if (eff.setRarity) parts.push(lang === 'en' ? `to ${eff.setRarity}` : `转为${eff.setRarity === 'magic' ? (lang === 'tw' ? '魔法' : '魔法') : '稀有'}`)
  if (eff.removed) parts.push(lang === 'en' ? `remove ${eff.removed.count} ${side[eff.removed.side]}` : `删${eff.removed.count}条${side[eff.removed.side]}词`)
  if (eff.added) {
    const q: string[] = []
    if (eff.added.minFloor) q.push(lang === 'en' ? `ilvl≥${eff.added.minFloor}` : `≥ilvl${eff.added.minFloor}池`)
    if (eff.added.homogenising) q.push(lang === 'en' ? 'same-tag' : '同tag')
    if (eff.added.guaranteedTargetId) q.push(lang === 'en' ? 'guaranteed' : '保证命中')
    const tail = q.length ? `(${q.join('/')})` : ''
    parts.push((lang === 'en' ? `add ${eff.added.count} ${side[eff.added.side]}` : `加${eff.added.count}条${side[eff.added.side]}词`) + tail)
  }
  if (eff.slots?.length) for (const sl of eff.slots) parts.push(EFX_SLOT[lang][sl] ?? sl)
  return parts.join(' · ')
}

// 重新按 family 推导 T 阶：同 family 按 ilvl 降序连续编号 1..N（修正合并 family 导致的非连续/错误 T 阶）
function reTierMods(mods: CraftMod[]): CraftMod[] {
  const byKey = new Map<string, CraftMod[]>()
  for (const m of mods) { const k = modKey(m); const l = byKey.get(k); if (l) l.push(m); else byKey.set(k, [m]) }
  const out: CraftMod[] = []
  for (const list of byKey.values()) {
    [...list].sort((a, b) => b.ilvl - a.ilvl || b.weight - a.weight).forEach((m, i) => out.push({ ...m, tier: i + 1 }))
  }
  return out
}
function filteredClass(cls: CraftClass, category: string | null): CraftClass {
  // 防具族按选中变体的属性类别过滤防御词缀；其余类目 category 恒为 null（不过滤）
  const allowed = isArmourVariantClass(cls.code) ? categoryDefSet(category) : null
  const f = (mods: CraftMod[]): CraftMod[] => reTierMods(allowed ? filterModsByCategory(mods, allowed) : mods)
  return {
    ...cls,
    prefix: f(cls.prefix), suffix: f(cls.suffix),
    desecrated: { prefix: f(cls.desecrated.prefix), suffix: f(cls.desecrated.suffix) }
  }
}

const essenceRoot = (name: string): string => name.replace(/^(Lesser|Greater|Perfect)\s+/i, '').trim()

/**
 * 类目是否有可信权重数据:craft-weights(社区分基底表)命中任意一条,或 craft.json 的 poe2db
 * DropChance 存在真实分布(distinct>1)。匕首/爪/剑/斧/珠宝全 DC=1、药剂/护符/圣物全 0 属
 * 占位无数据 → 求解按全部词缀等权重算,UI 不再显示权重数字(用户约定 2026-07-02)。
 */
function classHasWeightData(cls: CraftClass, weightsBase: string | null): boolean {
  if (weightsBase && (['prefix', 'suffix'] as const).some((gen) => cls[gen].some((x) => weightFor(weightsBase, gen, x.textEn, x.tier) != null))) return true
  return new Set([...cls.prefix, ...cls.suffix].map((x) => x.weight)).size > 1
}

/**
 * 全阶统一权重（设计 §23 定案，推翻 §20 求和）：取该词缀全部 T 阶的 weightFor(真实社区权重) ?? m.weight；
 * 各阶权重全部相同 → 返回该权重值（卡片显示该数字）；存在差异 → 返回 null（卡片不显示数字，
 * 逐阶差异到 T 阶 tip 权重列查看）。空池亦返回 null。
 */
function affixWeightUniform(base: string | null, gen: Gen, mods: CraftMod[]): number | null {
  if (!mods.length) return null
  let first: number | null = null
  for (const m of mods) {
    const w = weightFor(base, gen, m.textEn, m.tier) ?? m.weight
    if (first === null) first = w
    else if (w !== first) return null
  }
  return first
}

function solverPools(cls: CraftClass, weightsBase: string | null, weighted: boolean): CraftRoutePools {
  const w = (gen: Gen, x: CraftMod): number => (weighted ? weightFor(weightsBase, gen, x.textEn, x.tier) ?? x.weight : 1)
  const norm = (gen: Gen): SolMod[] => (gen === 'prefix' ? cls.prefix : cls.suffix).map((x) => ({ statId: modKey(x), family: x.family, gen, tier: x.tier, ilvl: x.ilvl, weight: w(gen, x), tags: tagFor(x.statId, x.family) }))
  const desec = (gen: Gen): SolMod[] => (gen === 'prefix' ? cls.desecrated.prefix : cls.desecrated.suffix).map((x) => ({ statId: modKey(x), family: x.family, gen, tier: x.tier, ilvl: x.ilvl, weight: w(gen, x), tags: tagFor(x.statId, x.family), name: x.name }))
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


const tiersFor = (mods: CraftMod[]): number[] => [...new Set(mods.map((m) => m.tier))].sort((a, b) => a - b)

interface FamInfo { key: string; gen: Gen; family: string; statId: string; mods: CraftMod[]; label: string; bestTier: number; hasEssence: boolean; hasDesec: boolean; desecOnly: boolean; essTier: Map<number, string>; desTier: Set<number> }

function buildStart(code: string, itemLevel: number, existing: CraftAffixInstance[]): CraftItemState {
  const prefix = existing.filter((a) => a.gen === 'prefix')
  const suffix = existing.filter((a) => a.gen === 'suffix')
  const n = prefix.length + suffix.length
  const rarity: CraftItemState['rarity'] = n === 0 ? 'normal' : (prefix.length <= 1 && suffix.length <= 1 && n <= 2 ? 'magic' : 'rare')
  return { baseCode: code, itemLevel, rarity, corrupted: false, prefix, suffix, sockets: [], craftedUsed: false, desecratedUsed: false }
}

const ILVL_PRESETS = [70, 75, 80, 81, 82]

/**
 * 通用轻量 hover-tip（设计 §24.3）：包裹任意子元素，悬停在其上方弹出 .cs2-tip 深色面板浮层。
 * 纯 CSS hover 显隐（见 craftsim.css .cs2-hint / .cs2-hint-tip），替代原生 title——底材按钮、
 * tag chip 共用。浮层 position:absolute 上方弹出、水平居中限宽防溢出，与游戏风格金框 tip（§17）无关。
 * author: wangjie
 */
function HintTip({ tip, children }: { tip: string; children: React.ReactNode }): JSX.Element {
  return (
    <span className="cs2-hint">
      {children}
      <span className="cs2-tip cs2-hint-tip" role="tooltip">{tip}</span>
    </span>
  )
}

/** 精髓保证词缀文本：当前语言 textCn/textTw 回退 textEn */
const essenceModText = (m: EssenceMod, lang: DisplayLang): string =>
  (lang === 'tw' ? m.textTw : lang === 'cn' ? m.textCn : null) ?? m.textEn

/**
 * 通货 chip：图标 + 当前语言通货名（×n 可选）；hover（图标或名字）弹仿游戏内 tooltip。
 * tip 结构：头部名称条（通货金居中）→ 分隔线 → 通用表述（currency_effect 当前语言，灰白居中）
 * → 精髓命中时逐条追加「前缀/后缀 + 该基底保证词缀文本」（魔法蓝，textCn/textTw 回退 textEn）。
 * 无表述且非精髓时 tip 仅名称头部。图标精确匹配 currencyMeta，缺失优雅降级（不显示图标）。
 */
export function CurrencyChip({ en, count, lang, noTip, classCode }: { en: string; count?: number; lang: DisplayLang; noTip?: boolean; classCode?: string }): JSX.Element {
  const meta = currencyMeta(en)
  const name = currencyName(en, lang)
  const src = currencyIconSrc(meta.image)
  const eff = meta.effect
  const effText = eff ? (lang === 'tw' ? eff.tw : lang === 'cn' ? eff.cn : eff.en) ?? eff.en : null
  // 精髓命中：按当前基底与通货名（=精髓名）取具体保证词缀（同名前后缀两条都列）
  const essMods = classCode ? essenceModsFor(classCode, en) : []
  const showCount = count != null && count > 1.05
  return (
    <span className={`cs2-cur-chip${noTip ? ' no-tip' : ''}`}>
      {src && <img className="cs2-cur-chip-icon" src={src} alt="" loading="lazy" />}
      <span className="cs2-cur-chip-name">{name}</span>
      {showCount && <span className="cs2-cur-chip-x">×{count!.toFixed(1)}</span>}
      {!noTip && (
        <span className="cs2-tip cs2-cur-chip-tip">
          <span className="cs2-tip-head">{name}</span>
          {(effText || essMods.length > 0) && <span className="cs2-tip-sep" />}
          {effText && <span className="cs2-tip-effect">{effText}</span>}
          {essMods.map((m, i) => (
            <span key={i} className="cs2-tip-essmod">
              <b>{t(m.gen === 'prefix' ? 'mods.prefix' : 'mods.suffix', lang)}</b>
              <span>{essenceModText(m, lang)}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  )
}

/** 阶段候选词缀组（P1 展开清单）：share=真实权重占比,tiers=当前物等可出的 T 阶 */
interface RailPoolGroup { key: string; label: string; gen: Gen; share: number; tiers: number[] }
interface RailPool { guaranteed: string | null; groups: RailPoolGroup[] }

/**
 * 过程详解单轨图（方案可视化 P0）：按最优策略聚合的阶段卡沿竖直金色主轨排列。
 * 数据是 worker 回传的 MdpExplain（阶段=同类动作循环,含全部概率质量,不再只画最幸运主线）。
 * 结果分布四色恒定语义：绿=推进 / 灰=原地循环(自环+同阶段侧移) / 金=转入其他同层阶段 / 红=回退；
 * 回退用左侧红色虚线车道画回目标阶段（SVG overlay,行位置 useLayoutEffect 量取）。
 * 点阶段卡展开：效果小字（池过滤语义）+ 进入该阶段时各目标已命中概率 + 候选词缀清单（P1,
 * candidatesFor 由父组件按 effect 池过滤器现算）；hover 回退徽标联动高亮左侧车道与目标阶段卡（P1）。
 * author: wangjie
 */
export function CraftExplainRail({ explain, targets, lang, priced, divine, classCode, candidatesFor }: {
  explain: MdpExplain
  targets: TargetAffixSpec[]
  lang: DisplayLang
  priced: boolean
  divine: number
  classCode: string
  candidatesFor: (eff: StructuredEffect) => RailPool
}): JSX.Element {
  // autosim 截图驱动时默认展开首阶段,让候选清单/命中率入镜
  const [open, setOpen] = useState<Set<number>>(() => (new URLSearchParams(window.location.search).get('autosim') === '1' ? new Set([0]) : new Set()))
  // hover 回退徽标 → 高亮对应车道与目标阶段卡;键 = `${源阶段}>${目标阶段}`
  const [backHl, setBackHl] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [geom, setGeom] = useState<{ ys: number[]; goalY: number; h: number } | null>(null)
  // 行锚点量取：阶段卡圆点锚在卡头（offsetTop+15），完成卡锚在垂直中心；展开/语言变化后重量
  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const cards = Array.from(el.querySelectorAll<HTMLElement>('[data-rail-card]'))
    const goal = el.querySelector<HTMLElement>('[data-rail-goal]')
    setGeom({
      ys: cards.map((c) => c.offsetTop + 15),
      goalY: goal ? goal.offsetTop + goal.offsetHeight / 2 : 0,
      h: el.scrollHeight,
    })
  }, [explain, open, lang])
  const pct = (p: number): string => (p >= 0.995 ? '100%' : p < 0.01 ? '<1%' : `${Math.round(p * 100)}%`)
  const fmtN = (v: number): string => (v >= 9.95 ? String(Math.round(v)) : v.toFixed(1))
  const fmtCost = (v: number): string => (priced ? formatPrice(v, divine) : t('craftsim.expectedOps', lang, { n: fmtN(v) }))
  const stageName = (i: number): string => (i < 0 ? t('craftsim.rail.toGoal', lang) : t('craftsim.rail.stageN', lang, { n: i + 1 }))
  const toggle = (i: number): void => setOpen((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n })
  const SHOW_P = 0.005 // 分支展示阈值：<0.5% 的链接不上卡（分布条仍含全部质量）
  return (
    <div className="cs2-rail" ref={wrapRef} data-testid="explain-rail">
      {geom && (
        <svg className="cs2-rail-overlay" width={34} height={geom.h} aria-hidden="true">
          <defs>
            <marker id="cs2-rail-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M0,0L10,5L0,10z" fill="var(--danger)" />
            </marker>
          </defs>
          {geom.ys.length > 0 && <line x1={24} y1={geom.ys[0]} x2={24} y2={geom.goalY} stroke="var(--gold-line)" strokeWidth={2} />}
          {explain.stages.map((st, i) =>
            st.backwardTo.filter((l) => l.to >= 0 && l.prob >= SHOW_P).map((l, k) => {
              const x = 10 - k * 6
              const y1 = geom.ys[i]
              const y2 = geom.ys[l.to]
              const key = `${i}>${l.to}`
              return (
                <path key={key} d={`M 24 ${y1} H ${x + 4} Q ${x} ${y1} ${x} ${y1 - 8} V ${y2 + 8} Q ${x} ${y2} ${x + 4} ${y2} H 19`}
                  fill="none" stroke="var(--danger)" strokeWidth={backHl === key ? 2.4 : 1.4} strokeDasharray="5 4"
                  opacity={backHl && backHl !== key ? 0.3 : 1} markerEnd="url(#cs2-rail-arrow)" />
              )
            })
          )}
          {geom.ys.map((y, i) => <circle key={i} cx={24} cy={y} r={4} fill="var(--surface)" stroke="var(--gold)" strokeWidth={2} />)}
          <circle cx={24} cy={geom.goalY} r={5} fill="var(--success)" stroke="var(--craft-des-line)" strokeWidth={2} />
        </svg>
      )}
      {explain.stages.map((st, i) => {
        const efx = effectText(st.effect, lang)
        const hlTarget = backHl != null && backHl.endsWith(`>${i}`)
        return (
          <div key={i} className={`cs2-rail-card${hlTarget ? ' back-hl' : ''}`} data-rail-card role="button" aria-expanded={open.has(i)} onClick={() => toggle(i)}>
            <div className="cs2-rail-head">
              <span className="cs2-rail-stage-n">{t('craftsim.rail.stageN', lang, { n: i + 1 })}</span>
              {st.gen && <i className={`cs2-step-side ${st.gen}`}>{t(st.gen === 'prefix' ? 'mods.prefix' : 'mods.suffix', lang)}</i>}
              <span className="cs2-rail-chips">
                {st.costItems.map((it, k) => (
                  <span key={k} className="cs2-cur-chips-item">
                    {k > 0 && <span className="cs2-cur-plus">+</span>}
                    <CurrencyChip en={it.currency} count={it.count} lang={lang} classCode={classCode} />
                  </span>
                ))}
              </span>
              <span className="cs2-rail-uses">{t('craftsim.rail.uses', lang, { n: fmtN(st.uses) })}</span>
              <span className="cs2-rail-cost">{fmtCost(st.cost)}</span>
            </div>
            <div className="cs2-rail-bar" aria-hidden="true">
              {st.outcome.forward > 0 && <i className="fwd" style={{ width: `${st.outcome.forward * 100}%` }} />}
              {st.outcome.stay > 0 && <i className="stay" style={{ width: `${st.outcome.stay * 100}%` }} />}
              {st.outcome.lateral > 0 && <i className="lat" style={{ width: `${st.outcome.lateral * 100}%` }} />}
              {st.outcome.backward > 0 && <i className="back" style={{ width: `${st.outcome.backward * 100}%` }} />}
            </div>
            <div className="cs2-rail-out">
              {st.forwardTo.filter((l) => l.prob >= SHOW_P).slice(0, 3).map((l) => (
                <span key={`f${l.to}`} className="fwd">{pct(l.prob)} {t('craftsim.rail.forward', lang)}→{stageName(l.to)}</span>
              ))}
              {st.outcome.stay >= SHOW_P && <span className="stay">↻ {pct(st.outcome.stay)} {t('craftsim.rail.stay', lang)}</span>}
              {st.lateralTo.filter((l) => l.prob >= SHOW_P).slice(0, 3).map((l) => (
                <span key={`l${l.to}`} className="lat">{pct(l.prob)} {t('craftsim.rail.lateral', lang)}{stageName(l.to)}</span>
              ))}
              {st.backwardTo.filter((l) => l.prob >= SHOW_P).slice(0, 3).map((l) => (
                <span key={`b${l.to}`} className="back" onMouseEnter={() => l.to >= 0 && setBackHl(`${i}>${l.to}`)} onMouseLeave={() => setBackHl(null)}>
                  {pct(l.prob)} {t('craftsim.rail.backward', lang)}{stageName(l.to)}
                </span>
              ))}
            </div>
            {open.has(i) && (
              <div className="cs2-rail-detail">
                {efx && <div className="cs2-rail-effect">{efx}</div>}
                <div className="cs2-rail-hitlabel">{t('craftsim.rail.hitRates', lang)}</div>
                <div className="cs2-rail-hits">
                  {targets.map((tg, k) => {
                    const r = st.targetHitRates[k] ?? 0
                    return <span key={tg.targetId} className={`cs2-rail-hit${r >= 0.5 ? ' on' : ''}`}>{tg.label} {pct(r)}</span>
                  })}
                </div>
                {(() => {
                  const pool = candidatesFor(st.effect)
                  if (!pool.guaranteed && pool.groups.length === 0) return null
                  const share = (v: number): string => (v >= 0.095 ? `${Math.round(v * 100)}%` : v >= 0.001 ? `${(v * 100).toFixed(1)}%` : '<0.1%')
                  return (
                    <>
                      <div className="cs2-rail-hitlabel">
                        {t('craftsim.rail.pool', lang)}
                        {st.effect.added?.homogenising ? ` · ${t('craftsim.rail.homog', lang)}` : ''}
                      </div>
                      {pool.guaranteed ? (
                        <div className="cs2-rail-pool" data-testid="rail-pool">
                          <div className="cs2-rail-pool-row guaranteed">
                            <span className="cs2-rail-pool-name">{pool.guaranteed}</span>
                            <span className="cs2-rail-pool-share">{t('craftsim.rail.guaranteed', lang)}</span>
                          </div>
                        </div>
                      ) : (
                        <div className="cs2-rail-pool" data-testid="rail-pool">
                          {pool.groups.slice(0, 12).map((g) => (
                            <div key={g.key} className={`cs2-rail-pool-row ${g.gen}`}>
                              <span className="cs2-rail-pool-name">{g.label}</span>
                              <span className="cs2-rail-pool-tiers">T{g.tiers[0]}{g.tiers.length > 1 ? `–T${g.tiers[g.tiers.length - 1]}` : ''}</span>
                              <span className="cs2-rail-pool-share">{share(g.share)}</span>
                            </div>
                          ))}
                          {pool.groups.length > 12 && <div className="cs2-rail-pool-more">{t('craftsim.rail.poolMore', lang, { n: pool.groups.length - 12 })}</div>}
                        </div>
                      )}
                    </>
                  )
                })()}
              </div>
            )}
          </div>
        )
      })}
      <div className="cs2-rail-goal" data-rail-goal>
        <span className="cs2-rail-goal-title">{t('craftsim.rail.goal', lang)}</span>
        <span className="cs2-rail-bill">
          {t('craftsim.rail.bill', lang)}
          {explain.bill.slice(0, 8).map((it) => (
            <CurrencyChip key={it.currency} en={it.currency} count={it.count} lang={lang} classCode={classCode} />
          ))}
        </span>
      </div>
      <div className="cs2-rail-legend">{t('craftsim.rail.legend', lang)}</div>
    </div>
  )
}

// 模块级暂存：离开"模拟做装"再回来时保留已选基底/变体类别/物等/目标/分类条折叠态（组件卸载不丢）
const persisted: { code: string | null; category: string | null; ilvl: number; rowTier: Record<string, number>; targetKeys: string[]; existingKeys: string[]; collapsed: boolean } =
  { code: null, category: null, ilvl: 82, rowTier: {}, targetKeys: [], existingKeys: [], collapsed: false }

/** 变体短名（§27 修订：纯文本无着色，字形本身表意）；非变体（category=null）渲染 null */
const VariantShort = ({ category, lang }: { category: string | null; lang: DisplayLang }): JSX.Element | null => {
  const label = variantShortLabel(category, lang)
  return label ? <span className="cs2-variant-short">{label}</span> : null
}

export function CraftSimView({ lang }: { lang: DisplayLang }): JSX.Element {
  const [code, setCode] = useState<string | null>(persisted.code)
  const [category, setCategory] = useState<string | null>(persisted.category)
  const [ilvl, setIlvl] = useState(persisted.ilvl)
  const [rowTier, setRowTier] = useState<Record<string, number>>(persisted.rowTier)
  const [targetKeys, setTargetKeys] = useState<string[]>(persisted.targetKeys)
  const [existingKeys, setExistingKeys] = useState<string[]>(persisted.existingKeys)
  // 分类条折叠态（设计 §25.3）：手动折叠/展开，随 persisted 存续（不自动折叠）
  const [collapsed, setCollapsed] = useState(persisted.collapsed)
  // 标签点击过滤（设计 §23）：多选 AND——词缀 cardTags 须含全部选中 tag 才显示；切基底重置
  const [tagFilter, setTagFilter] = useState<Set<string>>(new Set())
  useEffect(() => { persisted.code = code; persisted.category = category; persisted.ilvl = ilvl; persisted.rowTier = rowTier; persisted.targetKeys = targetKeys; persisted.existingKeys = existingKeys; persisted.collapsed = collapsed })

  const rawSel = code ? craftClassByCode.get(code) ?? null : null
  const sel = useMemo(() => (rawSel ? filteredClass(rawSel, category) : null), [rawSel, category])
  const weightsBase = useMemo(() => (rawSel ? weightsBaseFor(rawSel.code, category) : null), [rawSel, category])
  const weighted = useMemo(() => (sel ? classHasWeightData(sel, weightsBase) : true), [sel, weightsBase])
  const pools = useMemo(() => (sel ? solverPools(sel, weightsBase, weighted) : null), [sel, weightsBase, weighted])
  // 变体平铺后点变体即同时定 code+category，无独立第二步：选中基底即就绪
  const ready = !!sel

  // 基底名统一走 classLabel 收口点（EN 驼峰拆词在此生效，两视图/折叠摘要/变体前缀同源）
  const labelOf = (c: string): string => { const cl = craftClassByCode.get(c); return cl ? classLabel(cl, lang) : c }
  // 当前选中变体的显示名（分类条折叠摘要用）：基底名 + ·变体短名；折叠态无组上下文故保留基底名
  const selVariantLabel = useMemo((): JSX.Element => {
    if (!code) return <></>
    const base = labelOf(code)
    const short = isArmourVariantClass(code) && category ? <>·<VariantShort category={category} lang={lang} /></> : null
    return <>{base}{short}</>
  }, [code, category, lang])

  const famByKey = useMemo(() => {
    const m = new Map<string, FamInfo>()
    if (!sel || !ready) return m
    // 精华覆盖的 stat/family（普通精华 statId 直配，完美精华按同名词根回推 family）
    const statFamily = new Map<string, string>()
    for (const x of [...sel.prefix, ...sel.suffix]) if (x.statId) statFamily.set(x.statId, x.family)
    const rootFam = new Map<string, string>()
    for (const e of sel.essence) { if (e.statId && statFamily.has(e.statId)) rootFam.set(essenceRoot(e.essenceName), statFamily.get(e.statId)!) }
    const essStat = new Set<string>(); const essFam = new Set<string>()
    for (const e of sel.essence) { if (e.statId) essStat.add(e.statId); const f = rootFam.get(essenceRoot(e.essenceName)); if (f) essFam.add(f) }
    const desFam = new Set<string>([...sel.desecrated.prefix, ...sel.desecrated.suffix].map((x) => x.family))
    const hasEss = (statId: string, family: string): boolean => essStat.has(statId) || essFam.has(family)
    // 精华绑定到具体 T 阶：用精华产出的数值范围(textEn)精确匹配该 family 各阶
    const essTierOf = (statId: string, gen: Gen, mods: CraftMod[]): Map<number, string> => {
      const mm = new Map<number, string>()
      for (const e of sel.essence) { if (e.gen === gen && e.statId === statId) { const md = mods.find((x) => x.textEn === e.textEn); if (md) mm.set(md.tier, e.essenceName) } }
      return mm
    }
    // 渎灵可做的 T 阶：用渎灵池(textEn)匹配该 family 各阶
    const desTierOf = (statId: string, family: string, gen: Gen, mods: CraftMod[]): Set<number> => {
      const set = new Set<number>()
      const pool = gen === 'prefix' ? sel.desecrated.prefix : sel.desecrated.suffix
      for (const dm of pool) { if (dm.statId === statId || dm.family === family) { const md = mods.find((x) => x.textEn === dm.textEn); if (md) set.add(md.tier) } }
      return set
    }

    for (const gen of ['prefix', 'suffix'] as Gen[]) {
      for (const f of groupByMod(gen === 'prefix' ? sel.prefix : sel.suffix)) {
        const statId = f.statId ?? f.key
        m.set(`${gen}|${f.key}`, { key: `${gen}|${f.key}`, gen, family: f.family, statId, mods: f.mods, label: groupTitle(f.mods, lang), bestTier: tiersFor(f.mods)[0] ?? 1, hasEssence: hasEss(statId, f.family), hasDesec: desFam.has(f.family), desecOnly: false, essTier: essTierOf(statId, gen, f.mods), desTier: desTierOf(statId, f.family, gen, f.mods) })
      }
      // 亵渎独有词缀（普通池没有的）补进选择列表
      for (const f of groupByMod(gen === 'prefix' ? sel.desecrated.prefix : sel.desecrated.suffix)) {
        const statId = f.statId ?? f.key
        const key = `${gen}|${f.key}`
        const exist = m.get(key)
        if (exist) { exist.hasDesec = true; continue }
        m.set(key, { key, gen, family: f.family, statId, mods: f.mods, label: groupTitle(f.mods, lang), bestTier: tiersFor(f.mods)[0] ?? 1, hasEssence: hasEss(statId, f.family), hasDesec: true, desecOnly: true, essTier: essTierOf(statId, gen, f.mods), desTier: desTierOf(statId, f.family, gen, f.mods) })
      }
    }
    return m
  }, [sel, ready, lang])
  const preFams = useMemo(() => [...famByKey.values()].filter((f) => f.gen === 'prefix'), [famByKey])
  const sufFams = useMemo(() => [...famByKey.values()].filter((f) => f.gen === 'suffix'), [famByKey])
  const tierOf = (info: FamInfo): number => rowTier[info.key] ?? info.bestTier

  // 词缀标签 chips（设计 §21）：取该词缀 tag（真实 mod 的 statId 优先，family 兜底），
  // 只保留 TAG_LABELS 已映射的语义标签——未映射的多为内部机制标记（unveiled_mod/kurgal_mod/
  // *_abyss_* 等，英文原文对玩家无意义）或已被父标签覆盖的细分（physical_damage⊂physical+damage），
  // 一律隐藏以保持三语一致与卡片整洁。去重后按出现序最多取 4 个。
  const cardTags = (info: FamInfo): string[] => {
    const raw = tagFor(info.mods[0]?.statId ?? null, info.family) ?? []
    const out: string[] = []
    for (const tg of raw) {
      if (!(tg in TAG_LABELS)) continue
      if (!out.includes(tg)) out.push(tg)
      if (out.length >= 4) break
    }
    return out
  }
  // 点击卡片 tag chip：toggle 进/出过滤集合（阻止冒泡，不触发卡片选目标）
  const toggleTag = (tg: string): void => setTagFilter((s) => { const n = new Set(s); n.has(tg) ? n.delete(tg) : n.add(tg); return n })
  // AND 语义过滤：词缀 cardTags 须含全部选中 tag 才保留（激活集合为空时不过滤）
  const passTagFilter = (info: FamInfo): boolean => { if (!tagFilter.size) return true; const tags = new Set(cardTags(info)); for (const tg of tagFilter) if (!tags.has(tg)) return false; return true }
  const activeTags = [...tagFilter]

  const makeExisting = (info: FamInfo, tier: number): CraftAffixInstance => {
    const mod = info.mods.find((x) => x.tier === tier) ?? info.mods[0]
    return { instanceId: `exist-${info.key}`, statId: info.statId, family: info.family, gen: info.gen, tier, ilvl: mod.ilvl, weight: mod.weight, source: 'normal', fractured: false, crafted: false, corrupted: false, label: mod.textEn }
  }
  const targets = useMemo<TargetAffixSpec[]>(() => targetKeys.map((k): TargetAffixSpec | null => {
    const info = famByKey.get(k); if (!info) return null
    return { targetId: k, statId: info.statId, family: info.family, gen: info.gen, label: info.label, tier: { mode: 'minimum', tier: rowTier[k] ?? info.bestTier }, source: 'any', required: true }
  }).filter((x): x is TargetAffixSpec => !!x), [targetKeys, famByKey, rowTier])
  const existingAffixes = useMemo<CraftAffixInstance[]>(() => existingKeys.map((k) => { const info = famByKey.get(k); return info ? makeExisting(info, rowTier[k] ?? info.bestTier) : null }).filter((x): x is CraftAffixInstance => !!x), [existingKeys, famByKey, rowTier])
  const startState = useMemo(() => buildStart(sel?.code ?? '', ilvl, existingAffixes), [sel, ilvl, existingAffixes])

  const feasibility = useMemo(() => (pools && targets.length ? craftFeasibility(targets, pools, ilvl) : null), [pools, targets, ilvl])
  const exclusionReasons = useMemo(() => {
    const fams = targetKeys.map((k) => famByKey.get(k)).filter((x): x is FamInfo => !!x)
    const out: string[] = []
    for (let i = 0; i < fams.length; i++) for (let j = i + 1; j < fams.length; j++) {
      if (targetsConflict(fams[i].mods[0].textEn, fams[j].mods[0].textEn)) out.push(t('craftsim.exclusionConflict', lang, { a: fams[i].label, b: fams[j].label }))
    }
    return out
  }, [targetKeys, famByKey, lang])
  const analysis = useMemo(() => (targets.length ? analyzeTargets(startState, targets) : null), [startState, targets])
  const satisfiedIds = new Set(analysis?.satisfied.map((s) => s.targetId))

  // 禁用通货/预兆:默认全启用,选择持久化 localStorage;勾选变化即失效在途方案并透传 worker
  const [disabled, setDisabled] = useState<Set<string>>(() => {
    try { const raw = localStorage.getItem(DISABLE_KEY); return new Set(raw ? (JSON.parse(raw) as string[]) : []) } catch { return new Set() }
  })
  const [disableOpen, setDisableOpen] = useState(false)
  useEffect(() => { try { localStorage.setItem(DISABLE_KEY, JSON.stringify([...disabled])) } catch { /* localStorage 不可用时忽略 */ } }, [disabled])
  const toggleDisabled = (en: string): void => setDisabled((s) => { const n = new Set(s); n.has(en) ? n.delete(en) : n.add(en); return n })

  // 实时物价(崇高石计):模块内 useRef 缓存,4h 同步间隔内数据不变,不每次求解重复全量拉取
  const league = useAppStore((s) => s.league)
  const pricesRef = useRef<{ map: Record<string, number>; divine: number } | null>(null)
  const loadPrices = async (): Promise<{ map: Record<string, number>; divine: number } | null> => {
    if (pricesRef.current) return pricesRef.current
    try {
      const meta = await window.pot.prices.meta()
      const lg = meta.leagues.find((l) => l.value === league) ?? meta.leagues.find((l) => l.isCurrent) ?? meta.leagues[0]
      if (!lg) return null
      const results = await Promise.allSettled(meta.currency.map((c) => window.pot.prices.list(lg.value, 'currency', c.apiId)))
      const map: Record<string, number> = {}
      for (const r of results) if (r.status === 'fulfilled') for (const e of r.value.entries) if (e.name && e.currentPrice > 0) map[e.name] = e.currentPrice
      if (!Object.keys(map).length) return null
      pricesRef.current = { map, divine: lg.divinePrice }
      return pricesRef.current
    } catch { return null }
  }

  // 全枚举状态图 MDP(craft-mdp):按钮手动触发,求解跑在 Web Worker(复杂方案状态爆炸时不冻结主线程,可取消)
  // priced=有实时物价(expectedTotal 为崇高石期望成本);无价则单位成本(期望操作次数)。missing=缺价通货
  const [mdp, setMdp] = useState<{ tops: MdpPlan[]; priced: boolean; divine: number; missing: string[]; explain: MdpExplain | null } | 'unsolvable' | null>(null)
  const [computing, setComputing] = useState(false)
  const mdpWorker = useRef<Worker | null>(null)
  // 求解代 token + 重入 ref：取消/失效自增 token，在途调用（含 loadPrices 等待期，此时 worker 尚未创建、
  // terminate 打不断）落地前校验；computingRef 防同帧双击读到同一份陈旧 computing 双跑两个 worker
  const mdpRun = useRef(0)
  const computingRef = useRef(false)
  const cancelMdp = (): void => {
    mdpRun.current++
    mdpWorker.current?.terminate()
    mdpWorker.current = null
    computingRef.current = false
    setComputing(false)
  }
  // 选择/禁用变化即失效清空,并中止在途求解(旧结果对应旧输入)
  useEffect(() => { setMdp(null); cancelMdp() }, [pools, targets, startState, feasibility, disabled])
  // 切联盟同样失效:不同联盟的通货价与神圣石折价都不同,沿用旧物价缓存会让成本估算失真
  useEffect(() => { pricesRef.current = null; setMdp(null); cancelMdp() }, [league])
  useEffect(() => () => { mdpWorker.current?.terminate() }, [])
  const runMdp = async (): Promise<void> => {
    if (!pools || !targets.length || !feasibility?.legal || computingRef.current) return
    computingRef.current = true
    setComputing(true)
    const run = mdpRun.current
    const priceData = await loadPrices()
    if (run !== mdpRun.current) return // 价格加载期间已被取消/输入失效，不再起 worker
    const w = new Worker(new URL('../workers/mdp.worker.ts', import.meta.url), { type: 'module' })
    mdpWorker.current = w
    const finish = (result: { tops: MdpPlan[]; priced: boolean; divine: number; missing: string[]; explain: MdpExplain | null } | 'unsolvable'): void => {
      w.terminate()
      if (run !== mdpRun.current) return // 过期结果不落地（当前求解已被取消，状态由 cancelMdp 复位）
      mdpWorker.current = null
      computingRef.current = false
      setMdp(result)
      setComputing(false)
    }
    w.onmessage = (ev: MessageEvent<{ tops: MdpPlan[]; missingPrices: string[]; explain: MdpExplain | null } | { error: string }>): void => {
      if ('error' in ev.data) { console.error('[craft-mdp] 求解异常', ev.data.error); finish('unsolvable'); return }
      finish({ tops: ev.data.tops, priced: !!priceData, divine: priceData?.divine ?? 0, missing: ev.data.missingPrices, explain: ev.data.explain })
    }
    w.onerror = (e): void => { console.error('[craft-mdp] worker 异常', e); finish('unsolvable') }
    w.postMessage({ state: startState, targets, pools, prices: priceData?.map, disabled: [...disabled] })
  }
  // POT_SHOT 静默截图自动驱动(对齐 results 的 autosearch=1 先例):?autosim=1 时自动选基底、
  // 双侧各一条目标并触发求解,让"自动做装方案+过程详解"以真实求解结果入镜(截图等待用 POT_SHOT_WAIT 放宽)
  const autosim = useMemo(() => new URLSearchParams(window.location.search).get('autosim') === '1', [])
  useEffect(() => {
    if (autosim && !code) { setCode('Wand'); setCategory(null) }
  }, [autosim, code])
  useEffect(() => {
    if (!autosim || !ready || targetKeys.length) return
    const pick = (gen: Gen): FamInfo | undefined => [...famByKey.values()].find((f) => f.gen === gen && !f.desecOnly)
    const chosen = [pick('prefix'), pick('suffix')].filter((f): f is FamInfo => !!f)
    if (chosen.length) setTargetKeys(chosen.map((f) => f.key))
  }, [autosim, ready, famByKey, targetKeys])
  useEffect(() => {
    if (autosim && targets.length && feasibility?.legal && mdp === null && !computingRef.current) void runMdp()
  }, [autosim, targets, feasibility, mdp]) // runMdp 每渲染新建,不入依赖;以上收敛量足够触发一次
  useEffect(() => {
    // 截图驱动收尾:求解落地后滚到过程详解面板,让单轨图入镜
    if (autosim && mdp !== null && mdp !== 'unsolvable' && mdp.tops.length) requestAnimationFrame(() => document.querySelector('.cs2-rail-panel')?.scrollIntoView({ block: 'start' }))
  }, [autosim, mdp])

  // P1 候选词缀清单:按 effect.added 的池过滤语义现算该阶段可能出的词缀组。
  // side 定侧、minFloor 缩池下限、slots 含 desecrated 时切渎灵池、guaranteedTargetId 直出保证词;
  // 权重与求解同口径(weightFor 真实社区权重,weighted=false 类目等权);同化(homogenising)只标注不过滤
  // (锚定"现有词"的 tag 在抽象状态下不可知,过滤会假精确)。物等门槛 m.ilvl ≤ 当前物等。
  const railCandidates = (eff: StructuredEffect): RailPool => {
    if (!eff.added || !sel) return { guaranteed: null, groups: [] }
    if (eff.added.guaranteedTargetId) {
      const tgt = targets.find((x) => x.targetId === eff.added!.guaranteedTargetId)
      return { guaranteed: tgt?.label ?? null, groups: [] }
    }
    const desec = eff.slots?.includes('desecrated') ?? false
    const sides: Gen[] = eff.added.side === 'prefix' || eff.added.side === 'suffix' ? [eff.added.side] : ['prefix', 'suffix']
    const minFloor = eff.added.minFloor ?? 0
    const groups: RailPoolGroup[] = []
    let total = 0
    for (const gen of sides) {
      const rows = desec ? (gen === 'prefix' ? sel.desecrated.prefix : sel.desecrated.suffix) : gen === 'prefix' ? sel.prefix : sel.suffix
      for (const f of groupByMod(rows)) {
        const elig = f.mods.filter((m) => m.ilvl <= ilvl && m.ilvl >= minFloor)
        if (!elig.length) continue
        const w = elig.reduce((s, m) => s + (weighted ? weightFor(weightsBase, gen, m.textEn, m.tier) ?? m.weight : 1), 0)
        if (w <= 0) continue
        total += w
        groups.push({ key: `${gen}|${f.key}`, label: groupTitle(f.mods, lang), gen, share: w, tiers: [...new Set(elig.map((m) => m.tier))].sort((a, b) => a - b) })
      }
    }
    groups.sort((a, b) => b.share - a.share)
    return { guaranteed: null, groups: groups.map((g) => ({ ...g, share: g.share / total })) }
  }

  // 步骤标题 = 该动作的完整通货组合(崇高变体+定向/盛大/同化预兆、具体精髓/骨头名、期望数量)
  // 逐 cost item 渲染 chip：图标 + 当前语言通货名 ×n，hover 弹自定义 tooltip（通货名 + 游戏内表述）
  const actionChips = (a: MdpAction): JSX.Element => !pools ? <></> : (
    <>
      {mdpCostItems(a, targets, pools, code ?? '').map((it, i) => (
        <span key={i} className="cs2-cur-chips-item">
          {i > 0 && <span className="cs2-cur-plus">+</span>}
          <CurrencyChip en={it.currency} count={it.count} lang={lang} classCode={code ?? undefined} />
        </span>
      ))}
    </>
  )
  // 缺价通货名单(当前语言),这些通货未参与求解
  const missingNote = (missing: string[]): string =>
    t('craftsim.pricePartial', lang, { n: missing.length, names: missing.map((en) => currencyName(en, lang)).join(lang === 'en' ? ', ' : '、') })
  const toggleTarget = (info: FamInfo): void => setTargetKeys((ks) => ks.includes(info.key) ? ks.filter((k) => k !== info.key) : [...ks, info.key])
  const toggleExisting = (info: FamInfo): void => setExistingKeys((ks) => ks.includes(info.key) ? ks.filter((k) => k !== info.key) : [...ks, info.key])
  const selectTier = (info: FamInfo, tier: number): void => { setRowTier((m) => ({ ...m, [info.key]: tier })); setTargetKeys((ks) => ks.includes(info.key) ? ks : [...ks, info.key]) }
  const resetSel = (): void => { setTargetKeys([]); setExistingKeys([]); setRowTier({}); setTagFilter(new Set()) }
  // 点分类条变体按钮：同时定 code+category（防具族 category=变体属性；其余基底 null），并重置选择
  const pickVariant = (c: string, cat: string | null): void => { setCode(c); setCategory(cat); resetSel() }
  const renderAffix = (info: FamInfo): JSX.Element => {
    const isTarget = targetKeys.includes(info.key)
    const isExisting = existingKeys.includes(info.key)
    const done = satisfiedIds.has(info.key)
    const tiers = tiersFor(info.mods).filter((ti) => ti <= 4)
    const allTiers = tiersFor(info.mods)
    const modOf = (ti: number): CraftMod | undefined => info.mods.find((x) => x.tier === ti)
    const overLevel = (ti: number): boolean => (modOf(ti)?.ilvl ?? 0) > ilvl // 该 T 阶需要的等级超过当前基底物等
    const rowOver = isTarget && overLevel(tierOf(info))
    const stop = (e: React.MouseEvent): void => e.stopPropagation()
    return (
      <div key={info.key} className={`cs2-aff${isTarget ? ' target' : ''}${isExisting ? ' existing' : ''}${done ? ' done' : ''}${rowOver ? ' over' : ''}`} data-family={info.family} role="button" onClick={() => toggleTarget(info)} data-action="toggle-target">
        <div className="cs2-aff-r1">
          <span className="cs2-aff-name">{info.label}</span>
          <span className="cs2-aff-w">{(() => { const w = weighted ? affixWeightUniform(weightsBase, info.gen, info.mods) : null; return w != null ? w : '' })()}{done ? ' ✓' : ''}</span>
          <div className={`cs2-tip cs2-aff-tip${weighted ? ' has-w' : ''}`}>
            <div className="cs2-tip-title">{info.label}</div>
            <div className="cs2-tip-row cs2-tip-head"><b>{t('craftsim.tierCol', lang)}</b><i>{t('craftsim.reqLevel', lang)}</i>{weighted && <em>{t('craftsim.weightCol', lang)}</em>}<span>{t('craftsim.valueRange', lang)}</span></div>
            {allTiers.map((ti) => { const m = info.mods.find((x) => x.tier === ti); const et = info.essTier.get(ti); const dt = !et && info.desTier.has(ti); return (
              <div key={ti} className={`cs2-tip-row${et ? ' ess' : ''}${dt ? ' des' : ''}`}><b>T{ti}{et ? t('craftsim.badge.essShort', lang) : dt ? t('craftsim.badge.desShort', lang) : ''}</b><i className="cs2-tip-lvl">{m ? m.ilvl : ''}</i>{weighted && <em className="cs2-tip-w">{m ? weightFor(weightsBase, info.gen, m.textEn, m.tier) ?? m.weight : ''}</em>}<span>{m ? modText(m, lang) : ''}{et && <> · <CurrencyChip en={et} lang={lang} noTip /></>}</span></div>
            ) })}
          </div>
        </div>
        <div className="cs2-aff-r2">
          <HintTip tip={t('craftsim.existingTip', lang)}>
            <button type="button" className={`cs2-have-btn${isExisting ? ' active' : ''}`} onClick={(e) => { stop(e); toggleExisting(info) }} data-action="toggle-existing">{t('craftsim.existing', lang)}</button>
          </HintTip>
          {(() => { const tags = cardTags(info); return tags.length ? (
            <span className="cs2-aff-tags" data-testid="aff-tags">
              {tags.map((tg) => (
                <HintTip key={tg} tip={t('craftsim.tagFilterHint', lang)}>
                  <button type="button" className={`cs2-aff-tag${tagFilter.has(tg) ? ' active' : ''}`} data-tag={tg}
                    onClick={(e) => { stop(e); toggleTag(tg) }}>{tagLabel(tg, lang)}</button>
                </HintTip>
              ))}
            </span>
          ) : null })()}
          <div className="cs2-aff-tiers">
            {tiers.map((ti) => { const et = info.essTier.get(ti); const dt = !et && info.desTier.has(ti); return (
              <button key={ti} type="button" className={`cs2-tier-btn${isTarget && tierOf(info) === ti ? ' active' : ''}${overLevel(ti) ? ' over' : ''}${et ? ' ess' : ''}${dt ? ' des' : ''}`} data-tier={ti} onClick={(e) => { stop(e); selectTier(info, ti) }}>T{ti}{et ? t('craftsim.badge.essShort', lang) : dt ? t('craftsim.badge.desShort', lang) : ''}</button>
            ) })}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="cs2-layout cs2-layout-2">
      <div className="cs2-pick">
        <div className={`regex-panel cs2-setup${collapsed ? ' collapsed' : ''}`}>
          {/* 折叠/展开角按钮两态常驻同一枚绝对定位元素（不跳位）；仅文字/aria/data-action 随态切换 */}
          <button type="button" className="cs2-collapse-btn cs2-collapse-corner"
            data-action={collapsed ? 'expand-setup' : 'collapse-setup'}
            aria-label={collapsed ? t('craftsim.expandSetup', lang) : t('craftsim.collapseSetup', lang)}
            onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? t('craftsim.expandSetup', lang) : t('craftsim.collapseSetup', lang)}
          </button>
          {collapsed ? (
            // 折叠态：一行摘要（当前变体名 + 物等）；切换按钮为上方常驻角按钮
            <div className="cs2-setup-summary" data-testid="setup-summary">
              <span className="cs2-summary-base">{rawSel ? selVariantLabel : t('craftsim.pickBaseFirst', lang)}</span>
              {rawSel && <span className="cs2-summary-ilvl">{t('craftsim.ilvl', lang)} {ilvl}</span>}
            </div>
          ) : (
            <>
              <div className="cs2-base-groups">
                {CRAFT_GROUPS.map((g) => {
                    const codes = g.codes.filter((c) => craftClassByCode.has(c))
                    if (!codes.length) return null
                    // 单基底组（手套/护甲…）变体按钮去基底名前缀，只显着色短名；多基底组保留基底名（§27）
                    const stripPrefix = groupStripsBasePrefix(codes)
                    return (
                      <div key={g.group} className="cs2-base-group">
                        <span className="cs2-group-label">{t(`craftGroup.${g.group}`, lang)}</span>
                        <div className="cs2-btn-grid">
                          {codes.flatMap((c) => variantsFor(c).map((v) => {
                            const active = code === c && category === v.category
                            const showPrefix = !(stripPrefix && v.category)
                            return (
                              <button key={`${c}|${v.category ?? ''}`} type="button" className={`chip cs2-pick-btn${active ? ' active' : ''}${v.category ? ' cs2-variant-btn' : ''}`} aria-pressed={active} onClick={() => pickVariant(c, v.category)} data-base={c} data-cat={v.category ?? undefined}>
                                {showPrefix && labelOf(c)}{v.category && (showPrefix ? <>·<VariantShort category={v.category} lang={lang} /></> : <VariantShort category={v.category} lang={lang} />)}
                              </button>
                            )
                          }))}
                        </div>
                      </div>
                    )
                  })}
              </div>
              {/* 物等行与基底组同构：cs2-group-label 标签列 + cs2-btn-grid（放在 cs2-base-groups 之外，独立成行） */}
              <div className="cs2-base-group">
                <span className="cs2-group-label">{t('craftsim.ilvl', lang)}</span>
                <div className="cs2-btn-grid">
                  {ILVL_PRESETS.map((L) => (
                    <button key={L} type="button" className={`chip cs2-pick-btn${ilvl === L ? ' active' : ''}`} aria-pressed={ilvl === L} onClick={() => setIlvl(L)} data-ilvl={L}>{L}</button>
                  ))}
                  <input className="input cs2-ilvl" type="number" min={1} max={100} value={ilvl} onChange={(e) => setIlvl(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} />
                </div>
              </div>
            </>
          )}
        </div>

        <div className="regex-panel cs2-affpanel">
          <h4>{t('craftsim.pickAffix', lang)}</h4>
          {!rawSel ? <div className="regex-empty">{t('craftsim.pickBaseFirst', lang)}</div>
            : (() => {
              const prePre = preFams.filter(passTagFilter)
              const sufPre = sufFams.filter(passTagFilter)
              return (
              <>
                {activeTags.length > 0 && (
                  <div className="cs2-tag-filterbar" data-testid="tag-filterbar">
                    {activeTags.map((tg) => (
                      <button key={tg} type="button" className="cs2-tag-filter" data-tag={tg} onClick={() => toggleTag(tg)}>
                        {tagLabel(tg, lang)}<span className="cs2-tag-filter-x">×</span>
                      </button>
                    ))}
                    <button type="button" className="cs2-tag-clear" data-action="clear-tags" onClick={() => setTagFilter(new Set())}>{t('craftsim.clearTagFilter', lang)}</button>
                  </div>
                )}
                <div className="cs2-aff-cols">
                  <div className="cs2-aff-col">
                    <h5 className="craft-col-head prefix">{t('mods.prefix', lang)}<i>{prePre.length}</i></h5>
                    <div className="cs2-aff-list">{prePre.map(renderAffix)}</div>
                  </div>
                  <div className="cs2-aff-col">
                    <h5 className="craft-col-head suffix">{t('mods.suffix', lang)}<i>{sufPre.length}</i></h5>
                    <div className="cs2-aff-list">{sufPre.map(renderAffix)}</div>
                  </div>
                </div>
              </>
            ) })()}
        </div>
      </div>

      <div className="cs2-plancol">
        <div className="regex-panel">
          <h4>{t('craftsim.autoPlan', lang)}</h4>
          <div className={`cs2-weightnote${weighted ? '' : ' warn'}`}>ⓘ {t(weighted ? 'craftsim.weightNote' : 'craftsim.equalWeightNote', lang)}</div>
          {targets.length === 0 ? <div className="regex-empty">{t('craftsim.noTargets', lang)}</div> : (
            <>
              <div className="cs2-chip-groups">
                {(['prefix', 'suffix'] as const).map((gen) => {
                  const chips = targets.filter((tg) => tg.gen === gen)
                  if (!chips.length) return null
                  return (
                    <div key={gen} className={`cs2-chip-group ${gen}`}>
                      <span className="cs2-chip-grouplabel">{t(gen === 'prefix' ? 'mods.prefix' : 'mods.suffix', lang)}<i>{chips.length}</i></span>
                      <div className="cs2-target-chips">
                        {chips.map((tg) => (
                          <span key={tg.targetId} className={`cs2-chip ${tg.gen}${satisfiedIds.has(tg.targetId) ? ' done' : ''}`}>
                            {tg.label} <b>T≤{tg.tier.tier}</b>
                            <button type="button" className="cs2-chip-x" aria-label="remove" onClick={() => setTargetKeys((ks) => ks.filter((k) => k !== tg.targetId))}>×</button>
                          </span>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>

              {(feasibility && !feasibility.legal ? feasibility.reasons : []).concat(exclusionReasons).length > 0 ? (
                <div className="cs2-illegal" data-illegal>
                  <div className="cs2-illegal-head">{t('craftsim.illegalTitle', lang)}</div>
                  {(feasibility && !feasibility.legal ? feasibility.reasons : []).concat(exclusionReasons).map((r) => <div key={r} className="cs2-illegal-row">{r}</div>)}
                </div>
              ) : mdp === 'unsolvable' || (mdp !== null && !mdp.tops.length) ? (
                <>
                  <div className="cs2-warn">{t('craftsim.noRoute', lang)}</div>
                  {mdp !== 'unsolvable' && mdp.missing.length > 0 && <div className="cs2-pricenote">{missingNote(mdp.missing)}</div>}
                </>
              ) : mdp === null ? (
                <button type="button" className="cs2-compute-btn" onClick={computing ? cancelMdp : runMdp} data-action="compute-mdp">
                  {computing ? t('craftsim.computingCancel', lang) : t('craftsim.compute', lang)}
                </button>
              ) : (
                <>
                  <div className="cs2-pricenote">
                    {mdp.priced
                      ? (mdp.missing.length ? missingNote(mdp.missing) : t('craftsim.priceOn', lang))
                      : t('craftsim.priceOff', lang)}
                  </div>
                  {mdp.tops.map((tp, ti) => (
                    <div key={ti} className={`cs2-manual cs2-mdp${ti === 0 ? ' best' : ''}`}>
                      <div className="cs2-stable-head">
                        <span className="cs2-stable-title">{ti === 0 ? t('craftsim.mdpTitle', lang) : t('craftsim.planN', lang, { n: ti + 1 })}</span>
                        <span className="cs2-stable-cost">{tp.expectedTotal > 0 ? (mdp.priced ? formatPrice(tp.expectedTotal, mdp.divine) : t('craftsim.expectedOps', lang, { n: tp.expectedTotal.toFixed(1) })) : '—'}</span>
                      </div>
                      <div className="cs2-msteps">
                        {tp.steps.map((s, i) => {
                          const efx = effectText(s.effect, lang)
                          return (
                            <div key={i} className={`cs2-mstep ${s.action.gen ?? ''}`}>
                              <div className="cs2-mstep-head">
                                <span className="cs2-mstep-n">{t('craftsim.manual.stepN', lang, { n: i + 1 })}</span>
                                {s.action.gen && <i className={`cs2-step-side ${s.action.gen}`}>{t(s.action.gen === 'prefix' ? 'mods.prefix' : 'mods.suffix', lang)}</i>}
                                <span className="cs2-mstep-title">{actionChips(s.action)}</span>
                                <span className={`cs2-mstep-odds${s.forwardProb >= 0.999 ? ' certain' : ''}`}>{s.forwardProb >= 0.999 ? t('craftsim.certain', lang) : `${Math.round(s.forwardProb * 100)}%`}</span>
                              </div>
                              {efx && <div className="cs2-mstep-effect">{efx}</div>}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                  <button type="button" className="cs2-compute-btn cs2-recompute" onClick={computing ? cancelMdp : runMdp} data-action="compute-mdp">
                    {computing ? t('craftsim.computingCancel', lang) : t('craftsim.recompute', lang)}
                  </button>
                </>
              )}
            </>
          )}
        </div>

        {mdp !== null && mdp !== 'unsolvable' && mdp.explain && mdp.explain.stages.length > 0 && (
          <div className="regex-panel cs2-rail-panel">
            <h4>{t('craftsim.rail.title', lang)}</h4>
            <div className="cs2-weightnote">ⓘ {t('craftsim.rail.note', lang)}</div>
            <CraftExplainRail explain={mdp.explain} targets={targets} lang={lang} priced={mdp.priced} divine={mdp.divine} classCode={code ?? ''} candidatesFor={railCandidates} />
          </div>
        )}

        <div className="regex-panel cs2-disable-panel">
          <button type="button" className="cs2-disable-head" aria-expanded={disableOpen} onClick={() => setDisableOpen(!disableOpen)} data-action="toggle-disable">
            <span className="cs2-disable-caret">{disableOpen ? '▾' : '▸'}</span>
            <span className="cs2-disable-title">{t('craftsim.disableTitle', lang)}</span>
            {disabled.size > 0 && <span className="cs2-disable-count">{t('craftsim.disableCount', lang, { n: disabled.size })}</span>}
          </button>
          {disableOpen && (
            <div className="cs2-disable-list" data-testid="disable-list">
              {DISABLE_OPTIONS.map((en) => (
                <label key={en} className={`cs2-disable-item${disabled.has(en) ? ' on' : ''}`}>
                  <input type="checkbox" checked={disabled.has(en)} onChange={() => toggleDisabled(en)} data-currency={en} />
                  <span>{currencyName(en, lang)}</span>
                </label>
              ))}
              {disabled.size > 0 && (
                <button type="button" className="cs2-disable-clear" onClick={() => setDisabled(new Set())} data-action="clear-disable">{t('craftsim.disableClear', lang)}</button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
