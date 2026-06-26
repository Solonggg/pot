/**
 * 做装词缀库（build-craft 管线产物 craft.json）：按物品类别 × 前后缀 × family × tier 组织
 * 紧凑行 [family, name, tier, ilvl, weight, textEn, statId]；statId 关联 lexicon 取三语
 * author: wangjie
 */
import raw from '../assets/craft.json'
import { lexicon } from './data'
import { pick } from './labels'
import type { DisplayLang } from './match'

export interface CraftMod {
  family: string
  name: string
  tier: number
  ilvl: number
  weight: number
  /** 英文文本（含数值区间，如 "+(31—33) to Dexterity"） */
  textEn: string
  /** 关联 lexicon stat id（取 cn/tw 模板），无匹配为 null */
  statId: string | null
}

export interface CraftClass {
  code: string
  label: { en: string; cn: string; tw: string }
  prefix: CraftMod[]
  suffix: CraftMod[]
}

type RawRow = [string, string, number, number, number, string, string | null]
interface RawClass { label: { en: string; cn: string; tw: string }; prefix: RawRow[]; suffix: RawRow[] }

const data = raw as unknown as { version: string; builtAt: string; classes: Record<string, RawClass> }

const toMod = (r: RawRow): CraftMod => ({ family: r[0], name: r[1], tier: r[2], ilvl: r[3], weight: r[4], textEn: r[5], statId: r[6] })

export const craftClasses: CraftClass[] = Object.entries(data.classes).map(([code, c]) => ({
  code,
  label: c.label,
  prefix: c.prefix.map(toMod),
  suffix: c.suffix.map(toMod)
}))

export const craftClassByCode = new Map(craftClasses.map((c) => [c.code, c]))

/** 左栏类别分组（武器 / 副手 / 护甲 / 饰品）；顺序即展示顺序 */
export const CRAFT_GROUPS: { group: string; codes: string[] }[] = [
  {
    group: 'weapon',
    codes: ['Bow', 'Crossbow', 'Wand', 'Staff', 'Warstaff', 'Sceptre', 'Spear', 'Dagger', 'Claw', 'One Hand Sword', 'Two Hand Sword', 'One Hand Mace', 'Two Hand Mace', 'One Hand Axe', 'Two Hand Axe']
  },
  { group: 'offhand', codes: ['Quiver', 'Focus', 'Buckler', 'Shield'] },
  { group: 'armour', codes: ['Helmet', 'Body Armour', 'Gloves', 'Boots'] },
  { group: 'accessory', codes: ['Amulet', 'Ring', 'Belt', 'Talisman', 'SanctumSpecialRelic'] },
  { group: 'jewel', codes: ['Jewel'] },
  { group: 'flask', codes: ['LifeFlask', 'ManaFlask', 'UtilityFlask'] }
]

/** stat id → 三语模板（family 标题用） */
const statById = new Map<string, { en: string; tw: string | null; cn: string | null }>()
for (const r of lexicon.stats) if (!statById.has(r[0])) statById.set(r[0], { en: r[2], tw: r[3] ?? null, cn: r[4] ?? null })

/** family 显示名：取该组任一条的 statId → lexicon 三语，无则回退英文文本 */
export function familyTitle(mods: CraftMod[], lang: DisplayLang): string {
  const withStat = mods.find((m) => m.statId)
  const st = withStat?.statId ? statById.get(withStat.statId) : null
  return st ? pick(lang, st.en, st.tw, st.cn) : mods[0].textEn
}

/** family 内按 tier 升序分组（T1 在前） */
export function groupByFamily(mods: CraftMod[]): { family: string; mods: CraftMod[] }[] {
  const m = new Map<string, CraftMod[]>()
  for (const mod of mods) {
    if (!m.has(mod.family)) m.set(mod.family, [])
    m.get(mod.family)!.push(mod)
  }
  const out = [...m.entries()].map(([family, list]) => ({ family, mods: list.sort((a, b) => a.tier - b.tier) }))
  // 家族按其最优 tier 的 ilvl 降序（高端词缀靠前）
  return out.sort((a, b) => b.mods[0].ilvl - a.mods[0].ilvl)
}
