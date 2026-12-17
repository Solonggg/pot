/**
 * 交互式做装沙盒（真实物品词缀状态机，纯函数）：
 * 从用户选定的底材（普通/魔法/稀有，可带已有词缀）出发，按真实权重掷骰执行任意合法通货/预兆操作，
 * 保留每一步历史记录与累计花费，并支持直接查询求解器对当前状态的「推荐下一步」。
 *
 * author: wangjie
 */
import type { CraftAffixInstance, CraftItemState, CraftRoutePools, TargetAffixSpec } from '../types'
import type { SolMod } from '../index'
import type { MdpAction } from '../mdp/actions'
import { isGoal, packState, toAbstract } from '../mdp/state'
import { lowThreshold } from '../mdp/transition'
import { mdpCostItems } from '../mdp/cost'
import type { MdpCostItem } from '../mdp/behaviors/types'
import { actionCostEx, type CraftPriceTable } from './prices'
import type { SolvedStrategy } from './solver'

export interface SandboxHistoryEntry {
  step: number
  actionLabel: string
  costItems: MdpCostItem[]
  costEx: number
  note: string
  /** 执行本步前的快照（支持单步撤销） */
  prevItem: CraftItemState
}

export interface SandboxSession {
  initialItem: CraftItemState
  item: CraftItemState
  spentEx: number
  history: SandboxHistoryEntry[]
  completed: boolean
}

let uidSeq = 1
const nextId = (): string => `sb_${uidSeq++}`

function cloneItem(it: CraftItemState): CraftItemState {
  return {
    ...it,
    prefix: it.prefix.map((a) => ({ ...a })),
    suffix: it.suffix.map((a) => ({ ...a })),
    sockets: it.sockets.map((a) => ({ ...a }))
  }
}

function pickWeighted(mods: SolMod[], rng: () => number): SolMod | null {
  const total = mods.reduce((a, m) => a + m.weight, 0)
  if (total <= 0) return null
  let r = rng() * total
  for (const m of mods) {
    r -= m.weight
    if (r <= 0) return m
  }
  return mods[mods.length - 1] ?? null
}

function occupiedFamilies(it: CraftItemState): Set<string> {
  const s = new Set<string>()
  for (const a of [...it.prefix, ...it.suffix]) {
    if (a.family) s.add(a.family)
  }
  return s
}

function toInstance(
  m: SolMod,
  opts: { source?: CraftAffixInstance['source']; crafted?: boolean } = {}
): CraftAffixInstance {
  return {
    instanceId: nextId(),
    statId: m.statId,
    family: m.family,
    gen: m.gen,
    tier: m.tier,
    ilvl: m.ilvl,
    weight: m.weight,
    source: opts.source ?? 'normal',
    fractured: false,
    crafted: !!opts.crafted,
    corrupted: false,
    label: m.name ?? `${m.gen === 'prefix' ? 'P' : 'S'} T${m.tier} (${m.statId})`
  }
}

function rollModOnSide(
  it: CraftItemState,
  gen: 'prefix' | 'suffix',
  pools: CraftRoutePools,
  minFloor: number,
  rng: () => number
): CraftAffixInstance | null {
  const occ = occupiedFamilies(it)
  const cand = pools.normal.filter(
    (m) => m.gen === gen && m.ilvl <= it.itemLevel && m.ilvl >= minFloor && !occ.has(m.family) && m.weight > 0
  )
  const picked = pickWeighted(cand, rng)
  return picked ? toInstance(picked) : null
}

function rollModAnySide(
  it: CraftItemState,
  pools: CraftRoutePools,
  minFloor: number,
  rng: () => number,
  capPrefix: number,
  capSuffix: number
): CraftAffixInstance | null {
  const occ = occupiedFamilies(it)
  const cand = pools.normal.filter((m) => {
    if (m.ilvl > it.itemLevel || m.ilvl < minFloor || occ.has(m.family) || m.weight <= 0) return false
    if (m.gen === 'prefix' && it.prefix.length >= capPrefix) return false
    if (m.gen === 'suffix' && it.suffix.length >= capSuffix) return false
    return true
  })
  const picked = pickWeighted(cand, rng)
  return picked ? toInstance(picked) : null
}

function removeOneMod(
  it: CraftItemState,
  opts: { gen?: 'prefix' | 'suffix'; whittle?: boolean },
  rng: () => number
): CraftAffixInstance | null {
  const candidates: Array<{ side: 'prefix' | 'suffix'; idx: number; a: CraftAffixInstance }> = []
  for (const side of ['prefix', 'suffix'] as const) {
    if (opts.gen && opts.gen !== side) continue
    it[side].forEach((a, idx) => {
      if (!a.fractured) candidates.push({ side, idx, a })
    })
  }
  if (!candidates.length) return null
  let chosen = candidates[Math.floor(rng() * candidates.length)]
  if (opts.whittle) {
    const minIlvl = Math.min(...candidates.map((c) => c.a.ilvl ?? 999))
    const lowest = candidates.filter((c) => (c.a.ilvl ?? 999) === minIlvl)
    chosen = lowest[Math.floor(rng() * lowest.length)]
  }
  const [removed] = it[chosen.side].splice(chosen.idx, 1)
  return removed
}

/** 创建新的做装沙盒会话。 */
export function createSandboxSession(initialItem: CraftItemState, targets: TargetAffixSpec[]): SandboxSession {
  const item = cloneItem(initialItem)
  const completed = targets.length > 0 && isGoal(toAbstract(item, targets))
  return {
    initialItem: cloneItem(initialItem),
    item,
    spentEx: 0,
    history: [],
    completed
  }
}

/** 查询当前物品状态在给定策略下的推荐下一步动作（null 表示建议重开底材，undefined 表示状态未覆盖）。 */
export function recommendNextAction(
  item: CraftItemState,
  targets: TargetAffixSpec[],
  pools: CraftRoutePools,
  strategy: SolvedStrategy | undefined
): MdpAction | null | undefined {
  if (!strategy || !strategy.reachable) return undefined
  const lowThr = lowThreshold(targets, pools)
  const abs = toAbstract(item, targets, lowThr)
  if (isGoal(abs)) return undefined
  const key = packState(abs)
  if (!strategy.policy.has(key)) return undefined
  return strategy.policy.get(key) ?? null
}

/** 在沙盒中执行重开底材（换新底材，花费 +baseCostEx）。 */
export function restartSandboxBase(
  session: SandboxSession,
  targets: TargetAffixSpec[],
  priceTable: CraftPriceTable
): SandboxSession {
  const prevItem = cloneItem(session.item)
  const fresh = cloneItem(session.initialItem)
  const entry: SandboxHistoryEntry = {
    step: session.history.length + 1,
    actionLabel: '重开底材',
    costItems: [],
    costEx: priceTable.baseCostEx,
    note: '重置为初始底材',
    prevItem
  }
  return {
    ...session,
    item: fresh,
    spentEx: session.spentEx + priceTable.baseCostEx,
    history: [...session.history, entry],
    completed: targets.length > 0 && isGoal(toAbstract(fresh, targets))
  }
}

/** 撤销最近一步操作。 */
export function undoSandboxStep(session: SandboxSession, targets: TargetAffixSpec[]): SandboxSession {
  if (!session.history.length) return session
  const last = session.history[session.history.length - 1]
  const restored = cloneItem(last.prevItem)
  return {
    ...session,
    item: restored,
    spentEx: Math.max(0, session.spentEx - last.costEx),
    history: session.history.slice(0, -1),
    completed: targets.length > 0 && isGoal(toAbstract(restored, targets))
  }
}

/**
 * 在沙盒物品上按真实权重随机执行一次通货/预兆动作，返回新会话。
 */
export function applySandboxAction(
  session: SandboxSession,
  action: MdpAction,
  targets: TargetAffixSpec[],
  pools: CraftRoutePools,
  priceTable: CraftPriceTable,
  rng: () => number = Math.random
): SandboxSession {
  const prevItem = cloneItem(session.item)
  const next = cloneItem(session.item)
  const costItems = mdpCostItems(action, targets, pools, next.baseCode)
  const costEx = actionCostEx(costItems, priceTable)
  const floor = action.minFloor ?? 0
  let note = ''

  const addInst = (inst: CraftAffixInstance | null): void => {
    if (!inst) return
    next[inst.gen].push(inst)
    note = note ? `${note}；+${inst.label}` : `+${inst.label}`
  }

  switch (action.kind) {
    case 'transmute': {
      next.rarity = 'magic'
      addInst(rollModAnySide(next, pools, floor, rng, 1, 1))
      break
    }
    case 'augment': {
      if (next.prefix.length < 1 && next.suffix.length >= 1) addInst(rollModOnSide(next, 'prefix', pools, floor, rng))
      else if (next.suffix.length < 1 && next.prefix.length >= 1) addInst(rollModOnSide(next, 'suffix', pools, floor, rng))
      else addInst(rollModAnySide(next, pools, floor, rng, 1, 1))
      break
    }
    case 'regal': {
      next.rarity = 'rare'
      addInst(action.gen ? rollModOnSide(next, action.gen, pools, floor, rng) : rollModAnySide(next, pools, floor, rng, 3, 3))
      break
    }
    case 'alchemy': {
      next.rarity = 'rare'
      while (next.prefix.length + next.suffix.length < 4) {
        const inst = action.gen && next[action.gen].length < 3
          ? rollModOnSide(next, action.gen, pools, floor, rng)
          : rollModAnySide(next, pools, floor, rng, 3, 3)
        if (!inst) break
        addInst(inst)
      }
      break
    }
    case 'exalt': {
      const count = action.greater ? 2 : 1
      for (let i = 0; i < count; i++) {
        const inst = action.gen
          ? rollModOnSide(next, action.gen, pools, floor, rng)
          : rollModAnySide(next, pools, floor, rng, 3, 3)
        if (!inst) break
        addInst(inst)
      }
      break
    }
    case 'chaos': {
      const removed = removeOneMod(
        next,
        action.removal === 'whittle' ? { whittle: true } : { gen: action.removal },
        rng
      )
      if (removed) note = `-${removed.label}`
      addInst(rollModAnySide(next, pools, floor, rng, 3, 3))
      break
    }
    case 'annul': {
      const count = action.annulCount ?? 1
      for (let i = 0; i < count; i++) {
        const removed = removeOneMod(next, { gen: action.gen }, rng)
        if (removed) note = note ? `${note}；-${removed.label}` : `-${removed.label}`
      }
      break
    }
    case 'essence':
    case 'perfect-essence': {
      const target = targets.find((t) => t.targetId === action.targetId)
      if (action.kind === 'essence') next.rarity = 'rare'
      if (action.kind === 'perfect-essence') {
        const removed = removeOneMod(next, { gen: target?.gen }, rng)
        if (removed) note = `-${removed.label}`
      }
      if (target) {
        next.craftedUsed = true
        addInst({
          instanceId: nextId(),
          statId: target.statId,
          family: target.family,
          gen: target.gen,
          tier: target.tier.mode === 'minimum' ? (target.tier.tier ?? 1) : 1,
          ilvl: next.itemLevel,
          weight: 0,
          source: 'essence',
          fractured: false,
          crafted: true,
          corrupted: false,
          label: target.label
        })
      }
      break
    }
    case 'desecrate': {
      const target = targets.find((t) => t.targetId === action.targetId)
      next.desecratedUsed = true
      if (target) {
        addInst({
          instanceId: nextId(),
          statId: target.statId,
          family: target.family,
          gen: target.gen,
          tier: target.tier.mode === 'minimum' ? (target.tier.tier ?? 1) : 1,
          ilvl: next.itemLevel,
          weight: 0,
          source: 'desecrated',
          fractured: false,
          crafted: false,
          corrupted: false,
          label: target.label
        })
      }
      break
    }
    case 'fracture': {
      const all = [...next.prefix, ...next.suffix].filter((a) => !a.fractured)
      if (all.length) {
        const pick = all[Math.floor(rng() * all.length)]
        pick.fractured = true
        note = `已分裂锁定：${pick.label}`
      }
      break
    }
    case 'socket': {
      const target = targets.find((t) => t.targetId === action.targetId)
      if (target) {
        next.sockets.push({
          instanceId: nextId(),
          statId: target.statId,
          family: target.family,
          gen: target.gen,
          tier: 1,
          ilvl: next.itemLevel,
          weight: 0,
          source: 'socket',
          fractured: false,
          crafted: false,
          corrupted: false,
          label: target.label
        })
        note = `已镶嵌：${target.label}`
      }
      break
    }
    case 'serle':
    case 'astrid': {
      note = `已启用特化槽位：${action.label}`
      break
    }
  }

  const completed = targets.length > 0 && isGoal(toAbstract(next, targets))
  const entry: SandboxHistoryEntry = {
    step: session.history.length + 1,
    actionLabel: action.label,
    costItems,
    costEx,
    note: note || action.label,
    prevItem
  }

  return {
    ...session,
    item: next,
    spentEx: session.spentEx + costEx,
    history: [...session.history, entry],
    completed
  }
}
