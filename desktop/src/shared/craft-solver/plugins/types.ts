/**
 * 可插拔赛季做装通货插件契约（craft-solver/plugins）。
 *
 * 设计目标：每个赛季的新做装机制（深渊遗骨、仪式预兆、探险合金、谵妄液化情感、后续 1.1+ 新赛季）
 * 都是一个自包含插件包，可独立启用/禁用、自带关联通货清单，求解器与 UI 通过插件注册表统一驱动，
 * 未来增删赛季通货无需重写核心求解器。
 *
 * author: wangjie
 */
import type { AbstractState } from '../mdp/state'
import type { MdpAction, MdpActionKind } from '../mdp/actions'
import type { CraftRoutePools, TargetAffixSpec } from '../types'

export type CraftPluginPackId =
  | 'core'
  | 'essences'
  | 'omens'
  | 'abyss'
  | 'fracture'
  | 'sockets'
  | 'expedition'
  | 'delirium'

export interface CraftPluginPack {
  id: CraftPluginPackId
  /** 赛季 / 玩法来源标记（如 Core / Ritual / Abyss / Expedition / Delirium）。 */
  seasonTag: string
  label: { cn: string; tw: string; en: string }
  desc: { cn: string; tw: string; en: string }
  /** 是否默认开启。 */
  defaultEnabled: boolean
  /** 不可关闭的基础包（核心通货）。 */
  locked?: boolean
  /** 本插件包激活的内置动作种类。 */
  actionKinds: readonly MdpActionKind[]
  /** 标记本包控制预兆与发丝变体。 */
  controlsOmens?: boolean
  /** 本包最常涉及的代表性通货英文名（供单价面板分组展示与价格补齐）。 */
  keyCurrencies: readonly string[]
  /** 可选扩展枚举钩子：供插件注入额外合法动作（如无预兆普通崇高、高阶/完美蜕变增幅富豪、新赛季专属动作）。 */
  extraEnumerate?: (
    s: AbstractState,
    targets: TargetAffixSpec[],
    pools: CraftRoutePools,
    ctx: {
      enabledPacks: ReadonlySet<CraftPluginPackId>
      allowPerfectTier: boolean
      baseCap: number
      magicOnly: boolean
      itemLevel: number
      homogenisingOk?: boolean
      allowLegacyOmens?: boolean
    }
  ) => MdpAction[]
}

export interface PluginEnumerateOptions {
  enabledPacks: ReadonlySet<CraftPluginPackId>
  /** 基底类目 code（用于推导单侧槽上限、纯魔法药剂限制及无孔饰品排除瑟雷/阿斯垂德） */
  baseCode?: string
  /** 基底物品等级（高阶/完美蜕变、增幅、富豪要求 itemLevel ≥ floor） */
  itemLevel?: number
  homogenisingOk?: boolean
  /** 是否允许 PoE2 0.3.0 已移除掉落的旧预兆（定向富豪 / 定向点金 / 盛大湮灭），默认 false。 */
  allowLegacyOmens?: boolean
  boneFloors?: number[]
  /** 是否允许高阶/完美阶通货（经济模式下可关闭完美阶与发丝）。 */
  allowPerfectTier?: boolean
  /** 是否允许悉妮蔻拉的发丝（经济模式下关闭）。 */
  allowLock?: boolean
  /** 是否允许单价过高的高端预兆。 */
  allowExpensiveOmens?: boolean
}
