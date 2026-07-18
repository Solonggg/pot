/**
 * 把 Mods 推导出的阶序数值区间注入 CSD Traditional Chinese 描述规则。
 * 更具体的阶级条件插在原通配规则之前，使普通物品 tooltip 的 T1/T2 数值行带行首青色记号
 * （正文保持引擎来源色，见 tier-mark.ts wrapGold）。
 *
 * 精确性三原则（2026-07-18 用户游戏内截图实证驱动）：
 *   1. 全局排他裁剪：候选区间要减去所有「不同阶」行在相同 stat 维度上的重叠矩形——
 *      被裁剪掉的数值区域宁可不标也不误标（修复单手 T1 区间盖住双手 T3 roll、
 *      同梯度相邻阶区间重叠等误标）。多 stat 描述按各维分别裁剪（矩形分解），
 *      正是「附加#至#」两个数值分别判断的严谨语义。
 *   2. 单行标记：每个词缀只在含其首 stat 的描述行注入（复合词缀三行只标一行）。
 *   3. 路由先消歧：物品类别、护甲子型与 SpawnWeight 在进入 CSD 前已由 BaseItemTypes 路由确定；
 *      首饰普通 tooltip 展开品质后的可能范围，最终数值仍有歧义时同样宁可不标。
 * author: wangjie
 */
import type { TierStatRange } from './tier-mark'
import { wrapGold } from './tier-mark'

export interface TierGoldInjectResult {
  text: string
  injected: number
}

/**
 * 生成只包含被改写 description 的覆盖 CSD。游戏原生 advanced CSD 也是
 * `include 基础 CSD + 重复 description 覆盖`，分类路由沿用同一机制，避免复制整份大文件。
 */
export function buildTierGoldOverrideText(
  content: string,
  candidates: readonly TierStatRange[],
  markGold: boolean,
  enabledTiers: ReadonlySet<number>,
  includePath = 'Data/StatDescriptions/stat_descriptions.csd'
): TierGoldInjectResult {
  const injected = injectTierGoldText(content, candidates, markGold, enabledTiers)
  const blocks = (text: string): string[] => {
    const lines = text.split('\n')
    const starts: number[] = []
    for (let i = 0; i < lines.length; i++) {
      if (/^description\b/.test(withoutCr(lines[i]))) starts.push(i)
    }
    return starts.map((start, index) => lines
      .slice(start, index + 1 < starts.length ? starts[index + 1] : lines.length)
      .join('\n'))
  }
  const originalBlocks = blocks(content)
  const injectedBlocks = blocks(injected.text)
  if (originalBlocks.length !== injectedBlocks.length) {
    throw new Error('T1/T2 CSD 覆盖块数量异常')
  }
  const changed = injectedBlocks.filter((block, index) => block !== originalBlocks[index])
  const newline = content.includes('\r\n') ? '\r\n' : '\n'
  const normalized = changed.map((block) => block.replace(/\r?\n/g, newline).replace(/\s+$/, ''))
  return {
    text: [`include "${includePath}"`, '', ...normalized].join(newline) + newline,
    injected: injected.injected
  }
}

interface RuleLine {
  conditions: string[]
  /** conditions 与引号文本之间的限制/格式 token（如 table_only、gem_quality），必须原样保留。 */
  prefixTail: string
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
    prefixTail: tokens.slice(statCount).join(' '),
    text: raw.slice(quote + 1, end),
    suffix: raw.slice(end + 1),
    indent: /^\s*/.exec(raw)?.[0] ?? ''
  }
}

interface NumericRange { min: number; max: number }

function intersectRange(a: NumericRange, b: NumericRange): NumericRange | null {
  const min = Math.max(a.min, b.min)
  const max = Math.min(a.max, b.max)
  return min <= max ? { min, max } : null
}

/** 从整数闭区间矩形 source 中精确减去 cut，最多产生 2N 个不重叠矩形。 */
function subtractRectangle(source: NumericRange[], cut: NumericRange[]): NumericRange[][] {
  const intersection = source.map((range, i) => intersectRange(range, cut[i]))
  if (intersection.some((range) => range === null)) return [source]
  const hit = intersection as NumericRange[]
  const pieces: NumericRange[][] = []
  const core = source.map((range) => ({ ...range }))
  for (let dim = 0; dim < core.length; dim++) {
    if (core[dim].min < hit[dim].min) {
      const piece = core.map((range) => ({ ...range }))
      piece[dim].max = hit[dim].min - 1
      pieces.push(piece)
      core[dim].min = hit[dim].min
    }
    if (core[dim].max > hit[dim].max) {
      const piece = core.map((range) => ({ ...range }))
      piece[dim].min = hit[dim].max + 1
      pieces.push(piece)
      core[dim].max = hit[dim].max
    }
  }
  return pieces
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
  markGold: boolean,
  enabledTiers: ReadonlySet<number> = new Set([1, 2])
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
      if (candidate.tier > 2 || !enabledTiers.has(candidate.tier)) continue
      // 复合词缀只在其首 stat 所在的描述行打一次点；其余行仍保持原文。
      if (!descriptionStats.includes(candidate.statIds[0])) continue
      const condition = candidateConditions(descriptionStats, candidate)
      if (!condition) continue

      const finiteDims = condition.ranges
        .map((range, index) => ({ range, index }))
        .filter((entry): entry is { range: NumericRange; index: number } => entry.range !== null)
      if (finiteDims.length === 0) continue
      let pieces: NumericRange[][] = [finiteDims.map((entry) => entry.range)]

      // 同一路由中不同阶若能产生相同最终数值，CSD 无法识别来源；精确减去重叠矩形，宁缺勿错。
      for (const conflict of ordered) {
        if (conflict.row === candidate.row || conflict.tier === candidate.tier) continue
        const other = candidateConditions(descriptionStats, conflict)
        if (!other) continue
        const cut: NumericRange[] = []
        let comparable = true
        for (const dim of finiteDims) {
          const range = other.ranges[dim.index]
          if (!range) {
            comparable = false
            break
          }
          cut.push(range)
        }
        if (!comparable) continue
        pieces = pieces.flatMap((piece) => subtractRectangle(piece, cut))
        if (pieces.length === 0) break
      }
      if (pieces.length === 0) continue

      // 选 base：非放行位须覆盖候选区间；放行位不作约束（注入行继承其原条件）。
      // 必须对**每个**覆盖分支各注入一条：多分支描述（如武器物理% 的
      // local_weapon_no_physical_damage 标志位分支）若只取首条，注入行会继承错误分支的
      // 放行位条件，真实物品永远匹配不上（Merciless/Dictator's 漏标实证，2026-07-18）。
      for (const piece of pieces) {
        const pieceRanges = new Map(finiteDims.map((dim, i) => [dim.index, piece[i]]))
        const bases = originalRules.filter((rule) =>
          !rule.text.includes('<rgb(') && rule.conditions.every((token, i) => {
            const range = pieceRanges.get(i)
            return !range || coversRange(token, range.min, range.max)
          })
        )
        for (const base of bases) {
          const finalTokens = condition.tokens.map((token, i) => {
            const range = pieceRanges.get(i)
            return range ? rangeToken(range.min, range.max) : (token ?? base.conditions[i])
          })
          const key = `${finalTokens.join(' ')}\u0000${base.prefixTail}`
          if (seen.has(key)) continue
          seen.add(key)

          const alreadyPresent = originalRules.some((rule) =>
            rule.conditions.join(' ') === finalTokens.join(' ') &&
            rule.prefixTail === base.prefixTail &&
            rule.text.includes('<rgb(')
          )
          if (alreadyPresent) continue

          const prefixTail = base.prefixTail ? ` ${base.prefixTail}` : ''
          const line = `${base.indent}${finalTokens.join(' ')}${prefixTail} "${wrapGold(base.text, markGold, candidate.tier)}"${base.suffix}`
          additions.push(withOriginalCr(lines[ruleStart], line))
        }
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
