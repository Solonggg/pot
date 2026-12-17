/**
 * 热门 Build 与 Pot 全模块生态联动纯函数：
 *   1. poe.ninja 实时天梯深链拼接；
 *   2. 黄装槽 → CraftSim 模拟做装载荷；
 *   3. 开荒淘货 / 换界石避坑 → RegexTool 正则工具载荷；
 *   4. 底材 & 暗金高亮 → Filter 过滤器规则覆写（build-gear / build-uniques）。
 * author: wangjie
 */
import type { Cond, ItemFilterConfig } from '../filter/model'
import { FILTER_CLASSES } from '../filter/model'
import type {
  BuildArchetype,
  BuildEntry,
  BuildSlotItem,
  BuildStage,
  CraftBridgePayload,
  RegexBridgePayload
} from './types'

/** 根据联盟、升华与核心技能构造精确的 poe.ninja/poe2/builds 过滤链接 */
export function buildNinjaUrl(entry: BuildEntry, archetype: BuildArchetype, activeLeague?: string): string {
  const leagueSlug =
    entry.ninjaStats?.leagueSlug ||
    (entry.track === 'standard'
      ? 'standard'
      : (activeLeague || entry.leagueId || 'conquerors').toLowerCase().replace(/[^a-z0-9]+/g, '') || 'conquerors')

  const params = new URLSearchParams()
  const cls = entry.ninjaStats?.classFilter || archetype.ascendancy.en
  if (cls) params.set('class', cls)
  const skills = entry.ninjaStats?.skillsFilter?.length
    ? entry.ninjaStats.skillsFilter
    : entry.stages[0]?.skillGroups[0]?.activeNameEn
      ? [entry.stages[0].skillGroups[0].activeNameEn]
      : []
  if (skills.length) params.set('skills', skills.join(','))

  const qs = params.toString()
  return `https://poe.ninja/poe2/builds/${encodeURIComponent(leagueSlug)}${qs ? `?${qs}` : ''}`
}

/** 将一个黄装槽转换为 CraftSimView 可直接加载的做装载荷 */
export function slotToCraftBridge(
  entry: BuildEntry,
  slot: BuildSlotItem,
  title: string
): CraftBridgePayload | null {
  if (slot.itemKind !== 'rare_craft' || !slot.baseCode || slot.craftTargets.length === 0) return null
  const targetKeys: string[] = []
  const rowTier: Record<string, number> = {}
  for (const t of slot.craftTargets) {
    if (!targetKeys.includes(t.modKey)) {
      targetKeys.push(t.modKey)
      rowTier[t.modKey] = t.tier
    }
  }
  return {
    sourceBuildId: entry.id,
    sourceBuildTitle: title,
    baseCode: slot.baseCode,
    category: slot.armourCat,
    itemLevel: slot.itemLevel ?? 82,
    targetKeys,
    rowTier
  }
}

/** 生成「开荒淘货正则」或「换界石避坑正则」的 RegexToolView 桥接载荷 */
export function buildToRegexBridge(
  entry: BuildEntry,
  archetype: BuildArchetype,
  stage: BuildStage,
  mode: 'starter' | 'avoid_maps',
  clientLang: 'en' | 'tw',
  title: string
): RegexBridgePayload {
  if (mode === 'avoid_maps') {
    const terms = archetype.avoidMapMods.map((m) => (clientLang === 'tw' ? m.regexTw : m.regexEn)).filter(Boolean)
    const texts = archetype.avoidMapMods.map((m) => (clientLang === 'tw' ? m.tw : m.en))
    return {
      sourceBuildId: entry.id,
      sourceBuildTitle: title,
      scene: 'waystone',
      label: `${title} · Avoid`,
      exclude: true,
      affixTexts: texts,
      rawTerms: terms
    }
  }
  const preset = stage.regexPreset
  const terms = preset?.terms?.length ? preset.terms : ['movement speed', 'maximum life']
  return {
    sourceBuildId: entry.id,
    sourceBuildTitle: title,
    scene: 'vendor',
    label: preset ? (clientLang === 'tw' ? preset.labelTw : preset.labelEn) : `${title} · Starter`,
    exclude: false,
    affixTexts: terms,
    rawTerms: terms
  }
}

/** 将 BD 的核心底材大类与核心暗金底材写入过滤器规则（build-gear / build-uniques），返回新配置（纯函数） */
export function applyBuildFilterHighlight(
  archetype: BuildArchetype,
  current: ItemFilterConfig
): { nextConfig: ItemFilterConfig; gearClasses: string[]; uniqueBases: string[] } {
  const validClasses = archetype.filterHints.baseClasses.filter((c) => Boolean(FILTER_CLASSES[c]))
  const uniqueBases = [...new Set(archetype.filterHints.uniqueBaseTypes.filter(Boolean))]
  const nextRules = { ...current.rules }

  if (validClasses.length > 0) {
    const conds: Cond[] = [
      { key: 'class', values: validClasses },
      { key: 'rarity', values: ['Normal', 'Magic', 'Rare'] },
      { key: 'itemLevel', op: '>=', value: 81 }
    ]
    nextRules['build-gear'] = {
      ...(nextRules['build-gear'] ?? {}),
      conds,
      cells: ['B', 'B', 'B', 'C']
    }
  }

  if (uniqueBases.length > 0) {
    const conds: Cond[] = [
      { key: 'rarity', values: ['Unique'] },
      { key: 'base', values: uniqueBases }
    ]
    nextRules['build-uniques'] = {
      ...(nextRules['build-uniques'] ?? {}),
      conds,
      cells: ['A', 'A', 'A', 'A']
    }
  }

  return {
    nextConfig: { ...current, rules: nextRules },
    gearClasses: validClasses,
    uniqueBases
  }
}

const KNOWN_ASCENDANCY_SLUGS = new Set([
  'deadeye', 'pathfinder', 'amazon', 'spirit_walker', 'ritualist',
  'assassin', 'infiltrator', 'martial_artist', 'invoker', 'acolyte_of_chayula',
  'infernalist', 'blood_mage', 'lich', 'abyssal_lich',
  'stormweaver', 'chronomancer', 'disciple_of_varashta',
  'titan', 'warbringer', 'smith_of_kitava',
  'master_at_arms', 'knight', 'tactician', 'witchhunter', 'gemling_legionnaire',
  'oracle', 'shaman'
])

const iconSlug = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, '_')

/** 基础职业头像路径（shared/assets/class-icons/<slug>.webp） */
export function buildClassIconPath(classCode: string): string {
  return `class-icons/${iconSlug(classCode)}.webp`
}

/** 升华头像路径（优先升华头像，未知升华回退基础职业头像） */
export function buildAscendancyIconPath(ascendancyEn: string, fallbackClass: string): string {
  const slug = iconSlug(ascendancyEn)
  return KNOWN_ASCENDANCY_SLUGS.has(slug) ? `class-icons/${slug}.webp` : buildClassIconPath(fallbackClass)
}
