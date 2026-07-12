/**
 * 官网 skills / skills-disabled 图集键映射 + 连线三态判定 + 职业底图 slug。纯函数，便于单测。
 *
 * 节点图标图集键形如 `<类别><态>:<美术路径>`，例：
 *   `normalActive:Art/2DArt/SkillIcons/passives/Foo.png`（亮态，skills.json）
 *   `normalInactive:Art/2DArt/SkillIcons/passives/Foo.png`（暗态，skills-disabled.json）
 * 类别 ∈ {normal, notable, keystone}（官网仅此三前缀）；美术路径由管线预存于 node.iconPath。
 * passive 主树 normal/notable/keystone 覆盖约 93%；mastery / atlas 树节点图集无键 → 回退 tree-icons + 滤镜暗态。
 * author: wangjie
 */
import type { TreeNode } from '@shared/trees'
import type { SpriteSheet } from './frames'

/** 图集裁剪命中：帧键 + 矩形。 */
export interface AtlasHit {
  key: string
  frame: { x: number; y: number; w: number; h: number }
}

/** 节点类别 → 图集前缀候选序（首选按 kind，其后兜底遍历三前缀，命中即止）。 */
function categoriesFor(kind: TreeNode['kind']): string[] {
  const primary =
    kind === 'notable' ? 'notable' : kind === 'keystone' ? 'keystone' : 'normal'
  const order = [primary, 'normal', 'notable', 'keystone']
  return [...new Set(order)]
}

/**
 * 在图集里查节点图标裁剪区。state='active' 查 skills 亮态（…Active:），'inactive' 查 skills-disabled 暗态（…Inactive:）。
 * 无 iconPath / 无 sheet / 全前缀未命中 → null（调用方回退 tree-icons 逐图）。
 */
export function lookupIconFrame(
  node: Pick<TreeNode, 'kind' | 'iconPath'>,
  sheet: SpriteSheet | null | undefined,
  state: 'active' | 'inactive'
): AtlasHit | null {
  if (!node.iconPath || !sheet || !sheet.frames) return null
  const suffix = state === 'active' ? 'Active' : 'Inactive'
  for (const cat of categoriesFor(node.kind)) {
    const key = `${cat}${suffix}:${node.iconPath}`
    const f = sheet.frames[key]
    if (f) return { key, frame: f.frame }
  }
  return null
}

/** 连线三态（对齐 line.json 键后缀 Normal/Active/Intermediate）。 */
export type LineState = 'Normal' | 'Active' | 'Intermediate'

/** 由两端点分配态判定连线态：双端已分配=Active，单端=Intermediate，皆无=Normal。 */
export function lineState(aAlloc: boolean, bAlloc: boolean): LineState {
  if (aAlloc && bAlloc) return 'Active'
  if (aAlloc || bAlloc) return 'Intermediate'
  return 'Normal'
}

/** 职业底图 slug（英文职业名小写）。用于取 spriteAssets['background-<slug>']；无对应底图（如 PoE1 遗留职业）返回空串候选。 */
export function classBgSlug(classNameEn: string | undefined): string {
  return (classNameEn ?? '').trim().toLowerCase()
}
