/**
 * 全枚举状态图 MDP —— 动作成本分解(方法论 §6.3:边权 = 实时物价 × 期望使用量)。
 * 把一个 MdpAction 拆成「具体通货 × 期望数量」清单,供 UI 按 poe2scout 实时价求和,
 * 以及手册展示"该步要买什么"。
 *  - 通货变体(Greater/Perfect Exalted/Chaos Orb)与各预兆(定向/盛大/同化/削切/废止/加冕/炼金/
 *    死灵术/回响/领主系)分别计价;
 *  - 精髓用具体 essenceName、亵渎用骨头具体名 × 期望揭示轮数(3选1几何期望,回响=可重掷一次);
 *  - 预知(悉妮蔻拉的发丝):每轮发丝 ×1、失败打 1 级品质重置(品质通货价忽略不计),
 *    期望轮数 = action.lockTries(transition 回填);预兆/通货本体只在命中那轮消耗 ×1。
 * author: wangjie
 */
import type { MdpAction } from './actions'
import { MDP_CURRENCY } from './actions'
import type { CraftRoutePools, TargetAffixSpec } from '../types'
import { tierMatches } from '../state'
import { revealHitChance } from '../pool'
import { CHAOS_FLOORS, EXALT_FLOORS } from '../catalog'
import {
  OMEN_ALCH, OMEN_ANNUL, OMEN_CROWN, OMEN_CRYSTAL, OMEN_ECHOES, OMEN_ERASE, OMEN_EXALT,
  OMEN_GREATER_ANNUL, OMEN_GREATER_EXALT, OMEN_HOMO_CROWN, OMEN_HOMOGENISING, OMEN_LICH, OMEN_NECRO, OMEN_WHITTLE,
} from '../omens'

export interface MdpCostItem {
  /** 通货英文名(与 poe2scout 物价条目 Text 一致) */
  currency: string
  /** 期望使用数量(亵渎=期望揭示轮数,预知=期望轮数,其余=1) */
  count: number
}

/** 预知通货(悉妮蔻拉的发丝,poe2db: Hinekora's Lock) */
const HINEKORA = "Hinekora's Lock"

/** 骨头部位按物品类目(poe2db:jawbone=武器+箭袋 / rib=护甲 / collarbone=首饰;档位仅 Preserved 全类目可用) */
const BONE_ARMOUR = new Set(['Buckler', 'Focus', 'Shield', 'Helmet', 'Body Armour', 'Gloves', 'Boots'])
const BONE_JEWELLERY = new Set(['Amulet', 'Ring', 'Belt', 'Talisman'])
const BONE_MAP = new Set(['Waystone Low', 'Waystone Mid', 'Waystone Top'])
const BONE_JEWEL = new Set(['Ruby', 'Emerald', 'Sapphire', 'Diamond', 'Time-Lost Ruby', 'Time-Lost Emerald', 'Time-Lost Sapphire', 'Time-Lost Diamond'])
const boneFor = (baseCode: string): string => {
  if (BONE_ARMOUR.has(baseCode)) return 'Preserved Rib'
  if (BONE_JEWELLERY.has(baseCode)) return 'Preserved Collarbone'
  if (BONE_JEWEL.has(baseCode)) return 'Preserved Cranium'
  if (BONE_MAP.has(baseCode)) return 'Preserved Vertebrae'
  return 'Preserved Jawbone' // 武器/箭袋
}
/** 领主系预兆(保证专属词)只对武器/饰品亵渎生效(poe2db 原文) */
const lichOk = (baseCode: string): boolean => !BONE_ARMOUR.has(baseCode) && !BONE_JEWEL.has(baseCode) && !BONE_MAP.has(baseCode)

const targetById = (targets: TargetAffixSpec[], id?: string): TargetAffixSpec | undefined => targets.find((t) => t.targetId === id)


/**
 * 亵渎期望揭示轮数:目标在该侧亵渎池的权重占比 → 3 选 1 至少一条命中 → 几何期望;
 * 回响之兆 = 选项可重掷一次(命中率 1-(1-p₃)²)。近似:揭示池构成官方未公开。
 */
const desecrateReveals = (pools: CraftRoutePools, t: TargetAffixSpec | undefined, echoes: boolean): number => {
  if (!t) return 1
  const side = pools.desecrated.filter((m) => m.gen === t.gen)
  const total = side.reduce((a, m) => a + m.weight, 0)
  const tw = side.filter((m) => (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier)).reduce((a, m) => a + m.weight, 0)
  if (total <= 0 || tw <= 0) return 1
  const p3 = revealHitChance(tw / total, 3)
  const p = echoes ? 1 - (1 - p3) * (1 - p3) : p3
  return p > 0 ? 1 / p : 1
}

/** 目标对应的亵渎专属词名(Ulaman's/Amanamu's/Kurgal's)→ 领主系预兆名;非专属词返回 null */
const lichOmenFor = (pools: CraftRoutePools, t: TargetAffixSpec | undefined): string | null => {
  if (!t) return null
  const m = pools.desecrated.find((x) => x.gen === t.gen && (x.statId === t.statId || x.family === t.family))
  if (!m?.name) return null
  for (const [prefix, omen] of Object.entries(OMEN_LICH)) if (m.name.startsWith(prefix)) return omen
  return null
}

/** MDP 动作 → 具体通货×期望数量清单(物价缺失由调用方兜底) */
export function mdpCostItems(action: MdpAction, targets: TargetAffixSpec[], pools: CraftRoutePools, baseCode: string): MdpCostItem[] {
  const lockItems: MdpCostItem[] = action.lock ? [{ currency: HINEKORA, count: Math.max(1, action.lockTries ?? 1) }] : []
  switch (action.kind) {
    case 'exalt': {
      const orb = EXALT_FLOORS.find((v) => v.floor === action.minFloor)?.name ?? 'Exalted Orb'
      const items: MdpCostItem[] = [{ currency: orb, count: 1 }]
      if (action.gen) items.push({ currency: OMEN_EXALT[action.gen], count: 1 })
      if (action.greater) items.push({ currency: OMEN_GREATER_EXALT, count: 1 })
      if (action.homogenising) items.push({ currency: OMEN_HOMOGENISING, count: 1 })
      return [...items, ...lockItems]
    }
    case 'chaos': {
      const orb = CHAOS_FLOORS.find((v) => v.floor === action.minFloor)?.name ?? 'Chaos Orb'
      const items: MdpCostItem[] = [{ currency: orb, count: 1 }]
      if (action.removal === 'whittle') items.push({ currency: OMEN_WHITTLE, count: 1 })
      else if (action.removal) items.push({ currency: OMEN_ERASE[action.removal], count: 1 })
      return [...items, ...lockItems]
    }
    case 'annul': {
      const items: MdpCostItem[] = [{ currency: 'Orb of Annulment', count: 1 }]
      if (action.gen) items.push({ currency: OMEN_ANNUL[action.gen], count: 1 })
      if (action.annulCount === 2) items.push({ currency: OMEN_GREATER_ANNUL, count: 1 })
      return items
    }
    case 'regal': {
      const items: MdpCostItem[] = [{ currency: 'Regal Orb', count: 1 }]
      if (action.gen) items.push({ currency: OMEN_CROWN[action.gen], count: 1 })
      if (action.homogenising) items.push({ currency: OMEN_HOMO_CROWN, count: 1 })
      return items
    }
    case 'alchemy': {
      const items: MdpCostItem[] = [{ currency: 'Orb of Alchemy', count: 1 }]
      if (action.gen) items.push({ currency: OMEN_ALCH[action.gen], count: 1 })
      return items
    }
    case 'essence':
    case 'perfect-essence': {
      const t = targetById(targets, action.targetId)
      const perfect = action.kind === 'perfect-essence'
      const ess = t ? pools.essence.find((e) => e.isPerfect === perfect && e.gen === t.gen && (e.statId === t.statId || e.family === t.family)) : undefined
      const items: MdpCostItem[] = [{ currency: ess?.essenceName ?? MDP_CURRENCY[action.kind], count: 1 }]
      // 完美精髓删 1 随机词,宏边简化为"配结晶预兆定向删除、保护成型词"(macro §7.1) → 预兆计价
      if (perfect && t) items.push({ currency: OMEN_CRYSTAL[t.gen], count: 1 })
      return items
    }
    case 'desecrate': {
      const t = targetById(targets, action.targetId)
      const lich = lichOk(baseCode) ? lichOmenFor(pools, t) : null
      // 领主系预兆保证 1 条对应巫妖专属词 → 揭示必含目标(专属词目标时轮数=1)
      const reveals = lich ? 1 : desecrateReveals(pools, t, !!action.echoes)
      const items: MdpCostItem[] = [{ currency: boneFor(baseCode), count: reveals }]
      if (t?.gen) items.push({ currency: OMEN_NECRO[t.gen], count: reveals }) // 死灵术定向:保证加到目标侧
      if (lich) items.push({ currency: lich, count: 1 })
      if (action.echoes && !lich) items.push({ currency: OMEN_ECHOES, count: reveals })
      return items
    }
    case 'socket': {
      const t = targetById(targets, action.targetId)
      const rune = t ? pools.socket.find((sk) => sk.statId === t.statId) : undefined
      const items: MdpCostItem[] = [{ currency: MDP_CURRENCY.socket, count: 1 }] // Artificer's Orb 开孔
      if (rune) items.push({ currency: rune.name, count: 1 })
      return items
    }
    case 'fracture':
      return [{ currency: 'Fracturing Orb', count: 1 }, ...lockItems]
    case 'serle':
      return [{ currency: "Serle's Triumph", count: 1 }, { currency: MDP_CURRENCY.socket, count: 1 }]
    case 'astrid':
      return [{ currency: "Astrid's Creativity", count: 1 }, { currency: MDP_CURRENCY.socket, count: 1 }]
    default:
      return [{ currency: MDP_CURRENCY[action.kind], count: 1 }]
  }
}
