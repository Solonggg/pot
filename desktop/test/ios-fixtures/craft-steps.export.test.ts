/**
 * iOS 比对样例 craft-steps.json：桌面规则层（mdp/behaviors）单步转移分布，供 iOS 做装执行内核对拍。
 * 三个基底各定一组目标，从普通物品起按随机通货（不含预知、宏边通货）广度遍历抽象状态，
 * 每种动作变体取至多 2 个状态，导出该状态下的精确转移分布（抽象状态用 abstractSignature 表示）。
 * 只取工艺数 0、未镶 Serle/Astrid、分裂槽未被填充占用的状态，不取对魔法物品点金（桌面保留原词缀，游戏里重掷），
 * 避开两边口径已知不同的部分（见 iOS 做装模拟器 spec D9、D10）。
 * author: wangjie
 */
import { describe, it } from 'vitest'
import { effectiveDefSet, filterModsByCategory, modKey, tagFor, weightFor, weightsBaseFor, type CraftMod } from '@/modifier/craft'
import type { CraftRoutePools, SolMod, TargetAffixSpec } from '@shared/craft-solver'
import { abstractSignature, packState, type AbstractState } from '@shared/craft-solver/mdp/state'
import { enumerateActions, type MdpAction } from '@shared/craft-solver/mdp/actions'
import { lowThreshold, mergeTransitions, type MdpContext } from '@shared/craft-solver/mdp/transition'
import { transition } from '@shared/craft-solver/mdp/step'
import { initRenderer } from '../helpers/game-data'
import { EXPORT, writeFixture, type Case } from './fixture'

type Gen = 'prefix' | 'suffix'

/** 基底与目标：Warstaff 用 6T1 基准样本的目标，另两个取每侧权重最大的两个 T1 族（T2 以上即算命中） */
const BASES: { code: string; category: string | null; t1?: [Gen, string, string][] }[] = [
  {
    code: 'Warstaff', category: null, t1: [
      ['prefix', 'PhysicalDamage', 'Flaring'], ['prefix', 'LocalPhysicalDamagePercent', 'Merciless'],
      ['prefix', 'LocalIncreasedPhysicalDamagePercentAndAccuracyRating', "Dictator's"],
      ['suffix', 'CriticalStrikeMultiplier', 'of Destruction'], ['suffix', 'CriticalStrikeChanceIncrease', 'of Unmaking'],
      ['suffix', 'IncreaseSocketedGemLevel', 'of War']
    ]
  },
  { code: 'Ring', category: null },
  { code: 'Body Armour', category: 'str_dex' }
]
const ITEM_LEVEL = 82
const MAX_STATES = 4000
const PER_VARIANT = 2
const RANDOM_KINDS = new Set(['transmute', 'augment', 'regal', 'alchemy', 'exalt', 'chaos', 'annul', 'fracture'])

const actionKey = (a: MdpAction): string =>
  [a.kind, a.gen ?? '', a.minFloor ?? 0, a.greater ? 'G' : '', a.homogenising ? 'H' : '', a.removal ?? '', a.annulCount ?? ''].join('|')

const actionJson = (a: MdpAction): Record<string, unknown> => {
  const out: Record<string, unknown> = { kind: a.kind }
  for (const k of ['gen', 'minFloor', 'greater', 'homogenising', 'removal', 'annulCount'] as const) if (a[k] != null) out[k] = a[k]
  return out
}

/** 与 iOS 对拍口径一致的状态：无工艺词、未镶 Serle/Astrid、分裂只落在目标上 */
const comparable = (s: AbstractState): boolean =>
  s.craftedCount === 0 && !s.astridUsed && !s.serleUsed && (!s.fractureUsed || s.targetHits.includes('hit-fractured'))

describe.runIf(EXPORT)('iOS 比对样例 craft-steps', () => {
  it('导出 craft-steps.json', { timeout: 300000 }, async () => {
    const data = await initRenderer()
    const cases: Case[] = []
    for (const { code, category, t1 } of BASES) {
      const cls = data.craft.classes.find((c) => c.code === code)!
      const allowed = effectiveDefSet(code, category)
      const fit = (list: CraftMod[]): CraftMod[] => (allowed ? filterModsByCategory(list, allowed) : list)
      const wBase = weightsBaseFor(code, category)
      const sol = (list: CraftMod[], gen: Gen): SolMod[] =>
        fit(list).map((x) => ({ statId: modKey(x), family: x.family, gen, tier: x.tier, ilvl: x.ilvl, weight: weightFor(wBase, gen, x.textEn, x.tier) ?? x.weight, tags: tagFor(x.statId, x.family) }))
      const pools: CraftRoutePools = {
        normal: [...sol(cls.prefix, 'prefix'), ...sol(cls.suffix, 'suffix')],
        desecrated: [...sol(cls.desecrated.prefix, 'prefix'), ...sol(cls.desecrated.suffix, 'suffix')],
        essence: [],
        socket: []
      }
      const target = (m: SolMod, tier: TargetAffixSpec['tier']): TargetAffixSpec => ({
        targetId: `${m.gen}|${m.family}`, statId: m.statId, family: m.family, gen: m.gen, label: m.family, tier, source: 'any', required: true
      })
      let targets: TargetAffixSpec[]
      if (t1) {
        targets = t1.map(([gen, family, name]) => {
          const x = (gen === 'prefix' ? cls.prefix : cls.suffix).find((r) => r.family === family && r.name === name && r.tier === 1)!
          return target(pools.normal.find((m) => m.gen === gen && m.family === family && m.statId === modKey(x) && m.tier === 1)!, { mode: 'exact', tier: 1 })
        })
      } else {
        targets = (['prefix', 'suffix'] as const).flatMap((gen) => {
          const t1s = pools.normal.filter((m) => m.gen === gen && m.tier === 1 && m.ilvl <= ITEM_LEVEL).sort((a, b) => b.weight - a.weight)
          const picked: SolMod[] = []
          for (const m of t1s) if (picked.length < 2 && !picked.some((p) => p.family === m.family)) picked.push(m)
          return picked.map((m) => target(m, { mode: 'minimum', tier: 2 }))
        })
      }
      const lowThr = lowThreshold(targets, pools)
      const ctx = (): MdpContext => ({ targets, pools, itemLevel: ITEM_LEVEL, homogenisingOk: true, lowThr, aggCache: new Map() })
      const actionsOf = (s: AbstractState): MdpAction[] =>
        enumerateActions(s, targets, pools, true, [0, 40]).filter((a) => RANDOM_KINDS.has(a.kind) && !a.lock && !(a.kind === 'alchemy' && s.rarity !== 'normal'))

      // 广度遍历：只走随机通货
      const start: AbstractState = {
        rarity: 'normal', corrupted: false, craftedCount: 0, astridUsed: false, serleUsed: false, desecratedUsed: false, fractureUsed: false,
        targetHits: targets.map(() => 'miss'), prefixFillLow: 0, prefixFillHigh: 0, suffixFillLow: 0, suffixFillHigh: 0
      }
      const seen = new Map<number, AbstractState>([[packState(start), start]])
      const queue = [start]
      const shared = ctx()
      while (queue.length && seen.size < MAX_STATES) {
        const s = queue.shift()!
        for (const a of actionsOf(s)) {
          for (const t of transition(s, a, shared)) {
            const k = packState(t.next)
            if (!seen.has(k)) { seen.set(k, t.next); queue.push(t.next) }
          }
        }
      }

      // 每种动作变体在可对拍的状态里等距取至多 PER_VARIANT 个
      const byVariant = new Map<string, [AbstractState, MdpAction][]>()
      for (const s of [...seen.values()].filter(comparable)) {
        for (const a of actionsOf(s)) {
          const k = actionKey(a)
          if (!byVariant.has(k)) byVariant.set(k, [])
          byVariant.get(k)!.push([s, a])
        }
      }
      const steps: unknown[] = []
      for (const list of byVariant.values()) {
        const n = Math.min(PER_VARIANT, list.length)
        for (let i = 0; i < n; i++) {
          const [s, a] = list[Math.floor((i * list.length) / n)]
          const branches = mergeTransitions(transition(s, a, ctx())).map((t) => ({ state: abstractSignature(t.next), p: t.prob }))
          steps.push({ state: abstractSignature(s), action: actionJson(a), branches })
        }
      }
      cases.push({
        name: `steps ${code}${category ? ` ${category}` : ''}`,
        input: {
          code, category, itemLevel: ITEM_LEVEL, lowThr,
          targets: targets.map((t) => ({ gen: t.gen, family: t.family, statId: t.statId, tier: t.tier }))
        },
        output: steps
      })
    }
    writeFixture('craft-steps', cases)
  })
})
