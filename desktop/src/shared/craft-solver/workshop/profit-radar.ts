/**
 * 做装工坊盈利雷达引擎（纯函数、零 I/O）：
 *   1. 聚合 42 套 1.0 热门 BD（game.db BuildsCatalog）的黄装需求占比与覆盖流派；
 *   2. 对任意方案自动并行求解「白底 / 蓝底 / 分裂底」三种起手成本、P50/P90、期望净利、ROI 与底材最高收购红线；
 *   3. 自动识别高方差/成本爆炸词缀并给出可一键应用的降阶优化建议；
 *   4. 按可用本金安全线与稳健度排序。
 *
 * author: wangjie
 */
import type { BuildsCatalog } from '../../builds/types'
import type {
  CraftAffixInstance,
  CraftItemState,
  CraftRoutePools,
  TargetAffixSpec
} from '../types'
import type { Gen } from '../index'
import { DEFAULT_ENABLED_PACKS, type CraftPluginPackId } from '../plugins'
import { buildCraftPriceTable, type CraftPriceTable } from '../planner/prices'
import { planCraftingStrategies, type SolvedStrategy } from '../planner/solver'

export type WorkshopStage = 'early' | 'late' | 'mirror'
export type StartKind = 'white' | 'blue' | 'fracture'
export type WorkshopSortBy = 'score' | 'profit' | 'roi' | 'demand'

export interface WorkshopModTemplate {
  gen: Gen
  family?: string
  /** 匹配英文词缀模板的正则串（用于从实时 game.db 池精准解析，避免随版本漂移） */
  textPattern?: string
  tier: number
  labelCn: string
  labelTw: string
  labelEn: string
  /** 是否作为蓝底/分裂底起手优先锁定的高难核心词 */
  anchor?: boolean
  desecrated?: boolean
}

export interface WorkshopRecipeTemplate {
  id: string
  stage: WorkshopStage
  nameCn: string
  nameTw: string
  nameEn: string
  baseCode: string
  armourCat: string | null
  itemLevel: number
  /** 默认市集参考价（divine），支持用户覆写或单次 trade2 实查更新 */
  defaultSellDiv: number
  defaultBaseDiv: Record<StartKind, number>
  defaultSalvageDiv: number
  /** 关联匹配的 BD 关键词（与真实 BuildsCatalog 联动汇总需求占比） */
  buildKeywords: string[]
  mods: WorkshopModTemplate[]
}

export interface WorkshopRecipeWithDemand extends WorkshopRecipeTemplate {
  demandPct: number
  coveringBuilds: string[]
  coveringCount: number
}

export interface StartOptionEval {
  kind: StartKind
  anchorTargetId: string | null
  anchorLabel: string | null
  baseCostEx: number
  expectedCostEx: number
  p50CostEx: number
  p90CostEx: number
  profitEx: number
  roiPct: number
  p90NetEx: number
  p90Safe: boolean
  /** 相对白底从零做的最高底材收购红线（ex）；null 表示白底本身更省或无需买高价底 */
  maxBuyBaseEx: number | null
  reachable: boolean
  strategy: SolvedStrategy
}

export interface EvaluatedWorkshopItem {
  recipe: WorkshopRecipeWithDemand
  targets: TargetAffixSpec[]
  starts: Record<StartKind, StartOptionEval>
  bestStart: StartKind
  sellPriceEx: number
  salvageValueEx: number
  overBankroll: boolean
  score: number
}

export interface CostDowngradeSuggestion {
  targetId: string
  label: string
  fromTier: number
  toTier: number
  currentExpectedEx: number
  newExpectedEx: number
  costDropPct: number
  currentP90Ex: number
  newP90Ex: number
  p90DropPct: number
}

/**
 * PoE2 1.0 真实热门市场选品模板（覆盖异界初期快周转、~100D 后期热门与镜子级毕业装；
 * 所有词缀均已在 mirror-endgame-cases.test.ts 对真实 game.db 1.0.0 全量跑通验证）。
 */
export const WORKSHOP_RECIPE_TEMPLATES: readonly WorkshopRecipeTemplate[] = [
  {
    id: 'early-es-helm',
    stage: 'early',
    nameCn: '纯智 ES 头 · 高护盾抗性',
    nameTw: '純智 ES 頭 · 高護盾抗性',
    nameEn: 'Pure ES Helmet · High ES + Chaos Res',
    baseCode: 'Helmet',
    armourCat: 'int',
    itemLevel: 82,
    defaultSellDiv: 18,
    defaultBaseDiv: { white: 0.4, blue: 2, fracture: 7 },
    defaultSalvageDiv: 4,
    buildKeywords: ['stormweaver', 'lich', 'infernalist', 'chronomancer', 'blood', 'chayula'],
    mods: [
      { gen: 'prefix', family: 'BaseLocalDefences', tier: 2, labelCn: '最大能量护盾', labelTw: '最大能量護盾', labelEn: 'Flat ES', anchor: true },
      { gen: 'prefix', family: 'DefencesPercent', tier: 2, labelCn: '能量护盾 %', labelTw: '能量護盾 %', labelEn: 'ES %' },
      { gen: 'prefix', family: 'BaseLocalDefencesAndMana', tier: 2, labelCn: '复合 ES% + 魔力', labelTw: '複合 ES% + 魔力', labelEn: 'Hybrid ES% + Mana' },
      { gen: 'suffix', family: 'ChaosResistance', tier: 2, labelCn: '混沌抗性', labelTw: '混沌抗性', labelEn: 'Chaos Resistance' }
    ]
  },
  {
    id: 'early-boots-ms',
    stage: 'early',
    nameCn: '35% 移速鞋 · 生命双抗',
    nameTw: '35% 移速鞋 · 生命雙抗',
    nameEn: '35% MS Boots · Life + Dual Res',
    baseCode: 'Boots',
    armourCat: 'dex_int',
    itemLevel: 82,
    defaultSellDiv: 16,
    defaultBaseDiv: { white: 0.3, blue: 1.8, fracture: 8 },
    defaultSalvageDiv: 3.5,
    buildKeywords: ['deadeye', 'chayula', 'infiltrator', 'assassin', 'duelist', 'knight'],
    mods: [
      { gen: 'prefix', family: 'MovementVelocity', tier: 1, labelCn: '移动速度 35%', labelTw: '移動速度 35%', labelEn: '35% Movement Speed', anchor: true },
      { gen: 'prefix', family: 'IncreasedLife', tier: 2, labelCn: '生命上限', labelTw: '生命上限', labelEn: 'Maximum Life' },
      { gen: 'suffix', family: 'ChaosResistance', tier: 2, labelCn: '混沌抗性', labelTw: '混沌抗性', labelEn: 'Chaos Resistance' },
      { gen: 'suffix', family: 'FireResistance', tier: 2, labelCn: '火焰抗性', labelTw: '火焰抗性', labelEn: 'Fire Resistance' }
    ]
  },
  {
    id: 'early-wand-lightning',
    stage: 'early',
    nameCn: '闪电法杖 · +4 闪电施法',
    nameTw: '閃電法杖 · +4 閃電施法',
    nameEn: 'Lightning Wand · +4 Lightning + Cast',
    baseCode: 'Wand',
    armourCat: null,
    itemLevel: 81,
    defaultSellDiv: 15,
    defaultBaseDiv: { white: 0.2, blue: 2.5, fracture: 9 },
    defaultSalvageDiv: 3,
    buildKeywords: ['infernalist', 'stormweaver', 'lich', 'chronomancer'],
    mods: [
      { gen: 'prefix', textPattern: 'Level of all Lightning Spell Skills', tier: 1, labelCn: '闪电法术 +4', labelTw: '閃電法術 +4', labelEn: '+4 Lightning Spells', anchor: true },
      { gen: 'prefix', textPattern: 'as Extra Lightning Damage', tier: 2, labelCn: '额外闪电伤害', labelTw: '額外閃電傷害', labelEn: 'Extra Lightning' },
      { gen: 'suffix', family: 'IncreasedCastSpeed', tier: 2, labelCn: '施法速度', labelTw: '施法速度', labelEn: 'Cast Speed' },
      { gen: 'suffix', textPattern: 'Critical Hit Chance for Spells', tier: 2, labelCn: '法术暴击率', labelTw: '法術暴擊率', labelEn: 'Spell Crit Chance' }
    ]
  },
  {
    id: 'early-ring-attack',
    stage: 'early',
    nameCn: '点伤戒指 · 物理生命双抗',
    nameTw: '點傷戒指 · 物理生命雙抗',
    nameEn: 'Attack Ring · Flat Phys + Life + Res',
    baseCode: 'Ring',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 14,
    defaultBaseDiv: { white: 0.2, blue: 1.5, fracture: 6 },
    defaultSalvageDiv: 2.5,
    buildKeywords: ['duelist', 'deadeye', 'chayula', 'assassin', 'gemling', 'knight'],
    mods: [
      { gen: 'prefix', family: 'PhysicalDamage', tier: 2, labelCn: '攻击点物理伤害', labelTw: '攻擊點物理傷害', labelEn: 'Flat Phys to Attacks', anchor: true },
      { gen: 'prefix', family: 'IncreasedLife', tier: 2, labelCn: '生命上限', labelTw: '生命上限', labelEn: 'Maximum Life' },
      { gen: 'suffix', family: 'AllResistances', tier: 2, labelCn: '全元素抗性', labelTw: '全元素抗性', labelEn: 'All Elemental Res' },
      { gen: 'suffix', family: 'ChaosResistance', tier: 2, labelCn: '混沌抗性', labelTw: '混沌抗性', labelEn: 'Chaos Resistance' }
    ]
  },
  {
    id: 'late-bow-115d',
    stage: 'late',
    nameCn: '毕业双弦弓 · 物理冰伤+4投射',
    nameTw: '畢業雙弦弓 · 物理冰傷+4投射',
    nameEn: 'Endgame Bow · Phys/Cold +4 Proj',
    baseCode: 'Bow',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 115,
    defaultBaseDiv: { white: 0.5, blue: 7, fracture: 16 },
    defaultSalvageDiv: 14,
    buildKeywords: ['deadeye', 'pathfinder', 'amazon'],
    mods: [
      { gen: 'prefix', family: 'LocalPhysicalDamagePercent', tier: 1, labelCn: '物理伤害 %', labelTw: '物理傷害 %', labelEn: 'Physical Damage %', anchor: true },
      { gen: 'prefix', family: 'PhysicalDamage', tier: 1, labelCn: '物理点伤', labelTw: '物理點傷', labelEn: 'Flat Physical' },
      { gen: 'prefix', family: 'ColdDamage', tier: 1, labelCn: '冰霜点伤', labelTw: '冰霜點傷', labelEn: 'Flat Cold' },
      { gen: 'suffix', textPattern: 'Level of all Projectile Skills', tier: 1, labelCn: '投射物技能 +4', labelTw: '投射物技能 +4', labelEn: '+4 Projectile Skills' },
      { gen: 'suffix', family: 'AdditionalArrows', tier: 2, labelCn: '额外投射物几率', labelTw: '額外投射物機率', labelEn: 'Additional Projectile' }
    ]
  },
  {
    id: 'late-amulet-spell-95d',
    stage: 'late',
    nameCn: '法系毕业项链 · +3法术精魂ES%',
    nameTw: '法系畢業項鍊 · +3法術精魂ES%',
    nameEn: 'Caster Amulet · +3 Spell + Spirit + ES%',
    baseCode: 'Amulet',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 95,
    defaultBaseDiv: { white: 1, blue: 6, fracture: 28 },
    defaultSalvageDiv: 12,
    buildKeywords: ['infernalist', 'stormweaver', 'lich', 'chronomancer', 'blood'],
    mods: [
      { gen: 'prefix', family: 'BaseSpirit', tier: 1, labelCn: '精魂 +50', labelTw: '精魂 +50', labelEn: '+Spirit' },
      { gen: 'prefix', family: 'EnergyShieldPercent', tier: 2, labelCn: '全局最大 ES%', labelTw: '全局最大 ES%', labelEn: 'Global ES %' },
      { gen: 'suffix', textPattern: 'Level of all Spell Skills', tier: 1, labelCn: '全法术技能 +3', labelTw: '全法術技能 +3', labelEn: '+3 All Spell Skills', anchor: true },
      { gen: 'suffix', textPattern: 'increased Cast Speed', tier: 2, labelCn: '施法速度', labelTw: '施法速度', labelEn: 'Cast Speed' },
      { gen: 'suffix', family: 'AllResistances', tier: 2, labelCn: '全元素抗性', labelTw: '全元素抗性', labelEn: 'All Elemental Res' }
    ]
  },
  {
    id: 'late-amulet-melee-90d',
    stage: 'late',
    nameCn: '近战毕业项链 · +3近战精魂生命',
    nameTw: '近戰畢業項鍊 · +3近戰精魂生命',
    nameEn: 'Melee Amulet · +3 Melee + Spirit + Life',
    baseCode: 'Amulet',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 90,
    defaultBaseDiv: { white: 1, blue: 6, fracture: 22 },
    defaultSalvageDiv: 10,
    buildKeywords: ['duelist', 'chayula', 'assassin', 'knight', 'titan'],
    mods: [
      { gen: 'prefix', family: 'IncreasedLife', tier: 1, labelCn: '生命上限', labelTw: '生命上限', labelEn: 'Maximum Life' },
      { gen: 'prefix', family: 'BaseSpirit', tier: 1, labelCn: '精魂 +50', labelTw: '精魂 +50', labelEn: '+Spirit' },
      { gen: 'suffix', textPattern: 'Level of all Melee Skills', tier: 1, labelCn: '近战技能 +3', labelTw: '近戰技能 +3', labelEn: '+3 Melee Skills', anchor: true },
      { gen: 'suffix', family: 'AllResistances', tier: 1, labelCn: '全元素抗性', labelTw: '全元素抗性', labelEn: 'All Elemental Res' }
    ]
  },
  {
    id: 'late-gloves-melee-85d',
    stage: 'late',
    nameCn: '近战毕业手套 · 点伤攻速+2近战',
    nameTw: '近戰畢業手套 · 點傷攻速+2近戰',
    nameEn: 'Melee Gloves · Flat Phys + AS +2 Melee',
    baseCode: 'Gloves',
    armourCat: 'dex_int',
    itemLevel: 82,
    defaultSellDiv: 85,
    defaultBaseDiv: { white: 0.4, blue: 4, fracture: 12 },
    defaultSalvageDiv: 10,
    buildKeywords: ['duelist', 'chayula', 'assassin', 'infiltrator'],
    mods: [
      { gen: 'prefix', family: 'PhysicalDamage', tier: 1, labelCn: '攻击点物理', labelTw: '攻擊點物理', labelEn: 'Flat Phys' },
      { gen: 'prefix', family: 'IncreasedLife', tier: 1, labelCn: '生命上限', labelTw: '生命上限', labelEn: 'Maximum Life' },
      { gen: 'suffix', family: 'IncreasedAttackSpeed', tier: 1, labelCn: '攻击速度', labelTw: '攻擊速度', labelEn: 'Attack Speed' },
      { gen: 'suffix', textPattern: 'Level of all Melee Skills', tier: 1, labelCn: '近战技能 +2', labelTw: '近戰技能 +2', labelEn: '+2 Melee Skills', anchor: true },
      { gen: 'suffix', family: 'ChaosResistance', tier: 2, labelCn: '混沌抗性', labelTw: '混沌抗性', labelEn: 'Chaos Resistance' }
    ]
  },
  {
    id: 'late-focus-es-95d',
    stage: 'late',
    nameCn: '法系毕业法器 · 高ES+法术等级',
    nameTw: '法系畢業法器 · 高ES+法術等級',
    nameEn: 'Endgame Focus · High ES + Spell Skills',
    baseCode: 'Focus',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 95,
    defaultBaseDiv: { white: 0.5, blue: 5, fracture: 14 },
    defaultSalvageDiv: 11,
    buildKeywords: ['infernalist', 'stormweaver', 'lich', 'chronomancer', 'blood'],
    mods: [
      { gen: 'prefix', family: 'BaseLocalDefences', tier: 1, labelCn: '最大能量护盾', labelTw: '最大能量護盾', labelEn: 'Flat ES' },
      { gen: 'prefix', family: 'DefencesPercent', tier: 1, labelCn: '能量护盾 %', labelTw: '能量護盾 %', labelEn: 'ES %' },
      { gen: 'prefix', textPattern: 'Level of all Spell Skills', tier: 1, labelCn: '全法术技能 +', labelTw: '全法術技能 +', labelEn: '+Spell Skills', anchor: true },
      { gen: 'suffix', family: 'IncreasedCastSpeed', tier: 2, labelCn: '施法速度', labelTw: '施法速度', labelEn: 'Cast Speed' },
      { gen: 'suffix', family: 'ChaosResistance', tier: 2, labelCn: '混沌抗性', labelTw: '混沌抗性', labelEn: 'Chaos Resistance' }
    ]
  },
  {
    id: 'late-quiver-100d',
    stage: 'late',
    nameCn: '锐眼毕业箭袋 · 点伤弓伤+2投射',
    nameTw: '銳眼畢業箭袋 · 點傷弓傷+2投射',
    nameEn: 'Deadeye Quiver · Phys + Bow +2 Proj',
    baseCode: 'Quiver',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 100,
    defaultBaseDiv: { white: 0.5, blue: 5, fracture: 14 },
    defaultSalvageDiv: 12,
    buildKeywords: ['deadeye', 'pathfinder', 'amazon'],
    mods: [
      { gen: 'prefix', family: 'PhysicalDamage', tier: 1, labelCn: '攻击点物理', labelTw: '攻擊點物理', labelEn: 'Flat Phys' },
      { gen: 'prefix', family: 'DamageWithWeaponTypeSkill', tier: 1, labelCn: '弓技能伤害 %', labelTw: '弓技能傷害 %', labelEn: 'Bow Skill Damage %' },
      { gen: 'suffix', textPattern: 'Level of all Projectile Skills', tier: 1, labelCn: '投射物技能 +2', labelTw: '投射物技能 +2', labelEn: '+2 Projectile Skills', anchor: true },
      { gen: 'suffix', family: 'IncreasedAttackSpeed', tier: 1, labelCn: '攻击速度', labelTw: '攻擊速度', labelEn: 'Attack Speed' },
      { gen: 'suffix', textPattern: 'Critical Hit Chance', tier: 2, labelCn: '暴击率', labelTw: '暴擊率', labelEn: 'Crit Chance' }
    ]
  },
  {
    id: 'mirror-2h-sword',
    stage: 'mirror',
    nameCn: '镜子双手巨剑 · 6词武器大师毕业',
    nameTw: '鏡子雙手巨劍 · 6詞武器大師畢業',
    nameEn: 'Mirror 2H Sword · 6-Mod Master at Arms',
    baseCode: 'Two Hand Sword',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 780,
    defaultBaseDiv: { white: 1, blue: 10, fracture: 35 },
    defaultSalvageDiv: 85,
    buildKeywords: ['duelist', 'maa', 'eviscerate', 'cyclone'],
    mods: [
      { gen: 'prefix', family: 'LocalPhysicalDamagePercent', tier: 1, labelCn: '物理伤害 %', labelTw: '物理傷害 %', labelEn: 'Physical Damage %', anchor: true },
      { gen: 'prefix', family: 'PhysicalDamage', tier: 1, labelCn: '物理点伤', labelTw: '物理點傷', labelEn: 'Flat Physical' },
      { gen: 'prefix', family: 'LocalIncreasedPhysicalDamagePercentAndAccuracyRating', tier: 2, labelCn: '复合 物理%+命中', labelTw: '複合 物理%+命中', labelEn: 'Hybrid Phys + Acc' },
      { gen: 'suffix', family: 'IncreasedAttackSpeed', tier: 1, labelCn: '攻击速度', labelTw: '攻擊速度', labelEn: 'Attack Speed' },
      { gen: 'suffix', textPattern: 'Level of all Melee Skills', tier: 1, labelCn: '近战技能 +', labelTw: '近戰技能 +', labelEn: '+Melee Skills' },
      { gen: 'suffix', textPattern: 'Critical', tier: 2, labelCn: '暴击', labelTw: '暴擊', labelEn: 'Critical' }
    ]
  },
  {
    id: 'mirror-bow-6t1',
    stage: 'mirror',
    nameCn: '镜子物理双弦弓 · 满 6-T1 神弓',
    nameTw: '鏡子物理雙弦弓 · 滿 6-T1 神弓',
    nameEn: 'Mirror Phys Bow · Full 6-T1',
    baseCode: 'Bow',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 880,
    defaultBaseDiv: { white: 1, blue: 10, fracture: 45 },
    defaultSalvageDiv: 110,
    buildKeywords: ['deadeye', 'pathfinder', 'amazon'],
    mods: [
      { gen: 'prefix', family: 'LocalPhysicalDamagePercent', tier: 1, labelCn: '物理伤害 %', labelTw: '物理傷害 %', labelEn: 'Physical Damage %', anchor: true },
      { gen: 'prefix', family: 'PhysicalDamage', tier: 1, labelCn: '物理点伤', labelTw: '物理點傷', labelEn: 'Flat Physical' },
      { gen: 'prefix', family: 'LocalIncreasedPhysicalDamagePercentAndAccuracyRating', tier: 1, labelCn: '复合 物理%+命中', labelTw: '複合 物理%+命中', labelEn: 'Hybrid Phys + Acc' },
      { gen: 'suffix', family: 'IncreasedAttackSpeed', tier: 1, labelCn: '攻击速度', labelTw: '攻擊速度', labelEn: 'Attack Speed' },
      { gen: 'suffix', textPattern: 'Level of all Projectile Skills', tier: 1, labelCn: '投射物技能 +4', labelTw: '投射物技能 +4', labelEn: '+4 Projectile Skills' },
      { gen: 'suffix', textPattern: 'Critical Hit Chance', tier: 1, labelCn: '暴击率', labelTw: '暴擊率', labelEn: 'Crit Chance' }
    ]
  },
  {
    id: 'mirror-wand-6t1',
    stage: 'mirror',
    nameCn: '镜子闪电法杖 · 6词法系终极毕业',
    nameTw: '鏡子閃電法杖 · 6詞法系終極畢業',
    nameEn: 'Mirror Lightning Wand · 6-Mod Caster',
    baseCode: 'Wand',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 750,
    defaultBaseDiv: { white: 1, blue: 8, fracture: 38 },
    defaultSalvageDiv: 90,
    buildKeywords: ['infernalist', 'stormweaver', 'lich', 'chronomancer'],
    mods: [
      { gen: 'prefix', textPattern: 'Level of all Lightning Spell Skills', tier: 1, labelCn: '闪电法术 +4', labelTw: '閃電法術 +4', labelEn: '+4 Lightning Spells', anchor: true },
      { gen: 'prefix', textPattern: 'as Extra Lightning Damage', tier: 1, labelCn: '额外闪电伤害', labelTw: '額外閃電傷害', labelEn: 'Extra Lightning' },
      { gen: 'prefix', family: 'IncreasedMana', tier: 2, labelCn: '魔力上限', labelTw: '魔力上限', labelEn: 'Maximum Mana' },
      { gen: 'suffix', family: 'IncreasedCastSpeed', tier: 1, labelCn: '施法速度', labelTw: '施法速度', labelEn: 'Cast Speed' },
      { gen: 'suffix', textPattern: 'Critical Hit Chance for Spells', tier: 1, labelCn: '法术暴击率', labelTw: '法術暴擊率', labelEn: 'Spell Crit Chance' },
      { gen: 'suffix', family: 'CriticalStrikeMultiplier', tier: 2, labelCn: '法术暴伤', labelTw: '法術暴傷', labelEn: 'Spell Crit Bonus' }
    ]
  }
]

/**
 * 结合真实 game.db 42 套当季热门 BD 聚合每个做装选品的社区需求热度（天梯占比合计与覆盖流派）。
 */
export function buildWorkshopRecipesWithDemand(
  builds: BuildsCatalog | null | undefined,
  lang: 'cn' | 'tw' | 'en' = 'cn',
  templates: readonly WorkshopRecipeTemplate[] = WORKSHOP_RECIPE_TEMPLATES
): WorkshopRecipeWithDemand[] {
  const seasonEntries = (builds?.entries ?? []).filter((e) => e.track === 'season')
  const archById = new Map((builds?.archetypes ?? []).map((a) => [a.id, a]))

  return templates.map((tpl) => {
    const matchedNames: string[] = []
    let demandPct = 0

    for (const entry of seasonEntries) {
      const arch = archById.get(entry.archetypeId)
      const stageTarget = tpl.stage === 'early' ? 'endgame_budget' : 'endgame_bis'
      const stage = entry.stages.find((s) => s.stageKey === stageTarget) ?? entry.stages[0]
      const usesBase = stage?.slots.some(
        (sl) =>
          sl.itemKind === 'rare_craft' &&
          sl.baseCode === tpl.baseCode &&
          (!tpl.armourCat || !sl.armourCat || sl.armourCat === tpl.armourCat)
      )
      const haystack = `${entry.id} ${entry.title.en} ${arch?.slug ?? ''} ${arch?.ascendancy.en ?? ''}`.toLowerCase()
      const kwMatch = tpl.buildKeywords.some((kw) => haystack.includes(kw.toLowerCase()))

      if (usesBase || (tpl.baseCode === 'Bow' && kwMatch) || (tpl.baseCode === 'Wand' && kwMatch) || (tpl.baseCode === 'Focus' && kwMatch)) {
        const share = entry.ninjaStats?.sharePct ?? 0
        demandPct += share
        const title = lang === 'en' ? entry.title.en : lang === 'tw' ? entry.title.tw : entry.title.cn
        if (title) matchedNames.push(title)
      }
    }

    const rounded = Math.round(Math.min(100, demandPct) * 10) / 10
    return {
      ...tpl,
      demandPct: rounded > 0 ? rounded : 12.0,
      coveringBuilds: matchedNames.slice(0, 6),
      coveringCount: matchedNames.length
    }
  })
}

/** 构造起始物品状态（白底 / 单核心词蓝底 / 分裂核心词底）。 */
export function buildStartItemState(
  baseCode: string,
  itemLevel: number,
  kind: StartKind,
  anchor: TargetAffixSpec | null
): CraftItemState {
  if (kind === 'white' || !anchor) {
    return {
      baseCode,
      itemLevel,
      rarity: 'normal',
      corrupted: false,
      prefix: [],
      suffix: [],
      sockets: [],
      craftedUsed: false,
      desecratedUsed: false
    }
  }
  const inst: CraftAffixInstance = {
    instanceId: `anchor-${anchor.targetId}`,
    statId: anchor.statId,
    family: anchor.family,
    gen: anchor.gen,
    tier: anchor.tier.tier ?? 1,
    ilvl: itemLevel,
    weight: 1000,
    fractured: kind === 'fracture',
    crafted: false,
    corrupted: false,
    source: anchor.source === 'desecrated' ? 'desecrated' : 'normal',
    label: anchor.label
  }
  return {
    baseCode,
    itemLevel,
    rarity: kind === 'blue' ? 'magic' : 'rare',
    corrupted: false,
    prefix: anchor.gen === 'prefix' ? [inst] : [],
    suffix: anchor.gen === 'suffix' ? [inst] : [],
    sockets: [],
    craftedUsed: false,
    desecratedUsed: false
  }
}

/** 从词缀池挑选权重最低（最难滚）的目标词作为蓝底/分裂底起手锚点。 */
export function pickHardestAnchorTarget(targets: readonly TargetAffixSpec[], pools: CraftRoutePools): TargetAffixSpec | null {
  if (!targets.length) return null
  let best = targets[0]
  let bestWeight = Infinity
  for (const t of targets) {
    if (t.source === 'desecrated' || t.source === 'socket') continue
    const tTier = t.tier.tier ?? 1
    const w = pools.normal
      .filter((m) => m.gen === t.gen && m.family === t.family && m.tier <= tTier)
      .reduce((s, m) => s + Math.max(1, m.weight), 0)
    const eff = w > 0 ? w : 10000
    if (eff < bestWeight) {
      bestWeight = eff
      best = t
    }
  }
  return best
}

/**
 * 并行对比「白底 / 蓝底 / 分裂底」三种起手的成本、P50/P90、净利、ROI 与底材收购红线价。
 */
export function evaluateThreeStarts(opts: {
  baseCode: string
  itemLevel: number
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  basePriceTable: CraftPriceTable
  baseCostsEx: Record<StartKind, number>
  sellPriceEx: number
  salvageValueEx: number
  anchorTarget?: TargetAffixSpec | null
  enabledPacks?: Iterable<CraftPluginPackId>
  maxStates?: number
}): { starts: Record<StartKind, StartOptionEval>; bestStart: StartKind } {
  const anchor = opts.anchorTarget ?? pickHardestAnchorTarget(opts.targets, opts.pools)
  const packs = opts.enabledPacks ?? DEFAULT_ENABLED_PACKS
  const homOk = [...packs].includes('omens')
  const maxStates = opts.maxStates ?? 800

  const evalOne = (kind: StartKind): StartOptionEval => {
    const baseCostEx = Math.max(0, opts.baseCostsEx[kind] ?? 0)
    const pt: CraftPriceTable = {
      ...opts.basePriceTable,
      baseCostEx,
      salvageValueEx: Math.max(0, opts.salvageValueEx)
    }
    const startState = buildStartItemState(opts.baseCode, opts.itemLevel, kind, anchor)
    const bundle = planCraftingStrategies({
      startState,
      targets: opts.targets,
      pools: opts.pools,
      priceTable: pt,
      enabledPacks: packs,
      homogenisingOk: homOk,
      maxStates
    })
    const strat = bundle.strategies[0]
    const exp = strat.reachable ? strat.expectedCostEx : Infinity
    const p50 = strat.reachable ? strat.p50CostEx : Infinity
    const p90 = strat.reachable ? strat.p90CostEx : Infinity
    const profitEx = Number.isFinite(exp) ? opts.sellPriceEx - exp : -Infinity
    const roiPct = Number.isFinite(exp) && exp > 0 ? (profitEx / exp) * 100 : -100
    const p90NetEx = Number.isFinite(p90) ? opts.sellPriceEx - p90 : -Infinity
    return {
      kind,
      anchorTargetId: kind === 'white' ? null : (anchor?.targetId ?? null),
      anchorLabel: kind === 'white' ? null : (anchor?.label ?? null),
      baseCostEx,
      expectedCostEx: exp,
      p50CostEx: p50,
      p90CostEx: p90,
      profitEx,
      roiPct,
      p90NetEx,
      p90Safe: Number.isFinite(p90) && p90 <= opts.sellPriceEx,
      maxBuyBaseEx: null,
      reachable: strat.reachable,
      strategy: strat
    }
  }

  const white = evalOne('white')
  const blue = evalOne('blue')
  const fracture = evalOne('fracture')

  // 计算蓝底与分裂底相对白底的「最高收购红线价」：只要底材市场价 ≤ maxBuyBaseEx，就比白底从零做更省
  if (Number.isFinite(white.expectedCostEx)) {
    for (const st of [blue, fracture]) {
      if (st.reachable && Number.isFinite(st.expectedCostEx)) {
        const craftOnly = st.expectedCostEx - st.baseCostEx
        const cap = white.expectedCostEx - craftOnly
        st.maxBuyBaseEx = cap > 0 ? Math.round(cap) : null
      }
    }
  }

  const starts: Record<StartKind, StartOptionEval> = { white, blue, fracture }
  const candidates = ([white, blue, fracture] as const).filter((s) => s.reachable && Number.isFinite(s.expectedCostEx))
  let bestStart: StartKind = 'white'
  if (candidates.length) {
    candidates.sort((a, b) => {
      // 若一方 P90 稳赚而另一方不稳，且成本接近（差距 ≤15%），优先稳健起点
      if (a.p90Safe !== b.p90Safe && Math.abs(a.expectedCostEx - b.expectedCostEx) / Math.max(1, Math.min(a.expectedCostEx, b.expectedCostEx)) <= 0.15) {
        return a.p90Safe ? -1 : 1
      }
      return a.expectedCostEx - b.expectedCostEx
    })
    bestStart = candidates[0].kind
  }

  return { starts, bestStart }
}

/**
 * 综合稳健盈利评分与排序（过滤爆仓风险）。
 */
export function computeWorkshopScore(
  best: StartOptionEval,
  demandPct: number,
  bankrollEx: number
): { score: number; overBankroll: boolean } {
  const overBankroll = !Number.isFinite(best.p90CostEx) || best.p90CostEx > bankrollEx * 0.85
  if (!best.reachable || !Number.isFinite(best.expectedCostEx)) {
    return { score: -1000, overBankroll: true }
  }
  const safeBonus = best.p90Safe ? 120 : -55
  const bankBonus = overBankroll ? -45 : 35
  const roiScore = Math.max(-80, Math.min(180, best.roiPct))
  const demandScore = Math.min(60, demandPct * 1.4)
  return {
    score: Math.round((safeBonus + bankBonus + roiScore + demandScore) * 10) / 10,
    overBankroll
  }
}

export function sortWorkshopItems(
  items: readonly EvaluatedWorkshopItem[],
  sortBy: WorkshopSortBy
): EvaluatedWorkshopItem[] {
  return [...items].sort((a, b) => {
    const sa = a.starts[a.bestStart]
    const sb = b.starts[b.bestStart]
    if (sortBy === 'profit') return sb.profitEx - sa.profitEx
    if (sortBy === 'roi') return sb.roiPct - sa.roiPct
    if (sortBy === 'demand') return b.recipe.demandPct - a.recipe.demandPct
    return b.score - a.score
  })
}

/**
 * 成本降维防爆建议：当目标组合方差大或成本高时，自动探测将最难 T1 放宽 1 阶后的成本与 P90 降幅。
 */
export function suggestCostDowngrades(opts: {
  startState: CraftItemState
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  priceTable: CraftPriceTable
  current: SolvedStrategy
  enabledPacks?: Iterable<CraftPluginPackId>
  maxSuggestions?: number
}): CostDowngradeSuggestion[] {
  if (!opts.current.reachable || !Number.isFinite(opts.current.expectedCostEx)) return []
  const maxOut = opts.maxSuggestions ?? 2
  const packs = opts.enabledPacks ?? DEFAULT_ENABLED_PACKS
  const homOk = [...packs].includes('omens')

  // 优先挑非底材已命中的 T1 词缀（权重最低排最前）
  const existingKeys = new Set([...opts.startState.prefix, ...opts.startState.suffix].map((a) => `${a.gen}|${a.family}`))
  const ranked = opts.targets
    .map((t, idx) => {
      const tTier = t.tier.tier ?? 1
      const w = opts.pools.normal
        .filter((m) => m.gen === t.gen && m.family === t.family && m.tier <= tTier)
        .reduce((s, m) => s + Math.max(1, m.weight), 0)
      const maxTier = Math.max(
        tTier,
        ...opts.pools.normal.filter((m) => m.gen === t.gen && m.family === t.family).map((m) => m.tier)
      )
      return { t, idx, tTier, w: w || 9999, maxTier }
    })
    .filter((x) => x.tTier <= 2 && x.tTier < x.maxTier && !existingKeys.has(`${x.t.gen}|${x.t.family}`))
    .sort((a, b) => a.w - b.w)
    .slice(0, 3)

  const out: CostDowngradeSuggestion[] = []
  for (const cand of ranked) {
    const nextTier = Math.min(cand.maxTier, cand.tTier + 1)
    const nextTargets = opts.targets.map((t, i) =>
      i === cand.idx ? { ...t, tier: { ...t.tier, tier: nextTier } } : t
    )
    const alt = planCraftingStrategies({
      startState: opts.startState,
      targets: nextTargets,
      pools: opts.pools,
      priceTable: opts.priceTable,
      enabledPacks: packs,
      homogenisingOk: homOk,
      maxStates: 700
    }).strategies[0]
    if (!alt.reachable || !Number.isFinite(alt.expectedCostEx)) continue
    const costDropPct = ((opts.current.expectedCostEx - alt.expectedCostEx) / Math.max(1, opts.current.expectedCostEx)) * 100
    const p90DropPct = ((opts.current.p90CostEx - alt.p90CostEx) / Math.max(1, opts.current.p90CostEx)) * 100
    if (costDropPct >= 15) {
      out.push({
        targetId: cand.t.targetId,
        label: cand.t.label,
        fromTier: cand.tTier,
        toTier: nextTier,
        currentExpectedEx: opts.current.expectedCostEx,
        newExpectedEx: alt.expectedCostEx,
        costDropPct: Math.round(costDropPct),
        currentP90Ex: opts.current.p90CostEx,
        newP90Ex: alt.p90CostEx,
        p90DropPct: Math.round(p90DropPct)
      })
    }
  }

  return out.sort((a, b) => b.costDropPct - a.costDropPct).slice(0, maxOut)
}

/** 构造默认离线/实时合并的底材价（div -> ex）。 */
export function baseCostsExFromDiv(
  divMap: Record<StartKind, number>,
  divinePrice: number,
  overrideBaseEx?: Partial<Record<StartKind, number>>
): Record<StartKind, number> {
  const dp = divinePrice > 0 ? divinePrice : 250
  return {
    white: overrideBaseEx?.white ?? Math.round(divMap.white * dp * 10) / 10,
    blue: overrideBaseEx?.blue ?? Math.round(divMap.blue * dp * 10) / 10,
    fracture: overrideBaseEx?.fracture ?? Math.round(divMap.fracture * dp * 10) / 10
  }
}

export { buildCraftPriceTable }
