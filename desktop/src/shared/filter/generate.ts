/**
 * 过滤器生成：规则表 + 玩家修改 → 每份过滤器的 .filter 文本（纯函数，main 写文件、测试直接调用）。
 * 语法见 doc/research/game/item-filter.md：Show/Hide 块自上而下匹配，命中第一块即停止。
 * author: wangjie
 */
import {
  COND_META,
  FILTER_CLASSES,
  PROFILE_FILE,
  PROFILES,
  SECTION_SHAPE,
  TIER_STYLE,
  TIERS,
  type Cell,
  type Cond,
  type ItemFilterConfig,
  type ListCond,
  type ProfileId,
  type Rule,
  type RuleOverride,
  type Tier
} from './model'
import { RULES } from './rules'

/** 语音上下文：所选语音包的文件名集合，以及按英文名取中文名（用于按物品名匹配语音）。 */
export interface VoiceContext {
  pack: string | null
  files: Set<string>
  cnName(en: string): string | undefined
}

/** 实际使用的语音包：玩家选过就用所选（null 为不用）；没选过时取规则语音匹配最多的语音包。 */
export function effectivePack<T extends { name: string; files: string[] }>(config: ItemFilterConfig, packs: T[], rules: Rule[] = RULES): T | null {
  if (config.voicePack !== undefined) return packs.find((p) => p.name === config.voicePack) ?? null
  let best: T | null = null
  let most = 0
  for (const p of packs) {
    const files = new Set(p.files)
    const n = rules.filter((r) => r.voice?.some((f) => files.has(f))).length
    if (n > most) [best, most] = [p, n]
  }
  return best
}

export function ruleCells(rule: Rule, ov?: RuleOverride): Cell[] {
  return ov?.cells?.length === 4 ? ov.cells : rule.cells
}

export function ruleConds(rule: Rule, ov?: RuleOverride): Cond[] {
  return ov?.conds ?? rule.conds
}

/** 分档组：玩家调整后每档的物品；hide 为总是隐藏。 */
export function groupBuckets(rule: Rule, ov?: RuleOverride): Record<Tier | 'hide', string[]> {
  const out = { S: [], A: [], B: [], C: [], D: [], E: [], hide: [] } as Record<Tier | 'hide', string[]>
  for (const tier of TIERS) {
    for (const name of rule.groups?.[tier] ?? []) out[ov?.items?.[name] ?? tier].push(name)
  }
  return out
}

const q = (vs: string[]): string => vs.map((v) => `"${v}"`).join(' ')

export function condLine(c: Cond): string | null {
  const syntax = COND_META[c.key].syntax
  if ('values' in c) {
    if (c.values.length === 0) return null
    if (c.key === 'mods') return `HasExplicitMod >=${c.count} ${q(c.values)}`
    if (c.key === 'rarity') return `Rarity ${c.values.join(' ')}`
    if (c.key === 'base' && c.partial) return `BaseType ${q(c.values)}`
    if (c.key === 'class' && c.values.every((v) => FILTER_CLASSES[v]?.partial)) return `Class ${q(c.values)}`
    return `${syntax} == ${q(c.values)}`
  }
  if (typeof c.value === 'boolean') return `${syntax} ${c.value ? 'True' : 'False'}`
  const op = 'op' in c ? c.op : '='
  return op === '=' ? `${syntax} ${c.value}` : `${syntax} ${op} ${c.value}`
}

const rgba = (c: number[]): string => c.join(' ')

function styleLines(tier: Tier | 'dim', rule: Rule): string[] {
  const s = TIER_STYLE[tier]
  const out = [`SetFontSize ${s.font}`]
  if (s.text) out.push(`SetTextColor ${rgba(s.text)} 255`)
  out.push(`SetBorderColor ${rgba(s.border)}`, `SetBackgroundColor ${rgba(s.bg)}`)
  if (s.icon) out.push(`MinimapIcon ${s.icon[0]} ${s.icon[1]} ${SECTION_SHAPE[rule.section]}`)
  if (s.beam) out.push(`PlayEffect ${s.beam[0]}${s.beam[1] ? ' Temp' : ''}`)
  return out
}

/** 声音行：file 为语音包里的文件名，null 用内置提示音；返回空数组表示不播放。 */
function soundLines(tier: Tier | 'dim', file: string | null, ctx: VoiceContext): string[] {
  const s = TIER_STYLE[tier].sound ?? [200, 2]
  const line = file && ctx.pack ? `CustomAlertSound "${ctx.pack}/${file}.mp3" ${s[0]}` : `PlayAlertSound ${s[1]} ${s[0]}`
  return [line, 'DisableDropSound']
}

/** 规则在该档位用的语音：返回文件名、null（内置提示音）或 undefined（不播放）。 */
function ruleVoice(rule: Rule, tier: Tier | 'dim', ov: RuleOverride | undefined, ctx: VoiceContext): string | null | undefined {
  const v = ov?.voice ?? 'auto'
  if (v === 'none') return undefined
  if (v === 'builtin') return null
  if (v !== 'auto') return ctx.files.has(v) ? v : null
  if (!TIER_STYLE[tier].sound) return undefined
  return rule.voice?.find((f) => ctx.files.has(f)) ?? null
}

function block(show: boolean, rule: Rule, conds: string[], body: string[]): string {
  const head = `${show ? 'Show' : 'Hide'} # Pot ${rule.id}`
  return [head, ...conds.map((l) => `\t${l}`), ...body.map((l) => `\t${l}`)].join('\n')
}

/**
 * 显示块：自动语音时，基底里有同名语音文件的物品单独成块播放自己的语音（如「神圣石」），其余物品共用规则语音。
 * bases 为 null 表示规则不按基底列举。
 */
function showBlocks(rule: Rule, tier: Tier | 'dim', conds: string[], bases: string[] | null, ov: RuleOverride | undefined, ctx: VoiceContext): string[] {
  const style = styleLines(tier, rule)
  const voice = ruleVoice(rule, tier, ov, ctx)
  const withSound = (file: string | null | undefined): string[] => (file === undefined ? style : [...style, ...soundLines(tier, file, ctx)])
  if (!bases) return [block(true, rule, conds, withSound(voice))]
  const own = new Map<string, string[]>()
  const rest: string[] = []
  const auto = (ov?.voice ?? 'auto') === 'auto' && ctx.pack && TIER_STYLE[tier].sound
  for (const b of bases) {
    const cn = auto ? ctx.cnName(b) : undefined
    if (cn && ctx.files.has(cn)) own.set(cn, [...(own.get(cn) ?? []), b])
    else rest.push(b)
  }
  const out = [...own].map(([file, names]) => block(true, rule, [...conds, `BaseType == ${q(names)}`], withSound(file)))
  if (rest.length) out.push(block(true, rule, [...conds, `BaseType == ${q(rest)}`], withSound(voice)))
  return out
}

const rank = (t: Tier): number => TIERS.indexOf(t)

function ruleBlocks(rule: Rule, cell: Cell, ov: RuleOverride | undefined, ctx: VoiceContext): string[] {
  if (cell === 'off') return []
  const all = ruleConds(rule, ov)
  if (rule.groups) {
    const conds = all.map(condLine).filter((l): l is string => l !== null)
    const buckets = groupBuckets(rule, ov)
    const out: string[] = []
    for (const tier of TIERS) {
      const names = buckets[tier]
      if (!names.length) continue
      const shown = cell !== 'hide' && (cell === 'dim' || rank(tier) <= rank(cell))
      if (shown) out.push(...showBlocks(rule, cell === 'dim' ? 'dim' : tier, conds, names, ov, ctx))
      else out.push(block(false, rule, [...conds, `BaseType == ${q(names)}`], []))
    }
    if (buckets.hide.length) out.push(block(false, rule, [...conds, `BaseType == ${q(buckets.hide)}`], []))
    return out
  }
  // 普通规则：按全名列举的基底参与按物品名匹配语音，其余条件原样写出
  const exact = all.find((c): c is ListCond => c.key === 'base' && !c.partial)
  const conds = all
    .filter((c) => c !== exact)
    .map(condLine)
    .filter((l): l is string => l !== null)
  if (cell === 'hide') return [block(false, rule, exact && exact.values.length ? [...conds, `BaseType == ${q(exact.values)}`] : conds, [])]
  return showBlocks(rule, cell, conds, exact && exact.values.length ? exact.values : null, ov, ctx)
}

export function generateFilter(profile: ProfileId, config: ItemFilterConfig, ctx: VoiceContext, rules: Rule[] = RULES): string {
  const col = PROFILES.indexOf(profile)
  const head = [`# ${PROFILE_FILE[profile]}`, '# Pot 生成，请在 Pot「过滤器」页修改']
  const blocks = rules.flatMap((r) => ruleBlocks(r, ruleCells(r, config.rules[r.id])[col], config.rules[r.id], ctx))
  return [...head, '', blocks.join('\n\n'), ''].join('\n').replace(/\r?\n/g, '\r\n')
}
