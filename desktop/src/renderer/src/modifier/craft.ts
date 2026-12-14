/**
 * 做装词缀库（游戏数据 SQLite 化：由 main 经 IPC 传入 GameData.craft 后 initCraft 注入）。
 * 顶层派生（craftClasses/craftClassByCode/statById/curIdx/craftWeights/craftExclusions/craftTags…）
 * 全部移入 initCraft；文本三语已在构建期预翻译（textCn/textTw），运行时不再做模板翻译。
 * export let + init 赋值：ESM live binding，消费方 import 语句不变。
 * author: wangjie
 */
import { modifier } from './data'
import { pick } from './labels'
import type { DisplayLang } from './match'
/** 物品做装标签(按基底类别门控终调通货:磨刀石/护甲片/催化剂),classTags 派生 */
type ItemTag = 'weapon' | 'armour' | 'jewellery' | 'jewel' | 'flask'
import type {
  CraftData,
  CraftClass,
  CraftMod,
  SocketMod,
  CraftWeights,
  CraftExclusions,
  CraftTags,
  CraftFamilyLabels,
  CraftCurrencyAlias,
  CraftCurrencyEffects,
  CraftCurrencyImages
} from '@shared/gamedb/types'


export type { CraftClass, CraftMod, SocketMod }

/** 左栏类别分组（武器 / 副手 / 护甲 / 饰品…）；顺序即展示顺序。由 craft_class 表派生 */
export let CRAFT_GROUPS: { group: string; codes: string[] }[] = []

export let craftClasses: CraftClass[] = []
export let craftClassByCode = new Map<string, CraftClass>()

/** stat id → 三语模板（family 标题用） */
let statById = new Map<string, { en: string; tw: string | null; cn: string | null }>()

let craftWeights: CraftWeights = {}
let craftExclusions: CraftExclusions = []
let craftTags: CraftTags = { byStat: {}, byFamily: {} }
let familyLabels: CraftFamilyLabels = {}
/** 通货英文名 → 三语（合并入库 currency_alias，含 modifier 通货 + craft-data + 手工补充） */
let curIdx: CraftCurrencyAlias = {}
/** 通货英文名 → 游戏内表述三语（currency_effect） */
let curEffects: CraftCurrencyEffects = {}
/** 通货英文名 → 图标相对路径（poe2db 本地优先、官方 CDN 回退，渲染经 currencyIconSrc 转换） */
let curImages: CraftCurrencyImages = {}
/** 物品英文名 → 搜索串（item.search_key） */
let itemKeys: Record<string, string> = {}
/** 归一化基名 → 图标路径（去 Lesser/Greater/Perfect 前缀与括号注记后二次匹配用） */
let curImageByBase = new Map<string, string>()
/** 归一化基名 → effect 三语（effect 精确 miss 后按基名回退用） */
let curEffectByBase = new Map<string, CraftCurrencyEffects[string]>()

/**
 * 游戏尚未开放的装备分类（2026-07-11）：poe2db 有数据但游戏内未实装，展示层隐藏。
 * 数据仍留在 game.db（craft_class/craft_mod 原样入库），开放后从清单移除即可恢复。
 */
const HIDDEN_CLASS_CODES = new Set([
  'Claw', 'Dagger', 'One Hand Sword', 'One Hand Axe', 'Flail',
  'Two Hand Sword', 'Two Hand Axe', 'TrapTool'
])

/** 注入做装数据（main 经 IPC 传入的 GameData.craft）；优先遵循 game.db v5 的 craftable 字段，旧库回退 HIDDEN_CLASS_CODES */
export function initCraft(data: CraftData): void {
  craftClasses = data.classes.filter((c) => (c.craftable !== undefined ? c.craftable : !HIDDEN_CLASS_CODES.has(c.code)))
  craftClassByCode = new Map(craftClasses.map((c) => [c.code, c]))

  // CRAFT_GROUPS：由 craft_class.group 派生（classes 已按 group_code+sort 排序，组内保序）
  const groupOrder: string[] = []
  const byGroup = new Map<string, string[]>()
  for (const c of craftClasses) {
    let codes = byGroup.get(c.group)
    if (!codes) {
      codes = []
      byGroup.set(c.group, codes)
      groupOrder.push(c.group)
    }
    codes.push(c.code)
  }
  CRAFT_GROUPS = groupOrder.map((group) => ({ group, codes: byGroup.get(group)! }))

  // stat id → 三语模板（modifier 已 initModifier）
  statById = new Map()
  for (const r of modifier.stats) if (!statById.has(r[0])) statById.set(r[0], { en: r[2], tw: r[3] ?? null, cn: r[4] ?? null })

  craftWeights = data.weights
  craftExclusions = data.exclusions
  craftTags = data.tags
  familyLabels = data.familyLabels
  // 通货显示名统一查 alias 表（已合并 modifier 通货 + craft-data + manual）
  curIdx = data.currencyAlias
  // 通货图标/游戏内表述索引（做装方案 chip + tip）
  curEffects = data.currencyEffects
  curImages = data.currencyImages
  itemKeys = data.itemSearchKeys
  // 归一化基名回退索引：把每个库内条目按基名建索引（含 base===en 者），使去档位/去括号后的
  // 发射名（如 "Greater Essence of the Body" → "Essence of the Body"）能命中原始条目；先到先得。
  curImageByBase = new Map()
  for (const [en, image] of Object.entries(curImages)) {
    const base = currencyBaseName(en)
    if (base && !curImageByBase.has(base)) curImageByBase.set(base, image)
  }
  curEffectByBase = new Map()
  for (const [en, eff] of Object.entries(curEffects)) {
    const base = currencyBaseName(en)
    if (base && !curEffectByBase.has(base)) curEffectByBase.set(base, eff)
  }

  // WEAPON/ARMOUR 集合依赖 CRAFT_GROUPS，重算（终调材料按此选磨刀石/护甲片）。
  // §22 分组对齐 poe2db 后护甲拆为 bodyArmour/helmet/gloves/boots/belt 独立组，武器为 weapon1h/weapon2h，
  // 副手(offhand)可镶护甲片。以组集合并集判定，避免硬编码单一 armour 组。
  const codesOf = (...groups: string[]): string[] =>
    groups.flatMap((g) => CRAFT_GROUPS.find((x) => x.group === g)?.codes ?? [])
  WEAPON_CODES = new Set(codesOf('weapon1h', 'weapon2h'))
  ARMOUR_CODES = new Set(codesOf('bodyArmour', 'helmet', 'gloves', 'boots', 'belt', 'offhand'))
}

/**
 * 基底类显示名（两视图分类条/折叠摘要/变体按钮前缀的唯一收口点）。
 * game.db craft_class.name_en 存在无空格驼峰（LifeFlask/ManaFlask/UtilityFlask/TrapTool），
 * 在渲染层对 en 标签做通用驼峰拆词（小写后接大写间插空格）；带连字符/空格者（Time-Lost Ruby）
 * 与全大写（STR）均不受影响。cn/tw 直接取库值不拆词。不改 game.db 数据资产。
 */
export function classLabel(cls: CraftClass, lang: DisplayLang): string {
  const label = pick(lang, cls.label.en, cls.label.tw, cls.label.cn)
  return lang === 'en' ? label.replace(/([a-z])([A-Z])/g, '$1 $2') : label
}

/** family 键 → 人工中文/繁中标签（无覆盖或英文语言返回 null，调用方回退原键；正则工具池分组用） */
export function familyLabel(family: string, lang: DisplayLang): string | null {
  const ov = familyLabels[family]
  if (ov && lang !== 'en') return lang === 'tw' ? ov.tw : ov.cn
  return null
}

/** family 显示名：override 表 → statId 查 statById → mods[0] 预翻译文本三级回退，纯查表 */
export function familyTitle(mods: CraftMod[], lang: DisplayLang): string {
  const ov = mods[0] ? familyLabels[mods[0].family] : undefined
  if (ov && lang !== 'en') return lang === 'tw' ? ov.tw : ov.cn
  const withStat = mods.find((m) => m.statId)
  const st = withStat?.statId ? statById.get(withStat.statId) : null
  if (st) return pick(lang, st.en, st.tw, st.cn)
  return modText(mods[0], lang)
}

/**
 * 词缀身份键：区分"独立词缀"。poe2db 的 family 是互斥组（如 DefencesPercent 含 %闪避/%能护/%闪避能护…
 * 多个不同 statId 的独立词缀），不能当成同一条。优先用 statId；无 statId 的复合词缀用去数值的英文模板。
 */
export function modKey(m: { statId: string | null; textEn: string }): string {
  if (m.statId) return m.statId
  return 't:' + m.textEn.toLowerCase().replace(/[0-9]/g, '').replace(/[()[\]+%.,\-–—]/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * 词条模板化：把具体数值（区间 (a–b) / 单值 / 正负 / 小数）归一成占位符 #，保留文字结构。
 * 用于块标题区分同一互斥组内的不同独立词缀（groupByMod 后 family 级标题会重复），保留三语可读性。
 */
export function modTemplate(s: string): string {
  if (!s) return ''
  let p = s
  // (a–b) / (a-b) 数值区间（含括号、正负号）→ #
  p = p.replace(/\(?[+\-]?\d+(?:\.\d+)?\s*[–—-]\s*\d+(?:\.\d+)?\)?/g, '#')
  // 余下独立数值 → #
  p = p.replace(/[+\-]?\d+(?:\.\d+)?/g, '#')
  // 相邻占位符合并
  p = p.replace(/#(?:\s*#)+/g, '#')
  return p.replace(/\s+/g, ' ').trim()
}

/**
 * 独立词缀块标题（词缀库做装浏览用）：groupByMod 后同 family 拆多块，family 级标题会重复。
 * 优先用组内首条 mod 的三语文本模板化（数值 → #）以区分不同词缀；模板化为空则回退 familyTitle。
 */
export function groupTitle(mods: CraftMod[], lang: DisplayLang): string {
  const tpl = modTemplate(modText(mods[0], lang))
  return tpl || familyTitle(mods, lang)
}

/** 按"独立词缀"(modKey)分组：同一互斥组里的不同词缀各自成组（修正把多条算成一条的 bug）*/
export function groupByMod(mods: CraftMod[]): { key: string; family: string; statId: string | null; mods: CraftMod[] }[] {
  const m = new Map<string, CraftMod[]>()
  for (const mod of mods) { const k = modKey(mod); const l = m.get(k); if (l) l.push(mod); else m.set(k, [mod]) }
  const out = [...m.entries()].map(([key, list]) => ({ key, family: list[0].family, statId: list[0].statId, mods: list.sort((a, b) => a.tier - b.tier) }))
  return out.sort((a, b) => b.mods[0].ilvl - a.mods[0].ilvl)
}

/**
 * 真实权重（v5 换源：poe2db 词缀页逐条 DropChance，保留属性变体页维度——
 * 同一词缀在单属/混合属基底权重不同，如 # to Dexterity 纯敏胸甲 1000 / 敏智胸甲 500）。
 * craftWeights: { 变体基底名: { prefix|suffix: { 归一化词条模板: [T1权重, T2, ...] } } }。
 * 与词缀行按"基底+模板+T阶"对齐；未命中回退行级 weight（跨变体 max）。
 */
function normWeightKey(s: string): string {
  let p = s.toUpperCase()
  p = p.replace(/[+\-]?\(?\d+(?:\.\d+)?(?:[–—\-]\d+(?:\.\d+)?)?\)?/g, '#')
  p = p.replace(/,/g, '')
  p = p.replace(/\s+/g, ' ').trim().replace(/^[+ ]+/, '').trim()
  return p
}
const WEIGHT_CAT: Record<string, string> = { str: 'STR', dex: 'DEX', int: 'INT', str_dex: 'STR/DEX', str_int: 'STR/INT', dex_int: 'DEX/INT', str_dex_int: 'STR/DEX/INT' }
const WEIGHT_CLASS: Record<string, string> = {
  Boots: 'BOOTS', Helmet: 'HELMET', 'Body Armour': 'BODY ARMOUR', Gloves: 'GLOVES', Shield: 'SHIELD',
  TowerShield: 'TOWERSHIELD', Targe: 'TARGE', CrestShield: 'CRESTSHIELD', Buckler: 'BUCKLER',
  Amulet: 'AMULET', Ring: 'RING', Belt: 'BELT', Talisman: 'TALISMAN',
  Bow: 'BOW', Crossbow: 'CROSSBOW', Quiver: 'QUIVER', Wand: 'WAND', Staff: 'STAFF', Warstaff: 'WARSTAFF',
  Sceptre: 'SCEPTRE', Spear: 'SPEAR', Focus: 'FOCUS', 'One Hand Mace': 'ONE HAND MACE', 'Two Hand Mace': 'TWO HAND MACE',
  Dagger: 'DAGGER', 'One Hand Sword': 'ONE HAND SWORD', 'Two Hand Sword': 'TWO HAND SWORD',
  'One Hand Axe': 'ONE HAND AXE', 'Two Hand Axe': 'TWO HAND AXE', Flail: 'FLAIL', TrapTool: 'TRAPTOOL'
}
/**
 * 物品类别+属性类别 → modifier_weight 基底名（护甲/盾分属性变体；饰品/武器无属性）。
 * v5 换源后基底名 = poe2db 变体页命名（cls 大写 + 变体括注）；全属胸甲页 Body_Armours_str_dex_int
 * 在 poe2db 存在，STR/DEX/INT 变体不再返回 null（旧社区数据缺此变体的限制已随换源解除）。
 */
export function weightsBaseFor(code: string, category: string | null): string | null {
  const cls = WEIGHT_CLASS[code]; if (!cls) return null
  const cat = category ? WEIGHT_CAT[category] : null
  // 盾牌仅 str/str_dex/str_int 三变体（对应 modifier_weight 三基底），无 category 时兜底 STR
  if (cls === 'SHIELD') return `SHIELD (${cat ?? 'STR'})`
  if (cls === 'BOOTS' || cls === 'HELMET' || cls === 'BODY ARMOUR' || cls === 'GLOVES') {
    return cat ? `${cls} (${cat})` : null
  }
  return cls
}

// ---- 防具属性变体（设计 §25：变体平铺进分类条，两视图同构） ----
/** 属性类别定义（护甲族按 力/敏/智 及组合筛防御词缀池，选社区权重基底）；def=允许的防御 stat */
export interface CraftCategory { id: string; label: { cn: string; tw: string; en: string }; def: string[] }
export const CATEGORIES: CraftCategory[] = [
  { id: 'str', label: { cn: '力', tw: '力', en: 'STR' }, def: ['armour'] },
  { id: 'dex', label: { cn: '敏', tw: '敏', en: 'DEX' }, def: ['evasion'] },
  { id: 'int', label: { cn: '智', tw: '智', en: 'INT' }, def: ['es'] },
  { id: 'str_dex', label: { cn: '力敏', tw: '力敏', en: 'STR/DEX' }, def: ['armour', 'evasion'] },
  { id: 'str_int', label: { cn: '力智', tw: '力智', en: 'STR/INT' }, def: ['armour', 'es'] },
  { id: 'dex_int', label: { cn: '敏智', tw: '敏智', en: 'DEX/INT' }, def: ['evasion', 'es'] },
  // 全属短名取「力敏智」三字（§27：与力敏/力智…同规则更一致，不用中性「全属」二字）
  { id: 'str_dex_int', label: { cn: '力敏智', tw: '力敏智', en: 'STR/DEX/INT' }, def: ['armour', 'evasion', 'es'] }
]
const CATEGORY_BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]))

/** 力敏智三属性单字形：cn/tw 单字，en 三字缩写；join 时 cn/tw 无分隔、en 用「/」 */
const ATTR_GLYPH: Record<'str' | 'dex' | 'int', { cn: string; tw: string; en: string }> = {
  str: { cn: '力', tw: '力', en: 'STR' },
  dex: { cn: '敏', tw: '敏', en: 'DEX' },
  int: { cn: '智', tw: '智', en: 'INT' }
}

/**
 * 变体属性类别 → 短名纯文本（§27 修订：实测三色逐字着色噪点大、与全局金色纪律冲突，撤销着色）。
 * 由 category id（str/dex/str_dex_int…）拆出属性序，按语言取单字形拼接；en 各属性间以「/」分隔。
 * 非防具变体（category=null）返回空串（调用方直接用基底名，无短名）。
 */
export function variantShortLabel(category: string | null, lang: DisplayLang): string {
  if (!category) return ''
  const attrs = (category.split('_') as ('str' | 'dex' | 'int')[]).filter((a) => ATTR_GLYPH[a])
  return attrs.map((a) => ATTR_GLYPH[a][lang]).join(lang === 'en' ? '/' : '')
}

/**
 * 组内是否仅一个基底类（§27：单基底组如手套/鞋子/护甲/头盔，组名已表意 → 变体按钮去基底名前缀，
 * 只显变体短名；多基底同组如副手[箭袋/盾牌/轻盾/法器]保留基底名前缀避免歧义）。
 * 数据驱动：按 CRAFT_GROUPS 组内 class 数判定，不硬编码 code 清单。
 */
export function groupStripsBasePrefix(codes: string[]): boolean {
  return codes.length === 1
}

/**
 * 各防具族变体的属性类别集合（序同 poe2db /Modifiers 索引页：str,dex,int,str_dex,str_int,dex_int,(str_dex_int)）。
 * 手套/鞋子/头盔 6 变体；护甲另含 str_dex_int（全属）；盾牌仅 str/str_dex/str_int 三变体；
 * 轻盾 Buckler、法器 Focus、箭袋 Quiver 等不变体（不在此表）。
 */
const ARMOUR_VARIANT_CATS: Record<string, string[]> = {
  Gloves: ['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int'],
  Boots: ['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int'],
  Helmet: ['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int'],
  'Body Armour': ['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int', 'str_dex_int'],
  Shield: ['str', 'str_dex', 'str_int']
}

/** 分类条上一枚基底/变体按钮：code 定基底，category 定属性变体（非变体基底为 null） */
export interface CraftVariant { code: string; category: string | null; short: CraftCategory['label'] | null }

/**
 * 某基底展开为分类条按钮列表：防具族按属性变体展开为多枚，其余基底一枚（category=null）。
 * 点击某枚同时设定 code+category（做装 filteredClass 按 category 过滤防御词缀 + 选权重基底；
 * 词缀库同构过滤）。
 */
export function variantsFor(code: string): CraftVariant[] {
  const cats = ARMOUR_VARIANT_CATS[code]
  if (!cats) return [{ code, category: null, short: null }]
  return cats.map((id) => ({ code, category: id, short: CATEGORY_BY_ID.get(id)!.label }))
}

/** 该基底是否为防具族（按属性变体展开）；决定分类条渲染多枚变体按钮 */
export function isArmourVariantClass(code: string): boolean {
  return code in ARMOUR_VARIANT_CATS
}

/** 词条涉及的防御 stat（armour/evasion/es）；无防御 stat 返回空数组（不受属性变体过滤） */
export function modDefenceStats(textEn: string): string[] {
  const s: string[] = []
  if (/Armour/.test(textEn)) s.push('armour')
  if (/Evasion/.test(textEn)) s.push('evasion')
  if (/Energy Shield/.test(textEn)) s.push('es')
  return s
}

/**
 * 按属性变体过滤防御词缀：词条的防御 stat 须全部落在该变体允许集合内才保留；
 * 无防御 stat 的词条（抗性/属性/生命…）恒保留。allowed 为 CATEGORIES.def 的集合。
 */
export function filterModsByCategory(mods: CraftMod[], allowed: Set<string>): CraftMod[] {
  return mods.filter((m) => { const ds = modDefenceStats(m.textEn); return ds.length === 0 || ds.every((d) => allowed.has(d)) })
}

/** 变体属性类别 → 允许的防御 stat 集合（用于 filterModsByCategory）；未知 category 返回 null（不过滤） */
export function categoryDefSet(category: string | null): Set<string> | null {
  if (!category) return null
  const c = CATEGORY_BY_ID.get(category)
  return c ? new Set(c.def) : null
}

/**
 * 词缀互斥组（社区数据 exclusion_groups）：同组内不同词缀不能同时存在于一件物品。
 * 补充 family 之外的跨家族互斥（如 力敏/力智 混合属性、各技能等级、暴击变体…）。
 */
function normExclKey(s: string): string {
  let p = s.toUpperCase()
  p = p.replace(/\(#[–—-]#\)/g, '#')
  p = p.replace(/\([0-9.]+[–—-][0-9.]+\)/g, '#')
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

/** 通货英文名 → 按语言显示（合并入库的 currency_alias） */
export function currencyName(en: string, lang: DisplayLang, fallback = true): string {
  const e = curIdx[en]
  if (!e) return fallback ? en : ''
  return lang === 'en' ? en : lang === 'tw' ? (e.tw ?? en) : (e.cn ?? en)
}

/** 物品英文名 → 搜索串（三语、繁简互转与拼音首字母，已归一化）；库里没有时为空串 */
export function itemSearchKey(en: string): string {
  return itemKeys[en] ?? ''
}

/**
 * 归一化通货基名：去 Lesser/Greater/Perfect 档位前缀与括号注记，供 effect/图标二次回退匹配。
 * 如 "Greater Essence of the Body" → "Essence of the Body"、"Fractured Base (with target mod)" → "Fractured Base"。
 */
export function currencyBaseName(en: string): string {
  return en
    .replace(/^(Lesser|Greater|Perfect|Advanced|Grand|Prime)\s+/i, '') // 档位/等级前缀
    .replace(/\s*\([^)]*\)\s*$/, '') // 尾部括号注记
    .trim()
}

/** 通货元信息：图标 URL（精确匹配，miss=undefined 优雅降级）+ 游戏内表述三语（精确→归一化基名回退，miss=null） */
export interface CurrencyMeta {
  /** web.poecdn.com 相对路径（精确命中 currency 表 image；归一化基名回退），miss=undefined 不显示图标 */
  image?: string
  /** 游戏内表述三语（effect 精确→基名回退），miss=null 只显名字 */
  effect?: CraftCurrencyEffects[string]
}

/** 做装方案通货 chip 元信息：图标精确匹配、effect 精确→归一化基名回退 */
export function currencyMeta(en: string): CurrencyMeta {
  const image = curImages[en] ?? curImageByBase.get(currencyBaseName(en))
  const effect = curEffects[en] ?? curEffectByBase.get(currencyBaseName(en))
  return { image, effect }
}

// ---- 基底类别 → 做装标签（供 solver 终调按基底选磨刀石/护甲片/催化剂） ----
let WEAPON_CODES = new Set<string>()
let ARMOUR_CODES = new Set<string>()

/** 基底类别代码 → 标签；催化剂限戒指/项链，磨刀石限武器，护甲片限护甲/副手 */
export function classTags(code: string): ItemTag[] {
  if (code === 'Ring' || code === 'Amulet') return ['jewellery']
  if (WEAPON_CODES.has(code)) return ['weapon']
  if (ARMOUR_CODES.has(code)) return ['armour']
  return []
}

/** 词缀显示文本：取预翻译 textCn/textTw 回退 textEn */
export function modText(m: CraftMod, lang: DisplayLang): string {
  if (lang === 'tw') return m.textTw ?? m.textEn
  if (lang === 'cn') return m.textCn ?? m.textEn
  return m.textEn
}
