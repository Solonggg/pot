/**
 * 词库限界上下文统一出口（types / normalize / match / stat-id）
 * author: wangjie
 */
export type { ModStatRow, DisplayLang } from './types'
export { normalize, normalizeForMatch } from './normalize'
export { searchStats, type StatSuggestion } from './match'
export { stripStatPrefix } from './stat-id'
