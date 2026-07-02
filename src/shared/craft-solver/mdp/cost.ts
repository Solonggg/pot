/**
 * 全枚举状态图 MDP —— 动作成本分解(方法论 §6.3:边权 = 实时物价 × 期望使用量)。
 * 把一个 MdpAction 拆成「具体通货 × 期望数量」清单,供 UI 按 poe2scout 实时价求和,
 * 以及手册展示"该步要买什么"。修复旧版三类系统性计价错误:
 *  ① exalt 的变体(Greater/Perfect Exalted Orb)与预兆(定向/盛大/同化)全按普通崇高石一个价 → 免费滥用最强组合;
 *  ② 'Essence'/'Abyssal Bone' 泛名在物价表查不到 → 宏边恒按 1E 兜底,完美精髓/亡骨被严重低估;
 *  ③ 亵渎宏边按 1 次骨头计,忽略"揭示 3 选 1 循环到命中"的期望轮数。
 * author: wangjie
 */
import type { MdpAction } from './actions'
import { MDP_CURRENCY } from './actions'
import type { CraftRoutePools, TargetAffixSpec } from '../types'
import { tierMatches } from '../state'
import { revealHitChance } from '../pool'
import { EXALT_FLOORS } from '../catalog'
import { OMEN_CRYSTAL, OMEN_EXALT, OMEN_HOMOGENISING } from '../omens'

export interface MdpCostItem {
  /** 通货英文名(与 poe2scout 物价条目 Text 一致) */
  currency: string
  /** 期望使用数量(亵渎=期望揭示轮数,其余=1) */
  count: number
}

/** 骨头部位按物品类目(poe2db:jawbone=武器+箭袋 / rib=护甲 / collarbone=首饰;档位仅 Preserved 全类目可用) */
const BONE_ARMOUR = new Set(['Buckler', 'Focus', 'Shield', 'Helmet', 'Body Armour', 'Gloves', 'Boots'])
const BONE_JEWELLERY = new Set(['Amulet', 'Ring', 'Belt', 'Talisman'])
const boneFor = (baseCode: string): string => {
  if (BONE_ARMOUR.has(baseCode)) return 'Preserved Rib'
  if (BONE_JEWELLERY.has(baseCode)) return 'Preserved Collarbone'
  if (baseCode === 'Jewel') return 'Preserved Cranium'
  return 'Preserved Jawbone' // 武器/箭袋
}

const targetById = (targets: TargetAffixSpec[], id?: string): TargetAffixSpec | undefined => targets.find((t) => t.targetId === id)

/** 亵渎期望揭示轮数:目标在该侧亵渎池的权重占比 → 3 选 1 至少一条命中 → 几何期望(近似,揭示池构成官方未公开) */
const desecrateReveals = (pools: CraftRoutePools, t: TargetAffixSpec | undefined): number => {
  if (!t) return 1
  const side = pools.desecrated.filter((m) => m.gen === t.gen)
  const total = side.reduce((a, m) => a + m.weight, 0)
  const tw = side.filter((m) => (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier)).reduce((a, m) => a + m.weight, 0)
  if (total <= 0 || tw <= 0) return 1
  const p = revealHitChance(tw / total, 3)
  return p > 0 ? 1 / p : 1
}

/** MDP 动作 → 具体通货×期望数量清单(物价缺失由调用方兜底) */
export function mdpCostItems(action: MdpAction, targets: TargetAffixSpec[], pools: CraftRoutePools, baseCode: string): MdpCostItem[] {
  switch (action.kind) {
    case 'exalt': {
      const orb = EXALT_FLOORS.find((v) => v.floor === action.minFloor)?.name ?? 'Exalted Orb'
      const items: MdpCostItem[] = [{ currency: orb, count: 1 }]
      if (action.gen) items.push({ currency: OMEN_EXALT[action.gen], count: 1 })
      if (action.greater) items.push({ currency: 'Omen of Greater Exaltation', count: 1 })
      if (action.homogenising) items.push({ currency: OMEN_HOMOGENISING, count: 1 })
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
      return [{ currency: boneFor(baseCode), count: desecrateReveals(pools, t) }]
    }
    case 'socket': {
      const t = targetById(targets, action.targetId)
      const rune = t ? pools.socket.find((sk) => sk.statId === t.statId) : undefined
      const items: MdpCostItem[] = [{ currency: MDP_CURRENCY.socket, count: 1 }] // Artificer's Orb 开孔
      if (rune) items.push({ currency: rune.name, count: 1 })
      return items
    }
    default:
      return [{ currency: MDP_CURRENCY[action.kind], count: 1 }]
  }
}
