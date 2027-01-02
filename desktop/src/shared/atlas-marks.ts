/**
 * 异界标记（异界 · 词缀高亮 + 岛屿传言注释）跨进程类型与纯逻辑。
 * 需求：doc/requirements/20260926-atlas-game-marks.md
 *
 * 数据分两层：
 *   - 游戏内容 + Pot 预设：game.db 的 atlas_mark_affix / expedition_rumour（管线 build-atlas-marks 生成）；
 *   - 玩家修改：settings.atlasMarks（关闭的预设、改过的下限、自定义词缀、传言评级与注释开关）。
 * 生效清单 = 预设（未关闭，下限取玩家值或预设值）+ 自定义。
 * author: wangjie
 */

import {
  countExpeditionPendingChanges,
  DEFAULT_EXPEDITION_MARKS,
  expeditionMarksEnabled,
  normalizeExpeditionMarks,
  type ExpeditionMarksConfig
} from './expedition-marks'
import { normalizeTroopIds, type TroopTier } from './troop-id'
import { ATLAS_MECHANICS } from './atlas-mechanics'
import { TIER_STYLE } from './filter/model'

export * from './expedition-marks'

/** 标记对象：换界石 / 碑牌（两者用不同的描述文件，分开标记）。 */
export type MarkTarget = 'waystone' | 'tablet'

/** 碑牌类别：common=所有碑牌共用的通用词缀；其余为各玩法碑牌的专属词缀。辐照碑牌只有通用词缀。 */
export type TabletKind =
  | 'common'
  | 'breach'
  | 'abyss'
  | 'ritual'
  | 'delirium'
  | 'temple'
  | 'overseer'
  | 'expedition'

/** 三语文本。 */
export interface TriText {
  en: string
  tw: string
  cn: string
}

/** 可标记词缀（按 对象 + 标记用 stat 聚合同一词缀的各阶）。 */
export interface AtlasMarkAffix {
  /** 唯一键：`${target}:${statId}`。 */
  key: string
  target: MarkTarget
  /** 标记用 stat（该词缀在描述文件里有可见规则的 stat）。 */
  statId: string
  /** 碑牌类别（换界石为空数组）。 */
  kinds: TabletKind[]
  gen: 'prefix' | 'suffix'
  /** 游戏词缀 Id（各阶）。 */
  modIds: string[]
  /** 标记 stat 的原始取值范围（各阶合并）；未知时为 null。模板不含 # 的开关类词缀也有范围，只是界面不提供数值条件。 */
  rangeMin: number | null
  rangeMax: number | null
  /** 词缀模板（数值写作 #），取自描述文件的规范规则行。 */
  text: TriText
  /** 是否为 Pot 预设。 */
  preset: boolean
  /** 预设的默认数值下限（显示值；null = 任意数值）。 */
  presetMin: number | null
  sort: number
  /** 原始值 ÷ 显示值（negate 为 -1、除以 100 为 100、毫秒转秒为 1000），同游戏内与编年史的显示。 */
  valueScale: number
}

/** 游戏内显示的取值范围（小在前）；数值下限同样用显示值。 */
export function displayRange(a: AtlasMarkAffix): [number, number] | null {
  if (a.rangeMin === null || a.rangeMax === null) return null
  const x = a.rangeMin / a.valueScale
  const y = a.rangeMax / a.valueScale
  return x <= y ? [x, y] : [y, x]
}

/** 传言评级（社区评级，玩家可改）。 */
export type RumourGrade = 'S+' | 'S' | 'A+' | 'A' | 'B+' | 'B' | 'C' | 'D'
/** 模板是否带数值（带 # 才提供数值条件）。 */
export function hasValue(a: AtlasMarkAffix): boolean {
  return a.text.en.includes('#')
}

export const RUMOUR_GRADES: RumourGrade[] = ['S+', 'S', 'A+', 'A', 'B+', 'B', 'C', 'D']

/** 高评级变色档位：该档及以上整条变色。 */
export type RumourColorFrom = 'S' | 'A' | 'B'

/** 探险日志岛屿传言 ↔ 地图。 */
export interface ExpeditionRumour {
  /** 区域 Id（worldareas.Id，跨赛季稳定键）。 */
  areaId: string
  rumour: TriText
  map: TriText
  /** 国服译名（搜索别名）。 */
  alias: string
  /** 预设评级。 */
  grade: RumourGrade
  sort: number
}

/** 异界过滤器可匹配的地图（game.db atlas_map）。 */
export interface AtlasMap {
  /** 区域 Id（worldareas.Id，如 MapRiverside）。 */
  areaId: string
  name: TriText
  alias?: string
  sort: number
}

/** 异界标记数据（game.db 读出，经 IPC 给 renderer）。 */
export interface AtlasMarksData {
  affixes: AtlasMarkAffix[]
  rumours: ExpeditionRumour[]
  maps: AtlasMap[]
}

/** PlayEffect 使用颜色名，异界材质用同档物品标签的 RGB 作色样。 */
export const BEAM_TIERS = ['S', 'A', 'B', 'C'] as const
export function filterBeamColor(tier: typeof BEAM_TIERS[number]): string {
  return '#' + TIER_STYLE[tier].bg.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')
}

export const DEFAULT_BEAM_COLORS = {
  hideout: filterBeamColor('S'),
  recruit: filterBeamColor('A'),
}

export function normalizeBeamColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && BEAM_TIERS.some((tier) => filterBeamColor(tier) === value.toLowerCase())
    ? value.toLowerCase()
    : fallback
}

export interface AtlasNavStaticPatchConfig {
  /** 为全部未完成玩家藏身处节点挂光柱 */
  hideoutBeam: boolean
  /** 为全部未完成招募据点挂光柱 */
  recruitBeam: boolean
  /** 仅在上次识别并选中的兵种据点常亮。与全部据点互斥。 */
  selectedRecruitBeam: boolean
  beamColors: typeof DEFAULT_BEAM_COLORS
  /** 为 endgameplayerhideoutrewards.datc64 中的 T0/T1 高价值奖励加亮色前缀 */
  highlightRewards: boolean
  /** 为 conquerorstrooptypes.datc64 中的收藏兵种加亮色前缀 */
  highlightTroops: boolean
}

export function normalizeAtlasStaticPatch(raw?: Partial<AtlasNavStaticPatchConfig>): AtlasNavStaticPatchConfig {
  const r = raw ?? {}
  const colors = r.beamColors
  return {
    hideoutBeam: !!r.hideoutBeam,
    recruitBeam: !!r.recruitBeam,
    selectedRecruitBeam: !r.recruitBeam && !!r.selectedRecruitBeam,
    beamColors: {
      hideout: normalizeBeamColor(colors?.hideout, DEFAULT_BEAM_COLORS.hideout),
      recruit: normalizeBeamColor(colors?.recruit, DEFAULT_BEAM_COLORS.recruit),
    },
    highlightRewards: !!r.highlightRewards,
    highlightTroops: !!r.highlightTroops
  }
}

export interface ConquerorsStaticPatchConfig extends AtlasNavStaticPatchConfig {
  recruitMinTier?: TroopTier
  beamTroops: string[]
  /** 同步自异界导航的收藏兵种基础 ID 列表 */
  starredTroops: string[]
  /** 同步自异界导航的额外 T0 藏身处奖励 ID */
  watchRewardIds: string[]
  /** 同步自异界导航的静音藏身处奖励 ID */
  muteRewardIds: string[]
}

export const DEFAULT_CONQUERORS_PATCH: ConquerorsStaticPatchConfig = {
  ...normalizeAtlasStaticPatch(),
  beamTroops: [],
  starredTroops: ['Vampire/ExecratusSpear'],
  watchRewardIds: [],
  muteRewardIds: []
}

export function normalizeConquerorsPatch(
  raw: Partial<ConquerorsStaticPatchConfig> | null | undefined
): ConquerorsStaticPatchConfig {
  const r = raw ?? {}
  return {
    ...normalizeAtlasStaticPatch(r),
    recruitMinTier: r.recruitMinTier === 'elite' || r.recruitMinTier === 'veteran' ? r.recruitMinTier : 'basic',
    beamTroops: r.selectedRecruitBeam && !r.recruitBeam && Array.isArray(r.beamTroops) ? normalizeTroopIds(r.beamTroops) : [],
    starredTroops: Array.isArray(r.starredTroops) ? normalizeTroopIds(r.starredTroops) : [...DEFAULT_CONQUERORS_PATCH.starredTroops],
    watchRewardIds: Array.isArray(r.watchRewardIds) ? [...new Set(r.watchRewardIds)] : [],
    muteRewardIds: Array.isArray(r.muteRewardIds) ? [...new Set(r.muteRewardIds)] : []
  }
}

export function conquerorsPatchEnabled(cfg: Partial<ConquerorsStaticPatchConfig> | null | undefined): boolean {
  if (!cfg) return false
  return !!cfg.hideoutBeam || !!cfg.recruitBeam || !!cfg.selectedRecruitBeam || !!cfg.highlightRewards || !!cfg.highlightTroops
}

/** 玩家的异界标记配置（settings.atlasMarks）。 */
export interface AtlasMarksConfig {
  /** 被关闭的预设（键为 AtlasMarkAffix.key）。 */
  presetOff: string[]
  /** 改过的预设下限；null = 任意数值。 */
  presetMin: Record<string, number | null>
  /** 自定义添加的词缀。 */
  custom: Record<string, { min: number | null; off?: boolean }>
  rumour: {
    /** 玩家改过的评级（区域 Id → 评级）。 */
    grades: Record<string, RumourGrade>
    /** 在传言后追加真实地图名。 */
    showMap: boolean
    /** 在地图名后追加评级。 */
    showGrade: boolean
    /** 高评级注释变色的档位；null = 不变色。 */
    colorFrom: RumourColorFrom | null
    /** 玩家的自定义备注（区域 Id → 备注），接在地图名后。 */
    notes: Record<string, string>
  }
  style: {
    /** 高价值词缀句末追加【高價】标签。 */
    withLabel: boolean
  }
  mapKeywords: string[]
  /** 旧规则没有文字时沿用地图原名。 */
  mapKeywordLabels?: Record<string, string>
  /** 探险纯原生提效补丁配置（石碑词缀/符文角标与未發現高亮/小地图与光柱/岛屿特性）。 */
  expedition?: ExpeditionMarksConfig
  /** 征服者 1.0 零内存纯 Bundles2 静态兜底补丁（藏身处/招募静态光柱与奖励/兵种文本着色）。 */
  conquerors?: ConquerorsStaticPatchConfig
}

export function normalizeMapKeywords(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const unique = new Map<string, string>()
  for (const term of raw) {
    if (typeof term !== 'string') continue
    for (const part of term.split(/[,，、;；|\r\n]+/)) {
      const value = part.trim()
      const key = value.normalize('NFKC').toLowerCase()
      if (key && !unique.has(key)) unique.set(key, value)
    }
  }
  return [...unique.values()]
}

export const MAP_LABEL_LIMIT = 40

export function cleanMapLabel(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return Array.from(raw.replace(/[<>{}]/gu, '').replace(/[\p{Cc}\s]+/gu, ' ').trim()).slice(0, MAP_LABEL_LIMIT).join('')
}

const foldKeyword = (v: string): string => v.normalize('NFKC').trim().toLowerCase()

function normalizeLabels(keywords: string[], raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const labels = new Map(Object.entries(raw).map(([key, text]) => [foldKeyword(key), cleanMapLabel(text)]))
  return Object.fromEntries(keywords.flatMap((key) => {
    const label = labels.get(foldKeyword(key))
    return label ? [[key, label]] : []
  }))
}

export interface MapFilterMatch {
  name: TriText
  label: string
}

/** 三语地图名按或匹配。全名优先，其次较长的关键词，同分用先添加的规则。 */
export function resolveMapFilters(
  maps: AtlasMap[], keywords: string[], rawLabels?: Record<string, string>
): Map<string, MapFilterMatch> {
  const keys = normalizeMapKeywords(keywords)
  const labels = normalizeLabels(keys, rawLabels)
  const terms = keys.map((key) => ({
    term: foldKeyword(key), label: Object.hasOwn(labels, key) ? labels[key] : ''
  })).sort((a, b) => b.term.length - a.term.length)
  const matches = new Map<string, MapFilterMatch>()
  if (!terms.length) return matches
  for (const { areaId, name, alias } of maps) {
    const names = Object.values(name).map(foldKeyword)
    if (alias) names.push(foldKeyword(alias))
    const rule = terms.find(({ term }) => names.includes(term)) ??
      terms.find(({ term }) => names.some((v) => v.includes(term)))
    if (rule) matches.set(areaId, { name, label: rule.label })
  }
  return matches
}

/** 异界玩法三语名与别名按或匹配（供自定义过滤实时高亮浮窗与小地图，并按探索缓存生成坐标掩码 3D 光柱与名牌）。 */
export function resolveMechanicFilters(
  keywords: string[], rawLabels?: Record<string, string>
): Map<string, MapFilterMatch> {
  const keys = normalizeMapKeywords(keywords)
  const labels = normalizeLabels(keys, rawLabels)
  const terms = keys.map((key) => ({
    term: foldKeyword(key), label: Object.hasOwn(labels, key) ? labels[key] : ''
  })).sort((a, b) => b.term.length - a.term.length)
  const matches = new Map<string, MapFilterMatch>()
  if (!terms.length) return matches
  for (const { id, name, aliases } of ATLAS_MECHANICS) {
    const names = [name.cn, name.tw, name.en, id, ...(aliases ?? [])].map(foldKeyword)
    const rule = terms.find(({ term }) => names.includes(term)) ??
      terms.find(({ term }) => names.some((v) => v.includes(term)))
    if (rule) matches.set(id, { name, label: rule.label })
  }
  return matches
}

export function keywordAreas(maps: AtlasMap[], keywords: string[]): Set<string> {
  return new Set(resolveMapFilters(maps, keywords).keys())
}

export const DEFAULT_ATLAS_MARKS: AtlasMarksConfig = {
  presetOff: [],
  presetMin: {},
  custom: {},
  rumour: { grades: {}, showMap: true, showGrade: true, colorFrom: 'A', notes: {} },
  style: { withLabel: true },
  mapKeywords: [],
  mapKeywordLabels: {},
  expedition: DEFAULT_EXPEDITION_MARKS,
  conquerors: DEFAULT_CONQUERORS_PATCH
}

/** 旧持久化或缺字段时补齐默认值。 */
export function normalizeAtlasMarks(raw: Partial<AtlasMarksConfig> | null | undefined): AtlasMarksConfig {
  const r = raw ?? {}
  const mapKeywords = normalizeMapKeywords(r.mapKeywords)
  return {
    presetOff: r.presetOff ?? [],
    presetMin: r.presetMin ?? {},
    custom: r.custom ?? {},
    rumour: { ...DEFAULT_ATLAS_MARKS.rumour, ...(r.rumour ?? {}) },
    style: { ...DEFAULT_ATLAS_MARKS.style, ...(r.style ?? {}) },
    mapKeywords,
    mapKeywordLabels: normalizeLabels(mapKeywords, r.mapKeywordLabels),
    expedition: normalizeExpeditionMarks(r.expedition),
    conquerors: normalizeConquerorsPatch(r.conquerors)
  }
}

/** 一条生效的词缀标记。 */
export interface ResolvedMark {
  key: string
  target: MarkTarget
  statId: string
  /** 数值下限（原始值，已由显示值换算）；null = 任意数值。 */
  min: number | null
  /** 词缀的取值范围（各阶合并）；null = 未知。标记时只改覆盖该范围的规则。 */
  range: [number, number] | null
}

const rangeOf = (a: AtlasMarkAffix): [number, number] | null =>
  a.rangeMin === null || a.rangeMax === null ? null : [a.rangeMin, a.rangeMax]

/** 显示值下限 → 原始值（负值词缀在描述文件里按「至少降低」处理）。 */
const rawMin = (a: AtlasMarkAffix, min: number | null): number | null => (min === null ? null : min * a.valueScale)

/** 生效的词缀标记清单：未关闭的预设 + 未关闭的自定义（池里已不存在的自定义词缀跳过）。 */
export function resolveMarks(affixes: AtlasMarkAffix[], config: AtlasMarksConfig): ResolvedMark[] {
  const off = new Set(config.presetOff)
  const out: ResolvedMark[] = []
  for (const a of affixes) {
    if (a.preset) {
      if (off.has(a.key)) continue
      const min = a.key in config.presetMin ? config.presetMin[a.key] : a.presetMin
      out.push({ key: a.key, target: a.target, statId: a.statId, min: rawMin(a, min), range: rangeOf(a) })
    } else {
      const c = config.custom[a.key]
      if (!c || c.off) continue
      out.push({ key: a.key, target: a.target, statId: a.statId, min: rawMin(a, c.min), range: rangeOf(a) })
    }
  }
  return out
}

/** 传言的生效评级（玩家改过的优先）。 */
export function rumourGrade(r: ExpeditionRumour, config: AtlasMarksConfig): RumourGrade {
  return config.rumour.grades[r.areaId] ?? r.grade
}

/** 评级是否达到变色档位（S 档含 S+，A 档含 A+ 及以上，依此类推）。 */
export function gradeReaches(grade: RumourGrade, from: RumourColorFrom | null): boolean {
  if (!from) return false
  const rank = (g: string): number => ['S', 'A', 'B', 'C', 'D'].indexOf(g[0])
  return rank(grade) <= rank(from)
}

// 游戏选项只容纳约 14 个全宽字。先保留评级、地图和特性，最后排个人备注。
function rumourWidth(str: string): number {
  return str.replace(/[^\x00-\x7f]/gu, 'xx').length
}

function fitRumour(value: string, budget: number): string {
  if (rumourWidth(value) <= budget) return value
  let result = ''
  for (const c of value) {
    budget -= rumourWidth(c)
    if (budget < 2) break
    result += c
  }
  return result ? result + '…' : ''
}

export function annotateRumourText(
  text: string,
  mapName: string,
  grade: RumourGrade,
  config: AtlasMarksConfig,
  remark = '',
  trait = ''
): { text: string; note: string; highlight: boolean } {
  const name = config.rumour.showMap ? mapName : ''
  const gradeText = config.rumour.showGrade ? grade : ''
  const detail = config.expedition?.rumourShowTraits ? trait.trim() : ''
  const budget = 28
  const head = fitRumour(gradeText + name, detail ? budget - 9 : budget)
  const room = budget - rumourWidth(head) - (head ? 3 : 2)
  const compact = rumourWidth(detail) > room
    ? detail.replace(/(?:符文石[陣阵]|[（(].+[）)]| Boss$)/g, '').replace(/硫酸石[筍笋]·卡[魯鲁]/, '硫酸·')
    : detail
  const tag = fitRumour(compact, room)
  const core = [head, tag && '[' + tag + ']'].filter(Boolean).join(' ')
  const extra = fitRumour(remark.trim(), budget - rumourWidth(core) - (core ? 1 : 0))
  const note = [core, extra].filter(Boolean).join(' ')
  // 未显示地图名时保留传言以区分同档岛屿。
  const original = !name && note ? fitRumour(text, budget - rumourWidth(note) - 1) : ''
  return {
    text: note ? [note, original].filter(Boolean).join(' ') : text,
    note,
    highlight: note !== '' && gradeReaches(grade, config.rumour.colorFrom)
  }
}

/** 是否需要注释岛屿传言。 */
export function rumourEnabled(config: AtlasMarksConfig): boolean {
  const r = config.rumour
  return (
    r.showMap ||
    r.showGrade ||
    r.colorFrom !== null ||
    !!config.expedition?.rumourShowTraits ||
    Object.values(r.notes).some((n) => n.trim())
  )
}

/** 是否设置了地图关键词。 */
export function mapMarksEnabled(config: AtlasMarksConfig): boolean {
  return config.mapKeywords.length > 0
}

/** 配置里是否有任何需要写入游戏的改动。 */
export function anyAtlasMarks(affixes: AtlasMarkAffix[], config: AtlasMarksConfig): boolean {
  return (
    resolveMarks(affixes, config).length > 0 ||
    rumourEnabled(config) ||
    mapMarksEnabled(config) ||
    expeditionMarksEnabled(normalizeExpeditionMarks(config.expedition)) ||
    conquerorsPatchEnabled(normalizeConquerorsPatch(config.conquerors))
  )
}

/** 第 3 版支持自定义地图名牌，并按最低品级构建招募光柱。 */
const ATLAS_BEAM_VERSION = 3
const REMNANT_ICON_VERSION = 3

/** 上次应用时实际写入游戏的内容。预设数据或光柱模型更新后据此判断是否需要重新应用。 */
export interface AppliedAtlasSnapshot {
  beamVersion?: number
  remnantIconVersion?: number
  /** 实际生成的招募光柱坐标，供导航页提示新发现的招募点。 */
  recruitKeys?: string[]
  /** 实际生成的异界玩法坐标掩码光柱坐标，供过滤器页提示新发现的玩法点。 */
  mechanicKeys?: string[]
  marks: ResolvedMark[]
  grades: Record<string, RumourGrade>
}

/** 按当前数据生成应用快照。 */
export function atlasSnapshot(data: AtlasMarksData, config: AtlasMarksConfig, remnantIconsBuilt = true): AppliedAtlasSnapshot {
  const hasMechs = resolveMechanicFilters(config.mapKeywords, config.mapKeywordLabels).size > 0
  return {
    beamVersion: ATLAS_BEAM_VERSION,
    remnantIconVersion: remnantIconsBuilt && config.expedition?.minimap.boostIcons ? REMNANT_ICON_VERSION : undefined,
    ...(hasMechs ? { mechanicKeys: [] } : {}),
    marks: resolveMarks(data.affixes, config),
    grades: Object.fromEntries(data.rumours.map((r) => [r.areaId, rumourGrade(r, config)]))
  }
}

const markSig = (m: ResolvedMark): string => JSON.stringify([m.statId, m.min, m.range])

/**
 * 编辑态与上次应用之间的改动项数（「{n} 项改动未应用」）。
 * 词缀按生效键比较（新增、移除、下限或取值范围变化各算一项），传言评级按区域比较，注释开关与标签样式各算一项。
 * 有应用快照时与快照比较，预设数据更新（新增预设、下限或评级变化）也算改动；旧记录没有快照时按当前数据推算。
 */
export function countPendingChanges(
  data: AtlasMarksData,
  current: AtlasMarksConfig,
  applied: AtlasMarksConfig | null,
  snapshot?: AppliedAtlasSnapshot | null
): number {
  const base = applied ? normalizeAtlasMarks(applied) : null
  const cur = new Map(resolveMarks(data.affixes, current).map((m) => [m.key, markSig(m)]))
  const prevMarks = base ? (snapshot?.marks ?? resolveMarks(data.affixes, base)) : []
  const prev = new Map(prevMarks.map((m) => [m.key, markSig(m)]))
  let n = 0
  for (const [k, v] of cur) if (!prev.has(k) || prev.get(k) !== v) n++
  for (const k of prev.keys()) if (!cur.has(k)) n++
  const prevRumour = base?.rumour ?? { grades: {}, showMap: false, showGrade: false, colorFrom: null, notes: {} }
  const rumourOn = rumourEnabled(current)
  const rumourWasOn = base ? rumourEnabled(base) : false
  if (rumourOn || rumourWasOn) {
    for (const r of data.rumours) {
      const a = current.rumour.grades[r.areaId] ?? r.grade
      const b = snapshot?.grades[r.areaId] ?? prevRumour.grades[r.areaId] ?? r.grade
      if (a !== b) n++
      if ((current.rumour.notes[r.areaId] ?? '').trim() !== (prevRumour.notes?.[r.areaId] ?? '').trim()) n++
    }
    if (current.rumour.showMap !== prevRumour.showMap) n++
    if (current.rumour.showGrade !== prevRumour.showGrade) n++
    if (current.rumour.colorFrom !== prevRumour.colorFrom) n++
  }
  if (base && current.style.withLabel !== base.style.withLabel && cur.size > 0) n++
  n += countExpeditionPendingChanges(
    normalizeExpeditionMarks(current.expedition),
    base ? normalizeExpeditionMarks(base.expedition) : null
  )
  // 同一张地图或同一玩法由多个关键词命中时各只计算一次。
  const prevAreas = resolveMapFilters(data.maps, base?.mapKeywords ?? [], base?.mapKeywordLabels)
  const nextAreas = resolveMapFilters(data.maps, current.mapKeywords, current.mapKeywordLabels)
  for (const id of new Set([...prevAreas.keys(), ...nextAreas.keys()])) {
    if (prevAreas.get(id)?.label !== nextAreas.get(id)?.label) n++
  }
  const prevMechs = resolveMechanicFilters(base?.mapKeywords ?? [], base?.mapKeywordLabels)
  const nextMechs = resolveMechanicFilters(current.mapKeywords, current.mapKeywordLabels)
  for (const id of new Set([...prevMechs.keys(), ...nextMechs.keys()])) {
    if (prevMechs.get(id)?.label !== nextMechs.get(id)?.label) n++
  }
  // 已有玩法关键词但上次补丁尚未构建玩法坐标掩码光柱（旧快照缺 mechanicKeys）时提醒重新应用一次。
  if (base && !n && nextMechs.size > 0 && !Array.isArray(snapshot?.mechanicKeys)) n++
  // 旧补丁含有已移除的资源，下一次应用应从基线清掉它们。
  if (applied && !Array.isArray(applied.mapKeywords)) n++
  const curConq = normalizeConquerorsPatch(current.conquerors)
  const prevConq = base ? normalizeConquerorsPatch(base.conquerors) : DEFAULT_CONQUERORS_PATCH
  // 招募模式互斥。从全部切到指定兵种只计一项。
  if (curConq.recruitBeam !== prevConq.recruitBeam || curConq.selectedRecruitBeam !== prevConq.selectedRecruitBeam ||
      (curConq.selectedRecruitBeam && curConq.recruitMinTier !== prevConq.recruitMinTier) ||
      ((curConq.recruitBeam || curConq.selectedRecruitBeam) && curConq.beamColors.recruit !== prevConq.beamColors.recruit) ||
      JSON.stringify([...curConq.beamTroops].sort()) !== JSON.stringify([...prevConq.beamTroops].sort())) n++
  if (curConq.hideoutBeam !== prevConq.hideoutBeam ||
      (curConq.hideoutBeam && curConq.beamColors.hideout !== prevConq.beamColors.hideout)) n++
  if (curConq.highlightRewards !== prevConq.highlightRewards) n++
  if (curConq.highlightTroops !== prevConq.highlightTroops) n++
  if (
    curConq.highlightTroops &&
    prevConq.highlightTroops &&
    JSON.stringify([...curConq.starredTroops].sort()) !== JSON.stringify([...prevConq.starredTroops].sort())
  ) {
    n++
  }
  if (
    curConq.highlightRewards &&
    prevConq.highlightRewards &&
    (JSON.stringify([...curConq.watchRewardIds].sort()) !== JSON.stringify([...prevConq.watchRewardIds].sort()) ||
      JSON.stringify([...curConq.muteRewardIds].sort()) !== JSON.stringify([...prevConq.muteRewardIds].sort()))
  ) {
    n++
  }
  // 全量应用会一起重建光柱。已有待应用项时无需再为旧模型加一项。
  const hadBeam = prevAreas.size > 0 || (prevMechs.size > 0 && !!snapshot?.mechanicKeys?.length) ||
    prevConq.hideoutBeam || prevConq.recruitBeam ||
    (prevConq.selectedRecruitBeam && !!snapshot?.recruitKeys?.length)
  if (base && !n && hadBeam && snapshot?.beamVersion !== ATLAS_BEAM_VERSION) n++
  if (base && !n && current.expedition?.minimap.boostIcons && snapshot?.remnantIconVersion !== REMNANT_ICON_VERSION) n++
  return n
}
