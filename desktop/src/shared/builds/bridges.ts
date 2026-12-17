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
  PassiveTreeData,
  RegexBridgePayload
} from './types'

/** 根据联盟、升华与核心技能构造精确的 poe.ninja/poe2/builds 过滤链接 */
export function buildNinjaUrl(entry: BuildEntry, archetype: BuildArchetype, activeLeague?: string): string {
  const leagueSlug =
    entry.ninjaStats?.leagueSlug ||
    (entry.track === 'standard'
      ? 'standard'
      : (activeLeague || entry.leagueId || 'conquerorsofwraeclast').toLowerCase().replace(/[^a-z0-9]+/g, '') ||
        'conquerorsofwraeclast')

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

/** PoE2 1.0 全部 13 种项链涂油情绪液三语译名 */
const EMOTION_LABELS: Record<string, { en: string; cn: string; tw: string }> = {
  DilutedLiquidIre: { en: 'Diluted Ire', cn: '稀释愤怒', tw: '稀釋憤怒' },
  DilutedLiquidGuilt: { en: 'Diluted Guilt', cn: '稀释愧疚', tw: '稀釋愧疚' },
  DilutedLiquidGreed: { en: 'Diluted Greed', cn: '稀释贪婪', tw: '稀釋貪婪' },
  LiquidParanoia: { en: 'Paranoia', cn: '偏执', tw: '偏執' },
  LiquidEnvy: { en: 'Envy', cn: '嫉妒', tw: '嫉妒' },
  LiquidDisgust: { en: 'Disgust', cn: '厌恶', tw: '厭惡' },
  LiquidDespair: { en: 'Despair', cn: '绝望', tw: '絕望' },
  PotentLiquidContempt: { en: 'Potent Contempt', cn: '强效轻蔑', tw: '強效輕蔑' },
  PotentLiquidFerocity: { en: 'Potent Ferocity', cn: '强效凶猛', tw: '強效兇猛' },
  PotentLiquidMelancholy: { en: 'Potent Melancholy', cn: '强效忧郁', tw: '強效憂鬱' },
  ConcentratedLiquidSuffering: { en: 'Concentrated Suffering', cn: '浓缩痛苦', tw: '濃縮痛苦' },
  ConcentratedLiquidFear: { en: 'Concentrated Fear', cn: '浓缩恐惧', tw: '濃縮恐懼' },
  ConcentratedLiquidIsolation: { en: 'Concentrated Isolation', cn: '浓缩孤独', tw: '濃縮孤獨' }
}

export function formatAnointEmotion(code: string, lang: 'en' | 'cn' | 'tw'): string {
  const hit = EMOTION_LABELS[code]
  if (hit) return hit[lang]
  return code.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\bLiquid\s*/g, '')
}

/** 汇总已点天赋节点的同模板数值词条（供天赋树「属性汇总」抽屉使用） */
export function summarizePassiveStats(
  tree: PassiveTreeData,
  nodeIds: number[],
  lang: 'en' | 'cn' | 'tw'
): string[] {
  const buckets = new Map<string, { template: string; values: number[]; count: number }>()
  const unique = new Set(nodeIds)
  for (const id of unique) {
    const node = tree.nodes[id]
    if (!node) continue
    const lines = lang === 'en' ? node.statsEn : lang === 'tw' ? node.statsTw : node.statsCn
    for (const raw of lines) {
      const line = raw.trim()
      if (!line) continue
      const nums: number[] = []
      const tmpl = line.replace(/[+-]?\d+(?:\.\d+)?/g, (m) => {
        nums.push(Number(m))
        return '#'
      })
      const existing = buckets.get(tmpl)
      if (!existing) {
        buckets.set(tmpl, { template: tmpl, values: nums, count: 1 })
      } else {
        existing.count += 1
        if (nums.length === existing.values.length) {
          for (let i = 0; i < nums.length; i++) existing.values[i] += nums[i]
        }
      }
    }
  }
  const out: Array<{ text: string; weight: number }> = []
  for (const b of buckets.values()) {
    let idx = 0
    const text = b.template.replace(/#/g, () => {
      const v = b.values[idx++]
      if (v === undefined) return '#'
      return Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10)
    })
    out.push({ text, weight: b.values[0] ? Math.abs(b.values[0]) + b.count * 20 : b.count })
  }
  out.sort((a, b) => b.weight - a.weight)
  return out.map((x) => x.text)
}
