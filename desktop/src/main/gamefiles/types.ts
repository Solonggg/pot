/**
 * 游戏文件补丁引擎（gamefiles）类型定义。
 * 本模块本阶段自包含；IPC/preload 注册留到 T4。
 * author: wangjie
 */

/** 单个文件替换项。 */
export interface Replacement {
  /** index 内的文件路径（小写、正斜杠，如 data/balance/traditional chinese/mods.datc64）。 */
  path: string
  /** 磁盘上的替换源文件绝对路径。 */
  srcFile: string
}

/** 副索引（如 `_.index.high.bin` / `_.index.low.bin`）独立补丁段。 */
export interface AuxIndexPatch {
  /** 位于 Bundles2/ 下的副索引文件名（如 `_.index.high.bin`）。 */
  indexName: string
  /** 副索引自建 bundle 前缀（如 `PotHighQ`）。 */
  bundleName: string
  replacements: Replacement[]
  additions?: Replacement[]
}

/** 应用补丁计划：一次写回把这批文件打进单一自建 bundle。 */
export interface PatchPlan {
  replacements: Replacement[]
  /** index 中原本不存在、需要随自建 bundle 新增的逻辑文件。 */
  additions?: Replacement[]
  /** 自建 bundle 名（不含 .bundle.bin），默认 "Pot"。 */
  bundleName?: string
  /** 需同步写回的副索引补丁（如 HighQ 预烘焙小地图图集），仅 loose 布局生效。 */
  auxIndexes?: AuxIndexPatch[]
}

/** sidecar list 单条结果。 */
export interface ListEntry {
  path: string
  size: number
  /** 该文件当前所在 bundle 名。 */
  bundle: string
}

/** sidecar list 结果。 */
export interface ListResult {
  ok: boolean
  count: number
  files: ListEntry[]
}

/** sidecar 通用失败明细。 */
export interface SidecarFailure {
  path: string
  error: string
}

/** sidecar extract 结果。 */
export interface ExtractResult {
  ok: boolean
  /** 成功写出的磁盘文件路径。 */
  extracted: string[]
  failures: SidecarFailure[]
}

/**
 * GGPK 补丁还原元数据（仅 4 个偏移量）。字段为 camelCase；与 sidecar 的 snake_case
 * ggpk_meta 在 sidecar.ts 边界转换。u64 偏移量均在 JS 安全整数范围内（容器体量远小于 2^53 字节）。
 */
export interface GgpkMeta {
  bundles2OffsetPos: number
  originalBundles2Offset: number
  appendedStart: number
  appendedEnd: number
}

/** sidecar apply 结果。 */
export interface ApplyResult {
  ok: boolean
  /** 成功替换的文件数。 */
  replaced: number
  /** 写入的自建 bundle 文件路径（loose 为磁盘绝对路径；ggpk 为容器内虚拟路径）。 */
  bundleFile: string
  failures: SidecarFailure[]
  /** ggpk 模式的还原元数据（loose 模式无此字段）。 */
  ggpkMeta?: GgpkMeta
}

/** 备份元数据（存于每个备份目录内的 meta.json）。 */
export interface BackupMeta {
  /** 备份创建时间（ISO 字符串）。 */
  createdAt: string
  /** 当时的游戏目录（游戏根，不含 Bundles2）。 */
  gamePath: string
  /** 备份的（应用前）index 文件 sha256（全量）——同时是备份目录名来源。 */
  indexSha256: string
  /** 应用后（写回补丁后）的 index sha256；用于自补丁识别（现行 index 是否仍是本工具产物）。应用完成后回填。 */
  patchedIndexSha256?: string
  /** 最近一次写回完成的时间（ISO）。备份复用首个干净基线，createdAt 只是第一次应用的时间；每次写回刷新本字段。 */
  patchedAt?: string
  /** 本次补丁涉及的 index 内文件路径清单（便于追溯）。 */
  files: string[]
  /** 自建 bundle 名（还原时据此删除对应 bundle 目录/文件）。 */
  bundleName: string
  /** 存储布局：'loose' Steam 松散目录 / 'ggpk' 官方独立客户端 Content.ggpk。旧 meta 无此字段=loose。 */
  storage?: 'loose' | 'ggpk'
  /** ggpk 补丁还原元数据（仅 storage==='ggpk' 有；apply 成功后由 stamp 一并写入）。 */
  ggpkMeta?: GgpkMeta
}

/** 当前补丁状态。 */
export type PatchState =
  /** 未应用（无备份，或备份已与现行 index 失配——如游戏更新冲掉补丁——现行 index 即基线）。 */
  | 'unpatched'
  /** 已应用（有备份且 index 未再被外部改动）。 */
  | 'patched'

/** 状态推导结果。 */
export interface GameFilesStatus {
  state: PatchState
  /** 游戏进程是否在运行（运行中禁止写操作）。 */
  gameRunning: boolean
  /** 关联的备份目录（若已应用）。 */
  backupDir?: string
  /** 备份元数据（若已应用）。 */
  backup?: BackupMeta
}
