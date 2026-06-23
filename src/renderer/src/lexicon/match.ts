/**
 * 词库匹配的 renderer 本地入口：实现已收敛到 @shared/lexicon，此处仅做转发与别名
 * （StatRow 为 LexStatRow 的本地别名，保持 renderer 既有 import 路径不变）
 * author: wangjie
 */
export type { LexStatRow as StatRow, DisplayLang } from '@shared/lexicon'
export { searchStats, type StatSuggestion, normalize, normalizeForMatch } from '@shared/lexicon'
