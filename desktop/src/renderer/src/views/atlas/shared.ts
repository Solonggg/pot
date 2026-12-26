/**
 * 异界标记页共用：页签定义、按显示语言取文本、预览用的示例数值。
 * author: wangjie
 */
import type { AtlasMap, AtlasMarkAffix, AtlasMarksConfig, TabletKind, TriText } from '@shared/atlas-marks'
import { displayRange, hasValue } from '@shared/atlas-marks'
import type { DisplayLang } from '../../modifier/match'

export type AtlasTab =
  | 'nav'
  | 'maps'
  | 'waystone'
  | 'irradiated'
  | 'breach'
  | 'abyss'
  | 'ritual'
  | 'delirium'
  | 'temple'
  | 'overseer'
  | 'expedition'

/** 页签：换界石、异界导航、地图、探险、各玩法碑牌，高频核心前置。 */
export const ATLAS_TABS: { key: AtlasTab; icon?: string; kind: TabletKind | null }[] = [
  { key: 'waystone', icon: 'item-icons/endgamemap1.webp', kind: null },
  { key: 'nav', icon: 'ui/atlas-maps.png', kind: null },
  { key: 'maps', icon: 'ui/atlas-maps.png', kind: null },
  { key: 'expedition', icon: 'ui/atlas-expedition.webp', kind: 'expedition' },
  { key: 'irradiated', icon: 'ui/atlas-irradiated.webp', kind: null },
  { key: 'breach', icon: 'ui/atlas-breach.webp', kind: 'breach' },
  { key: 'abyss', icon: 'ui/atlas-abyss.webp', kind: 'abyss' },
  { key: 'ritual', icon: 'ui/atlas-ritual.webp', kind: 'ritual' },
  { key: 'delirium', icon: 'ui/atlas-delirium.webp', kind: 'delirium' },
  { key: 'temple', icon: 'ui/atlas-incursion.webp', kind: 'temple' },
  { key: 'overseer', icon: 'ui/atlas-mapboss.webp', kind: 'overseer' }
]

/** 按显示语言取三语文本。 */
export const pick = (t: TriText, lang: DisplayLang): string => t[lang] || t.en

/** 客户端语言是否英文（游戏内预览与标签据此选语言）。 */
export const clientIsEnglish = (clientLang: string): boolean => !clientLang || clientLang.toLowerCase() === 'english'

/** 该页签可标记的词缀池：换界石页取换界石词缀；碑牌页取本玩法专属 + 通用词缀。 */
export function tabPool(affixes: AtlasMarkAffix[], tab: AtlasTab): AtlasMarkAffix[] {
  if (tab === 'waystone') return affixes.filter((a) => a.target === 'waystone')
  const kind = ATLAS_TABS.find((x) => x.key === tab)?.kind
  return affixes.filter(
    (a) => a.target === 'tablet' && (a.kinds.includes('common') || (kind !== null && a.kinds.includes(kind as TabletKind)))
  )
}

/** 是否列在表里：预设总是列出，自定义词缀添加后列出。 */
export const isListed = (a: AtlasMarkAffix, config: AtlasMarksConfig): boolean => a.preset || a.key in config.custom

/** 是否启用标记。 */
export function isEnabled(a: AtlasMarkAffix, config: AtlasMarksConfig): boolean {
  if (a.preset) return !config.presetOff.includes(a.key)
  const c = config.custom[a.key]
  return !!c && !c.off
}

/** 当前数值下限。 */
export function currentMin(a: AtlasMarkAffix, config: AtlasMarksConfig): number | null {
  if (a.preset) return a.key in config.presetMin ? config.presetMin[a.key] : a.presetMin
  return config.custom[a.key]?.min ?? null
}

const fmt = (n: number): string => String(Math.round(n * 100) / 100)

/**
 * 带数值的词缀文案（同编年史）：# 换成显示范围，如「怪物伤害提高 (5—24)%」「玩家的抗性上限 (-10—-3)%」；单值直接写数字。
 * 「降低 / 减慢」类的负值按游戏显示为正数，不带 negate 的负值（如抗性上限）保留负号。
 */
export function affixText(a: AtlasMarkAffix, lang: DisplayLang): string {
  const text = pick(a.text, lang)
  const r = displayRange(a)
  if (!hasValue(a) || !r) return text
  return text.replace('#', r[0] === r[1] ? fmt(r[0]) : `(${fmt(r[0])}—${fmt(r[1])})`)
}

/** 预览里代入的示例数值（显示值）：有下限取下限，否则取最大值。 */
export function sampleText(a: AtlasMarkAffix, min: number | null, english: boolean): string {
  const text = english ? a.text.en : a.text.tw
  const r = displayRange(a)
  if (!hasValue(a) || !r) return text
  const v = min !== null ? Math.min(Math.max(min, r[0]), r[1]) : r[1]
  return text.replace(/#/g, fmt(v))
}

/** 显示名：同一语言下重名的地图（如 Fortress / Bastille 繁中都叫「堡壘」）后面带英文名区分。 */
export function mapLabels(maps: AtlasMap[], lang: DisplayLang): Map<string, string> {
  const count = new Map<string, number>()
  for (const m of maps) count.set(pick(m.name, lang), (count.get(pick(m.name, lang)) ?? 0) + 1)
  const out = new Map<string, string>()
  for (const m of maps) {
    const n = pick(m.name, lang)
    out.set(m.areaId, (count.get(n) ?? 0) > 1 && lang !== 'en' ? `${n}（${m.name.en}）` : n)
  }
  return out
}
