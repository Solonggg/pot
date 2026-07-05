/**
 * 游戏文件补丁（汉化 + 特效）IPC 契约：main 与 renderer 共享的 UI 面向类型。
 * 引擎内部类型（PatchPlan / BackupMeta 等）留在 main/gamefiles/types.ts，不外泄到 renderer。
 * author: wangjie
 */

/** 补丁状态（与 main/gamefiles/types.ts 的 PatchState 同义，此处为 renderer 可见副本）。 */
export type GamePatchState = 'unpatched' | 'patched' | 'game-updated'

/** 状态查询结果（renderer 状态卡直接消费）。 */
export interface GamePatchStatus {
  state: GamePatchState
  /** 是否检测到外来补丁（Tiny* / LibGGPK3）。 */
  foreignPatch: boolean
  /** 外来补丁文件名样本。 */
  foreignPatchFiles: string[]
  /** 游戏进程是否在运行（运行中禁止写操作）。 */
  gameRunning: boolean
  /** 当前 index hash（前 16 位，作基线标识）。 */
  indexHashShort: string
  /** 是否已配置游戏路径。 */
  hasGamePath: boolean
  /** 已配置的游戏路径（未配置为 ''）。 */
  gamePath: string
  /** 上次应用时间（ISO，来自备份 meta.createdAt）；未应用为 null。 */
  appliedAt: string | null
}

/** 汉化三开关。 */
export interface L10nOptions {
  /** 简中化（繁→简全文本）。 */
  simplified: boolean
  /** T1 词缀金色。 */
  tierGold: boolean
  /** 通货物价注入。 */
  priceInject: boolean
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

/** 应用参数：汉化 + 特效合并为一次写回。 */
export interface ApplyRequest {
  l10n: L10nOptions
  fx: FxOptions
  /** 定向屏蔽的技能目录（来自 fx-skills.json 的 dir）。 */
  skillDirs: string[]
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
  /** 失败时的错误码，供 UI 出定制提示。 */
  errorCode?: 'game-running' | 'no-game-path' | 'nothing-to-apply' | 'failed'
  /** 失败时的原始错误信息（调试）。 */
  errorMessage?: string
  /** 成功时写回的文件数（apply）。 */
  replaced?: number
}

/** fx-skills.json 单条（三语显示名 + 目录 + 常用标记）。 */
export interface FxSkillEntry {
  /** index 内技能目录（如 metadata/effects/spells/arc）。 */
  dir: string
  nameEn: string
  nameTw?: string
  nameCn?: string
  /** 是否常用（置顶）。 */
  common: boolean
}
