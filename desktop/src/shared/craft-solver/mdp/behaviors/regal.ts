/**
 * 富豪石(Regal Orb):魔法→稀有 + 加 1 词。维度 = 方向(加冕定向) × 同化(均匀加冕)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { addOneWord, addOneWordAnySide, asRare, mergeTransitions } from './shared'
import { REGAL_FLOORS } from '../../catalog'
import { OMEN_CROWN, OMEN_HOMO_CROWN } from '../../omens'

export const regal: CurrencyBehavior = {
  kind: 'regal',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'magic') return []
    const acts: MdpAction[] = []
    const openOn = (gen: 'prefix' | 'suffix'): boolean => (gen === 'prefix' ? ctx.openPrefix : ctx.openSuffix)
    for (const gen of [undefined, 'prefix', 'suffix'] as const) {
      for (const homo of ctx.homogenisingOk && ctx.anchored ? [false, true] : [false]) {
        if (gen && (!openOn(gen) || !ctx.missGen.has(gen))) continue
        acts.push({ kind: 'regal', label: '富豪石', ...(gen ? { gen } : {}), ...(homo ? { homogenising: true } : {}) })
      }
    }
    return acts
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
    const floor = action.minFloor ?? 0
    return mergeTransitions(action.gen ? addOneWord(s, action.gen, ctx, asRare, floor, !!action.homogenising) : addOneWordAnySide(s, ctx, asRare, floor, !!action.homogenising))
  },
  costItems(action: MdpAction): MdpCostItem[] {
    const orb = REGAL_FLOORS.find((v) => v.floor === action.minFloor)?.name ?? 'Regal Orb'
    const items: MdpCostItem[] = [{ currency: orb, count: 1 }]
    if (action.gen) items.push({ currency: OMEN_CROWN[action.gen], count: 1 })
    if (action.homogenising) items.push({ currency: OMEN_HOMO_CROWN, count: 1 })
    return items
  },
  effect(action: MdpAction) {
    return { setRarity: 'rare' as const, added: { side: action.gen ?? 'random', count: 1, ...(action.minFloor ? { minFloor: action.minFloor } : {}), ...(action.homogenising ? { homogenising: true } : {}) } }
  },
}
