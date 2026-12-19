/**
 * 热门 Build 模块领域类型（双轨 Standard/Season × 双阶段 开荒/后期 × 生态联动契约）
 * 与 game.db Schema v6 四表（build_archetype / build_entry / build_stage / build_slot_item）一一对应。
 * author: wangjie
 */

export type BuildTrack = 'standard' | 'season'
export type BuildStatus = 'active' | 'needs_update' | 'archived'
export type BuildStageScope = 'starter' | 'endgame' | 'both'
export type BuildTransitionType = 'direct' | 'pivot' | 'endgame_only'
export type BuildStageKey = 'leveling' | 'starter' | 'endgame_budget' | 'endgame_bis'
export type BuildSlotKey =
  | 'weapon1'
  | 'offhand'
  | 'weapon2'
  | 'offhand2'
  | 'helm'
  | 'body'
  | 'gloves'
  | 'boots'
  | 'amulet'
  | 'ring1'
  | 'ring2'
  | 'belt'
  | 'jewel'
  | 'flask'

export interface BuildTriText {
  en: string
  cn: string
  tw: string
}

export interface BuildAvoidMapMod {
  en: string
  cn: string
  tw: string
  regexEn: string
  regexTw: string
}

export interface BuildFilterHints {
  baseClasses: string[]
  armourDefences: string[]
  uniqueNames: string[]
  uniqueBaseTypes: string[]
}

export interface BuildArchetype {
  id: string
  slug: string
  name: BuildTriText
  classCode: string
  ascendancy: BuildTriText
  mainSkillId: number | null
  playstyleTags: string[]
  damageTypes: string[]
  defenceLayers: string[]
  summary: BuildTriText
  mechanics: BuildTriText[]
  avoidMapMods: BuildAvoidMapMod[]
  filterHints: BuildFilterHints
  introducedVersion: string
  sort: number
  searchKey: string
}

export interface BuildRatings {
  starter: number
  clear: number
  boss: number
  tank: number
}

export interface BuildNinjaStats {
  sharePct: number
  charCount: number
  snapshot: 'day1_3' | 'week1' | 'week2_plus'
  verifiedAt: string
  hcViable: boolean
  ssfViable: boolean
  leagueSlug: string
  classFilter: string
  skillsFilter: string[]
}

export type BuildPatchChangeKind = 'buff' | 'nerf' | 'rework' | 'new_item' | 'new_gem' | 'swap'

export interface BuildPatchDelta {
  fromVersion: string
  summaryEn: string
  summaryCn: string
  summaryTw: string
  changes: Array<{
    kind: BuildPatchChangeKind
    en: string
    cn: string
    tw: string
  }>
}

export interface BuildSkillGroup {
  role: 'main' | 'secondary' | 'spirit' | 'curse' | 'movement' | 'utility'
  labelEn: string
  labelCn: string
  labelTw: string
  levelStep?: string | null
  activeItemId: number | null
  activeNameEn: string
  supportItemIds: number[]
  supportNamesEn: string[]
  noteEn?: string | null
  noteCn?: string | null
  noteTw?: string | null
}

export interface BuildRegexPreset {
  mode: 'vendor' | 'waystone'
  terms: string[]
  labelEn: string
  labelCn: string
  labelTw: string
  rawRegex?: string
}

export interface BuildCraftTarget {
  modKey: string
  statId: string | null
  family: string
  gen: 'prefix' | 'suffix'
  tier: number
  labelEn: string
  labelCn: string
  labelTw: string
}

export interface BuildSlotItem {
  id: string
  stageId: string
  sort: number
  slot: BuildSlotKey
  itemKind: 'unique' | 'rare_craft'
  itemId: number | null
  isRequired: boolean
  baseCode: string | null
  armourCat: string | null
  itemLevel: number | null
  craftTargets: BuildCraftTarget[]
  note: BuildTriText | null
}

export type PassiveNodeKind =
  | 'small'
  | 'notable'
  | 'keystone'
  | 'jewel'
  | 'class_start'
  | 'asc_start'
  | 'asc_small'
  | 'asc_notable'
  | 'mastery'

export interface PassiveNode {
  skill: number
  kind: PassiveNodeKind
  ascendancyId: string | null
  ascendancyName: string | null
  x: number
  y: number
  icon?: string | null
  isBlighted?: boolean
  linkedSkills?: number[] | null
  name: BuildTriText
  statsEn: string[]
  statsCn: string[]
  statsTw: string[]
  recipe: string[] | null
  searchKey: string
}

/** 拓扑连线：[a, b] 为直线，[a, b, arcCx, arcCy] 为官方精确圆弧连线（圆心 arcCx, arcCy） */
export type PassiveEdge = [number, number] | [number, number, number, number]

export interface PassiveTreeData {
  version: string
  nodes: Record<number, PassiveNode>
  edges: PassiveEdge[]
}

export interface BuildStagePassiveMeta {
  classStart: number
  ascStart: number
  ascendancyId: string
  anointSkill: number | null
  coreNotables: number[]
  weaponSet1: number[]
  weaponSet2: number[]
  jewelNotes: BuildTriText[]
}

export interface BuildStage {
  id: string
  buildId: string
  stageKey: BuildStageKey
  sort: number
  title: BuildTriText
  levelRange: string
  ascendancyOrder: string[]
  keystones: string[]
  skillGroups: BuildSkillGroup[]
  regexPreset: BuildRegexPreset | null
  passiveNodes: number[]
  ascendancyNodes: number[]
  passiveMeta: BuildStagePassiveMeta | null
  notes: BuildTriText
  slots: BuildSlotItem[]
}

export interface BuildEntry {
  id: string
  archetypeId: string
  track: BuildTrack
  leagueId: string | null
  gameVersion: string
  status: BuildStatus
  stageScope: BuildStageScope
  transitionType: BuildTransitionType
  title: BuildTriText
  mainSkillId: number | null
  ratings: BuildRatings
  ninjaStats: BuildNinjaStats | null
  patchDelta: BuildPatchDelta | null
  transitionNote: BuildTriText | null
  pobCode: string | null
  ingameBuildJson: string | null
  sort: number
  updatedAt: string
  searchKey: string
  stages: BuildStage[]
}

/** 预连接宝石元信息（供图标、颜色与悬停官方三语 tooltip 零延迟展示） */
export interface BuildGemInfo {
  id: number
  nameEn: string
  nameCn: string | null
  nameTw: string | null
  icon: string | null
  gemKind: 'active' | 'support' | 'lineage' | 'meta'
  attr: string
  color: string | null
  ttEn: string | null
  ttCn: string | null
  ttTw: string | null
}

/** 预连接暗金元信息（供图标、底材与悬停官方三语 tooltip 零延迟展示） */
export interface BuildUniqueInfo {
  id: number
  nameEn: string
  nameCn: string | null
  nameTw: string | null
  baseEn: string | null
  baseCn: string | null
  baseTw: string | null
  icon: string | null
  grp: string
  ttEn: string | null
  ttCn: string | null
  ttTw: string | null
}

export interface BuildsCatalog {
  archetypes: BuildArchetype[]
  entries: BuildEntry[]
  gems: Record<number, BuildGemInfo>
  uniques: Record<number, BuildUniqueInfo>
  passiveTree: PassiveTreeData
}

/** 实时暗金物价映射（来自本地 poe2scout 缓存，按小写 nameEn 索引） */
export interface BuildUniquePriceEntry {
  nameEn: string
  priceEx: number
  quantity: number | null
  history: number[]
}

export interface BuildPriceIndex {
  league: string
  syncedAt: string | null
  divinePrice: number
  byNameLower: Record<string, BuildUniquePriceEntry>
}

export interface BuildStageCostSummary {
  requiredEx: number
  requiredDiv: number
  optionalEx: number
  optionalDiv: number
  totalEx: number
  totalDiv: number
  pricedCount: number
  missingCount: number
  bySlotId: Record<string, { priceEx: number; priceDiv: number; quantity: number | null }>
  mostExpensive: { slotId: string; nameEn: string; priceEx: number; priceDiv: number } | null
}

/** 用户个人导入的 PoB2 / .build 条目（存放在 userData/builds-user.json） */
export interface PersonalBuildEntry {
  id: string
  source: 'pob2' | 'pobbin' | 'ingame'
  sourceRef?: string
  name: string
  className: string
  ascendancy: string
  level: number
  notes: string
  skillGroups: Array<{
    label: string
    enabled: boolean
    activeName: string
    activeItemId: number | null
    supports: Array<{ name: string; itemId: number | null }>
  }>
  uniqueNames: Array<{ slot: string; name: string; baseType?: string; itemId: number | null }>
  passiveNodeIds: string[]
  rawPobCode?: string
  importedAt: string
}

export interface BuildUserState {
  favorites: string[]
  /** key: `${buildId}:${checkKey}` */
  checklist: Record<string, boolean>
  personalBuilds: PersonalBuildEntry[]
}

export const DEFAULT_BUILD_USER_STATE: BuildUserState = {
  favorites: [],
  checklist: {},
  personalBuilds: []
}

/** 跨视图桥接载荷：黄装槽 → 模拟做装 */
export interface CraftBridgePayload {
  sourceBuildId: string
  sourceBuildTitle: string
  baseCode: string
  category: string | null
  itemLevel: number
  targetKeys: string[]
  rowTier: Record<string, number>
}

/** 跨视图桥接载荷：开荒淘货 / 地图避坑 → 正则工具 */
export interface RegexBridgePayload {
  sourceBuildId: string
  sourceBuildTitle: string
  scene: 'vendor' | 'waystone'
  label: string
  exclude: boolean
  affixTexts: string[]
  rawTerms: string[]
}

/** PoE2 1.0.0 官方 BuildPlanner/*.build JSON 结构 */
export interface PoE2BuildFile {
  version: number
  name: string
  author: string
  link: string
  description: string
  ascendancy: string
  passives: Array<string | { nodeId: string; level?: number }>
  skills: Array<{
    name: string
    supports: string[]
    role?: string
    note?: string
  }>
  inventory_slots: Array<{
    slot: string
    kind: 'unique' | 'rare'
    name: string
    baseType?: string
    affixes?: string[]
  }>
}

export interface PobImportResult {
  ok: boolean
  error?: string
  entry?: PersonalBuildEntry
  warnings?: string[]
}

export interface BuildExportResult {
  ok: boolean
  error?: string
  filePath?: string
  fileName?: string
  buildDir?: string
}
