/**
 * 异界词缀高亮：按 stat 改写描述文件（.csd）的规则行，把高价值词缀整句染亮绿并可追加【高價】。
 * 调研：doc/research/game/affix-marks-csd.md；需求：doc/requirements/20260926-atlas-game-marks.md
 *
 * 规则要点：
 *   - 游戏按 stat 的规则行代入实际数值显示词缀；规则头是数值区间（`1`、`2|#`、`#`、`#|-1`），按顺序取首条命中。
 *   - 标记改该语言段里覆盖词缀取值范围的规则（取值为负的词缀显示在带 `negate` 的「減少」规则上，同样要改）；
 *     没有取值范围（开关类词缀）时改全部正数规则，反向规则不动。
 *   - 有数值下限 N 时不改原规则，而是在每条正数规则前插入「区间 ∩ [N, +∞)」的着色副本并把计数加一：
 *     数值 ≥ N 命中副本变色，低于 N 落到原规则保持原样。
 *   - 描述文件链：stat_descriptions ← map_stat_descriptions ← tablet_stat_descriptions，后定义覆盖先定义。
 *     碑牌改 tablet 文件，换界石改 map 文件；文件里没有该 stat 的块时，从下游复制一份追加到末尾再改。
 *     换界石标记追加到 map 文件后，碑牌会经 include 继承到——所以碑牌文件没有自己的块时，
 *     再给碑牌追加一份未改动的原始块，保证只影响换界石。
 * author: wangjie
 */
import type { MarkTarget } from '@shared/atlas-marks'

/** 高价值颜色：亮绿（2026-09-26 画布评论确认，固定不可选）。 */
export const MARK_RGB = '77,255,106'

/** 一条待写入的标记。 */
export interface CsdMark {
  target: MarkTarget
  statId: string
  /** 数值下限；null = 任意数值。 */
  min: number | null
  /** 词缀取值范围；null / 缺省 = 未知（按正数规则处理）。 */
  range?: [number, number] | null
}

/** 标记样式：改哪个语言段、句末追加什么。 */
export interface MarkStyle {
  /** 语言段名（如 'Traditional Chinese'）；null = 英文基准段（英文客户端）。 */
  lang: string | null
  /** 句末标签（空串 = 不追加）。 */
  label: string
}

/** 按客户端语言与是否追加标签生成样式。 */
export function markStyleFor(clientLang: string, withLabel: boolean): MarkStyle {
  const english = !clientLang || clientLang.toLowerCase() === 'english'
  return {
    lang: english ? null : 'Traditional Chinese',
    label: withLabel ? (english ? ' [Value]' : '【高價】') : ''
  }
}

/** 三个描述文件的解码文本。 */
export interface CsdTexts {
  tablet: string
  map: string
  global: string
}

/** 改写结果：未改动的文件为 null。 */
export interface MarkedCsd {
  tablet: string | null
  map: string | null
  /** 找不到描述块而跳过的标记（stat 不在描述链里）。 */
  missing: CsdMark[]
}

interface Block {
  /** description 行下标。 */
  start: number
  /** 结束（开区间）。 */
  end: number
  stats: string[]
}

const LANG_RE = /^\s*lang\s+"([^"]*)"/
const INF = Number.POSITIVE_INFINITY

function stripCr(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line
}

/** 切出 description 块（块尾去掉空行，追加副本时不带多余空行）。 */
function parseBlocks(lines: string[]): Block[] {
  const starts: number[] = []
  for (let i = 0; i < lines.length; i++) if (/^description\b/.test(stripCr(lines[i]))) starts.push(i)
  const blocks: Block[] = []
  for (let k = 0; k < starts.length; k++) {
    const start = starts[k]
    let end = k + 1 < starts.length ? starts[k + 1] : lines.length
    // 块尾截到最后一个非空、非 include / no_description 的行（这些顶格指令不属于块）
    while (end > start + 1) {
      const l = stripCr(lines[end - 1]).trim()
      if (l === '' || /^(include|no_description)\b/.test(l)) end--
      else break
    }
    const head = stripCr(lines[start + 1] ?? '').trim().split(/\s+/)
    const count = Number(head[0])
    const stats = Number.isInteger(count) && count > 0 ? head.slice(1, count + 1) : []
    blocks.push({ start, end, stats })
  }
  return blocks
}

function indexByStat(blocks: Block[]): Map<string, Block> {
  const map = new Map<string, Block>()
  // 同一文件内后定义覆盖先定义：取最后一块
  for (const b of blocks) for (const s of b.stats) map.set(s, b)
  return map
}

/** 解析区间 token → [lo, hi]。 */
function parseRange(token: string): [number, number] | null {
  if (token === '#') return [-INF, INF]
  const pipe = token.indexOf('|')
  if (pipe < 0) {
    const n = Number(token)
    return Number.isFinite(n) ? [n, n] : null
  }
  const lo = token.slice(0, pipe) === '#' ? -INF : Number(token.slice(0, pipe))
  const hi = token.slice(pipe + 1) === '#' ? INF : Number(token.slice(pipe + 1))
  return Number.isNaN(lo) || Number.isNaN(hi) ? null : [lo, hi]
}

function rangeToken(lo: number, hi: number): string {
  if (lo === hi) return String(lo)
  return `${lo === -INF ? '#' : lo}|${hi === INF ? '#' : hi}`
}

interface RuleParts {
  indent: string
  conditions: string[]
  /** 条件与引号之间的其余 token（少见，原样保留）。 */
  between: string
  text: string
  /** 引号后的处理器与标志（negate、reminderstring…）。 */
  after: string
  cr: string
}

function parseRule(line: string, statCount: number): RuleParts | null {
  const cr = line.endsWith('\r') ? '\r' : ''
  const raw = stripCr(line)
  const q = raw.indexOf('"')
  if (q < 0) return null
  const e = raw.indexOf('"', q + 1)
  if (e < 0) return null
  const tokens = raw.slice(0, q).trim().split(/\s+/).filter(Boolean)
  if (tokens.length < statCount) return null
  return {
    indent: /^\s*/.exec(raw)?.[0] ?? '',
    conditions: tokens.slice(0, statCount),
    between: tokens.slice(statCount).join(' '),
    text: raw.slice(q + 1, e),
    after: raw.slice(e + 1),
    cr
  }
}

function formatRule(r: RuleParts): string {
  const head = [...r.conditions, ...(r.between ? [r.between] : [])].join(' ')
  return `${r.indent}${head} "${r.text}"${r.after}${r.cr}`
}

/** 整句着色 + 句末标签。 */
export function markText(text: string, style: MarkStyle): string {
  return `<rgb(${MARK_RGB})>{{${text}${style.label}}}`
}

function isMarked(text: string): boolean {
  return text.startsWith(`<rgb(${MARK_RGB})>`)
}

/** 找语言段在块内的计数行下标；找不到目标语言段时回退英文基准段（游戏同样回退英文）。 */
function findSection(block: string[], lang: string | null): { countLine: number; end: number } | null {
  const langAt: { name: string; at: number }[] = []
  for (let i = 2; i < block.length; i++) {
    const m = LANG_RE.exec(stripCr(block[i]))
    if (m) langAt.push({ name: m[1], at: i })
  }
  const pick = (from: number, to: number): { countLine: number; end: number } | null => {
    for (let i = from; i < to; i++) {
      if (/^\s*\d+\s*$/.test(stripCr(block[i]))) return { countLine: i, end: to }
    }
    return null
  }
  if (lang !== null) {
    const idx = langAt.findIndex((l) => l.name === lang)
    if (idx >= 0) {
      const to = idx + 1 < langAt.length ? langAt[idx + 1].at : block.length
      const sec = pick(langAt[idx].at + 1, to)
      if (sec) return sec
    }
  }
  return pick(2, langAt.length ? langAt[0].at : block.length)
}

/**
 * 标记单个块（行数组副本）：statId 在块首行 stat 列表里的位置决定改哪一列条件。
 * @returns 改写后的块行；无可改规则时返回 null。
 */
export function markBlock(
  block: string[],
  statId: string,
  min: number | null,
  style: MarkStyle,
  valueRange: [number, number] | null = null
): string[] | null {
  const head = stripCr(block[1] ?? '').trim().split(/\s+/)
  const statCount = Number(head[0])
  const statIndex = head.slice(1, statCount + 1).indexOf(statId)
  if (!Number.isInteger(statCount) || statIndex < 0) return null
  const sec = findSection(block, style.lang)
  if (!sec) return null
  const count = Number(stripCr(block[sec.countLine]).trim())
  const ruleStart = sec.countLine + 1
  const ruleEnd = Math.min(ruleStart + count, sec.end)

  const out = block.slice(0, ruleStart)
  let inserted = 0
  let changed = false
  for (let i = ruleStart; i < ruleEnd; i++) {
    const rule = parseRule(block[i], statCount)
    const range = rule ? parseRange(rule.conditions[statIndex]) : null
    const applies =
      !!rule &&
      !!range &&
      !isMarked(rule.text) &&
      (valueRange
        ? range[0] <= valueRange[1] && range[1] >= valueRange[0]
        : !/\bnegate\b/.test(rule.after) && range[1] > 0)
    if (!rule || !range || !applies) {
      out.push(block[i])
      continue
    }
    if (min === null) {
      out.push(formatRule({ ...rule, text: markText(rule.text, style) }))
      changed = true
      continue
    }
    // 负值词缀（降低 / 减慢）的下限是绝对值：「至少降低 min」即取值 ≤ -min
    const [lo, hi] =
      valueRange && valueRange[1] < 0
        ? [range[0], Math.min(range[1], -Math.abs(min))]
        : [Math.max(range[0], min), range[1]]
    if (lo <= hi) {
      const conditions = [...rule.conditions]
      conditions[statIndex] = rangeToken(lo, hi)
      out.push(
        formatRule({
          ...rule,
          conditions,
          text: markText(rule.text, style),
          after: rule.after.replace(/\s*\bcanonical_line\b/, '')
        })
      )
      inserted++
      changed = true
    }
    out.push(block[i])
  }
  out.push(...block.slice(ruleEnd))
  if (!changed) return null
  if (inserted > 0) {
    const cl = block[sec.countLine]
    out[sec.countLine] = cl.replace(/\d+/, String(count + inserted))
  }
  return out
}

/**
 * 按标记清单改写碑牌与地图描述文件。
 * @param texts 三个描述文件的解码文本（tablet / map 会被改写，global 只读作复制来源）。
 */
export function buildMarkedCsd(texts: CsdTexts, marks: CsdMark[], style: MarkStyle): MarkedCsd {
  const nl = texts.tablet.includes('\r\n') ? '\r\n' : '\n'
  const tabletLines = texts.tablet.split('\n')
  const mapLines = texts.map.split('\n')
  const globalLines = texts.global.split('\n')
  const tabletOwn = indexByStat(parseBlocks(tabletLines))
  const mapOwn = indexByStat(parseBlocks(mapLines))
  const globalOwn = indexByStat(parseBlocks(globalLines))

  // 原地改写（按块起始下标记录替换），与追加到文件末尾的副本分开管理，最后一次性拼装
  const tabletEdits = new Map<number, { block: Block; lines: string[] }>()
  const mapEdits = new Map<number, { block: Block; lines: string[] }>()
  const tabletAppends: { stats: string[]; lines: string[] }[] = []
  const mapAppends: { stats: string[]; lines: string[] }[] = []
  const missing: CsdMark[] = []

  const sliceBlock = (lines: string[], b: Block): string[] => lines.slice(b.start, b.end)

  /** 在某文件内标记：优先原地改自有块（含已改过的），其次改已追加的副本，最后从来源复制追加。返回是否有改动。 */
  const markIn = (
    ownLines: string[],
    own: Map<string, Block>,
    edits: Map<number, { block: Block; lines: string[] }>,
    appends: { stats: string[]; lines: string[] }[],
    sources: { lines: string[]; index: Map<string, Block> }[],
    mark: CsdMark
  ): boolean => {
    const ownBlock = own.get(mark.statId)
    if (ownBlock) {
      const current = edits.get(ownBlock.start)?.lines ?? sliceBlock(ownLines, ownBlock)
      const next = markBlock(current, mark.statId, mark.min, style, mark.range ?? null)
      if (next) edits.set(ownBlock.start, { block: ownBlock, lines: next })
      return !!next
    }
    const appended = appends.find((a) => a.stats.includes(mark.statId))
    if (appended) {
      const next = markBlock(appended.lines, mark.statId, mark.min, style, mark.range ?? null)
      if (next) appended.lines = next
      return !!next
    }
    for (const src of sources) {
      const b = src.index.get(mark.statId)
      if (!b) continue
      const next = markBlock(sliceBlock(src.lines, b), mark.statId, mark.min, style, mark.range ?? null)
      if (next) appends.push({ stats: b.stats, lines: next })
      return !!next
    }
    missing.push(mark)
    return false
  }

  const dedupe = (target: MarkTarget): CsdMark[] => {
    const byStat = new Map<string, CsdMark>()
    for (const m of marks) {
      if (m.target !== target) continue
      const prev = byStat.get(m.statId)
      // 同一 stat 重复标记时取更宽的下限（null 最宽）
      if (!prev || prev.min === null) byStat.set(m.statId, prev ?? m)
      else if (m.min === null || m.min < prev.min) byStat.set(m.statId, m)
    }
    return [...byStat.values()]
  }

  for (const m of dedupe('tablet')) {
    markIn(tabletLines, tabletOwn, tabletEdits, tabletAppends, [
      { lines: mapLines, index: mapOwn },
      { lines: globalLines, index: globalOwn }
    ], m)
  }
  for (const m of dedupe('waystone')) {
    if (!markIn(mapLines, mapOwn, mapEdits, mapAppends, [{ lines: globalLines, index: globalOwn }], m)) continue
    // 碑牌经 include 继承 map 文件：碑牌自己没有该 stat 的块时补一份原始块，避免换界石标记波及碑牌
    if (tabletOwn.has(m.statId) || tabletAppends.some((a) => a.stats.includes(m.statId))) continue
    const src = mapOwn.get(m.statId)
      ? { lines: mapLines, b: mapOwn.get(m.statId)! }
      : globalOwn.get(m.statId)
        ? { lines: globalLines, b: globalOwn.get(m.statId)! }
        : null
    if (src) tabletAppends.push({ stats: src.b.stats, lines: sliceBlock(src.lines, src.b) })
  }

  const assemble = (
    lines: string[],
    edits: Map<number, { block: Block; lines: string[] }>,
    appends: { lines: string[] }[]
  ): string | null => {
    if (edits.size === 0 && appends.length === 0) return null
    const out: string[] = []
    const sorted = [...edits.values()].sort((a, b) => a.block.start - b.block.start)
    let cursor = 0
    for (const e of sorted) {
      out.push(...lines.slice(cursor, e.block.start), ...e.lines)
      cursor = e.block.end
    }
    out.push(...lines.slice(cursor))
    // 末尾补换行后追加副本（副本在 include 之后，按「后定义覆盖」生效）
    while (out.length && stripCr(out[out.length - 1]).trim() === '') out.pop()
    const cr = nl === '\r\n' ? '\r' : ''
    for (const a of appends) out.push(cr, ...a.lines)
    out.push(cr)
    return out.join('\n')
  }

  return {
    tablet: assemble(tabletLines, tabletEdits, tabletAppends),
    map: assemble(mapLines, mapEdits, mapAppends),
    missing
  }
}
