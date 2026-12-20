/**
 * 探险石碑词缀与符文文本纯原生高亮：
 *   - `data/statdescriptions/expedition_relic_stat_descriptions.csd`
 *   - `data/statdescriptions/expedition_relic_special_stat_descriptions.csd`
 *
 * 规则要点：
 *   - PoE2 描述文件内 `<enchanted>{{...}}` / `<nemesismod>{{...}}` 会覆盖外层 `<rgb(...)>`，
 *     因此改色时需剥除原有外层颜色标签再统一包裹 `<rgb(r,g,b)>{{...}}`。
 *   - 符文词条行形如 `<<ExpedRuneTime>> [TimeRune|時間符文]`：保留 `<<...>> ` 图标占位符在颜色标签外，
 *     仅给符文名与角标文字着色，避免破坏原生行内图标渲染。
 *   - 遵循目标客户端语言（英文改基准段，繁中改 "Traditional Chinese" 段，简中改 "Simplified Chinese" 段）。
 * author: wangjie
 */
import {
  EXPEDITION_REMNANT_MOD_MAP,
  EXPEDITION_RUNES,
  type ExpeditionMarksConfig
} from '@shared/expedition-marks'

export const EXPEDITION_CSD_PATHS = {
  main: 'data/statdescriptions/expedition_relic_stat_descriptions.csd',
  special: 'data/statdescriptions/expedition_relic_special_stat_descriptions.csd'
} as const

/** 石碑词缀着色色板（PoE2 原生 <rgb(r,g,b)>）。 */
export const EXPEDITION_RGB = {
  danger: '255,78,94',
  warn: '255,168,54',
  reward: '255,216,77',
  emerald: '54,226,145',
  rareRune: '255,216,77',
  missingRune: '255,96,120'
} as const

interface Block {
  start: number
  end: number
  stats: string[]
}

const LANG_RE = /^\s*lang\s+"([^"]*)"/
const OUTER_TAG_RE = /^<(?:nemesismod|enchanted|附魔)>\{\{([\s\S]*)\}\}$/
const OUTER_TAG_SINGLE_RE = /^<(?:nemesismod|enchanted|附魔)>\{([\s\S]*)\}$/
const OUTER_DOUBLE_BRACE_RE = /^\{\{([\s\S]*)\}\}$/
const LEADING_ICON_RE = /^(<<[^>]+>>\s*)/

function stripCr(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line
}

function parseBlocks(lines: string[]): Block[] {
  const starts: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (/^description\b/.test(stripCr(lines[i]))) starts.push(i)
  }
  const blocks: Block[] = []
  for (let k = 0; k < starts.length; k++) {
    const start = starts[k]
    let end = k + 1 < starts.length ? starts[k + 1] : lines.length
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

function resolveCsdLang(clientLang: string): { section: string | null; key: 'en' | 'tw' | 'cn' } {
  const l = clientLang.trim().toLowerCase()
  if (!l || l === 'english') return { section: null, key: 'en' }
  if (l === 'simplified chinese') return { section: 'Simplified Chinese', key: 'cn' }
  return { section: 'Traditional Chinese', key: 'tw' }
}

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
    const idx = langAt.findIndex((x) => x.name === lang)
    if (idx >= 0) {
      const to = idx + 1 < langAt.length ? langAt[idx + 1].at : block.length
      const sec = pick(langAt[idx].at + 1, to)
      if (sec) return sec
    }
  }
  return pick(2, langAt.length ? langAt[0].at : block.length)
}

/** 剥除既有外层颜色标签，返回纯内文（保留 {0}、[...] 等游戏内占位符）。 */
export function unwrapOuterTag(text: string): string {
  const trimmed = text.trim()
  const m2 = OUTER_TAG_RE.exec(trimmed)
  if (m2) return m2[1]
  const m1 = OUTER_TAG_SINGLE_RE.exec(trimmed)
  if (m1) return m1[1]
  const mb = OUTER_DOUBLE_BRACE_RE.exec(trimmed)
  if (mb) return mb[1]
  return text
}

/** 给词条文本套用 PoE2 <rgb> 着色（若已带 <rgb( 开头则视为已着色，保持幂等）。 */
export function colorizeRelicText(text: string, rgb: string, prefix = '', suffix = ''): string {
  if (text.includes('<rgb(')) return text
  const inner = unwrapOuterTag(text)
  return `<rgb(${rgb})>{{${prefix}${inner}${suffix}}}`
}

/** 给石碑符文行着色：保留行首 `<<ExpedRune...>> ` 图标占位符在颜色标签外。 */
export function colorizeRuneLine(
  text: string,
  opts: { isRare: boolean; isMissing: boolean; langKey: 'en' | 'tw' | 'cn' }
): string {
  if ((!opts.isRare && !opts.isMissing) || text.includes('<rgb(')) return text
  const iconMatch = LEADING_ICON_RE.exec(text)
  const iconPrefix = iconMatch ? iconMatch[1] : ''
  const rest = unwrapOuterTag(iconMatch ? text.slice(iconPrefix.length) : text)

  const rareTag = opts.isRare ? (opts.langKey === 'en' ? '★[Rare] ' : '★[稀有] ') : ''
  const missTag = opts.isMissing
    ? opts.langKey === 'en'
      ? ' [Uncollected]'
      : opts.langKey === 'cn'
        ? ' [未收集]'
        : ' [未收集]'
    : ''

  if (opts.isRare && opts.isMissing) {
    return `${iconPrefix}<rgb(${EXPEDITION_RGB.rareRune})>{{${rareTag}}}<rgb(${EXPEDITION_RGB.missingRune})>{{${rest}${missTag}}}`
  }
  if (opts.isMissing) {
    return `${iconPrefix}<rgb(${EXPEDITION_RGB.missingRune})>{{${rest}${missTag}}}`
  }
  return `${iconPrefix}<rgb(${EXPEDITION_RGB.rareRune})>{{${rareTag}${rest}}}`
}

function rewriteRuleLine(line: string, transform: (text: string) => string): string | null {
  const cr = line.endsWith('\r') ? '\r' : ''
  const raw = stripCr(line)
  const q1 = raw.indexOf('"')
  if (q1 < 0) return null
  const q2 = raw.indexOf('"', q1 + 1)
  if (q2 < 0) return null
  const before = raw.slice(0, q1 + 1)
  const text = raw.slice(q1 + 1, q2)
  const after = raw.slice(q2)
  const nextText = transform(text)
  if (nextText === text) return null
  return `${before}${nextText}${after}${cr}`
}

function patchCsdFile(
  source: string,
  langSection: string | null,
  transforms: Map<string, (text: string) => string>
): string | null {
  if (transforms.size === 0) return null
  const lines = source.split('\n')
  const blocks = parseBlocks(lines)
  let changedAny = false
  const out = [...lines]

  for (const b of blocks) {
    const hitStat = b.stats.find((s) => transforms.has(s))
    if (!hitStat) continue
    const fn = transforms.get(hitStat)!
    const slice = lines.slice(b.start, b.end)
    const sec = findSection(slice, langSection)
    if (!sec) continue
    const count = Number(stripCr(slice[sec.countLine]).trim())
    if (!Number.isInteger(count) || count <= 0) continue
    const ruleStart = sec.countLine + 1
    const ruleEnd = Math.min(ruleStart + count, sec.end)
    for (let i = ruleStart; i < ruleEnd; i++) {
      const nextLine = rewriteRuleLine(slice[i], fn)
      if (nextLine !== null) {
        out[b.start + i] = nextLine
        changedAny = true
      }
    }
  }

  return changedAny ? out.join('\n') : null
}

export interface ExpeditionCsdOutput {
  main: string | null
  special: string | null
}

/**
 * 构建探险石碑描述文件补丁（纯函数）：
 *   - 合并石碑词缀防翻车/高收益着色 + 石碑符文行的稀有/未收集文本高亮。
 */
export function buildExpeditionRelicCsd(
  texts: { main: string; special?: string | null },
  config: ExpeditionMarksConfig,
  clientLang: string
): ExpeditionCsdOutput {
  const { section, key } = resolveCsdLang(clientLang)
  const mainTransforms = new Map<string, (text: string) => string>()
  const specialTransforms = new Map<string, (text: string) => string>()

  if (config.remnant.enabled) {
    const addMod = (statId: string, tierOverride?: 'danger' | 'warn' | 'reward'): void => {
      const def = EXPEDITION_REMNANT_MOD_MAP.get(statId)
      if (!def) return
      const tier = tierOverride ?? def.tier
      const rgb =
        tier === 'danger'
          ? EXPEDITION_RGB.danger
          : tier === 'warn'
            ? EXPEDITION_RGB.warn
            : def.accent === 'emerald'
              ? EXPEDITION_RGB.emerald
              : EXPEDITION_RGB.reward
      const prefix = config.remnant.withLabel ? def.tag[key] : ''
      const target = def.file === 'special' ? specialTransforms : mainTransforms
      target.set(statId, (text) => colorizeRelicText(text, rgb, prefix))
    }

    for (const s of config.remnant.dangerStats) addMod(s, 'danger')
    for (const s of config.remnant.warnStats) addMod(s, 'warn')
    for (const s of config.remnant.rewardStats) addMod(s, 'reward')
  }

  // 石碑符文词条行同步标注稀有 / 未收集
  const missingSet = new Set(config.stone.missingRunes)
  if (config.stone.highlightRareRunes || missingSet.size > 0) {
    for (const rune of EXPEDITION_RUNES) {
      const isRare = config.stone.highlightRareRunes && rune.rare
      const isMissing = missingSet.has(rune.id)
      if (!isRare && !isMissing) continue
      mainTransforms.set(rune.csdStatId, (text) =>
        colorizeRuneLine(text, { isRare, isMissing, langKey: key })
      )
    }
  }

  return {
    main: patchCsdFile(texts.main, section, mainTransforms),
    special: texts.special ? patchCsdFile(texts.special, section, specialTransforms) : null
  }
}
