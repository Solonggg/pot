/**
 * 全枚举状态图 MDP —— 阶段②(前半):动作枚举(方法论 §5)。
 * 在抽象状态上枚举【全部合法动作】(据稀有度/槽位/工艺上限/亵渎槽/池覆盖判定),
 * 只生成合法动作、不含转移(随机通货转移见 transition.ts,宏边见 macro.ts)。
 *
 * 预兆正交维度模型(§5.2,同维度互斥/异维度可叠加,动作 = 通货 × ∏(各维度选一)):
 *  - exalt:  方向(gen=Sinistral/Dextral Exaltation) × 变体(minFloor=Greater/Perfect) ×
 *            数量(greater=盛大) × 同化(homogenising) × 预知(lock=悉妮蔻拉的发丝)
 *  - chaos:  删除维度(removal: 抹除定向 prefix/suffix / whittle=削切删最低档) ×
 *            变体(minFloor,约束加词) × 预知(lock)
 *  - annul:  方向(gen=废止定向) × 数量(annulCount=2 大幅废止)
 *  - regal:  方向(gen=加冕定向) × 同化(homogenising=均匀加冕)
 *  - alchemy: 方向(gen=炼金定向,指定侧拉满)
 *  - desecrate: 方向(gen,死灵术定向) × 重掷(echoes=深渊回响)
 *  - fracture: 预知(lock=只在锁中目标时才用)
 *  - serle/astrid: 镶嵌 Serle's Triumph(后缀上限+1)/Astrid's Creativity(工艺上限+1),各限 1
 * author: wangjie
 */
import type { AbstractState } from './state'
import { craftedCap, sideCap, slotUsage } from './state'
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
  | 'serle'
  | 'astrid'

export interface MdpAction {
  kind: MdpActionKind
  label: string
  /** 加词方向维度(崇高/富豪/点金定向)或宏边锚定目标所在侧 */
  gen?: 'prefix' | 'suffix'
  /** 宏边(精髓/亵渎/镶嵌)锚定的目标 id */
  targetId?: string
  /** 崇高/混沌变体的 min_mod_level 缩池下限(基础=0 / Greater=35 / Perfect=50,只约束加词) */
  minFloor?: number
  /** 强效崇高预兆(数量维度):一次加 2 词 */
  greater?: boolean
  /** 同化维度:只加 tag 与现有词有交集的词(崇高=均匀喜悦 / 富豪=均匀加冕) */
  homogenising?: boolean
  /** 混沌删除维度:定向删(抹除) / whittle=削切(删 modifier level 最低词) */
  removal?: 'prefix' | 'suffix' | 'whittle'
  /** 湮灭数量维度:2=大幅废止之兆(一次删 2) */
  annulCount?: 2
  /** 预知维度(悉妮蔻拉的发丝):预知结果、只在前进时才消耗通货,失败打品质重置 */
  lock?: boolean
  /** lock 变体的期望预知轮数(=1/前进概率,transition 计算后回填,cost 计价用) */
  lockTries?: number
  /** 亵渎重掷维度(深渊回响之兆):揭示选项可重掷一次 */
  echoes?: boolean
}

const essenceCoversTarget = (essences: SolEssence[], t: TargetAffixSpec, perfect: boolean): boolean =>
  // 普通精髓(蓝→金)只保证「出现」、不保 T 阶,仅当目标不限 T(tier.mode==='any')才算保证;完美精髓保顶阶
  (perfect || t.tier.mode === 'any') &&
  essences.some((e) => e.isPerfect === perfect && e.gen === t.gen && (e.statId === t.statId || e.family === t.family))

const desecrateCoversTarget = (mods: SolMod[], t: TargetAffixSpec): boolean =>
  mods.some((m) => m.gen === t.gen && (m.statId === t.statId || m.family === t.family) && tierMatches(m.tier, t.tier))

const socketCoversTarget = (socks: SolSocket[], t: TargetAffixSpec): boolean => socks.some((sk) => sk.statId === t.statId)

/**
 * 枚举抽象状态下的全部合法动作(§5;不含转移)。goal / 腐化 → 无动作(吸收态)。
 * boneFloors = 该物品类目可用的遗骨档 min_mod_level（[0]=仅 Preserved / [0,40]=Preserved+Ancient），
 * 由 solve 从 bonesForBase(baseCode) 派生传入（AbstractState 不含 baseCode）。
 */
export function enumerateActions(s: AbstractState, targets: TargetAffixSpec[], pools: CraftRoutePools, homogenisingOk = false, boneFloors: number[] = [0]): MdpAction[] {
  if (s.corrupted) return []
  const missing = targets.filter((_, i) => s.targetHits[i] === 'miss')
  if (missing.length === 0) return []

  const use = slotUsage(s, targets)
  const openPrefix = use.prefix < sideCap(s, 'prefix')
  const openSuffix = use.suffix < sideCap(s, 'suffix')
  const total = use.prefix + use.suffix
  const missGen = new Set(missing.map((t) => t.gen))
  const openOn = (gen: 'prefix' | 'suffix') => (gen === 'prefix' ? openPrefix : openSuffix)
  const acts: MdpAction[] = []
  const anchored = s.targetHits.some((h) => h !== 'miss') // 同化需要锚点(§4.3-A 忽略填充 tag)

  if (s.rarity === 'normal') {
    acts.push({ kind: 'transmute', label: '蜕变石' })
    for (const gen of [undefined, 'prefix', 'suffix'] as const) acts.push({ kind: 'alchemy', label: '点金石', ...(gen ? { gen } : {}) })
  } else if (s.rarity === 'magic') {
    if (total < 2) acts.push({ kind: 'augment', label: '增幅石' })
    // 富豪 = 方向(加冕) × 同化(均匀加冕) 维度
    for (const gen of [undefined, 'prefix', 'suffix'] as const) {
      for (const homo of homogenisingOk && anchored ? [false, true] : [false]) {
        if (gen && (!openOn(gen) || !missGen.has(gen))) continue
        acts.push({ kind: 'regal', label: '富豪石', ...(gen ? { gen } : {}), ...(homo ? { homogenising: true } : {}) })
      }
    }
    for (const gen of [undefined, 'prefix', 'suffix'] as const) acts.push({ kind: 'alchemy', label: '点金石', ...(gen ? { gen } : {}) }) // poe2db 0.5:点金可用于 magic
    // 0.5 工艺词缀上限(补丁:"only have 1 crafted modifier at a time";Astrid 提到 2)
    if (s.craftedCount < craftedCap(s)) {
      for (const t of missing) if (essenceCoversTarget(pools.essence, t, false)) acts.push({ kind: 'essence', label: '精髓', gen: t.gen, targetId: t.targetId })
    }
  } else {
    // rare
    // 崇高石 = 方向 × 变体 × 数量 × 同化 × 预知 维度笛卡尔积(§5.2)
    for (const gen of ['prefix', 'suffix'] as const) {
      if (!openOn(gen) || !missGen.has(gen)) continue
      const usedSide = gen === 'prefix' ? use.prefix : use.suffix
      const floors = [0, ...EXALT_FLOORS.map((v) => v.floor)]
      const counts = sideCap(s, gen) - usedSide >= 2 ? [1, 2] : [1] // 强效加 2 词需 ≥2 空槽
      const homos = homogenisingOk && anchored ? [false, true] : [false]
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
    if (total >= 1) {
      // 混沌 = 删除维度(随机/抹除定向/削切) × 变体(minFloor) × 预知
      for (const removal of [undefined, 'prefix', 'suffix', 'whittle'] as const) {
        if ((removal === 'prefix' || removal === 'suffix') && (removal === 'prefix' ? use.prefix : use.suffix) === 0) continue // 定向删除侧无词
        for (const floor of [0, ...EXALT_FLOORS.map((v) => v.floor)]) for (const lock of [false, true]) {
          acts.push({
            kind: 'chaos',
            label: '混沌石' + (removal === 'whittle' ? '·削切' : removal ? '·抹除' : '') + (floor ? '·高阶' : '') + (lock ? '·预知' : ''),
            ...(removal ? { removal } : {}),
            ...(floor ? { minFloor: floor } : {}),
            ...(lock ? { lock: true } : {}),
          })
        }
      }
      // 湮灭 = 方向(废止) × 数量(大幅废止)
      for (const gen of [undefined, 'prefix', 'suffix'] as const) {
        if (gen && (gen === 'prefix' ? use.prefix : use.suffix) === 0) continue
        for (const two of total >= 2 ? [false, true] : [false]) {
          acts.push({ kind: 'annul', label: '湮灭石' + (gen ? '·废止' : '') + (two ? '·大幅' : ''), ...(gen ? { gen } : {}), ...(two ? { annulCount: 2 as const } : {}) })
        }
      }
    }
    if (total >= 1 && s.craftedCount < craftedCap(s)) {
      for (const t of missing) if (essenceCoversTarget(pools.essence, t, true)) acts.push({ kind: 'perfect-essence', label: '完美精髓', gen: t.gen, targetId: t.targetId })
    }
    if (!s.desecratedUsed) {
      // 亵渎 = 档位(Preserved floor=0 / Ancient floor=40，保底 mod level≥40) × 重掷(回响) 维度
      for (const t of missing) if (openOn(t.gen) && desecrateCoversTarget(pools.desecrated, t)) {
        for (const floor of boneFloors) for (const echoes of [false, true]) {
          acts.push({
            kind: 'desecrate',
            label: '遗骨亵渎' + (floor ? '·古老' : '') + (echoes ? '·回响' : ''),
            gen: t.gen, targetId: t.targetId,
            ...(floor ? { minFloor: floor } : {}),
            ...(echoes ? { echoes: true } : {}),
          })
        }
      }
    }
    // 分裂石锁定:≥4 词、有已命中(非裂界)目标、未分裂;lock 变体 = 预知只在锁中目标时才用
    if (!s.fractureUsed && total >= 4 && s.targetHits.some((h) => h === 'hit')) {
      for (const lock of [false, true]) acts.push({ kind: 'fracture', label: '分裂石' + (lock ? '·预知' : ''), ...(lock ? { lock: true } : {}) })
    }
  }
  // 镶嵌类(不限稀有度):符文/魂核目标、Serle(+1 后缀)、Astrid(工艺+1)
  for (const t of missing) if (t.source === 'socket' && socketCoversTarget(pools.socket, t)) acts.push({ kind: 'socket', label: '符文/魂核', gen: t.gen, targetId: t.targetId })
  if (!s.serleUsed && missGen.has('suffix')) acts.push({ kind: 'serle', label: '瑟雷的凯旋(+1后缀)' })
  if (!s.astridUsed && s.craftedCount >= craftedCap(s) && missing.some((t) => essenceCoversTarget(pools.essence, t, true) || (s.rarity === 'magic' && essenceCoversTarget(pools.essence, t, false)))) {
    acts.push({ kind: 'astrid', label: '阿斯垂德的创造(工艺+1)' })
  }
  return acts
}

/** MDP 动作 → 对应通货英文名(供成本计算兜底;精确组合计价见 cost.ts mdpCostItems) */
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
  serle: "Serle's Triumph",
  astrid: "Astrid's Creativity",
}
