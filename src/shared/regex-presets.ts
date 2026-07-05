/**
 * 正则公式存档：正则工具保存的常用搜索公式（通用词缀 / 商店筛选）
 * 一条 = 命名 + 场景 + 客户端语言 + 词缀高亮/排除 + vendor 结构化条件（可选）
 * 本地 JSON 持久化（userData/regex-presets.json，原子写，仿 atlas）
 * author: wangjie
 */
import type { VendorFilters } from './regex-tool/vendor'

/** 公式场景：通用词缀 / 商店筛选 */
export type RegexScene = 'general' | 'vendor'

/** 客户端语言（决定语料与生成文本；PoE2 客户端仅英文/繁中） */
export type RegexClientLang = 'en' | 'tw'

export interface RegexPreset {
  id: string
  /** 用户命名 */
  name: string
  scene: RegexScene
  clientLang: RegexClientLang
  /** 词缀高亮文本（客户端语言原文，自包含免回查） */
  highlights: string[]
  /** 词缀排除文本 */
  excludes: string[]
  /** vendor 场景的结构化条件（general 场景为空） */
  vendor?: VendorFilters
  /** 生成串快照（仅供列表预览；载入时按当前语料重算） */
  output: string
  createdAt: number
  updatedAt: number
}
