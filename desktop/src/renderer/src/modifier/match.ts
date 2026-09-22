/**
 * 词库匹配的 renderer 本地入口：实现已收敛到 @shared/modifier，此处仅做转发与别名
 * （StatRow 为 ModStatRow 的本地别名，保持 renderer 既有 import 路径不变）
 * author: wangjie
 */
export type { ModStatRow as StatRow, DisplayLang } from '@shared/modifier'
export { searchStats, type StatSuggestion, normalize, normalizeForMatch } from '@shared/modifier'
