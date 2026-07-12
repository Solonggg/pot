/**
 * 把 Mods 推导出的 T1 stat 数值区间注入 CSD Traditional Chinese 描述规则。
 * 更具体的 T1 条件插在原通配规则之前，使普通物品 tooltip 的数值属性行显示金色。
 * author: wangjie
 */
import type { T1StatRange } from './tier-gold'
import { wrapGold } from './tier-gold'

export interface TierGoldInjectResult {
  text: string
  injected: number
}

interface RuleLine {
  conditions: string[]
  text: string
  suffix: string
  indent: string
}

function withoutCr(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line
}

function withOriginalCr(line: string, value: string): string {
  return value + (line.endsWith('\r') ? '\r' : '')
}

function parseDescriptionStats(line: string): string[] | null {
  const tokens = withoutCr(line).trim().split(/\s+/)
  const count = Number(tokens[0])
  if (!Number.isInteger(count) || count <= 0 || tokens.length < count + 1) return null
  return tokens.slice(1, count + 1)
}

function parseRule(line: string, statCount: number): RuleLine | null {
  const raw = withoutCr(line)
  const quote = raw.indexOf('"')
  if (quote < 0) return null
  const end = raw.indexOf('"', quote + 1)
  if (end < 0) return null
  const prefix = raw.slice(0, quote)
  const tokens = prefix.trim().split(/\s+/)
  if (tokens.length < statCount) return null
  return {
    conditions: tokens.slice(0, statCount),
    text: raw.slice(quote + 1, end),
    suffix: raw.slice(end + 1),
    indent: /^\s*/.exec(raw)?.[0] ?? ''
  }
}

function conditionMatches(token: string, value: number): boolean {
  if (token === '#') return true
  const pipe = token.indexOf('|')
  if (pipe < 0) return Number(token) === value
  const loRaw = token.slice(0, pipe)
  const hiRaw = token.slice(pipe + 1)
  const lo = loRaw === '#' ? Number.NEGATIVE_INFINITY : Number(loRaw)
  const hi = hiRaw === '#' ? Number.POSITIVE_INFINITY : Number(hiRaw)
  return Number.isFinite(value) && value >= lo && value <= hi
}

function coversRange(token: string, min: number, max: number): boolean {
  return conditionMatches(token, min) && conditionMatches(token, max)
}

function rangeToken(min: number, max: number): string {
  const lo = Math.min(min, max)
  const hi = Math.max(min, max)
  return lo === hi ? String(lo) : `${lo}|${hi}`
}

function candidateConditions(
  descriptionStats: string[],
  candidate: T1StatRange
): { tokens: string[]; ranges: { min: number; max: number }[] } | null {
  const tokens: string[] = []
  const ranges: { min: number; max: number }[] = []
  const consumed = new Map<string, number>()
  for (const stat of descriptionStats) {
    const occurrence = consumed.get(stat) ?? 0
    let index = -1
    for (let i = 0, seen = 0; i < candidate.statIds.length; i++) {
      if (candidate.statIds[i] !== stat) continue
      if (seen === occurrence) {
        index = i
        break
      }
      seen++
    }
    if (index < 0 || !candidate.ranges[index]) return null
    consumed.set(stat, occurrence + 1)
    const range = candidate.ranges[index]
    const min = Math.min(range.min, range.max)
    const max = Math.max(range.min, range.max)
    tokens.push(rangeToken(min, max))
    ranges.push({ min, max })
  }
  return { tokens, ranges }
}

/** 注入金色规则；不匹配或无法安全复用原文模板时保持原文。 */
export function injectTierGoldText(
  content: string,
  candidates: readonly T1StatRange[],
  markGold: boolean
): TierGoldInjectResult {
  if (candidates.length === 0) return { text: content, injected: 0 }
  const lines = content.split('\n')
  const descriptions: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (/^description\b/.test(withoutCr(lines[i]))) descriptions.push(i)
  }

  let injected = 0
  for (let d = descriptions.length - 1; d >= 0; d--) {
    const start = descriptions[d]
    const end = d + 1 < descriptions.length ? descriptions[d + 1] : lines.length
    if (start + 1 >= end) continue
    const descriptionStats = parseDescriptionStats(lines[start + 1])
    if (!descriptionStats) continue

    let langLine = -1
    for (let i = start + 2; i < end; i++) {
      if (/^\s*lang\s+"Traditional Chinese"/.test(withoutCr(lines[i]))) {
        langLine = i
        break
      }
    }
    if (langLine < 0) continue

    let countLine = langLine + 1
    while (countLine < end && withoutCr(lines[countLine]).trim() === '') countLine++
    if (countLine >= end) continue
    const originalCount = Number(withoutCr(lines[countLine]).trim())
    if (!Number.isInteger(originalCount) || originalCount < 1) continue
    const ruleStart = countLine + 1
    const ruleEnd = ruleStart + originalCount
    if (ruleEnd > end) continue

    const originalRules = lines.slice(ruleStart, ruleEnd)
      .map((line) => parseRule(line, descriptionStats.length))
      .filter((rule): rule is RuleLine => rule !== null)
    if (originalRules.length !== originalCount) continue

    const additions: string[] = []
    const seen = new Set<string>()
    for (const candidate of candidates) {
      const condition = candidateConditions(descriptionStats, candidate)
      if (!condition) continue
      const key = condition.tokens.join(' ')
      if (seen.has(key)) continue
      seen.add(key)

      const alreadyPresent = originalRules.some((rule) =>
        rule.conditions.join(' ') === key && rule.text.includes('<rgb(')
      )
      if (alreadyPresent) continue

      const base = originalRules.find((rule) =>
        !rule.text.includes('<rgb(') && rule.conditions.every((token, i) =>
          coversRange(token, condition.ranges[i].min, condition.ranges[i].max)
        )
      )
      if (!base) continue
      const line = `${base.indent}${key} "${wrapGold(base.text, markGold)}"${base.suffix}`
      additions.push(withOriginalCr(lines[ruleStart], line))
    }
    if (additions.length === 0) continue

    const countIndent = /^\s*/.exec(withoutCr(lines[countLine]))?.[0] ?? ''
    lines[countLine] = withOriginalCr(lines[countLine], `${countIndent}${originalCount + additions.length}`)
    lines.splice(ruleStart, 0, ...additions)
    injected += additions.length
  }

  return { text: lines.join('\n'), injected }
}
