/**
 * 异界策略：地图（换界石）/ 碑牌 / 圣物过滤策略存档类型 + 内置八机制策略数据契约
 * 一套自定义策略 = 想要高亮的词缀集合 + 排除词缀集合，可生成仓库过滤正则；本地 JSON 持久化
 * 内置策略数据（game.db atlas_payload 单行）= 八机制概览 + 词缀池 + 推荐组合 + 天赋节点，构建期产出
 * author: wangjie
 */

/** 策略适用对象（决定词缀池与展示分类，不强制隔离）；relic 为丝克玛试炼圣物 */
export type AtlasKind = 'waystone' | 'tablet' | 'relic'

/** 八机制键（与内置数据 MechanicStrategy.key 对齐；自定义存档 mechanic 字段亦取此集） */
export type MechanicKey =
  | 'breach'
  | 'abyss'
  | 'ritual'
  | 'delirium'
  | 'chaos-trial'
  | 'expedition'
  | 'temple'
  | 'sekhema'

/** 三语文案（内置数据统一形状） */
export interface Trilingual {
  cn: string
  tw: string
  en: string
}

/**
 * 策略中的一条词缀：
 * - 词库项：statId 非空，en/tw 由词库带入（生成时按客户端语言取文本，自包含免回查）
 * - 自定义项：statId 为 null，en 即用户输入文本，tw 可空
 */
export interface AtlasMod {
  statId: string | null
  en: string
  tw: string | null
}

export interface AtlasStrategy {
  id: string
  name: string
  kind: AtlasKind
  /** 归属机制；旧存档无此字段 → 视为「通用」，列表照常显示（向后兼容，不迁移） */
  mechanic?: MechanicKey
  /** 想要的词缀（高亮组） */
  highlights: AtlasMod[]
  /** 排除词缀（生成 !token） */
  excludes: AtlasMod[]
  createdAt: string
  updatedAt: string
}

// ============ 内置八机制策略数据（构建期产出 → game.db atlas_payload）============

/** 机制词缀池中的一条（石板/圣物可出词缀，含通用前缀） */
export interface StrategyAffix {
  /** 词缀英文原文（含 (min-max) 数值区间，UI 展示时不强调数值） */
  en: string
  /** 繁中原文（poe2db /tw/ 页；缺失为 null 运行时回退英文） */
  tw: string | null
  /** 回填的 trade stat id（形如 explicit.stat_XXX）；匹配不上为 null，跳市场时跳过 */
  statId: string | null
  gen: 'prefix' | 'suffix'
  /** 石板前缀多为通用（Quantity/Rarity 等），机制后缀才是本机制专属 */
  shared: boolean
}

/** 推荐组合（毕业/性价比等预设，affixes 以 en 文本引用 affixPool） */
export interface StrategyPreset {
  key: string
  name: Trilingual
  /** 引用 affixPool 里词缀的 en 文本 */
  affixes: string[]
  rationale: Trilingual
}

/** 天赋关键节点推荐（社区整理，无官方 JSON） */
export interface StrategyPassive {
  /** 节点英文名（无官方译名，展示英文 + 三语说明） */
  name: string
  desc: Trilingual
  /** 排序权重（越小越靠前） */
  priority: number
  /** 徽标：必点 / 推荐 / 避雷 */
  tag: 'must' | 'good' | 'avoid'
}

/** 无石板机制（混沌试炼/丝克玛）的攻略说明分节 */
export interface StrategyGuideSection {
  title: Trilingual
  body: Trilingual
}

/** 单个机制的完整策略数据 */
export interface MechanicStrategy {
  key: MechanicKey
  nameEn: string
  name: Trilingual
  /** 石板/圣物基底英文名（无石板机制省略） */
  baseType?: string
  /** 策略存档归类（tablet / relic；无石板机制省略） */
  kind?: AtlasKind
  overview: Trilingual
  /** 词缀池（有石板/圣物机制才非空） */
  affixPool: StrategyAffix[]
  presets: StrategyPreset[]
  passives: StrategyPassive[]
  /** 无石板机制的攻略说明卡（有石板机制省略） */
  guide?: StrategyGuideSection[]
  /** 版本注记（如 0.5 Clasped Hand 贬值） */
  notes?: Trilingual
}

/** AtlasStrategyData 顶层结构（存于 game.db atlas_payload.json） */
export interface AtlasStrategyData {
  /** 版本基准（如 0.5.x Return of the Ancients） */
  version: string
  /** 数据来源与整理时间说明（三语，UI 版本徽标用） */
  sourceNote: Trilingual
  mechanics: MechanicStrategy[]
}
