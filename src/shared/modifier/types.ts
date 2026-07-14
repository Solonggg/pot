/**
 * 词库领域类型（限界上下文 modifier 的权威定义）
 * modifier.json 的 stats 行结构在此唯一定义，main(查价匹配) 与 renderer(搜索建议) 共用
 * author: wangjie
 */

/** modifier.json stats 行：[id, type, text_en, text_tw, text_cn, tags?] */
export type ModStatRow = [string, string, string, string | null, string | null, string[]?]

export type DisplayLang = 'cn' | 'tw' | 'en'
