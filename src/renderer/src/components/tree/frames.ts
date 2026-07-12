/**
 * 雪碧图帧映射 + 三语取词：把 tree-sprites/frame.json 的帧矩形映射为节点边框帧键，
 * 并按节点类别/分配态挑帧。照搬 p2db setDefs（雪碧图帧 → 裁剪区）思路，改用 SVG symbol viewBox 裁剪。
 * author: wangjie
 */
import type { TreeNode, TriName, TriStats } from '@shared/trees'
import type { DisplayLang } from '../../lexicon/match'

/** 雪碧图 JSON（poecdn sprite 格式）。 */
export interface SpriteSheet {
  frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }>
  meta: { image: string; size: { w: number; h: number } }
}

/** 分配态：未分配 / 可分配 / 已分配。 */
export type FrameState = 'un' | 'can' | 'alloc'

/** 各类别三态帧键（照 frame.json 实测键名，命名不规则故硬编码整表）。 */
const FRAME_KEYS: Record<string, Record<FrameState, string>> = {
  keystone: {
    un: 'frame:KeystoneFrameUnallocated',
    can: 'frame:KeystoneFrameCanAllocate',
    alloc: 'frame:KeystoneFrameAllocated'
  },
  notable: {
    un: 'frame:NotableFrameUnallocated',
    can: 'frame:NotableFrameCanAllocate',
    alloc: 'frame:NotableFrameAllocated'
  },
  jewel: {
    un: 'frame:JewelFrameUnallocated',
    can: 'frame:JewelFrameCanAllocate',
    alloc: 'frame:JewelFrameAllocated'
  },
  // 普通节点小圆框（frame.json PSSkillFrame 系列）：未分配无态、可分配高亮、已分配激活。
  normal: {
    un: 'frame:PSSkillFrame',
    can: 'frame:PSSkillFrameHighlighted',
    alloc: 'frame:PSSkillFrameActive'
  },
  ascNotable: {
    un: 'frame:AscendancyFrameNotableUnallocated',
    can: 'frame:AscendancyFrameNotableCanAllocate',
    alloc: 'frame:AscendancyFrameNotableAllocated'
  },
  ascNormal: {
    un: 'frame:AscendancyFrameNormalUnallocated',
    can: 'frame:AscendancyFrameNormalCanAllocate',
    alloc: 'frame:AscendancyFrameNormalAllocated'
  }
}

/** 帧边框直径（树坐标单位，按 p2db 半径观感山寨）。 */
export const FRAME_D: Record<string, number> = {
  keystone: 210,
  notable: 120,
  jewel: 108,
  normal: 62,
  ascNotable: 120,
  ascNormal: 78
}

/** 图标直径（树坐标单位）。 */
export const ICON_D: Record<TreeNode['kind'], number> = {
  keystone: 118,
  notable: 70,
  jewel: 52,
  mastery: 92,
  normal: 46,
  classStart: 116,
  ascendancyStart: 98,
  root: 0
}

/**
 * 取某节点在给定分配态下的帧类别键（keystone/notable/jewel/normal/ascNotable/ascNormal）。
 * mastery（及 root/classStart/ascendancyStart）无框，返回 null。
 */
export function frameCategory(node: TreeNode): keyof typeof FRAME_KEYS | null {
  const asc = !!node.ascendancy
  if (node.kind === 'keystone') return 'keystone'
  if (node.kind === 'jewel') return 'jewel'
  if (node.kind === 'notable') return asc ? 'ascNotable' : 'notable'
  if (node.kind === 'normal') return asc ? 'ascNormal' : 'normal'
  return null
}

/** 帧键（类别 + 态）。无帧类返回 null。 */
export function frameKey(node: TreeNode, state: FrameState): string | null {
  const cat = frameCategory(node)
  return cat ? FRAME_KEYS[cat][state] : null
}

/** 帧直径（无帧类返回 0）。 */
export function frameDiameter(node: TreeNode): number {
  const cat = frameCategory(node)
  return cat ? FRAME_D[cat] : 0
}

/** 三语名（cn/tw 缺回退 en）。 */
export function triName(t: TriName | undefined, lang: DisplayLang): string {
  if (!t) return ''
  if (lang === 'cn' && t.cn) return t.cn
  if (lang === 'tw' && t.tw) return t.tw
  return t.en
}

/** 三语数值行（cn/tw 缺回退 en）。 */
export function triStats(t: TriStats | undefined, lang: DisplayLang): string[] {
  if (!t) return []
  if (lang === 'cn' && t.cn) return t.cn
  if (lang === 'tw' && t.tw) return t.tw
  return t.en
}

/** 命中搜索（三语 name/stats 任一包含 query，忽略大小写）。 */
export function matchesQuery(node: TreeNode, q: string): boolean {
  const needle = q.trim().toLowerCase()
  if (!needle) return false
  const hay: string[] = []
  const n = node.name
  if (n) {
    if (n.en) hay.push(n.en)
    if (n.cn) hay.push(n.cn)
    if (n.tw) hay.push(n.tw)
  }
  const s = node.stats
  if (s) {
    for (const arr of [s.en, s.cn, s.tw]) if (arr) for (const line of arr) hay.push(line)
  }
  return hay.some((x) => x.toLowerCase().includes(needle))
}
