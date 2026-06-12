/**
 * 词库加载与访问（G2 管线产物 lexicon.json，构建期打包进 renderer）
 * author: wangjie
 */
import raw from '../assets/lexicon.json'
import type { StatRow, DisplayLang } from './match'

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
  leagues: LeagueDef[]
}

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

/** 货币 id → 显示名与官方图标 URL（官方 CDN 相对路径） */
const CURRENCY_CDN = 'https://web.poecdn.com'
export function currencyDisplay(id: string, lang: DisplayLang): { text: string; image: string | null } {
  const c = lexicon.currencies.find((x) => x.id === id)
  if (!c) return { text: id, image: null }
  return { text: pick(lang, c.en, c.tw, c.cn), image: c.image ? CURRENCY_CDN + c.image : null }
}
