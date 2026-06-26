/**
 * 异界策略：地图（换界石）/ 碑牌过滤策略存档类型
 * 一套策略 = 想要高亮的词缀集合 + 排除词缀集合，可生成仓库过滤正则；本地 JSON 持久化
 * author: wangjie
 */

/** 策略适用对象（决定词缀池与展示分类，不强制隔离） */
export type AtlasKind = 'waystone' | 'tablet'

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
  /** 想要的词缀（高亮组） */
  highlights: AtlasMod[]
  /** 排除词缀（生成 !token） */
  excludes: AtlasMod[]
  createdAt: string
  updatedAt: string
}
