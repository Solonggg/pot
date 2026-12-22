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
 * PoE2 1.0（Conquerors of Wraeclast）实时热门选品模板：
 *   - 按 game.db 42 套 1.0 天梯 BD 需求与 poe.ninja 1.0 真实通货生态标定（不含 0.4+ 已移除的同化预兆）；
 *   - 覆盖异界初期低本金快周转（武器大师巨剑 / 夏乌拉匕首 / 潜行者陷阱 / 35% 移速鞋 / 点伤戒指 / 纯智 ES 头与胸甲 / +4 闪电法杖 / 战弩）、
 *     中期 4 词实用毕业（高 ES 法器 / 锐眼箭袋 / 巨剑 / 匕首 / 近战精魂项链 / 双弦弓）与镜子级毕业装；
 *   - 默认市集参考价采用保守区间，支持在页面内一键 trade2 实查或手动改价实时重算净利与 P90 安全线。
 */
export const WORKSHOP_RECIPE_TEMPLATES: readonly WorkshopRecipeTemplate[] = [
  // === 异界初期 · 快周转（本金 5–25D，依托蓝底 + 高阶精华 + 定向高阶崇高，避开 16D 光明之兆 / 5D 定向湮灭） ===
  {
    id: 'early-2h-sword-phys',
    stage: 'early',
    nameCn: '武器大师巨剑 · 双物理+攻速',
    nameTw: '武器大師巨劍 · 雙物理+攻速',
    nameEn: 'Master at Arms 2H Sword · Phys + AS',
    baseCode: 'Two Hand Sword',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 15,
    defaultBaseDiv: { white: 0.3, blue: 2, fracture: 8 },
    defaultSalvageDiv: 3,
    buildKeywords: ['duelist', 'maa', 'eviscerate', 'cyclone'],
    mods: [
      { gen: 'prefix', family: 'LocalPhysicalDamagePercent', tier: 2, labelCn: '物理伤害 %', labelTw: '物理傷害 %', labelEn: 'Physical Damage %', anchor: true },
      { gen: 'prefix', family: 'PhysicalDamage', tier: 2, labelCn: '物理点伤', labelTw: '物理點傷', labelEn: 'Flat Physical' },
      { gen: 'suffix', family: 'IncreasedAttackSpeed', tier: 2, labelCn: '攻击速度', labelTw: '攻擊速度', labelEn: 'Attack Speed' }
    ]
  },
  {
    id: 'early-dagger-crit',
    stage: 'early',
    nameCn: '夏乌拉/刺客匕首 · 物伤%+攻速+暴击',
    nameTw: '夏烏拉/刺客匕首 · 物傷%+攻速+暴擊',
    nameEn: 'Chayula/Assassin Dagger · Phys% + AS + Crit',
    baseCode: 'Dagger',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 12,
    defaultBaseDiv: { white: 0.3, blue: 1.5, fracture: 7 },
    defaultSalvageDiv: 2.5,
    buildKeywords: ['chayula', 'assassin', 'dagger'],
    mods: [
      { gen: 'prefix', family: 'LocalPhysicalDamagePercent', tier: 2, labelCn: '物理伤害 %', labelTw: '物理傷害 %', labelEn: 'Physical Damage %', anchor: true },
      { gen: 'suffix', family: 'IncreasedAttackSpeed', tier: 2, labelCn: '攻击速度', labelTw: '攻擊速度', labelEn: 'Attack Speed' },
      { gen: 'suffix', family: 'CriticalStrikeChanceIncrease', tier: 3, labelCn: '暴击率', labelTw: '暴擊率', labelEn: 'Crit Chance' }
    ]
  },
  {
    id: 'early-traptool-cold',
    stage: 'early',
    nameCn: '潜行者陷阱工具 · 冰点伤+攻速+暴击',
    nameTw: '潛行者陷阱工具 · 冰點傷+攻速+暴擊',
    nameEn: 'Infiltrator Trap · Flat Cold + AS + Crit',
    baseCode: 'TrapTool',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 12,
    defaultBaseDiv: { white: 0.3, blue: 1.5, fracture: 7 },
    defaultSalvageDiv: 2.5,
    buildKeywords: ['infiltrator', 'trap'],
    mods: [
      { gen: 'prefix', family: 'ColdDamage', tier: 2, labelCn: '冰霜点伤', labelTw: '冰霜點傷', labelEn: 'Flat Cold', anchor: true },
      { gen: 'suffix', family: 'IncreasedAttackSpeed', tier: 2, labelCn: '攻击速度', labelTw: '攻擊速度', labelEn: 'Attack Speed' },
      { gen: 'suffix', family: 'CriticalStrikeChanceIncrease', tier: 3, labelCn: '暴击率', labelTw: '暴擊率', labelEn: 'Crit Chance' }
    ]
  },
  {
    id: 'early-boots-ms',
    stage: 'early',
    nameCn: '35% 移速敏智鞋 · 移速+生命+混沌抗',
    nameTw: '35% 移速敏智鞋 · 移速+生命+混沌抗',
    nameEn: '35% MS EV/ES Boots · MS + Life + Chaos Res',
    baseCode: 'Boots',
    armourCat: 'dex_int',
    itemLevel: 82,
    defaultSellDiv: 10,
    defaultBaseDiv: { white: 0.3, blue: 1.8, fracture: 8 },
    defaultSalvageDiv: 2,
    buildKeywords: ['deadeye', 'chayula', 'infiltrator', 'assassin', 'invoker'],
    mods: [
      { gen: 'prefix', family: 'MovementVelocity', tier: 1, labelCn: '移动速度 35%', labelTw: '移動速度 35%', labelEn: '35% Movement Speed', anchor: true },
      { gen: 'prefix', family: 'IncreasedLife', tier: 3, labelCn: '生命上限', labelTw: '生命上限', labelEn: 'Maximum Life' },
      { gen: 'suffix', family: 'ChaosResistance', tier: 3, labelCn: '混沌抗性', labelTw: '混沌抗性', labelEn: 'Chaos Resistance' }
    ]
  },
  {
    id: 'early-ring-attack',
    stage: 'early',
    nameCn: '点伤抗性戒指 · 物理点伤+生命+混沌抗',
    nameTw: '點傷抗性戒指 · 物理點傷+生命+混沌抗',
    nameEn: 'Attack Ring · Flat Phys + Life + Chaos Res',
    baseCode: 'Ring',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 9,
    defaultBaseDiv: { white: 0.2, blue: 1.5, fracture: 6 },
    defaultSalvageDiv: 1.8,
    buildKeywords: ['duelist', 'deadeye', 'chayula', 'assassin', 'infiltrator'],
    mods: [
      { gen: 'prefix', family: 'PhysicalDamage', tier: 2, labelCn: '攻击点物理伤害', labelTw: '攻擊點物理傷害', labelEn: 'Flat Phys to Attacks', anchor: true },
      { gen: 'prefix', family: 'IncreasedLife', tier: 3, labelCn: '生命上限', labelTw: '生命上限', labelEn: 'Maximum Life' },
      { gen: 'suffix', family: 'ChaosResistance', tier: 3, labelCn: '混沌抗性', labelTw: '混沌抗性', labelEn: 'Chaos Resistance' }
    ]
  },
  {
    id: 'early-es-helm',
    stage: 'early',
    nameCn: '纯智 ES 头 · 双高护盾+混沌抗',
    nameTw: '純智 ES 頭 · 雙高護盾+混沌抗',
    nameEn: 'Pure ES Helmet · Dual ES + Chaos Res',
    baseCode: 'Helmet',
    armourCat: 'int',
    itemLevel: 82,
    defaultSellDiv: 12,
    defaultBaseDiv: { white: 0.4, blue: 2, fracture: 7 },
    defaultSalvageDiv: 2.5,
    buildKeywords: ['stormweaver', 'lich', 'infernalist', 'chronomancer', 'blood', 'chayula'],
    mods: [
      { gen: 'prefix', family: 'BaseLocalDefences', tier: 2, labelCn: '最大能量护盾', labelTw: '最大能量護盾', labelEn: 'Flat ES', anchor: true },
      { gen: 'prefix', family: 'DefencesPercent', tier: 2, labelCn: '能量护盾 %', labelTw: '能量護盾 %', labelEn: 'ES %' },
      { gen: 'suffix', family: 'ChaosResistance', tier: 3, labelCn: '混沌抗性', labelTw: '混沌抗性', labelEn: 'Chaos Resistance' }
    ]
  },
  {
    id: 'early-wand-lightning',
    stage: 'early',
    nameCn: '闪电法杖 · +4闪电+更多法伤+施法',
    nameTw: '閃電法杖 · +4閃電+更多法傷+施法',
    nameEn: 'Lightning Wand · +4 Lightning + More Spell + Cast',
    baseCode: 'Wand',
    armourCat: null,
    itemLevel: 81,
    defaultSellDiv: 18,
    defaultBaseDiv: { white: 0.2, blue: 2.5, fracture: 9 },
    defaultSalvageDiv: 3.5,
    buildKeywords: ['infernalist', 'stormweaver', 'lich', 'varashta'],
    mods: [
      { gen: 'prefix', textPattern: 'Level of all Lightning Spell Skills', tier: 1, labelCn: '闪电法术 +4', labelTw: '閃電法術 +4', labelEn: '+4 Lightning Spells', anchor: true },
      { gen: 'prefix', family: 'WeaponCasterDamagePrefix', tier: 3, labelCn: '更多法术伤害', labelTw: '更多法術傷害', labelEn: 'More Spell Damage' },
      { gen: 'suffix', family: 'IncreasedCastSpeed', tier: 3, labelCn: '施法速度', labelTw: '施法速度', labelEn: 'Cast Speed' }
    ]
  },
  {
    id: 'early-es-body',
    stage: 'early',
    nameCn: '纯智高护盾胸甲 · 三词高 ES',
    nameTw: '純智高護盾胸甲 · 三詞高 ES',
    nameEn: 'Pure ES Body Armour · Triple ES',
    baseCode: 'Body Armour',
    armourCat: 'int',
    itemLevel: 82,
    defaultSellDiv: 26,
    defaultBaseDiv: { white: 0.5, blue: 2.5, fracture: 10 },
    defaultSalvageDiv: 4.5,
    buildKeywords: ['chayula', 'lich', 'infernalist', 'stormweaver', 'varashta'],
    mods: [
      { gen: 'prefix', family: 'BaseLocalDefences', tier: 2, labelCn: '最大能量护盾', labelTw: '最大能量護盾', labelEn: 'Flat ES', anchor: true },
      { gen: 'prefix', family: 'DefencesPercent', tier: 2, labelCn: '能量护盾 %', labelTw: '能量護盾 %', labelEn: 'ES %' },
      { gen: 'prefix', family: 'BaseLocalDefencesAndDefencePercent', tier: 3, labelCn: '复合 ES + ES%', labelTw: '複合 ES + ES%', labelEn: 'Hybrid Flat+ES%' }
    ]
  },
  {
    id: 'early-crossbow-ele',
    stage: 'early',
    nameCn: '榴弹/永冻战弩 · 物伤%+火点伤+攻速',
    nameTw: '榴彈/永凍戰弩 · 物傷%+火點傷+攻速',
    nameEn: 'Meta Crossbow · Phys% + Flat Fire + AS',
    baseCode: 'Crossbow',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 18,
    defaultBaseDiv: { white: 0.3, blue: 2, fracture: 8 },
    defaultSalvageDiv: 3,
    buildKeywords: ['gemling', 'tactician', 'crossbow'],
    mods: [
      { gen: 'prefix', family: 'LocalPhysicalDamagePercent', tier: 2, labelCn: '物理伤害 %', labelTw: '物理傷害 %', labelEn: 'Physical Damage %', anchor: true },
      { gen: 'prefix', family: 'FireDamage', tier: 2, labelCn: '火焰点伤', labelTw: '火焰點傷', labelEn: 'Flat Fire' },
      { gen: 'suffix', family: 'IncreasedAttackSpeed', tier: 2, labelCn: '攻击速度', labelTw: '攻擊速度', labelEn: 'Attack Speed' }
    ]
  },
  // === 100D 后期热门（本金 25–150D，4 词实用毕业装） ===
  {
    id: 'late-focus-es-95d',
    stage: 'late',
    nameCn: '法系毕业法器 · 双高ES+法术等级+施法',
    nameTw: '法系畢業法器 · 雙高ES+法術等級+施法',
    nameEn: 'Endgame Focus · Dual ES + Spell + Cast',
    baseCode: 'Focus',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 45,
    defaultBaseDiv: { white: 0.5, blue: 4, fracture: 14 },
    defaultSalvageDiv: 8,
    buildKeywords: ['infernalist', 'stormweaver', 'lich', 'varashta', 'blood'],
    mods: [
      { gen: 'prefix', family: 'BaseLocalDefences', tier: 2, labelCn: '最大能量护盾', labelTw: '最大能量護盾', labelEn: 'Flat ES' },
      { gen: 'prefix', family: 'DefencesPercent', tier: 2, labelCn: '能量护盾 %', labelTw: '能量護盾 %', labelEn: 'ES %' },
      { gen: 'prefix', textPattern: 'Level of all Spell Skills', tier: 1, labelCn: '全法术技能 +', labelTw: '全法術技能 +', labelEn: '+Spell Skills', anchor: true },
      { gen: 'suffix', family: 'IncreasedCastSpeed', tier: 2, labelCn: '施法速度', labelTw: '施法速度', labelEn: 'Cast Speed' }
    ]
  },
  {
    id: 'late-quiver-100d',
    stage: 'late',
    nameCn: '锐眼毕业箭袋 · 点伤弓伤+2投射+攻速',
    nameTw: '銳眼畢業箭袋 · 點傷弓傷+2投射+攻速',
    nameEn: 'Deadeye Quiver · Phys + Bow +2 Proj + AS',
    baseCode: 'Quiver',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 45,
    defaultBaseDiv: { white: 0.5, blue: 4, fracture: 14 },
    defaultSalvageDiv: 8,
    buildKeywords: ['deadeye', 'pathfinder', 'amazon'],
    mods: [
      { gen: 'prefix', family: 'PhysicalDamage', tier: 2, labelCn: '攻击点物理', labelTw: '攻擊點物理', labelEn: 'Flat Phys' },
      { gen: 'prefix', family: 'DamageWithWeaponTypeSkill', tier: 2, labelCn: '弓技能伤害 %', labelTw: '弓技能傷害 %', labelEn: 'Bow Skill Damage %' },
      { gen: 'suffix', textPattern: 'Level of all Projectile Skills', tier: 1, labelCn: '投射物技能 +2', labelTw: '投射物技能 +2', labelEn: '+2 Projectile Skills', anchor: true },
      { gen: 'suffix', family: 'IncreasedAttackSpeed', tier: 2, labelCn: '攻击速度', labelTw: '攻擊速度', labelEn: 'Attack Speed' }
    ]
  },
  {
    id: 'late-amulet-melee-90d',
    stage: 'late',
    nameCn: '近战精魂项链 · +3近战+精魂+生命',
    nameTw: '近戰精魂項鍊 · +3近戰+精魂+生命',
    nameEn: 'Melee Amulet · +3 Melee + Spirit + Life',
    baseCode: 'Amulet',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 72,
    defaultBaseDiv: { white: 1, blue: 6, fracture: 22 },
    defaultSalvageDiv: 12,
    buildKeywords: ['duelist', 'chayula', 'assassin', 'knight', 'titan'],
    mods: [
      { gen: 'prefix', family: 'IncreasedLife', tier: 2, labelCn: '生命上限', labelTw: '生命上限', labelEn: 'Maximum Life' },
      { gen: 'prefix', family: 'BaseSpirit', tier: 2, labelCn: '精魂', labelTw: '精魂', labelEn: '+Spirit' },
      { gen: 'suffix', textPattern: 'Level of all Melee Skills', tier: 1, labelCn: '近战技能 +3', labelTw: '近戰技能 +3', labelEn: '+3 Melee Skills', anchor: true }
    ]
  },
  {
    id: 'late-2h-sword-endgame',
    stage: 'late',
    nameCn: '武器大师毕业巨剑 · 双物理+攻速+近战',
    nameTw: '武器大師畢業巨劍 · 雙物理+攻速+近戰',
    nameEn: 'Endgame 2H Sword · Dual Phys + AS + Melee',
    baseCode: 'Two Hand Sword',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 120,
    defaultBaseDiv: { white: 0.6, blue: 5, fracture: 18 },
    defaultSalvageDiv: 18,
    buildKeywords: ['duelist', 'maa', 'eviscerate', 'cyclone'],
    mods: [
      { gen: 'prefix', family: 'LocalPhysicalDamagePercent', tier: 2, labelCn: '物理伤害 %', labelTw: '物理傷害 %', labelEn: 'Physical Damage %', anchor: true },
      { gen: 'prefix', family: 'PhysicalDamage', tier: 2, labelCn: '物理点伤', labelTw: '物理點傷', labelEn: 'Flat Physical' },
      { gen: 'suffix', family: 'IncreasedAttackSpeed', tier: 2, labelCn: '攻击速度', labelTw: '攻擊速度', labelEn: 'Attack Speed' },
      { gen: 'suffix', textPattern: 'Level of all Melee Skills', tier: 1, labelCn: '近战技能 +', labelTw: '近戰技能 +', labelEn: '+Melee Skills' }
    ]
  },
  {
    id: 'late-dagger-endgame',
    stage: 'late',
    nameCn: '夏乌拉/刺客毕业匕首 · 双物理+双爆',
    nameTw: '夏烏拉/刺客畢業匕首 · 雙物理+雙爆',
    nameEn: 'Endgame Crit Dagger · Dual Phys + Dual Crit',
    baseCode: 'Dagger',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 110,
    defaultBaseDiv: { white: 0.5, blue: 4, fracture: 16 },
    defaultSalvageDiv: 15,
    buildKeywords: ['chayula', 'assassin', 'dagger'],
    mods: [
      { gen: 'prefix', family: 'LocalPhysicalDamagePercent', tier: 2, labelCn: '物理伤害 %', labelTw: '物理傷害 %', labelEn: 'Physical Damage %', anchor: true },
      { gen: 'prefix', family: 'PhysicalDamage', tier: 2, labelCn: '物理点伤', labelTw: '物理點傷', labelEn: 'Flat Physical' },
      { gen: 'suffix', family: 'CriticalStrikeChanceIncrease', tier: 2, labelCn: '暴击率', labelTw: '暴擊率', labelEn: 'Crit Chance' },
      { gen: 'suffix', family: 'CriticalStrikeMultiplier', tier: 2, labelCn: '暴击伤害加成', labelTw: '暴擊傷害加成', labelEn: 'Crit Damage Bonus' }
    ]
  },
  {
    id: 'late-bow-115d',
    stage: 'late',
    nameCn: '锐眼双弦弓 · 物理%+冰点伤+攻速+4投射',
    nameTw: '銳眼雙弦弓 · 物理%+冰點傷+攻速+4投射',
    nameEn: 'Deadeye Bow · Phys% + Cold + AS +4 Proj',
    baseCode: 'Bow',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 115,
    defaultBaseDiv: { white: 0.5, blue: 6, fracture: 18 },
    defaultSalvageDiv: 16,
    buildKeywords: ['deadeye', 'pathfinder', 'amazon'],
    mods: [
      { gen: 'prefix', family: 'LocalPhysicalDamagePercent', tier: 2, labelCn: '物理伤害 %', labelTw: '物理傷害 %', labelEn: 'Physical Damage %', anchor: true },
      { gen: 'prefix', family: 'ColdDamage', tier: 2, labelCn: '冰霜点伤', labelTw: '冰霜點傷', labelEn: 'Flat Cold' },
      { gen: 'suffix', family: 'IncreasedAttackSpeed', tier: 2, labelCn: '攻击速度', labelTw: '攻擊速度', labelEn: 'Attack Speed' },
      { gen: 'suffix', textPattern: 'Level of all Projectile Skills', tier: 1, labelCn: '投射物技能 +4', labelTw: '投射物技能 +4', labelEn: '+4 Projectile Skills' }
    ]
  },
  // === 镜子级毕业 ===
  {
    id: 'mirror-es-body',
    stage: 'mirror',
    nameCn: '镜子纯智胸甲 · 三高ES+双抗',
    nameTw: '鏡子純智胸甲 · 三高ES+雙抗',
    nameEn: 'Mirror Pure ES Body · Triple ES + Dual Res',
    baseCode: 'Body Armour',
    armourCat: 'int',
    itemLevel: 82,
    defaultSellDiv: 420,
    defaultBaseDiv: { white: 1, blue: 8, fracture: 28 },
    defaultSalvageDiv: 55,
    buildKeywords: ['chayula', 'lich', 'infernalist', 'stormweaver', 'varashta'],
    mods: [
      { gen: 'prefix', family: 'BaseLocalDefences', tier: 1, labelCn: '最大能量护盾', labelTw: '最大能量護盾', labelEn: 'Flat ES', anchor: true },
      { gen: 'prefix', family: 'DefencesPercent', tier: 1, labelCn: '能量护盾 %', labelTw: '能量護盾 %', labelEn: 'ES %' },
      { gen: 'prefix', family: 'BaseLocalDefencesAndDefencePercent', tier: 2, labelCn: '复合 ES + ES%', labelTw: '複合 ES + ES%', labelEn: 'Hybrid Flat+ES%' },
      { gen: 'suffix', family: 'ChaosResistance', tier: 2, labelCn: '混沌抗性', labelTw: '混沌抗性', labelEn: 'Chaos Resistance' },
      { gen: 'suffix', family: 'LightningResistance', tier: 2, labelCn: '闪电抗性', labelTw: '閃電抗性', labelEn: 'Lightning Resistance' }
    ]
  },
  {
    id: 'mirror-2h-sword',
    stage: 'mirror',
    nameCn: '镜子双手巨剑 · 5词武器大师毕业',
    nameTw: '鏡子雙手巨劍 · 5詞武器大師畢業',
    nameEn: 'Mirror 2H Sword · 5-Mod Master at Arms',
    baseCode: 'Two Hand Sword',
    armourCat: null,
    itemLevel: 82,
    defaultSellDiv: 480,
    defaultBaseDiv: { white: 1, blue: 10, fracture: 35 },
    defaultSalvageDiv: 65,
    buildKeywords: ['duelist', 'maa', 'eviscerate', 'cyclone'],
    mods: [
      { gen: 'prefix', family: 'LocalPhysicalDamagePercent', tier: 1, labelCn: '物理伤害 %', labelTw: '物理傷害 %', labelEn: 'Physical Damage %', anchor: true },
      { gen: 'prefix', family: 'PhysicalDamage', tier: 1, labelCn: '物理点伤', labelTw: '物理點傷', labelEn: 'Flat Physical' },
      { gen: 'prefix', family: 'LocalIncreasedPhysicalDamagePercentAndAccuracyRating', tier: 2, labelCn: '复合 物理%+命中', labelTw: '複合 物理%+命中', labelEn: 'Hybrid Phys + Acc' },
      { gen: 'suffix', family: 'IncreasedAttackSpeed', tier: 1, labelCn: '攻击速度', labelTw: '攻擊速度', labelEn: 'Attack Speed' },
      { gen: 'suffix', textPattern: 'Level of all Melee Skills', tier: 1, labelCn: '近战技能 +', labelTw: '近戰技能 +', labelEn: '+Melee Skills' }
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
  // PoE2 0.4+/1.0 已移除 Omen of Homogenising Exaltation / Coronation，工坊选品严格仅使用现行可掉落通货
  const homOk = false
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
  const homOk = false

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
