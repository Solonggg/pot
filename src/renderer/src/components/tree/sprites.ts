/**
 * 官网 skills / skills-disabled 图集键映射 + 连线分类 + 职业底图 slug。纯函数，便于单测。
 *
 * 节点图标图集键形如 `<类别><态>:<美术路径>`，例：
 *   `normalActive:Art/2DArt/SkillIcons/passives/Foo.png`（亮态，skills.json）
 *   `normalInactive:Art/2DArt/SkillIcons/passives/Foo.png`（暗态，skills-disabled.json）
 * 类别 ∈ {normal, notable, keystone}（官网仅此三前缀）；美术路径由管线预存于 node.iconPath。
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
  const primary = kind === 'notable' ? 'notable' : kind === 'keystone' ? 'keystone' : 'normal'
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

/** 连线分类（renderer-spec §3）：基础 / 已加点 / 可加点。 */
export type LineClass = 'base' | 'allocated' | 'canAllocate'

/**
 * 由两端点分配 / 可分配态判定连线类别：
 *  - 双端已分配 → allocated（金/白 + 蓝紫叠层）
 *  - 一端已分配、另一端可分配（reachable）→ canAllocate（暗琥珀脉冲）
 *  - 其它 → base（灰）
 */
export function classifyLine(
  aAlloc: boolean,
  bAlloc: boolean,
  aReach: boolean,
  bReach: boolean
): LineClass {
  if (aAlloc && bAlloc) return 'allocated'
  if ((aAlloc && bReach) || (bAlloc && aReach)) return 'canAllocate'
  return 'base'
}

/** 职业底图 slug（英文职业名小写）。用于取 spriteAssets['background-<slug>']；无对应底图返回空串候选。 */
export function classBgSlug(classNameEn: string | undefined): string {
  return (classNameEn ?? '').trim().toLowerCase()
}
