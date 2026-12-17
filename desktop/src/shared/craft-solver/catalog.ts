/**
 * 声明式货币 catalog（design §6.1）：崇高/混沌变体缩池阈值与遗骨变体的机制参数常量。
 * 行为规则在 behaviors/*.ts 手写，本文件是与之配套的变体参数——机制参数随代码走
 * （参数变化必然伴随机制改版发版），不再经 game.db 表注入。
 * 出处纪律：每个常量必须注明 poe2db / poe2wiki / 官方客户端来源。
 * author: wangjie
 */

export interface ExaltVariant { name: string; minModLevel: number }

/**
 * 崇高石变体的 min_mod_level（高阶池下限：只在 required_ilvl ≥ 此值的高阶词缀池新增）。
 * 出处：poe2wiki 确证 Exalted=0 / Greater=35 / Perfect=50。
 */
export const EXALT_VARIANTS: ExaltVariant[] = [
  { name: 'Exalted Orb', minModLevel: 0 },
  { name: 'Greater Exalted Orb', minModLevel: 35 },
  { name: 'Perfect Exalted Orb', minModLevel: 50 }
]

/** 完美崇高 min_mod_level（= EXALT_VARIANTS 中 Perfect 变体），guaranteed 缩池用 */
export const PERFECT_EXALT_MIN_LEVEL = 50

/** 带 floor 的高阶崇高变体（供 propagators 缩池），排除基础 Exalted（minModLevel=0 不缩池） */
export const EXALT_FLOORS: { name: string; floor: number }[] = EXALT_VARIANTS
  .filter((v) => v.minModLevel > 0)
  .map((v) => ({ name: v.name, floor: v.minModLevel }))

/** 混沌石变体（min_mod_level 只约束加词侧）。出处：poe2db 核实 Greater=35 / Perfect=50。 */
export const CHAOS_FLOORS: { name: string; floor: number }[] = [
  { name: 'Greater Chaos Orb', floor: 35 },
  { name: 'Perfect Chaos Orb', floor: 50 }
]

/** 蜕变石高阶变体（poe2db 0.5/1.0 核实：Greater=44 / Perfect=70，要求物品等级 ≥ floor）。 */
export const TRANSMUTE_FLOORS: { name: string; floor: number }[] = [
  { name: 'Greater Orb of Transmutation', floor: 44 },
  { name: 'Perfect Orb of Transmutation', floor: 70 }
]

/** 增幅石高阶变体（poe2db 0.5/1.0 核实：Greater=44 / Perfect=70，要求物品等级 ≥ floor）。 */
export const AUGMENT_FLOORS: { name: string; floor: number }[] = [
  { name: 'Greater Orb of Augmentation', floor: 44 },
  { name: 'Perfect Orb of Augmentation', floor: 70 }
]

/** 富豪石高阶变体（poe2db 0.5/1.0 核实：Greater=35 / Perfect=50，要求物品等级 ≥ floor）。 */
export const REGAL_FLOORS: { name: string; floor: number }[] = [
  { name: 'Greater Regal Orb', floor: 35 },
  { name: 'Perfect Regal Orb', floor: 50 }
]

const MAGIC_ONLY_BASES = new Set([
  'LifeFlask',
  'ManaFlask',
  'UtilityFlask',
  'Urn Relic',
  'Amphora Relic',
  'Vase Relic',
  'Seal Relic',
  'Coffer Relic',
  'Tapestry Relic',
  'Incense Relic'
])

const TWO_CAP_BASES = new Set([
  'Ruby',
  'Emerald',
  'Sapphire',
  'Diamond',
  'Time-Lost Ruby',
  'Time-Lost Emerald',
  'Time-Lost Sapphire',
  'Time-Lost Diamond',
  'Breach Tablet',
  'Expedition Tablet',
  'Delirium Tablet',
  'Ritual Tablet',
  'Irradiated Tablet',
  'Overseer Tablet',
  'Abyss Tablet',
  'Temple Tablet'
])

const NO_SOCKET_BASES = new Set([
  'Amulet',
  'Ring',
  'Belt',
  'Quiver',
  'Waystone Low',
  'Waystone Mid',
  'Waystone Top',
  ...TWO_CAP_BASES,
  ...MAGIC_ONLY_BASES
])

/** 物品类目单侧最大词缀数（对齐 game.db item_class.rare_cap：药剂/圣物=1 纯魔法、珠宝/石板=2、其余=3）。 */
export function baseSideCap(baseCode: string): 1 | 2 | 3 {
  if (MAGIC_ONLY_BASES.has(baseCode) || baseCode.endsWith('Flask') || baseCode.endsWith('Relic')) return 1
  if (TWO_CAP_BASES.has(baseCode) || baseCode.endsWith('Tablet')) return 2
  return 3
}

/** 是否为仅限魔法品质的基底（药剂 / 圣物：无法升稀有、不可用富豪/点金/崇高/混沌/精华/亵渎/分裂）。 */
export function isMagicOnlyBase(baseCode: string): boolean {
  return baseSideCap(baseCode) === 1
}

/** 是否支持镶嵌特化符文/魂核（瑟雷的凯旋 / 阿斯垂德的创造；首饰、箭袋、珠宝、石板、药剂、圣物、引路石无孔）。 */
export function supportsSpecialSockets(baseCode: string): boolean {
  if (!baseCode) return true
  if (NO_SOCKET_BASES.has(baseCode) || baseCode.endsWith('Flask') || baseCode.endsWith('Relic') || baseCode.endsWith('Tablet')) {
    return false
  }
  return true
}

// —— 深渊遗骨（亵渎）缩池 ——
// Ancient 档遗骨保底「最低词缀等级 40」(poe2db property `data-keyword="BetterCurrencyMinimumLevel"`=40)：
// 灵魂之井揭示时只从 mod.ilvl≥40 的池抽，剔除大量低阶普通词、提高揭示出高阶词的概率。
// 与 EXALT_FLOORS 同构：floor 从 bones.json 的 min_mod_level 派生（单一事实来源），Preserved 视 floor=0。

/** 骨骼部位（poe2db：jawbone=武器/箭袋 rib=护甲 collarbone=首饰 cranium=珠宝 vertebrae=地图石） */
export type BonePart = 'jawbone' | 'rib' | 'collarbone' | 'cranium' | 'vertebrae'

// 物品类目 code → 骨骼部位（propagators/guaranteed/mdp cost 共用，单一事实来源，消除各处重复表）
const BONE_ARMOUR = new Set(['Buckler', 'Focus', 'Shield', 'TowerShield', 'Targe', 'CrestShield', 'Helmet', 'Body Armour', 'Gloves', 'Boots'])
const BONE_JEWELLERY = new Set(['Amulet', 'Ring', 'Belt'])
const BONE_JEWEL = new Set(['Ruby', 'Emerald', 'Sapphire', 'Diamond', 'Time-Lost Ruby', 'Time-Lost Emerald', 'Time-Lost Sapphire', 'Time-Lost Diamond'])
const BONE_MAP = new Set(['Waystone Low', 'Waystone Mid', 'Waystone Top'])

/** 不可亵渎基底（对齐 game.db item_class.bone_part IS NULL 与 iOS CraftCatalog.bonePart） */
const NON_DESECRATABLE = new Set(['Charm', ...MAGIC_ONLY_BASES])

/** 是否支持深渊遗骨亵渎（药剂、圣物、碑牌、护符均不可亵渎）。 */
export function isDesecratableBase(baseCode: string): boolean {
  if (!baseCode) return true
  if (
    NON_DESECRATABLE.has(baseCode) ||
    baseCode.endsWith('Flask') ||
    baseCode.endsWith('Relic') ||
    baseCode.endsWith('Tablet')
  ) {
    return false
  }
  return true
}

/** 物品类目 → 遗骨部位；不可亵渎基底返回 null，其余武器/箭袋默认 jawbone。 */
export function bonePartFor(baseCode: string): BonePart | null {
  if (!isDesecratableBase(baseCode)) return null
  if (BONE_ARMOUR.has(baseCode)) return 'rib'
  if (BONE_JEWELLERY.has(baseCode)) return 'collarbone'
  if (BONE_JEWEL.has(baseCode)) return 'cranium'
  if (BONE_MAP.has(baseCode)) return 'vertebrae'
  return 'jawbone'
}

/** 领主系预兆（保证专属词）只对武器/饰品亵渎生效（poe2db 原文），即部位 jawbone/collarbone */
export function boneLichOk(baseCode: string): boolean {
  const p = bonePartFor(baseCode)
  return p === 'jawbone' || p === 'collarbone'
}

/** 液态怨恨（PoE2 1.0.0 珠宝 +1 前/后缀上限）：普通珠宝用 Potent Liquid Contempt，时光珠宝用 Ancient Potent Liquid Contempt。 */
export function contemptNameFor(baseCode: string): string | null {
  if (!BONE_JEWEL.has(baseCode)) return null
  return baseCode.startsWith('Time-Lost') ? 'Ancient Potent Liquid Contempt' : 'Potent Liquid Contempt'
}

export interface BoneVariant { name: string; part: BonePart; subtype: string; floor: number }

/**
 * 深渊遗骨变体全表（部位 × Gnawed/Preserved/Ancient 档）。
 * 出处：poe2db 通货页；Ancient 档 floor=40 来自 poe2db `data-keyword="BetterCurrencyMinimumLevel"`=40，
 * Gnawed/Preserved 无保底（floor=0）。珠宝(Cranium)/地图石(Vertebrae) 只有 Preserved。
 */
export const BONE_VARIANTS: BoneVariant[] = [
  { name: 'Gnawed Jawbone', part: 'jawbone', subtype: 'Gnawed', floor: 0 },
  { name: 'Gnawed Rib', part: 'rib', subtype: 'Gnawed', floor: 0 },
  { name: 'Gnawed Collarbone', part: 'collarbone', subtype: 'Gnawed', floor: 0 },
  { name: 'Preserved Jawbone', part: 'jawbone', subtype: 'Preserved', floor: 0 },
  { name: 'Preserved Rib', part: 'rib', subtype: 'Preserved', floor: 0 },
  { name: 'Preserved Collarbone', part: 'collarbone', subtype: 'Preserved', floor: 0 },
  { name: 'Preserved Cranium', part: 'cranium', subtype: 'Preserved', floor: 0 },
  { name: 'Preserved Vertebrae', part: 'vertebrae', subtype: 'Preserved', floor: 0 },
  { name: 'Ancient Jawbone', part: 'jawbone', subtype: 'Ancient', floor: 40 },
  { name: 'Ancient Rib', part: 'rib', subtype: 'Ancient', floor: 40 },
  { name: 'Ancient Collarbone', part: 'collarbone', subtype: 'Ancient', floor: 40 }
]

/** 带 floor 的遗骨变体（Ancient 档），与 EXALT_FLOORS/CHAOS_FLOORS 并列 */
export const BONE_FLOORS: BoneVariant[] = BONE_VARIANTS.filter((v) => v.floor > 0)

/**
 * 某物品类目下做装模拟可用的遗骨变体，按 floor 升序（Preserved floor=0 打头，Ancient floor=40 其后）。
 * 只取 Preserved/Ancient：Gnawed 有 ilvl≤64 上限（战役期，不建模）；珠宝(Cranium)/地图石(Vertebrae) 只有 Preserved。
 */
export function bonesForBase(baseCode: string): BoneVariant[] {
  const part = bonePartFor(baseCode)
  if (!part) return []
  return BONE_VARIANTS
    .filter((v) => v.part === part && (v.subtype === 'Preserved' || v.subtype === 'Ancient'))
    .sort((a, b) => a.floor - b.floor)
}
