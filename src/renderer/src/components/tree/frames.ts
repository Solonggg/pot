/**
 * 节点边框 / 命中半径 / 中心图像键映射 + 三语取词。照官网渲染器（renderer-spec §4/§5/§6）逆向：
 * 边框帧键按节点类别 + 分配态挑选，图标与边框一律按图集帧原生像素绘制（废弃硬编码直径），
 * 命中半径用官网 getNodeRadius 世界值。全部纯函数，便于单测。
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

/**
 * 命中半径（世界单位，renderer-spec §4 getNodeRadius 表）。用于命中测试与搜索脉冲半径。
 * 官网边框/图标按图集原生像素绘制，不由此值决定视觉尺寸——此值仅命中与搜索圈用。
 */
export function getNodeRadius(node: Pick<TreeNode, 'kind'>): number {
  switch (node.kind) {
    case 'notable':
      return 70
    case 'keystone':
      return 109
    case 'mastery':
      return 90
    case 'jewel':
      return 70
    case 'ascendancyStart':
      return 40
    case 'classStart':
    case 'root':
      return 0
    default:
      return 51
  }
}

/** 该节点是否属 Druid Oracle 升华（用 Oracle 系边框，renderer-spec §4.2）。 */
export function isOracle(node: Pick<TreeNode, 'ascendancy'>): boolean {
  return node.ascendancy === 'Druid1'
}

/**
 * 边框帧键（renderer-spec §4.2 getFrameSprite）。无边框类节点（mastery/classStart/root）返回 null。
 * 态后缀：已点 Allocated、可点 CanAllocate、否则 Unallocated；升华框只有 Allocated/Unallocated 两态
 * （可点回退 Unallocated），ascendancyStart 无态。
 */
export function frameKey(node: TreeNode, state: FrameState): string | null {
  const asc = !!node.ascendancy
  const suf = state === 'alloc' ? 'Allocated' : state === 'can' ? 'CanAllocate' : 'Unallocated'
  const suf2 = state === 'alloc' ? 'Allocated' : 'Unallocated' // 升华两态

  if (node.kind === 'ascendancyStart') return 'frame:AscendancyStartNode'
  if (node.kind === 'mastery' || node.kind === 'classStart' || node.kind === 'root') return null

  if (isOracle(node)) {
    if (node.kind === 'notable') return `frame:OracleFrameNotable${suf}`
    if (node.kind === 'keystone') return `frame:KeystoneFrame${suf}` // 图集无 Oracle keystone，回退
    return `frame:OracleFrame${suf}`
  }

  if (node.kind === 'keystone') return `frame:KeystoneFrame${suf}`
  if (node.kind === 'jewel') return `frame:JewelFrame${suf}`
  // 污秽 notable 专用边框帧（renderer-spec §4.2；frame 图集含 BlightedNotableFrame{态}）。
  if (node.blighted && node.kind === 'notable') return `frame:BlightedNotableFrame${suf}`
  if (node.kind === 'notable')
    return asc ? `frame:AscendancyFrameNotable${suf2}` : `frame:NotableFrame${suf}`
  if (node.kind === 'normal') {
    if (asc) return `frame:AscendancyFrameNormal${suf2}`
    return state === 'alloc'
      ? 'frame:PSSkillFrameActive'
      : state === 'can'
        ? 'frame:PSSkillFrameHighlighted'
        : 'frame:PSSkillFrame'
  }
  return null
}

/**
 * 升华节点的 backing 帧键（画于边框之下，renderer-spec §4.2）。非升华 notable/normal 或无 backing 返回 null。
 */
export function backingKey(node: TreeNode): string | null {
  if (!node.ascendancy || node.kind === 'ascendancyStart') return null
  if (node.kind === 'notable') return 'frame:AscendancyFrameNotableBacking'
  if (node.kind === 'normal') return 'frame:AscendancyFrameNormalBacking'
  return null
}

/**
 * mastery 特效图案键（renderer-spec §8）。由 mastery 节点 iconPath 反推 mastery-effect-active 图集键。
 * poe2db 无直接映射（iconPath 走 SkillIcons/*，特效走 PassiveMastery/*Pattern）——按主题词模糊匹配：
 * 从 iconPath 基名剥除 Mastery/Group/Symbol/Alt/Pattern 等装饰词后，取与可用 token 的最长子串命中。
 * 无命中返回 null（调用方回退：不叠特效，仅图标暗→亮）。
 * @param avail mastery-effect-active 图集里可用的主题 token 集（如 'Lightning','Poison'），大小写敏感原样。
 */
export function masteryEffectKey(iconPath: string | undefined, avail: string[]): string | null {
  if (!iconPath) return null
  const base = iconPath.split('/').pop()?.replace(/\.png$/i, '') ?? ''
  // 归一：剥装饰词，保留主题词干。
  const cleaned = base
    .replace(/Mastery|Group|Symbol|Pattern|Alt|Damage|Herald|Auras?|Extra/gi, '')
    .toLowerCase()
  let best: string | null = null
  let bestLen = 0
  for (const tok of avail) {
    const t = tok.toLowerCase()
    if (cleaned.includes(t) && t.length > bestLen) {
      best = tok
      bestLen = t.length
    }
  }
  if (!best) return null
  return `masteryEffectActive:Art/2DArt/UIImages/InGame/PassiveMastery/MasteryBackgroundGraphic/Mastery${best}Pattern.png`
}

/**
 * mastery 特效图集键解析（renderer-spec §8 + 实现要点 10）：
 * 优先精确键 `masteryEffectActive:${node.masteryEffect}`（管线 368/368 全覆盖）——帧存在即用；
 * 缺字段 / 帧不存在时回退 masteryEffectKey 主题词模糊匹配。均无命中返回 null（调用方不叠特效）。
 * @param sheetHasKey 判定图集是否含该帧键（注入便于纯函数单测）。
 */
export function resolveMasteryEffectKey(
  node: Pick<TreeNode, 'masteryEffect' | 'iconPath'>,
  sheetHasKey: (key: string) => boolean,
  avail: string[]
): string | null {
  if (node.masteryEffect) {
    const exact = `masteryEffectActive:${node.masteryEffect}`
    if (sheetHasKey(exact)) return exact
  }
  return masteryEffectKey(node.iconPath, avail)
}

/** 职业英文名 → 图集键前缀首字母大写形（Monk/Witch…）。 */
export function classKeyName(classNameEn: string | undefined): string {
  const s = (classNameEn ?? '').trim()
  return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : ''
}

/**
 * 中心职业立绘帧键（renderer-spec §6.1）：`class<Class>:Class<ascIndex>`。
 * ascIndex 由升华 id 末尾数字推得（Monk3→3），无升华为 0；越界由调用方回退 Class0。
 */
export function classArtKey(classNameEn: string | undefined, ascIndex: number): string | null {
  const name = classKeyName(classNameEn)
  if (!name) return null
  return `class${name}:Class${Math.max(0, ascIndex)}`
}

/** 由升华 id（如 'Monk3'）取立绘 Class 变体索引；无升华返回 0。 */
export function ascArtIndex(ascId: string | undefined): number {
  if (!ascId) return 0
  const m = ascId.match(/(\d+)$/)
  return m ? Number(m[1]) : 0
}

/**
 * 职业高亮扇区角度（度，renderer-spec §6.1 GetClassHighlightAngle）：MainCircleActive 按此旋转，
 * 使高亮扇指向所选职业起点。未知职业返回 0。
 */
export function classHighlightAngle(classNameEn: string | undefined): number {
  const n = (classNameEn ?? '').trim().toLowerCase()
  const table: Record<string, number> = {
    witch: 0,
    sorceress: 0,
    shadow: 60,
    monk: 60,
    ranger: 120,
    huntress: 120,
    duelist: 180,
    mercenary: 180,
    marauder: 240,
    warrior: 240,
    templar: 300,
    druid: 300
  }
  return table[n] ?? 0
}

/** tooltip 头牌类型（六类，renderer-spec §7.1 skill-popup--poe2-<type>）。 */
export type PlaqueType = 'keystone' | 'notable' | 'normal' | 'jewel' | 'ascendancy' | 'oracle'

/** 由节点选 tooltip 头牌类型。 */
export function tooltipPlaqueType(node: Pick<TreeNode, 'kind' | 'ascendancy'>): PlaqueType {
  if (isOracle(node)) return 'oracle'
  if (node.ascendancy) return 'ascendancy'
  if (node.kind === 'keystone') return 'keystone'
  if (node.kind === 'jewel') return 'jewel'
  if (node.kind === 'notable') return 'notable'
  return 'normal'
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
