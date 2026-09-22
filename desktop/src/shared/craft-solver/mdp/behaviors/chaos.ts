/**
 * 混沌石(Chaos Orb):稀有上删 1 加 1。维度 = 删除(随机 / 抹除定向 prefix|suffix / 削切=删最低档) ×
 * 变体(minFloor 只约束加词) × 预知。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { packState } from '../state'
import { addOneWordAnySide, deleteDistribution, lockItems, mergeTransitions, whittleDelete } from './shared'
import { CHAOS_FLOORS } from '../../catalog'
import { OMEN_ERASE, OMEN_WHITTLE } from '../../omens'

export const chaos: CurrencyBehavior = {
  kind: 'chaos',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'rare' || ctx.total < 1) return []
    const acts: MdpAction[] = []
    for (const removal of [undefined, 'prefix', 'suffix', 'whittle'] as const) {
      if ((removal === 'prefix' || removal === 'suffix') && (removal === 'prefix' ? ctx.use.prefix : ctx.use.suffix) === 0) continue // 定向删除侧无词
      for (const floor of [0, ...CHAOS_FLOORS.map((v) => v.floor)]) for (const lock of [false, true]) {
        acts.push({
          kind: 'chaos',
          label: '混沌石' + (removal === 'whittle' ? '·削切' : removal ? '·抹除' : '') + (floor ? '·高阶' : '') + (lock ? '·预知' : ''),
          ...(removal ? { removal } : {}),
          ...(floor ? { minFloor: floor } : {}),
          ...(lock ? { lock: true } : {}),
        })
      }
    }
    return acts
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
    // 删除维度:随机 / 抹除定向 / 削切(删最低档);变体 minFloor 只约束加词
    const dels = action.removal === 'whittle' ? whittleDelete(s, ctx) : deleteDistribution(s, ctx, action.removal === 'prefix' || action.removal === 'suffix' ? action.removal : undefined)
    const floor = action.minFloor ?? 0
    const cache = ctx.chaosAddCache
    const out: Transition[] = []
    for (const d of dels) {
      // 加词分布只依赖(删除后状态, minFloor);不同删除变体的分支重叠,同状态内缓存复用
      const key = packState(d.afterDel) * 64 + floor
      let adds = cache?.get(key)
      if (!adds) {
        adds = mergeTransitions(addOneWordAnySide(d.afterDel, ctx, (x) => x, floor))
        cache?.set(key, adds)
      }
      if (!adds.length) { out.push({ prob: d.prob, next: d.afterDel }); continue }
      for (const a of adds) out.push({ prob: d.prob * a.prob, next: a.next })
    }
    return mergeTransitions(out)
  },
  costItems(action: MdpAction): MdpCostItem[] {
    const orb = CHAOS_FLOORS.find((v) => v.floor === action.minFloor)?.name ?? 'Chaos Orb'
    const items: MdpCostItem[] = [{ currency: orb, count: 1 }]
    if (action.removal === 'whittle') items.push({ currency: OMEN_WHITTLE, count: 1 })
    else if (action.removal) items.push({ currency: OMEN_ERASE[action.removal], count: 1 })
    return [...items, ...lockItems(action)]
  },
  effect(action: MdpAction) {
    const side: 'prefix' | 'suffix' | 'random' | 'whittle' = action.removal ?? 'random'
    return {
      removed: { side, count: 1 },
      added: { side: 'random' as const, count: 1, ...(action.minFloor ? { minFloor: action.minFloor } : {}) },
    }
  },
}
