/**
 * 做装词缀库（build-craft 管线产物 craft.json）：按物品类别 × 前后缀 × family × tier 组织
 * 紧凑行 [family, name, tier, ilvl, weight, textEn, statId]；statId 关联 lexicon 取三语
 * author: wangjie
 */
import raw from '../assets/craft.json'
import craftWeightsRaw from '../assets/craft-weights.json'
import craftExclusionsRaw from '../assets/craft-exclusions.json'
import craftTagsRaw from '../assets/craft-tags.json'
import { lexicon } from './data'
import { pick } from './labels'
import type { DisplayLang } from './match'
import type { ItemTag } from '@shared/craft-model'
import { currencyNames } from '@shared/craft-data'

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

/** 精华条目：保证一个特定 mod（普通=加保证 / 完美=移除随机+加保证） */
export interface EssenceMod {
  gen: 'prefix' | 'suffix'
  essenceName: string
  textEn: string
  statId: string | null
  isPerfect: boolean
  removes: boolean
}

/** 镶嵌 enchant（符文 / 魂晶） */
export interface SocketMod {
  name: string
  textEn: string
  statId: string | null
}

export interface CraftClass {
  code: string
  label: { en: string; cn: string; tw: string }
  /** normal 池（基础通货 RNG），兼容旧用法 */
  prefix: CraftMod[]
  suffix: CraftMod[]
  /** 亵渎池（亵渎，不占 crafted 槽） */
  desecrated: { prefix: CraftMod[]; suffix: CraftMod[] }
  /** 瓦尔腐化 implicit（flat，不分前后缀） */
  corrupted: CraftMod[]
  /** 精华保证 mod */
  essence: EssenceMod[]
  /** 符文 / 魂晶镶嵌 */
  socketable: SocketMod[]
}

type RawRow = [string, string, number, number, number, string, string | null]
type RawEss = [string, string, string, string | null, number, number]
type RawSoc = [string, string, string | null]
interface RawClass {
  label: { en: string; cn: string; tw: string }
  prefix: RawRow[]; suffix: RawRow[]
  desecrated: { prefix: RawRow[]; suffix: RawRow[] }
  corrupted: RawRow[]
  essence: RawEss[]
  socketable: RawSoc[]
}

const data = raw as unknown as { version: string; builtAt: string; classes: Record<string, RawClass> }

const toMod = (r: RawRow): CraftMod => ({ family: r[0], name: r[1], tier: r[2], ilvl: r[3], weight: r[4], textEn: r[5], statId: r[6] })
const toEss = (r: RawEss): EssenceMod => ({ gen: r[0] === 'p' ? 'prefix' : 'suffix', essenceName: r[1], textEn: r[2], statId: r[3], isPerfect: !!r[4], removes: !!r[5] })
const toSoc = (r: RawSoc): SocketMod => ({ name: r[0], textEn: r[1], statId: r[2] })

export const craftClasses: CraftClass[] = Object.entries(data.classes).map(([code, c]) => ({
  code,
  label: c.label,
  prefix: c.prefix.map(toMod),
  suffix: c.suffix.map(toMod),
  desecrated: { prefix: (c.desecrated?.prefix ?? []).map(toMod), suffix: (c.desecrated?.suffix ?? []).map(toMod) },
  corrupted: (c.corrupted ?? []).map(toMod),
  essence: (c.essence ?? []).map(toEss),
  socketable: (c.socketable ?? []).map(toSoc)
}))

export const craftClassByCode = new Map(craftClasses.map((c) => [c.code, c]))

/** 左栏类别分组（武器 / 副手 / 护甲 / 饰品）；顺序即展示顺序 */
export const CRAFT_GROUPS: { group: string; codes: string[] }[] = [
  { group: 'weapon1h', codes: ['Wand', 'Sceptre', 'Spear', 'Dagger', 'Claw', 'Flail', 'One Hand Sword', 'One Hand Mace', 'One Hand Axe'] },
  { group: 'weapon2h', codes: ['Bow', 'Crossbow', 'Staff', 'Warstaff', 'Two Hand Sword', 'Two Hand Mace', 'Two Hand Axe'] },
  { group: 'offhand', codes: ['Quiver', 'Focus', 'Buckler', 'Shield', 'TrapTool'] },
  { group: 'armour', codes: ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt'] },
  { group: 'accessory', codes: ['Amulet', 'Ring', 'Talisman', 'SanctumSpecialRelic'] },
  { group: 'jewel', codes: ['Jewel'] },
  { group: 'flask', codes: ['LifeFlask', 'ManaFlask', 'UtilityFlask'] },
  { group: 'map', codes: ['Waystone Low', 'Waystone Mid', 'Waystone Top', 'Breach Tablet', 'Expedition Tablet', 'Delirium Tablet', 'Ritual Tablet', 'Irradiated Tablet', 'Overseer Tablet', 'Abyss Tablet', 'Temple Tablet'] }
]

/** stat id → 三语模板（family 标题用） */
const statById = new Map<string, { en: string; tw: string | null; cn: string | null }>()
for (const r of lexicon.stats) if (!statById.has(r[0])) statById.set(r[0], { en: r[2], tw: r[3] ?? null, cn: r[4] ?? null })

const stripLocal = (s: string): string => s.replace(/\s*[(（](?:Local|部分)[)）]$/, '')
const valuePattern = String.raw`([+-]?\(?\d+(?:[\u2013\u2014-]\d+)?\)?)`
const statTemplates = [...lexicon.stats]
  .filter((r) => r[2] && (r[3] || r[4]))
  .sort((a, b) => b[2].length - a[2].length)
const templateStartRegexCache = new Map<string, RegExp>()
const translateCraftTextCache = new Map<string, string | null>()

function templateStartRegex(templateEn: string): RegExp {
  const cached = templateStartRegexCache.get(templateEn)
  if (cached) return cached
  const escaped = stripLocal(templateEn).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(`^${escaped.replace(/#/g, valuePattern)}`)
  templateStartRegexCache.set(templateEn, regex)
  return regex
}

function fillTemplate(template: string, captures: string[]): string | null {
  const slots = (template.match(/#/g) ?? []).length
  if (slots !== captures.length) return null
  let i = 0
  return template.replace(/#/g, () => captures[i++] ?? '#')
}

function translateCraftText(line: string, lang: DisplayLang): string | null {
  if (lang === 'en') return line
  const cacheKey = `${lang}|${line}`
  if (translateCraftTextCache.has(cacheKey)) return translateCraftTextCache.get(cacheKey) ?? null
  let pos = 0
  const out: string[] = []
  let translated = false

  while (pos < line.length) {
    let hit: { text: string; length: number } | null = null
    for (const row of statTemplates) {
      const target = stripLocal((lang === 'tw' ? row[3] : (row[4] ?? row[3])) ?? '')
      if (!target) continue
      const match = templateStartRegex(row[2]).exec(line.slice(pos))
      if (!match) continue
      const text = fillTemplate(target, match.slice(1))
      if (!text) continue
      hit = { text, length: match[0].length }
      break
    }

    if (hit) {
      out.push(hit.text)
      pos += hit.length
      translated = true
      continue
    }

    out.push(line[pos])
    pos += 1
  }

  const result = translated ? out.join('') : null
  translateCraftTextCache.set(cacheKey, result)
  return result
}

const FAMILY_LABEL_OVERRIDE: Record<string, { cn: string; tw: string }> = {
  LocalAttributeRequirements: { cn: '降低属性需求', tw: '降低屬性需求' },
  FlaskBuffWhileHealing: { cn: '恢复期间效果', tw: '恢復期間效果' },
  FlaskChargesUsed: { cn: '每次使用消耗充能', tw: '每次使用消耗充能' },
  FlaskRecoverySpeed: { cn: '恢复/持续时间', tw: '恢復/持續時間' },
  SanctumBossReducedDamage: { cn: '首领造成伤害降低', tw: '首領造成傷害降低' },
  SanctumGuardsReducedDamage: { cn: '稀有怪造成伤害降低', tw: '稀有怪造成傷害降低' },
  SanctumMonsterSpeed: { cn: '怪物攻击/施法/移动速度降低', tw: '怪物攻擊/施法/移動速度降低' },
  SanctumTrapDamage: { cn: '陷阱伤害降低', tw: '陷阱傷害降低' },
  SanctumMonstersReducedDamage: { cn: '怪物造成伤害降低', tw: '怪物造成傷害降低' },
  SanctumMerchantExtraOptions: { cn: '商人额外选项', tw: '商人額外選項' },
  SanctumRevealExtraRoomEachFloor: { cn: '每层额外揭示房间', tw: '每層額外揭示房間' },
  SanctumSlowResistance: { cn: '减速减弱抗性', tw: '減速減弱抗性' },
  SanctumMerchantReducedCosts: { cn: '商人价格降低', tw: '商人價格降低' },
  SanctumDodgeRollDistance: { cn: '翻滚距离增加', tw: '翻滾距離增加' },
  IncisionChance: { cn: '攻击命中施加切伤几率', tw: '攻擊命中施加切傷幾率' },
  JewelRadiusLargerRadius: { cn: '珠宝作用范围扩大', tw: '珠寶作用範圍擴大' },
  DazeBuildup: { cn: '命中使目标恍惚几率', tw: '命中使目標恍惚幾率' },
  SlowPotency: { cn: '减速减弱抗性', tw: '減速減弱抗性' }
}

/** family 显示名：取该组任一条的 statId → lexicon 三语，无则回退英文文本 */
export function familyTitle(mods: CraftMod[], lang: DisplayLang): string {
  const ov = mods[0] ? FAMILY_LABEL_OVERRIDE[mods[0].family] : undefined
  if (ov && lang !== 'en') return lang === 'tw' ? ov.tw : ov.cn
  const withStat = mods.find((m) => m.statId)
  const st = withStat?.statId ? statById.get(withStat.statId) : null
  if (st) return pick(lang, st.en, st.tw, st.cn)
  return translateCraftText(mods[0].textEn, lang) ?? mods[0].textEn
}

/**
 * 词缀身份键：区分"独立词缀"。poe2db 的 family 是互斥组（如 DefencesPercent 含 %闪避/%能护/%闪避能护…
 * 多个不同 statId 的独立词缀），不能当成同一条。优先用 statId；无 statId 的复合词缀用去数值的英文模板。
 */
export function modKey(m: { statId: string | null; textEn: string }): string {
  if (m.statId) return m.statId
  return 't:' + m.textEn.toLowerCase().replace(/[0-9]/g, '').replace(/[()[\]+%.,\-\u2013\u2014]/g, ' ').replace(/\s+/g, ' ').trim()
}

/** 按"独立词缀"(modKey)分组：同一互斥组里的不同词缀各自成组（修正把多条算成一条的 bug）*/
export function groupByMod(mods: CraftMod[]): { key: string; family: string; statId: string | null; mods: CraftMod[] }[] {
  const m = new Map<string, CraftMod[]>()
  for (const mod of mods) { const k = modKey(mod); const l = m.get(k); if (l) l.push(mod); else m.set(k, [mod]) }
  const out = [...m.entries()].map(([key, list]) => ({ key, family: list[0].family, statId: list[0].statId, mods: list.sort((a, b) => a.tier - b.tier) }))
  return out.sort((a, b) => b.mods[0].ilvl - a.mods[0].ilvl)
}


/**
 * 真实权重（社区逆向，来源 POE2-PathOfCrafting / Craft of Exile / Prohibited Library）。
 * craft-weights.json: { 基底名: { prefix|suffix: { 归一化词条模板: [T1权重, T2, ...] } } }。
 * 与 poe2db 词缀按"基底+模板+T阶"对齐；未命中回退 craft.json 自带权重。
 */
const craftWeights = craftWeightsRaw as Record<string, Record<string, Record<string, number[]>>>
function normWeightKey(s: string): string {
  let p = s.toUpperCase()
  p = p.replace(/[+\-]?\(?\d+(?:\.\d+)?(?:[\u2013\u2014\-]\d+(?:\.\d+)?)?\)?/g, '#')
  p = p.replace(/,/g, '')
  p = p.replace(/\s+/g, ' ').trim().replace(/^[+ ]+/, '').trim()
  return p
}
const WEIGHT_CAT: Record<string, string> = { str: 'STR', dex: 'DEX', int: 'INT', str_dex: 'STR/DEX', str_int: 'STR/INT', dex_int: 'DEX/INT' }
const WEIGHT_CLASS: Record<string, string> = {
  Boots: 'BOOTS', Helmet: 'HELMET', 'Body Armour': 'BODY ARMOUR', Gloves: 'GLOVES', Shield: 'SHIELD', Buckler: 'BUCKLER',
  Amulet: 'AMULET', Ring: 'RING', Belt: 'BELT', Talisman: 'TALISMAN',
  Bow: 'BOW', Crossbow: 'CROSSBOW', Quiver: 'QUIVER', Wand: 'WAND', Staff: 'STAFF', Warstaff: 'WARSTAFF',
  Sceptre: 'SCEPTRE', Spear: 'SPEAR', Focus: 'FOCUS', 'One Hand Mace': 'ONE HAND MACE', 'Two Hand Mace': 'TWO HAND MACE'
}
/** 物品类别+属性类别 → weights.csv 基底名（护甲/盾分属性变体；饰品/武器无属性）*/
export function weightsBaseFor(code: string, category: string | null): string | null {
  const cls = WEIGHT_CLASS[code]; if (!cls) return null
  if (cls === 'SHIELD') return `SHIELD (${category ? WEIGHT_CAT[category] : 'STR'})`
  if (cls === 'BOOTS' || cls === 'HELMET' || cls === 'BODY ARMOUR' || cls === 'GLOVES') {
    return category ? `${cls} (${WEIGHT_CAT[category]})` : null
  }
  return cls
}
/**
 * 词缀互斥组（社区数据 exclusion_groups.json）：同组内不同词缀不能同时存在于一件物品。
 * 补充 family 之外的跨家族互斥（如 力敏/力智 混合属性、各技能等级、暴击变体…）。
 */
const craftExclusions = craftExclusionsRaw as string[][]
function normExclKey(s: string): string {
  let p = s.toUpperCase()
  p = p.replace(/\(#[\u2013\u2014-]#\)/g, '#')
  p = p.replace(/\([0-9.]+[\u2013\u2014-][0-9.]+\)/g, '#')
  p = p.replace(/[+\-]?[0-9]+(?:\.[0-9]+)?/g, '#')
  p = p.replace(/,/g, '').replace(/#+/g, '#')
  p = p.replace(/\s+/g, ' ').trim().replace(/^[+ ]+/, '').trim()
  return p
}
/** 两个词条是否同属一个互斥组（不能共存）；同一词条返回 false（由 family 处理）*/
export function targetsConflict(aTextEn: string, bTextEn: string): boolean {
  const a = normExclKey(aTextEn), b = normExclKey(bTextEn)
  if (a === b) return false
  return craftExclusions.some((gp) => gp.includes(a) && gp.includes(b))
}

/** 取某词条某 T 阶的真实权重；无则 null（调用方回退占位权重）*/
export function weightFor(base: string | null, gen: 'prefix' | 'suffix', textEn: string, tier: number): number | null {
  if (!base) return null
  const t = craftWeights[base]?.[gen]; if (!t) return null
  const w = t[normWeightKey(textEn)]; if (!w) return null
  const v = w[tier - 1]
  return typeof v === 'number' ? v : null
}

const craftTags = craftTagsRaw as { byStat: Record<string, string[]>; byFamily: Record<string, string[]> }
/** 取词条 tag（同化预兆/分类用，来自 pob-data ModItem/ModVeiled）：先按 statId(trade hash)精确，再 family 兜底 */
export function tagFor(statId: string | null, family: string): string[] | undefined {
  if (statId) { const h = statId.replace(/^explicit\.stat_/, ''); const t = craftTags.byStat[h]; if (t) return t }
  return craftTags.byFamily[family]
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

// ---- 通货名三语翻译：en 名（poe2db/物价 key）→ cn/tw 显示 ----
const curIdx: Record<string, { cn: string | null; tw: string | null }> = {}
for (const c of lexicon.currencies) {
  const en = c.en
  if (en && !curIdx[en]) curIdx[en] = { cn: c.cn ?? null, tw: c.tw ?? null }
}
// 硬编码补充 lexicon 里没有条目（主要是亡骨/机制名不在静态通货里）
const EXTRA_CUR_MANUAL: Record<string, { cn: string; tw: string }> = {
  'Abyssal Bone': { cn: '亡骨', tw: '亡骨' },
  'Exalted Orb': { cn: '崇高石', tw: '崇高石' },
  'Orb of Transmutation': { cn: '蜕变石', tw: '蛻變石' },
  'Orb of Augmentation': { cn: '增幅石', tw: '增幅石' },
  'Orb of Alchemy': { cn: '点金石', tw: '點金石' },
  'Chaos Orb': { cn: '混沌石', tw: '混沌石' },
  'Regal Orb': { cn: '富豪石', tw: '富豪石' },
  'Orb of Annulment': { cn: '无效石', tw: '無效石' },
  'Fracturing Orb': { cn: '分裂石', tw: '分裂石' },
  'Divine Orb': { cn: '神圣石', tw: '神聖石' },
  "Blacksmith's Whetstone": { cn: '磨刀石', tw: '磨刀石' },
  "Armourer's Scrap": { cn: '护甲片', tw: '護甲片' },
  'Vaal Orb': { cn: '瓦尔宝珠', tw: '瓦爾寶珠' },
  'Greater Exalted Orb': { cn: '高阶崇高石', tw: '高階崇高石' },
  'Perfect Exalted Orb': { cn: '完美崇高石', tw: '完美崇高石' },
  'Omen of Greater Exaltation': { cn: '盛大崇高预兆', tw: '盛大崇高預兆' },
  'Omen of Dextral Exaltation': { cn: '右手崇高预兆', tw: '右手崇高預兆' },
  'Omen of Sinistral Exaltation': { cn: '左手崇高预兆', tw: '左手崇高預兆' },
  'Omen of Homogenising Exaltation': { cn: '同化崇高预兆', tw: '同化崇高預兆' },
  'Omen of Dextral Annulment': { cn: '右手无效预兆', tw: '右手無效預兆' },
  'Omen of Sinistral Annulment': { cn: '左手无效预兆', tw: '左手無效預兆' },
  'Omen of Whittling': { cn: '磨损预兆', tw: '磨損預兆' },
  'Omen of Dextral Erasure': { cn: '右手抹除预兆', tw: '右手抹除預兆' },
  'Omen of Sinistral Erasure': { cn: '左手抹除预兆', tw: '左手抹除預兆' },
  'Omen of Dextral Crystallisation': { cn: '右手结晶预兆', tw: '右手結晶預兆' },
  'Omen of Sinistral Crystallisation': { cn: '左手结晶预兆', tw: '左手結晶預兆' },
  Essence: { cn: '精华', tw: '精華' },
  'Perfect Essence': { cn: '完美精华', tw: '完美精華' },
  Catalyst: { cn: '催化剂', tw: '催化劑' },
  'Fractured Base (with target mod)': { cn: '已带该词的分裂底材(买/自roll)', tw: '已帶該詞的分裂底材(買/自roll)' }
}

// craft-data 官方双语名(poe2wiki/poe2db 核对,简体繁转简)覆盖手写;手写保留 craft-data 未含的泛称(亡骨/分裂底材)
const EXTRA_CUR: Record<string, { cn: string; tw: string }> = { ...EXTRA_CUR_MANUAL, ...currencyNames }

/** 通货英文名 → 按语言显示（lexicon 静态数据 + 硬编码补齐） */
export function currencyName(en: string, lang: DisplayLang, fallback = true): string {
  const e = curIdx[en] ?? EXTRA_CUR[en]
  if (!e) return fallback ? en : ''
  return lang === 'en' ? en : lang === 'tw' ? (e.tw ?? en) : (e.cn ?? en)
}

// ---- 基底类别 → 做装标签（供 solver 终调按基底选磨刀石/护甲片/催化剂） ----
const WEAPON_CODES = new Set([...(CRAFT_GROUPS.find((g) => g.group === 'weapon1h')?.codes ?? []), ...(CRAFT_GROUPS.find((g) => g.group === 'weapon2h')?.codes ?? [])])
const ARMOUR_CODES = new Set([...(CRAFT_GROUPS.find((g) => g.group === 'armour')?.codes ?? []), ...(CRAFT_GROUPS.find((g) => g.group === 'offhand')?.codes ?? [])])

/** 基底类别代码 → 标签；催化剂限戒指/项链，磨刀石限武器，护甲片限护甲/副手 */
export function classTags(code: string): ItemTag[] {
  if (code === 'Ring' || code === 'Amulet') return ['jewellery']
  if (WEAPON_CODES.has(code)) return ['weapon']
  if (ARMOUR_CODES.has(code)) return ['armour']
  return []
}

/** 词缀英文模板（含数值区间）→ 按语言翻译；无匹配回退英文原文 */
export function modText(en: string, lang: DisplayLang): string {
  return translateCraftText(en, lang) ?? en
}
