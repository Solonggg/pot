/**
 * 全枚举状态图 MDP —— 阶段②(前半):动作枚举(方法论 §5)。
 * 在抽象状态上枚举【全部合法动作】(canApply 抽象版:据稀有度/槽位/制造槽/亵渎槽/池覆盖判定),
 * 只生成合法动作、不含转移(随机通货转移见 transition.ts,宏边见 macro.ts)。
 * 宏边动作(精髓/亵渎)按【可覆盖的每个剩余目标】展开、带 targetId(MDP 分别择优)。§5.2 预兆叠加先不展开。
 * author: wangjie
 */
import type { AbstractState } from './state'
import { slotUsage } from './state'
import type { CraftRoutePools, TargetAffixSpec } from '../types'
import { tierMatches } from '../state'
import { EXALT_FLOORS } from '../catalog'
import type { SolEssence, SolMod, SolSocket } from '../index'

export type MdpActionKind =
  | 'transmute'
  | 'alchemy'
  | 'augment'
  | 'regal'
  | 'exalt'
  | 'chaos'
  | 'annul'
  | 'essence'
  | 'perfect-essence'
  | 'desecrate'
  | 'socket'
  | 'fracture'

export interface MdpAction {
  kind: MdpActionKind
  label: string
  /** 定向动作(崇高)或宏边锚定目标所在侧 */
  gen?: 'prefix' | 'suffix'
  /** 宏边(精髓/亵渎)锚定的目标 id */
  targetId?: string
  /** 崇高变体的 min_mod_level 缩池下限(基础=0 / Greater=35 / Perfect=50) */
  minFloor?: number
  /** 强效崇高预兆(数量维度):一次加 2 词。与 gen(方向)、minFloor(变体)正交可叠加 */
  greater?: boolean
  /** 同化预兆(同化维度):只加 tag 与现有词有交集的词(戒指专用)。正交可叠加 gen/minFloor/greater */
  homogenising?: boolean
}

/** 稀有物前/后缀各 3 槽 */
const SIDE_CAP = 3

const essenceCoversTarget = (essences: SolEssence[], t: TargetAffixSpec, perfect: boolean): boolean =>
  // 普通精髓(蓝→金)只保证「出现」、不保 T 阶,仅当目标不限 T(tier.mode==='any')才算保证;完美精髓保顶阶
  (perfect || t.tier.mode === 'any') &&
  essences.some((e) => e.isPerfect === perfect && e.gen === t.gen && (e.statId === t.statId || e.family === t.family))

const desecrateCoversTarget = (mods: SolMod[], t: TargetAffixSpec): boolean =>
  mods.some((m) => m.gen === t.gen && (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier))

const socketCoversTarget = (socks: SolSocket[], t: TargetAffixSpec): boolean => socks.some((sk) => sk.statId === t.statId)

/** 枚举抽象状态下的全部合法动作(§5;不含转移)。goal / 腐化 → 无动作(吸收态) */
export function enumerateActions(s: AbstractState, targets: TargetAffixSpec[], pools: CraftRoutePools, homogenisingOk = false): MdpAction[] {
  if (s.corrupted) return []
  const missing = targets.filter((_, i) => s.targetHits[i] === 'miss')
  if (missing.length === 0) return []

  const use = slotUsage(s, targets)
  const openPrefix = use.prefix < SIDE_CAP
  const openSuffix = use.suffix < SIDE_CAP
  const total = use.prefix + use.suffix
  const missGen = new Set(missing.map((t) => t.gen))
  const openOn = (gen: 'prefix' | 'suffix') => (gen === 'prefix' ? openPrefix : openSuffix)
  const acts: MdpAction[] = []

  if (s.rarity === 'normal') {
    acts.push({ kind: 'transmute', label: '蜕变石' })
    acts.push({ kind: 'alchemy', label: '点金石' })
  } else if (s.rarity === 'magic') {
    if (total < 2) acts.push({ kind: 'augment', label: '增幅石' })
    acts.push({ kind: 'regal', label: '富豪石' })
    acts.push({ kind: 'alchemy', label: '点金石' }) // poe2db 0.5:点金可用于 Normal 或 Magic,补到 4 词
    // PoE2 无制造槽/次数限制(poe2db 核实):普通精髓天然一次性(仅 magic→rare)
    for (const t of missing) if (essenceCoversTarget(pools.essence, t, false)) acts.push({ kind: 'essence', label: '精髓', gen: t.gen, targetId: t.targetId })
  } else {
    // rare
    // 崇高石 = 预兆正交维度笛卡尔积(§5.2):方向 gen × 变体 minFloor × 数量 greater × 同化 homogenising
    for (const gen of ['prefix', 'suffix'] as const) {
      if (!openOn(gen) || !missGen.has(gen)) continue
      const usedSide = gen === 'prefix' ? use.prefix : use.suffix
      const floors = [0, ...EXALT_FLOORS.map((v) => v.floor)] // 变体维度(基础/Greater/Perfect 缩池)
      const counts = usedSide <= 1 ? [1, 2] : [1] // 数量维度(强效加 2 词需 ≥2 空槽)
      const homos = homogenisingOk && s.targetHits.some((h) => h !== 'miss') ? [false, true] : [false] // 同化维度(戒指 + 有锚点)
      for (const floor of floors) for (const count of counts) for (const homo of homos) {
        acts.push({
          kind: 'exalt',
          label: '崇高石' + (floor ? '·高阶' : '') + (count === 2 ? '·盛大' : '') + (homo ? '·同化' : ''),
          gen,
          ...(floor ? { minFloor: floor } : {}),
          ...(count === 2 ? { greater: true } : {}),
          ...(homo ? { homogenising: true } : {}),
        })
      }
    }
    if (total >= 1) acts.push({ kind: 'chaos', label: '混沌石' })
    if (total >= 1) acts.push({ kind: 'annul', label: '湮灭石' })
    if (total >= 1) {
      for (const t of missing) if (essenceCoversTarget(pools.essence, t, true)) acts.push({ kind: 'perfect-essence', label: '完美精髓', gen: t.gen, targetId: t.targetId })
    }
    if (!s.desecratedUsed) {
      for (const t of missing) if (openOn(t.gen) && desecrateCoversTarget(pools.desecrated, t)) acts.push({ kind: 'desecrate', label: '遗骨亵渎', gen: t.gen, targetId: t.targetId })
    }
    // 分裂石锁定:≥4 词、有已命中(非裂界)目标、未分裂 → 锁定保护该词免疫后续删除
    if (!s.fractureUsed && total >= 4 && s.targetHits.some((h) => h === 'hit')) acts.push({ kind: 'fracture', label: '分裂石' })
  }
  // socket 镶嵌(符文/魂核孔):独立于稀有度与前后缀槽,只要目标 source='socket' 且 socket 池覆盖 statId
  for (const t of missing) if (t.source === 'socket' && socketCoversTarget(pools.socket, t)) acts.push({ kind: 'socket', label: '符文/魂核', gen: t.gen, targetId: t.targetId })
  return acts
}

/** MDP 动作 → 对应通货英文名(供成本计算:乘以通货实时价)。宏边取代表性通货 */
export const MDP_CURRENCY: Record<MdpActionKind, string> = {
  transmute: 'Orb of Transmutation',
  alchemy: 'Orb of Alchemy',
  augment: 'Orb of Augmentation',
  regal: 'Regal Orb',
  exalt: 'Exalted Orb',
  chaos: 'Chaos Orb',
  annul: 'Orb of Annulment',
  essence: 'Essence',
  'perfect-essence': 'Perfect Essence',
  desecrate: 'Abyssal Bone',
  socket: "Artificer's Orb",
  fracture: 'Fracturing Orb',
}
