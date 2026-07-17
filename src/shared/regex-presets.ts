/**
 * 正则公式存档：正则工具保存的搜索公式（收藏体系的"我的收藏"）。
 * v3：场景扩展（换界石/石板/遗物）+ 词缀条件组模型（组间=且/组内=或/排除组=非）取代
 * v2 的 highlights/excludes 扁平清单（其为条件组特例，migratePreset 无损迁移）。
 * 本地 JSON 持久化（userData/regex-presets.json，原子写，仿 atlas）
 * author: wangjie
 */
import type { VendorFilters } from './regex-tool/vendor'
import type { WaystoneFilters } from './regex-tool/waystone'
import type { TabletFilters } from './regex-tool/tablet'
import type { ConditionGroup } from './regex-tool/groups'

/** 公式场景 */
export type RegexScene = 'general' | 'vendor' | 'waystone' | 'tablet' | 'relic'

/** 客户端语言（决定语料与生成文本；生成语言由设置页 settings.clientLang 映射，工具内不切换） */
export type RegexClientLang = 'en' | 'tw'

export interface RegexPreset {
  id: string
  /** 用户命名 */
  name: string
  scene: RegexScene
  /** 生成时客户端语言快照（自包含；载入时按当前设置语言重算） */
  clientLang: RegexClientLang
  /** 词缀条件组（全场景通用；v2 highlights/excludes 经 migratePreset 折算为两组） */
  groups: ConditionGroup[]
  /** vendor 场景结构化条件 */
  vendor?: VendorFilters
  /** waystone 场景结构化条件 */
  waystone?: WaystoneFilters
  /** tablet 场景结构化条件 */
  tablet?: TabletFilters
  /** relic 场景类别收窄（item_class code；空=全部遗物） */
  relicCategories?: string[]
  /** 生成串快照（仅供列表预览；载入时按当前语料重算） */
  output: string
  createdAt: number
  updatedAt: number
}

/** v2 存档行（highlights/excludes 清单模型），迁移入参 */
export interface RegexPresetV2 {
  id: string
  name: string
  scene: string
  clientLang: RegexClientLang
  highlights?: string[]
  excludes?: string[]
  vendor?: VendorFilters
  output: string
  createdAt: number
  updatedAt: number
}

/** 全部场景（迁移与 IPC 校验共用） */
export const REGEX_SCENES: readonly RegexScene[] = ['general', 'vendor', 'waystone', 'tablet', 'relic']

/**
 * v2 → v3 迁移（幂等：已含 groups 的条目原样返回）。
 * v2 语义：highlights 合为一个 "a|b|c" 高亮组、excludes 逐项 "!x"——
 * 折算为 1 个 include 组 + 1 个 exclude 组（"!a|b" 与逐项 "!a" "!b" 语义等价，非(a或b)）。
 */
export function migratePreset(raw: RegexPresetV2 | RegexPreset): RegexPreset {
  if ('groups' in raw && Array.isArray((raw as RegexPreset).groups)) return raw as RegexPreset
  const v2 = raw as RegexPresetV2
  const groups: ConditionGroup[] = []
  if (v2.highlights?.length) {
    groups.push({ id: `${v2.id}-hi`, mode: 'include', affixes: v2.highlights.map((text) => ({ text })) })
  }
  if (v2.excludes?.length) {
    groups.push({ id: `${v2.id}-ex`, mode: 'exclude', affixes: v2.excludes.map((text) => ({ text })) })
  }
  return {
    id: v2.id,
    name: v2.name,
    scene: REGEX_SCENES.includes(v2.scene as RegexScene) ? (v2.scene as RegexScene) : 'general',
    clientLang: v2.clientLang === 'tw' ? 'tw' : 'en',
    groups,
    vendor: v2.vendor,
    output: v2.output,
    createdAt: v2.createdAt,
    updatedAt: v2.updatedAt
  }
}
