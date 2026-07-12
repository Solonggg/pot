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
}

/** 单棵树 payload（整份序列化入 game.db#tree_payload）。 */
export interface TreePayload {
  classes: unknown[]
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
