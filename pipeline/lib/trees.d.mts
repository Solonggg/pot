/** 类型声明：pipeline/lib/trees.mjs（供 src/main datasync 天赋树/异界树域 import）。author: wangjie */

export interface FetchTextResult {
  text: string
  cached: boolean
}

/** 三语字段（读侧回退 en）。 */
export interface TriName {
  en: string
  cn?: string
  tw?: string
}
export interface TriStats {
  en: string[]
  cn?: string[]
  tw?: string[]
}

/** 合并后单节点（预计算坐标 / 单向邻接 / 三语 name-stats）。icon 在本模块内为 CDN URL。 */
export interface TreeNode {
  skill: number
  group: number
  orbit: number
  orbitIndex: number
  x: number
  y: number
  kind: string
  out: Array<{ id: string; orbit: number }>
  id?: string
  icon?: string
  ascendancy?: string
  classStartIndex?: number
  name: TriName
  stats: TriStats
  // 官网 internal-api 权威合并字段（仅 passive 树；atlas 恒无）
  /** mastery 专精激活特效贴图路径（官网 activeEffectImage）。 */
  masteryEffect?: string
  /** 官网 hideConnection：连线隐藏标志。 */
  hideConn?: true
  /** 官网 isMultipleChoiceOption：多选升华选项节点。 */
  mco?: true
  /** 官网 isBlighted：污秽（Blight）节点。 */
  blighted?: true
  /** 官网 unlockConstraint 归一：解锁约束（升华归属 / 前置节点键）。 */
  unlock?: { ascendancy?: string; nodes?: string[] }
}

/** 升华条目（含官网权威偏移 / 废弃标志 / flavour）。 */
export interface TreeAscendancy {
  id: string
  name: TriName
  /** 官网升华树平移锚点（offsetX/offsetY）。 */
  offsetX?: number
  offsetY?: number
  /** 废弃升华（官方 name===null 或 poe2db en 名含 [DNT）。 */
  unused?: true
  /** 官网升华 flavour 文本（colour 为不带 # 的 hex 串）。 */
  flavour?: {
    text: string
    colour?: string
    size?: number
    rect?: { x: number; y: number; width: number; height: number }
  }
}

/** 职业条目（含官网立绘偏移）。 */
export interface TreeClass {
  name: TriName
  base_str: number
  base_dex: number
  base_int: number
  ascendancies: TreeAscendancy[]
  /** 官网职业立绘偏移（image_offset_x/y）。 */
  artOffsetX?: number
  artOffsetY?: number
}

/** 单棵树 payload（整份序列化入 game.db#tree_payload）。 */
export interface TreePayload {
  classes: TreeClass[]
  groups: Record<string, { x: number; y: number }>
  nodes: Record<string, TreeNode>
  constants: unknown
  points: unknown
  jewelSlots: unknown[]
  min_x: number
  min_y: number
  max_x: number
  max_y: number
  imageZoomLevels: unknown[]
  spriteAssets: unknown
}

export interface BuildTreesOptions {
  fetchText: (url: string) => Promise<FetchTextResult>
  pool?: <T, R>(items: T[], worker: (item: T, idx: number) => Promise<R>) => Promise<R[]>
  onProgress?: (info: { done: number; total: number; label: string }) => void
}

export interface BuildTreesResult {
  passive: TreePayload
  atlas: TreePayload
  iconUrls: Set<string>
  version: string
  versionSource: string
  stats: Record<string, unknown>
}

export declare function buildTrees(opts: BuildTreesOptions): Promise<BuildTreesResult>
