/**
 * 点金石(Orb of Alchemy):普通或魔法 → 稀有,补到共 4 词(poe2db 0.5)。
 * 方向(炼金之兆)= 指定侧先拉满再溢出到对侧。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import { sideCap, slotUsage } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { addOneWord, addOneWordAnySide, asRare, mergeTransitions } from './shared'
import { OMEN_ALCH } from '../../omens'

export const alchemy: CurrencyBehavior = {
  kind: 'alchemy',
  enumerate(s: AbstractState, _ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'normal' && s.rarity !== 'magic') return []
    // poe2db 0.5:点金可用于 magic
    return [undefined, 'prefix', 'suffix'].map((gen) => ({ kind: 'alchemy', label: '点金石', ...(gen ? { gen: gen as 'prefix' | 'suffix' } : {}) }))
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
    // Normal 或 Magic → rare 且补到共 min(4, baseCap*2) 词(poe2db 0.5);定向(炼金之兆)= 指定侧拉满(先填该侧到上限)
    const baseCap = ctx.baseCap ?? 3
    const use0 = slotUsage(s, ctx.targets)
    const need = Math.max(0, Math.min(4, baseCap * 2) - (use0.prefix + use0.suffix))
    let cur: Transition[] = [{ prob: 1, next: asRare(s) }]
    for (let k = 0; k < need; k++) {
      const step: Transition[] = []
      for (const t of cur) {
        let added: Transition[]
        if (action.gen) {
          const useNow = slotUsage(t.next, ctx.targets)
          const sideFree = (action.gen === 'prefix' ? useNow.prefix : useNow.suffix) < sideCap(t.next, action.gen, baseCap)
          added = sideFree ? addOneWord(t.next, action.gen, ctx) : addOneWordAnySide(t.next, ctx, (x) => x)
        } else {
          added = addOneWordAnySide(t.next, ctx, (x) => x)
        }
        if (!added.length) { step.push(t); continue } // 两侧都无处落(池空/槽满)则保持
        for (const a of added) step.push({ prob: t.prob * a.prob, next: a.next })
      }
      cur = mergeTransitions(step)
    }
    return cur
  },
  costItems(action: MdpAction): MdpCostItem[] {
    const items: MdpCostItem[] = [{ currency: 'Orb of Alchemy', count: 1 }]
    if (action.gen) items.push({ currency: OMEN_ALCH[action.gen], count: 1 })
    return items
  },
  effect(action: MdpAction) {
    return { setRarity: 'rare' as const, added: { side: action.gen ?? 'both', count: 4 } }
  },
}
