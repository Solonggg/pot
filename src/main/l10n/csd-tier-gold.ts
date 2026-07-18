/**
 * 把 Mods 推导出的 T1 stat 数值区间注入 CSD Traditional Chinese 描述规则。
 * 更具体的 T1 条件插在原通配规则之前，使普通物品 tooltip 的 T1 数值行带行首青色圆点记号
 * （正文保持引擎来源色，见 tier-gold.ts wrapGold）。
 * author: wangjie
 */
import type { TierStatRange } from './tier-gold'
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

/**
 * 计算 candidate 对某描述行的条件序列。
 * - mod 提供的 stat → 精确区间 token；
 * - 描述行含 mod 未提供的 stat（多为标志位/联动位，如武器 local 描述的第二 stat）→ null
 *   （放行位：注入时继承 base 规则该位的原条件）。旧实现遇缺失 stat 直接放弃整条，导致
 *   Merciless（武器物理%）、of Splintering（+投射物）等多 stat 描述的装备词缀整体漏标
 *   （2026-07-18 真实数据探针实证）。主 stat 的区间条件仍精确，低阶 roll 不会因放行位误染。
 * - 描述与 mod 完全无交集（全放行）无判定意义 → 返回 null。
 */
function candidateConditions(
  descriptionStats: string[],
  candidate: TierStatRange
): { tokens: (string | null)[]; ranges: ({ min: number; max: number } | null)[] } | null {
  const tokens: (string | null)[] = []
  const ranges: ({ min: number; max: number } | null)[] = []
  const consumed = new Map<string, number>()
  let matchedAny = false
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
    if (index < 0 || !candidate.ranges[index]) {
      tokens.push(null)
      ranges.push(null)
      continue
    }
    matchedAny = true
    consumed.set(stat, occurrence + 1)
    const range = candidate.ranges[index]
    const min = Math.min(range.min, range.max)
    const max = Math.max(range.min, range.max)
    tokens.push(rangeToken(min, max))
    ranges.push({ min, max })
  }
  return matchedAny ? { tokens, ranges } : null
}

/**
 * 注入 T1/T2 记号规则；不匹配或无法安全复用原文模板时保持原文。
 * T1 规则排在 T2 规则之前（首条命中优先）：跨梯度区间重叠时更高阶的判定获胜。
 */
export function injectTierGoldText(
  content: string,
  candidates: readonly TierStatRange[],
  markGold: boolean
): TierGoldInjectResult {
  if (candidates.length === 0) return { text: content, injected: 0 }
  const ordered = [...candidates].sort((a, b) => a.tier - b.tier || a.row - b.row)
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
    for (const candidate of ordered) {
      const condition = candidateConditions(descriptionStats, candidate)
      if (!condition) continue

      // 选 base：非放行位须覆盖 T1 区间；放行位不作约束（注入行继承其原条件）。
      // 必须对**每个**覆盖分支各注入一条：多分支描述（如武器物理% 的
      // local_weapon_no_physical_damage 标志位分支）若只取首条，注入行会继承错误分支的
      // 放行位条件，真实物品永远匹配不上（Merciless/Dictator's 漏标实证，2026-07-18）。
      const bases = originalRules.filter((rule) =>
        !rule.text.includes('<rgb(') && rule.conditions.every((token, i) => {
          const range = condition.ranges[i]
          return range === null || coversRange(token, range.min, range.max)
        })
      )
      for (const base of bases) {
        // 放行位继承 base 原条件，与原规则形状一致。
        const finalTokens = condition.tokens.map((t, i) => t ?? base.conditions[i])
        const key = finalTokens.join(' ')
        if (seen.has(key)) continue
        seen.add(key)

        const alreadyPresent = originalRules.some((rule) =>
          rule.conditions.join(' ') === key && rule.text.includes('<rgb(')
        )
        if (alreadyPresent) continue

        const line = `${base.indent}${key} "${wrapGold(base.text, markGold, candidate.tier)}"${base.suffix}`
        additions.push(withOriginalCr(lines[ruleStart], line))
      }
    }
    if (additions.length === 0) continue

    const countIndent = /^\s*/.exec(withoutCr(lines[countLine]))?.[0] ?? ''
    lines[countLine] = withOriginalCr(lines[countLine], `${countIndent}${originalCount + additions.length}`)
    lines.splice(ruleStart, 0, ...additions)
    injected += additions.length
  }

  return { text: lines.join('\n'), injected }
}
