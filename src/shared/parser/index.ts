/**
 * PoE2 物品文本解析器（implementation-plan §2.6）：
 * 游戏 Ctrl+C 剪贴板文本 → 结构化 ParsedItem
 * 纯函数、零依赖；兼容 Advanced Mod Descriptions（{...} 行）与 roll 范围 n(a-b)
 * author: wangjie
 */

export interface ParsedMod {
  /** 归一化文本（数值替换为 #，与官方 trade stats 文本同构） */
  template: string
  /** 抽取的数值（按出现顺序） */
  values: number[]
  scope: 'implicit' | 'explicit' | 'rune' | 'enchant' | 'fractured' | 'desecrated'
  /** 原始行 */
  raw: string
}

export interface ParsedItem {
  itemClass: string | null
  rarity: 'Normal' | 'Magic' | 'Rare' | 'Unique' | 'Gem' | 'Currency' | string
  name: string | null
  baseType: string | null
  itemLevel: number | null
  /** 属性段原文行（Physical Damage: 36-61 等） */
  properties: string[]
  requires: string | null
  mods: ParsedMod[]
  /** 无法归类的行（unknown，UI 可显示并允许剔除） */
  unknown: string[]
}

const SEP = /^-{4,}$/

/** 预处理：去 advanced mod 描述行与 roll 范围 */
function preprocess(line: string): string {
  return line.replace(/\((?:-?\d+(?:\.\d+)?)-(?:-?\d+(?:\.\d+)?)\)/g, '') // 5(1-5) → 5
}

/** 词缀行 → 模板 + 数值 */
export function normalizeModLine(line: string): { template: string; values: number[] } {
  const values: number[] = []
  const template = line.replace(/-?\d+(?:\.\d+)?/g, (n) => {
    values.push(Number(n))
    return '#'
  })
  return { template, values }
}

const SCOPE_SUFFIX: [RegExp, ParsedMod['scope']][] = [
  [/\s*\(implicit\)$/, 'implicit'],
  [/\s*\(rune\)$/, 'rune'],
  [/\s*\(enchant\)$/, 'enchant'],
  [/\s*\(fractured\)$/, 'fractured'],
  [/\s*\(desecrated\)$/, 'desecrated']
]

/** 主解析：失败返回 null（非物品文本） */
export function parseItemText(text: string): ParsedItem | null {
  const sections: string[][] = [[]]
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd()
    if (SEP.test(line.trim())) sections.push([])
    else if (line.trim()) sections[sections.length - 1].push(line.trim())
  }
  const head = sections[0]
  if (!head?.length) return null

  const item: ParsedItem = {
    itemClass: null,
    rarity: 'Normal',
    name: null,
    baseType: null,
    itemLevel: null,
    properties: [],
    requires: null,
    mods: [],
    unknown: []
  }

  // 头部段：Item Class / Rarity / 名称 / 基底
  const nameLines: string[] = []
  let sawHeader = false
  for (const line of head) {
    const cls = line.match(/^Item Class:\s*(.+)$/)
    const rar = line.match(/^Rarity:\s*(.+)$/)
    if (cls) {
      item.itemClass = cls[1].trim()
      sawHeader = true
    } else if (rar) {
      item.rarity = rar[1].trim()
      sawHeader = true
    } else nameLines.push(line)
  }
  if (!sawHeader) return null // 非游戏物品文本
  if (nameLines.length >= 2) {
    item.name = nameLines[0]
    item.baseType = nameLines[1]
  } else if (nameLines.length === 1) {
    item.baseType = nameLines[0]
    if (item.rarity === 'Normal' || item.rarity === 'Magic') item.name = null
    else item.name = nameLines[0]
  }

  // 其余段分类
  for (const sec of sections.slice(1)) {
    if (sec.length === 0) continue
    const joined = sec.join('\n')
    if (/^Requires:/.test(sec[0])) {
      item.requires = sec[0].replace(/^Requires:\s*/, '').trim()
      continue
    }
    const ilvl = joined.match(/^Item Level:\s*(\d+)/m)
    if (ilvl && sec.length === 1) {
      item.itemLevel = Number(ilvl[1])
      continue
    }
    // 属性段：含 "Xxx: 值" 行（武器/护甲数值）
    if (sec.every((l) => /^[A-Za-z][\w\s']*:.+$/.test(l) || /^\w[\w\s]*$/.test(l))) {
      const known = sec.filter((l) => /(Damage|Chance|per Second|Armour|Evasion|Energy Shield|Block|Quality|Spirit|Reload)/i.test(l))
      if (known.length > 0) {
        item.properties.push(...sec.map(preprocess))
        continue
      }
    }
    // 词缀段；Advanced Mod 模式下 {} 描述行携带 scope（如 { Implicit Modifier … }）
    let isModSection = false
    let advScope: ParsedMod['scope'] | null = null
    for (const lineRaw of sec) {
      if (/^\{.*\}$/.test(lineRaw)) {
        isModSection = true
        if (/^\{\s*Implicit Modifier/.test(lineRaw)) advScope = 'implicit'
        else if (/^\{\s*Rune/.test(lineRaw)) advScope = 'rune'
        else if (/^\{\s*Enchant/.test(lineRaw)) advScope = 'enchant'
        else if (/Desecrated/i.test(lineRaw)) advScope = 'desecrated'
        else advScope = 'explicit'
        continue
      }
      const line = preprocess(lineRaw)
      let scope: ParsedMod['scope'] = advScope ?? 'explicit'
      let body = line
      for (const [re, s] of SCOPE_SUFFIX) {
        if (re.test(body)) {
          scope = s
          body = body.replace(re, '')
          break
        }
      }
      // 含数值或已知词缀动词的行视为词缀
      if (/\d/.test(body) || /(increased|reduced|Adds|Gain|Grants|Recover|chance|Minions|Resistance|Leech|additional)/i.test(body)) {
        const { template, values } = normalizeModLine(body)
        item.mods.push({ template, values, scope, raw: lineRaw })
        isModSection = true
      } else if (isModSection || sec.length > 1) {
        item.unknown.push(lineRaw)
      } else {
        item.unknown.push(lineRaw)
      }
    }
  }

  if (!item.baseType && item.mods.length === 0) return null
  return item
}
