/**
 * 把 Mods 推导出的阶序数值区间注入 CSD Traditional Chinese 描述规则。
 * 更具体的阶级条件插在原通配规则之前，使普通物品 tooltip 的 T1/T2 数值行把数值染亮青、
 * 首数值后带暗青阶级角标 T¹/T²（正文保持引擎来源色，见 tier-mark.ts wrapGold）。
 *
 * 精确性三原则（2026-07-18 用户游戏内截图实证驱动）：
 *   1. 全局排他裁剪：候选区间要减去所有「不同阶」行在相同 stat 维度上的重叠矩形——
 *      被裁剪掉的数值区域宁可不标也不误标（修复单手 T1 区间盖住双手 T3 roll、
 *      同梯度相邻阶区间重叠等误标）。多 stat 描述按各维分别裁剪（矩形分解），
 *      正是「附加#至#」两个数值分别判断的严谨语义。
 *   2. 单行标记：每个词缀只在含其首 stat 的描述行注入（复合词缀三行只标一行）。
 *   3. 路由先消歧：物品类别、护甲子型与 SpawnWeight 在进入 CSD 前已由 BaseItemTypes 路由确定；
 *      首饰普通 tooltip 展开品质后的可能范围，最终数值仍有歧义时同样宁可不标。
 *
 * 性能结构（2026-07-19 实测驱动）：路由方案要对同一份基础 CSD 生成上百份差异覆盖，
 * 旧实现每份覆盖都全文扫描（133 路由 × 2 次 × 数万行 ≈ 60s）。现改为 prepareTierCsd
 * 一次性解析 description 块并建立 stat → 块 索引；每份覆盖只处理候选首 stat 命中的块，
 * 块内排他裁剪的候选条件也按块缓存。输出与旧实现逐字节一致（真实产物比对验证）。
 * author: wangjie
 */
import type { TierStatRange } from './tier-mark'
import { wrapGold } from './tier-mark'

export interface TierGoldInjectResult {
  text: string
  injected: number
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

/** 预解析出的单个 description 块。originalRules=null 的块不可注入（结构不合注入前置条件）。 */
interface PreparedBlock {
  /** description 行下标。 */
  start: number
  /** 块结束（下一 description 行或文件末尾，开区间）。 */
  end: number
  stats: string[] | null
  countLine: number
  originalCount: number
  originalRules: RuleLine[] | null
}

/** 预解析结果：行数组 + description 块 + stat → 可注入块下标索引。 */
export interface PreparedCsd {
  newline: string
  lines: string[]
  blocks: PreparedBlock[]
  blocksByStat: ReadonlyMap<string, number[]>
}

/** 一次性解析 CSD 文本；同一份基础 CSD 生成多份覆盖时复用，避免重复全文扫描。 */
export function prepareTierCsd(content: string): PreparedCsd {
  const newline = content.includes('\r\n') ? '\r\n' : '\n'
  const lines = content.split('\n')
  const starts: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (/^description\b/.test(withoutCr(lines[i]))) starts.push(i)
  }
  const blocks: PreparedBlock[] = []
  const blocksByStat = new Map<string, number[]>()
  for (let d = 0; d < starts.length; d++) {
    const start = starts[d]
    const end = d + 1 < starts.length ? starts[d + 1] : lines.length
    const block: PreparedBlock = {
      start,
      end,
      stats: null,
      countLine: -1,
      originalCount: 0,
      originalRules: null
    }
    blocks.push(block)
    if (start + 1 >= end) continue
    const stats = parseDescriptionStats(lines[start + 1])
    if (!stats) continue
    block.stats = stats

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
    if (ruleStart + originalCount > end) continue

    const originalRules = lines.slice(ruleStart, ruleStart + originalCount)
      .map((line) => parseRule(line, stats.length))
      .filter((rule): rule is RuleLine => rule !== null)
    if (originalRules.length !== originalCount) continue

    block.countLine = countLine
    block.originalCount = originalCount
    block.originalRules = originalRules
    for (const stat of new Set(stats)) {
      const list = blocksByStat.get(stat) ?? []
      list.push(blocks.length - 1)
      blocksByStat.set(stat, list)
    }
  }
  return { newline, lines, blocks, blocksByStat }
}

/**
 * 计算某块的注入行（不修改 prepared）。候选须已按 (tier, row) 升序：
 * T1 规则排在 T2 之前（首条命中优先），跨梯度区间重叠时更高阶的判定获胜。
 */
function blockAdditions(
  prep: PreparedCsd,
  block: PreparedBlock,
  ordered: readonly TierStatRange[],
  markGold: boolean,
  enabledTiers: ReadonlySet<number>
): string[] {
  const stats = block.stats
  const originalRules = block.originalRules
  if (!stats || !originalRules) return []
  const ruleStart = block.countLine + 1

  // 条件缓存：排他裁剪要为每个候选重算所有其它候选的条件，块内只算一次。
  const conditionCache = new Map<TierStatRange, ReturnType<typeof candidateConditions>>()
  const conditionsOf = (candidate: TierStatRange): ReturnType<typeof candidateConditions> => {
    let value = conditionCache.get(candidate)
    if (value === undefined) {
      value = candidateConditions(stats, candidate)
      conditionCache.set(candidate, value)
    }
    return value
  }

  const additions: string[] = []
  const seen = new Set<string>()
  for (const candidate of ordered) {
    if (candidate.tier > 2 || !enabledTiers.has(candidate.tier)) continue
    // 复合词缀只在其首 stat 所在的描述行打一次点；其余行仍保持原文。
    if (!stats.includes(candidate.statIds[0])) continue
    const condition = conditionsOf(candidate)
    if (!condition) continue

    const finiteDims = condition.ranges
      .map((range, index) => ({ range, index }))
      .filter((entry): entry is { range: NumericRange; index: number } => entry.range !== null)
    if (finiteDims.length === 0) continue
    let pieces: NumericRange[][] = [finiteDims.map((entry) => entry.range)]

    // 同一路由中不同阶若能产生相同最终数值，CSD 无法识别来源；精确减去重叠矩形，宁缺勿错。
    for (const conflict of ordered) {
      if (conflict.row === candidate.row || conflict.tier === candidate.tier) continue
      const other = conditionsOf(conflict)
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
        additions.push(withOriginalCr(prep.lines[ruleStart], line))
      }
    }
  }
  return additions
}

/** 组装注入后的块行序列：count 行更新为原数+注入数，注入行插在原规则之前。 */
function assembleBlockLines(prep: PreparedCsd, block: PreparedBlock, additions: string[]): string[] {
  const { lines } = prep
  const countLine = block.countLine
  const countIndent = /^\s*/.exec(withoutCr(lines[countLine]))?.[0] ?? ''
  const newCount = withOriginalCr(lines[countLine], `${countIndent}${block.originalCount + additions.length}`)
  return [
    ...lines.slice(block.start, countLine),
    newCount,
    ...additions,
    ...lines.slice(countLine + 1, block.end)
  ]
}

/** 候选首 stat 命中的可注入块下标（升序去重）。 */
function relevantBlocks(prep: PreparedCsd, ordered: readonly TierStatRange[]): number[] {
  const hit = new Set<number>()
  for (const candidate of ordered) {
    if (candidate.tier > 2) continue
    for (const index of prep.blocksByStat.get(candidate.statIds[0]) ?? []) hit.add(index)
  }
  return [...hit].sort((a, b) => a - b)
}

function orderCandidates(candidates: readonly TierStatRange[]): TierStatRange[] {
  return [...candidates].sort((a, b) => a.tier - b.tier || a.row - b.row)
}

/**
 * 生成只包含被改写 description 的覆盖 CSD。游戏原生 advanced CSD 也是
 * `include 基础 CSD + 重复 description 覆盖`，分类路由沿用同一机制，避免复制整份大文件。
 * source 传 PreparedCsd 时复用预解析（批量路由场景必用）。
 */
export function buildTierGoldOverrideText(
  source: string | PreparedCsd,
  candidates: readonly TierStatRange[],
  markGold: boolean,
  enabledTiers: ReadonlySet<number>,
  includePath = 'Data/StatDescriptions/stat_descriptions.csd'
): TierGoldInjectResult {
  const prep = typeof source === 'string' ? prepareTierCsd(source) : source
  const ordered = orderCandidates(candidates)
  const changed: string[] = []
  let injected = 0
  for (const index of relevantBlocks(prep, ordered)) {
    const block = prep.blocks[index]
    const additions = blockAdditions(prep, block, ordered, markGold, enabledTiers)
    if (additions.length === 0) continue
    injected += additions.length
    changed.push(
      assembleBlockLines(prep, block, additions)
        .map(withoutCr)
        .join(prep.newline)
        .replace(/\s+$/, '')
    )
  }
  return {
    text: [`include "${includePath}"`, '', ...changed].join(prep.newline) + prep.newline,
    injected
  }
}

/**
 * 整文注入 T1/T2 记号规则（无路由的旧合成路径 / 单测用）；不匹配或无法安全复用原文模板时保持原文。
 */
export function injectTierGoldText(
  content: string,
  candidates: readonly TierStatRange[],
  markGold: boolean,
  enabledTiers: ReadonlySet<number> = new Set([1, 2])
): TierGoldInjectResult {
  if (candidates.length === 0) return { text: content, injected: 0 }
  const prep = prepareTierCsd(content)
  const ordered = orderCandidates(candidates)
  const additionsByBlock = new Map<number, string[]>()
  let injected = 0
  for (const index of relevantBlocks(prep, ordered)) {
    const additions = blockAdditions(prep, prep.blocks[index], ordered, markGold, enabledTiers)
    if (additions.length === 0) continue
    additionsByBlock.set(index, additions)
    injected += additions.length
  }
  if (injected === 0) return { text: content, injected: 0 }

  const firstBlockStart = prep.blocks.length > 0 ? prep.blocks[0].start : prep.lines.length
  const out: string[] = prep.lines.slice(0, firstBlockStart)
  for (let i = 0; i < prep.blocks.length; i++) {
    const block = prep.blocks[i]
    const additions = additionsByBlock.get(i)
    if (additions) out.push(...assembleBlockLines(prep, block, additions))
    else out.push(...prep.lines.slice(block.start, block.end))
  }
  return { text: out.join('\n'), injected }
}
