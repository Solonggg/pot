/**
 * 异界标记页共用：页签定义、按显示语言取文本、预览用的示例数值。
 * author: wangjie
 */
import type { AtlasMarkAffix, AtlasMarksConfig, TabletKind, TriText } from '@shared/atlas-marks'
import { hasValue } from '@shared/atlas-marks'
import type { DisplayLang } from '../../modifier/match'
import { fxAssetSrc } from '../../lib/icon'

export type AtlasTab =
  | 'waystone'
  | 'irradiated'
  | 'breach'
  | 'abyss'
  | 'ritual'
  | 'delirium'
  | 'temple'
  | 'overseer'
  | 'expedition'

/** 页签：换界石 │ 辐照（通用碑牌）· 各玩法碑牌。图标用对应玩法的异界地图图标，换界石用物品图标。 */
export const ATLAS_TABS: { key: AtlasTab; icon: string; kind: TabletKind | null }[] = [
  { key: 'waystone', icon: 'item-icons/endgamemap15.webp', kind: null },
  { key: 'irradiated', icon: 'ui/atlas-irradiated.webp', kind: null },
  { key: 'breach', icon: 'ui/atlas-breach.webp', kind: 'breach' },
  { key: 'abyss', icon: 'ui/atlas-abyss.webp', kind: 'abyss' },
  { key: 'ritual', icon: 'ui/atlas-ritual.webp', kind: 'ritual' },
  { key: 'delirium', icon: 'ui/atlas-delirium.webp', kind: 'delirium' },
  { key: 'temple', icon: 'ui/atlas-incursion.webp', kind: 'temple' },
  { key: 'overseer', icon: 'ui/atlas-mapboss.webp', kind: 'overseer' },
  { key: 'expedition', icon: 'ui/atlas-expedition.webp', kind: 'expedition' }
]

export const tabIcon = (icon: string): string | undefined => fxAssetSrc(icon)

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

/** 取值范围文案（2—3；单值只显示一个数）。 */
export function rangeText(a: AtlasMarkAffix): string {
  if (a.rangeMin === null || a.rangeMax === null) return ''
  // 负值词缀的文案已含「降低 / 减慢」，范围与下限一样取绝对值
  const [lo, hi] = [Math.abs(a.rangeMin), Math.abs(a.rangeMax)].sort((x, y) => x - y)
  return lo === hi ? String(lo) : `${lo}—${hi}`
}

/** 预览里代入的示例数值：有下限取下限，否则取最大值。 */
export function sampleText(a: AtlasMarkAffix, min: number | null, english: boolean): string {
  const text = english ? a.text.en : a.text.tw
  if (!hasValue(a)) return text
  // 负值词缀按绝对值比较（下限同样写绝对值）
  const [lo, hi] = [Math.abs(a.rangeMin ?? 1), Math.abs(a.rangeMax ?? a.rangeMin ?? 1)].sort((x, y) => x - y)
  const v = min !== null ? Math.min(Math.max(Math.abs(min), lo), hi) : hi
  return text.replace(/#/g, String(v))
}
