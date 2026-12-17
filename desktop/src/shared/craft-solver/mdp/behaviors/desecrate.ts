/**
 * 遗骨亵渎(Abyssal Bone):稀有上揭示锚定难词命中 + 占亵渎槽(全局 1)。
 * 维度 = 档位(Preserved floor=0 / Ancient floor=40,保底 mod level≥40) × 重掷(深渊回响)。
 * 期望揭示轮数(3选1几何期望,回响=可重掷一次)在成本分解里计价。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CostItemsCtx, CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { desecrateCoversTarget, setHitById, targetById } from './shared'
import type { CraftRoutePools, TargetAffixSpec } from '../../types'
import { modMatchesTarget, tierMatches } from '../../state'
import { revealHitChance } from '../../pool'
import { bonesForBase, boneLichOk } from '../../catalog'
import { OMEN_ECHOES, OMEN_LICH, OMEN_LIGHT, OMEN_NECRO } from '../../omens'

/**
 * 骨头部位按物品类目 + 档位选具体骨名(部位/档表在 catalog.bonesForBase,单一事实来源)。
 * minFloor=40 → Ancient 档(保底 mod level≥40),否则 Preserved 档;珠宝/地图石只有 Preserved。
 */
const boneFor = (baseCode: string, minFloor = 0): string => {
  const variants = bonesForBase(baseCode)
  const v = variants.find((x) => x.floor === minFloor) ?? variants.find((x) => x.floor === 0) ?? variants[0]
  return v?.name ?? 'Preserved Jawbone'
}
/** 领主系预兆(保证专属词)只对武器/饰品亵渎生效(poe2db 原文) */
const lichOk = (baseCode: string): boolean => boneLichOk(baseCode)

/**
 * 亵渎期望揭示轮数:目标在该侧揭示池的权重占比 → 3 选 1 至少一条命中 → 几何期望;
 * 回响之兆 = 选项可重掷一次(命中率 1-(1-p₃)²)。
 * 揭示池 = normal + 专属并集：Well of Souls 揭示候选含 normal 词(权威机制 + 参考实现
 * desecration.py 从全 normal 池抽,均证实,与 propagators/guaranteed/transition.lowThreshold 同源),
 * 只用专属池会漏掉 normal 竞争词、系统性高估命中率→低估遗骨/预兆成本。
 */
const desecrateReveals = (
  pools: CraftRoutePools,
  t: TargetAffixSpec | undefined,
  echoes: boolean,
  minFloor = 0,
  itemLevel?: number
): number => {
  if (!t) return 1
  // Ancient 档保底 mod level≥40，且尊重底材 itemLevel 上限（压物等 75 级戒指策略）
  const side = [...pools.normal, ...pools.desecrated].filter(
    (m) => m.gen === t.gen && m.ilvl >= minFloor && (itemLevel == null || m.ilvl <= itemLevel)
  )
  const total = side.reduce((a, m) => a + m.weight, 0)
  const tw = side.filter((m) => modMatchesTarget(m, t) && tierMatches(m.tier, t.tier)).reduce((a, m) => a + m.weight, 0)
  if (total <= 0 || tw <= 0) return 1
  const p3 = revealHitChance(tw / total, 3)
  const p = echoes ? 1 - (1 - p3) * (1 - p3) : p3
  return p > 0 ? 1 / p : 1
}

/** 目标对应的亵渎专属词名(前缀 Ulaman's/Amanamu's/Kurgal's 与后缀 of Ulaman/of Amanamu/of Kurgal)→ 领主系预兆名 */
const lichOmenFor = (pools: CraftRoutePools, t: TargetAffixSpec | undefined): string | null => {
  if (!t) return null
  const m = pools.desecrated.find((x) => x.gen === t.gen && modMatchesTarget(x, t))
  if (!m?.name) return null
  for (const [token, omen] of Object.entries(OMEN_LICH)) {
    if (m.name.startsWith(token) || m.name.endsWith(token) || m.name.includes(token)) return omen
  }
  return null
}

export const desecrate: CurrencyBehavior = {
  kind: 'desecrate',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'rare' || s.desecratedUsed) return []
    const acts: MdpAction[] = []
    const openOn = (gen: 'prefix' | 'suffix'): boolean => (gen === 'prefix' ? ctx.openPrefix : ctx.openSuffix)
    const allPool = [...ctx.pools.normal, ...ctx.pools.desecrated]
    // 覆盖判定同用 normal+专属并集：normal 池难词同样能被 Well of Souls 揭示到（合法亵渎锚路线，不漏枚举）
    for (const t of ctx.missing) if (openOn(t.gen) && desecrateCoversTarget(allPool, t)) {
      for (const floor of ctx.boneFloors) {
        // Ancient 档保底 mod level≥floor：若目标本身低于 floor 则揭示池无法出目标，必须剪掉
        if (floor > 0 && !desecrateCoversTarget(allPool.filter((m) => m.ilvl >= floor), t)) continue
        for (const echoes of [false, true]) {
          acts.push({
            kind: 'desecrate',
            label: '遗骨亵渎' + (floor ? '·古老' : '') + (echoes ? '·回响' : ''),
            gen: t.gen, targetId: t.targetId,
            ...(floor ? { minFloor: floor } : {}),
            ...(echoes ? { echoes: true } : {}),
          })
        }
      }
    }
    return acts
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
    const n = { ...setHitById(s, ctx, action.targetId), desecratedUsed: true }
    return [{ prob: 1, next: n }]
  },
  costItems(action: MdpAction, ctx: CostItemsCtx): MdpCostItem[] {
    const t = targetById(ctx.targets, action.targetId)
    const lich = lichOk(ctx.baseCode) ? lichOmenFor(ctx.pools, t) : null
    // 领主系预兆保证 1 条对应巫妖专属词 → 揭示必含目标(专属词目标时轮数=1)
    const reveals = lich ? 1 : desecrateReveals(ctx.pools, t, !!action.echoes, action.minFloor ?? 0, ctx.itemLevel)
    const items: MdpCostItem[] = [{ currency: boneFor(ctx.baseCode, action.minFloor ?? 0), count: reveals }]
    if (t?.gen) items.push({ currency: OMEN_NECRO[t.gen], count: reveals }) // 死灵术定向:保证加到目标侧
    if (lich) items.push({ currency: lich, count: 1 })
    if (action.echoes && !lich) items.push({ currency: OMEN_ECHOES, count: reveals })
    // 多轮揭示失败时需用 光明之兆 + 湮灭石 洗掉错误亵渎词再重揭（轮数 - 1 次清洗）
    if (reveals > 1.0001) {
      const retries = reveals - 1
      items.push({ currency: OMEN_LIGHT, count: retries })
      items.push({ currency: 'Orb of Annulment', count: retries })
    }
    return items
  },
  effect(action: MdpAction) {
    return { added: { side: action.gen!, count: 1, ...(action.targetId ? { guaranteedTargetId: action.targetId } : {}) }, slots: ['desecrated'] }
  },
}
