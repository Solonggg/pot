/**
 * 游戏文件补丁（汉化 + 特效）IPC 契约：main 与 renderer 共享的 UI 面向类型。
 * 引擎内部类型（PatchPlan / BackupMeta 等）留在 main/gamefiles/types.ts，不外泄到 renderer。
 * author: wangjie
 */

/** 补丁状态（与 main/gamefiles/types.ts 的 PatchState 同义，此处为 renderer 可见副本）。 */
export type GamePatchState = 'unpatched' | 'patched'

/**
 * 单条补丁操作日志（精简）：只记实际触碰游戏文件的 apply / restore。
 * 新在前；main 侧落 userData/gamefiles-oplog.json，随状态查询带给 renderer。
 */
export interface GamePatchOpEntry {
  /** 操作时刻（ISO）。 */
  ts: string
  op: 'apply' | 'restore'
  ok: boolean
  /** apply 时的提交域（还原无此字段）。 */
  domain?: ApplyDomain
  /** 成功写回的文件数（apply 成功时有）。 */
  replaced?: number
  /** 本次操作实际执行了还原（显式还原，或某域全关点应用触发的等价还原）。 */
  restored?: boolean
  /** 失败摘要：错误码 + 截断的原始信息。 */
  error?: string
}

/** 状态查询结果（renderer 状态卡直接消费）。 */
export interface GamePatchStatus {
  state: GamePatchState
  /** 游戏进程是否在运行（运行中禁止写操作）。 */
  gameRunning: boolean
  /** 是否已配置游戏路径。 */
  hasGamePath: boolean
  /** 已配置的游戏路径（未配置为 ''）。 */
  gamePath: string
  /** 上次应用时间（ISO，来自备份 meta.patchedAt，旧记录回退 createdAt）；未应用为 null。 */
  appliedAt: string | null
  /** 最近一次成功应用补丁的时间（ISO，即便还原或游戏更新冲掉补丁后仍保留，供侧栏追溯展示）。 */
  lastAppliedAt?: string | null
  /** 补丁操作日志（新在前，最多 20 条；含应用/还原的时间与精简结果）。 */
  opLog: GamePatchOpEntry[]
}

/** 视距倍率（1 = 不打补丁；其余为 CreateCameraZoomNode 第三参缩放倍率）。 */
export type ViewDistance = 1 | 1.1 | 1.25 | 1.5

/** 客户端字体替换预设：default=不替换；semibold=客户端自带思源黑体加粗；custom=本地自定义 .ttf/.otf。 */
export type FontPreset = 'default' | 'semibold' | 'custom'

export interface FontReplaceConfig {
  preset: FontPreset
  /** preset==='custom' 时的本地 .ttf/.otf 绝对路径。 */
  customPath?: string
  /** 选中本地字体时解析出的字体族名（用于 UI 展示）。 */
  customFamily?: string
}

/** 选择并校验本地字体文件（IPC game:browse-font）的返回结构。 */
export interface FontFileInspectResult {
  ok: boolean
  path?: string
  family?: string
  sizeBytes?: number
  twCoverage?: { covered: number; total: number; missing: string }
  error?: string
}

/**
 * 「补丁工具」页选项集（域 key 仍为 'l10n'，语义已是"补丁工具页的选项集"）。
 * 约束：本对象是 l10n 域的完整提交单元——物价注入 + qol 补丁选项一起随 domain='l10n' 提交、
 * 一次写回、还原时一并撤销。qol 字段为可选，向后兼容旧持久化记录（缺省按关 / 1 倍处理）。
 * 简中化、用户校准、T¹/T² 标记已下线（2026-09-27）；旧 settings.json 里残留的这些键读取时忽略。
 */
export interface L10nOptions {
  /** 物价注入（通货 + 暗金）。 */
  priceInject: boolean
  /** 小地图去迷雾（改 minimap_visibility_pixel.hlsl）。可选：缺省视为关。 */
  minimapReveal?: boolean
  /** 异界地图去迷雾（清空 worldmap_fogofwar.fxgraph 的 nodes/links）。可选：缺省视为关。 */
  atlasReveal?: boolean
  /** 视距倍率（改 character.ot + 清场全 metadata 相机脚本）。可选：缺省视为 1（不打补丁）。 */
  viewDistance?: ViewDistance
  /** 通货交换页签图标（分类名前加 <<itemvisual>> 占位符）。可选：缺省视为关。 */
  cxTabIcons?: boolean
  /** 战役世界地图永久奖励标记（A 方案：仅标记 1–6 章永久角色奖励，改 worldareas + mappins）。可选：缺省视为关。 */
  campaignRewards?: boolean
  /** 图内小地图关键导航图标强化（放大出入口/传送点/任务/Boss 图标、开启边缘指针与全图可见距离）。可选：缺省视为关。 */
  minimapIconsBoost?: boolean
  /** 客户端字体替换（内置思源黑体加粗 / 本地自定义 .ttf/.otf）。可选：缺省视为 default（不替换）。 */
  fontReplace?: FontReplaceConfig
}

/** 特效大类开关键（与 main/fx/categories.ts 的 FxCategory 同集合）。 */
export type FxCategoryKey =
  | 'particles'
  | 'effects'
  | 'ground'
  | 'env'
  | 'mtx'
  | 'allSounds'
  | 'skillSounds'
  | 'monsterSounds'

/** 特效开关集合。 */
export interface FxOptions {
  /** 启用的大类集合。 */
  categories: FxCategoryKey[]
}

/**
 * 技能屏蔽维度：勾选某技能后按维度粒度屏蔽其特效。
 * particles 粒子（含风力扰动/贴花）/ trails 轨迹 / lights 灯光 / shake 屏幕震动 /
 * sounds 声音 / epk 特效包。
 */
export type FxDim = 'particles' | 'trails' | 'lights' | 'shake' | 'sounds' | 'epk'

/** 默认全局维度：全部视觉维度开、声音关（与旧「整体屏蔽保留声音」行为一致）。 */
export const DEFAULT_FX_DIMS: readonly FxDim[] = ['particles', 'trails', 'lights', 'shake', 'epk']

/**
 * 维度扫描结果：每个玩家技能目录（metadata/effects/spells/<dir>）实际存在的维度。
 * indexSha 为扫描所依据的基线 index sha256（缓存失效键；游戏更新自动重扫）。
 */
export interface FxDimsResult {
  indexSha: string
  /** key 为技能目录（同 skillDirs 形），value 为该目录存在的维度（固定顺序）。 */
  dims: Record<string, FxDim[]>
  /** 缓存构建时刻（ISO）；仅缓存命中 / 主动扫描后有值，供设置页显示上次同步时刻。 */
  builtAt?: string
}

/**
 * 特效分类主动同步结果（设置页「数据同步」触发）：
 * ok 是否成功；updated 是否较上次缓存有变（首次或 index sha 变更）；
 * dirs 扫出的技能目录数；builtAt 本次构建时刻；error 失败原因码 / 信息。
 */
export interface FxDimsSyncResult {
  ok: boolean
  updated: boolean
  dirs: number
  builtAt?: string
  error?: string
}

/**
 * 应用域：
 * - 'all'：全局一键应用（补丁工具 + 异界标记 + 技能特效屏蔽一次性合并写回）；
 * - 'l10n'：补丁工具页（物价注入 + qol 补丁）；
 * - 'fx'：特效大类开关（只带 fx.categories，不动定向技能）；
 * - 'fxSkills'：定向屏蔽技能目录（只带 skillDirs，不动大类）；
 * - 'atlas'：异界页的异界标记（词缀高亮 + 岛屿传言注释）。
 */
export type ApplyDomain = 'all' | 'l10n' | 'fx' | 'fxSkills' | 'atlas'

/** 补丁工具页全关默认值（用于归一化与未应用改动比对）。 */
export const DEFAULT_L10N_OPTIONS: L10nOptions = {
  priceInject: false,
  minimapReveal: false,
  atlasReveal: false,
  viewDistance: 1,
  cxTabIcons: false,
  campaignRewards: false,
  minimapIconsBoost: false,
  fontReplace: { preset: 'default' }
}

/** 归一化补丁工具页选项（忽略历史遗留键，补全默认值）。 */
export function normalizeL10nOptions(raw: Partial<L10nOptions> | null | undefined): L10nOptions {
  const v = { ...DEFAULT_L10N_OPTIONS, ...(raw ?? {}) }
  const f = v.fontReplace
  const preset: FontPreset = f?.preset === 'semibold' || f?.preset === 'custom' ? f.preset : 'default'
  return {
    priceInject: !!v.priceInject,
    minimapReveal: !!v.minimapReveal,
    atlasReveal: !!v.atlasReveal,
    viewDistance: v.viewDistance ?? 1,
    cxTabIcons: !!v.cxTabIcons,
    campaignRewards: !!v.campaignRewards,
    minimapIconsBoost: !!v.minimapIconsBoost,
    fontReplace: {
      preset,
      ...(preset === 'custom' && f?.customPath ? { customPath: f.customPath } : {}),
      ...(preset === 'custom' && f?.customFamily ? { customFamily: f.customFamily } : {})
    }
  }
}

/** 补丁工具页与上次实际应用之间的改动项数（未应用过时以全关为基线）。 */
export function countL10nPendingChanges(
  current: Partial<L10nOptions> | null | undefined,
  applied: Partial<L10nOptions> | null | undefined
): number {
  const cur = normalizeL10nOptions(current)
  const prev = normalizeL10nOptions(applied)
  let n = 0
  if (cur.priceInject !== prev.priceInject) n++
  if (cur.minimapReveal !== prev.minimapReveal) n++
  if (cur.atlasReveal !== prev.atlasReveal) n++
  if (cur.viewDistance !== prev.viewDistance) n++
  if (cur.cxTabIcons !== prev.cxTabIcons) n++
  if (cur.campaignRewards !== prev.campaignRewards) n++
  if (cur.minimapIconsBoost !== prev.minimapIconsBoost) n++
  const curFont = `${cur.fontReplace?.preset ?? 'default'}:${cur.fontReplace?.preset === 'custom' ? (cur.fontReplace.customPath ?? '') : ''}`
  const prevFont = `${prev.fontReplace?.preset ?? 'default'}:${prev.fontReplace?.preset === 'custom' ? (prev.fontReplace.customPath ?? '') : ''}`
  if (curFont !== prevFont) n++
  return n
}

/** 构建技能屏蔽的有效维度映射（每个已选目录取 custom ?? global）。 */
export function buildEffectiveSkillDims(
  skillDirs: readonly string[],
  globalDims: readonly FxDim[],
  customDims: Record<string, FxDim[]>
): Record<string, FxDim[]> {
  const out: Record<string, FxDim[]> = {}
  for (const d of skillDirs) out[d] = [...(customDims[d] ?? globalDims)]
  return out
}

const dimsSig = (dims: readonly FxDim[] | undefined): string =>
  [...(dims ?? DEFAULT_FX_DIMS)].sort().join(',')

/** 特效屏蔽页与上次实际应用之间的改动项数（增删技能目录或有效屏蔽维度变化各算 1 项）。 */
export function countFxPendingChanges(
  currentDirs: readonly string[] | undefined,
  globalDims: readonly FxDim[] | undefined,
  customDims: Record<string, FxDim[]> | undefined,
  appliedDirs: readonly string[] | undefined,
  appliedSkillDims: Record<string, FxDim[]> | undefined
): number {
  const gDims = globalDims ?? DEFAULT_FX_DIMS
  const cDims = customDims ?? {}
  const curMap = new Map<string, string>()
  for (const d of currentDirs ?? []) curMap.set(d, dimsSig(cDims[d] ?? gDims))
  const prevMap = new Map<string, string>()
  for (const d of appliedDirs ?? []) prevMap.set(d, dimsSig(appliedSkillDims?.[d] ?? DEFAULT_FX_DIMS))
  let n = 0
  for (const [d, sig] of curMap) {
    if (!prevMap.has(d) || prevMap.get(d) !== sig) n++
  }
  for (const d of prevMap.keys()) {
    if (!curMap.has(d)) n++
  }
  return n
}

/** 可按域还原的域（'fx' 同时撤销大类与定向技能）。 */
export type RestoreDomain = 'l10n' | 'fx' | 'atlas'

/**
 * 应用参数：按域提交。物理上仍是一次全量写回（先还原基线再写，防 index 漂移），
 * 但语义上一域点「应用」只带本域开关，其余两域由 main 侧从「上次已应用」记录补齐。
 */
export interface ApplyRequest {
  /** 本次提交的域。 */
  domain: ApplyDomain
  /** domain==='l10n' 时必填：补丁工具页选项。 */
  l10n?: L10nOptions
  /** domain==='atlas' 时必填：异界标记配置。 */
  atlas?: import('./atlas-marks').AtlasMarksConfig
  /** domain==='fx' 时必填：特效大类开关（仅大类，定向技能沿用 applied）。 */
  fx?: FxOptions
  /** domain==='fxSkills' 时必填：定向屏蔽技能目录（来自 game.db fx_skill 表的 dir；仅技能，大类沿用 applied）。 */
  skillDirs?: string[]
  /**
   * domain==='fxSkills' 时可选：每技能自定义屏蔽维度（key 为技能目录，与 skillDirs 同形）。
   * 有自定义条目的 dir 完全按自定义维度屏蔽；缺条目的 dir 走 DEFAULT_FX_DIMS（或全局维度，由 renderer 组装）。
   */
  skillDims?: Record<string, FxDim[]>
}

/** 进度阶段：提取 → 转换 → 打包 → 写回。 */
export type ProgressStage = 'extract' | 'transform' | 'pack' | 'write'

/** 进度事件（webContents.send 推送 body）。 */
export interface ProgressEvent {
  stage: ProgressStage
  done: number
  total: number
}

/** 结构化操作结果（apply / restore 共用）。 */
export interface GamePatchResult {
  ok: boolean
  /** 失败时的错误码，供 UI 出定制提示。op-in-flight=已有补丁操作进行中（并发拒绝）。 */
  errorCode?: 'game-running' | 'no-game-path' | 'nothing-to-apply' | 'op-in-flight' | 'failed'
  /** 失败时的原始错误信息（调试）。 */
  errorMessage?: string
  /** 成功时写回的文件数（apply）。 */
  replaced?: number
  /** 本次操作实际执行了还原到官方原始文件（某域全关点应用=撤销该域，若其它域也空则等价整体还原；或显式还原）。 */
  restored?: boolean
  /** 非致命提示（如岛屿传言列偏移校验失败而跳过该项，其余补丁照常写回）。 */
  warnings?: string[]
}

/** game.db fx_skill 表单条（三语显示名 + 目录 + 常用标记）。 */
export interface FxSkillEntry {
  /** index 内技能目录（如 metadata/effects/spells/arc）。 */
  dir: string
  nameEn: string
  nameTw?: string
  nameCn?: string
  /** 是否常用（置顶）。 */
  common: boolean
  /** 关联宝石 id（poe2db 页面标识），用于取 fx_gem_detail 表详情。 */
  gemId?: string
  /** 技能图标：本地素材文件名（shared/assets/，全小写 webp），经 pot-icon://r/ 加载。 */
  icon?: string
  /** 宝石主色（poe2db 分类：红/绿/蓝对应力/敏/智）。 */
  color?: 'red' | 'green' | 'blue'
}

/** 宝石 / 通货 / 暗金 tooltip 单行文本片段（hl=1 为高亮段，配色随行类型定）。 */
export interface Seg {
  t: string
  hl?: 1
  /** 关键词段（=1 加下划线，颜色随文字）；可与 hl 共存，由管线标注。 */
  u?: 1
  /** 属性值显示类型着色段（暗金逐值着色：被强化蓝 / 元素伤害四色）；可与 hl/u 并存。 */
  v?: 'aug' | 'fire' | 'cold' | 'lightning' | 'chaos'
}

/** 宝石 / 通货 / 暗金 tooltip 单行（k 决定该行的语义与配色，来源 poe2db 物品页结构）。 */
export interface Line {
  /**
   * 宝石：prop 属性 / req 需求 / sep 分隔线 / desc 技能描述 /
   *   title 分段标题 / mod 词缀数值 / qhead 品质标题 / hint 提示。
   * 暗金另增：implicit 隐式词缀 / explicit 显式词缀 / enchant 附魔 /
   *   corrupted 腐化标记 / flavour 传奇文本。
   */
  k:
    | 'prop'
    | 'req'
    | 'sep'
    | 'desc'
    | 'title'
    | 'mod'
    | 'qhead'
    | 'hint'
    | 'implicit'
    | 'explicit'
    | 'enchant'
    | 'corrupted'
    | 'flavour'
  s?: Seg[]
}

/** 单语言宝石 tooltip 正文（名称 + 主标签 + 逐行内容）。 */
export interface GemTooltip {
  name: string
  /** 主标签行（如「法术，闪电，持续」）。 */
  headTag?: string
  lines: Line[]
}

/** 单个宝石详情：图标 + 悬浮艺术底图 + 主色 + 属性档 + 三语文案（en 必备，cn/tw 可缺省回退 en）。 */
export interface FxGemDetail {
  /** 宝石图标：本地素材文件名（shared/assets/），经 pot-icon://r/ 加载。 */
  icon: string
  /** 悬浮时淡淡衬在右上的艺术图：本地素材文件名（shared/assets/）。 */
  hoverBg?: string
  /** 宝石主色（poe2db 主表锚点色）：仅供 tooltip 小图标底色，不参与过滤。 */
  color: 'red' | 'green' | 'blue'
  /**
   * 属性档（五档互斥，技能库过滤依据）：str 力量 / dex 敏捷 / int 智慧 /
   * spirit 精神 / none 其他。来源 fx_gem_detail.attr（管线由 Summary 色表 + Spirit_Gems 页判定）。
   */
  attr: 'str' | 'dex' | 'int' | 'spirit' | 'none'
  /**
   * 宝石类别（技能库过滤依据）：active 主动技能宝石 / support 辅助宝石 /
   * lineage 血脉辅助宝石（poe2db Lineage_Supports 页判定，Support_Gems 页混排需剥离）/
   * meta 精神宝石（poe2db Spirit_Gems 页及持续保留精神宝石判定，Skill_Gems 页混排需剥离）。
   * 来源 item_gem_detail.gem_kind（管线由列表页来源区分：Skill_Gems/Spirit_Gems→active/meta，Support_Gems→support/lineage）。
   */
  kind: 'active' | 'support' | 'lineage' | 'meta'
  en: GemTooltip
  cn?: GemTooltip
  tw?: GemTooltip
}

/** game.db fx_gem_detail 表整表：gemId → 宝石详情。 */
export type FxGemDetails = Record<string, FxGemDetail>

/** 单语言通货 tooltip 正文（仅逐行内容；名称走 prices 三语，不重复）。 */
export interface CurrencyTooltip {
  lines: Line[]
  /** 头部副标签（血脉辅助宝石头框第二行，如「辅助」；仅 variant==='gem' 条目有）。 */
  headTag?: string
}

/** 单个通货详情：可选堆叠上限 + 本地化名 + variant + 三语正文（en 必备，cn/tw 可缺省回退 en）。 */
export interface CurrencyDetail {
  /** 堆叠上限（管线产出；正文行已内嵌堆叠展示，此字段供备用）。 */
  stackMax?: number
  /** poe2db 简中页显示名（供显示名链补全行情别名缺失的条目）。 */
  nameCn?: string
  /** poe2db 繁中页显示名（同上）。 */
  nameTw?: string
  /** 条目形态：'gem' 为血脉辅助宝石（GemPopup，头框走宝石条）；通货与未切割宝石缺省。 */
  variant?: 'gem'
  /** 随包本地图标相对路径（item-icons/*.webp，来自 game.db item.icon）。 */
  icon?: string
  en: CurrencyTooltip
  cn?: CurrencyTooltip
  tw?: CurrencyTooltip
}

/** game.db currency_detail 表整表：英文通货名 nameEn → 通货详情。 */
export type CurrencyDetails = Record<string, CurrencyDetail>

/** 单语言暗金 tooltip 正文（仅逐行内容；名称/基底走头框，不重复）。 */
export interface UniqueTooltip {
  lines: Line[]
}

/** 单个暗金详情：可选基底名 + 三语正文（en 必备，cn/tw 可缺省回退 en）。 */
export interface UniqueDetail {
  /** 基底名（us 页 typeLine，如 Slim Mace；供头框第二行展示）。 */
  base?: string
  /** 随包本地图标相对路径（unique-icons/*.webp，来自 game.db item.icon）。 */
  icon?: string
  en: UniqueTooltip
  cn?: UniqueTooltip
  tw?: UniqueTooltip
}

/** game.db unique_detail 表整表：英文暗金名 nameEn → 暗金详情。 */
export type UniqueDetails = Record<string, UniqueDetail>

/**
 * 物品页传奇网格用暗金条目：在 UniqueDetail 基础上带自身 nameEn 键 + 三语显示名 + 分组 + 本地图标 + 三语基底。
 * 供 ItemsView 传奇分组渲染（图标 + 名称三语回退）与暗金 tooltip（[名, 基底] 头框）。
 */
export interface UniqueEntry {
  /** 英文暗金名（unique_detail 主键）。 */
  nameEn: string
  /** 三语显示名（缺省回退英文名）。 */
  nameCn?: string
  nameTw?: string
  /** 物品页分组：weapon/armour/other/cultivated（栽培为单值覆盖分类）。 */
  grp: string
  /** 本地图标相对名（fx-assets/unique-icons/…），经 pot-icon://r/ 加载；缺省省略。 */
  icon?: string
  /** 基底名（头框第二行）三语。 */
  base?: string
  baseCn?: string
  baseTw?: string
  en: UniqueTooltip
  cn?: UniqueTooltip
  tw?: UniqueTooltip
}

/** game.db unique_detail 表整表（物品页视角）：带 nameEn/分组/图标的暗金条目数组。 */
export type UniqueEntries = UniqueEntry[]

/**
 * 单个基础物品详情：poe2db 分类/UI 大组/本地图标 + 三语 tooltip（en 必备，cn/tw 可缺省回退 en）。
 * 三语正文复用宝石 GemTooltip 结构（name + lines；物品不用 headTag，留空即可），
 * lines 逐行 k/s 语义与渲染管线与宝石/暗金一致。字段风格对齐 FxGemDetail。
 */
export interface ItemDetail {
  /** poe2db 分类 slug（如 'Claws' / 'Rings' / 'Body_Armours'）。 */
  cls: string
  /** UI 九大组（weapon/offhand/armour/jewellery/flask/jewel/currency/map/other）。 */
  grp: string
  /** 物品图标：本地素材相对名（fx-assets/item-icons/…），经 pot-icon://r/ 加载；缺省省略。 */
  icon?: string
  en: GemTooltip
  cn?: GemTooltip
  tw?: GemTooltip
}

/** game.db item_detail 表整表：slug → 基础物品详情。 */
export type ItemDetails = Record<string, ItemDetail>
