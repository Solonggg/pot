/**
 * 做装通货模型引擎（纯函数，零依赖，可测）。
 *
 * 职责：读 catalog.ts 的声明式数据，对给定物品状态判定「哪些通货可用」并计算状态转移。
 * 不含任何按通货 id 写死的分支——新增/删除/改通货只动 catalog 数据，引擎不变。
 *
 * 稀有度术语统一用官方命名：普通 normal / 魔法 magic / 稀有 rare / 传奇 unique；
 * 腐化（corrupted）是正交布尔标志，腐化后禁止一切操作。
 * author: wangjie
 */
import { CATALOG } from './catalog'

export type Rarity = 'normal' | 'magic' | 'rare' | 'unique'
export type Side = 'prefix' | 'suffix'
/** 物品标签：用于按基底门控（武器/护甲/首饰…），由调用方按基底类别填入 */
export type ItemTag = 'weapon' | 'armour' | 'jewellery' | 'jewel' | 'flask'
export type Category = 'orb' | 'essence' | 'bone' | 'catalyst' | 'rune' | 'quality' | 'special'

/** 官方稀有度三语标签 */
export const RARITY_LABEL: Record<Rarity, { en: string; cn: string; tw: string }> = {
  normal: { en: 'Normal', cn: '普通', tw: '普通' },
  magic: { en: 'Magic', cn: '魔法', tw: '魔法' },
  rare: { en: 'Rare', cn: '稀有', tw: '稀有' },
  unique: { en: 'Unique', cn: '传奇', tw: '傳奇' }
}

/** 物品状态（参考手册 §11.1：稀有度 + 前/后缀数 + 制造/亵渎槽 + 裂界/腐化 + 品质/孔位） */
export interface ItemState {
  rarity: Rarity
  prefix: number
  suffix: number
  /** 制造词缀槽已用（0/1，精髓/合金占用，不可被混沌/无效移除） */
  crafted: number
  /** 亵渎词缀槽已用（0/1，遗骨占用，独立于前后缀位） */
  desecrated: number
  /** 已裂界（永久锁定）词缀数 */
  fractured: number
  corrupted: boolean
  quality: number
  sockets: number
  maxPrefix: number
  maxSuffix: number
  /** 基底类别代码（如 'Ring'），与 craft.json 的 class code 对齐 */
  itemClass: string
  /** 基底标签，用于催化剂/磨刀石等按类别门控 */
  tags: ItemTag[]
}

/** 前置条件：全部字段为 AND；缺省字段不约束 */
export interface Precondition {
  rarity: Rarity[]
  /** 需要制造槽为空 */
  craftedFree?: boolean
  /** 需要亵渎槽为空 */
  desecratedFree?: boolean
  /** 需要未裂界 */
  notFractured?: boolean
  /** 总词缀（前+后）下限 */
  minMods?: number
  /** 总词缀（前+后）上限 */
  maxMods?: number
  /** 需要至少一个空词缀位（受 maxPrefix/maxSuffix 与总数 6 约束） */
  openAffix?: boolean
  /** 限定基底标签（任一命中即可）；缺省 = 不限 */
  itemTags?: ItemTag[]
  /** 限定基底类别代码（任一命中即可）；缺省 = 不限 */
  itemClasses?: string[]
}

/** 效果：声明式状态转移意图，由 apply() 解释执行 */
export interface Effect {
  setRarity?: Rarity
  /** 随机加 N 条显式词缀（按空位分配） */
  addMods?: number
  /** 随机移除 N 条显式词缀 */
  removeMods?: number
  /** 额外加 1 条确定性（保证）词缀，如精髓保证 / 遗骨揭示 */
  guarantee?: boolean
  useCrafted?: boolean
  useDesecrated?: boolean
  fracture?: boolean
  corrupt?: boolean
  /** 品质增量（%），由 apply 截断到上限 */
  quality?: number
  /** 孔位增量 */
  socket?: number
  /** 重 roll：values=只动数值不变结构；mods=重随机词缀（改造石） */
  reroll?: 'values' | 'mods'
  toUnique?: boolean
}

/** 一条做装通货（机制类型）。`since`/`until` 控制版本可用性 */
export interface Currency {
  id: string
  name: { en: string; cn: string; tw: string }
  category: Category
  /** 是否产生确定性结果（精髓/符文/品质）vs RNG */
  deterministic: boolean
  pre: Precondition
  effect: Effect
  /** 起始可用版本（含），缺省=一直可用 */
  since?: string
  /** 移除版本（不含），缺省=未移除 */
  until?: string
  note?: string
}

export { CATALOG }

/** 语义化版本比较：'0.5.0' vs '0.5.1' → 负/零/正 */
export function compareVersion(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/** 取指定游戏版本下生效的目录（按 since/until 过滤）。缺省取全量。 */
export function catalogFor(version?: string, catalog: Currency[] = CATALOG): Currency[] {
  if (!version) return catalog
  return catalog.filter((c) => {
    if (c.since && compareVersion(version, c.since) < 0) return false
    if (c.until && compareVersion(version, c.until) >= 0) return false
    return true
  })
}

/** 默认物品状态：给基底类别与标签，生成一件空白普通装 */
export function freshState(itemClass: string, tags: ItemTag[] = []): ItemState {
  return {
    rarity: 'normal',
    prefix: 0,
    suffix: 0,
    crafted: 0,
    desecrated: 0,
    fractured: 0,
    corrupted: false,
    quality: 0,
    sockets: 0,
    maxPrefix: 3,
    maxSuffix: 3,
    itemClass,
    tags
  }
}

const totalMods = (s: ItemState): number => s.prefix + s.suffix
const hasOpenAffix = (s: ItemState): boolean =>
  totalMods(s) < s.maxPrefix + s.maxSuffix && totalMods(s) < 6 && (s.prefix < s.maxPrefix || s.suffix < s.maxSuffix)

/** 判定某通货能否作用于当前物品状态（腐化是通用禁止门） */
export function canApply(state: ItemState, cur: Currency): boolean {
  if (state.corrupted) return false
  const p = cur.pre
  if (!p.rarity.includes(state.rarity)) return false
  if (p.craftedFree && state.crafted > 0) return false
  if (p.desecratedFree && state.desecrated > 0) return false
  if (p.notFractured && state.fractured > 0) return false
  const n = totalMods(state)
  if (p.minMods != null && n < p.minMods) return false
  if (p.maxMods != null && n > p.maxMods) return false
  if (p.openAffix && !hasOpenAffix(state)) return false
  if (p.itemTags && !p.itemTags.some((t) => state.tags.includes(t))) return false
  if (p.itemClasses && !p.itemClasses.includes(state.itemClass)) return false
  return true
}

/** 当前状态下全部可用通货 */
export function applicable(state: ItemState, version?: string): Currency[] {
  return catalogFor(version).filter((c) => canApply(state, c))
}

/** 在空闲词缀位上分配 N 条随机词缀，返回更新后的 prefix/suffix（尽量均衡，遵守上限与总数 6） */
function fillMods(prefix: number, suffix: number, maxP: number, maxS: number, n: number): { prefix: number; suffix: number } {
  for (let i = 0; i < n; i++) {
    const total = prefix + suffix
    if (total >= 6) break
    const canP = prefix < maxP
    const canS = suffix < maxS
    if (!canP && !canS) break
    // 优先补少的一侧，结构更接近实际做装期望
    if (canP && (!canS || prefix <= suffix)) prefix++
    else suffix++
  }
  return { prefix, suffix }
}

/**
 * 应用通货，返回新状态（不可变）。
 * 这是「期望/合法路径」上的状态转移，不做 RNG 抽样（成本/概率由 craft-solver 负责）。
 * 调用前应先 canApply 校验。
 */
export function apply(state: ItemState, cur: Currency): ItemState {
  const e = cur.effect
  const s: ItemState = { ...state, tags: [...state.tags] }

  if (e.setRarity) s.rarity = e.setRarity
  if (e.toUnique) s.rarity = 'unique'

  if (e.removeMods) {
    // 随机移除：从词缀多的一侧扣，受保护（裂界/制造）的不在此模型细分，按总数处理
    for (let i = 0; i < e.removeMods; i++) {
      if (s.prefix >= s.suffix && s.prefix > 0) s.prefix--
      else if (s.suffix > 0) s.suffix--
    }
  }
  if (e.addMods) {
    const filled = fillMods(s.prefix, s.suffix, s.maxPrefix, s.maxSuffix, e.addMods)
    s.prefix = filled.prefix
    s.suffix = filled.suffix
  }
  if (e.guarantee && !e.useDesecrated) {
    // 保证词缀占一个前/后缀位（具体侧由个体精髓决定，这里按空位补）
    const filled = fillMods(s.prefix, s.suffix, s.maxPrefix, s.maxSuffix, 1)
    s.prefix = filled.prefix
    s.suffix = filled.suffix
  }
  if (e.useCrafted) s.crafted = 1
  if (e.useDesecrated) s.desecrated = 1 // 亵渎词缀独立槽，不占前后缀位
  if (e.fracture) s.fractured = Math.max(1, s.fractured)
  if (e.corrupt) s.corrupted = true
  if (e.quality) s.quality = Math.min(qualityCap(s), s.quality + e.quality)
  if (e.socket) s.sockets += e.socket
  // reroll(values/mods) 不改变结构性计数，状态不变

  return s
}

/** 品质上限：裂隙之戒 50%，其余 20% */
function qualityCap(s: ItemState): number {
  return s.itemClass.toLowerCase().includes('breach') ? 50 : 20
}
