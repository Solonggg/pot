/**
 * 词库加载与访问（G2 管线产物 lexicon.json，构建期打包进 renderer）
 * author: wangjie
 */
import raw from '../assets/lexicon.json'
import type { StatRow, DisplayLang } from './match'
import { parseItemRows, type ItemRow } from './items'

export interface FilterOption {
  id: string
  en: string
  tw: string | null
  cn: string | null
}
export interface FilterDef {
  group: string
  id: string
  en: string | null
  tw: string | null
  cn: string | null
  options: FilterOption[] | null
}
export interface CurrencyDef {
  id: string
  en: string
  tw: string | null
  cn: string | null
  image: string | null
}
export interface LeagueDef {
  id: string
  realm: string
  text: string
}

export interface StatGroupDef {
  id: string
  en: string
  tw: string | null
  cn: string | null
}

export const lexicon = raw as unknown as {
  version: string
  statGroups: StatGroupDef[]
  stats: StatRow[]
  filters: FilterDef[]
  currencies: CurrencyDef[]
  items: (string | number | null)[][]
  leagues: LeagueDef[]
}

/** 物品名/基底三语行（懒解析一次） */
export const itemRows: ItemRow[] = parseItemRows(lexicon.items ?? [])

/** 一级分类（官方 scope 分组）显示名 */
export function groupLabel(typeId: string, lang: DisplayLang): string {
  const g = lexicon.statGroups.find((x) => x.id === typeId)
  if (!g) return typeId
  return pick(lang, g.en, g.tw, g.cn)
}

/** 二级语义标签三语显示名（自定义体系，对齐官方 Advanced Mod tags 命名） */
export const TAG_LABELS: Record<string, { en: string; cn: string; tw: string }> = {
  physical: { en: 'Physical', cn: '物理', tw: '物理' },
  fire: { en: 'Fire', cn: '火焰', tw: '火焰' },
  cold: { en: 'Cold', cn: '冰冷', tw: '冰冷' },
  lightning: { en: 'Lightning', cn: '闪电', tw: '閃電' },
  chaos: { en: 'Chaos', cn: '混沌', tw: '混沌' },
  elemental: { en: 'Elemental', cn: '元素', tw: '元素' },
  damage: { en: 'Damage', cn: '伤害', tw: '傷害' },
  attack: { en: 'Attack', cn: '攻击', tw: '攻擊' },
  spell: { en: 'Spell', cn: '法术', tw: '法術' },
  life: { en: 'Life', cn: '生命', tw: '生命' },
  mana: { en: 'Mana', cn: '魔力', tw: '魔力' },
  'energy-shield': { en: 'Energy Shield', cn: '能量护盾', tw: '能量護盾' },
  defences: { en: 'Defences', cn: '防御', tw: '防禦' },
  resistance: { en: 'Resistance', cn: '抗性', tw: '抗性' },
  attribute: { en: 'Attribute', cn: '属性', tw: '屬性' },
  speed: { en: 'Speed', cn: '速度', tw: '速度' },
  critical: { en: 'Critical', cn: '暴击', tw: '暴擊' },
  minion: { en: 'Minion', cn: '召唤物', tw: '召喚物' },
  projectile: { en: 'Projectile', cn: '投射物', tw: '投射物' },
  area: { en: 'Area', cn: '范围', tw: '範圍' },
  aura: { en: 'Aura', cn: '光环', tw: '光環' },
  curse: { en: 'Curse', cn: '诅咒', tw: '詛咒' },
  charge: { en: 'Charge', cn: '充能', tw: '充能' },
  ailment: { en: 'Ailment', cn: '异常状态', tw: '異常狀態' },
  flask: { en: 'Flask', cn: '药剂', tw: '藥劑' },
  gem: { en: 'Gem', cn: '宝石', tw: '寶石' },
  drop: { en: 'Drops', cn: '掉落', tw: '掉落' },
  leech: { en: 'Leech / On Kill', cn: '偷取/击杀', tw: '偷取/擊殺' },
  regen: { en: 'Recovery', cn: '回复', tw: '回復' },
  waystone: { en: 'Waystone', cn: '换界石', tw: '換界石' },
  other: { en: 'Other', cn: '其他', tw: '其他' }
}

export function tagLabel(tag: string, lang: DisplayLang): string {
  const t = TAG_LABELS[tag]
  if (!t) return tag
  return lang === 'en' ? t.en : lang === 'tw' ? t.tw : t.cn
}

/** 取多语言文本，回退链 cn→tw→en */
export function pick(lang: DisplayLang, en: string | null, tw: string | null, cn: string | null): string {
  if (lang === 'cn' && cn) return cn
  if (lang === 'tw' && tw) return tw
  return en ?? tw ?? cn ?? ''
}

/** tooltip 属性/需求名翻译：常见属性行硬编码 + 物品类别行复用官方 filters category 选项 */
const PROP_LABELS: Record<string, { cn: string; tw: string }> = {
  Quality: { cn: '品质', tw: '品質' },
  'Physical Damage': { cn: '物理伤害', tw: '物理傷害' },
  'Fire Damage': { cn: '火焰伤害', tw: '火焰傷害' },
  'Cold Damage': { cn: '冰冷伤害', tw: '冰冷傷害' },
  'Lightning Damage': { cn: '闪电伤害', tw: '閃電傷害' },
  'Chaos Damage': { cn: '混沌伤害', tw: '混沌傷害' },
  'Elemental Damage': { cn: '元素伤害', tw: '元素傷害' },
  'Critical Hit Chance': { cn: '暴击率', tw: '暴擊率' },
  'Attacks per Second': { cn: '每秒攻击次数', tw: '每秒攻擊次數' },
  'Reload Time': { cn: '装填时间', tw: '裝填時間' },
  Armour: { cn: '护甲', tw: '護甲' },
  'Evasion Rating': { cn: '闪避值', tw: '閃避值' },
  'Energy Shield': { cn: '能量护盾', tw: '能量護盾' },
  Spirit: { cn: '精神', tw: '精神' },
  'Block chance': { cn: '格挡率', tw: '格擋率' },
  'Charm Slots': { cn: '护符插槽', tw: '護符插槽' },
  'Stack Size': { cn: '堆叠数量', tw: '堆疊數量' },
  'Waystone Tier': { cn: '换界石阶级', tw: '換界石階級' },
  'Waystone Drop Chance': { cn: '换界石掉落几率', tw: '換界石掉落機率' },
  'Monster Pack Size': { cn: '怪物群规模', tw: '怪物群規模' },
  'Magic Monsters': { cn: '魔法怪物', tw: '魔法怪物' },
  'Rare Monsters': { cn: '稀有怪物', tw: '稀有怪物' },
  'Quantity of Items': { cn: '物品数量', tw: '物品數量' },
  'Rarity of Items': { cn: '物品稀有度', tw: '物品稀有度' },
  'Experience Gain': { cn: '经验值获取', tw: '經驗值獲取' },
  Level: { cn: '等级', tw: '等級' },
  Str: { cn: '力量', tw: '力量' },
  Dex: { cn: '敏捷', tw: '敏捷' },
  Int: { cn: '智慧', tw: '智慧' }
}

let categoryDict: Map<string, { tw: string | null; cn: string | null }> | null = null
function categoryLabels(): Map<string, { tw: string | null; cn: string | null }> {
  if (categoryDict) return categoryDict
  categoryDict = new Map()
  const cat = lexicon.filters.find((f) => f.id === 'category')
  for (const o of cat?.options ?? []) categoryDict.set(o.en, { tw: o.tw, cn: o.cn })
  return categoryDict
}

/** tooltip 属性/需求行名称 → 当前语言（未知名称回退原文） */
export function propLabel(name: string, lang: DisplayLang): string {
  if (lang === 'en' || !name) return name
  const hit = PROP_LABELS[name]
  if (hit) return lang === 'tw' ? hit.tw : hit.cn
  const cat = categoryLabels().get(name)
  if (cat) return pick(lang, name, cat.tw, cat.cn)
  return name
}

/** 货币 id → 显示名与官方图标 URL（官方 CDN 相对路径） */
const CURRENCY_CDN = 'https://web.poecdn.com'
export function currencyDisplay(id: string, lang: DisplayLang): { text: string; image: string | null } {
  const c = lexicon.currencies.find((x) => x.id === id)
  if (!c) return { text: id, image: null }
  return { text: pick(lang, c.en, c.tw, c.cn), image: c.image ? CURRENCY_CDN + c.image : null }
}
