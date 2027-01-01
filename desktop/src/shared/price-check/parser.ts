/**
 * PoE2 查价器多语言剪贴板物品解析器（纯函数、零 Electron / Node I/O 依赖）：
 *   - 完整支持 `Ctrl+C` 与 `Ctrl+Alt+C`（高级词缀描述，含 T 阶、前缀/后缀、实滚区间与多行分组）；
 *   - 完整支持 English / 繁體中文 / 简体中文 客户端及 Pot 物价注入后缀（自动剥离 ` 12D`/` 35E`）；
 *   - 精准处理 13 类高复杂度传奇珠宝（苍白王谕 / 从无到有 / 妄想症 / 信念的棱镜 / 可控变形 / 抗衡黑暗 /
 *     泉井之心 / 不朽之恨 / 英雄的悲歌 / 浮华 / 聚光之石 / 血肉玄炉 / 人格分裂）与失落时光珠宝、符文/魂晶、
 *     技能宝石、换界石、碑牌、通货及稀有限定词缀；
 *   - 自动区分 Local vs Global 词条，支持多行贪心匹配、负值/反转词缀匹配与官方 Pseudo 汇总。
 * author: wangjie
 */
import {
  normalizeCollapsedSkeleton,
  normalizeItemNameKey,
  normalizeStatSkeleton,
  stripInjectedNameNoise,
  stripMarkupTags,
  stripStatDecorators,
  type IndexedStatEntry,
  type PriceCheckMatcherIndex
} from './catalog'
import type {
  AffinityTier,
  ParsedCombatMetrics,
  ParsedPriceItem,
  ParsedPriceMod,
  PriceCheckItemCatalogEntry,
  PriceCheckQuickPreset,
  PriceItemRarity,
  SpecialUniqueKey,
  TradeStatDomain
} from './types'

/** 官方 Item Class（EN / TW / CN）→ trade2 category.option 规范映射 */
const ITEM_CLASS_TO_TRADE_CATEGORY: Record<string, string> = {
  // 武器
  bows: 'weapon.bow',
  '弓': 'weapon.bow',
  crossbows: 'weapon.crossbow',
  '十字弓': 'weapon.crossbow',
  '战弩': 'weapon.crossbow',
  wands: 'weapon.wand',
  '法杖': 'weapon.wand',
  staves: 'weapon.staff',
  '長杖': 'weapon.staff',
  '长杖': 'weapon.staff',
  quarterstaves: 'weapon.warstaff',
  '細杖': 'weapon.warstaff',
  '细杖': 'weapon.warstaff',
  sceptres: 'weapon.sceptre',
  '權杖': 'weapon.sceptre',
  '权杖': 'weapon.sceptre',
  'one hand swords': 'weapon.onesword',
  '單手劍': 'weapon.onesword',
  '单手剑': 'weapon.onesword',
  'two hand swords': 'weapon.twosword',
  '雙手劍': 'weapon.twosword',
  '双手剑': 'weapon.twosword',
  'one hand axes': 'weapon.oneaxe',
  '單手斧': 'weapon.oneaxe',
  '单手斧': 'weapon.oneaxe',
  'two hand axes': 'weapon.twoaxe',
  '雙手斧': 'weapon.twoaxe',
  '双手斧': 'weapon.twoaxe',
  'one hand maces': 'weapon.onemace',
  '單手錘': 'weapon.onemace',
  '单手锤': 'weapon.onemace',
  'two hand maces': 'weapon.twomace',
  '雙手錘': 'weapon.twomace',
  '双手锤': 'weapon.twomace',
  daggers: 'weapon.dagger',
  '匕首': 'weapon.dagger',
  claws: 'weapon.claw',
  '爪': 'weapon.claw',
  spears: 'weapon.spear',
  '長矛': 'weapon.spear',
  '长矛': 'weapon.spear',
  '矛': 'weapon.spear',
  flails: 'weapon.flail',
  '連枷': 'weapon.flail',
  '连枷': 'weapon.flail',
  talismans: 'weapon.talisman',
  '魔符': 'weapon.talisman',
  '护身符': 'weapon.talisman',
  traps: 'weapon.trap',
  '陷阱': 'weapon.trap',
  'fishing rods': 'weapon.rod',
  '魚竿': 'weapon.rod',
  '鱼竿': 'weapon.rod',
  // 防具与副手
  quivers: 'armour.quiver',
  '箭袋': 'armour.quiver',
  foci: 'armour.focus',
  '法器': 'armour.focus',
  shields: 'armour.shield',
  '盾': 'armour.shield',
  '盾牌': 'armour.shield',
  bucklers: 'armour.buckler',
  '輕盾': 'armour.buckler',
  '轻盾': 'armour.buckler',
  helmets: 'armour.helmet',
  '頭部': 'armour.helmet',
  '头部': 'armour.helmet',
  '头盔': 'armour.helmet',
  'body armours': 'armour.chest',
  '胸甲': 'armour.chest',
  gloves: 'armour.gloves',
  '手套': 'armour.gloves',
  boots: 'armour.boots',
  '鞋子': 'armour.boots',
  // 饰品
  amulets: 'accessory.amulet',
  '項鍊': 'accessory.amulet',
  '项链': 'accessory.amulet',
  rings: 'accessory.ring',
  '戒指': 'accessory.ring',
  belts: 'accessory.belt',
  '腰帶': 'accessory.belt',
  '腰带': 'accessory.belt',
  // 珠宝
  jewels: 'jewel',
  '珠寶': 'jewel',
  '珠宝': 'jewel',
  // 药剂与护符
  'life flasks': 'flask.life',
  '生命藥劑': 'flask.life',
  '生命药剂': 'flask.life',
  'mana flasks': 'flask.mana',
  '魔力藥劑': 'flask.mana',
  '魔力药剂': 'flask.mana',
  charms: 'flask.charm',
  '護符': 'flask.charm',
  '咒符': 'flask.charm',
  // 宝石
  'skill gems': 'gem.activegem',
  '技能寶石': 'gem.activegem',
  '技能宝石': 'gem.activegem',
  'support gems': 'gem.supportgem',
  '輔助寶石': 'gem.supportgem',
  '辅助宝石': 'gem.supportgem',
  'spirit gems': 'gem.metagem',
  '精魂寶石': 'gem.metagem',
  '精魂宝石': 'gem.metagem',
  'meta gems': 'gem.metagem',
  // 终局地图与碎片
  waystones: 'map.waystone',
  '換界石': 'map.waystone',
  '换界石': 'map.waystone',
  tablets: 'map.tablet',
  '碑牌': 'map.tablet',
  'map fragments': 'map.fragment',
  '地圖碎片': 'map.fragment',
  '地图碎片': 'map.fragment',
  'expedition logbooks': 'map.logbook',
  '探險日誌': 'map.logbook',
  '探险日志': 'map.logbook',
  'trial coins': 'map.barya',
  '試煉硬幣': 'map.barya',
  '试炼硬币': 'map.barya',
  'inscribed ultimatum': 'map.ultimatum',
  '最後通牒雕刻': 'map.ultimatum',
  '最后通牒雕刻': 'map.ultimatum',
  'pinnacle keys': 'map.bosskey',
  '巔峰鑰匙': 'map.bosskey',
  '巅峰钥匙': 'map.bosskey',
  relics: 'sanctum.relic',
  '聖物': 'sanctum.relic',
  '圣物': 'sanctum.relic',
  // 通货与镶嵌物
  'stackable currency': 'currency',
  '可堆疊通貨': 'currency',
  '可堆叠通货': 'currency',
  currency: 'currency',
  '通貨': 'currency',
  '通货': 'currency',
  omens: 'currency.omen',
  '預兆': 'currency.omen',
  '预兆': 'currency.omen',
  'socketable': 'currency.socketable',
  '可鑲嵌': 'currency.socketable',
  '可镶嵌': 'currency.socketable',
  runes: 'currency.rune',
  '符文': 'currency.rune',
  'soul cores': 'currency.soulcore',
  '靈魂核心': 'currency.soulcore',
  '灵魂核心': 'currency.soulcore',
  idols: 'currency.idol',
  '神像': 'currency.idol',
  'divination cards': 'card',
  '命運卡': 'card',
  '命运卡': 'card'
}

const RARITY_MAP: Record<string, PriceItemRarity> = {
  normal: 'normal',
  '普通': 'normal',
  magic: 'magic',
  '魔法': 'magic',
  rare: 'rare',
  '稀有': 'rare',
  unique: 'unique',
  '傳奇': 'unique',
  '传奇': 'unique',
  currency: 'currency',
  '通貨': 'currency',
  '通货': 'currency',
  gem: 'gem',
  '寶石': 'gem',
  '宝石': 'gem',
  'divination card': 'divination',
  '命運卡': 'divination',
  '命运卡': 'divination'
}

/** 13 类核心高变体传奇珠宝，查价时必须自动勾选核心变体词缀。 */
const SPECIAL_UNIQUE_MAP: Record<string, SpecialUniqueKey> = {
  "Pale Sovereign's Demand": 'pale_sovereign',
  'From Nothing': 'from_nothing',
  Megalomaniac: 'megalomaniac',
  'Prism of Belief': 'prism_of_belief',
  'Controlled Metamorphosis': 'controlled_metamorphosis',
  'Against the Darkness': 'against_the_darkness',
  'Heart of the Well': 'heart_of_the_well',
  'Undying Hate': 'undying_hate',
  'Heroic Tragedy': 'heroic_tragedy',
  'The Adorned': 'the_adorned',
  'Grand Spectrum': 'grand_spectrum',
  'Flesh Crucible': 'flesh_crucible',
  'Split Personality': 'split_personality'
}

/** 仅用于展示说明或操作提示的非词缀行（EN / TW / CN）。 */
const INSTRUCTION_LINE_RE =
  /^(?:Place into an allocated Jewel Socket|Right click to|Shift click to|Can only be used|Travel to the|Put this item|Cannot be modified|放入天賦樹中已配置的|放入天赋树中已配置的|點擊右鍵|点击右键|右鍵點擊|右键点击|按住\s*Shift|只可在|放入地圖裝置|放入地图装置)/i

interface AdvancedModHeader {
  domain: TradeStatDomain
  gen: 'prefix' | 'suffix' | null
  tier: number | null
  raw: string
}

/** 解析 `Ctrl+Alt+C` 的 `{ Prefix Modifier "xxx" (Tier: 1) — ... }` 头。 */
function parseAdvancedHeader(line: string): AdvancedModHeader | null {
  const s = line.trim()
  if (!s.startsWith('{') || !s.endsWith('}')) return null
  const inner = s.slice(1, -1).trim()
  const lower = inner.toLowerCase()

  let domain: TradeStatDomain = 'explicit'
  if (/desecrated|褻瀆|亵渎/.test(lower)) domain = 'desecrated'
  else if (/fractured|破裂|分裂/.test(lower)) domain = 'fractured'
  else if (/implicit|固定|基底/.test(lower)) domain = 'implicit'
  else if (/enchant|附魔/.test(lower)) domain = 'enchant'
  else if (/rune|augment|符文|鑲嵌|镶嵌/.test(lower)) domain = 'rune'
  else if (/crafted|工藝|工艺/.test(lower)) domain = 'crafted'
  else if (/sanctum|聖所|圣所/.test(lower)) domain = 'sanctum'

  let gen: 'prefix' | 'suffix' | null = null
  if (/\bprefix\b|前綴|前缀/.test(lower)) gen = 'prefix'
  else if (/\bsuffix\b|後綴|后缀/.test(lower)) gen = 'suffix'

  const tierM = inner.match(/(?:Tier|階級|阶级)[:：]\s*(\d+)/i)
  const tier = tierM ? Number(tierM[1]) : null
  return { domain, gen, tier, raw: s }
}

/** 检测单行上的来源括号标签 `(implicit)/(enchant)/(fractured)/(desecrated)/(rune)/(crafted)`。 */
function detectInlineDomain(line: string): TradeStatDomain | null {
  const lower = line.toLowerCase()
  if (/\(desecrated\)|\(褻瀆\)|\(亵渎\)/.test(lower)) return 'desecrated'
  if (/\(fractured\)|\(破裂\)|\(分裂\)/.test(lower)) return 'fractured'
  if (/\(implicit\)|\(固定\)|\(基底\)/.test(lower)) return 'implicit'
  if (/\(enchant\)|\(附魔\)/.test(lower)) return 'enchant'
  if (/\(rune\)|\(augment\)|\(符文\)|\(鑲嵌\)|\(镶嵌\)/.test(lower)) return 'rune'
  if (/\(crafted\)|\(工藝\)|\(工艺\)/.test(lower)) return 'crafted'
  if (/^(?:Grants Skill|賦予技能|赋予技能)[:：]/i.test(line.trim())) return 'skill'
  return null
}

/** 清理单行展示文本：去 `[Key|Label]`、去 `(10-15)` 高级范围括号与来源标记。 */
function cleanDisplayLine(text: string): string {
  return stripStatDecorators(text)
    .replace(/([+-]?\d+(?:\.\d+)?)\(\s*[+-]?\d+(?:\.\d+)?\s*[-—–−]\s*[+-]?\d+(?:\.\d+)?\s*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 从词缀文本（支持 `Ctrl+Alt+C` 的 `12(10-15)` 及负值 `-13(-20--5)`）提取实滚数值与区间。 */
export function extractModNumbers(text: string): {
  values: number[]
  rollValue: number | null
  rollRange: [number, number] | null
} {
  const norm = stripStatDecorators(text)
    .replace(/[—–−]/g, '-')
    .replace(/[＋]/g, '+')
    .replace(/[－]/g, '-')

  const values: number[] = []
  const mins: number[] = []
  const maxs: number[] = []

  // 先识别 `val(lo-hi)`（含负值如 `-13(-20--5)`）与普通有符号数字
  const tokenRe = /([+-]?\d+(?:\.\d+)?)(?:\(\s*([+-]?\d+(?:\.\d+)?)\s*-\s*([+-]?\d+(?:\.\d+)?)\s*\))?/g
  let m: RegExpExecArray | null
  while ((m = tokenRe.exec(norm)) !== null) {
    const v = Number(m[1])
    if (!Number.isFinite(v)) continue
    values.push(v)
    if (m[2] !== undefined && m[3] !== undefined) {
      const lo = Number(m[2])
      const hi = Number(m[3])
      if (Number.isFinite(lo) && Number.isFinite(hi)) {
        mins.push(Math.min(lo, hi))
        maxs.push(Math.max(lo, hi))
      }
    }
  }

  let rollValue: number | null = null
  if (values.length === 1) {
    rollValue = values[0]
  } else if (values.length === 2 && /\bto\b|至|到/i.test(norm)) {
    // 范围点伤如 `Adds 15 to 28 Physical Damage` → 官方 trade2 按中点均值筛选
    rollValue = Math.round(((values[0] + values[1]) / 2) * 10) / 10
  } else if (values.length > 0) {
    rollValue = values[0]
  }

  let rollRange: [number, number] | null = null
  if (mins.length === 1 && maxs.length === 1) {
    rollRange = [mins[0], maxs[0]]
  } else if (mins.length === 2 && maxs.length === 2 && /\bto\b|至|到/i.test(norm)) {
    rollRange = [
      Math.round(((mins[0] + mins[1]) / 2) * 10) / 10,
      Math.round(((maxs[0] + maxs[1]) / 2) * 10) / 10
    ]
  }

  return { values, rollValue, rollRange }
}

/** 判定当前槽位是否适用官方 trade2 `(Local)` 本地词缀。 */
function slotSupportsLocal(tradeCategory: string | null, statTextEn: string): boolean {
  if (!tradeCategory) return false
  if (tradeCategory.startsWith('weapon.')) {
    return /physical damage|attack speed|critical|accuracy|damage with|elemental damage|chaos damage|fire damage|cold damage|lightning damage/i.test(
      statTextEn
    )
  }
  if (tradeCategory.startsWith('armour.') && tradeCategory !== 'armour.quiver') {
    return /armour|evasion|energy shield|block|ward/i.test(statTextEn)
  }
  return false
}

/** 按目标 domain 优先级 + Local/Global 规则从候选中选出最精确的官方 statId。 */
function pickBestCandidate(
  candidates: readonly IndexedStatEntry[],
  preferredDomains: readonly TradeStatDomain[],
  tradeCategory: string | null
): IndexedStatEntry | null {
  if (!candidates.length) return null
  const scored = candidates.map((c) => {
    const domIdx = preferredDomains.indexOf(c.entry.domain)
    const domScore = domIdx >= 0 ? (preferredDomains.length - domIdx) * 100 : 0
    const wantLocal = slotSupportsLocal(tradeCategory, c.entry.textEn)
    const localScore = c.isLocal === wantLocal ? 20 : 0
    return { c, score: domScore + localScore }
  })
  scored.sort((a, b) => b.score - a.score)
  return scored[0]?.c ?? null
}

/** 尝试将一段文本（单行或多行）匹配到官方 trade2 stat。 */
function matchStatBlock(
  blockText: string,
  index: PriceCheckMatcherIndex,
  preferredDomains: readonly TradeStatDomain[],
  tradeCategory: string | null
): { hit: IndexedStatEntry; negated: boolean } | null {
  const skel = normalizeStatSkeleton(blockText)
  if (skel) {
    const direct = index.bySkeleton.get(skel)
    if (direct?.length) {
      const picked = pickBestCandidate(direct, preferredDomains, tradeCategory)
      if (picked) return { hit: picked, negated: false }
    }
  }
  const collapsed = normalizeCollapsedSkeleton(blockText)
  if (collapsed) {
    const colDirect = index.bySkeleton.get(collapsed) ?? index.byCollapsed.get(collapsed)
    if (colDirect?.length) {
      const picked = pickBestCandidate(colDirect, preferredDomains, tradeCategory)
      if (picked) return { hit: picked, negated: false }
    }
  }

  // 二次枚举区间兜底：剥离含空格的文本型范围括号如 `(Very Small-Massive)` 后再试
  const noEnumParens = blockText.replace(/\((?!\s*[+-]?\d+(?:\.\d+)?\s*[-—–−]\s*[+-]?\d+(?:\.\d+)?\s*\))[^()\n]*[-—–−][^()\n]*\)/g, '')
  if (noEnumParens !== blockText) {
    const s2 = normalizeStatSkeleton(noEnumParens)
    const c2 = (s2 ? index.bySkeleton.get(s2) : undefined) ?? index.byCollapsed.get(normalizeCollapsedSkeleton(noEnumParens))
    if (c2?.length) {
      const picked = pickBestCandidate(c2, preferredDomains, tradeCategory)
      if (picked) return { hit: picked, negated: false }
    }
  }

  // 反转词缀兜底：如 `reduced` → `increased`（仅当精确 `reduced` 不存在时才反转并标 negated）
  const inversions: [RegExp, string][] = [
    [/\breduced\b/i, 'increased'],
    [/\bless\b/i, 'more'],
    [/減少/, '增加'],
    [/降低/, '提高']
  ]
  for (const [re, rep] of inversions) {
    if (!re.test(blockText)) continue
    const swapped = blockText.replace(re, rep)
    const sSkel = normalizeStatSkeleton(swapped)
    const cands = (sSkel ? index.bySkeleton.get(sSkel) : undefined) ?? index.byCollapsed.get(normalizeCollapsedSkeleton(swapped))
    if (cands?.length) {
      const picked = pickBestCandidate(cands, preferredDomains, tradeCategory)
      if (picked) return { hit: picked, negated: true }
    }
  }

  return null
}

/** 判定苍白王谕亲和品阶（优先按官方 statId 前缀，文本兜底）。 */
function detectAffinityTier(statId: string | null, text: string): AffinityTier | undefined {
  if (statId) {
    if (statId.includes('stat_1867001943|')) return 'lesser'
    if (statId.includes('stat_3850797892|')) return 'moderate'
    if (statId.includes('stat_2541588780|')) return 'greater'
  }
  if (/Grants Lesser|低階|低阶/i.test(text) && /Affinity|親和|亲和/i.test(text)) return 'lesser'
  if (/Grants Moderate|中階|中阶/i.test(text) && /Affinity|親和|亲和/i.test(text)) return 'moderate'
  if (/Grants Greater|高階|高阶/i.test(text) && /Affinity|親和|亲和/i.test(text)) return 'greater'
  return undefined
}

/** 解析属性区间之和（如 `Physical Damage: 85-162 (augmented)` → `(85+162)/2`）。 */
function parseDamageLineAvg(rawVal: string): number {
  let sum = 0
  const re = /(\d+(?:\.\d+)?)\s*[-—–]\s*(\d+(?:\.\d+)?)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(rawVal)) !== null) {
    sum += (Number(m[1]) + Number(m[2])) / 2
  }
  return sum
}

function parseFirstNumber(rawVal: string): number | null {
  const m = rawVal.match(/([+-]?\d+(?:\.\d+)?)/)
  return m ? Number(m[1]) : null
}

function detectSourceLang(rawText: string): 'en' | 'tw' | 'cn' {
  if (/物品種類|稀有度[:：]\s*(?:傳奇|稀有|魔法|普通|通貨|寶石)|物品等級|已汙染|換界石/.test(rawText)) return 'tw'
  if (/物品类别|物品等级|已污染|换界石|传奇|通货|宝石/.test(rawText)) return 'cn'
  if (/[\u4e00-\u9fff]/.test(rawText)) return 'tw'
  return 'en'
}

/** 计算宽松后的数值下限（兼容正值、负值与极小整数如 +1/+2/+3）。 */
export function computeRelaxedMin(value: number | null, relaxPct = 15, exactSmallInt = false): number | undefined {
  if (value == null || !Number.isFinite(value)) return undefined
  if (value < 0) {
    // 负值越大越好（如 -5% 优于 -20%），按绝对值略放宽 15%（-10 → -12）
    const ratio = 1 + Math.max(0, relaxPct) / 100
    return Math.floor(value * ratio)
  }
  if (value === 0) return undefined
  if (exactSmallInt || value <= 3) return value
  const ratio = Math.max(0.5, 1 - Math.max(0, relaxPct) / 100)
  return Math.max(1, Math.floor(value * ratio))
}

/** 根据已匹配显式/固定/分裂/渎灵词缀汇总官方 trade2 Pseudo 词条。 */
function computePseudoMods(mods: readonly ParsedPriceMod[], rarity: PriceItemRarity, tradeCategory: string | null): ParsedPriceMod[] {
  if (rarity === 'unique' || rarity === 'currency' || rarity === 'gem' || rarity === 'divination') return []
  if (!tradeCategory || tradeCategory.startsWith('map.') || tradeCategory.startsWith('currency')) return []

  let fire = 0
  let cold = 0
  let lightning = 0
  let chaos = 0
  let life = 0
  let mana = 0
  let str = 0
  let dex = 0
  let int = 0

  for (const m of mods) {
    if (!m.matched || m.rollValue == null || m.domain === 'rune') continue
    const en = (m.statTextEn ?? '').toLowerCase()
    const v = m.rollValue
    if (en === '#% to fire resistance' || en === '+#% to fire resistance') fire += v
    else if (en === '#% to cold resistance' || en === '+#% to cold resistance') cold += v
    else if (en === '#% to lightning resistance' || en === '+#% to lightning resistance') lightning += v
    else if (en === '#% to chaos resistance' || en === '+#% to chaos resistance') chaos += v
    else if (en.includes('to all elemental resistances')) {
      fire += v
      cold += v
      lightning += v
    } else if (en === '# to maximum life' || en === '+# to maximum life') life += v
    else if (en === '# to maximum mana' || en === '+# to maximum mana') mana += v
    else if (en === '# to strength' || en === '+# to strength') str += v
    else if (en === '# to dexterity' || en === '+# to dexterity') dex += v
    else if (en === '# to intelligence' || en === '+# to intelligence') int += v
    else if (en === '# to all attributes' || en === '+# to all attributes') {
      str += v
      dex += v
      int += v
    }
  }

  const out: ParsedPriceMod[] = []
  const pushPseudo = (id: string, en: string, cn: string, tw: string, val: number): void => {
    if (val <= 0) return
    const rounded = Math.round(val)
    out.push({
      uid: `pseudo:${id}`,
      rawText: en.replace('#', String(rounded)),
      displayText: cn.replace('#', String(rounded)),
      domain: 'pseudo',
      statId: id,
      statTextEn: en,
      statTextCn: cn,
      statTextTw: tw,
      matched: true,
      values: [rounded],
      rollValue: rounded,
      rollRange: null,
      tier: null,
      gen: null,
      defaultSelected: false,
      defaultMin: computeRelaxedMin(rounded, 15)
    })
  }

  const totalEleRes = fire + cold + lightning
  const totalRes = totalEleRes + chaos
  // 只有跨至少 2 种抗性或总元素抗性 >= 40% 时才给出总抗性 Pseudo 选项
  const resCount = (fire > 0 ? 1 : 0) + (cold > 0 ? 1 : 0) + (lightning > 0 ? 1 : 0)
  if (totalEleRes >= 30 && (resCount >= 2 || totalEleRes >= 45)) {
    pushPseudo('pseudo.pseudo_total_elemental_resistance', '+#% total Elemental Resistance', '+#% 总元素抗性', '+#% 總元素抗性', totalEleRes)
  }
  if (totalRes >= 40 && chaos > 0 && totalEleRes > 0) {
    pushPseudo('pseudo.pseudo_total_resistance', '+#% total Resistance', '+#% 总抗性', '+#% 總抗性', totalRes)
  }
  // PoE2 力量每点提供 2 生命
  const totalLife = life + str * 2
  if (totalLife >= 40 && (life > 0 || str >= 20)) {
    pushPseudo('pseudo.pseudo_total_life', '+# total maximum Life', '+# 总最大生命', '+# 總最大生命', totalLife)
  }
  const totalAttr = str + dex + int
  const attrCount = (str > 0 ? 1 : 0) + (dex > 0 ? 1 : 0) + (int > 0 ? 1 : 0)
  if (totalAttr >= 30 && attrCount >= 2) {
    pushPseudo('pseudo.pseudo_total_attributes', '+# total to Attributes', '+# 总属性', '+# 總能力值', totalAttr)
  }
  if (mana >= 60) {
    pushPseudo('pseudo.pseudo_total_mana', '+# total maximum Mana', '+# 总最大魔力', '+# 總最大魔力', mana)
  }
  return out
}

/** 识别物品英文名/底材名与三语展示名。 */
function resolveItemIdentity(
  rarity: PriceItemRarity,
  nameRaw: string,
  baseTypeRaw: string,
  index: PriceCheckMatcherIndex
): {
  nameEn: string | null
  baseTypeEn: string | null
  displayName: { en: string; cn: string; tw: string }
  displayBase: { en: string; cn: string; tw: string }
  matchedEntry: PriceCheckItemCatalogEntry | null
} {
  const cleanName = stripInjectedNameNoise(nameRaw)
  const cleanBase = stripInjectedNameNoise(baseTypeRaw)

  let matched: PriceCheckItemCatalogEntry | null = null
  if (rarity === 'unique') {
    const cands = index.uniqueByName.get(normalizeItemNameKey(cleanName)) ?? []
    if (cands.length === 1) {
      matched = cands[0]
    } else if (cands.length > 1) {
      // 同名多底材（如 Grand Spectrum 蓝/红/绿 或 Runemastered 变体）：按 baseType 精确消歧
      const baseKey = normalizeItemNameKey(cleanBase)
      matched =
        cands.find(
          (c) =>
            normalizeItemNameKey(c.typeEn) === baseKey ||
            (c.typeTw && normalizeItemNameKey(c.typeTw) === baseKey) ||
            (c.typeCn && normalizeItemNameKey(c.typeCn) === baseKey)
        ) ?? cands[0]
    }
  }

  if (!matched) {
    const baseCands = index.itemByType.get(normalizeItemNameKey(cleanBase)) ?? index.itemByType.get(normalizeItemNameKey(cleanName)) ?? []
    if (baseCands.length) {
      matched = baseCands.find((c) => !c.isUnique) ?? baseCands[0]
    }
  }

  const baseTypeEn = matched?.typeEn ?? (/[A-Za-z]/.test(cleanBase) ? cleanBase : null)
  const nameEn =
    rarity === 'unique'
      ? matched?.nameEn ?? (/[A-Za-z]/.test(cleanName) ? cleanName : null)
      : null

  const displayName =
    rarity === 'unique'
      ? {
          en: matched?.nameEn || cleanName,
          cn: matched?.nameCn || matched?.nameTw || cleanName,
          tw: matched?.nameTw || matched?.nameCn || cleanName
        }
      : {
          en: matched?.typeEn || cleanName || cleanBase,
          cn: matched?.typeCn || matched?.typeTw || cleanName || cleanBase,
          tw: matched?.typeTw || matched?.typeCn || cleanName || cleanBase
        }

  const displayBase = {
    en: matched?.typeEn || cleanBase,
    cn: matched?.typeCn || matched?.typeTw || cleanBase,
    tw: matched?.typeTw || matched?.typeCn || cleanBase
  }

  return { nameEn, baseTypeEn, displayName, displayBase, matchedEntry: matched }
}

/**
 * 解析 PoE2 游戏内剪贴板文本（`Ctrl+C` / `Ctrl+Alt+C`）为结构化查价模型。
 */
export function parsePriceCheckClipboard(
  rawText: string,
  index: PriceCheckMatcherIndex,
  relaxPct = 15
): ParsedPriceItem {
  const emptyFail = (error: string): ParsedPriceItem => ({
    ok: false,
    error,
    rawText: rawText ?? '',
    sourceLang: 'cn',
    advanced: false,
    itemClassRaw: '',
    tradeCategory: null,
    rarity: 'normal',
    nameRaw: '',
    baseTypeRaw: '',
    nameEn: null,
    baseTypeEn: null,
    displayName: { en: '', cn: '', tw: '' },
    displayBase: { en: '', cn: '', tw: '' },
    itemLevel: null,
    areaLevel: null,
    quality: null,
    gemLevel: null,
    gemSockets: null,
    runeSockets: null,
    stackSize: null,
    waystoneTier: null,
    waystoneRevives: null,
    waystoneIir: null,
    waystonePackSize: null,
    waystoneRareMonsters: null,
    waystoneMagicMonsters: null,
    unidentified: false,
    unidentifiedTier: null,
    corrupted: false,
    twiceCorrupted: false,
    sanctified: false,
    mirrored: false,
    fractured: false,
    desecrated: false,
    mutated: false,
    combat: {},
    mods: [],
    pseudoMods: [],
    specialUniqueKey: null,
    quickPresets: [],
    defaultUseBaseType: false,
    defaultCorruptedFilter: 'any',
    defaultIlvlMin: null
  })

  const normalized = (rawText ?? '').replace(/\r\n/g, '\n').trim()
  if (!normalized || (!normalized.includes('--------') && !/^(?:Item Class|Rarity|物品種類|物品类别|稀有度)[:：]/im.test(normalized))) {
    return emptyFail('剪贴板内容不是 PoE2 物品信息')
  }

  const sourceLang = detectSourceLang(normalized)
  const sections = normalized
    .split(/\n-{4,}\n/)
    .map((sec) => sec.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((sec) => sec.length > 0)

  if (!sections.length) return emptyFail('物品文本为空')

  let itemClassRaw = ''
  let rarity: PriceItemRarity = 'normal'
  let nameRaw = ''
  let baseTypeRaw = ''
  let unidentified = false
  let unidentifiedTier: number | null = null

  // ---- 第 0 段：Item Class / Rarity / Name / BaseType ----
  const head = sections[0]
  const nameLines: string[] = []
  for (const line of head) {
    const clsM = line.match(/^(?:Item Class|物品種類|物品类别)[:：]\s*(.+)$/i)
    if (clsM) {
      itemClassRaw = clsM[1].trim()
      continue
    }
    const rarM = line.match(/^(?:Rarity|稀有度)[:：]\s*(.+)$/i)
    if (rarM) {
      const rKey = rarM[1].trim()
      rarity = RARITY_MAP[rKey.toLowerCase()] ?? RARITY_MAP[rKey] ?? 'normal'
      continue
    }
    nameLines.push(line)
  }

  if (nameLines.length >= 2) {
    nameRaw = nameLines[0]
    baseTypeRaw = nameLines[1]
  } else if (nameLines.length === 1) {
    nameRaw = nameLines[0]
    baseTypeRaw = nameLines[0]
  }

  // 解析未鉴定阶级标记（如 `Tier 3` 附在名末或独立行）
  const tierNameM = nameRaw.match(/\s*\(Tier\s*(\d+)\)\s*$/i)
  if (tierNameM) {
    unidentifiedTier = Number(tierNameM[1])
    nameRaw = nameRaw.replace(/\s*\(Tier\s*\d+\)\s*$/i, '').trim()
  }

  let tradeCategory =
    ITEM_CLASS_TO_TRADE_CATEGORY[itemClassRaw.toLowerCase()] ??
    ITEM_CLASS_TO_TRADE_CATEGORY[itemClassRaw] ??
    null

  const identity = resolveItemIdentity(rarity, nameRaw, baseTypeRaw, index)
  if (!tradeCategory && identity.matchedEntry?.category) {
    const cat = identity.matchedEntry.category
    if (cat === 'jewel' || cat === 'currency' || cat === 'card') tradeCategory = cat
  }
  const specialUniqueKey: SpecialUniqueKey | null =
    rarity === 'unique' && identity.nameEn ? SPECIAL_UNIQUE_MAP[identity.nameEn] ?? null : null

  // ---- 扫描其余段落：提取属性数值、标志位与词缀块 ----
  let itemLevel: number | null = null
  let areaLevel: number | null = null
  let quality: number | null = null
  let gemLevel: number | null = null
  let gemSockets: number | null = null
  let runeSockets: number | null = null
  let stackSize: number | null = null
  let waystoneTier: number | null = null
  let waystoneRevives: number | null = null
  let waystoneIir: number | null = null
  let waystonePackSize: number | null = null
  let waystoneRareMonsters: number | null = null
  let waystoneMagicMonsters: number | null = null

  let corrupted = false
  let twiceCorrupted = false
  let sanctified = false
  let mirrored = false
  let fractured = false
  let desecrated = false
  let mutated = false
  let advanced = false

  let physAvg = 0
  let eleAvg = 0
  let chaosAvg = 0
  let aps = 0
  const combat: ParsedCombatMetrics = {}

  interface RawModCandidate {
    rawLines: string[]
    header: AdvancedModHeader | null
    inlineDomain: TradeStatDomain | null
  }
  const modCandidates: RawModCandidate[] = []

  const isGemItem = rarity === 'gem' || (tradeCategory?.startsWith('gem.') ?? false)

  for (let si = 1; si < sections.length; si++) {
    const sec = sections[si]
    let metaLineCount = 0
    const nonMetaLines: string[] = []
    let secHasAdvancedHeader = false

    for (const line of sec) {
      if (parseAdvancedHeader(line)) {
        secHasAdvancedHeader = true
        advanced = true
        nonMetaLines.push(line)
        continue
      }

      // 状态标志行
      if (/^(?:Corrupted|已汙染|已污染)$/i.test(line)) {
        corrupted = true
        metaLineCount++
        continue
      }
      if (/^(?:Twice Corrupted|雙重汙染|双重污染)$/i.test(line)) {
        twiceCorrupted = true
        corrupted = true
        metaLineCount++
        continue
      }
      if (/^(?:Sanctified|已聖化|已圣化)$/i.test(line)) {
        sanctified = true
        metaLineCount++
        continue
      }
      if (/^(?:Mirrored|已複製|已复制)$/i.test(line)) {
        mirrored = true
        metaLineCount++
        continue
      }
      if (/^(?:Unidentified|未鑑定|未鉴定)$/i.test(line)) {
        unidentified = true
        metaLineCount++
        continue
      }
      if (/^(?:Cultivated|Mutated|已培育|已變異|已变异)$/i.test(line)) {
        mutated = true
        metaLineCount++
        continue
      }
      if (/^(?:Note|備註|备注)[:：]/i.test(line)) {
        metaLineCount++
        continue
      }
      if (INSTRUCTION_LINE_RE.test(line)) {
        metaLineCount++
        continue
      }

      // 数值元数据行
      let m: RegExpMatchArray | null
      if ((m = line.match(/^(?:Item Level|物品等級|物品等级)[:：]\s*(\d+)/i))) {
        itemLevel = Number(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Area Level|區域等級|区域等级)[:：]\s*(\d+)/i))) {
        areaLevel = Number(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Unidentified Tier|未鑑定階級|未鉴定阶级)[:：]\s*(\d+)/i))) {
        unidentifiedTier = Number(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Quality|品質|品质)[:：]\s*\+?(\d+)/i))) {
        quality = Number(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Waystone Tier|換界石階級|换界石阶级)[:：]\s*(\d+)/i))) {
        waystoneTier = Number(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Revives Available|可用復活次數|可用复活次数)[:：]\s*(\d+)/i))) {
        waystoneRevives = Number(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Item Rarity|物品稀有度)[:：]\s*\+?(\d+)/i))) {
        waystoneIir = Number(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Monster Pack Size|怪物群大小|怪物群规模)[:：]\s*\+?(\d+)/i))) {
        waystonePackSize = Number(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Rare Monsters|稀有怪物)[:：]\s*\+?(\d+)/i))) {
        waystoneRareMonsters = Number(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Magic Monsters|魔法怪物)[:：]\s*\+?(\d+)/i))) {
        waystoneMagicMonsters = Number(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Stack Size|堆疊數量|堆叠数量)[:：]\s*([\d,]+)/i))) {
        stackSize = Number(m[1].replace(/,/g, ''))
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Sockets|插槽)[:：]\s*(.+)$/i))) {
        const sockCount = (m[1].match(/[SORGBW]/gi) ?? []).length
        if (isGemItem) gemSockets = sockCount
        else runeSockets = sockCount
        metaLineCount++
        continue
      }
      if (isGemItem && (m = line.match(/^(?:Level|等級|等级)[:：]\s*(\d+)/i))) {
        gemLevel = Number(m[1])
        metaLineCount++
        continue
      }
      // 未切割宝石常见 `Level: 20`
      if (/Uncut\s+(?:Skill|Support|Spirit)\s+Gem|未切割/.test(baseTypeRaw) && (m = line.match(/^(?:Level|等級|等级)[:：]\s*(\d+)/i))) {
        gemLevel = Number(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Physical Damage|物理傷害|物理伤害)[:：]\s*(.+)$/i))) {
        physAvg = parseDamageLineAvg(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Elemental Damage|元素傷害|元素伤害|Fire Damage|Cold Damage|Lightning Damage|火焰傷害|冰冷傷害|閃電傷害|火焰伤害|冰霜伤害|闪电伤害)[:：]\s*(.+)$/i))) {
        eleAvg += parseDamageLineAvg(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Chaos Damage|混沌傷害|混沌伤害)[:：]\s*(.+)$/i))) {
        chaosAvg += parseDamageLineAvg(m[1])
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Attacks per Second|每秒攻擊次數|每秒攻击次数)[:：]\s*(.+)$/i))) {
        aps = parseFirstNumber(m[1]) ?? 0
        if (aps > 0) combat.aps = Math.round(aps * 100) / 100
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Critical Hit Chance|暴擊率|暴击率)[:：]\s*(.+)$/i))) {
        const c = parseFirstNumber(m[1])
        if (c != null) combat.crit = Math.round(c * 100) / 100
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Armour|護甲|护甲)[:：]\s*(.+)$/i))) {
        const v = parseFirstNumber(m[1])
        if (v != null) combat.armour = Math.round(v)
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Evasion Rating|閃避值|闪避值)[:：]\s*(.+)$/i))) {
        const v = parseFirstNumber(m[1])
        if (v != null) combat.evasion = Math.round(v)
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Energy Shield|能量護盾|能量护盾)[:：]\s*(.+)$/i))) {
        const v = parseFirstNumber(m[1])
        if (v != null) combat.es = Math.round(v)
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Runic Ward|Ward|符文結界|结界)[:：]\s*(.+)$/i))) {
        const v = parseFirstNumber(m[1])
        if (v != null) combat.ward = Math.round(v)
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Block Chance|Chance to Block|格擋機率|格挡几率)[:：]\s*(.+)$/i))) {
        const v = parseFirstNumber(m[1])
        if (v != null) combat.block = Math.round(v)
        metaLineCount++
        continue
      }
      if ((m = line.match(/^(?:Spirit|精魂)[:：]\s*(.+)$/i))) {
        const v = parseFirstNumber(m[1])
        if (v != null) combat.spirit = Math.round(v)
        metaLineCount++
        continue
      }
      // 其余纯属性/需求行直接跳过
      if (
        /^(?:Requirements|Requires|Level|Str|Dex|Int|Reload Time|Weapon Range|Radius|Limited to|Cost|Cast Time|Mana Cost|Reservation|Uses Remaining|需求|等級|等级|力量|敏捷|智慧|裝填時間|装填时间|範圍|范围|僅限|仅限|消耗|施放時間|施放时间|剩餘使用次數|剩余使用次数)[:：\s]/i.test(
          line
        )
      ) {
        metaLineCount++
        continue
      }
      // 武器/物品子类型标题行（如 `Bow`, `Jewels`, `Diamond` 在属性段首行）
      if (sec.length >= 2 && metaLineCount === 0 && nonMetaLines.length === 0 && /^(?:One Hand|Two Hand|Bow|Crossbow|Wand|Staff|Quarterstaff|Sceptre|Spear|Flail|Dagger|Claw|Focus|Shield|Buckler|Jewel|Waystone|Tablet|Charm|Flask|Attack|Spell|Strike|Slam|Projectile|AoE)/i.test(line)) {
        metaLineCount++
        continue
      }

      nonMetaLines.push(line)
    }

    if (!nonMetaLines.length) continue
    // 如果这一段大部分是元数据且没有高级头或词缀来源标记，跳过（如 Requirements/Properties 段内说明行）
    if (metaLineCount > 0 && !secHasAdvancedHeader && !nonMetaLines.some((l) => detectInlineDomain(l) !== null)) {
      continue
    }

    // 情况 A：本段包含 `{ ... Modifier }` 高级头 → 按头分组
    if (secHasAdvancedHeader) {
      let curHeader: AdvancedModHeader | null = null
      let curLines: string[] = []
      const flush = (): void => {
        if (!curLines.length) return
        const inlineDom = detectInlineDomain(curLines[0])
        modCandidates.push({ rawLines: curLines, header: curHeader, inlineDomain: inlineDom })
        curLines = []
      }
      for (const line of nonMetaLines) {
        const hdr = parseAdvancedHeader(line)
        if (hdr) {
          flush()
          curHeader = hdr
        } else {
          curLines.push(line)
        }
      }
      flush()
      continue
    }

    // 情况 B：普通 Ctrl+C 段落 → 按行收集（后续做 3→2→1 贪心多行合并 + 传奇风味文过滤）
    const isLikelyFlavourOnly =
      rarity === 'unique' &&
      !nonMetaLines.some((l) => detectInlineDomain(l) !== null) &&
      !nonMetaLines.some((l) => {
        const sk = normalizeStatSkeleton(l)
        return (sk && index.bySkeleton.has(sk)) || index.byCollapsed.has(normalizeCollapsedSkeleton(l))
      }) &&
      !(nonMetaLines.length >= 2 && (index.bySkeleton.has(normalizeStatSkeleton(nonMetaLines.join('\n'))) || index.byCollapsed.has(normalizeCollapsedSkeleton(nonMetaLines.join('\n')))))

    if (isLikelyFlavourOnly) continue

    // 贪心多行合并：优先尝试 maxLineCount → 2 → 1 行，确保 From Nothing / Undying Hate / Heroic Tragedy / 复合词缀不断行
    const maxSpan = Math.min(index.maxLineCount, 4)
    for (let i = 0; i < nonMetaLines.length; ) {
      let consumed = 1
      let matchedSpan = false
      for (let span = Math.min(maxSpan, nonMetaLines.length - i); span >= 2; span--) {
        const slice = nonMetaLines.slice(i, i + span)
        const joined = slice.join('\n')
        const sk = normalizeStatSkeleton(joined)
        const col = normalizeCollapsedSkeleton(joined)
        if ((sk && index.bySkeleton.has(sk)) || (col && (index.bySkeleton.has(col) || index.byCollapsed.has(col)))) {
          modCandidates.push({
            rawLines: slice,
            header: null,
            inlineDomain: detectInlineDomain(slice[0]) ?? detectInlineDomain(slice[slice.length - 1])
          })
          consumed = span
          matchedSpan = true
          break
        }
      }
      if (!matchedSpan) {
        const line = nonMetaLines[i]
        modCandidates.push({
          rawLines: [line],
          header: null,
          inlineDomain: detectInlineDomain(line)
        })
      }
      i += consumed
    }
  }

  // 计算武器 DPS
  if (aps > 0) {
    if (physAvg > 0) combat.pdps = Math.round(physAvg * aps * 10) / 10
    if (eleAvg > 0) combat.edps = Math.round(eleAvg * aps * 10) / 10
    const totalAvg = physAvg + eleAvg + chaosAvg
    if (totalAvg > 0) combat.dps = Math.round(totalAvg * aps * 10) / 10
  }

  // ---- 将 RawModCandidate 解析为 ParsedPriceMod ----
  const mods: ParsedPriceMod[] = []
  let uidSeq = 0

  for (const cand of modCandidates) {
    const rawJoined = cand.rawLines.join('\n')
    let inferredDomain: TradeStatDomain = cand.header?.domain ?? cand.inlineDomain ?? 'explicit'

    // 针对 PoE2 特殊暗金珠宝的官方 domain 强制校准（解决纯 Ctrl+C 缺少 `(enchant)`/`(desecrated)` 时错配）
    const domainPriority: TradeStatDomain[] = []
    if (specialUniqueKey === 'megalomaniac' && /Allocates|配置|分配/i.test(rawJoined)) {
      inferredDomain = 'enchant'
      domainPriority.push('enchant', 'explicit')
    } else if (specialUniqueKey === 'heart_of_the_well' && inferredDomain === 'explicit') {
      inferredDomain = 'desecrated'
      domainPriority.push('desecrated', 'explicit')
    } else if (inferredDomain === 'desecrated') {
      domainPriority.push('desecrated', 'explicit')
    } else if (inferredDomain === 'fractured') {
      domainPriority.push('fractured', 'explicit')
    } else if (inferredDomain === 'enchant') {
      domainPriority.push('enchant', 'explicit', 'implicit')
    } else if (inferredDomain === 'implicit') {
      domainPriority.push('implicit', 'explicit')
    } else if (inferredDomain === 'rune') {
      domainPriority.push('rune', 'explicit')
    } else if (inferredDomain === 'crafted') {
      domainPriority.push('crafted', 'explicit')
    } else if (inferredDomain === 'skill') {
      domainPriority.push('skill', 'implicit', 'explicit')
    } else {
      domainPriority.push('explicit', 'desecrated', 'enchant', 'implicit', 'fractured', 'rune', 'skill')
    }

    if (inferredDomain === 'fractured') fractured = true
    if (inferredDomain === 'desecrated') desecrated = true

    // 先整块匹配；高级模式下若整块含括号注释行未命中，剔除纯注释行再试一次
    let match = matchStatBlock(rawJoined, index, domainPriority, tradeCategory)
    let effectiveRaw = rawJoined
    if (!match && cand.rawLines.length > 1) {
      const trimmed = cand.rawLines.filter((l) => !(l.startsWith('(') && l.endsWith(')')))
      if (trimmed.length > 0 && trimmed.length < cand.rawLines.length) {
        const joinedTrim = trimmed.join('\n')
        const m2 = matchStatBlock(joinedTrim, index, domainPriority, tradeCategory)
        if (m2) {
          match = m2
          effectiveRaw = joinedTrim
        }
      }
    }

    // 若仍是高级块的多条独立词缀（极少数混合词条拆分回退）
    const { values, rollValue: rawRoll, rollRange } = extractModNumbers(effectiveRaw)
    const rollValue = match?.negated && rawRoll != null ? -rawRoll : rawRoll
    const resolvedDomain = match?.hit.entry.domain ?? inferredDomain
    if (resolvedDomain === 'fractured') fractured = true
    if (resolvedDomain === 'desecrated') desecrated = true

    const statId = match?.hit.entry.id ?? null
    const affinityTier = detectAffinityTier(statId, effectiveRaw)
    const isSeedMod =
      (specialUniqueKey === 'undying_hate' || specialUniqueKey === 'heroic_tragedy') &&
      !!statId?.includes('stat_3418580811|')

    // 跳过暗金里纯无意义的固定标记行 `Historic` 仍展示但不默认勾选
    const cleanDisplay = effectiveRaw
      .split('\n')
      .map(cleanDisplayLine)
      .filter(Boolean)
      .join(' / ')

    mods.push({
      uid: `m${++uidSeq}`,
      rawText: rawJoined,
      displayText: cleanDisplay || stripMarkupTags(rawJoined),
      domain: resolvedDomain,
      statId,
      statTextEn: match?.hit.entry.textEn ?? null,
      statTextTw: match?.hit.entry.textTw ?? null,
      statTextCn: match?.hit.entry.textCn ?? null,
      matched: !!match,
      values,
      rollValue,
      rollRange,
      tier: cand.header?.tier ?? null,
      gen: cand.header?.gen ?? null,
      negated: match?.negated || undefined,
      affinityTier,
      isSeedMod: isSeedMod || undefined,
      defaultSelected: false
    })
  }

  // ---- 智能默认勾选规则 + 特殊物品快捷预设 ----
  const quickPresets: PriceCheckQuickPreset[] = []
  applySmartDefaults(mods, {
    rarity,
    tradeCategory,
    specialUniqueKey,
    relaxPct,
    quickPresets
  })

  const pseudoMods = computePseudoMods(mods, rarity, tradeCategory)

  // 默认是否限定底材：
  //   - 暗金：带变体底材（Grand Spectrum / Runeforged / Runemastered）或普通暗金默认限定底材（避免混入符文师匠高价单）
  //   - 通货 / 宝石 / 碎片 / 符文：按 exact type 查
  //   - 稀有装备：默认按 category 查（同类基底可比），用户可一键切到限定精确底材
  const defaultUseBaseType =
    rarity === 'unique' ||
    rarity === 'currency' ||
    rarity === 'gem' ||
    rarity === 'divination' ||
    (tradeCategory?.startsWith('currency') ?? false) ||
    tradeCategory === 'map.fragment' ||
    tradeCategory === 'map.bosskey'

  const defaultCorruptedFilter: 'any' | 'true' | 'false' =
    corrupted ? 'true' : rarity === 'unique' && specialUniqueKey !== 'megalomaniac' ? 'any' : 'any'

  const defaultIlvlMin =
    rarity === 'rare' &&
    itemLevel != null &&
    itemLevel >= 81 &&
    tradeCategory != null &&
    !tradeCategory.startsWith('jewel') &&
    !tradeCategory.startsWith('map.')
      ? itemLevel
      : null

  return {
    ok: true,
    rawText: normalized,
    sourceLang,
    advanced,
    itemClassRaw,
    tradeCategory,
    rarity,
    nameRaw,
    baseTypeRaw,
    nameEn: identity.nameEn,
    baseTypeEn: identity.baseTypeEn,
    displayName: identity.displayName,
    displayBase: identity.displayBase,
    itemLevel,
    areaLevel,
    quality,
    gemLevel,
    gemSockets,
    runeSockets,
    stackSize,
    waystoneTier,
    waystoneRevives,
    waystoneIir,
    waystonePackSize,
    waystoneRareMonsters,
    waystoneMagicMonsters,
    unidentified,
    unidentifiedTier,
    corrupted,
    twiceCorrupted,
    sanctified,
    mirrored,
    fractured,
    desecrated,
    mutated,
    combat,
    mods,
    pseudoMods,
    specialUniqueKey,
    quickPresets,
    defaultUseBaseType,
    defaultCorruptedFilter,
    defaultIlvlMin
  }
}

function applySmartDefaults(
  mods: ParsedPriceMod[],
  ctx: {
    rarity: PriceItemRarity
    tradeCategory: string | null
    specialUniqueKey: SpecialUniqueKey | null
    relaxPct: number
    quickPresets: PriceCheckQuickPreset[]
  }
): void {
  const { rarity, tradeCategory, specialUniqueKey, relaxPct, quickPresets } = ctx

  // 1) 苍白王谕（Pale Sovereign's Demand）：全部亲和默认选中，并提供组合降级预设
  if (specialUniqueKey === 'pale_sovereign') {
    const greater = mods.filter((m) => m.matched && m.affinityTier === 'greater')
    const moderate = mods.filter((m) => m.matched && m.affinityTier === 'moderate')
    const lesser = mods.filter((m) => m.matched && m.affinityTier === 'lesser')
    const allAff = [...greater, ...moderate, ...lesser]
    for (const m of allAff) m.defaultSelected = true

    if (allAff.length >= 2) {
      quickPresets.push({
        id: 'aff-all',
        label: { cn: `全部 (${allAff.length})`, tw: `全部 (${allAff.length})`, en: `All (${allAff.length})` },
        modUids: allAff.map((m) => m.uid)
      })
    }
    if (greater.length > 0 && moderate.length > 0) {
      quickPresets.push({
        id: 'aff-gm',
        label: { cn: '高+中', tw: '高+中', en: 'Greater+Mod' },
        modUids: [...greater, ...moderate].map((m) => m.uid)
      })
    }
    if (greater.length > 0) {
      quickPresets.push({
        id: 'aff-g',
        label: { cn: '仅高阶', tw: '僅高階', en: 'Greater' },
        modUids: greater.map((m) => m.uid)
      })
    }
    if (moderate.length > 0) {
      quickPresets.push({
        id: 'aff-m',
        label: { cn: '仅中阶', tw: '僅中階', en: 'Moderate' },
        modUids: moderate.map((m) => m.uid)
      })
    }
    if (lesser.length > 0 && greater.length === 0) {
      quickPresets.push({
        id: 'aff-l',
        label: { cn: '仅低阶', tw: '僅低階', en: 'Lesser' },
        modUids: lesser.map((m) => m.uid)
      })
    }
    return
  }

  // 2) 从无到有（From Nothing）：自动选定基石范围词缀
  if (specialUniqueKey === 'from_nothing') {
    for (const m of mods) {
      if (m.matched && m.statId?.includes('stat_2422708892|')) m.defaultSelected = true
    }
    return
  }

  // 3) 妄想症（Megalomaniac）：全部核心天赋默认选中 + 单个天赋降级预设
  if (specialUniqueKey === 'megalomaniac') {
    const allocs = mods.filter((m) => m.matched && m.statId?.includes('stat_2954116742|'))
    for (const m of allocs) m.defaultSelected = true
    if (allocs.length >= 2) {
      quickPresets.push({
        id: 'mega-all',
        label: { cn: `全部核心 (${allocs.length})`, tw: `全部核心 (${allocs.length})`, en: `All Notables (${allocs.length})` },
        modUids: allocs.map((m) => m.uid)
      })
      for (let i = 0; i < allocs.length; i++) {
        const a = allocs[i]
        const shortName = a.displayText.replace(/^(?:Allocates|配置|分配)\s*/i, '').trim()
        quickPresets.push({
          id: `mega-${i}`,
          label: { cn: `仅 ${shortName}`, tw: `僅 ${shortName}`, en: `${shortName} only` },
          modUids: [a.uid]
        })
      }
    }
    return
  }

  // 4) 信念的棱镜（Prism of Belief）：自动选定技能 + 精确等级下限
  if (specialUniqueKey === 'prism_of_belief') {
    const skillMod = mods.find((m) => m.matched && m.statId?.includes('stat_448592698|'))
    if (skillMod) {
      skillMod.defaultSelected = true
      if (skillMod.rollValue != null) skillMod.defaultMin = skillMod.rollValue
      quickPresets.push({
        id: 'prism-exact',
        label: {
          cn: `精确 +${skillMod.rollValue ?? 1}`,
          tw: `精確 +${skillMod.rollValue ?? 1}`,
          en: `Exact +${skillMod.rollValue ?? 1}`
        },
        modUids: [skillMod.uid],
        exactValues: true
      })
      quickPresets.push({
        id: 'prism-any',
        label: { cn: '同技能任意等级', tw: '同技能任意等級', en: 'Any Level' },
        modUids: [skillMod.uid],
        exactValues: false
      })
    }
    return
  }

  // 5) 可控变形（Controlled Metamorphosis）：必选环大小；提供“含抗性”预设
  if (specialUniqueKey === 'controlled_metamorphosis') {
    const ring = mods.find((m) => m.matched && m.statId?.includes('stat_3642528642|'))
    const res = mods.find((m) => m.matched && /elemental resistances/i.test(m.statTextEn ?? ''))
    if (ring) ring.defaultSelected = true
    if (res && res.rollValue != null) {
      res.defaultMin = computeRelaxedMin(res.rollValue, 10)
    }
    if (ring && res) {
      quickPresets.push({
        id: 'cm-ring',
        label: { cn: '仅环大小', tw: '僅環大小', en: 'Ring Size Only' },
        modUids: [ring.uid]
      })
      quickPresets.push({
        id: 'cm-both',
        label: { cn: '环大小 + 抗性', tw: '環大小 + 抗性', en: 'Ring + Res' },
        modUids: [ring.uid, res.uid]
      })
    }
    return
  }

  // 6) 抗衡黑暗（Against the Darkness）：自动选定两条小点/核心点加成
  if (specialUniqueKey === 'against_the_darkness') {
    const radMods = mods.filter((m) => m.matched && m.domain === 'explicit')
    for (const m of radMods) {
      m.defaultSelected = true
      m.defaultMin = computeRelaxedMin(m.rollValue, relaxPct, true)
    }
    if (radMods.length === 2) {
      quickPresets.push({
        id: 'atd-both',
        label: { cn: '双词缀', tw: '雙詞綴', en: 'Both Mods' },
        modUids: radMods.map((m) => m.uid)
      })
      quickPresets.push({
        id: 'atd-0',
        label: { cn: '仅第 1 条', tw: '僅第 1 條', en: 'Mod 1 Only' },
        modUids: [radMods[0].uid]
      })
      quickPresets.push({
        id: 'atd-1',
        label: { cn: '仅第 2 条', tw: '僅第 2 條', en: 'Mod 2 Only' },
        modUids: [radMods[1].uid]
      })
    }
    return
  }

  // 7) 泉井之心（Heart of the Well）：全部渎灵词缀自动选中（宽松下限）
  if (specialUniqueKey === 'heart_of_the_well') {
    const desMods = mods.filter((m) => m.matched && (m.domain === 'desecrated' || m.domain === 'explicit'))
    for (const m of desMods) {
      m.defaultSelected = true
      m.defaultMin = computeRelaxedMin(m.rollValue, relaxPct, true)
    }
    return
  }

  // 8) 不朽之恨 / 英雄的悲歌（Timeless Jewels）：默认查同征服者底价，一键切精确种子
  if (specialUniqueKey === 'undying_hate' || specialUniqueKey === 'heroic_tragedy') {
    const seedMod = mods.find((m) => m.matched && m.isSeedMod)
    if (seedMod) {
      seedMod.defaultSelected = true
      quickPresets.push({
        id: 'tl-conqueror',
        label: { cn: '仅征服者底价', tw: '僅征服者底價', en: 'Conqueror Base' },
        modUids: [seedMod.uid],
        exactValues: false
      })
      if (seedMod.rollValue != null) {
        quickPresets.push({
          id: 'tl-seed',
          label: {
            cn: `精确种子 #${seedMod.rollValue}`,
            tw: `精確種子 #${seedMod.rollValue}`,
            en: `Exact Seed #${seedMod.rollValue}`
          },
          modUids: [seedMod.uid],
          exactValues: true
        })
      }
    }
    return
  }

  // 9) 浮华（The Adorned）：自动选定百分比核心 roll
  if (specialUniqueKey === 'the_adorned') {
    for (const m of mods) {
      if (m.matched && m.rollValue != null) {
        m.defaultSelected = true
        m.defaultMin = Math.max(1, Math.floor(m.rollValue - 5))
      }
    }
    return
  }

  // 10) 血肉玄炉 / 人格分裂：自动选定非固定属性词缀
  if (specialUniqueKey === 'flesh_crucible' || specialUniqueKey === 'split_personality') {
    for (const m of mods) {
      if (m.matched) {
        m.defaultSelected = true
        m.defaultMin = computeRelaxedMin(m.rollValue, relaxPct, true)
      }
    }
    return
  }

  // 11) 普通暗金：默认不勾选固定词缀（按暗金名查基准价），给所有带数值词缀预填宽松下限供一键勾选；
  //     若带瓦尔附魔/污染固定词条/涂油附魔，保留未选但高亮可勾选。
  if (rarity === 'unique') {
    for (const m of mods) {
      if (m.matched && m.rollValue != null) {
        m.defaultMin = computeRelaxedMin(m.rollValue, relaxPct)
      }
    }
    return
  }

  // 12) 稀有 / 魔法装备与稀有珠宝：
  for (const m of mods) {
    if (!m.matched) continue
    if (m.rollValue != null) {
      m.defaultMin = computeRelaxedMin(m.rollValue, relaxPct)
    }
    // 分裂词缀默认必选（锁底核心价值）
    if (m.domain === 'fractured') {
      m.defaultSelected = true
      continue
    }
    // 失落时光珠宝的升级范围词缀默认必选
    if (m.statId?.includes('stat_3891355829|')) {
      m.defaultSelected = true
      continue
    }
    // 熔炉/鲜血标记默认必选
    if (m.statId?.includes('forgemarked|')) {
      m.defaultSelected = true
      continue
    }
    // 涂油附魔在项链上默认预填，稀有珠宝全词缀按价值自动勾选
    if (tradeCategory === 'jewel' && (m.domain === 'explicit' || m.domain === 'desecrated')) {
      m.defaultSelected = true
      continue
    }
    // 稀有装备高价值关键词缀自动勾选（技能等级、移速、精魂、暴击率）
    if (
      (rarity === 'rare' || rarity === 'magic') &&
      (m.domain === 'explicit' || m.domain === 'desecrated') &&
      /level of all|movement speed|\+?#? to spirit|additional arrow|additional projectile/i.test(m.statTextEn ?? '')
    ) {
      m.defaultSelected = true
    }
  }

  // 稀有最后通牒雕刻：自动勾选献祭奖励词缀
  if (tradeCategory === 'map.ultimatum') {
    for (const m of mods) {
      if (m.matched && m.statId?.includes('stat_3076483222|')) m.defaultSelected = true
    }
  }
}
