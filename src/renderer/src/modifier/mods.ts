/**
 * 搜索结果词条翻译 + T 阶：
 * fetch 返回的 item.extended.hashes[scope] 与词条行同序，给出每行的官方 stat id 与 mod 序号；
 * 由 stat id 查词库模板（en 模板生成捕获正则，从英文行提取数值回填 cn/tw 模板），
 * mod 序号取 extended.mods[scope][i].tier（如 P6/S4）。任何不匹配都回退英文原文，不产出错位翻译。
 * author: wangjie
 */
import type { DisplayLang, StatRow } from './match'

export interface ModLineDisplay {
  text: string
  /** 官方 tier 串（P6=前缀6阶 / S4=后缀4阶），无数据为 null */
  tier: string | null
  /** 官方 stat id（hashes[i][0]），无 hash 为 null——校准快捷入口据此定位词条 */
  statId: string | null
  /** 因词库缺翻译/校准回退英文：lang≠en 且有 hash 但 translateLine 返回 null 时 true */
  fallback: boolean
}

interface RawExtended {
  mods?: Record<string, { tier?: string }[] | undefined>
  hashes?: Record<string, [string, number[] | null][] | undefined>
}

/** PoE2 词条对象：tier 内嵌在每行 mods[0]（旧版/PoE1 走 extended.mods） */
interface RawModEntry {
  mods?: { tier?: string }[]
}

/** stat id → 行变体（同 id 多显示模板） */
const statIndexCache = new WeakMap<StatRow[], Map<string, StatRow[]>>()
function statIndex(stats: StatRow[]): Map<string, StatRow[]> {
  let idx = statIndexCache.get(stats)
  if (idx) return idx
  idx = new Map()
  for (const r of stats) {
    const list = idx.get(r[0])
    if (list) list.push(r)
    else idx.set(r[0], [r])
  }
  statIndexCache.set(stats, idx)
  return idx
}

/** en 模板 → 数值捕获正则（缓存） */
const templateRegexCache = new Map<string, RegExp>()
function templateRegex(templateEn: string): RegExp {
  let re = templateRegexCache.get(templateEn)
  if (!re) {
    const escaped = templateEn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    re = new RegExp(`^${escaped.replace(/#/g, '([+-]?[\\d.]+)')}$`)
    templateRegexCache.set(templateEn, re)
  }
  return re
}

/** 官方本地词缀模板带 " (Local)"（cn/tw 为 " (部分)"）标记，物品行文本不带，匹配与输出都去掉 */
const stripLocal = (s: string): string => s.replace(/\s*[(（](?:Local|部分)[)）]$/, '')

function translateLine(line: string, rows: StatRow[] | undefined, lang: DisplayLang): string | null {
  if (!rows) return null
  for (const r of rows) {
    let target = lang === 'tw' ? (r[3] ?? null) : (r[4] ?? r[3] ?? null) // cn 缺失回退 tw
    if (!target) continue
    target = stripLocal(target)
    const m = templateRegex(stripLocal(r[2])).exec(line)
    if (!m) continue
    // 捕获数值数必须与目标模板占位数一致，否则跳过该变体
    const slots = (target.match(/#/g) ?? []).length
    if (slots !== m.length - 1) continue
    let i = 0
    return target.replace(/#/g, () => m[++i])
  }
  return null
}

export function buildModDisplays(
  lines: string[],
  scope: 'implicit' | 'explicit' | 'rune' | 'enchant',
  raw: Record<string, unknown>,
  stats: StatRow[],
  lang: DisplayLang
): ModLineDisplay[] {
  const ext = (raw?.['extended'] ?? {}) as RawExtended
  const hashes = ext.hashes?.[scope] ?? []
  const mods = ext.mods?.[scope] ?? []
  // PoE2：tier 内嵌在 item.<scope>Mods[i].mods[0]（与 lines 同序）；旧结构回退 extended.mods
  const rawEntries = (raw?.[`${scope}Mods`] ?? []) as RawModEntry[]
  const idx = statIndex(stats)
  return lines.map((line, i) => {
    const hash = hashes[i]
    const inlineTier = rawEntries[i]?.mods?.[0]?.tier ?? null
    const extTier = hash?.[1]?.length ? (mods[hash[1][0]]?.tier ?? null) : null
    const tier = inlineTier ?? extTier
    const statId = hash?.[0] ?? null
    // 英文界面或无 hash：不翻译、无回退语义（fallback 恒 false）
    if (lang === 'en' || !hash) return { text: line, tier, statId, fallback: false }
    const translated = translateLine(line, idx.get(hash[0]), lang)
    // translated 为 null 表示该行未命中翻译，显示回退英文原文 → 标记 fallback 供校准入口
    return { text: translated ?? line, tier, statId, fallback: translated === null }
  })
}
