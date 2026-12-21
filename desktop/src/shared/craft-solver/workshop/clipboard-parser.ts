/**
 * PoE2 游戏内剪贴板物品文本解析器（零读内存、纯函数，支持英文 / 繁中 / 简中客户端）。
 *
 * 解析 `Ctrl+C` 复制的完整装备文本：
 *   - 物品类目（Item Class / 物品種類 / 物品类别）映射到做装基底 code；
 *   - 稀有度（Normal/Magic/Rare/Unique）、物品名称、底材名、物品等级（Item Level）、已污染标记；
 *   - 区分 (implicit)/(enchant)/(rune)/(fractured)/(desecrated)/(crafted) 显式词缀；
 *   - 结合给定基底词缀池精确反推每条词缀的 statId、family、gen 与精确 T 阶（按实滚数值落入对应 T 阶区间）。
 *
 * author: wangjie
 */
import type { CraftAffixInstance, CraftItemState } from '../types'
import type { Gen } from '../index'

export interface ParserModEntry {
  statId: string
  family: string
  gen: Gen
  tier: number
  ilvl: number
  textEn: string
  textCn?: string | null
  textTw?: string | null
  desecrated?: boolean
}

export interface ParsedAffixLine {
  raw: string
  matched: boolean
  statId: string | null
  family: string | null
  gen: Gen | null
  tier: number | null
  ilvl: number | null
  fractured: boolean
  desecrated: boolean
  crafted: boolean
  values: number[]
}

export interface ParsedClipboardItem {
  ok: boolean
  error?: string
  itemClassRaw: string
  baseCode: string | null
  rarity: 'normal' | 'magic' | 'rare' | 'unique'
  name: string
  baseType: string
  itemLevel: number
  corrupted: boolean
  affixes: ParsedAffixLine[]
  itemState: CraftItemState | null
}

/** 官方客户端 Item Class（EN / TW / CN）→ game.db item_class.code 规范映射 */
const ITEM_CLASS_TO_BASE: Record<string, string> = {
  bows: 'Bow',
  '弓': 'Bow',
  quivers: 'Quiver',
  '箭袋': 'Quiver',
  crossbows: 'Crossbow',
  '十字弓': 'Crossbow',
  '战弩': 'Crossbow',
  wands: 'Wand',
  '法杖': 'Wand',
  staves: 'Staff',
  '長杖': 'Staff',
  '长杖': 'Staff',
  quarterstaves: 'Warstaff',
  '細杖': 'Warstaff',
  '细杖': 'Warstaff',
  sceptres: 'Sceptre',
  '權杖': 'Sceptre',
  '权杖': 'Sceptre',
  foci: 'Focus',
  '法器': 'Focus',
  shields: 'Shield',
  '盾': 'Shield',
  bucklers: 'Buckler',
  '輕盾': 'Buckler',
  '轻盾': 'Buckler',
  'one hand swords': 'One Hand Sword',
  '單手劍': 'One Hand Sword',
  '单手剑': 'One Hand Sword',
  'two hand swords': 'Two Hand Sword',
  '雙手劍': 'Two Hand Sword',
  '双手剑': 'Two Hand Sword',
  'one hand axes': 'One Hand Axe',
  '單手斧': 'One Hand Axe',
  '单手斧': 'One Hand Axe',
  'two hand axes': 'Two Hand Axe',
  '雙手斧': 'Two Hand Axe',
  '双手斧': 'Two Hand Axe',
  'one hand maces': 'One Hand Mace',
  '單手錘': 'One Hand Mace',
  '单手锤': 'One Hand Mace',
  'two hand maces': 'Two Hand Mace',
  '雙手錘': 'Two Hand Mace',
  '双手锤': 'Two Hand Mace',
  daggers: 'Dagger',
  '匕首': 'Dagger',
  claws: 'Claw',
  '爪': 'Claw',
  spears: 'Spear',
  '長矛': 'Spear',
  '长矛': 'Spear',
  flails: 'Flail',
  '連枷': 'Flail',
  '连枷': 'Flail',
  helmets: 'Helmet',
  '頭部': 'Helmet',
  '头盔': 'Helmet',
  '头部': 'Helmet',
  'body armours': 'Body Armour',
  '胸甲': 'Body Armour',
  gloves: 'Gloves',
  '手套': 'Gloves',
  boots: 'Boots',
  '鞋子': 'Boots',
  amulets: 'Amulet',
  '項鍊': 'Amulet',
  '项链': 'Amulet',
  rings: 'Ring',
  '戒指': 'Ring',
  belts: 'Belt',
  '腰帶': 'Belt',
  '腰带': 'Belt',
  jewels: 'Ruby',
  '珠寶': 'Ruby',
  '珠宝': 'Ruby'
}

const RARITY_MAP: Record<string, 'normal' | 'magic' | 'rare' | 'unique'> = {
  normal: 'normal',
  '普通': 'normal',
  magic: 'magic',
  '魔法': 'magic',
  rare: 'rare',
  '稀有': 'rare',
  unique: 'unique',
  '傳奇': 'unique',
  '传奇': 'unique'
}

/** 将带数值或范围的词缀文本归一化为骨架模板（便于 EN/TW/CN 精准比对）。 */
export function normalizeModSkeleton(text: string): string {
  return text
    .replace(/\((?:[+-]?\d+(?:\.\d+)?)\s*[—–-]\s*(?:[+-]?\d+(?:\.\d+)?)\)/g, '#')
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** 从词缀行提取全部数字（用于判定实滚数值落入哪一个 T 阶区间）。 */
export function extractNumbers(text: string): number[] {
  const matches = text.match(/\d+(?:\.\d+)?/g)
  return matches ? matches.map(Number).filter((n) => Number.isFinite(n)) : []
}

/** 从模板提取每个数值槽位的 [min, max] 区间，支持 `(155—169)`、`155-169` 或固定值 `+4`。 */
function extractRanges(template: string): Array<[number, number]> {
  const out: Array<[number, number]> = []
  const re = /\((\d+(?:\.\d+)?)\s*[—–-]\s*(\d+(?:\.\d+)?)\)|(\d+(?:\.\d+)?)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(template)) !== null) {
    if (m[1] !== undefined && m[2] !== undefined) {
      out.push([Number(m[1]), Number(m[2])])
    } else if (m[3] !== undefined) {
      const v = Number(m[3])
      out.push([v, v])
    }
  }
  return out
}

function stripModTags(line: string): {
  clean: string
  implicit: boolean
  enchant: boolean
  rune: boolean
  fractured: boolean
  desecrated: boolean
  crafted: boolean
} {
  let clean = line.trim()
  const lower = clean.toLowerCase()
  const implicit = /\(implicit\)|\(固定\)|\(基底\)/i.test(lower)
  const enchant = /\(enchant\)|\(附魔\)/i.test(lower)
  const rune = /\(rune\)|\(符文\)/i.test(lower)
  const fractured = /\(fractured\)|\(分裂\)|\(破裂\)/i.test(lower)
  const desecrated = /\(desecrated\)|\(褻瀆\)|\(亵渎\)/i.test(lower)
  const crafted = /\(crafted\)|\(工藝\)|\(工艺\)/i.test(lower)
  clean = clean
    .replace(/\s*\((?:implicit|enchant|rune|fractured|desecrated|crafted|固定|基底|附魔|符文|分裂|破裂|褻瀆|亵渎|工藝|工艺)\)\s*/gi, '')
    .trim()
  return { clean, implicit, enchant, rune, fractured, desecrated, crafted }
}

const META_LINE_PREFIXES = [
  /^item class:/i,
  /^rarity:/i,
  /^item level:/i,
  /^quality:/i,
  /^physical damage:/i,
  /^elemental damage:/i,
  /^chaos damage:/i,
  /^critical hit chance:/i,
  /^attacks per second:/i,
  /^reload time:/i,
  /^armour:/i,
  /^evasion rating:/i,
  /^energy shield:/i,
  /^block chance:/i,
  /^spirit:/i,
  /^sockets:/i,
  /^requirements:/i,
  /^level:/i,
  /^str:/i,
  /^dex:/i,
  /^int:/i,
  /^requires /i,
  /^unidentified$/i,
  /^corrupted$/i,
  /^mirrored$/i,
  /^note:/i,
  /^物品種類[:：]/,
  /^物品类别[:：]/,
  /^稀有度[:：]/,
  /^物品等級[:：]/,
  /^物品等级[:：]/,
  /^品質[:：]/,
  /^品质[:：]/,
  /^物理傷害[:：]/,
  /^物理伤害[:：]/,
  /^元素傷害[:：]/,
  /^元素伤害[:：]/,
  /^暴擊率[:：]/,
  /^暴击率[:：]/,
  /^每秒攻擊次數[:：]/,
  /^每秒攻击次数[:：]/,
  /^護甲[:：]/,
  /^护甲[:：]/,
  /^閃避值[:：]/,
  /^闪避值[:：]/,
  /^能量護盾[:：]/,
  /^能量护盾[:：]/,
  /^格擋機率[:：]/,
  /^格挡几率[:：]/,
  /^精魂[:：]/,
  /^插槽[:：]/,
  /^需求[:：]/,
  /^等級[:：]/,
  /^等级[:：]/,
  /^力量[:：]/,
  /^敏捷[:：]/,
  /^智慧[:：]/,
  /^未鑑定$/,
  /^未鉴定$/,
  /^已汙染$/,
  /^已污染$/,
  /^已複製$/,
  /^已复制$/
]

function isMetaLine(line: string): boolean {
  const s = line.trim()
  if (!s) return true
  if (s.startsWith('{') && s.endsWith('}')) return true // Advanced Mod Descriptions 括号头
  return META_LINE_PREFIXES.some((re) => re.test(s))
}

function matchPoolEntry(
  cleanLine: string,
  values: number[],
  pool: readonly ParserModEntry[],
  preferDesecrated: boolean
): ParserModEntry | null {
  const skel = normalizeModSkeleton(cleanLine)
  if (!skel) return null

  const candidates = pool.filter((m) => {
    const texts = [m.textEn, m.textCn, m.textTw].filter((t): t is string => !!t)
    return texts.some((t) => {
      // 支持单行或多行复合词缀的首行/全文匹配
      const full = normalizeModSkeleton(t)
      if (full === skel) return true
      const lines = t.split('\n').map(normalizeModSkeleton)
      return lines.includes(skel)
    })
  })
  if (!candidates.length) return null

  // 优先匹配来源（亵渎 vs 常规）
  const bySource = candidates.filter((c) => !!c.desecrated === preferDesecrated)
  const poolSet = bySource.length ? bySource : candidates

  // 按实滚数值落入对应 T 阶区间精确判定 tier；多命中时取最高 T 阶（tier 数字最小）
  if (values.length > 0) {
    const exactTier = poolSet.filter((c) => {
      const ranges = extractRanges(c.textEn)
      if (!ranges.length) return false
      const compareLen = Math.min(values.length, ranges.length)
      for (let i = 0; i < compareLen; i++) {
        const [lo, hi] = ranges[i]
        if (values[i] < lo || values[i] > hi) return false
      }
      return true
    })
    if (exactTier.length) {
      return [...exactTier].sort((a, b) => a.tier - b.tier)[0]
    }
    // 区间外（如催化/品质加成）：选最接近的区间
    let best = poolSet[0]
    let bestDist = Infinity
    for (const c of poolSet) {
      const ranges = extractRanges(c.textEn)
      if (!ranges.length) continue
      let dist = 0
      const len = Math.min(values.length, ranges.length)
      for (let i = 0; i < len; i++) {
        const [lo, hi] = ranges[i]
        if (values[i] < lo) dist += lo - values[i]
        else if (values[i] > hi) dist += values[i] - hi
      }
      if (dist < bestDist || (dist === bestDist && c.tier < best.tier)) {
        bestDist = dist
        best = c
      }
    }
    return best
  }

  return [...poolSet].sort((a, b) => a.tier - b.tier)[0]
}

/**
 * 解析 PoE2 剪贴板完整物品文本。
 * @param rawText 剪贴板文本
 * @param getPool 根据识别出的 baseCode 返回该基底的全部词缀池（常规 + 亵渎），供精确匹配 T 阶
 */
export function parsePoE2ClipboardItem(
  rawText: string,
  getPool?: (baseCode: string) => readonly ParserModEntry[]
): ParsedClipboardItem {
  const text = (rawText ?? '').replace(/\r\n/g, '\n').trim()
  if (!text || (!text.includes('--------') && !/Rarity:|稀有度[:：]/i.test(text))) {
    return {
      ok: false,
      error: '剪贴板内容不是 PoE2 物品文本',
      itemClassRaw: '',
      baseCode: null,
      rarity: 'normal',
      name: '',
      baseType: '',
      itemLevel: 82,
      corrupted: false,
      affixes: [],
      itemState: null
    }
  }

  const sections = text
    .split(/\n-{4,}\n/)
    .map((sec) => sec.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((sec) => sec.length > 0)

  let itemClassRaw = ''
  let rarity: 'normal' | 'magic' | 'rare' | 'unique' = 'normal'
  let name = ''
  let baseType = ''
  let itemLevel = 82
  let corrupted = false

  // 第 0 段：Item Class / Rarity / Name / BaseType
  const head = sections[0] ?? []
  const nameLines: string[] = []
  for (const line of head) {
    const clsM = line.match(/^(?:Item Class|物品種類|物品类别)[:：]\s*(.+)$/i)
    if (clsM) {
      itemClassRaw = clsM[1].trim()
      continue
    }
    const rarM = line.match(/^(?:Rarity|稀有度)[:：]\s*(.+)$/i)
    if (rarM) {
      rarity = RARITY_MAP[rarM[1].trim().toLowerCase()] ?? RARITY_MAP[rarM[1].trim()] ?? 'normal'
      continue
    }
    nameLines.push(line)
  }
  if (nameLines.length >= 2) {
    name = nameLines[0]
    baseType = nameLines[1]
  } else if (nameLines.length === 1) {
    name = nameLines[0]
    baseType = nameLines[0]
  }

  // 扫描剩余段落拿 Item Level、Corrupted 及显式词缀段
  const explicitLines: string[] = []
  for (let si = 1; si < sections.length; si++) {
    const sec = sections[si]
    let hasMeta = false
    for (const line of sec) {
      const ilvlM = line.match(/^(?:Item Level|物品等級|物品等级)[:：]\s*(\d+)/i)
      if (ilvlM) {
        itemLevel = Number(ilvlM[1])
        hasMeta = true
        continue
      }
      if (/^(?:Corrupted|已汙染|已污染)$/i.test(line)) {
        corrupted = true
        hasMeta = true
        continue
      }
      if (isMetaLine(line)) {
        hasMeta = true
      }
    }
    // 非元数据且非纯暗金风味文字段：收集显式词缀行（跳过 implicit/enchant/rune）
    if (!hasMeta) {
      const hasAnyExplicit = sec.some((l) => {
        const st = stripModTags(l)
        return !st.implicit && !st.enchant && !st.rune && !isMetaLine(l)
      })
      if (hasAnyExplicit) {
        for (const l of sec) {
          const st = stripModTags(l)
          if (st.implicit || st.enchant || st.rune || isMetaLine(l)) continue
          explicitLines.push(l)
        }
      }
    }
  }

  const baseCode = ITEM_CLASS_TO_BASE[itemClassRaw.toLowerCase()] ?? ITEM_CLASS_TO_BASE[itemClassRaw] ?? null
  const pool = baseCode && getPool ? getPool(baseCode) : []

  // 支持双行复合词缀合并匹配（如物理%+命中相邻两行）
  const affixes: ParsedAffixLine[] = []
  for (let i = 0; i < explicitLines.length; i++) {
    const curRaw = explicitLines[i]
    const curTag = stripModTags(curRaw)

    // 先尝试与下一行组成复合词缀
    if (i + 1 < explicitLines.length && pool.length) {
      const nextTag = stripModTags(explicitLines[i + 1])
      if (nextTag.fractured === curTag.fractured && nextTag.desecrated === curTag.desecrated) {
        const combined = `${curTag.clean}\n${nextTag.clean}`
        const vals = extractNumbers(combined)
        const hitCombo = matchPoolEntry(combined, vals, pool, curTag.desecrated)
        if (hitCombo && hitCombo.textEn.includes('\n')) {
          affixes.push({
            raw: `${curRaw} / ${explicitLines[i + 1]}`,
            matched: true,
            statId: hitCombo.statId,
            family: hitCombo.family,
            gen: hitCombo.gen,
            tier: hitCombo.tier,
            ilvl: hitCombo.ilvl,
            fractured: curTag.fractured,
            desecrated: curTag.desecrated || !!hitCombo.desecrated,
            crafted: curTag.crafted,
            values: vals
          })
          i++
          continue
        }
      }
    }

    const vals = extractNumbers(curTag.clean)
    const hit = pool.length ? matchPoolEntry(curTag.clean, vals, pool, curTag.desecrated) : null
    affixes.push({
      raw: curRaw,
      matched: !!hit,
      statId: hit?.statId ?? null,
      family: hit?.family ?? null,
      gen: hit?.gen ?? null,
      tier: hit?.tier ?? null,
      ilvl: hit?.ilvl ?? null,
      fractured: curTag.fractured,
      desecrated: curTag.desecrated || !!hit?.desecrated,
      crafted: curTag.crafted,
      values: vals
    })
  }

  let itemState: CraftItemState | null = null
  if (baseCode && rarity !== 'unique') {
    const prefix: CraftAffixInstance[] = []
    const suffix: CraftAffixInstance[] = []
    for (let idx = 0; idx < affixes.length; idx++) {
      const a = affixes[idx]
      if (!a.matched || !a.statId || !a.family || !a.gen) continue
      const inst: CraftAffixInstance = {
        instanceId: `clip-${idx}`,
        statId: a.statId,
        family: a.family,
        gen: a.gen,
        tier: a.tier ?? 5,
        ilvl: a.ilvl ?? itemLevel,
        weight: 1000,
        fractured: a.fractured,
        crafted: a.crafted,
        corrupted: false,
        source: a.desecrated ? 'desecrated' : 'normal',
        label: a.raw
      }
      if (a.gen === 'prefix') prefix.push(inst)
      else suffix.push(inst)
    }
    itemState = {
      baseCode,
      itemLevel,
      rarity,
      corrupted,
      prefix,
      suffix,
      sockets: [],
      craftedUsed: affixes.some((a) => a.crafted),
      desecratedUsed: affixes.some((a) => a.desecrated)
    }
  }

  return {
    ok: true,
    itemClassRaw,
    baseCode,
    rarity,
    name,
    baseType,
    itemLevel,
    corrupted,
    affixes,
    itemState
  }
}
