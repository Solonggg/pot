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
import { normalizeTroopIds } from './troop-id'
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

/** 异界地图页可标记的普通地图（game.db atlas_map）。 */
export interface AtlasMap {
  /** 区域 Id（worldareas.Id，如 MapRiverside）。 */
  areaId: string
  name: TriText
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
  search: filterBeamColor('C'),
  map: filterBeamColor('B')
}

export function normalizeBeamColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) && value !== '#000000'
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
  searchBeam: boolean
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
    // 旧版任一开关都会附带搜索光柱。新配置中允许独立关闭。
    searchBeam: r.searchBeam ?? !!(r.hideoutBeam || r.recruitBeam || r.highlightRewards || r.highlightTroops),
    beamColors: {
      hideout: normalizeBeamColor(colors?.hideout, DEFAULT_BEAM_COLORS.hideout),
      recruit: normalizeBeamColor(colors?.recruit, DEFAULT_BEAM_COLORS.recruit),
      search: normalizeBeamColor(colors?.search, DEFAULT_BEAM_COLORS.search),
      map: normalizeBeamColor(colors?.map, DEFAULT_BEAM_COLORS.map)
    },
    highlightRewards: !!r.highlightRewards,
    highlightTroops: !!r.highlightTroops
  }
}

export interface ConquerorsStaticPatchConfig extends AtlasNavStaticPatchConfig {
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
    beamTroops: r.selectedRecruitBeam && !r.recruitBeam && Array.isArray(r.beamTroops) ? normalizeTroopIds(r.beamTroops) : [],
    starredTroops: Array.isArray(r.starredTroops) ? normalizeTroopIds(r.starredTroops) : [...DEFAULT_CONQUERORS_PATCH.starredTroops],
    watchRewardIds: Array.isArray(r.watchRewardIds) ? [...new Set(r.watchRewardIds)] : [],
    muteRewardIds: Array.isArray(r.muteRewardIds) ? [...new Set(r.muteRewardIds)] : []
  }
}

export function conquerorsPatchEnabled(cfg: Partial<ConquerorsStaticPatchConfig> | null | undefined): boolean {
  if (!cfg) return false
  return !!cfg.hideoutBeam || !!cfg.recruitBeam || !!cfg.selectedRecruitBeam || !!cfg.searchBeam || !!cfg.highlightRewards || !!cfg.highlightTroops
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
  /** 重点地图（区域 Id → 标记）：未完成时加光柱，提示框标题变色并显示备注。 */
  maps: Record<string, MapMark>
  /** 探险纯原生提效补丁配置（石碑词缀/符文角标与未發現高亮/小地图与光柱/岛屿特性）。 */
  expedition?: ExpeditionMarksConfig
  /** 征服者 1.0 零内存纯 Bundles2 静态兜底补丁（藏身处/招募静态光柱与奖励/兵种文本着色）。 */
  conquerors?: ConquerorsStaticPatchConfig
}

/** 一张重点地图的标记。 */
export interface MapMark {
  /** 未完成时显示光柱。 */
  beam: boolean
  /** 接在地图名后的备注（「★地图名 备注」）；空串 = 不加。 */
  note: string
}

export const DEFAULT_ATLAS_MARKS: AtlasMarksConfig = {
  presetOff: [],
  presetMin: {},
  custom: {},
  rumour: { grades: {}, showMap: true, showGrade: true, colorFrom: 'A', notes: {} },
  style: { withLabel: true },
  maps: {},
  expedition: DEFAULT_EXPEDITION_MARKS,
  conquerors: DEFAULT_CONQUERORS_PATCH
}

/** 旧持久化或缺字段时补齐默认值。 */
export function normalizeAtlasMarks(raw: Partial<AtlasMarksConfig> | null | undefined): AtlasMarksConfig {
  const r = raw ?? {}
  return {
    presetOff: r.presetOff ?? [],
    presetMin: r.presetMin ?? {},
    custom: r.custom ?? {},
    rumour: { ...DEFAULT_ATLAS_MARKS.rumour, ...(r.rumour ?? {}) },
    style: { ...DEFAULT_ATLAS_MARKS.style, ...(r.style ?? {}) },
    maps: r.maps ?? {},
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

/**
 * 传言注释文本（界面预览与游戏补丁共用）：原文后追加「评级地图名 备注」，如「殞落群星…… S+殞空荒原 boss戰」；
 * note 为追加部分，highlight = 达到变色档位（只给 note 变色，传言原文不变）。
 */
export function annotateRumourText(
  text: string,
  mapName: string,
  grade: RumourGrade,
  config: AtlasMarksConfig,
  remark = '',
  trait = ''
): { text: string; note: string; highlight: boolean } {
  const head = (config.rumour.showGrade ? grade : '') + (config.rumour.showMap ? mapName : '')
  const traitTag = config.expedition?.rumourShowTraits && trait.trim() ? `[${trait.trim()}]` : ''
  const note = [head, traitTag, remark.trim()].filter(Boolean).join(' ')
  return {
    text: note ? `${text} ${note}` : text,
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

/** 是否有需要写入游戏的重点地图。 */
export function mapMarksEnabled(config: AtlasMarksConfig): boolean {
  return Object.keys(config.maps).length > 0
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

/** 上次应用时实际写入游戏的内容：生效标记与各区域传言的生效评级。预设数据更新后据此判断是否需要重新应用。 */
export interface AppliedAtlasSnapshot {
  /** 实际生成的招募光柱坐标，供导航页提示新发现的招募点。 */
  recruitKeys?: string[]
  marks: ResolvedMark[]
  grades: Record<string, RumourGrade>
}

/** 按当前数据生成应用快照。 */
export function atlasSnapshot(data: AtlasMarksData, config: AtlasMarksConfig): AppliedAtlasSnapshot {
  return {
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
  const base = applied ?? null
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
  // 重点地图：新增、移除、光柱或备注变化各算一项
  const prevMaps = base?.maps ?? {}
  for (const id of new Set([...Object.keys(current.maps), ...Object.keys(prevMaps)])) {
    if (JSON.stringify(current.maps[id] ?? null) !== JSON.stringify(prevMaps[id] ?? null)) n++
  }
  n += countExpeditionPendingChanges(
    normalizeExpeditionMarks(current.expedition),
    base ? normalizeExpeditionMarks(base.expedition) : null
  )
  const curConq = normalizeConquerorsPatch(current.conquerors)
  const prevConq = base ? normalizeConquerorsPatch(base.conquerors) : DEFAULT_CONQUERORS_PATCH
  // 招募模式互斥。从全部切到指定兵种只计一项。
  if (curConq.recruitBeam !== prevConq.recruitBeam || curConq.selectedRecruitBeam !== prevConq.selectedRecruitBeam ||
      ((curConq.recruitBeam || curConq.selectedRecruitBeam) && curConq.beamColors.recruit !== prevConq.beamColors.recruit) ||
      JSON.stringify([...curConq.beamTroops].sort()) !== JSON.stringify([...prevConq.beamTroops].sort())) n++
  for (const kind of ['hideout', 'search'] as const) {
    const key = `${kind}Beam` as const
    if (curConq[key] !== prevConq[key] || (curConq[key] && curConq.beamColors[kind] !== prevConq.beamColors[kind])) n++
  }
  if (Object.values(current.maps).some((mark) => mark.beam) && curConq.beamColors.map !== prevConq.beamColors.map) n++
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
  return n
}
