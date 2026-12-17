/**
 * 崇高石(Exalted Orb):稀有上定向加词。维度 = 方向 × 变体(minFloor 缩池) × 数量(盛大加 2) ×
 * 同化 × 预知(悉妮蔻拉的发丝)笛卡尔积(§5.2)。
 * author: wangjie
 */
import type { AbstractState } from '../state'
import { sideCap } from '../state'
import type { MdpAction } from '../actions'
import type { MdpContext, Transition } from '../transition'
import type { CurrencyBehavior, EnumerateCtx, MdpCostItem } from './types'
import { addOneWord, addOneWordAnySide, addTwoWords, lockItems, mergeTransitions } from './shared'
import { EXALT_FLOORS } from '../../catalog'
import { OMEN_EXALT, OMEN_GREATER_EXALT, OMEN_HOMOGENISING } from '../../omens'

export const exalt: CurrencyBehavior = {
  kind: 'exalt',
  enumerate(s: AbstractState, ctx: EnumerateCtx): MdpAction[] {
    if (s.rarity !== 'rare') return []
    const acts: MdpAction[] = []
    const openOn = (gen: 'prefix' | 'suffix'): boolean => (gen === 'prefix' ? ctx.openPrefix : ctx.openSuffix)
    for (const gen of ['prefix', 'suffix'] as const) {
      if (!openOn(gen) || !ctx.missGen.has(gen)) continue
      const usedSide = gen === 'prefix' ? ctx.use.prefix : ctx.use.suffix
      const floors = [0, ...EXALT_FLOORS.map((v) => v.floor)]
      const counts = sideCap(s, gen, ctx.baseCap ?? 3) - usedSide >= 2 ? [1, 2] : [1] // 强效加 2 词需 ≥2 空槽
      const homos = ctx.homogenisingOk && ctx.anchored ? [false, true] : [false]
      for (const floor of floors) for (const count of counts) for (const homo of homos) for (const lock of [false, true]) {
        acts.push({
          kind: 'exalt',
          label: '崇高石' + (floor ? '·高阶' : '') + (count === 2 ? '·盛大' : '') + (homo ? '·同化' : '') + (lock ? '·预知' : ''),
          gen,
          ...(floor ? { minFloor: floor } : {}),
          ...(count === 2 ? { greater: true } : {}),
          ...(homo ? { homogenising: true } : {}),
          ...(lock ? { lock: true } : {}),
        })
      }
    }
    return acts
  },
  transitions(s: AbstractState, action: MdpAction, ctx: MdpContext): Transition[] {
    if (!action.gen) {
      // 无定向预兆的普通崇高（单加或盛大双加随机落空槽）
      const first = addOneWordAnySide(s, ctx, (x) => x, action.minFloor ?? 0, !!action.homogenising)
      if (!action.greater) return mergeTransitions(first)
      const out: Transition[] = []
      for (const f of first) {
        const second = addOneWordAnySide(f.next, ctx, (x) => x, action.minFloor ?? 0, !!action.homogenising)
        if (!second.length) out.push(f)
        else for (const g of second) out.push({ prob: f.prob * g.prob, next: g.next })
      }
      return mergeTransitions(out)
    }
    return action.greater
      ? addTwoWords(s, action.gen, ctx, action.minFloor ?? 0, !!action.homogenising)
      : mergeTransitions(addOneWord(s, action.gen, ctx, (x) => x, action.minFloor ?? 0, !!action.homogenising))
  },
  costItems(action: MdpAction): MdpCostItem[] {
    const orb = EXALT_FLOORS.find((v) => v.floor === action.minFloor)?.name ?? 'Exalted Orb'
    const items: MdpCostItem[] = [{ currency: orb, count: 1 }]
    if (action.gen) items.push({ currency: OMEN_EXALT[action.gen], count: 1 })
    if (action.greater) items.push({ currency: OMEN_GREATER_EXALT, count: 1 })
    if (action.homogenising) items.push({ currency: OMEN_HOMOGENISING, count: 1 })
    return [...items, ...lockItems(action)]
  },
  effect(action: MdpAction) {
    return {
      added: {
        side: action.gen ?? 'random',
        count: action.greater ? 2 : 1,
        ...(action.minFloor ? { minFloor: action.minFloor } : {}),
        ...(action.homogenising ? { homogenising: true } : {}),
      },
    }
  },
}
