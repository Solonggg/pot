/**
 * 交互式做装沙盒（真实物品词缀状态机，纯函数）：
 * 从用户选定的底材（普通/魔法/稀有，可带已有/分裂词缀）出发，按真实权重掷骰执行任意合法通货/预兆操作，
 * 严格遵循单侧槽上限（珠宝/石板 2P2S、药剂/圣物纯魔法 1P1S、瑟雷 +1 后缀）、同化 tag 过滤、
 * 分裂 ≥4 词规则与同族互斥约束，保留每一步历史与累计花费，并实时查询求解器对当前状态的「推荐下一步」。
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
import { baseSideCap, isDesecratableBase, isMagicOnlyBase, supportsSpecialSockets } from '../catalog'
import { modMatchesTarget, splitFamilies, targetSatisfiedBy, tierMatches } from '../state'
import { OMEN_LIGHT } from '../omens'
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
    for (const f of splitFamilies(a.family)) s.add(f)
  }
  return s
}

function familyBlocked(family: string | null | undefined, occ: ReadonlySet<string>): boolean {
  return splitFamilies(family).some((f) => occ.has(f))
}

/** 收集当前物品已有显式词缀的标签并集（供同化预兆 Omen of Homogenising 缩池）。 */
function existingItemTags(it: CraftItemState, pools: CraftRoutePools): Set<string> {
  const tags = new Set<string>()
  for (const a of [...it.prefix, ...it.suffix]) {
    for (const m of pools.normal) {
      if (m.gen !== a.gen) continue
      const match = a.statId && m.statId ? m.statId === a.statId : !!a.family && m.family === a.family
      if (match && m.tags) {
        for (const tg of m.tags) tags.add(tg)
      }
    }
  }
  return tags
}

function itemSideCaps(it: CraftItemState): { prefix: number; suffix: number } {
  const baseCap = baseSideCap(it.baseCode)
  if (it.rarity === 'magic' || isMagicOnlyBase(it.baseCode)) {
    return { prefix: 1, suffix: 1 }
  }
  const hasSerle = it.sockets.some((a) => a.statId === '__serle__' || /serle/i.test(a.label))
  return { prefix: baseCap, suffix: hasSerle ? baseCap + 1 : baseCap }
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
  rng: () => number,
  homogenising = false,
  anchorTagsOverride?: ReadonlySet<string> | null
): CraftAffixInstance | null {
  const caps = itemSideCaps(it)
  if (it[gen].length >= caps[gen]) return null
  const occ = occupiedFamilies(it)
  const homoTags = homogenising ? (anchorTagsOverride ?? existingItemTags(it, pools)) : null
  const cand = pools.normal.filter((m) => {
    if (m.gen !== gen || m.ilvl > it.itemLevel || m.ilvl < minFloor || familyBlocked(m.family, occ) || m.weight <= 0) return false
    if (homoTags && homoTags.size > 0 && !m.tags?.some((tg) => homoTags.has(tg))) return false
    return true
  })
  const picked = pickWeighted(cand, rng)
  return picked ? toInstance(picked) : null
}

function rollModAnySide(
  it: CraftItemState,
  pools: CraftRoutePools,
  minFloor: number,
  rng: () => number,
  capPrefix: number,
  capSuffix: number,
  homogenising = false,
  anchorTagsOverride?: ReadonlySet<string> | null
): CraftAffixInstance | null {
  const occ = occupiedFamilies(it)
  const homoTags = homogenising ? (anchorTagsOverride ?? existingItemTags(it, pools)) : null
  const cand = pools.normal.filter((m) => {
    if (m.ilvl > it.itemLevel || m.ilvl < minFloor || familyBlocked(m.family, occ) || m.weight <= 0) return false
    if (m.gen === 'prefix' && it.prefix.length >= capPrefix) return false
    if (m.gen === 'suffix' && it.suffix.length >= capSuffix) return false
    if (homoTags && homoTags.size > 0 && !m.tags?.some((tg) => homoTags.has(tg))) return false
    return true
  })
  const picked = pickWeighted(cand, rng)
  return picked ? toInstance(picked) : null
}

function syncSlotFlags(it: CraftItemState): void {
  const all = [...it.prefix, ...it.suffix]
  it.craftedUsed = all.some((a) => a.crafted)
  it.desecratedUsed = all.some((a) => a.source === 'desecrated')
}

function removeOneMod(
  it: CraftItemState,
  opts: { gen?: 'prefix' | 'suffix'; whittle?: boolean; desecratedOnly?: boolean; preferNonTarget?: TargetAffixSpec[] },
  rng: () => number
): CraftAffixInstance | null {
  const candidates: Array<{ side: 'prefix' | 'suffix'; idx: number; a: CraftAffixInstance }> = []
  for (const side of ['prefix', 'suffix'] as const) {
    if (opts.gen && opts.gen !== side) continue
    it[side].forEach((a, idx) => {
      if (a.fractured) return
      if (opts.desecratedOnly && a.source !== 'desecrated') return
      candidates.push({ side, idx, a })
    })
  }
  if (!candidates.length) return null
  let pool = candidates
  if (opts.preferNonTarget?.length) {
    const fills = candidates.filter((c) => !opts.preferNonTarget!.some((t) => targetSatisfiedBy(c.a, t)))
    if (fills.length > 0) pool = fills
  }
  let chosen = pool[Math.floor(rng() * pool.length)]
  if (opts.whittle) {
    const minIlvl = Math.min(...pool.map((c) => c.a.ilvl ?? 999))
    const lowest = pool.filter((c) => (c.a.ilvl ?? 999) === minIlvl)
    chosen = lowest[Math.floor(rng() * lowest.length)]
  }
  const [removed] = it[chosen.side].splice(chosen.idx, 1)
  syncSlotFlags(it)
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
  const costItems = mdpCostItems(action, targets, pools, next.baseCode, next.itemLevel)
  const costEx = actionCostEx(costItems, priceTable)
  const floor = action.minFloor ?? 0
  const magicOnly = isMagicOnlyBase(next.baseCode)
  const caps = itemSideCaps(next)
  let note = ''

  const addInst = (inst: CraftAffixInstance | null): void => {
    if (!inst) return
    const curCaps = itemSideCaps(next)
    if (next[inst.gen].length >= curCaps[inst.gen]) return
    if (familyBlocked(inst.family, occupiedFamilies(next))) return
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
      if (magicOnly) {
        note = '纯魔法基底不可升级为稀有'
        break
      }
      next.rarity = 'rare'
      const rareCaps = itemSideCaps(next)
      addInst(
        action.gen
          ? rollModOnSide(next, action.gen, pools, floor, rng, !!action.homogenising)
          : rollModAnySide(next, pools, floor, rng, rareCaps.prefix, rareCaps.suffix, !!action.homogenising)
      )
      break
    }
    case 'alchemy': {
      if (magicOnly) {
        note = '纯魔法基底不可使用点金石'
        break
      }
      // PoE2 0.3.1+ / 1.0.0：对魔法物品点金时原有非分裂词缀不保留，重掷 4 条随机词缀
      next.prefix = next.prefix.filter((a) => a.fractured)
      next.suffix = next.suffix.filter((a) => a.fractured)
      syncSlotFlags(next)
      next.rarity = 'rare'
      const rareCaps = itemSideCaps(next)
      const targetMods = Math.min(4, rareCaps.prefix + rareCaps.suffix)
      while (next.prefix.length + next.suffix.length < targetMods) {
        const inst =
          action.gen && next[action.gen].length < rareCaps[action.gen]
            ? rollModOnSide(next, action.gen, pools, floor, rng)
            : rollModAnySide(next, pools, floor, rng, rareCaps.prefix, rareCaps.suffix)
        if (!inst) break
        addInst(inst)
      }
      break
    }
    case 'exalt': {
      if (magicOnly) break
      const count = action.greater ? 2 : 1
      // 同化预兆只对第一条生效，且锚定加词前已有标签（与 PoE2 实装及 iOS Exalt.swift 一致）
      const preAnchorTags = action.homogenising ? existingItemTags(next, pools) : null
      for (let i = 0; i < count; i++) {
        const useHomo = !!action.homogenising && i === 0
        const inst = action.gen
          ? rollModOnSide(next, action.gen, pools, floor, rng, useHomo, preAnchorTags)
          : rollModAnySide(next, pools, floor, rng, caps.prefix, caps.suffix, useHomo, preAnchorTags)
        if (!inst) break
        addInst(inst)
      }
      break
    }
    case 'chaos': {
      if (magicOnly) break
      const removed = removeOneMod(
        next,
        action.removal === 'whittle' ? { whittle: true } : { gen: action.removal },
        rng
      )
      if (removed) note = `-${removed.label}`
      addInst(rollModAnySide(next, pools, floor, rng, caps.prefix, caps.suffix))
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
      if (magicOnly) break
      const target = targets.find((t) => t.targetId === action.targetId)
      if (target && familyBlocked(target.family, occupiedFamilies(next))) {
        note = '同族词缀已存在，不可使用该精华'
        break
      }
      if (action.kind === 'essence') next.rarity = 'rare'
      if (action.kind === 'perfect-essence' && target) {
        const rareCaps = itemSideCaps(next)
        // 目标侧已满时必须从目标侧删词腾槽；目标侧未满时遵从结晶之兆指定侧（左旋=前缀/右旋=后缀）
        const mustTargetSide = next[target.gen].length >= rareCaps[target.gen]
        const rmSide = mustTargetSide
          ? target.gen
          : action.removal === 'prefix' || action.removal === 'suffix'
            ? action.removal
            : undefined
        const removed =
          removeOneMod(next, { gen: rmSide, preferNonTarget: targets }, rng) ??
          removeOneMod(next, { gen: mustTargetSide ? target.gen : undefined }, rng)
        if (removed) note = `-${removed.label}`
      }
      if (target) {
        next.craftedUsed = true
        const matchedEss = pools.essence.find(
          (e) =>
            e.gen === target.gen &&
            e.isPerfect === (action.kind === 'perfect-essence') &&
            modMatchesTarget(e, target) &&
            (e.tier == null || tierMatches(e.tier, target.tier))
        )
        const tier = matchedEss?.tier ?? (target.tier.mode === 'minimum' ? (target.tier.tier ?? 1) : 1)
        addInst({
          instanceId: nextId(),
          statId: target.statId,
          family: target.family,
          gen: target.gen,
          tier,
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
      if (magicOnly || !isDesecratableBase(next.baseCode)) {
        note = '该基底不支持深渊遗骨亵渎'
        break
      }
      if (next.desecratedUsed) {
        note = '该物品已占用亵渎槽'
        break
      }
      const target = targets.find((t) => t.targetId === action.targetId)
      next.desecratedUsed = true
      if (target && !familyBlocked(target.family, occupiedFamilies(next))) {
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
      const explicitCount = next.prefix.length + next.suffix.length
      const alreadyFractured = [...next.prefix, ...next.suffix].some((a) => a.fractured)
      if (alreadyFractured) {
        note = '物品已存在分裂词缀，不可重复使用分裂石'
        break
      }
      if (magicOnly || next.rarity !== 'rare' || explicitCount < 4) {
        note = '分裂石要求稀有装备至少有 4 条显式词缀'
        break
      }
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
    case 'serle': {
      if (!supportsSpecialSockets(next.baseCode)) {
        note = '该基底无装备镶嵌孔，不可镶嵌瑟雷的凯旋'
        break
      }
      if (!next.sockets.some((a) => a.statId === '__serle__')) {
        next.sockets.push({
          instanceId: nextId(),
          statId: '__serle__',
          family: null,
          gen: 'suffix',
          tier: 1,
          ilvl: next.itemLevel,
          weight: 0,
          source: 'socket',
          fractured: false,
          crafted: false,
          corrupted: false,
          label: "Serle's Triumph"
        })
      }
      note = "已镶嵌 Serle's Triumph（后缀上限 +1）"
      break
    }
    case 'astrid': {
      if (!supportsSpecialSockets(next.baseCode)) {
        note = '该基底无装备镶嵌孔，不可镶嵌阿斯垂德的创造'
        break
      }
      if (!next.sockets.some((a) => a.statId === '__astrid__')) {
        next.sockets.push({
          instanceId: nextId(),
          statId: '__astrid__',
          family: null,
          gen: 'suffix',
          tier: 1,
          ilvl: next.itemLevel,
          weight: 0,
          source: 'socket',
          fractured: false,
          crafted: false,
          corrupted: false,
          label: "Astrid's Creativity"
        })
      }
      note = "已镶嵌 Astrid's Creativity（工艺上限 +1）"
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

/** 光明之兆 + 湮灭石（沙盒定向清洗亵渎词缀，释放亵渎槽以便重新揭示）。 */
export function applySandboxLightAnnul(
  session: SandboxSession,
  targets: TargetAffixSpec[],
  priceTable: CraftPriceTable,
  rng: () => number = Math.random
): SandboxSession {
  const prevItem = cloneItem(session.item)
  const next = cloneItem(session.item)
  const costItems: MdpCostItem[] = [
    { currency: OMEN_LIGHT, count: 1 },
    { currency: 'Orb of Annulment', count: 1 }
  ]
  const costEx = actionCostEx(costItems, priceTable)
  const removed = removeOneMod(next, { desecratedOnly: true }, rng)
  const note = removed ? `光明洗亵渎：-${removed.label}` : '无可移除的亵渎词缀'
  const completed = targets.length > 0 && isGoal(toAbstract(next, targets))
  const entry: SandboxHistoryEntry = {
    step: session.history.length + 1,
    actionLabel: '光明之兆 + 湮灭石',
    costItems,
    costEx: removed ? costEx : 0,
    note,
    prevItem
  }
  return {
    ...session,
    item: next,
    spentEx: session.spentEx + (removed ? costEx : 0),
    history: [...session.history, entry],
    completed
  }
}
