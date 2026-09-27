/**
 * 过滤器页共用：档位显示、条件摘要、语音解析。
 * author: wangjie
 */
import type { CSSProperties } from 'react'
import {
  COND_META,
  FILTER_CLASSES,
  RARITY_NAME,
  TIER_STYLE,
  TIERS,
  type Cell,
  type Cond,
  type FilterCatalogItem,
  type Rule,
  type RuleOverride,
  type Tier,
  type TriText
} from '@shared/filter/model'
import type { DisplayLang } from '../../modifier/match'

export type Tr = (key: string, vars?: Record<string, string | number>) => string

export const tri = (x: TriText, lang: DisplayLang): string => x[lang]

/** 物品英文名 → 当前语言名。 */
export function itemName(en: string, items: Map<string, FilterCatalogItem>, lang: DisplayLang): string {
  if (lang === 'en') return en
  return items.get(en)?.[lang] ?? en
}

export const className = (en: string, lang: DisplayLang): string => (lang === 'en' ? en : (FILTER_CLASSES[en]?.[lang] ?? en))
export const rarityName = (en: string, lang: DisplayLang): string => (lang === 'en' ? en : (RARITY_NAME[en]?.[lang] ?? en))

const rgb = (c: number[]): string => `rgb(${c[0]} ${c[1]} ${c[2]} / ${(c[3] ?? 255) / 255})`

/** 档位标签的颜色（取自生成过滤器用的同一份样式）。 */
export function tierVars(tier: Tier | 'dim'): CSSProperties {
  // 弱化在游戏里是半透明底，界面上换成等效的深底灰字，浅色主题下也看得清
  if (tier === 'dim') return { '--t-fg': '#a39b8a', '--t-bd': 'transparent', '--t-bg': 'rgb(20 16 12 / 0.9)' } as CSSProperties
  const s = TIER_STYLE[tier]
  return {
    '--t-fg': s.text ? rgb(s.text) : 'var(--poe-currency, #aa9e82)',
    '--t-bd': s.border[3] ? rgb(s.border) : 'transparent',
    '--t-bg': rgb(s.bg)
  } as CSSProperties
}

export function cellLabel(cell: Cell, group: boolean, t: Tr): string {
  if (cell === 'off') return '—'
  if (cell === 'hide') return t('filter.cell.hide')
  if (cell === 'dim') return t('filter.cell.dim')
  if (group) return cell === 'E' ? t('filter.cell.all') : `≥ ${cell}`
  return `${cell} ${t(`filter.tier.${cell}`)}`
}

export function cellOptions(group: boolean, t: Tr): { value: string; label: string }[] {
  const cells: Cell[] = group ? [...TIERS, 'hide', 'off'] : [...TIERS, 'dim', 'hide', 'off']
  return cells.map((c) => ({ value: c, label: cellLabel(c, group, t) }))
}

const OP_SYM: Record<string, string> = { '>=': '≥', '>': '>', '=': '=', '!=': '≠', '<': '<', '<=': '≤' }
export const opSym = (op: string): string => OP_SYM[op] ?? op

/** 列表里最多列出几个名字，其余折叠成「… N 种」。 */
function listText(names: string[], t: Tr): string {
  return names.length <= 3 ? names.join(' · ') : `${names.slice(0, 2).join(' · ')} … ${t('filter.kinds', { n: names.length })}`
}

/** 规则行上的条件摘要。 */
export function condChip(c: Cond, items: Map<string, FilterCatalogItem>, lang: DisplayLang, t: Tr): string {
  if (c.key === 'class') return listText(c.values.map((v) => className(v, lang)), t)
  if (c.key === 'rarity') return c.values.map((v) => rarityName(v, lang)).join(' · ')
  if (c.key === 'base') return c.partial ? `${t('filter.cond.basePartial')} ${c.values.join(' · ')}` : listText(c.values.map((v) => itemName(v, items, lang)), t)
  if (c.key === 'mods') return t('filter.chip.mods', { n: c.count })
  if ('op' in c) return `${t(`filter.short.${c.key}`)} ${opSym(c.op)} ${c.value}`
  return 'values' in c ? '' : t(`filter.bool.${c.key}.${c.value ? 'on' : 'off'}`)
}

export function groupChip(rule: Rule, t: Tr): string {
  const tiers = TIERS.filter((x) => rule.groups?.[x]?.length)
  const n = tiers.reduce((s, x) => s + (rule.groups?.[x]?.length ?? 0), 0)
  return t('filter.chip.group', { tiers: tiers.length, n })
}

/** 新加条件的默认值。 */
export function newCond(key: Cond['key']): Cond {
  const m = COND_META[key]
  if (key === 'class' || key === 'base' || key === 'rarity') return { key, values: [] }
  if (key === 'mods') return { key, values: [], count: 1 }
  if (m.kind === 'bool') return { key, value: m.def as boolean } as Cond
  return { key, op: '>=', value: m.def as number } as Cond
}

/** 语音：返回要播放的语音包文件名；null 为内置提示音或不播放。 */
export function resolvedVoice(rule: Rule, ov: RuleOverride | undefined, files: Set<string>): string | null {
  const v = ov?.voice ?? 'auto'
  if (v === 'none' || v === 'builtin') return null
  if (v !== 'auto') return files.has(v) ? v : null
  return rule.voice?.find((f) => files.has(f)) ?? null
}

export function voiceLabel(rule: Rule, ov: RuleOverride | undefined, files: Set<string>, t: Tr): string {
  const v = ov?.voice ?? 'auto'
  if (v === 'none') return '—'
  if (v === 'builtin') return t('filter.voice.builtin')
  return resolvedVoice(rule, ov, files) ?? (v === 'auto' ? t('filter.voice.auto') : t('filter.voice.builtin'))
}

/** 界面示例用的物品名：规则列举的第一个物品，否则用规则名。 */
export function sampleName(rule: Rule, items: Map<string, FilterCatalogItem>, lang: DisplayLang): string {
  const first = TIERS.map((x) => rule.groups?.[x]?.[0]).find(Boolean) ?? rule.conds.find((c) => c.key === 'base' && !('partial' in c && c.partial) && 'values' in c && c.values.length)
  if (typeof first === 'string') return itemName(first, items, lang)
  if (first && 'values' in first) return itemName(first.values[0], items, lang)
  return tri(rule.name, lang)
}

export async function playVoice(pack: string | null, file: string | null): Promise<void> {
  if (!pack || !file) return
  const url = await window.pot.filter.sound(pack, file)
  if (url) void new Audio(url).play()
}

export function PlayIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  )
}
