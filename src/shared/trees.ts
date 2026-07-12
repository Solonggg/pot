/**
 * 技能树 / 异界树运行时类型（跨进程）：与 game.db tree_payload 单行 JSON 结构对齐，
 * 字段建模按 pipeline/lib/trees.mjs mergeTree 的实际产出。nodes 为 Record<string, TreeNode>，
 * 键 = String(skill)（root 键为 'root'）。坐标 x/y 已在管线预计算，渲染端零几何运算。
 * author: wangjie
 */

/** 三语名称（cn/tw 缺省时读侧回退 en）。 */
export interface TriName {
  en: string
  cn?: string
  tw?: string
}

/** 三语数值行（同上回退规则）。 */
export interface TriStats {
  en: string[]
  cn?: string[]
  tw?: string[]
}

/** 节点类别（管线 nodeKind 归一）。 */
export type TreeNodeKind =
  | 'normal'
  | 'notable'
  | 'keystone'
  | 'mastery'
  | 'jewel'
  | 'ascendancyStart'
  | 'classStart'
  | 'root'

/** 单向邻接目标（orbit 供弧线曲率/方向：>0 顺时、<0 逆时、绝对值索引 orbitRadii）。 */
export interface TreeEdge {
  id: string
  orbit: number
}

/** 树节点（坐标已预计算；名称/数值三语合并）。 */
export interface TreeNode {
  /** 技能 id（root 无此字段）。 */
  skill?: number
  group: number
  orbit: number
  orbitIndex: number
  x: number
  y: number
  kind: TreeNodeKind
  /** 单向邻接（source→target，携弧线 orbit）；渲染端对全树取并即得无向 inOut。 */
  out: TreeEdge[]
  /** 官方内部 id（如 passive_keystone_zealots_oath / AscendancyMonk3Start）。 */
  id?: string
  /** 节点图标本地文件名（tree-icons/ 下）。 */
  icon?: string
  /**
   * 官网 skills/skills-disabled 图集键的美术路径（形如 Art/2DArt/SkillIcons/passives/Foo.png）。
   * 渲染端拼 `<类别>Active:` / `<类别>Inactive:` 前缀在图集 frames 里查裁剪区，命中即用图集
   * 亮/暗态贴图（passive 主树 normal/notable/keystone 覆盖 ~93%），未命中回退 tree-icons 逐图 + 滤镜暗态。
   */
  iconPath?: string
  /** 升华归属（如 'Monk3'）；仅升华区节点有此字段。 */
  ascendancy?: string
  /** 职业起点索引（单值或多职业共用起点数组）。 */
  classStartIndex?: number | number[]
  name: TriName
  stats: TriStats
  /**
   * 官网 mastery 专精激活特效贴图路径（来源：官网 internal-api activeEffectImage，
   * 如 Art/2DArt/UIImages/InGame/PassiveMastery/.../MasteryLightningPattern.png）。仅 mastery 节点有。
   */
  masteryEffect?: string
  /** 官网 hideConnection：连线隐藏标志（渲染端据此不画该节点的部分连线）。 */
  hideConn?: true
  /** 官网 isMultipleChoiceOption：多选升华选项节点（同一 multipleChoiceParent 下互斥）。 */
  mco?: true
  /** 官网 isBlighted：污秽（Blight）节点。 */
  blighted?: true
  /**
   * 官网 unlockConstraint 归一：解锁约束（来源：官网 internal-api unlockConstraint）。
   * ascendancy 为升华归属；nodes 为需先分配的前置节点键（数字 id 已转字符串）。
   */
  unlock?: { ascendancy?: string; nodes?: string[] }
}

/** 节点组（group.x/y 为组心；orbits 为该组占用的轨道号）。 */
export interface TreeGroup {
  x: number
  y: number
  orbits: number[]
  nodes: string[]
}

/** 升华条目。 */
export interface TreeAscendancy {
  id: string
  name: TriName
  /**
   * 官网升华树平移锚点（来源：官网 internal-api offsetX/offsetY，如 Ranger1 (-1153.55,-666)）。
   * 渲染端据此把升华子树平移到画布对应位置，修「升华树错位」。
   */
  offsetX?: number
  offsetY?: number
  /** 废弃升华（官方 name===null 或 poe2db en 名含 [DNT，如 Ranger2/Druid3）；渲染端应隐藏。 */
  unused?: true
  /**
   * 官网升华 flavour 文本块（来源：官网 internal-api flavourText 系）。
   * colour 为不带 # 的 hex 串（如 'cecdff'）原样存；rect 为文本框布局。
   */
  flavour?: {
    text: string
    colour?: string
    size?: number
    rect?: { x: number; y: number; width: number; height: number }
  }
}

/** 职业（atlas 树为空数组）。 */
export interface TreeClass {
  name: TriName
  base_str: number
  base_dex: number
  base_int: number
  ascendancies: TreeAscendancy[]
  /**
   * 官网职业立绘偏移（来源：官网 internal-api image_offset_x/y，如 Ranger (-536,-281.92)）。
   * 渲染端据此定位职业起点区的立绘。
   */
  artOffsetX?: number
  artOffsetY?: number
}

/** 布局常量（轨道半径 / 每轨道节点数）。 */
export interface TreeConstants {
  PSSCentreInnerRadius?: number
  skillsPerOrbit: number[]
  orbitRadii: number[]
}

/** 点数上限。 */
export interface TreePoints {
  totalPoints: number
  ascendancyPoints: number
}

/** 雪碧图资源（图集名 → 本地 json/image 文件名，tree-sprites/ 下）。 */
export interface TreeSpriteAsset {
  json: string
  image: string
}

/** 一棵树的完整运行时数据（合并三语）。 */
export interface TreePayload {
  classes: TreeClass[]
  groups: Record<string, TreeGroup>
  nodes: Record<string, TreeNode>
  constants: TreeConstants
  points: TreePoints
  jewelSlots: number[]
  min_x: number
  min_y: number
  max_x: number
  max_y: number
  imageZoomLevels: number[]
  spriteAssets: Record<string, TreeSpriteAsset> | null
}

/** 树域标识。 */
export type TreeKind = 'passive' | 'atlas'
